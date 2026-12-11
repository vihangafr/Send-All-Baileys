import type { WASocket, WAMessage } from '@whiskeysockets/baileys'

/** A URL string, a Buffer, or `{ url }`. */
export type MediaSource = string | Buffer | { url: string }

export type Media =
  | { image: MediaSource }
  | { video: MediaSource }
  | { document: MediaSource, mimetype?: string, fileName?: string }

/** A built button. Create one with `btn.*`. */
export interface NativeButton {
  name: string
  buttonParamsJson: string
}

/** `{ id, text }` is turned into a quick reply. */
export type ButtonInput = NativeButton | { id: string, text: string }

export interface SendOptions {
  /** Message to reply to. */
  quoted?: WAMessage
  /** How the message is labelled for the receiving app. Default `'mixed'`. */
  flow?: 'mixed' | 'button'
  /** Add the business-bot marker (private chats only). Default off. */
  bot?: boolean
}

export interface ButtonsData {
  title?: string
  text: string
  footer?: string
  /** Up to 3 quick replies, OR up to 2 link / copy / call buttons. */
  buttons: ButtonInput[]
  media?: Media
  /** Default true: throw when a button limit is broken. false only warns. */
  strict?: boolean
}

export interface TemplateButton {
  index?: number
  quickReplyButton?: { displayText: string, id: string }
  urlButton?: { displayText: string, url: string }
  callButton?: { displayText: string, phoneNumber: string }
}

export interface TemplateData extends Omit<ButtonsData, 'buttons'> {
  templateButtons: TemplateButton[]
}

export interface Row {
  id: string
  title: string
  description?: string
  /** Native menu only. */
  header?: string
}

export interface Section {
  title: string
  /** Badge next to the section (native menu), or appended to its title (classic list). */
  highlight?: string
  rows: Row[]
}

export interface ListData {
  title?: string
  text: string
  footer?: string
  /** Default 'Open menu'. */
  buttonText?: string
  sections: Section[]
}

export interface ListWithImageData extends ListData {
  media: Media
  /** Caption of the media message. Defaults to the bold title. */
  caption?: string
  /** One message (image header + native menu) instead of two. Not shown on iPhone. */
  single?: boolean
}

export interface SelectData extends ListData {
  media?: Media
  /** Native menu in one message. Android and Web only. */
  native?: boolean
}

export interface CarouselCard {
  image?: MediaSource
  video?: MediaSource
  title?: string
  text: string
  footer?: string
  /** 1-2 buttons. */
  buttons: ButtonInput[]
}

export interface CarouselData {
  title?: string
  text: string
  footer?: string
  /** 1-10 cards, all with `image` or all with `video`. */
  cards: CarouselCard[]
  strict?: boolean
}

export interface PollData {
  name: string
  /** 2-12 unique options. */
  options: string[]
  /** 1 = single choice (default). */
  selectableCount?: number
}

export declare const btn: {
  /** Quick reply. A tap sends `id` back to the bot. */
  reply(text: string, id: string): NativeButton
  /** Opens a link. */
  url(text: string, url: string): NativeButton
  /** Copies `code`. Pass `{ ios: true }` when the reader is on an iPhone. */
  copy(text: string, code: string, options?: { ios?: boolean }): NativeButton
  /** Copy button built from a link; shows on iPhone. Code: letters, digits, `-`, `_`, max 64. */
  copyLink(text: string, code: string): NativeButton
  /** Opens the dialer. International format, e.g. '+15551234567'. */
  call(text: string, phone: string): NativeButton
}

/** True when the message was sent from an iPhone. */
export declare function isIOS (m: WAMessage): boolean
/** Id of the tapped button or list row, or '' when the message is not a tap. */
export declare function getTapId (m: WAMessage): string
/** Id of a native menu row this process sent, looked up by its title. */
export declare function resolveRowTitle (title: string): string

export declare function sendButtons (sock: WASocket, jid: string, data: ButtonsData, options?: SendOptions): Promise<WAMessage>
export declare function sendTemplate (sock: WASocket, jid: string, data: TemplateData, options?: SendOptions): Promise<WAMessage>
export declare function sendList (sock: WASocket, jid: string, data: ListData, options?: SendOptions): Promise<WAMessage>
export declare function sendListWithImage (sock: WASocket, jid: string, data: ListWithImageData, options?: SendOptions): Promise<WAMessage>
export declare function sendSelect (sock: WASocket, jid: string, data: SelectData, options?: SendOptions): Promise<WAMessage>
export declare function sendCarousel (sock: WASocket, jid: string, data: CarouselData, options?: SendOptions): Promise<WAMessage>
export declare function sendPoll (sock: WASocket, jid: string, data: PollData, options?: SendOptions): Promise<WAMessage | undefined>
