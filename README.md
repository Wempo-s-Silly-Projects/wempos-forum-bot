# A bot for Wempo's Forum

**The API is still switched off on wempos-forum.com and on its beta, so this
can't sign in there yet.** It does work with your own copy of
[Wempo's Forum](https://github.com/Wempo-s-Silly-Projects/wempos-forum), once
you switch on the modules `user-api-keys` and `member-api` (and `webhooks`, if
you want those).

Three files and no packages. `bot.js` answers people who write its @name;
`forum.js` has every call a key can make; `request.js` does the sending. They
run on Node 22.18 or newer.

## Start it

1. Make an account for the bot, and say in its bio that it's a bot.
2. Signed in as the bot, open Settings, then security. Under **api keys**, make
   a key with "who am i", "unread count", "read posts", "reply" and
   "notifications" ticked. Copy it; it shows once.
3. Start the bot:

```sh
FORUM_URL=https://wempos-forum.com FORUM_KEY=wk_... node bot.js
```

No API keys in the settings, or fewer things to tick? The forum's owner has
that switched off. On your own copy, use your own address as `FORUM_URL`.

Anybody with the key can post as the bot. Keep it out of your code and out of
git. If it gets out, delete it in the settings and make a new one.

## Make it yours

Change `answer` in `bot.js`. It gets the post, and what it returns is the reply.
Return `null` to stay quiet.

```js
export function answer(post) {
  if (/dice/i.test(post.body)) return `you rolled a ${1 + Math.floor(Math.random() * 6)}`;
  return null;
}
```

## Let the forum call you

The bot looks for news every five minutes. To hear within about a minute, it
needs an `https://` address on the internet:

1. In the settings, under **webhooks**, add that address and tick "mentions".
   Copy the secret; it shows once.
2. Start the bot with `WEBHOOK_SECRET=whsec_...` and `PORT=8080` as well, with
   something in front of it that does https.
3. Press "send a test" in the settings.

A call only says which post it's about (`{ id, threadId, parentId, board,
author, path }`). The bot reads the post itself, so a post that got hidden in
the meantime stays hidden.

## Use only the client

```js
import { Forum, ForumError } from "./forum.js";

const forum = new Forum({ url: "https://wempos-forum.com", key: process.env.FORUM_KEY });
const { posts } = await forum.listPosts({ board: "help" });
const { id } = await forum.createReply(posts[0].id, { body: "hello!" });
```

Your editor shows what goes in and what comes back. A "no" is a `ForumError`
with a `status` and a `code`. Posts and replies are never made twice, also when
the connection drops halfway and the client tries again.

The limits, the scopes and everything else the forum answers are in
[the forum's API page](https://github.com/Wempo-s-Silly-Projects/wempos-forum/blob/development/docs/api.md).

## Change this repo

`node --test tests/*.test.js` runs the tests. They use a small stand-in forum,
so they need no key and no internet.

`forum.js` and `request.js` come from the forum's own repo (`clients/bot`),
where they're tested against the real forum. `forum.js` is written by a script
there, so change it there and copy it over.

AGPL-3.0-or-later, like the forum. The full text is in [LICENSE](LICENSE).
