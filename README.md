# VihangaMD • Buttons

WhatsApp buttons, lists, select menus, carousels and polls for **Baileys v7** — in one file, without patching Baileys.

<a href="https://buymeacoffee.com/vihangayt0"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-support-FFDD00?logo=buymeacoffee&logoColor=black" alt="Buy me a coffee"></a>

- `lib/interactive.js` – the library. Copy this file into your own bot.
- `index.js` – a demo bot that shows every message type.

## Contents

- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Use it in your own bot](#use-it-in-your-own-bot)
- [API](#api)
- [Reading taps](#reading-taps)
- [What works where](#what-works-where)
- [Copy button on iPhone](#copy-button-on-iphone)
- [Demo bot commands](#demo-bot-commands)
- [Settings](#settings)
- [How it works](#how-it-works)
- [Troubleshooting](#troubleshooting)
- [Support](#support)

## Requirements

- Node.js 20 or newer
- `@whiskeysockets/baileys` v7
- A WhatsApp account to link as a device

## Quick start

```bash
npm install
npm start
```

Scan the QR code in **WhatsApp > Linked devices**. To log in with a pairing code instead:

```bash
PHONE=15551234567 npm start   # country code + number, digits only
```

Then send `.help` to the bot from another account.

## Use it in your own bot

1. Copy `lib/interactive.js` into your project.
2. Your project must use ES modules (`"type": "module"` in `package.json`).
3. Import what you need:

```js
import { btn, sendButtons, sendList } from './lib/interactive.js'

await sendButtons(sock, jid, {
  title: '👋 Hello!',
  text: 'Tap a button below.',
  footer: 'My bot',
  buttons: [
    btn.reply('🏓 Ping', '.ping'),
    btn.reply('⏰ Time', '.time')
  ]
}, { quoted: m })
```

`sock` is your Baileys socket, `jid` is the chat, and `{ quoted: m }` is optional.

## API

Every send function has the same shape: `fn(sock, jid, data, options?)`. It throws a clear `Error` when the data is invalid.

### Button builders – `btn`

| Builder | What the button does |
| --- | --- |
| `btn.reply(text, id)` | Quick reply. A tap sends `id` back to your bot. |
| `btn.url(text, url)` | Opens a link (`http://` or `https://`). |
| `btn.copy(text, code)` | Copies `code` to the clipboard. |
| `btn.copyLink(text, code)` | Copy button built from a link, for apps that don't show `btn.copy`. Code: letters, digits, `-`, `_`, up to 64 characters. |
| `btn.call(text, phone)` | Opens the dialer. International format, e.g. `+15551234567`. |

You can also pass `{ id, text }` (becomes a quick reply) or a raw `{ name, buttonParamsJson }`.

### `sendButtons(sock, jid, data, options?)`

```js
await sendButtons(sock, jid, {
  title: '🔗 Links',                 // optional
  text: 'Open the site or copy the code.',
  footer: 'My bot',                  // optional
  media: { image: 'https://example.com/pic.jpg' }, // optional header
  buttons: [
    btn.url('Open GitHub', 'https://github.com/WhiskeySockets/Baileys'),
    btn.copy('Copy code', 'BAILEYS-2026')
  ]
})
```

- `media` is one of `{ image }`, `{ video }` or `{ document, mimetype, fileName }`. Each value is a URL, a `Buffer`, or `{ url }`.
- **Limits:** up to 3 quick replies, **or** up to 2 link/copy/call buttons. Don't mix the two groups.
- Breaking a limit throws. Pass `strict: false` in `data` to send anyway with a warning.

`options`:

| Option | Meaning |
| --- | --- |
| `quoted` | Message to reply to. |
| `flow` | `'mixed'` (default) or `'button'`. Changes how the message is labelled for the receiving app. |
| `bot` | `true` adds the "business bot" marker in private chats. |

Leave `flow` and `bot` alone unless a button is missing on one of your devices — see [Copy button on iPhone](#copy-button-on-iphone).

### `sendTemplate(sock, jid, data, options?)`

For code written against the old Baileys `templateButtons`. Same data as `sendButtons`, but with `templateButtons` instead of `buttons`. It is converted and sent as normal buttons.

```js
await sendTemplate(sock, jid, {
  text: 'Old format, still works.',
  templateButtons: [
    { index: 1, urlButton: { displayText: 'Open site', url: 'https://example.com' } },
    { index: 2, callButton: { displayText: 'Call us', phoneNumber: '+15551234567' } }
  ]
})
```

### `sendList(sock, jid, data, options?)`

Classic list: a message with one button that opens a menu.

```js
await sendList(sock, jid, {
  title: '📋 Main menu',             // optional
  text: 'Choose an option.',
  footer: 'My bot',                  // optional
  buttonText: 'View options',        // default 'Open menu'
  sections: [
    {
      title: 'Tools',
      rows: [
        { id: '.ping', title: '🏓 Ping', description: 'Check if the bot is alive' },
        { id: '.time', title: '⏰ Time' }
      ]
    }
  ]
})
```

Every row needs an `id` and a `title`. Keep it to 10 rows in total.

### `sendListWithImage(sock, jid, data, options?)`

Same data as `sendList`, plus `media` (required) and an optional `caption`. It sends the image (or video/document) as a normal message and the list right under it, because that pair shows on every app.

Add `single: true` to send one message instead (image header + menu). iPhones do not show that form.

### `sendSelect(sock, jid, data, options?)`

Same data as `sendList`, plus optional `media`, and each section may have a `highlight` label.

- Default: image + classic list (shows everywhere).
- `native: true`: one message with a native menu button. Android and Web only.

### `sendCarousel(sock, jid, data, options?)`

Cards you swipe sideways.

```js
await sendCarousel(sock, jid, {
  text: 'Swipe through the cards 👉',
  footer: 'My bot',
  cards: [
    { image: 'https://example.com/1.jpg', title: 'Card 1', text: 'Ping the bot', buttons: [btn.reply('🏓 Ping', '.ping')] },
    { image: 'https://example.com/2.jpg', title: 'Card 2', text: 'Show the time', buttons: [btn.reply('⏰ Time', '.time')] }
  ]
})
```

1–10 cards. All cards use `image`, or all use `video`. Each card needs `text` and 1–2 buttons.

### `sendPoll(sock, jid, data, options?)`

```js
await sendPoll(sock, jid, {
  name: 'Which device are you on?',
  options: ['Android', 'iPhone', 'Web / Desktop'],
  selectableCount: 1                 // more than 1 = multi-choice
})
```

2–12 unique options.

## Reading taps

A tap comes back as a normal incoming message. Give your buttons and rows ids that are commands (like `.ping`), read the id, and run it as if the user typed it. `getText()` in `index.js` does exactly this — copy it:

| The user tapped | Where the id is |
| --- | --- |
| Quick reply button | `interactiveResponseMessage.nativeFlowResponseMessage.paramsJson` → `id`, or `templateButtonReplyMessage.selectedId` |
| Classic list row | `listResponseMessage.singleSelectReply.selectedRowId` |
| Native menu row | `interactiveResponseMessage…paramsJson` → `id` |

Some apps answer a native menu tap with the row title only. `resolveRowTitle(title)` from the library returns the id for a title it has sent.

Link, copy and call buttons act on the phone and send nothing back.

## What works where

WhatsApp built these messages for business accounts. A normal account linked through Baileys can send them, but each app decides what it draws, and that changes between app versions. Test on the phones your users have.

| Message | Android | Web / Desktop | iPhone |
| --- | --- | --- | --- |
| Quick reply buttons (text only) | ✅ | ✅ | ✅ reported |
| Link / call buttons | ✅ | ✅ | ✅ reported |
| Copy button | ✅ | ✅ | ✅ WhatsApp Business · ❌ regular WhatsApp ([details](#copy-button-on-iphone)) |
| Buttons with image / video / document header | ✅ | ✅ | ⚠️ often not shown |
| Classic list | ✅ | ✅ | ✅ reported |
| Image + classic list (two messages) | ✅ | ✅ | ✅ reported |
| Native menu (`native: true`, `single: true`) | ✅ | ⚠️ "open on your phone" | ❌ |
| Carousel | ✅ | ✅ | ⚠️ often not shown when cards have media |
| Poll | ✅ | ✅ | ✅ |

"Reported" means other developers have seen it work; it was not tested by this project on every app version.

The demo bot looks at which kind of device sent a command. When it is an iPhone, `.list full` and `.select native` send the image + classic list instead of the native menu.

## Copy button on iPhone

Tested by the author: the copy button shows on **WhatsApp Business for iPhone** but **not on regular WhatsApp for iPhone**. Regular WhatsApp for iPhone may simply not draw this button for messages from a non-business sender, in which case no setting will fix it.

To find out what your phone accepts, send this to the bot from the iPhone:

```
.copytest
```

It sends the copy button five ways, numbered 1–5:

| Test | How it is sent | To use it in your code |
| --- | --- | --- |
| 1 | Normal | `sendButtons(sock, jid, data)` |
| 2 | Message labelled after the button | `sendButtons(sock, jid, data, { flow: 'button' })` |
| 3 | With the business-bot marker | `sendButtons(sock, jid, data, { bot: true })` |
| 4 | Both 2 and 3 | `sendButtons(sock, jid, data, { flow: 'button', bot: true })` |
| 5 | Link button using WhatsApp's own copy-code link | `btn.copyLink(text, code)` instead of `btn.copy` |

Use whichever number shows a working button. To apply 2 or 3 to every message without changing code, set `BTN_FLOW_NAME=button` or `BTN_BOT_NODE=1`.

If none of the five shows a button, put the code in the message text as well, in backticks. Users can press and hold to copy it:

```js
text: 'Your code: `BAILEYS-2026`'
```

## Demo bot commands

| Command | Sends |
| --- | --- |
| `.help` | Command list |
| `.menu` | Main menu (image + list) |
| `.btn` | Quick-reply buttons |
| `.btn cta` | Link + copy buttons |
| `.btn copy [code]` | Copy button only |
| `.copytest [code]` | Copy button sent 5 ways |
| `.btn call` | Link + call buttons |
| `.btn media` / `.btn video` / `.btn doc` | Buttons under an image / video / document |
| `.template` | Old `templateButtons` format |
| `.list` / `.list plain` / `.list full` | Image + list / text-only list / one-message image list |
| `.select` / `.select native` | Select menu / native menu |
| `.carousel` / `.carousel cta` | Cards with reply buttons / link buttons |
| `.poll` / `.poll multi` | Single-choice / multi-choice poll |
| `.location` `.contact` `.react` | Map pin, contact card, reaction |
| `.all` | Every demo, one after another |
| `.ping` `.time` `.about` | Small text replies |

## Settings

All optional, set as environment variables.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PHONE` | – | Log in with a pairing code for this number instead of a QR code |
| `BOT_NAME` | `VihangaMD • Buttons` | Footer on every demo message |
| `DEMO_IMAGE` | a sample photo | Image used by the demos |
| `DEMO_VIDEO` | a sample clip | Direct `.mp4` link for `.btn video` |
| `DEMO_DOC` | a sample PDF | Direct `.pdf` link for `.btn doc` |
| `ALL_DELAY_MS` | `1000` | Pause between demos in `.all` and `.copytest` |
| `LOG_LEVEL` | `silent` | Set to `debug` to see Baileys' logs |
| `BTN_BOT_NODE` | off | `1` adds the business-bot marker to every button message in private chats |
| `BTN_FLOW_NAME` | `mixed` | `button` labels each message after its first button |

## How it works

`sock.sendMessage()` on its own does not produce buttons the apps will draw. WhatsApp only draws them when the message is sent with an extra `<biz>` tag next to it. The library builds the message itself and passes that tag through `relayMessage`'s `additionalNodes` option, so nothing inside Baileys is changed:

```xml
<biz actual_actors="2" host_storage="2" privacy_mode_ts="…">
  <interactive type="native_flow" v="1">
    <native_flow v="9" name="mixed"/>
  </interactive>
  <quality_control decision_id="…" source_type="third_party">
    <decision_source value="df"/>
  </quality_control>
</biz>
```

Lists use `<list type="product_list" v="2"/>` in place of `<interactive>`. With `bot: true`, `<bot biz_bot="1"/>` is added before `<biz>` in private chats.

Messages are sent directly, not wrapped in a view-once message, because that wrapper hides buttons on Web and Desktop.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| Message arrives without buttons, or not at all, on one phone | Check [What works where](#what-works-where). Update WhatsApp on that phone. Try `BTN_BOT_NODE=1`. |
| Copy button missing on iPhone | Run `.copytest` — see [Copy button on iPhone](#copy-button-on-iphone). |
| `Buttons may not render on every client: …` | You broke a button limit. Fix the buttons, or pass `strict: false`. |
| Image buttons fail to send | The image link must be a direct file link the server can download. |
| `405 Connection Failure` | Update Baileys, delete the `auth_info` folder, and try another network. |
| `Logged out` | Delete the `auth_info` folder and link again. |
| Taps do nothing | Make sure your message handler reads tap ids — see [Reading taps](#reading-taps). |

Sending interactive messages from a non-business account is not an official WhatsApp feature. It can stop working when WhatsApp updates its apps, and heavy automated sending can get a number restricted.

## Support

If this saved you time, you can buy me a coffee ☕

**https://buymeacoffee.com/vihangayt0**
