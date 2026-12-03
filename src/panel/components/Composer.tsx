import { useEffect, useRef, useState } from 'preact/hooks';
import type { MediaField } from '../api/types';
import { cameraSupported } from '../lib/camera';
import { classifyFile, ACCEPT_CAMERA, FILE_ACCEPT } from '../lib/files';
import { prepareImage } from '../lib/image';
import { requestPosition, type GeoError } from '../lib/geo';
import { coarsePointer, finePointer } from '../lib/pointer';
import type { MediaError } from '../lib/policy';
import { STR } from '../lib/strings';
import { formatDuration } from '../lib/time';
import { VOICE_MAX_MS } from '../lib/voice';
import { drawBars, liveBars } from '../lib/wave';
import type { ReplyTo } from '../state/store';
import { useEscape } from '../state/useEscape';
import { useFileDrop } from '../state/useFileDrop';
import { useVoiceRecorder, type VoiceError } from '../state/useVoiceRecorder';
import { AttachMenu } from './AttachMenu';
import { AttachPreview } from './AttachPreview';
import { CameraCapture } from './CameraCapture';
import { EmojiPicker } from './EmojiPicker';
import { CameraIcon, CloseIcon, SendIcon } from './icons';
import { ReplyQuote } from './ReplyQuote';

function PaperclipIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <path
        d="M21.44 11.05 12.25 20.24a6 6 0 0 1-8.49-8.49l8.57-8.57a4 4 0 1 1 5.66 5.66l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 0 0-7 0v6A3.5 3.5 0 0 0 12 15Zm6-3.5a1 1 0 1 1 2 0 8 8 0 0 1-7 7.94V21.5a1 1 0 1 1-2 0v-2.06A8 8 0 0 1 4 11.5a1 1 0 1 1 2 0 6 6 0 0 0 12 0Z"
      />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <path
        d="M4 7h16M9 7V4h6v3m-7 4v7m4-7v7M6 7l1 13h10l1-13"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

type Overlay = null | 'menu' | 'emoji' | 'camera' | { kind: 'preview'; field: MediaField; file: File };

function SmileIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" />
      <path
        d="M8.5 14.5a4.5 4.5 0 0 0 7 0"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
      />
      <circle cx="9" cy="9.8" r="1.1" fill="currentColor" />
      <circle cx="15" cy="9.8" r="1.1" fill="currentColor" />
    </svg>
  );
}

const VOICE_MESSAGES: Record<VoiceError, string> = {
  blocked: STR.micBlocked,
  denied: STR.micDenied,
  unavailable: STR.micUnavailable,
  failed: STR.audioFailed,
};

const CAMERA_MESSAGES: Record<MediaError, string> = {
  blocked: STR.cameraBlocked,
  denied: STR.cameraDenied,
  unavailable: STR.cameraUnavailable,
  failed: STR.cameraFailed,
};

const GEO_MESSAGES: Record<GeoError, string> = {
  blocked: STR.geoBlocked,
  denied: STR.geoDenied,
  unavailable: STR.geoUnavailable,
  timeout: STR.geoTimeout,
  failed: STR.geoFailed,
};

function ReplyBar(props: { replyTo: ReplyTo; brandName: string; onCancel(): void }) {
  useEscape(props.onCancel);

  return (
    <div class="composer-reply">
      <ReplyQuote replyTo={props.replyTo} brandName={props.brandName} />
      <button
        type="button"
        class="composer-reply-close"
        aria-label={STR.cancelReply}
        onMouseDown={(event) => event.preventDefault()}
        onClick={props.onCancel}
      >
        <CloseIcon size={16} />
      </button>
    </div>
  );
}

function RecordingWave({ levels }: { levels: number[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) drawBars(canvas, liveBars(levels, canvas.clientWidth), 1);
  }, [levels]);

  return <canvas ref={canvasRef} class="composer-wave" role="img" aria-label={STR.recording} />;
}

export function Composer(props: {
  onSendText(text: string): void;
  onSendFile(field: MediaField, file: File, peaks?: number[] | null): void;
  onSendLocation(latitude: number, longitude: number): void;
  onCancelReply(): void;
  replyTo: ReplyTo | null;
  brandName: string;
  focusToken: number;
  open: boolean;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [emojiEnabled] = useState(finePointer);
  const [nativeCamera] = useState(coarsePointer);
  const cameraEnabled = nativeCamera || cameraSupported();
  const emojiRef = useRef<HTMLButtonElement>(null);
  const [locating, setLocating] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const errorTimerRef = useRef<number | undefined>(undefined);
  const sendingVoiceRef = useRef(false);
  const geoRequestRef = useRef(0);
  const stageRequestRef = useRef(0);
  const voice = useVoiceRecorder();

  const recording = voice.state === 'recording';
  const trimmed = text.trim();
  const mode: 'mic' | 'text' = !recording && voice.supported && !trimmed ? 'mic' : 'text';
  const sendDisabled = props.disabled || (mode === 'text' && !recording && !trimmed);
  const sendLabel = recording ? STR.sendAudio : mode === 'mic' ? STR.recordAudio : STR.send;

  useEffect(() => {
    if (props.focusToken > 0 && finePointer()) areaRef.current?.focus();
  }, [props.focusToken]);

  const autosize = () => {
    const el = areaRef.current;
    if (!el) return;
    const cap = parseFloat(getComputedStyle(el).maxHeight) || 100;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, cap) + 'px';
    el.style.overflowY = el.scrollHeight > cap ? 'auto' : 'hidden';
  };

  useEffect(autosize, [text, recording]);

  useEffect(() => {
    const observer = new MutationObserver(autosize);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-density'] });
    document.fonts?.ready.then(autosize).catch(() => {});
    return () => observer.disconnect();
  }, []);

  useEffect(() => () => window.clearTimeout(errorTimerRef.current), []);

  const showError = (message: string) => {
    setFileError(message);
    window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = window.setTimeout(() => setFileError(null), 5000);
  };

  useEffect(() => {
    if (!voice.error) return;
    showError(VOICE_MESSAGES[voice.error]);
    voice.clearError();
  }, [voice.error]);

  useEffect(() => {
    if (props.open) return;
    voice.cancel();
    geoRequestRef.current++;
    setLocating(false);
    setOverlay(null);
  }, [props.open, voice.cancel]);

  const sendVoice = () => {
    if (sendingVoiceRef.current) return;
    sendingVoiceRef.current = true;
    void voice.stop().then((result) => {
      sendingVoiceRef.current = false;
      if (result) props.onSendFile('audio', result.file, result.peaks);
      else showError(STR.recordTooShort);
    });
  };

  useEffect(() => {
    if (!recording) sendingVoiceRef.current = false;
  }, [recording]);

  useEffect(() => {
    if (recording && voice.elapsedMs >= VOICE_MAX_MS) sendVoice();
  }, [recording, voice.elapsedMs]);

  const submit = () => {
    const value = text.trim();
    if (!value || props.disabled) return;
    props.onSendText(value);
    setText('');
    areaRef.current?.focus();
  };

  const keepFocus = (event: Event) => event.preventDefault();

  const stage = async (picked: File) => {
    if (recording) return;
    const request = ++stageRequestRef.current;
    const prep = await prepareImage(picked);
    if (request !== stageRequestRef.current) return;
    if (prep.kind === 'failed') {
      showError(STR.imageUnreadable);
      return;
    }
    const file = prep.kind === 'converted' ? prep.file : picked;
    const result = classifyFile(file);
    if (!result.ok) {
      showError(result.error);
      return;
    }
    setOverlay({ kind: 'preview', field: result.field, file });
  };

  const closeOverlay = () => {
    setOverlay(null);
    if (finePointer()) areaRef.current?.focus();
  };

  const cancelReply = () => {
    props.onCancelReply();
    if (finePointer()) areaRef.current?.focus();
  };

  const sendStaged = (field: MediaField, file: File) => {
    props.onSendFile(field, file);
    closeOverlay();
  };

  const onFilePicked = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files && input.files[0];
    input.value = '';
    if (file) stage(file);
  };

  const onPaste = (event: ClipboardEvent) => {
    const data = event.clipboardData;
    const file = data && data.files[0];
    if (!file || data.getData('text/plain')) return;
    event.preventDefault();
    stage(file);
  };

  const dragging = useFileDrop(stage);

  const insertEmoji = (emoji: string) => {
    const el = areaRef.current;
    if (!el) return;
    el.focus();
    el.setRangeText(emoji, el.selectionStart, el.selectionEnd, 'end');
    setText(el.value);
  };

  const pickLocation = () => {
    setOverlay(null);
    if (props.disabled) return;
    const request = ++geoRequestRef.current;
    setFileError(null);
    setLocating(true);
    void requestPosition().then((result) => {
      if (request !== geoRequestRef.current) return;
      setLocating(false);
      if (result.ok) props.onSendLocation(result.position.latitude, result.position.longitude);
      else showError(GEO_MESSAGES[result.error]);
    });
  };

  const pickWith = (accept: string, capture: boolean) => {
    setOverlay(null);
    const input = fileRef.current;
    if (!input) return;
    input.accept = accept;
    if (capture) input.setAttribute('capture', 'environment');
    else input.removeAttribute('capture');
    input.click();
  };

  const preview = overlay !== null && typeof overlay === 'object' ? overlay : null;

  const openCamera = () => {
    if (props.disabled) return;
    if (nativeCamera) pickWith(ACCEPT_CAMERA, true);
    else setOverlay('camera');
  };

  const onPrimary = () => {
    if (recording) sendVoice();
    else if (mode === 'mic') {
      setOverlay(null);
      void voice.start();
    } else submit();
  };

  return (
    <div class="composer">
      {locating && <div class="composer-hint">{STR.locating}</div>}
      {fileError && (
        <div class="composer-error" role="alert">
          <span>{fileError}</span>
          <button type="button" aria-label={STR.dismissNotice} onClick={() => setFileError(null)}>
            ×
          </button>
        </div>
      )}
      {props.replyTo && (
        <ReplyBar replyTo={props.replyTo} brandName={props.brandName} onCancel={cancelReply} />
      )}
      <div class="composer-bar">
        {recording ? (
          <>
            <button
              type="button"
              class="composer-cancel"
              aria-label={STR.cancelRecording}
              onClick={voice.cancel}
            >
              <TrashIcon />
            </button>
            <div class="composer-recording">
              <span class="composer-rec-dot" aria-hidden="true" />
              <span class="composer-rec-time" aria-hidden="true">
                {formatDuration(voice.elapsedMs)}
              </span>
              <RecordingWave levels={voice.levels} />
            </div>
          </>
        ) : (
          <div class={'composer-field' + (emojiEnabled ? ' composer-field--emoji' : '')}>
            {emojiEnabled && (
              <button
                ref={emojiRef}
                type="button"
                class="composer-emoji"
                aria-label={STR.emoji}
                aria-expanded={overlay === 'emoji'}
                onPointerDown={keepFocus}
                onClick={() => setOverlay(overlay === 'emoji' ? null : 'emoji')}
              >
                <SmileIcon />
              </button>
            )}
            <textarea
              ref={areaRef}
              class="composer-input"
              rows={1}
              placeholder={STR.inputPlaceholder}
              aria-label={STR.inputLabel}
              enterkeyhint="send"
              value={text}
              onInput={(event) => setText(event.currentTarget.value)}
              onPaste={onPaste}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
            <button
              type="button"
              class="composer-attach"
              aria-label={STR.attach}
              disabled={props.disabled}
              onPointerDown={keepFocus}
              onClick={() => setOverlay('menu')}
            >
              <PaperclipIcon />
            </button>
            {cameraEnabled && !trimmed && (
              <button
                type="button"
                class="composer-camera"
                aria-label={STR.attachCamera}
                disabled={props.disabled}
                onPointerDown={keepFocus}
                onClick={openCamera}
              >
                <CameraIcon />
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          class={'composer-send composer-send--' + mode}
          aria-label={sendLabel}
          disabled={sendDisabled}
          onPointerDown={mode === 'text' && !recording ? keepFocus : undefined}
          onClick={onPrimary}
        >
          {mode === 'mic' ? <MicIcon /> : <SendIcon />}
        </button>
        <input ref={fileRef} type="file" accept={FILE_ACCEPT} hidden onChange={onFilePicked} />
      </div>
      {dragging && (
        <div class="drop-zone" aria-hidden="true">
          {STR.dropHint}
        </div>
      )}
      {overlay === 'emoji' && (
        <EmojiPicker anchor={emojiRef} onPick={insertEmoji} onClose={() => setOverlay(null)} />
      )}
      {overlay === 'camera' && (
        <CameraCapture
          onCapture={stage}
          onError={(kind) => showError(CAMERA_MESSAGES[kind])}
          onClose={closeOverlay}
        />
      )}
      {overlay === 'menu' && (
        <AttachMenu onPick={pickWith} onLocation={pickLocation} onClose={() => setOverlay(null)} />
      )}
      {preview && (
        <AttachPreview
          field={preview.field}
          file={preview.file}
          disabled={Boolean(props.disabled)}
          onSend={() => sendStaged(preview.field, preview.file)}
          onCancel={closeOverlay}
        />
      )}
    </div>
  );
}
