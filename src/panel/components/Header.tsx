import type { Ref } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { ApiAttendant } from '../api/types';
import { STR } from '../lib/strings';
import { CloseIcon } from './icons';

function ChevronIcon() {
  return (
    <svg
      class="header-close-chevron"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
    >
      <path
        d="m6 9.5 6 6 6-6"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

function usePointerAction(action: () => void) {
  const firedAtRef = useRef(0);
  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      firedAtRef.current = Date.now();
      action();
    },
    onClick: () => {
      if (Date.now() - firedAtRef.current > 500) action();
    },
  };
}

export function Header(props: {
  name: string;
  logo: string;
  brandGradient: boolean;
  loading: boolean;
  attendant: ApiAttendant | null;
  showEnd: boolean;
  onEnd(): void;
  endRef: Ref<HTMLButtonElement>;
  showClose: boolean;
  onClose(): void;
}) {
  const initial = (props.name.trim().charAt(0) || 'P').toUpperCase();
  const closeAction = usePointerAction(props.onClose);
  const [failedLogo, setFailedLogo] = useState('');
  const logo = props.logo === failedLogo ? '' : props.logo;

  return (
    <header class={'header' + (props.brandGradient ? ' header--brand' : '')}>
      <span class={'header-avatar' + (logo ? ' header-avatar--logo' : '')} aria-hidden="true">
        {logo ? (
          <img class="header-logo" src={logo} alt="" onError={() => setFailedLogo(logo)} />
        ) : (
          !props.loading && initial
        )}
      </span>
      <div class="header-meta">
        {props.loading ? (
          <span class="header-name-skeleton" aria-hidden="true" />
        ) : (
          <span class="header-name">{props.name}</span>
        )}
        <div role="status">
          {props.attendant && (
            <span class={'header-status header-status--' + props.attendant.status}>
              <span class="header-status-name">{props.attendant.name}</span>
              <span>
                <span aria-hidden="true">· </span>
                {STR.attendantStatus[props.attendant.status]}
              </span>
            </span>
          )}
        </div>
      </div>
      {props.showEnd && (
        <button
          type="button"
          class="header-end"
          aria-label={STR.endChatLabel}
          aria-haspopup="dialog"
          ref={props.endRef}
          onClick={props.onEnd}
        >
          {STR.endChat}
        </button>
      )}
      {props.showClose && (
        <button type="button" class="header-close" aria-label={STR.close} {...closeAction}>
          <ChevronIcon />
          <CloseIcon class="header-close-x" />
        </button>
      )}
    </header>
  );
}
