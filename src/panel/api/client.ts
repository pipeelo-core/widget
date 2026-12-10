import type { WidgetUser } from '../../shared/protocol';
import { ENV } from '../env';
import type {
  ChatClosedEvent,
  HistoryPage,
  MediaField,
  PushSubscriptionPayload,
  SendOutcome,
  WidgetConfig,
} from './types';

function endpoint(path: string, identifier: string): string {
  return `${ENV.apiUrl}/website-channel/${path}/${encodeURIComponent(identifier)}`;
}

function withTimeout(ms: number): { signal: AbortSignal; clear(): void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

export async function fetchConfig(identifier: string): Promise<WidgetConfig> {
  const t = withTimeout(15000);
  try {
    const res = await fetch(endpoint('config', identifier), { signal: t.signal });
    if (!res.ok) throw new Error(`config HTTP ${res.status}`);
    return (await res.json()) as WidgetConfig;
  } finally {
    t.clear();
  }
}

export async function fetchHistory(
  identifier: string,
  externalId: string,
  cursor?: string | null,
  perPage = 30
): Promise<HistoryPage> {
  const params = new URLSearchParams({ external_id: externalId, per_page: String(perPage) });
  if (cursor) params.set('cursor', cursor);
  const t = withTimeout(20000);
  try {
    const res = await fetch(`${endpoint('history', identifier)}?${params.toString()}`, {
      signal: t.signal,
    });
    if (!res.ok) throw new Error(`history HTTP ${res.status}`);
    const page = (await res.json()) as HistoryPage;
    return {
      ...page,
      data: Array.isArray(page.data) ? page.data : [],
      chats: Array.isArray(page.chats) ? page.chats : [],
      next_cursor: page.next_cursor ?? null,
    };
  } finally {
    t.clear();
  }
}

export async function openChat(
  identifier: string,
  externalId: string,
  pushSupported: boolean
): Promise<boolean> {
  const t = withTimeout(15000);
  try {
    const res = await fetch(endpoint('open', identifier), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ external_id: externalId, push_supported: pushSupported }),
      signal: t.signal,
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { chat_id?: unknown; ai_replying?: unknown };
    return typeof body.ai_replying === 'boolean' ? body.ai_replying : typeof body.chat_id === 'string';
  } catch {
    return false;
  } finally {
    t.clear();
  }
}

export async function closeChat(
  identifier: string,
  externalId: string,
  chatId: string
): Promise<ChatClosedEvent | 'disabled' | null> {
  const t = withTimeout(15000);
  try {
    const res = await fetch(endpoint('close', identifier), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ external_id: externalId, chat_id: chatId }),
      signal: t.signal,
    });
    if (res.status === 403) return 'disabled';
    if (!res.ok) return null;
    const body = (await res.json()) as { ended_at?: unknown; protocol?: unknown };
    return {
      chat_id: chatId,
      ended_at: typeof body.ended_at === 'string' ? body.ended_at : null,
      protocol: typeof body.protocol === 'string' ? body.protocol : null,
    };
  } catch {
    return null;
  } finally {
    t.clear();
  }
}

export function markRead(identifier: string, externalId: string, at: string): void {
  void fetch(endpoint('read', identifier), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ external_id: externalId, at }),
    keepalive: true,
  }).catch(() => {});
}

export async function subscribePush(
  identifier: string,
  externalId: string,
  subscription: PushSubscriptionPayload
): Promise<boolean> {
  const t = withTimeout(15000);
  try {
    const res = await fetch(endpoint('push', identifier), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ external_id: externalId, ...subscription }),
      signal: t.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    t.clear();
  }
}

async function parseSendResponse(res: Response): Promise<SendOutcome> {
  if (res.status === 201) {
    const body = (await res.json()) as { message_id?: unknown; chat_id?: unknown; ai_replying?: unknown };
    if (typeof body.message_id !== 'string') throw new Error('resposta 201 sem message_id');
    return {
      messageId: body.message_id,
      chatId: typeof body.chat_id === 'string' ? body.chat_id : null,
      aiReplying: body.ai_replying === true,
    };
  }
  if (res.ok) return { messageId: null, chatId: null, aiReplying: false };
  throw new Error(`send HTTP ${res.status}`);
}

async function postMessage(
  identifier: string,
  body: Record<string, unknown>
): Promise<SendOutcome> {
  const t = withTimeout(20000);
  try {
    const res = await fetch(endpoint('message', identifier), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: t.signal,
    });
    return await parseSendResponse(res);
  } finally {
    t.clear();
  }
}

export function sendText(
  identifier: string,
  externalId: string,
  text: string,
  user: WidgetUser | null,
  selectedValue?: string,
  replyToId?: string
): Promise<SendOutcome> {
  const body: Record<string, unknown> = { external_id: externalId, text };
  if (selectedValue) body.selected_value = selectedValue;
  if (replyToId) body.reply_to_id = replyToId;
  if (user) body.user = user;
  return postMessage(identifier, body);
}

export function sendLocation(
  identifier: string,
  externalId: string,
  latitude: number,
  longitude: number,
  user: WidgetUser | null,
  replyToId?: string
): Promise<SendOutcome> {
  const body: Record<string, unknown> = { external_id: externalId, latitude, longitude };
  if (replyToId) body.reply_to_id = replyToId;
  if (user) body.user = user;
  return postMessage(identifier, body);
}

export async function sendFile(
  identifier: string,
  externalId: string,
  field: MediaField,
  file: File,
  user: WidgetUser | null,
  peaks: number[] | null = null,
  replyToId?: string
): Promise<SendOutcome> {
  const form = new FormData();
  form.append('external_id', externalId);
  form.append(field, file, file.name);
  if (replyToId) form.append('reply_to_id', replyToId);
  if (user) {
    for (const [key, value] of Object.entries(user)) {
      if (typeof value === 'string') form.append(`user[${key}]`, value);
    }
  }
  for (const peak of peaks ?? []) form.append('peaks[]', String(peak));
  const res = await fetch(endpoint('message', identifier), {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: form,
  });
  return parseSendResponse(res);
}
