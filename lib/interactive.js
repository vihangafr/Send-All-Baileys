// lib/interactive.js
// Buttons, lists, templates, carousels and polls for Baileys v7.
//
// How it works: plain sock.sendMessage() can't send working buttons. WhatsApp only
// renders them when the stanza carries a <biz> node, so we build the message
// ourselves and push the node in through relayMessage's `additionalNodes` option.
// No patching of Baileys internals.
//
// Exports
//   btn                     button builders: btn.reply / btn.url / btn.copy / btn.copyLink / btn.call
//   isIOS                   was this message sent from an iPhone?
//   getTapId                id of the button / list row a user tapped
//   sendButtons             native-flow buttons (optional image/video/document header)
//   sendTemplate            old `templateButtons` shape -> converted to native-flow buttons
//   sendList                classic single-select list (legacy listMessage, renders everywhere)
//   sendSelect              select menu. Default = image/video header + classic list (works on
//                           every client). { native: true } = real native-flow single_select.
//   sendListWithImage       image / video / document card followed by a classic list
//   sendCarousel            horizontally scrolling cards, each with image/video + buttons
//   sendPoll                regular WhatsApp poll

import { generateWAMessageFromContent, prepareWAMessageMedia, getDevice, normalizeMessageContent } from '@whiskeysockets/baileys'
import { randomBytes } from 'node:crypto'

// Only real 1:1 chats get the <bot> node (never groups, channels, broadcasts or status).
const isUserChat = (jid) => /@(s\.whatsapp\.net|lid|c\.us)$/.test(jid)

// ---------------------------------------------------------------------------
// Stanza nodes
// ---------------------------------------------------------------------------

// <biz actual_actors="2" host_storage="2" privacy_mode_ts="...">
//   child
//   <quality_control decision_id="..." source_type="third_party"><decision_source value="df"/></quality_control>
// </biz>
// This full shape is the one reported to render buttons and lists on iOS; a bare <biz>
// is only known to work on Android and Web.
const bizNode = (child) => ({
  tag: 'biz',
  attrs: {
    actual_actors: '2',
    host_storage: '2',
    privacy_mode_ts: String(Math.floor(Date.now() / 1000))
  },
  content: [
    child,
    {
      tag: 'quality_control',
      attrs: { decision_id: randomBytes(20).toString('hex'), source_type: 'third_party' },
      content: [{ tag: 'decision_source', attrs: { value: 'df' } }]
    }
  ]
})

// <interactive type="native_flow" v="1"><native_flow v="9" name="mixed"/></interactive>
// "mixed" is the one flow name receivers accept for every button type.
// flow 'button' names the flow after the first button instead (<native_flow name="cta_copy"/>),
// which is how WhatsApp Web labels its own messages. Some clients are pickier about it.
const buttonsBizNode = (flow = 'mixed', firstButton) => bizNode({
  tag: 'interactive',
  attrs: { type: 'native_flow', v: '1' },
  content: [{
    tag: 'native_flow',
    attrs: flow === 'button' && firstButton && firstButton !== 'single_select'
      ? { name: firstButton }
      : { v: '9', name: 'mixed' }
  }]
})

// <list type="product_list" v="2"/>
const listBizNode = () => bizNode({ tag: 'list', attrs: { type: 'product_list', v: '2' } })

// <bot biz_bot="1"/> marks the message as coming from a business bot. OFF by default.
// Turn it on for every message with BTN_BOT_NODE=1, or per message with { bot: true }.
// It goes before <biz> and only into 1:1 chats.
const botNode = () => ({ tag: 'bot', attrs: { biz_bot: '1' } })

function stanzaNodes (jid, biz, bot = process.env.BTN_BOT_NODE === '1') {
  const nodes = []
  if (bot && isUserChat(jid)) nodes.push(botNode())
  nodes.push(biz)
  return nodes
}

// ---------------------------------------------------------------------------
// Button builders
// ---------------------------------------------------------------------------

const json = (o) => JSON.stringify(o)
const LINK_SAFE_CODE = /^[\w-]{1,64}$/

/** True when message `m` was sent from an iPhone (read from the shape of its message id). */
export const isIOS = (m) => getDevice(m?.key?.id || '') === 'ios'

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
  /**
   * Copies `code` to the clipboard.
   * Regular WhatsApp for iPhone does not draw the native copy button, so pass
   * { ios: true } (e.g. { ios: isIOS(m) }) when the reader is on an iPhone: the button is
   * then sent as a copy link, which every iPhone app shows. Codes the link can't carry
   * (spaces, symbols, over 64 characters) stay a native copy button.
   */
  copy: (text, code, { ios = false } = {}) => {
    if (!text || !code) throw new Error('btn.copy(text, code): both are required')
    const value = String(code)
    if (ios && LINK_SAFE_CODE.test(value)) return btn.copyLink(text, value)
    // The code goes in both id and copy_code, so a client reading either key copies the real value.
    return { name: 'cta_copy', buttonParamsJson: json({ display_text: text, id: value, copy_code: value }) }
  },
  /**
   * Copy button built as a link button pointing at WhatsApp's own one-time-code copy link
   * (the one official "copy code" templates use). Shows on iPhone, where btn.copy does not.
   * Letters, digits, dashes and underscores only, 1-64 characters.
   */
  copyLink: (text, code) => {
    const value = String(code || '')
    if (!text || !LINK_SAFE_CODE.test(value)) throw new Error('btn.copyLink(text, code): code must be 1-64 letters, digits, - or _')
    const url = `https://www.whatsapp.com/otp/code/?otp_type=COPY_CODE&code=otp${value}`
    return { name: 'cta_url', buttonParamsJson: json({ display_text: text, url, merchant_url: url }) }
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

async function relayInteractive (sock, jid, interactiveMessage, options = {}) {
  const content = {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      messageSecret: randomBytes(32) // real WA clients always set this on interactive messages
    },
    // Sent directly - NOT wrapped in viewOnceMessage (that wrapper hides buttons on Web/Desktop/iOS)
    interactiveMessage
  }

  const msg = generateWAMessageFromContent(jid, content, {
    userJid: sock.user.id,
    quoted: options.quoted
  })

  const flow = options.flow || process.env.BTN_FLOW_NAME || 'mixed'
  const firstButton = interactiveMessage.nativeFlowMessage?.buttons?.[0]?.name

  await sock.relayMessage(jid, msg.message, {
    messageId: msg.key.id,
    additionalNodes: stanzaNodes(jid, buttonsBizNode(flow, firstButton), options.bot)
  })
  return msg
}

// messageParamsJson is left out on purpose: '' is not valid JSON, and a client that
// parses it strictly can refuse the whole message.
function nativeFlow (buttons) {
  return { buttons, messageVersion: 1 }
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
 * @param {{ quoted?: object, flow?: 'mixed' | 'button', bot?: boolean }} [options]
 *   flow / bot change how the message is labelled on the wire (see buttonsBizNode and botNode).
 *   Leave them alone unless a button type is missing on one of your devices.
 */
export async function sendButtons (sock, jid, data, options = {}) {
  const { title = '', text, footer = '', buttons = [], media, strict = true } = data
  if (!text) throw new Error('sendButtons: "text" is required')

  const native = buttons.map(toNativeButton)
  try { checkButtons(native, strict) } catch (e) { throw new Error('sendButtons: ' + e.message) }

  const interactiveMessage = { body: { text }, nativeFlowMessage: nativeFlow(native) }
  const header = await buildHeader(sock, { title, media })
  if (header) interactiveMessage.header = header
  if (footer) interactiveMessage.footer = { text: footer }

  return relayInteractive(sock, jid, interactiveMessage, options)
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

function checkSections (fn, sections) {
  if (!sections.length) throw new Error(`${fn}: at least one section is required`)
  let total = 0
  for (const s of sections) {
    if (!s.rows?.length) throw new Error(`${fn}: section "${s.title}" has no rows`)
    for (const r of s.rows) {
      if (!r.id || !r.title) throw new Error(`${fn}: every row needs an id and a title`)
      total++
    }
  }
  if (total > 10) console.warn(`⚠️  ${fn}: ${total} rows - WhatsApp lists are only guaranteed up to 10 rows total`)
}

/**
 * Send a single-select list.
 * Uses the legacy listMessage (SINGLE_SELECT) because it renders on every client.
 * @param {{ title?: string, text: string, footer?: string, buttonText?: string,
 *           sections: Array<{ title: string, rows: Array<{ id: string, title: string, description?: string }> }> }} data
 */
export async function sendList (sock, jid, data, options = {}) {
  const { title = '', text, footer = '', buttonText = 'Open menu', sections = [] } = data
  if (!text) throw new Error('sendList: "text" is required')
  checkSections('sendList', sections)

  const content = {
    messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
    listMessage: {
      title,
      description: text,
      buttonText,
      footerText: footer,
      listType: 1, // SINGLE_SELECT
      sections: sections.map((s) => ({
        title: s.title,
        rows: s.rows.map((r) => ({ rowId: r.id, title: r.title, description: r.description || '' }))
      }))
    }
  }

  const msg = generateWAMessageFromContent(jid, content, {
    userJid: sock.user.id,
    quoted: options.quoted
  })

  await sock.relayMessage(jid, msg.message, {
    messageId: msg.key.id,
    additionalNodes: stanzaNodes(jid, listBizNode())
  })
  return msg
}

// ---------------------------------------------------------------------------
// Image + list
// ---------------------------------------------------------------------------

/**
 * Media card + classic list.
 *
 * WhatsApp's classic list message has no media header, and the native-flow
 * single_select (the only list that can carry an image) is not rendered by every
 * client. So the media goes out first as a normal image/video/document message and the
 * list follows right under it. Both halves are plain, proven message types, so this
 * looks the same on Android, iOS and Web/Desktop.
 *
 * @param {{ media: { image?: any, video?: any, document?: any, mimetype?: string, fileName?: string },
 *           caption?: string, title?: string, text: string, footer?: string, buttonText?: string,
 *           sections: Array<{ title: string, rows: Array<{ id: string, title: string, description?: string }> }> }} data
 * caption defaults to the bold title. The list itself carries text, footer and the button.
 *
 * { single: true } sends ONE message instead (image header + native single_select). That
 * form is not rendered by iOS, so only use it when you know the recipients are on
 * Android or Web.
 */
export async function sendListWithImage (sock, jid, data, options = {}) {
  const { media, caption, title = '', single = false, ...listData } = data
  if (!media) throw new Error('sendListWithImage: "media" is required ({ image } | { video } | { document })')
  if (!listData.text) throw new Error('sendListWithImage: "text" is required')
  checkSections('sendListWithImage', listData.sections || [])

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
 * The id of the button or list row the user tapped, or '' when message `m` is not a tap.
 * Covers quick-reply buttons, classic list rows, native menu rows and the older formats.
 */
export function getTapId (m) {
  const msg = normalizeMessageContent(m?.message)
  if (!msg) return ''

  if (msg.interactiveResponseMessage) {
    const res = msg.interactiveResponseMessage
    let p = {}
    try { p = JSON.parse(res.nativeFlowResponseMessage?.paramsJson) || {} } catch {}
    // Apps differ in which key carries the id
    const id = p.id ?? p.rowId ?? p.row_id ?? p.selectedRowId ?? p.selected_row_id ?? p.button_id
    return id ? String(id) : resolveRowTitle(p.title ?? p.display_text) || resolveRowTitle(res.body?.text)
  }
  if (msg.listResponseMessage) return msg.listResponseMessage.singleSelectReply?.selectedRowId || ''
  if (msg.buttonsResponseMessage) return msg.buttonsResponseMessage.selectedButtonId || ''
  if (msg.templateButtonReplyMessage) return msg.templateButtonReplyMessage.selectedId || ''
  return ''
}

/**
 * Select menu.
 *
 * Default (native: false): same as sendListWithImage when `media` is given, otherwise a
 * plain classic list. Works on Android, iOS and Web/Desktop. A section's `highlight`
 * has no classic equivalent, so it is shown next to the section title.
 *
 * { native: true }: real native-flow single_select button (optional media header and a
 * highlight badge per section). Renders on Android and Web; iOS does not render it,
 * so keep the default for anything iPhone users need to see.
 *
 * @param {{ title?: string, text: string, footer?: string, buttonText?: string, media?: object, native?: boolean,
 *           sections: Array<{ title: string, highlight?: string,
 *                             rows: Array<{ id: string, title: string, description?: string, header?: string }> }> }} data
 */
export async function sendSelect (sock, jid, data, options = {}) {
  const { title = '', text, footer = '', buttonText = 'Open menu', sections = [], media, native = false } = data
  if (!text) throw new Error('sendSelect: "text" is required')
  checkSections('sendSelect', sections)

  if (!native) {
    const listData = {
      title,
      text,
      footer,
      buttonText,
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

  return relayInteractive(sock, jid, interactiveMessage, options)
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
  const { title = '', text, footer = '', cards = [], strict = true } = data
  if (!text) throw new Error('sendCarousel: "text" is required')
  if (!cards.length || cards.length > 10) throw new Error('sendCarousel: 1 to 10 cards are required')

  const kind = cards[0].video ? 'video' : 'image'
  cards.forEach((c, i) => {
    if (!c[kind]) throw new Error(`sendCarousel: card ${i + 1} needs "${kind}" (all cards must use the same media type)`)
    if (!c.text) throw new Error(`sendCarousel: card ${i + 1} needs "text"`)
  })

  const builtCards = await Promise.all(cards.map(async (c, i) => {
    const native = (c.buttons || []).map(toNativeButton)
    try { checkButtons(native, strict) } catch (e) { throw new Error(`sendCarousel: card ${i + 1}: ${e.message}`) }
    const media = await prepareMedia(sock, { [kind]: c[kind] }, { allowDocument: false })
    const card = {
      header: { title: c.title || '', hasMediaAttachment: true, ...media },
      body: { text: c.text },
      nativeFlowMessage: nativeFlow(native)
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

  return relayInteractive(sock, jid, interactiveMessage, options)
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