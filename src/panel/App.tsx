import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { readableOn, safeAccentColor, textColorOn } from '../shared/color';
import type { WidgetUser } from '../shared/protocol';
import { normalizeTheme, prefersDarkNow, themeIsDark } from '../shared/theme';
import { normalizeDisplayMode } from '../shared/widget-config';
import { fetchConfig } from './api/client';
import type { WidgetConfig } from './api/types';
import { initPanelBridge, isEmbedded, postToLoader } from './bridge';
import { Composer } from './components/Composer';
import { EndChatSheet } from './components/EndChatSheet';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { MessageList } from './components/MessageList';
import { PreChatForm } from './components/PreChatForm';
import { PushInvite } from './components/PushInvite';
import { mineBubbleColor } from './lib/bubble-color';
import { dismissKeyboardOnTapOutside } from './lib/keyboard';
import { missingPreChatFields } from './lib/pre-chat';
import { STR } from './lib/strings';
import { dismissPush, enablePush, ensureSubscribed, isPushDismissed, isPushEligible, syncPush } from './push';
import { authorFromApi, hasPendingSend, openAttendant, openChatId } from './state/store';
import { useChat } from './state/useChat';
import { draggingFiles } from './state/useFileDrop';

export interface PanelParams {
  id: string;
  eid: string;
  lastread: string | null;
  mode: string | null;
  user: WidgetUser | null;
}

type View = 'boot' | 'form' | 'thread';

export function App({ params }: { params: PanelParams }) {
  const [config, setConfig] = useState<WidgetConfig | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [open, setOpen] = useState(!isEmbedded());
  const [focusToken, setFocusToken] = useState(0);
  const [view, setView] = useState<View>('boot');

  const chat = useChat(params.id, params.eid, params.lastread);

  useEffect(() => {
    initPanelBridge((isOpen) => {
      setOpen(isOpen);
      chat.notifyVisibility(isOpen);
      if (isOpen) {
        setFocusToken((t) => t + 1);
      } else if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }, chat.setIdentity);
    if (!isEmbedded()) chat.notifyVisibility(true);
    if (params.user) chat.setFormUser(params.user);
  }, []);

  const landedRef = useRef(false);
  const firstConversation =
    chat.state.historyLoaded && chat.state.order.length === 0 && chat.state.chats.size === 0;
  useEffect(() => {
    if (landedRef.current) return;
    if (!chat.state.historyLoaded && !chat.historyError) return;
    if (firstConversation && configLoading) return;
    landedRef.current = true;
    if (firstConversation && missingPreChatFields(config, chat.identity).length > 0) {
      setView('form');
    } else {
      setView('thread');
    }
  }, [chat.state.historyLoaded, chat.historyError, firstConversation, configLoading, config, chat.identity]);

  useEffect(() => {
    if (view !== 'form') return;
    if (missingPreChatFields(config, chat.identity).length > 0) return;
    setView('thread');
    setFocusToken((t) => t + 1);
  }, [view, config, chat.identity]);

  useEffect(() => {
    let cancelled = false;
    fetchConfig(params.id)
      .then((cfg) => {
        if (!cancelled) setConfig(cfg);
      })
      .catch(() => {
      })
      .finally(() => {
        if (!cancelled) setConfigLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [params.id]);

  const [prefersDark, setPrefersDark] = useState(prefersDarkNow());
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setPrefersDark(event.matches);
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    }
    query.addListener(onChange);
    return () => query.removeListener(onChange);
  }, []);

  const dark = themeIsDark(normalizeTheme(config?.theme), prefersDark);
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }, [dark]);

  const brand = !config?.widget_color;
  const accent = safeAccentColor(config?.widget_color);
  const onAccent = brand ? '#ffffff' : textColorOn(accent);
  const primaryText = brand ? null : readableOn(accent, dark ? '#353535' : '#ffffff');
  const bubbleMine = mineBubbleColor(accent, dark);
  const onBubbleMine = textColorOn(bubbleMine);
  useEffect(() => {
    const style = document.documentElement.style;
    style.setProperty('--pip-primary', accent);
    style.setProperty('--pip-on-primary', onAccent);
    style.setProperty('--pip-primary-text', primaryText);
    style.setProperty('--pip-bubble-mine', bubbleMine);
    style.setProperty('--pip-on-bubble-mine', onBubbleMine);
  }, [accent, onAccent, primaryText, bubbleMine, onBubbleMine]);

  const fullscreen = config
    ? normalizeDisplayMode(config.display_mode) === 'fullscreen'
    : params.mode === 'fullscreen';

  useEffect(() => {
    const apply = (coarse: boolean) => {
      if (fullscreen || coarse) {
        document.documentElement.setAttribute('data-density', 'mobile');
      } else {
        document.documentElement.removeAttribute('data-density');
      }
    };
    if (typeof window.matchMedia !== 'function') {
      apply(false);
      return;
    }
    const query = window.matchMedia('(pointer: coarse)');
    const onChange = (event: MediaQueryListEvent) => apply(event.matches);
    apply(query.matches);
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    }
    query.addListener(onChange);
    return () => query.removeListener(onChange);
  }, [fullscreen]);

  useEffect(() => {
    if (fullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') postToLoader({ __pipeelo: true, type: 'close' });
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [fullscreen]);

  useEffect(() => {
    const editable = (target: EventTarget | null) =>
      target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
    const block = (event: DragEvent) => {
      if (draggingFiles(event) || !editable(event.target)) event.preventDefault();
    };
    document.addEventListener('dragover', block);
    document.addEventListener('drop', block);
    return () => {
      document.removeEventListener('dragover', block);
      document.removeEventListener('drop', block);
    };
  }, []);

  const ownsScreen = fullscreen || !isEmbedded();
  useEffect(() => {
    if (!ownsScreen) return;
    return dismissKeyboardOnTapOutside();
  }, [ownsScreen]);

  const pushKey = config?.push_public_key || null;
  const [pushInvite, setPushInvite] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => {
    if (!pushKey || !isPushEligible()) return;
    if (Notification.permission === 'granted') {
      void ensureSubscribed(pushKey)
        .then((subscription) => subscription && syncPush(params.id, params.eid, subscription))
        .catch(() => {});
      return;
    }
    setPushInvite(Notification.permission === 'default' && !isPushDismissed(params.id));
  }, [pushKey, params.id, params.eid]);

  const onEnablePush = () => {
    if (!pushKey || pushBusy) return;
    setPushBusy(true);
    enablePush(pushKey)
      .then((subscription) => (subscription ? syncPush(params.id, params.eid, subscription) : undefined))
      .catch(() => {})
      .finally(() => {
        setPushBusy(false);
        setPushInvite(false);
      });
  };

  const onDismissPush = () => {
    dismissPush(params.id);
    setPushInvite(false);
  };

  const lastMediaRefreshRef = useRef(0);
  const onMediaError = useCallback(() => {
    const now = Date.now();
    if (now - lastMediaRefreshRef.current < 30_000) return;
    lastMediaRefreshRef.current = now;
    chat.refreshHistory();
  }, [chat.refreshHistory]);

  const close = () => postToLoader({ __pipeelo: true, type: 'close' });
  const name = (config?.name ?? '').trim() || STR.brandFallback;
  const logo = typeof config?.logo === 'string' ? config.logo.trim() : '';
  const aiAuthor =
    config?.show_ai === true
      ? authorFromApi({ type: 'ai', name: config.ai_name, avatar_url: config.ai_avatar_url })
      : null;

  useEffect(() => {
    if (!config || isEmbedded()) return;
    document.title = name;
    if (!logo) return;
    let icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon) {
      icon = document.createElement('link');
      icon.rel = 'icon';
      document.head.appendChild(icon);
    }
    icon.href = logo;
  }, [config, name, logo]);

  const onReply = (id: string) => {
    chat.setReplyTo(id);
    setFocusToken((t) => t + 1);
  };

  const [endFor, setEndFor] = useState<string | null>(null);
  const [endBlocked, setEndBlocked] = useState(false);
  const endRef = useRef<HTMLButtonElement>(null);
  const openId = openChatId(chat.state);
  const canEnd =
    config?.customer_can_close === true && !endBlocked && view === 'thread' && openId !== null;
  const endingId = canEnd && endFor === openId ? endFor : null;

  useEffect(() => {
    if (endFor !== null && (!open || endingId === null)) setEndFor(null);
  }, [open, endFor, endingId]);

  const cancelEnd = () => {
    setEndFor(null);
    endRef.current?.focus();
  };

  const confirmEnd = (chatId: string) =>
    chat.endChat(chatId).then((result) => {
      if (result === 'failed') return false;
      if (result === 'disabled') setEndBlocked(true);
      else setFocusToken((t) => t + 1);
      setEndFor(null);
      return true;
    });

  return (
    <div class="panel">
      <Header
        name={name}
        logo={logo}
        brandGradient={brand}
        loading={configLoading && !config}
        attendant={openAttendant(chat.state)}
        showEnd={canEnd}
        onEnd={() => setEndFor(openId)}
        endRef={endRef}
        showClose={!ownsScreen}
        onClose={close}
      />
      {chat.socketDown && (
        <div class="conn-banner" role="status">
          {STR.reconnecting}
        </div>
      )}

      {view === 'form' ? (
        <PreChatForm fields={missingPreChatFields(config, chat.identity)} onSubmit={chat.setFormUser} />
      ) : (
        <>
          <MessageList
            state={chat.state}
            open={open}
            typing={chat.typing}
            typingAuthor={chat.typingAuthor ?? (chat.awaitingReply ? aiAuthor : null)}
            welcome={config?.welcome_message ?? null}
            historyError={chat.historyError}
            loadingOlder={chat.loadingOlder}
            brandName={name}
            onRetryHistory={chat.refreshHistory}
            loadOlder={chat.loadOlder}
            onReveal={chat.reveal}
            onRetry={chat.retry}
            onMediaError={onMediaError}
            onSelectOption={chat.selectOption}
            onReply={onReply}
          />
          {pushInvite && chat.companyReplied && (
            <PushInvite busy={pushBusy} onEnable={onEnablePush} onDismiss={onDismissPush} />
          )}
          <Composer
            onSendText={chat.sendTextMessage}
            onSendFile={chat.sendFileMessage}
            onSendLocation={chat.sendLocationMessage}
            onCancelReply={() => chat.setReplyTo(null)}
            replyTo={chat.replyTo}
            brandName={name}
            focusToken={focusToken}
            open={open}
            disabled={
              chat.awaitingReply ||
              (view === 'boot' &&
                (configLoading || missingPreChatFields(config, chat.identity).length > 0))
            }
          />
        </>
      )}

      {!ownsScreen && <Footer />}

      {endingId !== null && (
        <EndChatSheet
          pending={hasPendingSend(chat.state)}
          onConfirm={() => confirmEnd(endingId)}
          onCancel={cancelEnd}
        />
      )}
    </div>
  );
}
