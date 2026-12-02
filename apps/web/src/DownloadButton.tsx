import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2 } from 'lucide-react';
import { ApiError } from './api';
import { ErrorBox } from './ui';

export default function DownloadButton({
  url,
  format,
  children,
  disabled = false,
}: {
  url: string;
  format: 'pdf' | 'xlsx';
  children: React.ReactNode;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setReady(false), 6500);
    return () => window.clearTimeout(timer);
  }, [ready]);
  async function download() {
    setBusy(true);
    setError(null);
    setReady(false);
    try {
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) {
        const result = await response.json();
        throw new ApiError(result.error || 'Documento no disponible.', response.status);
      }
      const expected =
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      if (!response.headers.get('content-type')?.includes(expected))
        throw new Error('El servidor no devolvió un documento válido.');
      const blob = await response.blob(),
        objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download =
        response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ??
        `reporte.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      setReady(true);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
    } catch (e) {
      setError(
        e instanceof TypeError
          ? new Error('Se perdió la conexión. Vuelve a descargar el documento.')
          : e,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="download-control">
      <button
        type="button"
        className="btn secondary"
        disabled={disabled || busy}
        onClick={download}
      >
        {busy ? <Loader2 size={16} className="spin" /> : <Download size={16} />} {children}
      </button>
      {ready && (
        <span className="download-ready" role="status">
          <CheckCircle2 size={14} />
          {format.toUpperCase()} listo
        </span>
      )}
      <ErrorBox error={error} />
    </div>
  );
}
