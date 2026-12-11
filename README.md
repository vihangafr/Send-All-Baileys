# VihangaMD • Buttons

A demo WhatsApp bot built on **Baileys v7** (`@whiskeysockets/baileys`) that sends the interactive message types plain `sock.sendMessage()` can't: **quick-reply buttons, link / copy / call buttons, lists, select menus, carousels, templates and polls**, with optional image / video / document headers.

The reusable part is `lib/interactive.js`. `index.js` is a demo bot that exercises every helper through chat commands, so you can test each message type on your own devices.

> **Unofficial.** Baileys talks to WhatsApp Web's private protocol. WhatsApp can change it at any time and can restrict numbers that automate. Use a spare number, not your main one. This project is not affiliated with WhatsApp or Meta.

---

## Contents

1. [Features](#features)
2. [Requirements](#requirements)
3. [Project layout](#project-layout)
4. [Quick start](#quick-start)
5. [Configuration](#configuration)
6. [Commands](#commands)
7. [How it works](#how-it-works)
8. [API reference (`lib/interactive.js`)](#api-reference-libinteractivejs)
9. [Client compatibility and limits](#client-compatibility-and-limits)
10. [iOS: lists / media not showing](#ios-lists--media-not-showing)
11. [Extending the bot](#extending-the-bot)
12. [Connection lifecycle](#connection-lifecycle)
13. [Troubleshooting](#troubleshooting)

---

## Features

- Native-flow **buttons**: quick reply, open URL, copy code, call.
- **Media headers** on buttons: image, video or document.
- **Lists**: classic single-select list, select menu, and image + list.
- **Carousel** of swipeable cards (image or video, 1–2 buttons each).
- **Templates**: accepts the old `templateButtons` shape and converts it.
- **Polls**, single or multi choice.
- Taps on buttons and list rows come back as ordinary commands (row / button ids *are* commands).
- Pairing-code or QR login, automatic reconnect with backoff, one-time cleanup of a stale unpaired session.
- `.all` runs every demo in order.

---

## Requirements

| Need | Notes |
| --- | --- |
| Node.js **20+** | Baileys v7 requires a modern Node. |
| **ES modules** | The code uses `import`, so `package.json` must contain `"type": "module"`. |
| `@whiskeysockets/baileys` v7 | `npm install @whiskeysockets/baileys@latest` |
| `pino`, `qrcode-terminal` | Logger and QR rendering. |
| A WhatsApp account | Linked as a device (Settings → Linked devices). |
| Optional: `sharp` or `jimp`, `ffmpeg` | Baileys uses them for image / video thumbnails. Media still sends without them, just without a preview thumbnail. |

If you don't have a `package.json` yet:

```json
{
  "name": "vihangamd-buttons",
  "private": true,
  "type": "module",
  "scripts": { "start": "node index.js" },
  "dependencies": {
    "@whiskeysockets/baileys": "latest",
    "pino": "latest",
    "qrcode-terminal": "latest"
  }
}
```

---

## Project layout

```
.
├── index.js            # demo bot: connection, command router, demos
├── lib/
│   └── interactive.js  # reusable helpers: btn, sendButtons, sendList, sendCarousel, ...
├── auth_info/          # created at first login. Session credentials. Never commit it.
└── package.json
```

`index.js` imports `./lib/interactive.js`, so the helper file **must** live in `lib/`.

Add this to `.gitignore`:

```
auth_info/
node_modules/
```

---

## Quick start

```bash
npm install
npm start
```

1. A QR code prints in the terminal. In WhatsApp: **Settings → Linked devices → Link a device**, then scan it.
2. Wait for `✅ Connected as ...`.
3. From **another** WhatsApp account, message the bot's number: `.menu` or `.help`.

**Pairing code instead of QR** (country code, digits only):

```bash
PHONE=15551234567 npm start
```

A code is printed. In WhatsApp: **Linked devices → Link with phone number instead**, and enter it.

**Debug logging:**

```bash
LOG_LEVEL=debug npm start
```

---

## Configuration

All configuration is through environment variables. None are required.

### Bot

| Variable | Default | Purpose |
| --- | --- | --- |
| `PHONE` | unset | Use a pairing code for this number instead of the QR. |
| `LOG_LEVEL` | `silent` | Baileys / pino level. `debug` also logs the raw payload of every button tap. |
| `BOT_NAME` | `VihangaMD • Buttons` | Footer on every message. |
| `ALL_DELAY_MS` | `1000` | Pause between demos in `.all`. Raise it if messages arrive out of order. |

### Demo media

| Variable | Default | Purpose |
| --- | --- | --- |
| `DEMO_IMAGE` | `https://picsum.photos/800/500` | Image used by `.menu`, `.list`, `.select`, `.btn media`, carousels. |
| `DEMO_VIDEO` | `https://lorem.video/720p` | **Direct `.mp4` URL** for `.btn video`. |
| `DEMO_DOC` | `https://pdfobject.com/pdf/sample.pdf` | **Direct file URL** for `.btn doc`. The mimetype and file name are derived from the extension. |
| `DEMO_DOC_MIME` | derived | Force a mimetype for the document. |

These URLs are placeholders. Third-party sample files can disappear, so point them at files you control.

### Client compatibility switches

See [iOS: lists / media not showing](#ios-lists--media-not-showing) before touching these.

| Variable | Default | Effect |
| --- | --- | --- |
| `LIST_BOT` | on | `0` stops adding the `<bot biz_bot="1"/>` node to lists and native `single_select`. |
| `LIST_WRAP` | off | `1` wraps lists in `viewOnceMessage`. |
| `BTN_CTA_BOT` | on | `0` stops adding the bot node to CTA (url / copy / call) buttons. |
| `BTN_CTA_WRAP` | off | `1` wraps CTA buttons in `viewOnceMessage`. |
| `BTN_CTA_PARAMS` | off | `1` sends `messageParamsJson: '{}'` instead of `''` for CTA buttons. |
| `BTN_BOT_NODE` | off | `1` adds the bot node to **every** button message, quick replies included. |

---

## Commands

Prefix is `.` (change `PREFIX` in `index.js`). Send them from a 1:1 chat with the bot.

| Command | What it sends |
| --- | --- |
| `.menu` | Main menu: image, then a list. |
| `.btn` | 3 quick-reply buttons. |
| `.btn cta` | Link + copy buttons. |
| `.btn call` | Link + call buttons. |
| `.btn ctatest` | The CTA buttons sent 4 ways (A–D), to find which one draws on your iPhone. |
| `.btn media` / `.btn video` / `.btn doc` | Quick replies under an image / video / document. |
| `.template` | Old `templateButtons` format, converted. |
| `.list` | Image message, then a classic list. |
| `.list full` | One native message: image header + `single_select`. |
| `.list plain` | Text-only classic list. |
| `.list text` | The same menu as plain text. Works on every client. |
| `.list test` | The list sent 4 ways (A–D), to find which one draws on your iPhone. |
| `.select` / `.select native` | Select menu (classic by default, native `single_select` with `native`). |
| `.carousel` / `.carousel cta` | Cards with quick replies / link buttons. |
| `.poll` / `.poll multi` | Single / multi-choice poll. |
| `.location`, `.contact`, `.react` | Map pin, contact card, reaction. |
| `.all` | Every demo above, one after another (one run per chat at a time). |
| `.ping`, `.time`, `.about`, `.help` | Utilities. |

---

## How it works

### Why `sendMessage()` isn't enough

WhatsApp only draws interactive messages when the outgoing stanza carries extra `<biz>` nodes. `lib/interactive.js` builds the protobuf message itself with `generateWAMessageFromContent`, then sends it with `sock.relayMessage(..., { additionalNodes })`. Baileys internals are not patched.

| Message | Extra stanza nodes |
| --- | --- |
| Native-flow buttons, carousel, native `single_select` | `<biz><interactive type="native_flow" v="1"><native_flow v="9" name="mixed"/></interactive></biz>` |
| Classic list | `<biz><list type="product_list" v="2"/></biz>` |
| 1:1 chats, where needed | `<bot biz_bot="1"/>` (see below) |

### The bot node

iOS consumer WhatsApp does not draw some interactive messages unless `<bot biz_bot="1"/>` is also present. The helpers add it:

- **CTA buttons** (url / copy / call): in 1:1 chats by default.
- **Lists and native `single_select`**: in 1:1 chats by default.
- **Quick-reply buttons**: not added, they render everywhere without it.
- **Never** sent to groups, newsletters or broadcasts.

Side effect: WhatsApp may show a small AI sparkle badge on those messages.

### Taps come back as commands

Button ids and list row ids are command strings (for example `.ping`). `getText()` in `index.js` extracts the id from whichever reply format the client uses (`interactiveResponseMessage`, `listResponseMessage`, `buttonsResponseMessage`, `templateButtonReplyMessage`), and the result goes through the same router as typed text. Some clients answer a native `single_select` without the row id, so every native row title is remembered (`resolveRowTitle`) and used as a fallback.

### Image + list

The classic list message has no media header, so by default `sendListWithImage` sends the media as a normal message and the list right after it. `{ single: true }` sends one native message with the media as the header of a `single_select`. Split mode is the one that works on the most clients.

---

## API reference (`lib/interactive.js`)

All senders have the shape `send*(sock, jid, data, options?)`, where `options` is `{ quoted? }`. They return the generated message, and throw on invalid input so mistakes show up in testing and not as invisible messages.

```js
import {
  btn, sendButtons, sendTemplate, sendList, sendSelect,
  sendListWithImage, sendCarousel, sendPoll, listToText, resolveRowTitle
} from './lib/interactive.js'
```

### `btn` — button builders

| Builder | Result |
| --- | --- |
| `btn.reply(text, id)` | Quick reply. Tapping sends `id` back as a message. |
| `btn.url(text, url)` | Opens a link. `url` must start with `http://` or `https://`. |
| `btn.copy(text, code)` | Copies `code` to the clipboard. |
| `btn.call(text, phone)` | Opens the dialer. International format, e.g. `+15551234567`. |

### `sendButtons(sock, jid, data, options)`

```js
await sendButtons(sock, jid, {
  title: '🖼️ With image',        // optional header title
  text: 'Pick one.',              // required body
  footer: 'My bot',               // optional
  media: { image: 'https://…' },  // optional: { image } | { video } | { document, mimetype?, fileName? }
  buttons: [btn.reply('Ping', '.ping'), btn.reply('Time', '.time')],
  strict: true,                   // default; false only logs a warning on rule violations
  compat: { bot, wrap, params }   // optional per-message overrides
}, { quoted: m })
```

Media values can be a URL string, a `Buffer`, `{ url }` or `{ stream }`.

**Button rules** (checked when `strict` is on):

- up to **3** quick replies, **or** up to **2** CTA buttons;
- do not mix quick replies with CTA buttons;
- `single_select` must be the only button.

### `sendTemplate(sock, jid, data, options)`

Takes the old `templateButtons` array (`quickReplyButton`, `urlButton`, `callButton`, ordered by `index`) and sends it as native-flow buttons. Same limits as `sendButtons`.

### `sendList(sock, jid, data, options)`

```js
await sendList(sock, jid, {
  title: 'Main menu',             // optional
  text: 'Choose an option.',      // required
  footer: 'My bot',               // optional
  buttonText: 'View options',     // default 'Open menu'
  sections: [
    { title: 'Tools', rows: [{ id: '.ping', title: '🏓 Ping', description: 'Is the bot alive?' }] }
  ],
  compat: { bot: true, wrap: false } // optional
}, { quoted: m })
```

Empty `title` / `footer` / `description` are omitted from the message instead of being sent as empty strings.

### `sendListWithImage(sock, jid, data, options)`

Same as `sendList` plus a required `media`. `single: false` (default) sends media then the list. `single: true` sends one native message. `caption` sets the media caption in split mode (defaults to the bold `title`).

### `sendSelect(sock, jid, data, options)`

Select menu. Default is the classic list (with the image first if `media` is given). `{ native: true }` sends a real native `single_select`, which supports a per-section `highlight` badge and per-row `header`, but is not drawn by every client.

### `sendCarousel(sock, jid, data, options)`

```js
await sendCarousel(sock, jid, {
  text: 'Swipe 👉',
  footer: 'My bot',
  cards: [{ image: 'https://…', title: 'Card 1', text: 'Body', buttons: [btn.url('Open', 'https://example.com')] }]
}, { quoted: m })
```

Rules: 1–10 cards, every card has an image (or every card has a video), each card has `text` and 1–2 buttons.

### `sendPoll(sock, jid, data, options)`

`{ name, options: string[], selectableCount }`. 2–12 unique options; `selectableCount` from 1 up to the number of options.

### `listToText(listData)`

Returns a plain-text menu (`• Title → .command`) from the same data you give `sendList`. Use it as a fallback for clients that can't draw lists.

### `resolveRowTitle(title)`

Maps a native row title back to its id. Used by `getText()` when a client omits the id.

---

## Client compatibility and limits

What the code is built around (verify on your own devices, WhatsApp changes this without notice):

| | Android | iOS (consumer) | iOS Business | Web / Desktop |
| --- | --- | --- | --- | --- |
| Quick-reply buttons | yes | yes | yes | yes |
| CTA buttons (url / copy / call) | yes | needs bot node | yes | yes |
| Classic list | yes | needs bot node | yes | yes |
| Native `single_select` | some | some | some | some |

**List limits** (the helpers warn in the console when you exceed them, because some clients then draw nothing):

| Item | Max |
| --- | --- |
| Rows in total | 10 |
| Button text | 20 characters |
| Section title | 24 characters |
| Row title | 24 characters |
| Row description | 72 characters |

---

## iOS: lists / media not showing

**Symptom:** on a normal iPhone WhatsApp, `.menu` / `.list` shows the image but no list (or nothing).

**Cause:** the classic list was sent without `<bot biz_bot="1"/>`, which iOS consumer WhatsApp needs.

**Fix (already in this version):** lists, `.menu`, `.select` and native `single_select` now add the bot node in 1:1 chats, and no longer send empty `title` / `footer` / `description` fields.

If a list still doesn't appear:

1. Run `.list test` in a **1:1** chat on the iPhone and note which of A–D draw.
   - **A**: classic list + bot node (the default)
   - **B**: no bot node (the old behaviour)
   - **C**: bot node + `viewOnceMessage` wrapper
   - **D**: native `single_select` + bot node
2. Make that variant the default:
   - only **C** draws → `LIST_WRAP=1 npm start`
   - only **B** draws → `LIST_BOT=0 npm start`
3. Check the console for `⚠️` warnings about row / button text length.
4. Update Baileys (`npm install @whiskeysockets/baileys@latest`) and update WhatsApp on the phone.
5. Use `.list text` (or `listToText()`) as a fallback that works on every client.

Bot nodes are never sent to groups, so test in a 1:1 chat.

The same diagnostic exists for CTA buttons: `.btn ctatest`.

---

## Extending the bot

### Add a command

In `handleCommand` (`index.js`) add a `case`:

```js
case 'hello': {
  await sendButtons(sock, jid, {
    text: 'Hi! What now?',
    footer: BOT_NAME,
    buttons: [btn.reply('🏓 Ping', '.ping'), btn.reply('⏰ Time', '.time')]
  }, quoted)
  break
}
```

Send `.hello` to run it. Add a line to `HELP` so it is listed.

### Make a list row or button trigger a command

Use the command (with prefix) as the id: `{ id: '.hello', title: '👋 Hello' }` or `btn.reply('Hello', '.hello')`. A tap is routed exactly like typed text.

### Add a demo to `.all`

Add the command (without the prefix) to `ALL_DEMOS`. If one demo throws, `.all` logs it, carries on, and lists the failures at the end.

### Use the helpers in your own bot

Copy `lib/interactive.js` into your project. It only needs a connected Baileys `sock` and the two imports at the top of the file.

---

## Connection lifecycle

`startBot()` handles:

| Event | Behaviour |
| --- | --- |
| First run | Prints a QR (or a pairing code with `PHONE`). |
| `515` restart required | Normal right after pairing; reconnects immediately. |
| `405` before login | Stale / half-finished session. Wipes the **unpaired** `auth_info` once and retries. After that, it exits with instructions. |
| `401` logged out | Exits. Delete `auth_info/` and link again. |
| `403` | Number banned or restricted. Exits. |
| `440` connection replaced | Another instance uses the same session. Exits. |
| Anything else | Reconnects with exponential backoff (2s, 4s, 8s … up to 30s), gives up after 5 attempts. |

Unhandled rejections and exceptions are logged instead of killing the process. Only one reconnect runs at a time, so two sockets never fight over `auth_info/`.

---

## Troubleshooting

| Problem | What to try |
| --- | --- |
| `Cannot use import statement outside a module` | Add `"type": "module"` to `package.json`. |
| `Cannot find module './lib/interactive.js'` | The helper must be at `lib/interactive.js`. |
| Bot connects but ignores commands | Message it from a **different** account; commands must start with `.`. |
| Buttons / list invisible on iPhone | See [iOS: lists / media not showing](#ios-lists--media-not-showing). |
| `Buttons may not render on every client: …` | You broke a button rule (mixed types, too many). Fix it, or pass `strict: false`. |
| `.btn video` / `.btn doc` fail | `DEMO_VIDEO` must be a direct `.mp4`; `DEMO_DOC` a direct file URL that is reachable from your server. |
| Messages from `.all` arrive out of order | Raise `ALL_DELAY_MS` (e.g. `2000`). |
| `405` on start | Update Baileys, delete `auth_info/`, and try another network (VPN / datacenter IPs are often blocked). |
| `Could not get a pairing code` | `PHONE` must be country code + number, digits only. Or unset it and use the QR. |
| Need to see what a tap sends | `LOG_LEVEL=debug npm start` and tap the button. |

---

## License

Add your license here.
