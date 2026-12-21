import { useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  CircleAlert,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Table2,
  X,
} from 'lucide-react';
import { useDatePopoverFocus } from './public-filter-focus';

export interface PublicExportOption {
  key: 'pdf' | 'xlsx' | 'csv';
  label: string;
  hint?: string;
  url: string;
  fallbackFilename: string;
  expectedMime: string;
  disabled?: boolean;
  disabledReason?: string;
}

const DONE_LABELS: Record<PublicExportOption['key'], string> = {
  pdf: 'PDF listo',
  xlsx: 'Excel listo',
  csv: 'CSV listo',
};

function FormatIcon({ format }: { format: PublicExportOption['key'] }) {
  if (format === 'xlsx') return <FileSpreadsheet size={16} aria-hidden="true" />;
  if (format === 'pdf') return <FileText size={16} aria-hidden="true" />;
  return <Table2 size={16} aria-hidden="true" />;
}

export default function PublicExportMenu({
  label = 'Exportar',
  panelLabel,
  scopeSummary,
  options,
  className,
}: {
  label?: string;
  panelLabel: string;
  scopeSummary?: string;
  options: PublicExportOption[];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<'start' | 'end'>('end');
  const [busyKey, setBusyKey] = useState<PublicExportOption['key'] | null>(null);
  const [doneLabel, setDoneLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const close = useDatePopoverFocus(open, setOpen, triggerRef, wrapRef);

  useEffect(() => {
    if (!doneLabel) return;
    const timer = window.setTimeout(() => setDoneLabel(null), 4000);
    return () => window.clearTimeout(timer);
  }, [doneLabel]);

  function toggleOpen() {
    if (!open && triggerRef.current && typeof window !== 'undefined') {
      const rect = triggerRef.current.getBoundingClientRect();
      if (rect.width > 0 && window.innerWidth > 0) {
        setSide(rect.left + rect.width / 2 < window.innerWidth / 2 ? 'start' : 'end');
      }
    }
    setOpen((current) => !current);
  }

  async function handleExport(option: PublicExportOption) {
    if (busyKey || option.disabled) return;
    close();
    setBusyKey(option.key);
    setError(null);
    setDoneLabel(null);
    try {
      const response = await fetch(option.url, { credentials: 'same-origin' });
      if (!response.ok) {
        let message = 'No pudimos generar el archivo. Inténtalo de nuevo.';
        try {
          const payload = (await response.json()) as { error?: string };
          if (payload?.error) message = payload.error;
        } catch {
          // Non-JSON error body
        }
        throw new Error(message);
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes(option.expectedMime)) {
        throw new Error('El servidor no devolvió un archivo válido.');
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download =
        response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ??
        option.fallbackFilename;
      document.body.append(link);
      link.click();
      link.remove();
      setDoneLabel(DONE_LABELS[option.key]);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'Sin conexión. Vuelve a intentar la descarga cuando regrese internet.'
          : err instanceof Error
            ? err.message
            : 'No pudimos descargar el archivo.',
      );
    } finally {
      setBusyKey(null);
    }
  }

  const isBusy = busyKey !== null;

  return (
    <div className={className ? `rt-export-wrap ${className}` : 'rt-export-wrap'} ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="rt-utility-btn rt-export-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        disabled={isBusy}
        data-copied={doneLabel ? '' : undefined}
        onClick={toggleOpen}
      >
        {isBusy ? (
          <Loader2 size={15} aria-hidden="true" className="rt-spin" />
        ) : doneLabel ? (
          <Check size={15} aria-hidden="true" />
        ) : (
          <Download size={15} aria-hidden="true" />
        )}
        <span>{isBusy ? 'Generando…' : (doneLabel ?? label)}</span>
        <ChevronDown size={14} aria-hidden="true" className="rt-chevron" />
      </button>

      {open && (
        <div
          id={panelId}
          className="rt-export-popover"
          data-side={side}
          role="group"
          aria-label={panelLabel}
        >
          {scopeSummary && <p className="rt-export-scope">{scopeSummary}</p>}
          <div className="rt-export-options">
            {options.map((option) => (
              <button
                key={option.key}
                type="button"
                className="rt-export-option"
                disabled={option.disabled || isBusy}
                onClick={() => void handleExport(option)}
              >
                <span className="rt-export-option-icon">
                  <FormatIcon format={option.key} />
                </span>
                <span className="rt-export-option-body">
                  <span className="rt-export-option-label">{option.label}</span>
                  {(option.disabled && option.disabledReason) || option.hint ? (
                    <span
                      className={
                        option.disabled
                          ? 'rt-export-option-hint rt-export-option-warn'
                          : 'rt-export-option-hint'
                      }
                    >
                      {option.disabled && option.disabledReason
                        ? option.disabledReason
                        : option.hint}
                    </span>
                  ) : null}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <span className="rt-sr-only" aria-live="polite">
        {doneLabel ?? ''}
      </span>

      {error && (
        <div role="alert" className="rt-export-error" data-side={side}>
          <CircleAlert size={15} aria-hidden="true" className="rt-export-error-icon" />
          <span>{error}</span>
          <button
            type="button"
            className="rt-export-error-close"
            aria-label="Cerrar aviso"
            onClick={() => setError(null)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
