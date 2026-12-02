import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Alert, DetailDialog } from './ui';

export function revealInvalidControl(event: FormEvent<HTMLFormElement>) {
  const field = event.target as HTMLElement;
  for (let parent = field.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  if (event.currentTarget.querySelector('input:invalid,select:invalid,textarea:invalid') !== field)
    return;
  requestAnimationFrame(() => {
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: 'nearest' });
  });
}

export function CommunityResult({ message }: { message?: string }) {
  const result = useRef<HTMLDivElement>(null);
  const [dismissed, setDismissed] = useState<string>();
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!message || paused) return;
    setDismissed(undefined);
    const timer = setTimeout(() => setDismissed(message), 4500);
    return () => clearTimeout(timer);
  }, [message, paused]);
  return message && message !== dismissed ? (
    <div className="live-toast-layer" aria-live="polite" aria-atomic="true">
      <div
        ref={result}
        className="community-result floating-toast"
        role="status"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <Alert tone="success">{message}</Alert>
        <button
          type="button"
          className="icon-btn"
          aria-label="Cerrar aviso"
          onClick={() => setDismissed(message)}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  ) : null;
}

export function CommunityDialog({
  title,
  children,
  busy = false,
  close,
  map = false,
}: {
  title: string;
  children: ReactNode;
  busy?: boolean;
  close: () => void;
  map?: boolean;
}) {
  return (
    <DetailDialog
      className={`community-dialog${map ? ' community-map-dialog' : ''}`}
      label={title}
      busy={busy}
      onClose={close}
      resultFocus="local"
    >
      <div className="dialog-title">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Cerrar ventana"
          disabled={busy}
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <div className="community-dialog-body">{children}</div>
    </DetailDialog>
  );
}
