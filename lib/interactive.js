// lib/interactive.js
// Buttons, lists, templates, carousels and polls for Baileys v7.
//
// How it works: plain sock.sendMessage() can't send working buttons. WhatsApp only
// renders them when the stanza carries a <biz> node, so we build the message
// ourselves and push the node in through relayMessage's `additionalNodes` option.
// No patching of Baileys internals.
//
// Exports
//   btn                     button builders: btn.reply / btn.url / btn.copy / btn.call
//   sendButtons             native-flow buttons (optional image/video/document header)
//   sendTemplate            old `templateButtons` shape -> converted to native-flow buttons
//   sendList                classic single-select list (legacy listMessage). In 1:1 chats it carries the
//                           <bot biz_bot="1"/> node, which iOS consumer WhatsApp needs to draw it.
//   listToText              turn list sections into a plain-text menu (works on every client)
//   sendSelect              select menu. Default = image/video header + classic list (works on
//                           every client). { native: true } = real native-flow single_select.
//   sendListWithImage       list with an image / video / document header.
//                           Default = media message + classic list (renders everywhere).
//                           { single: true } = ONE message: media header + native single_select.
//   sendCarousel            horizontally scrolling cards, each with image/video + buttons
//   sendPoll                regular WhatsApp poll

import { generateWAMessageFromContent, prepareWAMessageMedia } from '@whiskeysockets/baileys'
import { randomBytes } from 'node:crypto'

const isPrivate = (jid) => jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')

// ---------------------------------------------------------------------------
// <biz> nodes
// ---------------------------------------------------------------------------

// <biz><interactive type="native_flow" v="1"><native_flow v="9" name="mixed"/></interactive></biz>
const buttonsBizNode = () => ({
  tag: 'biz',
  attrs: {},
  content: [{
    tag: 'interactive',
    attrs: { type: 'native_flow', v: '1' },
    content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }]
  }]
})

// <biz><list type="product_list" v="2"/></biz>
const listBizNode = () => ({
  tag: 'biz',
  attrs: {},
  content: [{ tag: 'list', attrs: { type: 'product_list', v: '2' } }]
})

// <bot biz_bot="1"/> marks the message as coming from a business bot.
//   - Quick-reply buttons render fine on every client WITHOUT it, so they don't get it.
//   - CTA buttons (url / copy / call) are different: iOS consumer WhatsApp does not draw
//     them without it (iOS WhatsApp Business and Android do), so CTA messages in 1:1
//     chats get it by default. Side effect: WhatsApp shows a small AI sparkle badge.
//   - Never sent to groups, newsletters or broadcasts.
const botNode = () => ({ tag: 'bot', attrs: { biz_bot: '1' } })

// Per-message compat flags. Defaults are chosen from the buttons; override per call with
// sendButtons(sock, jid, { ..., compat: { bot, wrap, params } }) or globally with env vars.
//   bot    add <bot biz_bot="1"/> in 1:1 chats      env BTN_CTA_BOT=0 turns the CTA default off
//          (BTN_BOT_NODE=1 adds it to every button message, quick replies included)
//   wrap   wrap the message in viewOnceMessage       env BTN_CTA_WRAP=1
//   params send messageParamsJson '{}' instead of '' env BTN_CTA_PARAMS=1
// `.btn ctatest` in index.js sends the combinations side by side so you can see which one
// draws on your iPhone.
const hasCtaButton = (buttons) => buttons.some((b) => String(b?.name || '').startsWith('cta_'))

function resolveCompat (hasCta, override = {}) {
  const env = process.env
  return {
    bot: override.bot ?? (hasCta ? env.BTN_CTA_BOT !== '0' : undefined),
    wrap: override.wrap ?? (hasCta && env.BTN_CTA_WRAP === '1'),
    params: override.params ?? (hasCta && env.BTN_CTA_PARAMS === '1')
  }
}

// Same idea for lists. The classic listMessage is NOT drawn by iOS consumer WhatsApp unless the
// stanza also carries <bot biz_bot="1"/> (Android, Web and iOS Business draw it either way).
// Defaults to on in 1:1 chats; override per call with { compat: { bot, wrap } } or globally:
//   LIST_BOT=0   never add the bot node to lists / native single_select
//   LIST_WRAP=1  wrap the list in viewOnceMessage (opt-in, for testing)
// `.list test` in index.js sends the combinations side by side.
function resolveListCompat (override = {}) {
  const env = process.env
  return {
    bot: override.bot ?? env.LIST_BOT !== '0',
    wrap: override.wrap ?? env.LIST_WRAP === '1'
  }
}

// ---------------------------------------------------------------------------
// Button builders
// ---------------------------------------------------------------------------

const json = (o) => JSON.stringify(o)

export const btn = {
  /** Quick reply. Tapping sends `id` back to the bot as a message. */
  reply: (text, id) => {
    if (!text || !id) throw new Error('btn.reply(text, id): both are required')
    return { name: 'quick_reply', buttonParamsJson: json({ display_text: text, id }) }
  },
  /** Opens a link. */
  url: (text, url) => {
    if (!text || !/^https?:\/\//i.test(url || '')) throw new Error('btn.url(text, url): url must start with http:// or https://')
    return { name: 'cta_url', buttonParamsJson: json({ display_text: text, url, merchant_url: url }) }
  },
  /** Copies `code` to the clipboard. */
  copy: (text, code) => {
    if (!text || !code) throw new Error('btn.copy(text, code): both are required')
    return { name: 'cta_copy', buttonParamsJson: json({ display_text: text, id: 'copy_code', copy_code: code }) }
  },
  /** Opens the dialer. Phone in international format, e.g. '+15551234567'. */
  call: (text, phone) => {
    if (!text || !/^\+?\d{6,15}$/.test(String(phone || '').replace(/[\s-]/g, ''))) {
      throw new Error('btn.call(text, phone): phone must be digits in international format, e.g. +15551234567')
    }
    return { name: 'cta_call', buttonParamsJson: json({ display_text: text, phone_number: String(phone).replace(/[\s-]/g, '') }) }
  }
}

/**
 * Convert simple { id, text } into a quick_reply button.
 * Anything that already has { name, buttonParamsJson } is passed through as-is.
 */
function toNativeButton (b) {
  if (b.name && b.buttonParamsJson) {
    try { JSON.parse(b.buttonParamsJson) } catch {
      throw new Error(`Button "${b.name}": buttonParamsJson is not valid JSON`)
    }
    return b
  }
  if (b.id && b.text) return btn.reply(b.text, b.id)
  throw new Error('Invalid button: use btn.*(...), { id, text }, or { name, buttonParamsJson }')
}

// What renders reliably on Android + iOS + Web/Desktop at the same time:
//   - up to 3 quick replies, OR up to 2 CTA buttons (url / copy / call)
//   - do not mix quick replies with CTA buttons
//   - single_select must be the only button
// strict (default) throws on a violation so you find out in testing, not from a
// silently invisible message. Pass { strict: false } to only log a warning.
const QUICK_MAX = 3
const CTA_MAX = 2

function checkButtons (buttons, strict = true) {
  if (!buttons.length) throw new Error('at least one button is required')
  const names = buttons.map((b) => b.name)
  const quick = names.filter((n) => n === 'quick_reply').length
  const cta = names.filter((n) => n.startsWith('cta_')).length
  const select = names.filter((n) => n === 'single_select').length

  const problems = []
  if (quick && cta) problems.push('quick replies and CTA (url/copy/call) buttons are mixed - iOS often hides the message')
  if (quick > QUICK_MAX) problems.push(`${quick} quick replies (max ${QUICK_MAX})`)
  if (cta > CTA_MAX) problems.push(`${cta} CTA buttons (max ${CTA_MAX})`)
  if (select && buttons.length > 1) problems.push('single_select must be the only button')

  if (problems.length) {
    const msg = `Buttons may not render on every client: ${problems.join('; ')}`
    if (strict) throw new Error(msg + '  (pass { strict: false } to send anyway)')
    console.warn('⚠️ ', msg)
  }
}

// ---------------------------------------------------------------------------
// Media headers
// ---------------------------------------------------------------------------

// string -> { url }, Buffer / { url } / { stream } pass through
const toSource = (v) => (typeof v === 'string' ? { url: v } : v)

/**
 * media: { image } | { video } | { document, mimetype?, fileName? }
 * Each value is a URL string, a Buffer, or { url }.
 */
async function prepareMedia (sock, media, { allowDocument = true } = {}) {
  const upload = sock.waUploadToServer
  if (media.image) return prepareWAMessageMedia({ image: toSource(media.image) }, { upload })
  if (media.video) return prepareWAMessageMedia({ video: toSource(media.video) }, { upload })
  if (media.document && allowDocument) {
    return prepareWAMessageMedia({
      document: toSource(media.document),
      mimetype: media.mimetype || 'application/pdf',
      fileName: media.fileName || 'file'
    }, { upload })
  }
  throw new Error(`media must contain ${allowDocument ? 'image, video or document' : 'image or video'}`)
}

async function buildHeader (sock, { title = '', media } = {}) {
  if (media) return { title, hasMediaAttachment: true, ...(await prepareMedia(sock, media)) }
  // Only include a header when it has content - empty header objects are a known
  // cause of buttons not rendering on iOS.
  if (title) return { title, hasMediaAttachment: false }
  return undefined
}

// ---------------------------------------------------------------------------
// Shared send path for everything that uses the native_flow biz node
// ---------------------------------------------------------------------------

async function relayInteractive (sock, jid, interactiveMessage, options = {}, compat = {}) {
  const inner = {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      messageSecret: randomBytes(32) // real WA clients always set this on interactive messages
    },
    interactiveMessage
  }
  // Default: sent directly. The viewOnceMessage wrapper is only used when compat.wrap is set
  // (it can hide buttons on Web/Desktop, so it stays opt-in for testing).
  const content = compat.wrap ? { viewOnceMessage: { message: inner } } : inner

  const msg = generateWAMessageFromContent(jid, content, {
    userJid: sock.user.id,
    quoted: options.quoted
  })

  const additionalNodes = [buttonsBizNode()]
  const wantBot = compat.bot ?? process.env.BTN_BOT_NODE === '1'
  if (wantBot && isPrivate(jid)) additionalNodes.push(botNode())

  await sock.relayMessage(jid, msg.message, { messageId: msg.key.id, additionalNodes })
  return msg
}

function nativeFlow (buttons, params = false) {
  return { buttons, messageParamsJson: params ? '{}' : '', messageVersion: 1 }
}

// ---------------------------------------------------------------------------
// sendButtons
// ---------------------------------------------------------------------------

/**
 * Send native-flow buttons (quick reply, url, copy, call).
 * @param {import('@whiskeysockets/baileys').WASocket} sock
 * @param {string} jid
 * @param {{ title?: string, text: string, footer?: string, buttons: Array,
 *           media?: { image?: any, video?: any, document?: any, mimetype?: string, fileName?: string },
 *           strict?: boolean }} data
 * @param {{ quoted?: object }} [options]
 */
export async function sendButtons (sock, jid, data, options = {}) {
  const { title = '', text, footer = '', buttons = [], media, strict = true, compat: compatOverride } = data
  if (!text) throw new Error('sendButtons: "text" is required')

  const native = buttons.map(toNativeButton)
  try { checkButtons(native, strict) } catch (e) { throw new Error('sendButtons: ' + e.message) }

  const compat = resolveCompat(hasCtaButton(native), compatOverride)
  const interactiveMessage = { body: { text }, nativeFlowMessage: nativeFlow(native, compat.params) }
  const header = await buildHeader(sock, { title, media })
  if (header) interactiveMessage.header = header
  if (footer) interactiveMessage.footer = { text: footer }

  return relayInteractive(sock, jid, interactiveMessage, options, compat)
}

// ---------------------------------------------------------------------------
// sendTemplate  (migration helper for the old `templateButtons` format)
// ---------------------------------------------------------------------------

/**
 * The classic templateMessage / hydratedTemplate no longer renders on current
 * WhatsApp clients, so this accepts the OLD templateButtons shape and sends it
 * as native-flow buttons instead:
 *
 *   templateButtons: [
 *     { index: 1, urlButton:        { displayText: 'Open', url: 'https://...' } },
 *     { index: 2, callButton:       { displayText: 'Call', phoneNumber: '+1555...' } },
 *     { index: 3, quickReplyButton: { displayText: 'Hi',   id: '.ping' } }
 *   ]
 *
 * Same limits as sendButtons (don't mix quick replies with url/call buttons).
 */
export async function sendTemplate (sock, jid, data, options = {}) {
  const { templateButtons = [], ...rest } = data
  if (!templateButtons.length) throw new Error('sendTemplate: "templateButtons" is required')

  const buttons = [...templateButtons]
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((t) => {
      if (t.quickReplyButton) return btn.reply(t.quickReplyButton.displayText, t.quickReplyButton.id)
      if (t.urlButton) return btn.url(t.urlButton.displayText, t.urlButton.url)
      if (t.callButton) return btn.call(t.callButton.displayText, t.callButton.phoneNumber)
      throw new Error('sendTemplate: each template button needs quickReplyButton, urlButton or callButton')
    })

  return sendButtons(sock, jid, { ...rest, buttons }, options)
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

// WhatsApp list limits. Going over does not always throw: some clients (iOS especially)
// simply draw nothing, so we warn loudly instead of failing silently.
const LIST_LIMITS = { buttonText: 20, sectionTitle: 24, rowTitle: 24, rowDescription: 72 }
const len = (v) => [...String(v || '')].length

function checkSections (fn, sections, buttonText = '') {
  if (!sections.length) throw new Error(`${fn}: at least one section is required`)
  const warn = []
  let total = 0
  for (const s of sections) {
    if (!s.rows?.length) throw new Error(`${fn}: section "${s.title}" has no rows`)
    if (len(s.title) > LIST_LIMITS.sectionTitle) warn.push(`section title "${s.title}" is over ${LIST_LIMITS.sectionTitle} chars`)
    for (const r of s.rows) {
      if (!r.id || !r.title) throw new Error(`${fn}: every row needs an id and a title`)
      if (len(r.title) > LIST_LIMITS.rowTitle) warn.push(`row title "${r.title}" is over ${LIST_LIMITS.rowTitle} chars`)
      if (len(r.description) > LIST_LIMITS.rowDescription) warn.push(`row "${r.title}": description is over ${LIST_LIMITS.rowDescription} chars`)
      total++
    }
  }
  if (len(buttonText) > LIST_LIMITS.buttonText) warn.push(`buttonText "${buttonText}" is over ${LIST_LIMITS.buttonText} chars`)
  if (total > 10) warn.push(`${total} rows - WhatsApp lists are only guaranteed up to 10 rows total`)
  for (const w of warn) console.warn(`⚠️  ${fn}: ${w} - the list may not render on some clients`)
}

/**
 * Plain-text version of a list, for clients that can't draw interactive lists.
 * Row ids are commands, so users can type them.
 */
export function listToText ({ title = '', text = '', footer = '', sections = [] }) {
  const out = []
  if (title) out.push(`*${title}*`)
  if (text) out.push(text)
  for (const s of sections) {
    out.push('', `*${s.title}*`)
    for (const r of s.rows) out.push(`• ${r.title} → ${r.id}${r.description ? ` _(${r.description})_` : ''}`)
  }
  if (footer) out.push('', `_${footer}_`)
  return out.join('\n')
}

/**
 * Send a single-select list.
 * Uses the legacy listMessage (SINGLE_SELECT) because it renders on every client.
 * In 1:1 chats it also carries <bot biz_bot="1"/>, without which iOS consumer WhatsApp hides it.
 * @param {{ title?: string, text: string, footer?: string, buttonText?: string, compat?: { bot?: boolean, wrap?: boolean },
 *           sections: Array<{ title: string, rows: Array<{ id: string, title: string, description?: string }> }> }} data
 */
export async function sendList (sock, jid, data, options = {}) {
  const { title = '', text, footer = '', buttonText = 'Open menu', sections = [], compat: compatOverride } = data
  if (!text) throw new Error('sendList: "text" is required')
  checkSections('sendList', sections, buttonText)
  const compat = resolveListCompat(compatOverride)

  // Empty strings are left out on purpose: empty fields are a known cause of lists not drawing on iOS.
  const listMessage = {
    description: text,
    buttonText,
    listType: 1, // SINGLE_SELECT
    sections: sections.map((s) => ({
      title: s.title,
      rows: s.rows.map((r) => ({
        rowId: r.id,
        title: r.title,
        ...(r.description ? { description: r.description } : {})
      }))
    }))
  }
  if (title) listMessage.title = title
  if (footer) listMessage.footerText = footer

  const inner = {
    messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
    listMessage
  }
  const content = compat.wrap ? { viewOnceMessage: { message: inner } } : inner

  const msg = generateWAMessageFromContent(jid, content, {
    userJid: sock.user.id,
    quoted: options.quoted
  })

  const additionalNodes = [listBizNode()]
  if (compat.bot && isPrivate(jid)) additionalNodes.push(botNode())

  await sock.relayMessage(jid, msg.message, { messageId: msg.key.id, additionalNodes })
  return msg
}

// ---------------------------------------------------------------------------
// Image + list
// ---------------------------------------------------------------------------

/**
 * List with an image (or video / document) header. Two modes:
 *
 * split (default, `single: false`)
 *   WhatsApp's classic list message has no media header, so the media goes out first as
 *   a normal image/video/document message and the classic list follows right under it.
 *   Both halves are plain, proven message types, so this looks the same on Android,
 *   iOS and Web/Desktop. Two messages.
 *
 * single (`single: true`)
 *   ONE message: the media is the header of a native-flow single_select, so the image,
 *   the text, the footer and the "open list" button live in the same bubble. Rows can
 *   also carry a `header`, and sections a `highlight` badge. Not every client renders
 *   native single_select, so test it on your own devices and keep split mode as the
 *   fallback. (`caption` is ignored here: the text is the message body.)
 *
 * @param {{ media: { image?: any, video?: any, document?: any, mimetype?: string, fileName?: string },
 *           single?: boolean, caption?: string, title?: string, text: string, footer?: string, buttonText?: string,
 *           sections: Array<{ title: string, highlight?: string,
 *                             rows: Array<{ id: string, title: string, description?: string, header?: string }> }> }} data
 * Split mode: caption defaults to the bold title; the list itself carries text, footer and the button.
 */
export async function sendListWithImage (sock, jid, data, options = {}) {
  const { media, caption, title = '', single = false, ...listData } = data
  if (!media) throw new Error('sendListWithImage: "media" is required ({ image } | { video } | { document })')
  if (!listData.text) throw new Error('sendListWithImage: "text" is required')
  checkSections('sendListWithImage', listData.sections || [], listData.buttonText)

  // One message: media header + native single_select (sendSelect's native path)
  if (single) return sendSelect(sock, jid, { ...listData, title, media, native: true }, options)

  const cap = caption ?? (title ? `*${title}*` : '')
  const withCaption = cap ? { caption: cap } : {}

  let content
  if (media.image) content = { image: toSource(media.image), ...withCaption }
  else if (media.video) content = { video: toSource(media.video), ...withCaption }
  else if (media.document) {
    content = {
      document: toSource(media.document),
      mimetype: media.mimetype || 'application/pdf',
      fileName: media.fileName || 'file',
      ...withCaption
    }
  } else throw new Error('sendListWithImage: media must contain image, video or document')

  await sock.sendMessage(jid, content, { quoted: options.quoted })
  // The list follows the media; it is deliberately not quoted again so the thread stays tidy.
  return sendList(sock, jid, { ...listData, title: '' })
}

// ---------------------------------------------------------------------------
// Select
// ---------------------------------------------------------------------------

// Some clients answer a native single_select tap without the row id. Remember
// title -> id for every native row we send so getText() can still resolve the tap.
const rowTitles = new Map()
export const resolveRowTitle = (title) => rowTitles.get(String(title || '').trim()) || ''

/**
 * Select menu.
 *
 * Default (native: false): same as sendListWithImage when `media` is given, otherwise a
 * plain classic list. Works on Android, iOS and Web/Desktop. A section's `highlight`
 * has no classic equivalent, so it is shown next to the section title.
 *
 * { native: true }: real native-flow single_select button (optional media header and a
 * highlight badge per section). Not every client renders this one - use it only after
 * testing on your own devices.
 *
 * @param {{ title?: string, text: string, footer?: string, buttonText?: string, media?: object, native?: boolean,
 *           sections: Array<{ title: string, highlight?: string,
 *                             rows: Array<{ id: string, title: string, description?: string, header?: string }> }> }} data
 */
export async function sendSelect (sock, jid, data, options = {}) {
  const { title = '', text, footer = '', buttonText = 'Open menu', sections = [], media, native = false, compat: compatOverride } = data
  if (!text) throw new Error('sendSelect: "text" is required')
  if (native || !media) checkSections('sendSelect', sections, buttonText)

  if (!native) {
    const listData = {
      title,
      text,
      footer,
      buttonText,
      compat: compatOverride,
      sections: sections.map((s) => ({
        title: s.highlight ? `${s.title} · ${s.highlight}` : s.title,
        rows: s.rows
      }))
    }
    return media
      ? sendListWithImage(sock, jid, { ...listData, media }, options)
      : sendList(sock, jid, listData, options)
  }

  for (const s of sections) for (const r of s.rows) rowTitles.set(r.title.trim(), r.id)

  const select = {
    name: 'single_select',
    buttonParamsJson: json({
      title: buttonText,
      sections: sections.map((s) => ({
        title: s.title,
        highlight_label: s.highlight || '',
        rows: s.rows.map((r) => ({
          header: r.header || '',
          title: r.title,
          description: r.description || '',
          id: r.id
        }))
      }))
    })
  }

  const interactiveMessage = { body: { text }, nativeFlowMessage: nativeFlow([select]) }
  const header = await buildHeader(sock, { title, media })
  if (header) interactiveMessage.header = header
  if (footer) interactiveMessage.footer = { text: footer }

  // Native single_select needs the bot node on iOS consumer WhatsApp, same as the classic list.
  return relayInteractive(sock, jid, interactiveMessage, options, resolveListCompat(compatOverride))
}

// ---------------------------------------------------------------------------
// Carousel
// ---------------------------------------------------------------------------

/**
 * Horizontally scrolling cards.
 * @param {{ title?: string, text: string, footer?: string, strict?: boolean,
 *           cards: Array<{ image?: any, video?: any, title?: string, text: string,
 *                          footer?: string, buttons: Array }> }} data
 * Rules: 1-10 cards, every card has an image (or every card has a video), 1-2 buttons per card.
 */
export async function sendCarousel (sock, jid, data, options = {}) {
  const { title = '', text, footer = '', cards = [], strict = true, compat: compatOverride } = data
  if (!text) throw new Error('sendCarousel: "text" is required')
  if (!cards.length || cards.length > 10) throw new Error('sendCarousel: 1 to 10 cards are required')

  const kind = cards[0].video ? 'video' : 'image'
  cards.forEach((c, i) => {
    if (!c[kind]) throw new Error(`sendCarousel: card ${i + 1} needs "${kind}" (all cards must use the same media type)`)
    if (!c.text) throw new Error(`sendCarousel: card ${i + 1} needs "text"`)
  })

  const compat = resolveCompat(cards.some((c) => hasCtaButton(c.buttons || [])), compatOverride)

  const builtCards = await Promise.all(cards.map(async (c, i) => {
    const native = (c.buttons || []).map(toNativeButton)
    try { checkButtons(native, strict) } catch (e) { throw new Error(`sendCarousel: card ${i + 1}: ${e.message}`) }
    const media = await prepareMedia(sock, { [kind]: c[kind] }, { allowDocument: false })
    const card = {
      header: { title: c.title || '', hasMediaAttachment: true, ...media },
      body: { text: c.text },
      nativeFlowMessage: { buttons: native, messageParamsJson: compat.params ? '{}' : '' }
    }
    if (c.footer) card.footer = { text: c.footer }
    return card
  }))

  const interactiveMessage = {
    body: { text },
    carouselMessage: { cards: builtCards, messageVersion: 1 }
  }
  if (title) interactiveMessage.header = { title, hasMediaAttachment: false }
  if (footer) interactiveMessage.footer = { text: footer }

  return relayInteractive(sock, jid, interactiveMessage, options, compat)
}

// ---------------------------------------------------------------------------
// Poll
// ---------------------------------------------------------------------------

/**
 * @param {{ name: string, options: string[], selectableCount?: number }} data
 * selectableCount: 1 = single choice (default), or up to options.length for multi-choice.
 */
export async function sendPoll (sock, jid, data, options = {}) {
  const { name, options: values = [], selectableCount = 1 } = data
  if (!name) throw new Error('sendPoll: "name" is required')
  if (values.length < 2 || values.length > 12) throw new Error('sendPoll: 2 to 12 options are required')
  if (new Set(values).size !== values.length) throw new Error('sendPoll: options must be unique')
  if (!Number.isInteger(selectableCount) || selectableCount < 1 || selectableCount > values.length) {
    throw new Error('sendPoll: selectableCount must be between 1 and the number of options')
  }
  return sock.sendMessage(jid, { poll: { name, values, selectableCount } }, { quoted: options.quoted })
}