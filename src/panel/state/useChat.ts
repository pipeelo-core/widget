import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import type { WidgetUser } from '../../shared/protocol';
import { uuidV4 } from '../../shared/uuid';
import { closeChat, fetchHistory, markRead, openChat, sendFile, sendLocation, sendText } from '../api/client';
import type { ApiAuthor, ApiItem, ApiMessage, MediaField, SendOutcome } from '../api/types';
import { isEmbedded, postToLoader } from '../bridge';
import { chime, previewOf } from '../lib/attention';
import { finePointer } from '../lib/pointer';
import { composeIdentity } from '../lib/pre-chat';
import { isPushEligible } from '../push';
import type { SocketHandle } from '../realtime/socket';
import {
  authorFromApi,
  chatReducer,
  initialChatState,
  openChatId,
  replyTarget,
  type ChatMessage,
  type ChatState,
  type ReplyTo,
} from './store';

function outgoing(id: string, fields: Partial<ChatMessage> & Pick<ChatMessage, 'kind'>): ChatMessage {
  return {
    id,
    chatId: null,
    text: null,
    mediaUrl: null,
    downloadUrl: null,
    items: null,
    link: null,
    selectedValue: null,
    pix: null,
    location: null,
    contacts: null,
    emoji: null,
    filename: null,
    peaks: null,
    replyTo: null,
    author: null,
    from: 'customer',
    createdAt: new Date().toISOString(),
    status: 'sending',
    ...fields,
  };
}

const RECONNECT_REFETCH_MS = 2000;
const TYPING_TTL_MS = 8000;
const AWAIT_REPLY_MS = 30000;

function isWatching(open: boolean): boolean {
  if (!open || document.visibilityState !== 'visible') return false;
  return isEmbedded() || !finePointer() || document.hasFocus();
}

export interface ChatController {
  state: ChatState;
  socketDown: boolean;
  typing: boolean;
  typingAuthor: ApiAuthor | null;
  awaitingReply: boolean;
  historyError: boolean;
  loadingOlder: boolean;
  identity: WidgetUser | null;
  companyReplied: boolean;
  replyTo: ReplyTo | null;
  setReplyTo(id: string | null): void;
  sendTextMessage(text: string): void;
  sendFileMessage(field: MediaField, file: File, peaks?: number[] | null): void;
  sendLocationMessage(latitude: number, longitude: number): void;
  selectOption(messageId: string, item: ApiItem): void;
  retry(localId: string): void;
  endChat(chatId: string): Promise<'closed' | 'disabled' | 'failed'>;
  loadOlder(): void;
  reveal(): void;
  refreshHistory(): void;
  notifyVisibility(open: boolean): void;
  setIdentity(user: WidgetUser | null): void;
  setFormUser(user: WidgetUser): void;
}

export function useChat(
  identifier: string,
  externalId: string,
  lastReadParam: string | null
): ChatController {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const [socketDown, setSocketDown] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [typing, setTyping] = useState<{ author: ApiAuthor | null } | null>(null);
  const [awaitingReply, setAwaitingReply] = useState(false);
  const [companyReplied, setCompanyReplied] = useState(false);
  const [syncTick, setSyncTick] = useState(0);
  const [replyToId, setReplyToId] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const replyToIdRef = useRef<string | null>(null);

  const openRef = useRef(false);
  const loadingOlderRef = useRef(false);
  const historyRequestRef = useRef(0);
  const refetchTimerRef = useRef<number | undefined>(undefined);
  const typingTimerRef = useRef<number | undefined>(undefined);
  const awaitReplyTimerRef = useRef<number | undefined>(undefined);

  const hostUserRef = useRef<WidgetUser | null>(null);
  const formUserRef = useRef<WidgetUser | null>(null);
  const identityRef = useRef<WidgetUser | null>(null);
  const [identity, setIdentityState] = useState<WidgetUser | null>(null);

  const lastReadRef = useRef<number>(lastReadParam ? Date.parse(lastReadParam) || 0 : 0);
  const unreadIdsRef = useRef<Set<string>>(new Set());
  const newestCompanyRef = useRef<{ epoch: number; iso: string } | null>(null);
  const lastPostedUnreadRef = useRef<number | null>(null);

  const trackUnread = useCallback((items: ApiMessage[], live: boolean) => {
    let changed = false;
    let fresh: ApiMessage | null = null;
    let freshEpoch = 0;
    for (const item of items) {
      if (item.from !== 'company') continue;
      setCompanyReplied(true);
      const epoch = Date.parse(item.created_at) || 0;
      if (epoch > (newestCompanyRef.current?.epoch ?? 0)) {
        newestCompanyRef.current = { epoch, iso: item.created_at };
        changed = true;
      }
      if (epoch > lastReadRef.current && !unreadIdsRef.current.has(item.message_id)) {
        unreadIdsRef.current.add(item.message_id);
        changed = true;
        if (epoch >= freshEpoch) {
          fresh = item;
          freshEpoch = epoch;
        }
      }
    }
    if (changed) setSyncTick((t) => t + 1);
    if (live && fresh && !isWatching(openRef.current)) {
      chime();
      postToLoader({ __pipeelo: true, type: 'notify', text: previewOf(fresh) });
    }
  }, []);

  const clearTyping = useCallback(() => {
    window.clearTimeout(typingTimerRef.current);
    window.clearTimeout(awaitReplyTimerRef.current);
    setTyping(null);
    setAwaitingReply(false);
  }, []);

  const awaitReply = useCallback(() => {
    setAwaitingReply(true);
    window.clearTimeout(awaitReplyTimerRef.current);
    awaitReplyTimerRef.current = window.setTimeout(() => setAwaitingReply(false), AWAIT_REPLY_MS);
  }, []);

  const loadHistory = useCallback(() => {
    const request = ++historyRequestRef.current;
    const live = stateRef.current.historyLoaded;
    const known = stateRef.current.byId;
    const before = stateRef.current.chats;
    const fetchPage = (cursor: string | null, first: boolean): Promise<void> =>
      fetchHistory(identifier, externalId, cursor).then((page): Promise<void> | undefined => {
        if (request !== historyRequestRef.current) return undefined;
        dispatch({
          type: 'history/replace',
          items: page.data,
          chats: page.chats,
          before,
          nextCursor: page.next_cursor,
        });
        const companyBefore = newestCompanyRef.current;
        trackUnread(page.data, live && first);
        if (live && newestCompanyRef.current !== companyBefore) clearTyping();
        setHistoryError(false);
        const overlaps = page.data.some((item) => known.has(item.message_id));
        const olderCursor = page.next_cursor;
        if (!live || known.size === 0 || overlaps || !olderCursor) return undefined;
        return fetchPage(olderCursor, false);
      });
    fetchPage(null, true).catch(() => {
      if (request !== historyRequestRef.current) return;
      if (!stateRef.current.historyLoaded) setHistoryError(true);
    });
  }, [identifier, externalId, trackUnread, clearTyping]);

  const loadHistoryRef = useRef(loadHistory);
  loadHistoryRef.current = loadHistory;

  useEffect(() => {
    let cancelled = false;
    const companyBefore = newestCompanyRef.current;
    void openChat(identifier, externalId, isPushEligible()).then((aiReplying) => {
      if (cancelled) return;
      if (aiReplying && newestCompanyRef.current === companyBefore) awaitReply();
      loadHistory();
    });
    return () => {
      cancelled = true;
    };
  }, [identifier, externalId, loadHistory, awaitReply]);

  useEffect(() => {
    let socket: SocketHandle | null = null;
    let cancelled = false;
    void import('../realtime/socket').then(({ createSocket }) => {
      if (cancelled) return;
      socket = createSocket({
        identifier,
        externalId,
        onMessage: (item) => {
          trackUnread([item], true);
          if (item.from === 'company') clearTyping();
          dispatch({ type: 'socket/received', item });
        },
        onTyping: (chatId, author, expiresIn) => {
          const ttl =
            typeof expiresIn === 'number' && expiresIn > 0
              ? Math.min(expiresIn * 1000, AWAIT_REPLY_MS)
              : TYPING_TTL_MS;
          setTyping({ author: authorFromApi(author) });
          dispatch({ type: 'typing/received', chatId, author });
          window.clearTimeout(typingTimerRef.current);
          typingTimerRef.current = window.setTimeout(() => setTyping(null), ttl);
        },
        onAttendantStatus: (attendant) => dispatch({ type: 'attendant/changed', attendant }),
        onChatClosed: (event) => {
          clearTyping();
          dispatch({
            type: 'chat/closed',
            chatId: event.chat_id,
            endedAt: event.ended_at ?? new Date().toISOString(),
            protocol: event.protocol,
          });
        },
        onState: (current, hadConnected) => {
          if (current === 'connected') {
            setSocketDown(false);
            if (hadConnected) {
              window.clearTimeout(refetchTimerRef.current);
              refetchTimerRef.current = window.setTimeout(
                () => loadHistoryRef.current(),
                RECONNECT_REFETCH_MS
              );
            }
          } else if (
            hadConnected &&
            (current === 'unavailable' || current === 'failed' || current === 'disconnected')
          ) {
            setSocketDown(true);
          }
        },
      });
    });
    return () => {
      cancelled = true;
      window.clearTimeout(refetchTimerRef.current);
      window.clearTimeout(typingTimerRef.current);
      window.clearTimeout(awaitReplyTimerRef.current);
      socket?.destroy();
    };
  }, [identifier, externalId, trackUnread, clearTyping]);

  useEffect(() => {
    const resync = () => setSyncTick((t) => t + 1);
    document.addEventListener('visibilitychange', resync);
    window.addEventListener('focus', resync);
    return () => {
      document.removeEventListener('visibilitychange', resync);
      window.removeEventListener('focus', resync);
    };
  }, []);

  useEffect(() => {
    if (isWatching(openRef.current)) {
      const newest = newestCompanyRef.current;
      if (newest && newest.epoch > lastReadRef.current) {
        lastReadRef.current = newest.epoch;
        postToLoader({ __pipeelo: true, type: 'read', at: newest.iso });
        markRead(identifier, externalId, newest.iso);
      }
      unreadIdsRef.current.clear();
      if (lastPostedUnreadRef.current !== 0) {
        lastPostedUnreadRef.current = 0;
        postToLoader({ __pipeelo: true, type: 'unread', count: 0 });
      }
      return;
    }

    const unread = unreadIdsRef.current.size;
    if (lastPostedUnreadRef.current !== unread) {
      lastPostedUnreadRef.current = unread;
      postToLoader({ __pipeelo: true, type: 'unread', count: unread });
    }
  }, [syncTick]);

  const notifyVisibility = useCallback((open: boolean) => {
    openRef.current = open;
    setSyncTick((t) => t + 1);
  }, []);

  const recomposeIdentity = useCallback(() => {
    const composed = composeIdentity(hostUserRef.current, formUserRef.current);
    identityRef.current = composed;
    setIdentityState(composed);
  }, []);

  const setIdentity = useCallback(
    (user: WidgetUser | null) => {
      hostUserRef.current = user;
      recomposeIdentity();
    },
    [recomposeIdentity]
  );

  const setFormUser = useCallback(
    (user: WidgetUser) => {
      formUserRef.current = { ...formUserRef.current, ...user };
      recomposeIdentity();
    },
    [recomposeIdentity]
  );

  const setReplyTo = useCallback((id: string | null) => {
    replyToIdRef.current = id;
    setReplyToId(id);
  }, []);

  const takeReplyTo = useCallback((): ReplyTo | null => {
    if (replyToIdRef.current === null) return null;
    const target = replyTarget(stateRef.current, replyToIdRef.current);
    setReplyTo(null);
    return target;
  }, [setReplyTo]);

  const replyTo = useMemo(() => replyTarget(state, replyToId), [state, replyToId]);

  const deliver = useCallback(
    (localId: string, request: () => Promise<SendOutcome>) => {
      const sentFrom = openChatId(stateRef.current);
      const companyBefore = newestCompanyRef.current;
      request()
        .then((outcome) => {
          dispatch({
            type: 'send/confirmed',
            localId,
            messageId: outcome.messageId ?? localId,
            chatId: outcome.chatId,
          });
          if (outcome.aiReplying && newestCompanyRef.current === companyBefore) {
            awaitReply();
            dispatch({ type: 'attendant/changed', attendant: null });
          }
          if (!sentFrom || !outcome.chatId || outcome.chatId === sentFrom) return;
          if (stateRef.current.chats.get(sentFrom)?.endedAt) return;
          dispatch({
            type: 'chat/closed',
            chatId: sentFrom,
            endedAt: new Date().toISOString(),
            protocol: null,
          });
          loadHistory();
        })
        .catch(() => dispatch({ type: 'send/failed', localId }));
    },
    [loadHistory, awaitReply]
  );

  const sendTextMessage = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      const localId = uuidV4();
      const replyTo = takeReplyTo();
      dispatch({ type: 'send/optimistic', message: outgoing(localId, { kind: 'text', text, replyTo }) });
      deliver(localId, () =>
        sendText(identifier, externalId, text, identityRef.current, undefined, replyTo?.id)
      );
    },
    [identifier, externalId, deliver, takeReplyTo]
  );

  const sendFileMessage = useCallback(
    (field: MediaField, file: File, peaks: number[] | null = null) => {
      const localId = uuidV4();
      let previewUrl: string | null = null;
      try {
        previewUrl = URL.createObjectURL(file);
      } catch {
        previewUrl = null;
      }
      const replyTo = takeReplyTo();
      dispatch({
        type: 'send/optimistic',
        message: outgoing(localId, { kind: field, mediaUrl: previewUrl, peaks, pendingFile: file, replyTo }),
      });
      deliver(localId, () =>
        sendFile(identifier, externalId, field, file, identityRef.current, peaks, replyTo?.id)
      );
    },
    [identifier, externalId, deliver, takeReplyTo]
  );

  const sendLocationMessage = useCallback(
    (latitude: number, longitude: number) => {
      const localId = uuidV4();
      const replyTo = takeReplyTo();
      dispatch({
        type: 'send/optimistic',
        message: outgoing(localId, { kind: 'location', location: { latitude, longitude }, replyTo }),
      });
      deliver(localId, () =>
        sendLocation(identifier, externalId, latitude, longitude, identityRef.current, replyTo?.id)
      );
    },
    [identifier, externalId, deliver, takeReplyTo]
  );

  const selectOption = useCallback(
    (messageId: string, item: ApiItem) => {
      const message = stateRef.current.byId.get(messageId);
      if (!message || message.kind !== 'interactive' || message.selectedValue !== null) return;
      if (message.chatId !== openChatId(stateRef.current)) return;
      dispatch({ type: 'interactive/select', messageId, value: item.value });
      const localId = uuidV4();
      dispatch({
        type: 'send/optimistic',
        message: outgoing(localId, { kind: 'text', text: item.title, selectedValue: item.value }),
      });
      deliver(localId, () => sendText(identifier, externalId, item.title, identityRef.current, item.value));
    },
    [identifier, externalId, deliver]
  );

  const retry = useCallback(
    (localId: string) => {
      const message = stateRef.current.byId.get(localId);
      if (!message || message.status !== 'failed') return;
      dispatch({ type: 'send/retry', localId, createdAt: new Date().toISOString() });
      const replyToId = message.replyTo?.id;
      if (message.kind === 'text') {
        deliver(localId, () =>
          sendText(
            identifier,
            externalId,
            message.text ?? '',
            identityRef.current,
            message.selectedValue ?? undefined,
            replyToId
          )
        );
      } else if (message.kind === 'location' && message.location) {
        const { latitude, longitude } = message.location;
        deliver(localId, () =>
          sendLocation(identifier, externalId, latitude, longitude, identityRef.current, replyToId)
        );
      } else if (message.pendingFile) {
        deliver(localId, () =>
          sendFile(
            identifier,
            externalId,
            message.kind as MediaField,
            message.pendingFile!,
            identityRef.current,
            message.peaks,
            replyToId
          )
        );
      } else {
        dispatch({ type: 'send/failed', localId });
      }
    },
    [identifier, externalId, deliver]
  );

  const endChat = useCallback(
    (chatId: string) =>
      closeChat(identifier, externalId, chatId).then((closed) => {
        if (closed === null) return 'failed' as const;
        if (closed === 'disabled') return 'disabled' as const;
        clearTyping();
        dispatch({
          type: 'chat/closed',
          chatId: closed.chat_id,
          endedAt: closed.ended_at ?? new Date().toISOString(),
          protocol: closed.protocol,
        });
        return 'closed' as const;
      }),
    [identifier, externalId, clearTyping]
  );

  const loadOlder = useCallback(() => {
    const { nextCursor: cursor, chats: before } = stateRef.current;
    if (!cursor || loadingOlderRef.current) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    fetchHistory(identifier, externalId, cursor)
      .then((page) => {
        dispatch({
          type: 'history/prependOlder',
          items: page.data,
          chats: page.chats,
          before,
          nextCursor: page.next_cursor,
        });
      })
      .catch(() => {})
      .finally(() => {
        loadingOlderRef.current = false;
        setLoadingOlder(false);
      });
  }, [identifier, externalId]);

  const reveal = useCallback(() => dispatch({ type: 'history/reveal' }), []);

  return {
    state,
    socketDown,
    typing: typing !== null || awaitingReply,
    typingAuthor: typing?.author ?? null,
    awaitingReply,
    historyError,
    loadingOlder,
    identity,
    companyReplied,
    replyTo,
    setReplyTo,
    sendTextMessage,
    sendFileMessage,
    sendLocationMessage,
    selectOption,
    retry,
    endChat,
    loadOlder,
    reveal,
    refreshHistory: loadHistory,
    notifyVisibility,
    setIdentity,
    setFormUser,
  };
}
