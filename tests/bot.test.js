// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// The bot and its client, against a small stand-in forum. No key, no internet.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { startBot, takeCalls } from "../bot.js";
import { Forum, ForumError, readWebhook } from "../forum.js";

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers });

/** A forum with a bot account, and whatever posts the test puts in it. */
function smallForum(posts = {}) {
  const small = { posts, replies: [], waits: [], asked: [], notifications: [], before: null };
  const answer = (method, path, body) => {
    const id = Number(path.match(/^\/api\/posts\/(\d+)/)?.[1]);
    if (path === "/api/key/whoami") return json({ id: 1, username: "Beep", role: "member", scopes: [] });
    if (path === "/api/key/unread") return json({ unread: small.notifications.filter((one) => !one.read).length });
    if (path === "/api/me/notifications") return json({ notifications: small.notifications });
    if (path.startsWith("/api/me/notifications/")) {
      small.notifications.find((one) => one.id === Number(path.match(/\d+/)[0])).read = true;
      return json({ ok: true });
    }
    if (method === "POST" && id) {
      small.replies.push({ to: id, body: body.body });
      return json({ id: 100 + small.replies.length }, 201);
    }
    return posts[id] ? json({ id, ...posts[id] }) : json({ error: "not there", code: "not_found" }, 404);
  };
  small.client = new Forum({
    url: "https://forum.test/somewhere", key: "wk_test",
    wait: async (ms) => { small.waits.push(ms); },
    fetch: async (address, init) => {
      small.asked.push({ address, init });
      return small.before?.(address, init) ?? answer(init.method, new URL(address).pathname, init.body && JSON.parse(init.body));
    },
  });
  return small;
}

const ann = { id: 2, username: "Ann" };

test("the bot answers its @name once, and nobody else", async () => {
  const small = smallForum({ 5: { author: ann, body: "hey @Beep, you there?" }, 6: { author: ann, body: "what about @Beeper" } });
  small.notifications = [{ id: 1, replyId: 5, read: false }, { id: 2, replyId: 6, read: false }];
  const bot = await startBot(small.client);
  await bot.look();
  await bot.look();
  assert.deepEqual(small.replies, [{ to: 5, body: "hi @Ann! i'm a bot, and somebody still has to teach me things :3" }]);
  assert.ok(small.notifications.every((one) => one.read));
});

test("the bot stops at 10 replies in an hour", async () => {
  const posts = Object.fromEntries(Array.from({ length: 12 }, (_, at) => [at + 1, { author: ann, body: "@Beep" }]));
  const small = smallForum(posts);
  const bot = await startBot(small.client, () => "beep");
  for (const id of Object.keys(posts)) await bot.hear(Number(id));
  assert.equal(small.replies.length, 10);
});

test("a no is a ForumError with the forum's code", async () => {
  await assert.rejects(smallForum().client.getPost(9), (error) => error instanceof ForumError && error.status === 404 && error.code === "not_found");
});

test("a post is sent again with the same mark, any other write isn't", async () => {
  const small = smallForum();
  small.before = () => (small.asked.length === 1 ? json({ error: "oops" }, 500) : null);
  await small.client.createReply(1, { body: "once" });
  const marks = small.asked.map(({ init }) => init.headers["Idempotency-Key"]);
  assert.equal(marks.length, 2);
  assert.ok(marks[0] && marks[0] === marks[1]);
  small.asked.length = 0;
  small.before = () => json({ error: "oops" }, 500);
  await assert.rejects(small.client.savePost(1), { status: 500 });
  assert.equal(small.asked.length, 1);
});

test("it waits as long as the forum says, but not until tomorrow", async () => {
  const small = smallForum();
  small.before = () => (small.asked.length === 1 ? json({ error: "slow down" }, 429, { "Retry-After": "7" }) : null);
  await small.client.whoAmI();
  assert.deepEqual(small.waits, [7000]);
  small.before = () => json({ error: "slow down" }, 429, { "Retry-After": "40000" });
  await assert.rejects(small.client.whoAmI(), { status: 429, retryAfter: 40_000 });
  assert.equal(small.waits.length, 1);
});

test("the key only goes to the forum, and isn't lying around", async () => {
  const { client, asked } = smallForum();
  await client.whoAmI();
  assert.equal(new URL(asked[0].address).origin, "https://forum.test");
  assert.equal(asked[0].init.redirect, "error");
  assert.ok(!JSON.stringify(client).includes("wk_") && !Object.values(client).some((value) => String(value).includes("wk_")));
});

const newSecret = () => `whsec_${randomBytes(32).toString("base64")}`;
const secret = newSecret();
const signed = (body, { at = Math.floor(Date.now() / 1000), key = secret } = {}) => ({
  "webhook-id": "msg_1", "webhook-timestamp": String(at),
  "webhook-signature": "v1," + createHmac("sha256", Buffer.from(key.slice(6), "base64")).update(`msg_1.${at}.${body}`).digest("base64"),
});

test("webhook calls: only real and recent ones count", async () => {
  const body = JSON.stringify({ type: "ping", data: {} });
  const read = (headers, text = body) => readWebhook(secret, (name) => headers[name], text);
  assert.equal((await read(signed(body))).type, "ping");
  await assert.rejects(read(signed(body), body.replace("ping", "pong")));
  await assert.rejects(read(signed(body, { at: 1 })));
  await assert.rejects(read(signed(body, { key: newSecret() })));
  await assert.rejects(read({}));
});

test("the bot's own door: a mention gets an answer, a made-up call gets a 401", async () => {
  const small = smallForum({ 5: { author: ann, body: "@Beep hi" } });
  const server = takeCalls(await startBot(small.client, () => "beep"), secret).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const call = async (body, headers) => (await fetch(`http://127.0.0.1:${server.address().port}/`, { method: "POST", body, headers })).status;
    const body = JSON.stringify({ type: "mention.created", data: { id: 5 } });
    assert.equal(await call(body, { ...signed(body), "webhook-signature": "v1,AAAA" }), 401);
    assert.equal(await call("x".repeat(20_000), {}), 413);
    assert.equal(await call(body, signed(body)), 204);
    for (let tries = 0; tries < 50 && !small.replies.length; tries += 1) await new Promise((done) => { setTimeout(done, 20); });
    assert.deepEqual(small.replies, [{ to: 5, body: "beep" }]);
  } finally {
    server.close();
  }
});
