// index.js - VihangaMD • Buttons: Baileys v7 bot with buttons, lists, templates, carousel and poll demos
// Run:  npm install && npm start
// Pairing code instead of QR:  PHONE=15551234567 npm start   (country code, digits only)

import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
  normalizeMessageContent
} from '@whiskeysockets/baileys'
import pino from 'pino'
import qrcode from 'qrcode-terminal'
import fs from 'node:fs'
import {
  btn,
  sendButtons,
  sendTemplate,
  sendList,
  sendSelect,
  sendListWithImage,
  sendCarousel,
  sendPoll,
  listToText,
  resolveRowTitle
} from './lib/interactive.js'

const PREFIX = '.'
const AUTH_DIR = 'auth_info'
// Set LOG_LEVEL=debug to see Baileys' internal logs
const logger = pino({ level: process.env.LOG_LEVEL || 'silent' })

// Shown as the footer of every message
const BOT_NAME = process.env.BOT_NAME || 'VihangaMD • Buttons'

// Demo media. Replace with your own URLs or set DEMO_IMAGE / DEMO_VIDEO / DEMO_DOC.
const DEMO_IMAGE = process.env.DEMO_IMAGE || 'https://picsum.photos/800/500'
const DEMO_VIDEO = process.env.DEMO_VIDEO || 'https://lorem.video/720p' // direct .mp4 URL, needed for ".btn video"
const DEMO_DOC = process.env.DEMO_DOC || 'https://pdfobject.com/pdf/sample.pdf' // direct .pdf URL, needed for ".btn doc"

// Pick the document mimetype from the URL so a .docx/.xlsx/.zip is not mislabelled as a PDF.
const DOC_MIMES = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
  txt: 'text/plain'
}
const docExt = (DEMO_DOC.split(/[?#]/)[0].split('.').pop() || 'pdf').toLowerCase()
const DOC_MIME = process.env.DEMO_DOC_MIME || DOC_MIMES[docExt] || 'application/octet-stream'
const DOC_NAME = `VihangaMD-menu.${DOC_MIMES[docExt] ? docExt : 'pdf'}`

let retries = 0
let reconnecting = false
let clearedOnce = false

// Clients differ a little in what they put in a tap's paramsJson, so accept the usual id keys
// and fall back to matching the row title we sent.
function tapToCommand (raw) {
  let p
  try { p = JSON.parse(raw) } catch { return '' }
  const id = p.id ?? p.rowId ?? p.row_id ?? p.selectedRowId ?? p.selected_row_id ?? p.button_id
  if (id) return String(id)
  return resolveRowTitle(p.title ?? p.display_text)
}

// Pull the text OR the id of a tapped button / list row out of any message.
// Button and row ids below are commands, so a tap runs that command.
function getText (m) {
  const msg = normalizeMessageContent(m.message)
  if (!msg) return ''

  if (msg.conversation) return msg.conversation
  if (msg.extendedTextMessage?.text) return msg.extendedTextMessage.text
  if (msg.imageMessage?.caption) return msg.imageMessage.caption
  if (msg.videoMessage?.caption) return msg.videoMessage.caption
  if (msg.documentMessage?.caption) return msg.documentMessage.caption

  // Native-flow tap (quick_reply buttons AND single_select rows) - Android, iOS, Web
  if (msg.interactiveResponseMessage) {
    const params = msg.interactiveResponseMessage.nativeFlowResponseMessage?.paramsJson
    logger.debug({ params }, 'button tap received')
    return tapToCommand(params) || resolveRowTitle(msg.interactiveResponseMessage.body?.text)
  }
  // Classic list row tap
  if (msg.listResponseMessage) {
    return msg.listResponseMessage.singleSelectReply?.selectedRowId || resolveRowTitle(msg.listResponseMessage.title)
  }
  // Older button formats, just in case
  if (msg.buttonsResponseMessage) return msg.buttonsResponseMessage.selectedButtonId || ''
  if (msg.templateButtonReplyMessage) return msg.templateButtonReplyMessage.selectedId || ''

  return ''
}

const HELP = [
  `*${BOT_NAME}*`,
  '',
  'Commands:',
  '.menu – main menu (image + list)',
  '.btn – quick-reply buttons',
  '.btn cta – link + copy buttons',
  '.btn call – link + call buttons',
  '.btn ctatest – 4 CTA variants (find which one draws on iPhone)',
  '.btn media – buttons with an image header',
  '.btn video – buttons with a video header (needs DEMO_VIDEO)',
  '.btn doc – buttons with a document header (needs DEMO_DOC)',
  '.template – old templateButtons format (converted)',
  '.list – image + list (image message, then list)',
  '.list text – the same menu as plain text (works on every client)',
  '.list test – 4 list variants (find which one draws on iPhone)',
  '.list full – image + list in ONE message (native)',
  '.list plain – text-only list',
  '.select – image + select menu',
  '.select native – native single_select (experimental)',
  '.carousel – scrolling cards',
  '.carousel cta – scrolling cards with link buttons',
  '.poll – poll',
  '.poll multi – multi-choice poll',
  '.location – location pin',
  '.contact – contact card',
  '.react – react to your message',
  '.all – send EVERY demo above (buttons, lists, template, carousel, polls)',
  '.ping  .time  .about  .help'
].join('\n')

// Rows are reused by .menu, .list and .select. Row ids are commands, so a tap runs that command.
const TOOL_SECTIONS = [
  {
    title: 'Tools',
    rows: [
      { id: '.ping', title: '🏓 Ping', description: 'Check if the bot is alive' },
      { id: '.time', title: '⏰ Time', description: 'Show server time' }
    ]
  },
  {
    title: 'More',
    rows: [
      { id: '.btn', title: '🔘 Buttons', description: 'Send the button demo' },
      { id: '.about', title: 'ℹ️ About', description: 'What this bot is' }
    ]
  }
]

// Main menu: 10 rows total, the most a WhatsApp list is guaranteed to show.
const MENU_SECTIONS = [
  {
    title: 'Buttons',
    rows: [
      { id: '.btn', title: '🔘 Quick replies', description: 'Ping / Time / List buttons' },
      { id: '.btn cta', title: '🔗 Link + copy', description: 'Open a link or copy a code' },
      { id: '.btn media', title: '🖼️ Image buttons', description: 'Buttons under a picture' }
    ]
  },
  {
    title: 'Lists & cards',
    rows: [
      { id: '.list', title: '📋 Image + list', description: 'Picture with a list menu' },
      { id: '.select', title: '🧭 Select menu', description: 'Picture with a select menu' },
      { id: '.carousel', title: '🎠 Carousel', description: 'Swipeable cards' }
    ]
  },
  {
    title: 'Extras',
    rows: [
      { id: '.poll', title: '📊 Poll', description: 'Which device are you on?' },
      { id: '.location', title: '📍 Location', description: 'Send a map pin' },
      { id: '.contact', title: '👤 Contact', description: 'Send a contact card' },
      { id: '.template', title: '🛍️ Template', description: 'Old templateButtons format' }
    ]
  }
]

async function handleCommand (sock, m, text) {
  const jid = m.key.remoteJid
  const [cmd, ...args] = text.slice(PREFIX.length).trim().split(/\s+/)
  const sub = (args[0] || '').toLowerCase()
  const reply = (t) => sock.sendMessage(jid, { text: t }, { quoted: m })
  const quoted = { quoted: m }

  switch (cmd.toLowerCase()) {
    case 'btn': {
      if (sub === 'cta') {
        // Link + copy buttons. Keep CTA buttons to 2 and don't mix with quick replies.
        await sendButtons(sock, jid, {
          title: '🔗 Links',
          text: 'Open the site or copy the code.',
          footer: BOT_NAME,
          buttons: [
            btn.url('Open GitHub', 'https://github.com/WhiskeySockets/Baileys'),
            btn.copy('Copy code', 'BAILEYS-2026')
          ]
        }, quoted)
        break
      }
      if (sub === 'ctatest') {
        // Diagnostic: the same two CTA buttons sent 4 ways. Open this chat on the iPhone
        // that shows nothing for `.btn cta` and see which of A-D draw. Tell me the letters.
        // (Run it in a 1:1 chat - the bot node is never sent to groups.)
        const variants = [
          ['A', 'bot node only (the new default)', { bot: true }],
          ['B', 'bot node + params {}', { bot: true, params: true }],
          ['C', 'bot node + viewOnce wrapper', { bot: true, wrap: true }],
          ['D', 'old behaviour (no bot node)', { bot: false }]
        ]
        for (const [id, label, compat] of variants) {
          await sendButtons(sock, jid, {
            title: `CTA test ${id}`,
            text: label,
            footer: BOT_NAME,
            compat,
            buttons: [
              btn.url('Open GitHub', 'https://github.com/WhiskeySockets/Baileys'),
              btn.copy('Copy code', 'BAILEYS-2026')
            ]
          }, quoted)
          await new Promise((r) => setTimeout(r, 800))
        }
        break
      }
      if (sub === 'call') {
        await sendButtons(sock, jid, {
          title: '📞 Contact',
          text: 'Visit the site or call us.',
          footer: BOT_NAME,
          buttons: [
            btn.url('Open site', 'https://example.com'),
            btn.call('Call us', '+15551234567') // put a real number here
          ]
        }, quoted)
        break
      }
      if (sub === 'media') {
        // Image header + up to 3 quick replies.
        await sendButtons(sock, jid, {
          title: '🖼️ With image',
          text: 'Buttons under a picture.',
          footer: BOT_NAME,
          media: { image: DEMO_IMAGE },
          buttons: [
            btn.reply('🏓 Ping', '.ping'),
            btn.reply('⏰ Time', '.time')
          ]
        }, quoted)
        break
      }
      if (sub === 'video') {
        if (!DEMO_VIDEO) return reply('🎬 Set DEMO_VIDEO to a direct .mp4 URL first, e.g.\nDEMO_VIDEO=https://example.com/clip.mp4 npm start')
        await sendButtons(sock, jid, {
          title: '🎬 With video',
          text: 'Buttons under a video.',
          footer: BOT_NAME,
          media: { video: DEMO_VIDEO },
          buttons: [
            btn.reply('🏓 Ping', '.ping'),
            btn.reply('⏰ Time', '.time')
          ]
        }, quoted)
        break
      }
      if (sub === 'doc') {
        if (!DEMO_DOC) return reply('📄 Set DEMO_DOC to a direct file URL (.pdf recommended) first, e.g.\nDEMO_DOC=https://example.com/menu.pdf npm start')
        await sendButtons(sock, jid, {
          title: '📄 With document',
          text: 'Buttons under a file.',
          footer: BOT_NAME,
          media: { document: DEMO_DOC, mimetype: DOC_MIME, fileName: DOC_NAME },
          buttons: [
            btn.reply('🏓 Ping', '.ping'),
            btn.reply('⏰ Time', '.time')
          ]
        }, quoted)
        break
      }
      // Up to 3 quick replies renders reliably on every client
      await sendButtons(sock, jid, {
        title: '👋 Hello!',
        text: 'Tap a button below.',
        footer: BOT_NAME,
        buttons: [
          btn.reply('🏓 Ping', '.ping'),
          btn.reply('⏰ Time', '.time'),
          btn.reply('📋 Open list', '.list')
        ]
      }, quoted)
      break
    }

    case 'template': {
      // Same shape as the old Baileys `templateButtons`, sent as native-flow buttons.
      await sendTemplate(sock, jid, {
        title: '🛍️ Template',
        text: 'This was written in the old templateButtons format.',
        footer: BOT_NAME,
        templateButtons: [
          { index: 1, urlButton: { displayText: '🌐 Open site', url: 'https://example.com' } },
          { index: 2, callButton: { displayText: '📞 Call us', phoneNumber: '+15551234567' } }
        ]
      }, quoted)
      break
    }

    case 'menu': {
      await sendListWithImage(sock, jid, {
        media: { image: DEMO_IMAGE },
        title: `🤖 ${BOT_NAME}`,
        text: 'Pick a demo from the menu.',
        footer: BOT_NAME,
        buttonText: 'Open menu',
        sections: MENU_SECTIONS
      }, quoted)
      break
    }

    case 'list': {
      const data = {
        title: '📋 Main menu',
        text: 'Choose an option from the list.',
        footer: BOT_NAME,
        buttonText: 'View options',
        sections: TOOL_SECTIONS
      }
      if (sub === 'text') await reply(listToText(data))
      else if (sub === 'test') {
        // Diagnostic: the same list sent 4 ways. Open this chat on the iPhone that shows
        // nothing for `.list` and note which of A-D draw.
        // (Run it in a 1:1 chat - the bot node is never sent to groups.)
        const variants = [
          ['A', 'classic list + bot node (the new default)', () => sendList(sock, jid, { ...data, title: 'List test A', compat: { bot: true } }, quoted)],
          ['B', 'classic list, no bot node (old behaviour)', () => sendList(sock, jid, { ...data, title: 'List test B', compat: { bot: false } }, quoted)],
          ['C', 'classic list + bot node + viewOnce wrapper', () => sendList(sock, jid, { ...data, title: 'List test C', compat: { bot: true, wrap: true } }, quoted)],
          ['D', 'native single_select + bot node', () => sendSelect(sock, jid, { ...data, title: 'List test D', native: true, compat: { bot: true } }, quoted)]
        ]
        for (const [id, label, send] of variants) {
          await reply(`${id}: ${label}`)
          await send()
          await sleep(800)
        }
      } else if (sub === 'plain') await sendList(sock, jid, data, quoted)
      // "full": image header + list in a single native message (test on your own devices)
      else if (sub === 'full') await sendListWithImage(sock, jid, { ...data, media: { image: DEMO_IMAGE }, single: true }, quoted)
      else await sendListWithImage(sock, jid, { ...data, media: { image: DEMO_IMAGE } }, quoted)
      break
    }

    case 'select': {
      // Default works everywhere (image + classic list). ".select native" sends a real
      // native-flow single_select, which only some clients render.
      await sendSelect(sock, jid, {
        title: '🧭 Select menu',
        text: 'Pick one option from the menu.',
        footer: BOT_NAME,
        buttonText: 'View options',
        media: { image: DEMO_IMAGE },
        native: sub === 'native',
        sections: [
          {
            title: 'Tools',
            highlight: 'Popular',
            rows: [
              { id: '.ping', title: '🏓 Ping', description: 'Check if the bot is alive' },
              { id: '.time', title: '⏰ Time', description: 'Show server time' }
            ]
          },
          {
            title: 'More',
            rows: [
              { id: '.about', title: 'ℹ️ About', description: 'What this bot is' }
            ]
          }
        ]
      }, quoted)
      break
    }

    case 'carousel': {
      const card = (n, title, text, button) => ({ image: `${DEMO_IMAGE}?random=${n}`, title, text, buttons: [button] })
      const cards = sub === 'cta'
        ? [
            card(1, 'GitHub', 'Baileys on GitHub', btn.url('🌐 Open', 'https://github.com/WhiskeySockets/Baileys')),
            card(2, 'Website', 'Visit the demo site', btn.url('🌐 Open', 'https://example.com')),
            card(3, 'Node.js', 'Get Node.js', btn.url('🌐 Open', 'https://nodejs.org'))
          ]
        : [
            card(1, 'Card 1', 'Ping the bot', btn.reply('🏓 Ping', '.ping')),
            card(2, 'Card 2', 'Show the time', btn.reply('⏰ Time', '.time')),
            card(3, 'Card 3', 'About this bot', btn.reply('ℹ️ About', '.about'))
          ]
      await sendCarousel(sock, jid, {
        text: 'Swipe through the cards 👉',
        footer: BOT_NAME,
        cards
      }, quoted)
      break
    }

    case 'poll': {
      const multi = sub === 'multi'
      await sendPoll(sock, jid, {
        name: multi ? 'Which devices do you use?' : 'Which device are you on?',
        options: ['Android', 'iPhone', 'Web / Desktop'],
        selectableCount: multi ? 3 : 1
      }, quoted)
      break
    }

    case 'location': {
      // Replace with your own coordinates.
      await sock.sendMessage(jid, {
        location: {
          degreesLatitude: 48.8584,
          degreesLongitude: 2.2945,
          name: BOT_NAME,
          address: 'Champ de Mars, Paris'
        }
      }, quoted)
      break
    }

    case 'contact': {
      // Replace the name and number with your own.
      const number = '15551234567'
      const vcard = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${BOT_NAME}`,
        'ORG:VihangaMD;',
        `TEL;type=CELL;type=VOICE;waid=${number}:+${number}`,
        'END:VCARD'
      ].join('\n')
      await sock.sendMessage(jid, {
        contacts: { displayName: BOT_NAME, contacts: [{ vcard }] }
      }, quoted)
      break
    }

    case 'react': {
      await sock.sendMessage(jid, { react: { text: '❤️', key: m.key } })
      break
    }

    case 'all': return runAll(sock, m)

    case 'ping': return reply('🏓 Pong!')
    case 'time': return reply(`⏰ ${new Date().toLocaleString()}`)
    case 'about': return reply(`ℹ️ *${BOT_NAME}* - demo bot for Baileys buttons, lists, templates, carousels and polls.`)
    case 'help': return reply(HELP)
  }
}

// ---------------------------------------------------------------------------
// .all - send every demo, one after another
// ---------------------------------------------------------------------------

// Each entry is a normal command (without the prefix), so .all always stays in sync with
// the individual commands. To add a demo to .all, add its command here.
const ALL_DEMOS = [
  // buttons
  'btn', 'btn cta', 'btn call', 'btn media', 'btn video', 'btn doc',
  // template
  'template',
  // lists
  'list', 'list full', 'list plain', 'list text', 'select', 'select native',
  // carousel
  'carousel', 'carousel cta',
  // polls
  'poll', 'poll multi'
]

// Pause between demos so messages arrive in order and WhatsApp isn't flooded.
// Raise it with ALL_DELAY_MS=2000 if you see messages arriving out of order.
const ALL_DELAY_MS = Number(process.env.ALL_DELAY_MS) || 1000
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const allRunning = new Set() // chats where .all is currently running

async function runAll (sock, m) {
  const jid = m.key.remoteJid
  const say = (text) => sock.sendMessage(jid, { text }, { quoted: m })

  if (allRunning.has(jid)) return say('⏳ .all is already running in this chat.')
  allRunning.add(jid)

  const failed = []
  try {
    await say(`🚀 Sending ${ALL_DEMOS.length} demos...`)
    for (const demo of ALL_DEMOS) {
      try {
        await handleCommand(sock, m, PREFIX + demo)
      } catch (err) {
        // One broken demo must not stop the rest
        console.error(`.all - ${PREFIX}${demo} failed:`, err)
        failed.push(`${PREFIX}${demo} - ${err.message}`)
      }
      await sleep(ALL_DELAY_MS)
    }
    const lines = [`✅ Done: ${ALL_DEMOS.length - failed.length}/${ALL_DEMOS.length} demos sent.`]
    if (failed.length) lines.push('', '❌ Failed:', ...failed)
    await say(lines.join('\n'))
  } finally {
    allRunning.delete(jid)
  }
}

async function startBot () {
  reconnecting = false
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR)

  let version
  try {
    const latest = await fetchLatestBaileysVersion()
    version = latest.version
    console.log(`ℹ️  WA Web version ${version.join('.')} (latest: ${latest.isLatest})`)
  } catch (err) {
    console.log('⚠️  Could not fetch latest WA version, using Baileys default:', err.message)
  }

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger,
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false
  })

  sock.ev.on('creds.update', saveCreds)

  // Pairing code login (optional)
  if (process.env.PHONE && !state.creds.registered) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(process.env.PHONE.replace(/\D/g, ''))
        console.log(`🔑 Pairing code: ${code}`)
      } catch (err) {
        // Must not crash the process: an unhandled rejection here would kill the bot before login
        console.log('❌ Could not get a pairing code:', err.message)
        console.log('   Check PHONE (country code, digits only) or unset it to use the QR instead.')
      }
    }, 3000)
  }

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr && !process.env.PHONE) {
      console.log('📱 Scan this QR in WhatsApp > Linked devices:')
      qrcode.generate(qr, { small: true })
    }
    if (connection === 'open') {
      retries = 0
      console.log('✅ Connected as', sock.user.id)
    }
    if (connection !== 'close' || reconnecting) return

    const err = lastDisconnect?.error
    const code = err?.output?.statusCode
    console.log(`⚠️  Connection closed - code: ${code ?? 'none'} - ${err?.message || 'no message'}`)

    // 405 before login = stale/half-finished session or rejected version.
    // A never-paired auth folder holds nothing worth keeping, so wipe it once and retry.
    if (code === 405 && !state.creds.registered && !clearedOnce) {
      clearedOnce = true
      fs.rmSync(AUTH_DIR, { recursive: true, force: true })
      console.log(`🧹 Cleared unpaired ${AUTH_DIR} folder, retrying once...`)
      return scheduleRestart(2000)
    }

    switch (code) {
      case DisconnectReason.loggedOut: // 401
        console.log(`❌ Logged out. Delete the ${AUTH_DIR} folder and run again to re-link.`)
        return process.exit(1)
      case 403:
        console.log('❌ 403 Forbidden - this number is banned or restricted by WhatsApp.')
        return process.exit(1)
      case 405:
        console.log('❌ 405 Connection Failure - WhatsApp rejected this connection.')
        console.log('   1) npm install @whiskeysockets/baileys@latest')
        console.log(`   2) delete the ${AUTH_DIR} folder`)
        console.log('   3) try another network (VPN/datacenter IPs are often blocked)')
        return process.exit(1)
      case DisconnectReason.connectionReplaced: // 440
        console.log('❌ Another instance of this bot logged in with the same session. Close it first.')
        return process.exit(1)
      case DisconnectReason.restartRequired: // 515 - normal right after scanning the QR
        console.log('🔁 Restart required after pairing, reconnecting...')
        return scheduleRestart(0)
    }

    retries++
    if (retries > 5) {
      console.log('❌ Gave up after 5 attempts. Run with LOG_LEVEL=debug to see details.')
      return process.exit(1)
    }
    const delay = Math.min(30000, 2000 * 2 ** (retries - 1))
    console.log(`🔄 Reconnecting in ${delay / 1000}s (attempt ${retries}/5)...`)
    scheduleRestart(delay)
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return
    for (const m of messages) {
      if (!m.message || m.key.remoteJid === 'status@broadcast') continue
      const text = getText(m).trim()
      if (!text.startsWith(PREFIX)) continue
      try {
        await handleCommand(sock, m, text)
      } catch (err) {
        console.error('Command error:', err)
      }
    }
  })
}

// Only one reconnect at a time, so we never end up with two sockets fighting over auth_info
function scheduleRestart (ms) {
  if (reconnecting) return
  reconnecting = true
  setTimeout(() => startBot().catch((e) => { console.error('Start failed:', e); process.exit(1) }), ms)
}

// A failed send or a bad payload must never take the whole bot down
process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err))
process.on('uncaughtException', (err) => console.error('Uncaught exception:', err))

startBot().catch((e) => { console.error('Start failed:', e); process.exit(1) })