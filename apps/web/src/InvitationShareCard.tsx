import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import QRCode from 'qrcode';

export function buildInvitationQrMatrix(value: string, margin = 2): { size: number; path: string } {
  const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
  const modules = qr.modules;
  const n = modules.size;
  const parts: string[] = [];

  for (let row = 0; row < n; row++) {
    let col = 0;
    while (col < n) {
      if (!modules.get(row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (col < n && modules.get(row, col)) col++;
      parts.push(`M${start + margin} ${row + margin}h${col - start}v1h-${col - start}z`);
    }
  }

  return { size: n + margin * 2, path: parts.join('') };
}

export function InvitationShareCard({
  link,
  onCreateAnother,
  heading = 'Invitación lista para compartir',
  description = 'Escanea el código QR con la cámara del celular o comparte el enlace. Vence en 72 horas.',
  compact = false,
}: {
  link: string;
  onCreateAnother?: () => void;
  heading?: string;
  description?: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const linkRef = useRef<HTMLInputElement>(null);

  const qr = useMemo(() => buildInvitationQrMatrix(link, 2), [link]);

  useEffect(() => {
    setCopied(false);
    requestAnimationFrame(() => {
      cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }, [link]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      linkRef.current?.focus();
      linkRef.current?.select();
    }
  }

  async function downloadQr() {
    if (downloading) return;
    setDownloading(true);
    try {
      const dataUrl = await QRCode.toDataURL(link, {
        width: 512,
        margin: 3,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f2c36', light: '#ffffff' },
      });
      const anchor = document.createElement('a');
      anchor.href = dataUrl;
      anchor.download = 'invitacion-alivia-qr.png';
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      ref={cardRef}
      className={`invitation-result${compact ? ' is-compact' : ''}`}
      role="status"
    >
      <div className="invitation-result-heading">
        <strong>{heading}</strong>
        <p>{description}</p>
      </div>

      <div className="invitation-share-body">
        <div className="invitation-qr-box">
          <svg
            className="invitation-qr-svg"
            viewBox={`0 0 ${qr.size} ${qr.size}`}
            shapeRendering="crispEdges"
            role="img"
            aria-label="Código QR de la invitación"
          >
            <rect width={qr.size} height={qr.size} fill="#ffffff" />
            <path d={qr.path} fill="#0f2c36" />
          </svg>
          <button
            type="button"
            className="btn secondary invitation-qr-download"
            disabled={downloading}
            onClick={() => void downloadQr()}
          >
            <Download size={16} aria-hidden="true" />
            {downloading ? 'Preparando…' : 'Descargar QR'}
          </button>
        </div>

        <div className="invitation-link-box">
          <label>
            Enlace de invitación
            <input
              ref={linkRef}
              readOnly
              value={link}
              onFocus={event => event.target.select()}
            />
          </label>
          <div className="invitation-actions">
            <button type="button" className="btn secondary" onClick={() => void copyLink()}>
              {copied ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
              {copied ? 'Copiado' : 'Copiar enlace'}
            </button>
            {onCreateAnother && (
              <button type="button" className="btn text" onClick={onCreateAnother}>
                Crear otra invitación
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
