import { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Share2, ShieldCheck } from 'lucide-react';

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

export default function ShareTrackingBar({
  publicCode,
  communeName,
}: {
  requestId?: string;
  publicCode?: string | null;
  communeName?: string;
}) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(timerRef.current);
  }, []);

  const code = publicCode?.trim() ?? '';
  if (!code) return null;

  const path = `/rastrear/${encodeURIComponent(code)}`;
  const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}${path}` : path;
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`Seguimiento de ayuda en Alivía (${code}${communeName ? ` · ${communeName}` : ''}). Revisa el avance en vivo: ${shareUrl}`)}`;

  async function copy() {
    window.clearTimeout(timerRef.current);
    let ok: boolean;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        ok = true;
      } else {
        ok = legacyCopy(shareUrl);
      }
    } catch {
      ok = legacyCopy(shareUrl);
    }
    setStatus(ok ? 'copied' : 'failed');
    timerRef.current = window.setTimeout(() => setStatus('idle'), 3000);
  }

  return (
    <section className="share-tracking-bar" aria-label="Enlace público de seguimiento">
      <div className="share-tracking-info">
        <span className="share-tracking-label">
          <ShieldCheck size={15} aria-hidden="true" />
          Seguimiento público
        </span>
        <code className="share-tracking-code">{code}</code>
      </div>
      <div className="share-tracking-actions">
        <button
          type="button"
          className="btn secondary share-tracking-btn"
          onClick={() => void copy()}
        >
          {status === 'copied' ? (
            <Check size={14} aria-hidden="true" />
          ) : (
            <Copy size={14} aria-hidden="true" />
          )}
          {status === 'copied'
            ? 'Copiado'
            : status === 'failed'
              ? 'No se pudo copiar'
              : 'Copiar enlace'}
        </button>
        <span className="sr-only" role="status" aria-live="polite">
          {status === 'copied'
            ? 'Enlace público copiado'
            : status === 'failed'
              ? 'No se pudo copiar el enlace'
              : ''}
        </span>
        <a
          className="btn secondary share-tracking-btn"
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Share2 size={14} aria-hidden="true" />
          WhatsApp
        </a>
        <a
          className="btn secondary share-tracking-btn"
          href={path}
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink size={14} aria-hidden="true" />
          Ver avance
        </a>
      </div>
    </section>
  );
}
