import { useState } from 'react';
import { Check, Copy, ExternalLink, Share2, ShieldCheck } from 'lucide-react';
import { publicTrackingCode } from '@alivia/contracts/public-code.mjs';

export default function ShareTrackingBar({
  requestId,
  publicCode,
  communeName,
}: {
  requestId: string;
  publicCode?: string | null;
  communeName?: string;
}) {
  const [copied, setCopied] = useState(false);
  const code = publicCode?.trim() || publicTrackingCode('request', requestId);
  const path = `/rastrear/${encodeURIComponent(code)}`;
  const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}${path}` : path;
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`Seguimiento de ayuda en Alivía (${code}${communeName ? ` · ${communeName}` : ''}). Revisa el avance en vivo: ${shareUrl}`)}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
    }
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
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? 'Copiado' : 'Copiar enlace'}
        </button>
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
