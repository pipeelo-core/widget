import { useState } from 'preact/hooks';
import { STR } from '../lib/strings';
import { Sheet } from './Sheet';

export function EndChatSheet(props: {
  pending: boolean;
  onConfirm(): Promise<boolean>;
  onCancel(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const blocked = busy || props.pending;

  const confirm = () => {
    if (blocked) return;
    setBusy(true);
    setFailed(false);
    void props.onConfirm().then((done) => {
      if (done) return;
      setBusy(false);
      setFailed(true);
    });
  };

  return (
    <Sheet title={STR.endChatTitle} onClose={props.onCancel}>
      <div class="end-chat">
        <p class="end-chat-text">{STR.endChatText}</p>
        {props.pending && <p class="end-chat-hint">{STR.endChatPending}</p>}
        {failed && (
          <p class="end-chat-error" role="alert">
            {STR.endChatFailed}
          </p>
        )}
        <div class="end-chat-actions">
          <button type="button" class="end-chat-cancel" onClick={props.onCancel}>
            {STR.endChatCancel}
          </button>
          <button type="button" class="end-chat-confirm" aria-disabled={blocked} onClick={confirm}>
            {busy ? STR.endChatBusy : STR.endChat}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
