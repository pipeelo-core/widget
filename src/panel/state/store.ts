import type { ApiAttendant, ApiAuthor, ApiContact, ApiItem, ApiLink, ApiMessage, ChatSummary } from '../api/types';
import { PEAK_COUNT } from '../lib/wave';

export type SendStatus = 'sending' | 'sent' | 'failed';
export type MessageKind =
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'document'
  | 'interactive'
  | 'order_details'
  | 'location'
  | 'contacts'
  | 'reaction'
  | 'unsupported';

export interface PixDetails {
  productName: string | null;
  code: string;
  value: number | null;
}

export interface MessageLocation {
  latitude: number;
  longitude: number;
}

export interface ReplyTo {
  id: string;
  from: 'company' | 'customer';
  type: string;
  text: string | null;
}

export interface ChatMessage {
  id: string;
  chatId: string | null;
  kind: MessageKind;
  text: string | null;
  mediaUrl: string | null;
  downloadUrl: string | null;
  items: ApiItem[] | null;
  link: ApiLink | null;
  selectedValue: string | null;
  pix: PixDetails | null;
  location: MessageLocation | null;
  contacts: ApiContact[] | null;
  emoji: string | null;
  filename: string | null;
  peaks: number[] | null;
  replyTo: ReplyTo | null;
  author: ApiAuthor | null;
  from: 'company' | 'customer';
  createdAt: string;
  status: SendStatus;
  pendingFile?: File;
  localId?: string;
}

export interface ChatMeta {
  protocol: string | null;
  endedAt: string | null;
  attendant: ApiAttendant | null;
}

export interface ChatState {
  byId: Map<string, ChatMessage>;
  order: string[];
  chats: Map<string, ChatMeta>;
  nextCursor: string | null;
  historyLoaded: boolean;
  anchorChatId: string | null;
  revealed: boolean;
}

export const initialChatState: ChatState = {
  byId: new Map(),
  order: [],
  chats: new Map(),
  nextCursor: null,
  historyLoaded: false,
  anchorChatId: null,
  revealed: false,
};

export function kindFromApi(item: ApiMessage): MessageKind {
  const type = (item.type || '').toLowerCase();
  if (type === 'image' || type === 'sticker') return 'image';
  if (type === 'audio' || type === 'voice') return 'audio';
  if (type === 'video') return 'video';
  if (type === 'document') return 'document';
  if (type === 'interactive') return 'interactive';
  if (type === 'order_details') return 'order_details';
  if (type === 'text') return 'text';
  if (type === 'location') return locationFromApi(item) ? 'location' : 'unsupported';
  if (type === 'contacts') return contactsFromApi(item.contacts) ? 'contacts' : 'unsupported';
  if (type === 'reaction') return item.emoji ? 'reaction' : 'unsupported';
  if (item.media_url) return 'document';
  return item.text ? 'text' : 'unsupported';
}

function itemsFromApi(raw: ApiMessage['items']): ApiItem[] | null {
  if (!Array.isArray(raw)) return null;
  const items: ApiItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const { title, value, description } = entry;
    if (typeof title !== 'string' || typeof value !== 'string' || !title || !value) continue;
    items.push({ title, value, description: typeof description === 'string' ? description : null });
  }
  return items.length > 0 ? items : null;
}

function linkFromApi(raw: ApiMessage['link']): ApiLink | null {
  if (!raw || typeof raw !== 'object') return null;
  const { label, url } = raw;
  if (typeof label !== 'string' || !label) return null;
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
  return { label, url };
}

function locationFromApi(item: ApiMessage): MessageLocation | null {
  const { latitude, longitude } = item;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude };
}

function contactsFromApi(raw: ApiMessage['contacts']): ApiContact[] | null {
  if (!Array.isArray(raw)) return null;
  const contacts: ApiContact[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const name = typeof entry.name === 'string' && entry.name ? entry.name : null;
    const phone = typeof entry.phone === 'string' && entry.phone ? entry.phone : null;
    if (!name && !phone) continue;
    contacts.push({ name, phone });
  }
  return contacts.length > 0 ? contacts : null;
}

function peaksFromApi(raw: ApiMessage['peaks']): number[] | null {
  if (!Array.isArray(raw) || raw.length !== PEAK_COUNT) return null;
  return raw.every((peak) => typeof peak === 'number' && Number.isFinite(peak)) ? raw : null;
}

function replyToFromApi(raw: ApiMessage['reply_to']): ReplyTo | null {
  if (!raw || typeof raw !== 'object' || typeof raw.message_id !== 'string') return null;
  return {
    id: raw.message_id,
    from: raw.from === 'company' ? 'company' : 'customer',
    type: typeof raw.type === 'string' ? raw.type : '',
    text: typeof raw.text === 'string' ? raw.text : null,
  };
}

export function authorFromApi(raw: unknown): ApiAuthor | null {
  if (!raw || typeof raw !== 'object') return null;
  const { type, name, avatar_url } = raw as { type?: unknown; name?: unknown; avatar_url?: unknown };
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed || (type !== 'ai' && type !== 'attendant' && type !== 'company')) return null;
  const photo = typeof avatar_url === 'string' && /^https:\/\//i.test(avatar_url) ? avatar_url : undefined;
  return { type, name: trimmed, avatar_url: photo };
}

function attendantFromApi(raw: unknown): ApiAttendant | null {
  if (!raw || typeof raw !== 'object') return null;
  const { name, status } = raw as { name?: unknown; status?: unknown };
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed || (status !== 'online' && status !== 'paused' && status !== 'away')) return null;
  return { name: trimmed, status };
}

function pixFromApi(item: ApiMessage): PixDetails | null {
  if ((item.type || '').toLowerCase() !== 'order_details') return null;
  if (typeof item.code !== 'string' || !item.code) return null;
  return {
    productName: typeof item.product_name === 'string' && item.product_name ? item.product_name : null,
    code: item.code,
    value: typeof item.value === 'number' && Number.isInteger(item.value) ? item.value : null,
  };
}

export function fromApi(item: ApiMessage): ChatMessage {
  return {
    id: item.message_id,
    chatId: item.chat_id,
    kind: kindFromApi(item),
    text: item.text ?? null,
    mediaUrl: item.media_url ?? null,
    downloadUrl: item.download_url ?? null,
    items: itemsFromApi(item.items),
    link: linkFromApi(item.link),
    selectedValue: typeof item.selected_value === 'string' ? item.selected_value : null,
    pix: pixFromApi(item),
    location: locationFromApi(item),
    contacts: contactsFromApi(item.contacts),
    emoji: typeof item.emoji === 'string' && item.emoji ? item.emoji : null,
    filename: typeof item.filename === 'string' && item.filename ? item.filename : null,
    peaks: peaksFromApi(item.peaks),
    replyTo: replyToFromApi(item.reply_to),
    author: item.from === 'company' ? authorFromApi(item.author) : null,
    from: item.from === 'company' ? 'company' : 'customer',
    createdAt: item.created_at,
    status: 'sent',
  };
}

function compareMessages(a: ChatMessage, b: ChatMessage): number {
  const ta = Date.parse(a.createdAt) || 0;
  const tb = Date.parse(b.createdAt) || 0;
  if (ta !== tb) return ta - tb;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function rebuild(state: ChatState, byId: Map<string, ChatMessage>, patch?: Partial<ChatState>): ChatState {
  const order = Array.from(byId.values()).sort(compareMessages).map((m) => m.id);
  return { ...state, ...patch, byId, order };
}

function sameFile(message: ChatMessage, item: ApiMessage): boolean {
  return Boolean(item.filename) && message.pendingFile?.name === item.filename;
}

function inFlightTwinOf(byId: Map<string, ChatMessage>, item: ApiMessage): string | null {
  if (item.from !== 'customer' || byId.has(item.message_id)) return null;
  const kind = kindFromApi(item);
  let oldest: string | null = null;
  for (const message of byId.values()) {
    if (message.from !== 'customer' || message.status !== 'sending') continue;
    if (message.kind !== kind) continue;
    if (kind === 'text' && message.text !== (item.text ?? null)) continue;
    if (sameFile(message, item)) return message.id;
    if (oldest === null) oldest = message.id;
  }
  return oldest;
}

function upsert(byId: Map<string, ChatMessage>, message: ChatMessage, localId?: string): void {
  const inherited = localId ?? byId.get(message.id)?.localId;
  byId.set(message.id, inherited ? { ...message, localId: inherited } : message);
}

function absorb(byId: Map<string, ChatMessage>, item: ApiMessage): void {
  const twin = inFlightTwinOf(byId, item);
  const local = twin === null ? undefined : byId.get(twin);
  if (twin) byId.delete(twin);
  upsert(byId, fromApi(item), local && sameFile(local, item) ? local.id : undefined);
}

function sameMeta(a: ChatMeta, b: ChatMeta): boolean {
  return (
    a.protocol === b.protocol &&
    a.endedAt === b.endedAt &&
    a.attendant?.name === b.attendant?.name &&
    a.attendant?.status === b.attendant?.status
  );
}

function mergeChats(
  chats: Map<string, ChatMeta>,
  summaries: ChatSummary[],
  before: Map<string, ChatMeta>
): Map<string, ChatMeta> {
  const merged = new Map(chats);
  for (const summary of summaries) {
    const current = merged.get(summary.chat_id);
    const changed = current !== before.get(summary.chat_id);
    const next: ChatMeta = {
      protocol: summary.protocol ?? current?.protocol ?? null,
      endedAt: summary.ended_at ?? current?.endedAt ?? null,
      attendant: changed ? (current?.attendant ?? null) : attendantFromApi(summary.attendant),
    };
    if (!current || !sameMeta(current, next)) merged.set(summary.chat_id, next);
  }
  return merged;
}

function isOpen(chats: Map<string, ChatMeta>, chatId: string): boolean {
  return chats.get(chatId)?.endedAt == null;
}

function newestChatId(byId: Map<string, ChatMessage>, order: string[]): string | null {
  for (let index = order.length - 1; index >= 0; index--) {
    const chatId = byId.get(order[index]!)?.chatId;
    if (chatId) return chatId;
  }
  return null;
}

function withAnchor(state: ChatState): ChatState {
  if (state.anchorChatId !== null) return state;
  const newest = newestChatId(state.byId, state.order);
  if (!newest || !isOpen(state.chats, newest)) return state;
  return { ...state, anchorChatId: newest };
}

function clampCreatedAt(byId: Map<string, ChatMessage>, order: string[], iso: string): string {
  const last = order.length > 0 ? byId.get(order[order.length - 1]!) : undefined;
  if (!last) return iso;
  const floor = (Date.parse(last.createdAt) || 0) + 1;
  return (Date.parse(iso) || 0) >= floor ? iso : new Date(floor).toISOString();
}

export function visibleOrder(state: ChatState): string[] {
  if (state.revealed) return state.order;
  if (state.anchorChatId !== null) {
    const start = state.order.findIndex((id) => state.byId.get(id)?.chatId === state.anchorChatId);
    if (start >= 0) return state.order.slice(start);
  }
  return state.order.filter((id) => state.byId.get(id)?.chatId === null);
}

export function openChatId(state: ChatState): string | null {
  const newest = newestChatId(state.byId, state.order);
  return newest !== null && isOpen(state.chats, newest) ? newest : null;
}

export function openAttendant(state: ChatState): ApiAttendant | null {
  return state.chats.get(openChatId(state) ?? '')?.attendant ?? null;
}

function withAttendant(state: ChatState, chatId: string | null, attendant: ApiAttendant | null): ChatState {
  if (chatId === null || chatId !== openChatId(state)) return state;
  const chats = new Map(state.chats);
  chats.set(chatId, { protocol: null, endedAt: null, ...state.chats.get(chatId), attendant });
  return { ...state, chats };
}

function withSpeaker(state: ChatState, chatId: string, author: unknown): ChatState {
  const { type, status } = (author ?? {}) as { type?: unknown; status?: unknown };
  if (type !== 'ai' && status == null) return state;
  return withAttendant(state, chatId, attendantFromApi(author));
}

export function hasPendingSend(state: ChatState): boolean {
  for (const message of state.byId.values()) {
    if (message.status === 'sending') return true;
  }
  return false;
}

export function canReply(message: ChatMessage, openId: string | null): boolean {
  return openId !== null && message.chatId === openId && message.status === 'sent' && message.kind !== 'reaction';
}

export function replyTarget(state: ChatState, id: string | null): ReplyTo | null {
  const message = id === null ? undefined : state.byId.get(id);
  if (!message || !canReply(message, openChatId(state))) return null;
  return { id: message.id, from: message.from, type: message.kind, text: message.text };
}

export type ChatAction =
  | { type: 'history/replace'; items: ApiMessage[]; chats: ChatSummary[]; before: ChatState['chats']; nextCursor: string | null }
  | { type: 'history/prependOlder'; items: ApiMessage[]; chats: ChatSummary[]; before: ChatState['chats']; nextCursor: string | null }
  | { type: 'history/reveal' }
  | { type: 'send/optimistic'; message: ChatMessage }
  | { type: 'send/confirmed'; localId: string; messageId: string; chatId: string | null }
  | { type: 'send/failed'; localId: string }
  | { type: 'send/retry'; localId: string; createdAt: string }
  | { type: 'interactive/select'; messageId: string; value: string }
  | { type: 'socket/received'; item: ApiMessage }
  | { type: 'typing/received'; chatId: string; author: unknown }
  | { type: 'attendant/changed'; attendant: unknown }
  | { type: 'chat/closed'; chatId: string; endedAt: string | null; protocol: string | null };

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'history/replace': {
      const byId = new Map(state.byId);
      for (const item of action.items) absorb(byId, item);
      return withAnchor(
        rebuild(state, byId, {
          chats: mergeChats(state.chats, action.chats, action.before),
          nextCursor: state.historyLoaded ? state.nextCursor : action.nextCursor,
          historyLoaded: true,
        })
      );
    }

    case 'history/prependOlder': {
      const byId = new Map(state.byId);
      for (const item of action.items) upsert(byId, fromApi(item));
      return rebuild(state, byId, {
        chats: mergeChats(state.chats, action.chats, action.before),
        nextCursor: action.nextCursor,
      });
    }

    case 'history/reveal':
      return state.revealed ? state : { ...state, revealed: true };

    case 'socket/received': {
      const byId = new Map(state.byId);
      absorb(byId, action.item);
      const next = withAnchor(rebuild(state, byId));
      return action.item.from === 'company' ? withSpeaker(next, action.item.chat_id, action.item.author) : next;
    }

    case 'typing/received':
      return withSpeaker(state, action.chatId, action.author);

    case 'attendant/changed':
      return withAttendant(state, openChatId(state), attendantFromApi(action.attendant));

    case 'send/optimistic': {
      const byId = new Map(state.byId);
      const createdAt = clampCreatedAt(state.byId, state.order, action.message.createdAt);
      byId.set(action.message.id, { ...action.message, createdAt });
      return rebuild(state, byId);
    }

    case 'send/confirmed': {
      const local = state.byId.get(action.localId);
      if (!local) return state;
      const byId = new Map(state.byId);
      byId.delete(action.localId);
      const server = byId.get(action.messageId);
      upsert(
        byId,
        server ?? { ...local, id: action.messageId, chatId: action.chatId ?? local.chatId, status: 'sent' },
        action.localId
      );
      return withAnchor(rebuild(state, byId));
    }

    case 'send/failed': {
      const local = state.byId.get(action.localId);
      if (!local || local.status !== 'sending') return state;
      const byId = new Map(state.byId);
      byId.set(action.localId, { ...local, status: 'failed' });
      return rebuild(state, byId);
    }

    case 'send/retry': {
      const local = state.byId.get(action.localId);
      if (!local || local.status !== 'failed') return state;
      const byId = new Map(state.byId);
      const createdAt = clampCreatedAt(state.byId, state.order, action.createdAt);
      byId.set(action.localId, { ...local, status: 'sending', createdAt });
      return rebuild(state, byId);
    }

    case 'interactive/select': {
      const message = state.byId.get(action.messageId);
      if (!message || message.kind !== 'interactive' || message.selectedValue !== null) return state;
      const byId = new Map(state.byId);
      byId.set(action.messageId, { ...message, selectedValue: action.value });
      return rebuild(state, byId);
    }

    case 'chat/closed': {
      const current = state.chats.get(action.chatId);
      const chats = new Map(state.chats);
      chats.set(action.chatId, {
        protocol: action.protocol ?? current?.protocol ?? null,
        endedAt: action.endedAt ?? current?.endedAt ?? null,
        attendant: null,
      });
      return { ...state, chats };
    }
  }
}
