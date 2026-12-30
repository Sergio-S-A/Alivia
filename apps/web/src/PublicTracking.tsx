import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  ClipboardList,
  Copy,
  Home,
  Link2,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  Truck,
  X,
} from 'lucide-react';
import Wordmark from './landing/Wordmark';
import PublicExportMenu from './PublicExportMenu';
import PublicPagination from './PublicPagination';
import { useDatePopoverFocus, useMobileFilterFocus } from './public-filter-focus';
import { PERU_DEPARTMENTS, departmentLabel } from './peru-departments';
import { Link, formatPlace, navigate, num } from './ui';
import {
  buildAidSummaries,
  buildCaseCoverage,
  buildProductTracks,
  caseSorts,
  closedWithoutReceipt,
  datePresets,
  detectDatePreset,
  directoryFilters,
  formatDateRangeChip,
  latestIso,
  presetFromDate,
  quickDatePresets,
  stages,
  suffix,
  usePublicQuery,
  validCode,
  validDirectory,
  validMovements,
  validTracking,
  type AidSummary,
  type CaseSort,
  type CoverageSummary,
  type FiveLevel,
  type MovementRow,
  type ProductTrack,
  type PublicCase,
  type QuickDatePreset,
  type Shipment,
  type TrackTone,
  type Tracking,
} from './public-tracking';
import './public-route-styles';
import './public-tracking.css';

type Tone = 'start' | 'moving' | 'confirmed' | 'attention';
type StepStatus = 'done' | 'current' | 'pending' | 'alert';

const clock = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const compactClock = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const dayClock = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const timeClock = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const ISO_WITH_TZ = /T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/i;

function isValidIso(at?: string | null): at is string {
  return Boolean(at && ISO_WITH_TZ.test(at) && Number.isFinite(Date.parse(at)));
}

function Stamp({ at, compact = false }: { at?: string | null; compact?: boolean }) {
  if (!at || !Number.isFinite(Date.parse(at))) return <>Sin fecha registrada</>;
  const formatter = compact ? compactClock : clock;
  return <time dateTime={at}>{formatter.format(new Date(at))}</time>;
}

const shortCode = (code: string) =>
  code.length > 14 ? code.slice(0, 8) + '…' + code.slice(-4) : code;

function StatusIcon({ tone, size = 16 }: { tone: Tone; size?: number }) {
  switch (tone) {
    case 'confirmed':
      return <CircleCheck size={size} aria-hidden="true" />;
    case 'attention':
      return <CircleAlert size={size} aria-hidden="true" />;
    case 'moving':
      return <Truck size={size} aria-hidden="true" />;
    default:
      return <ClipboardList size={size} aria-hidden="true" />;
  }
}

let lastCopyAnnouncement = '';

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

function useCopyFeedback(value: string, doneLabel: string) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [announcement, setAnnouncement] = useState('');
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(timerRef.current);
  }, []);

  async function copy() {
    window.clearTimeout(timerRef.current);
    let ok: boolean;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        ok = true;
      } else {
        ok = legacyCopy(value);
      }
    } catch {
      ok = legacyCopy(value);
    }
    let message = ok ? doneLabel : 'No se pudo copiar';
    if (message === lastCopyAnnouncement) message += '\u00A0';
    lastCopyAnnouncement = message;
    setState(ok ? 'copied' : 'failed');
    setAnnouncement('');
    requestAnimationFrame(() => setAnnouncement(message));
    timerRef.current = window.setTimeout(() => {
      setState('idle');
      setAnnouncement('');
    }, 2200);
  }

  return { state, announcement, copy };
}

function CopyAction({
  value,
  label,
  doneLabel,
  kind = 'code',
}: {
  value: string;
  label: string;
  doneLabel: string;
  kind?: 'code' | 'link';
}) {
  const { state, announcement, copy } = useCopyFeedback(value, doneLabel);

  return (
    <span className="rt-copy">
      <button
        type="button"
        className="rt-utility-btn"
        data-copied={state === 'copied' ? '' : undefined}
        data-failed={state === 'failed' ? '' : undefined}
        onClick={() => void copy()}
      >
        {state === 'copied' ? (
          <Check size={16} aria-hidden="true" />
        ) : kind === 'link' ? (
          <Link2 size={16} aria-hidden="true" />
        ) : (
          <Copy size={16} aria-hidden="true" />
        )}
        <span>{state === 'copied' ? doneLabel : label}</span>
      </button>
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
    </span>
  );
}

function CodeCopyChip({ code }: { code: string }) {
  const { state, announcement, copy } = useCopyFeedback(code, `Código ${code} copiado`);
  const copied = state === 'copied';
  return (
    <div className="rt-code-cell">
      <span className="rt-code-label" aria-hidden="true">
        Código
      </span>
      <button
        type="button"
        className="mv-code-chip"
        title={copied ? 'Código copiado' : `Copiar código ${code}`}
        aria-label={copied ? `Código ${code} copiado` : `Copiar código ${code}`}
        data-copied={copied ? '' : undefined}
        data-failed={state === 'failed' ? '' : undefined}
        onClick={() => void copy()}
      >
        {copied ? (
          <span className="mv-chip-done">
            <Check size={14} aria-hidden="true" />
            <span>Copiado</span>
          </span>
        ) : (
          <>
            <code className="mv-code-text">{shortCode(code)}</code>
            <span className="mv-chip-icon" aria-hidden="true">
              <Copy size={13} />
            </span>
          </>
        )}
      </button>
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
    </div>
  );
}

function Shell({ children, back }: { children: ReactNode; back?: ReactNode }) {
  return (
    <div className="rt-page">
      <a href="#main" className="skip-link">
        Ir al contenido
      </a>
      <header className="rt-header">
        <div className={back ? 'rt-wrap rt-header-bar rt-header-detail' : 'rt-wrap rt-header-bar'}>
          {back}
          <Link to="/" className="rt-brand" aria-label="Alivía · Inicio">
            <Wordmark />
          </Link>
          {back === undefined && (
            <nav aria-label="Navegación principal" className="rt-top-nav">
              <Link to="/" className="rt-nav-link">
                <Home size={16} aria-hidden="true" />
                <span>Inicio</span>
              </Link>
              <Link to="/rastrear" className="rt-nav-link" aria-current="page">
                <ClipboardList size={16} aria-hidden="true" />
                <span>Solicitudes</span>
              </Link>
              <Link to="/movimientos" className="rt-nav-link">
                <BookOpen size={16} aria-hidden="true" />
                <span>Movimientos</span>
              </Link>
            </nav>
          )}
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

type Filters = ReturnType<typeof directoryFilters>;
type ReturnTarget = RefObject<string | null>;

function useReturnFocus(target: ReturnTarget, ready: boolean) {
  useEffect(() => {
    if (!ready || !target.current) return;
    // Wait for the router's main focus, but never steal focus from an input.
    const frame = requestAnimationFrame(() => {
      const origin = target.current;
      target.current = null;
      if (document.activeElement !== document.body && document.activeElement?.id !== 'main') return;
      const links = document.querySelectorAll<HTMLAnchorElement>('.rt-record-link, .rt-aid-card');
      Array.from(links)
        .find((link) => link.pathname === origin || link.pathname + link.search === origin)
        ?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [target, ready]);
}

function SearchForm({
  filters,
  errorCode,
  inputRef,
  compact = false,
}: {
  filters: Filters;
  errorCode?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  compact?: boolean;
}) {
  const inputId = useId();
  const expected = errorCode ?? filters.q;
  const [value, setValue] = useState(expected);
  const [prevExpected, setPrevExpected] = useState(expected);
  if (prevExpected !== expected) {
    setPrevExpected(expected);
    setValue(expected);
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('term') as HTMLInputElement;
    const term = value.trim();
    const code = term.toUpperCase();
    if (code === errorCode || (/^(?:ALV|ENV)-/.test(code) && !validCode(code))) {
      input.setCustomValidity(
        code === errorCode
          ? 'Revisa el código antes de volver a buscar.'
          : 'Copia el código completo, incluido el guion.',
      );
      input.reportValidity();
      input.select();
      return;
    }
    if (validCode(code)) {
      navigate('/rastrear/' + encodeURIComponent(code) + suffix(filters));
      return;
    }
    if (!errorCode && term === filters.q && filters.page === 1) {
      document.getElementById('rt-list')?.focus();
      return;
    }
    navigate('/rastrear' + suffix({ ...filters, q: term, page: 1 }));
  }

  return (
    <form
      role="search"
      aria-label="Consultar ayuda"
      className={compact ? 'rt-search rt-search-compact' : 'rt-search'}
      onSubmit={search}
    >
      <label htmlFor={inputId} className={compact ? 'rt-sr-only' : undefined}>
        Código, comunidad, distrito o producto
      </label>
      <div className="rt-search-controls">
        <div className="rt-search-field">
          {compact && <Search aria-hidden="true" size={17} className="rt-search-icon" />}
          <input
            ref={inputRef}
            id={inputId}
            name="term"
            type="search"
            value={value}
            maxLength={60}
            placeholder={compact ? 'Código, comunidad o zona' : 'ALV-… o ENV-…'}
            onChange={(event) => {
              event.currentTarget.setCustomValidity('');
              setValue(event.target.value);
            }}
            autoComplete="off"
            required={!filters.q || Boolean(errorCode)}
          />
        </div>
        <button type="submit">
          {!compact && <Search aria-hidden="true" size={18} />}
          <span>Buscar</span>
        </button>
      </div>
    </form>
  );
}

const notices = {
  offline: 'Sin conexión. Los datos se actualizarán cuando vuelva internet.',
  unavailable: 'No pudimos consultar los registros.',
  busy: 'Hay muchas consultas. Inténtalo en un minuto.',
  invalid: 'Revisa el código. Copia todas las letras y números, incluido ALV- o ENV-.',
  missing: 'No encontramos ese código. Comprueba que esté completo.',
};

function Notice({
  result,
  detail = false,
}: {
  result: ReturnType<typeof usePublicQuery>;
  detail?: boolean;
}) {
  if (result.pending && !result.data) {
    return (
      <p role="status" className="rt-message">
        {detail ? 'Consultando seguimiento…' : 'Cargando solicitudes…'}
      </p>
    );
  }
  if (!result.issue) return null;
  return (
    <div role="alert" className="rt-message rt-warning">
      <CircleAlert size={18} aria-hidden="true" className="rt-message-icon" />
      <div className="rt-message-body">
        <p>
          {result.issue === 'offline' && !result.data && !detail
            ? 'Búsqueda pendiente de conexión.'
            : notices[result.issue]}
        </p>
        {result.checked && (
          <p className="rt-meta">
            Datos de la última consulta exitosa: <Stamp at={result.checked} /> (hora de Perú).
          </p>
        )}
        {(result.issue === 'busy' || result.issue === 'unavailable') && (
          <button
            className="rt-inline-btn"
            type="button"
            disabled={result.pending}
            onClick={result.retry}
          >
            <RotateCw size={15} aria-hidden="true" />
            <span>{result.pending ? 'Reintentando…' : 'Reintentar'}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function listStatus(item: PublicCase, confirmed: boolean): { label: string; tone: Tone } {
  switch (item.state) {
    case 'PRESENTADA':
      return { label: 'Solicitud registrada', tone: 'start' };
    case 'EN_ATENCION':
      return { label: 'Ayuda reservada', tone: 'start' };
    case 'PREPARADA':
      return { label: 'Listo para recoger', tone: 'moving' };
    case 'EN_TRANSITO':
      return { label: 'Ayuda en camino', tone: 'moving' };
    case 'INTERRUMPIDO':
      return { label: 'Traslado detenido', tone: 'attention' };
    case 'LLEGADA_REGISTRADA':
      return { label: 'Llegó · por confirmar', tone: 'moving' };
    case 'CON_OBSERVACIONES':
      return { label: 'Con observaciones', tone: 'attention' };
    case 'PARCIAL':
      return {
        label: item.stageBucket === 'transit' ? 'Verificando entrega' : 'Entregada parcialmente',
        tone: 'attention',
      };
    case 'SIN_CONFIRMACION':
      return { label: 'Entrega no completada', tone: 'attention' };
    case 'ENTREGADA':
      return confirmed
        ? { label: 'Entrega completa', tone: 'confirmed' }
        : { label: 'Entrega registrada', tone: 'attention' };
    default:
      return { label: item.stageLabel, tone: 'start' };
  }
}

function formatTerritory(
  district: string,
  province: string,
  department: string,
  hasCommunity: boolean,
) {
  if (!hasCommunity) {
    const parts: string[] = [];
    if (province) parts.push('Provincia de ' + province);
    if (department && department !== province) parts.push(department);
    return parts.join(' · ');
  }
  const unique: string[] = [];
  for (const part of [district, province, department]) {
    if (part && unique.at(-1) !== part) unique.push(part);
  }
  if (unique.length === 0) return '';
  if (unique.length === 1) return 'Distrito de ' + unique[0];
  if (unique.length === 2) return unique[0] + ', ' + unique[1];
  return unique[0] + ', ' + unique[1] + ' · ' + unique[2];
}

function CoverageLegend() {
  return (
    <ul className="rt-legend-strip" aria-label="Significado de los colores de avance">
      <li>
        <span className="rt-dot" data-tone="confirmed" aria-hidden="true" />
        <span>Recibido</span>
      </li>
      <li>
        <span className="rt-dot" data-tone="active" aria-hidden="true" />
        <span>En curso</span>
      </li>
      <li>
        <span className="rt-dot" data-tone="empty" aria-hidden="true" />
        <span>Falta</span>
      </li>
    </ul>
  );
}

function DirectoryItem({
  item,
  tail,
  coverage,
}: {
  item: PublicCase;
  tail: string;
  coverage: CoverageSummary | null;
}) {
  const community = item.communityName?.trim() || '';
  const district = formatPlace(item.communeName);
  const province = formatPlace(item.provinceName);
  const department = formatPlace(item.departmentName);
  const territory = formatTerritory(district, province, department, Boolean(community));
  const received =
    item.state === 'ENTREGADA' &&
    item.stageBucket === 'delivered' &&
    item.createdAt &&
    item.receiptConfirmedAt &&
    Date.parse(item.receiptConfirmedAt) >= Date.parse(item.createdAt)
      ? item.receiptConfirmedAt
      : null;
  const fallback = listStatus(item, Boolean(received));
  const tone: Tone = coverage
    ? coverage.ratioTone === 'confirmed' && coverage.progressPercent === 100
      ? 'confirmed'
      : coverage.summaryParts.some((p) => p.tone === 'attention')
        ? 'attention'
        : coverage.progressSegments.length > 0
          ? 'moving'
          : 'start'
    : fallback.tone;

  const title = community || 'Distrito de ' + district;
  const href = '/rastrear/' + encodeURIComponent(item.code) + tail;

  return (
    <li>
      <article
        className={coverage ? 'rt-record rt-card rt-card-cov' : 'rt-record rt-card'}
        data-tone={tone}
      >
        <div className="rt-place">
          <h3>
            <Link className="rt-record-link" to={href}>
              {title}
            </Link>
          </h3>
          {territory && <span className="rt-meta">{territory}</span>}
          <div className="rt-dates">
            <span>
              Ayuda solicitada: <Stamp at={item.createdAt} />
            </span>
            {received && (
              <span className="rt-received">
                Ayuda entregada: <Stamp at={received} />
              </span>
            )}
          </div>
        </div>

        {coverage ? (
          <>
            <div className="rt-case-progress">
              <span
                className="rt-need-ratio"
                data-tone={coverage.ratioTone}
                aria-label={`${num(coverage.receivedCount)} de ${num(coverage.requested)}`}
              >
                <strong>{num(coverage.receivedCount)}</strong>
                <span className="rt-need-denom"> / {num(coverage.requested)}</span>
              </span>
              <div
                className="rt-progress-track"
                role="progressbar"
                aria-valuenow={coverage.progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={coverage.progressAria}
              >
                {coverage.progressSegments.map((segment) => (
                  <span
                    key={segment.tone}
                    className="rt-progress-fill"
                    data-tone={segment.tone}
                    style={{
                      flex: `0 1 ${segment.percent}%`,
                      inlineSize: `${segment.percent}%`,
                    }}
                  />
                ))}
              </div>
            </div>
            <p className="rt-prod-summary rt-case-summary">
              {coverage.summaryParts.map((part, idx) => (
                <span key={part.text} className="rt-summary-part" data-tone={part.tone}>
                  {part.text}
                  {idx < coverage.summaryParts.length - 1 && (
                    <span className="rt-sep" aria-hidden="true">
                      ·
                    </span>
                  )}
                </span>
              ))}
            </p>
          </>
        ) : (
          <div className="rt-state" data-tone={fallback.tone}>
            <span className="rt-state-text">
              <StatusIcon tone={fallback.tone} size={16} />
              <strong>{fallback.label}</strong>
            </span>
          </div>
        )}

        <CodeCopyChip code={item.code} />

        <span className="rt-go" aria-hidden="true">
          <ArrowRight size={18} />
        </span>
      </article>
    </li>
  );
}

function useSentinelStuck(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = ref.current;
    const target = el?.nextElementSibling;
    if (!el || !target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        target.classList.toggle(
          'is-stuck',
          !entry.isIntersecting && entry.boundingClientRect.top < 0,
        );
      },
      { threshold: 0 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      target.classList.remove('is-stuck');
    };
  }, [ref]);
}

function MobileThumbNav({ onActiveTap }: { onActiveTap: () => void }) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let lastY = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const y = Math.max(0, Math.min(window.scrollY, maxScroll));
        const delta = y - lastY;
        if (y < 72 || maxScroll - y < 96) {
          setHidden(false);
        } else if (delta > 10) {
          setHidden(true);
        } else if (delta < -6) {
          setHidden(false);
        }
        lastY = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <nav
      aria-label="Secciones públicas"
      className={hidden ? 'rt-thumb-nav is-hidden' : 'rt-thumb-nav'}
    >
      <Link to="/" className="rt-thumb-item">
        <Home size={20} aria-hidden="true" />
        <span>Inicio</span>
      </Link>
      <button
        type="button"
        className="rt-thumb-item rt-thumb-active"
        aria-current="page"
        onClick={onActiveTap}
      >
        <ClipboardList size={20} aria-hidden="true" />
        <span>Solicitudes</span>
      </button>
      <Link to="/movimientos" className="rt-thumb-item">
        <BookOpen size={20} aria-hidden="true" />
        <span>Movimientos</span>
      </Link>
    </nav>
  );
}

function Directory({ filters, target }: { filters: Filters; target: ReturnTarget }) {
  const tail = suffix(filters);
  const result = usePublicQuery('/api/public/cases' + tail, validDirectory, 0, true);
  const { data } = result;
  const isUpdating = Boolean(result.pending && data);
  useReturnFocus(target, !!data);

  const datePopoverId = useId();
  const mobileSheetId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const desktopSentinelRef = useRef<HTMLDivElement>(null);
  const mobileSentinelRef = useRef<HTMLDivElement>(null);
  const dateWrapRef = useRef<HTMLDivElement>(null);
  const dateTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  useSentinelStuck(desktopSentinelRef);
  useSentinelStuck(mobileSentinelRef);

  const [dateOpen, setDateOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const closeDatePopover = useDatePopoverFocus(dateOpen, setDateOpen, dateTriggerRef, dateWrapRef);
  const { sheet: mobileSheetRef, close: closeMobileSheet } = useMobileFilterFocus(
    mobileSheetOpen,
    setMobileSheetOpen,
    mobileTriggerRef,
  );

  function change(next: Partial<Filters>) {
    const nextSuffix = suffix({ ...filters, page: 1, ...next });
    if (nextSuffix !== tail) navigate('/rastrear' + nextSuffix);
  }

  function focusSearch() {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'instant' : 'smooth' });
    const input = searchInputRef.current;
    if (input) {
      input.focus({ preventScroll: true });
      input.select();
    }
  }

  const hasSearch = Boolean(filters.q);
  const hasDepartment = Boolean(filters.department);
  const hasDate = Boolean(filters.from || filters.to);
  const hasCustomSort = filters.sort !== 'recent';
  const hasStage = filters.stage !== 'all';
  const hasAnyFilter = hasSearch || hasDepartment || hasDate || hasStage || hasCustomSort;
  const toolsCount = (hasDepartment ? 1 : 0) + (hasCustomSort ? 1 : 0) + (hasDate ? 1 : 0);
  const dateChip = formatDateRangeChip(filters.from, filters.to);
  const activePreset = detectDatePreset(filters.from, filters.to);

  function onQuickDate(nextPreset: QuickDatePreset, closePopover = false) {
    if (nextPreset === 'all') {
      change({ from: '', to: '' });
    } else {
      change({ from: presetFromDate(nextPreset), to: '' });
    }
    if (closePopover) closeDatePopover();
  }

  function handleResetClick() {
    setDateOpen(false);
    setMobileSheetOpen(false);
  }

  return (
    <div className="rt-directory-shell">
      <section className="rt-wrap rt-intro">
        <h1>
          Rastrear{' '}
          <span>
            solicitudes
            <svg aria-hidden="true" viewBox="0 0 180 12" preserveAspectRatio="none">
              <path d="M3 9 Q75 0 177 6" />
            </svg>
          </span>
        </h1>
        <p className="rt-intro-text">
          Consulta el estado de cada solicitud por código, comunidad, distrito o producto.
        </p>
      </section>

      <div ref={desktopSentinelRef} className="rt-sticky-sentinel" aria-hidden="true" />
      <div className="rt-controls-outer">
        <div className="rt-wrap rt-controls-bar">
          <div className="rt-search-slot">
            <SearchForm filters={filters} inputRef={searchInputRef} compact />
          </div>
          <div
            ref={mobileSentinelRef}
            className="rt-sticky-sentinel rt-mobile-sentinel"
            aria-hidden="true"
          />
          <div className="rt-stages-sticky">
            <fieldset className="rt-stages">
              <legend className="rt-sr-only">Filtrar por etapa</legend>
              {Object.entries(stages).map(([id, label]) => (
                <label key={id} className="rt-stage-option">
                  <input
                    type="radio"
                    name="rt-stage"
                    value={id}
                    className="rt-sr-only"
                    checked={filters.stage === id}
                    onChange={() => change({ stage: id })}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          </div>
        </div>
      </div>

      <section aria-labelledby="rt-list" className="rt-wrap rt-directory">
        <div className="rt-list-head">
          <div className="rt-list-title">
            <h2 id="rt-list" tabIndex={-1}>
              {hasSearch ? 'Resultados' : 'Solicitudes'}
              {data && <span className="rt-count"> ({num(data.pagination.total)})</span>}
            </h2>
            {hasDepartment && (
              <span className="rt-filter-chip">{departmentLabel(filters.department)}</span>
            )}
            {hasSearch && <span className="rt-filter-chip rt-search-chip">«{filters.q}»</span>}
          </div>

          <div className="rt-head-right">
            {hasAnyFilter && (
              <Link
                className="rt-reset-btn"
                to="/rastrear"
                aria-label="Reiniciar filtros"
                title="Reiniciar filtros"
                onClick={handleResetClick}
              >
                <RotateCcw size={15} aria-hidden="true" />
                <span className="rt-reset-label">Reiniciar filtros</span>
              </Link>
            )}

            <div className="rt-desktop-tools">
              <label className="rt-select-field">
                <span>Departamento</span>
                <select
                  aria-label="Filtrar solicitudes por departamento"
                  value={filters.department}
                  onChange={(event) => change({ department: event.target.value })}
                >
                  <option value="">Todo el Perú</option>
                  {PERU_DEPARTMENTS.map((dept) => (
                    <option key={dept.code} value={dept.code}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="rt-select-field">
                <span>Orden</span>
                <select
                  aria-label="Ordenar solicitudes por fecha"
                  value={filters.sort}
                  onChange={(event) => change({ sort: event.target.value as CaseSort })}
                >
                  {Object.entries(caseSorts).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="rt-date-popover-wrap" ref={dateWrapRef}>
                <span className="rt-field-label" aria-hidden="true">
                  Fecha
                </span>
                <button
                  ref={dateTriggerRef}
                  type="button"
                  className="rt-date-trigger"
                  aria-label="Filtrar solicitudes por fecha"
                  aria-expanded={dateOpen}
                  aria-controls={datePopoverId}
                  data-active={hasDate ? '' : undefined}
                  onClick={() => setDateOpen((open) => !open)}
                >
                  <Calendar size={15} aria-hidden="true" />
                  <span>{dateChip ?? 'Cualquier fecha'}</span>
                  <ChevronDown size={15} aria-hidden="true" className="rt-chevron" />
                </button>

                {dateOpen && (
                  <div
                    id={datePopoverId}
                    className="rt-date-popover"
                    role="group"
                    aria-label="Opciones de fecha"
                  >
                    <div className="rt-popover-presets">
                      {quickDatePresets.map((id) => (
                        <button
                          key={id}
                          type="button"
                          className="rt-popover-preset"
                          aria-pressed={activePreset === id}
                          onClick={() => onQuickDate(id, true)}
                        >
                          <span>{datePresets[id]}</span>
                          {activePreset === id && <Check size={15} aria-hidden="true" />}
                        </button>
                      ))}
                    </div>
                    <div className="rt-popover-range">
                      <span className="rt-popover-heading">Rango personalizado</span>
                      <div className="rt-popover-inputs">
                        <label className="rt-date-input">
                          <span>Desde</span>
                          <input
                            type="date"
                            value={filters.from}
                            max={filters.to || undefined}
                            onChange={(event) => change({ from: event.target.value })}
                          />
                        </label>
                        <label className="rt-date-input">
                          <span>Hasta</span>
                          <input
                            type="date"
                            value={filters.to}
                            min={filters.from || undefined}
                            onChange={(event) => change({ to: event.target.value })}
                          />
                        </label>
                      </div>
                      <div className="rt-popover-foot">
                        <button type="button" className="rt-sheet-done" onClick={closeDatePopover}>
                          Listo
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <button
              ref={mobileTriggerRef}
              type="button"
              className="rt-tools-toggle"
              aria-expanded={mobileSheetOpen}
              aria-haspopup="dialog"
              aria-controls={mobileSheetId}
              data-active={toolsCount > 0 ? '' : undefined}
              onClick={() => setMobileSheetOpen((open) => !open)}
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
              <span>Orden y fecha</span>
              {toolsCount > 0 && <span className="rt-tools-badge">{toolsCount}</span>}
            </button>
          </div>
        </div>

        <Notice result={result} />

        {data &&
          (data.items.length ? (
            (() => {
              const rows = data.items.map((item) => {
                const label =
                  item.communityName?.trim() || 'Distrito de ' + formatPlace(item.communeName);
                return { item, coverage: buildCaseCoverage(item, label) };
              });
              const hasMetrics = rows.some((r) => r.coverage !== null);
              return (
                <>
                  {hasMetrics && <CoverageLegend />}
                  <div
                    className="rt-cases-table"
                    data-loading={isUpdating ? '' : undefined}
                    aria-busy={isUpdating || undefined}
                  >
                    {hasMetrics && (
                      <div className="rt-cases-head" aria-hidden="true">
                        <span>Comunidad</span>
                        <span className="rt-cases-col-rec">Recibido</span>
                        <span className="rt-cases-col-state">Estado</span>
                        <span className="rt-cases-col-code">Código</span>
                        <span className="rt-cases-col-go" />
                      </div>
                    )}
                    <ul className="rt-list" aria-labelledby="rt-list">
                      {rows.map(({ item, coverage }) => (
                        <DirectoryItem
                          key={item.code}
                          item={item}
                          tail={tail}
                          coverage={coverage}
                        />
                      ))}
                    </ul>
                  </div>
                  {data.pagination.total > 12 && (
                    <PublicPagination
                      pagination={data.pagination}
                      itemLabel="solicitudes"
                      pageSizes={[12, 24, 48]}
                      onPage={(page) => {
                        change({ page });
                        document.getElementById('rt-list')?.scrollIntoView?.();
                      }}
                      onPageSize={(pageSize) => change({ pageSize })}
                    />
                  )}
                  <p className="rt-legend">Hora de Perú</p>
                </>
              );
            })()
          ) : (
            <div role="status" className="rt-empty">
              <p>
                {hasAnyFilter
                  ? 'No hay solicitudes con estos criterios. Prueba con otra comunidad, etapa o fecha.'
                  : 'Aún no hay solicitudes públicas.'}
              </p>
              {hasAnyFilter && (
                <Link className="rt-clear-link" to="/rastrear" onClick={handleResetClick}>
                  Ver todas las solicitudes
                </Link>
              )}
            </div>
          ))}
      </section>

      <MobileThumbNav onActiveTap={focusSearch} />

      {mobileSheetOpen && (
        <div
          className="rt-sheet-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeMobileSheet();
            }
          }}
        >
          <div
            id={mobileSheetId}
            ref={mobileSheetRef}
            className="rt-mobile-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Ordenar y filtrar por fecha"
          >
            <div className="rt-sheet-head">
              <h3>Ordenar y filtrar</h3>
              <button
                type="button"
                className="rt-sheet-close"
                aria-label="Cerrar"
                onClick={closeMobileSheet}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="rt-sheet-section">
              <label className="rt-select-field">
                <span>Departamento</span>
                <select
                  aria-label="Filtrar solicitudes por departamento"
                  value={filters.department}
                  onChange={(event) => change({ department: event.target.value })}
                >
                  <option value="">Todo el Perú</option>
                  {PERU_DEPARTMENTS.map((dept) => (
                    <option key={dept.code} value={dept.code}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="rt-sheet-section">
              <span className="rt-popover-heading">Orden</span>
              <div className="rt-sheet-chips" role="group" aria-label="Ordenar por fecha">
                {Object.entries(caseSorts).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="rt-sheet-chip"
                    aria-pressed={filters.sort === id}
                    onClick={() => change({ sort: id as CaseSort })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rt-sheet-section">
              <span className="rt-popover-heading">Fecha</span>
              <div className="rt-sheet-chips" role="group" aria-label="Rango rápido de fechas">
                {quickDatePresets.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="rt-sheet-chip"
                    aria-pressed={activePreset === id}
                    onClick={() => onQuickDate(id)}
                  >
                    {datePresets[id]}
                  </button>
                ))}
              </div>
              <div className="rt-popover-inputs">
                <label className="rt-date-input">
                  <span>Desde</span>
                  <input
                    type="date"
                    value={filters.from}
                    max={filters.to || undefined}
                    onChange={(event) => change({ from: event.target.value })}
                  />
                </label>
                <label className="rt-date-input">
                  <span>Hasta</span>
                  <input
                    type="date"
                    value={filters.to}
                    min={filters.from || undefined}
                    onChange={(event) => change({ to: event.target.value })}
                  />
                </label>
              </div>
            </div>

            <div className="rt-sheet-foot">
              {hasAnyFilter ? (
                <button
                  type="button"
                  className="rt-sheet-reset"
                  onClick={() => {
                    setDateOpen(false);
                    closeMobileSheet();
                    navigate('/rastrear');
                  }}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>Limpiar todo</span>
                </button>
              ) : (
                <span />
              )}
              <button type="button" className="rt-sheet-done" onClick={closeMobileSheet}>
                Listo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const waitingForReceipt = (s: Shipment) =>
  !s.confirmedAt &&
  ['AUTORIZADO', 'EN_TRANSITO', 'LLEGADA_REGISTRADA', 'INTERRUMPIDO'].includes(s.state);

function shipmentTone(s: Shipment): Tone {
  if (
    s.receiptState === 'CON_OBSERVACIONES' ||
    s.receiptState === 'PARCIAL' ||
    s.state === 'INTERRUMPIDO' ||
    closedWithoutReceipt(s)
  ) {
    return 'attention';
  }
  if (s.confirmedAt) return 'confirmed';
  return waitingForReceipt(s) ? 'moving' : 'start';
}

interface VisualStep {
  key: string;
  title: string;
  at: string | null;
  status: StepStatus;
}

function levelsToSteps(levels: FiveLevel[]): VisualStep[] {
  return levels.map((level) => ({
    key: level.key,
    title: level.label,
    at: level.at,
    status: level.status,
  }));
}

function Stepper({ steps, label, tone }: { steps: VisualStep[]; label: string; tone?: TrackTone }) {
  return (
    <ol className="rt-stepper" data-tone={tone} aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step.key}
          className="rt-step"
          data-status={step.status}
          aria-current={step.status === 'current' || step.status === 'alert' ? 'step' : undefined}
        >
          <span className="rt-step-marker" aria-hidden="true">
            {step.status === 'done' ? (
              <Check size={14} strokeWidth={2.6} />
            ) : step.status === 'alert' ? (
              <CircleAlert size={14} strokeWidth={2.4} />
            ) : (
              <span>{index + 1}</span>
            )}
          </span>
          <div className="rt-step-copy">
            <strong>{step.title}</strong>
            <span className="rt-step-time">
              {step.at ? (
                <Stamp at={step.at} compact />
              ) : step.status === 'current' || step.title === 'En verificación' ? (
                'En curso'
              ) : step.status === 'alert' ? (
                'Requiere revisión'
              ) : step.status === 'done' ? (
                'Completado'
              ) : (
                'Pendiente'
              )}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

function ProductName({ name, unit }: { name: string; unit: string }) {
  const omit =
    /^unidad(es)?$/i.test(unit) || (unit.toLowerCase() === 'kit' && /^kit\b/i.test(name));
  return (
    <span className="rt-product-name">
      {name}
      {!omit && <small> · {unit}</small>}
    </span>
  );
}

const DETAIL_PAGE_SIZE = 8;

function paginateSlice<T>(list: T[], rawPage: number, pageSize = DETAIL_PAGE_SIZE) {
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, rawPage), totalPages);
  const start = (page - 1) * pageSize;
  const items = list.slice(start, start + pageSize);
  return {
    items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
      from: total === 0 ? 0 : start + 1,
      to: start + items.length,
    },
  };
}

const PRIVACY_OBS_NOTE =
  'Por privacidad, el detalle de observaciones y los datos de organizaciones, brigadas y puntos de entrega no son públicos.';

function AidProducts({
  aid,
  data,
  soleLoad,
}: {
  aid: AidSummary;
  data: Tracking;
  soleLoad: boolean;
}) {
  const [page, setPage] = useState(1);
  const shipment = aid.shipment;
  const heading = shipment
    ? shipment.withdrawnAt
      ? 'Productos enviados'
      : 'Productos por recoger'
    : aid.commitment?.state === 'PREPARADA'
      ? 'Productos listos para recoger'
      : 'Productos de esta ayuda';

  const checkReceipt = Boolean(
    shipment && (shipment.confirmedAt || shipment.receiptState === 'PARCIAL'),
  );
  const hasObservations = Boolean(
    checkReceipt &&
    (shipment?.receiptState === 'CON_OBSERVACIONES' ||
      aid.lines.some((line) => {
        const fallback = soleLoad
          ? data.items.find((item) => item.productId === line.productId)
          : undefined;
        return (line.differences ?? fallback?.differences ?? 0) > 0;
      })),
  );
  const { items: visibleLines, pagination } = paginateSlice(aid.lines, page);

  return (
    <section className="rt-section rt-cargo" aria-labelledby="rt-cargo">
      <div className="rt-section-head">
        <h2 id="rt-cargo">{heading}</h2>
        {aid.lines.length > 0 && (
          <span className="rt-count">
            {aid.lines.length} {aid.lines.length === 1 ? 'producto' : 'productos'}
          </span>
        )}
      </div>
      {!aid.lines.length ? (
        <p className="rt-meta">Sin cantidades registradas para esta ayuda.</p>
      ) : (
        <>
          <ul className="rt-quantities">
            {visibleLines.map((line) => {
              let statusText: string | null = null;
              let statusTone: 'confirmed' | 'attention' | 'empty' = 'confirmed';

              if (checkReceipt && shipment) {
                const fallback = soleLoad
                  ? data.items.find((item) => item.productId === line.productId)
                  : undefined;
                const confirmed = line.confirmed ?? fallback?.confirmed;
                const differences = line.differences ?? fallback?.differences ?? 0;

                if (shipment.receiptState === 'PARCIAL') {
                  if (confirmed !== undefined || differences > 0) {
                    const counted = confirmed ?? 0;
                    if (counted === 0 && differences === 0) {
                      statusText = 'Por verificar';
                      statusTone = 'empty';
                    } else {
                      const parts: string[] = [];
                      if (counted > 0) {
                        parts.push(
                          `${num(counted)} ${counted === 1 ? 'verificado' : 'verificados'}`,
                        );
                      }
                      if (differences > 0) parts.push(`${num(differences)} con observaciones`);
                      statusText = parts.join(' · ');
                      statusTone = 'attention';
                    }
                  }
                } else if (differences > 0) {
                  const received = confirmed ?? 0;
                  statusText = `${num(received)} ${received === 1 ? 'recibido' : 'recibidos'} · ${num(differences)} con observaciones`;
                  statusTone = 'attention';
                } else if (confirmed !== undefined) {
                  statusText = `${num(confirmed)} ${confirmed === 1 ? 'recibido' : 'recibidos'}`;
                  statusTone = 'confirmed';
                }
              }

              return (
                <li key={line.productId}>
                  <div className="rt-qty-main">
                    <strong>{num(line.quantity)}</strong>
                    <ProductName {...line} />
                  </div>
                  {statusText && (
                    <p className="rt-qty-sub" data-tone={statusTone}>
                      {statusText}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {pagination.totalPages > 1 && (
            <PublicPagination
              pagination={pagination}
              itemLabel="productos"
              onPage={(nextPage) => {
                setPage(nextPage);
                document.getElementById('rt-cargo')?.scrollIntoView?.();
              }}
            />
          )}
          {hasObservations && <p className="rt-privacy-note">{PRIVACY_OBS_NOTE}</p>}
        </>
      )}
    </section>
  );
}

function AidStatusPill({ aid }: { aid: AidSummary }) {
  return (
    <span className="rt-part-pill" data-tone={aid.tone}>
      {aid.tone === 'attention' && <CircleAlert size={14} aria-hidden="true" />}
      {aid.tone === 'confirmed' && <CircleCheck size={14} aria-hidden="true" />}
      {aid.tone === 'active' &&
        (aid.kind === 'commitment' ? (
          <ClipboardList size={14} aria-hidden="true" />
        ) : (
          <Truck size={14} aria-hidden="true" />
        ))}
      <span>{aid.statusText}</span>
    </span>
  );
}

function suffixWithAyuda(filters: Filters, ayudaId: string) {
  const base = suffix(filters);
  const params = new URLSearchParams(base.startsWith('?') ? base.slice(1) : '');
  params.set('ayuda', ayudaId);
  return '?' + params;
}

function NeedsSection({
  tracks,
  active,
  page,
  onPage,
}: {
  tracks: ProductTrack[];
  active: boolean;
  page: number;
  onPage: (next: number) => void;
}) {
  const { items: visibleTracks, pagination } = paginateSlice(tracks, page);
  return (
    <section
      id="rt-panel-needs"
      role="tabpanel"
      aria-labelledby="rt-tab-needs"
      hidden={!active}
      className="rt-section rt-needs-section"
    >
      <CoverageLegend />
      <div className="rt-needs-table">
        <div className="rt-needs-head" aria-hidden="true">
          <span>Producto</span>
          <span className="rt-needs-col-rec">Recibido</span>
          <span className="rt-needs-col-state">Estado</span>
        </div>
        <ul className="rt-needs-list" aria-label="Necesidades">
          {visibleTracks.map((track) => {
            const { item } = track;
            return (
              <li key={item.productId} className="rt-need-row">
                <h3 className="rt-need-name">
                  <ProductName {...item} />
                </h3>
                <div className="rt-need-progress">
                  <span
                    className="rt-need-ratio"
                    data-tone={track.ratioTone}
                    aria-label={`${num(track.receivedCount)} de ${num(item.requested)}`}
                  >
                    <strong>{num(track.receivedCount)}</strong>
                    <span className="rt-need-denom"> / {num(item.requested)}</span>
                  </span>
                  <div
                    className="rt-progress-track"
                    role="progressbar"
                    aria-valuenow={track.progressPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={track.progressAria}
                  >
                    {track.progressSegments.map((segment) => (
                      <span
                        key={segment.tone}
                        className="rt-progress-fill"
                        data-tone={segment.tone}
                        style={{
                          flex: `0 1 ${segment.percent}%`,
                          inlineSize: `${segment.percent}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>
                <p className="rt-prod-summary">
                  {track.summaryParts.map((part, idx) => (
                    <span key={part.text} className="rt-summary-part" data-tone={part.tone}>
                      {part.text}
                      {idx < track.summaryParts.length - 1 && (
                        <span className="rt-sep" aria-hidden="true">
                          ·
                        </span>
                      )}
                    </span>
                  ))}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
      {pagination.totalPages > 1 && (
        <PublicPagination pagination={pagination} itemLabel="necesidades" onPage={onPage} />
      )}
    </section>
  );
}

function AidsSection({
  data,
  aids,
  filters,
  tail,
  active,
  page,
  onPage,
  onSelectAid,
}: {
  data: Tracking;
  aids: AidSummary[];
  filters: Filters;
  tail: string;
  active: boolean;
  page: number;
  onPage: (next: number) => void;
  onSelectAid: () => void;
}) {
  const { items: visibleAids, pagination } = paginateSlice(aids, page);
  const hasObservations = aids.some(
    (aid) =>
      aid.shipment?.receiptState === 'CON_OBSERVACIONES' ||
      aid.lines.some((line) => (line.differences ?? 0) > 0),
  );
  return (
    <section
      id="rt-panel-aids"
      role="tabpanel"
      aria-labelledby="rt-tab-aids"
      hidden={!active}
      className="rt-section rt-aids-section"
    >
      {!aids.length ? (
        <p className="rt-aids-empty">Sin ayudas comprometidas aún.</p>
      ) : (
        <>
          <ul className="rt-aid-list" aria-label="Ayudas">
            {visibleAids.map((aid) => {
              const href =
                aid.kind === 'dispatch' && aid.code
                  ? '/rastrear/' + encodeURIComponent(aid.code) + tail
                  : '/rastrear/' + encodeURIComponent(data.code) + suffixWithAyuda(filters, aid.id);
              const preview = aid.lines.slice(0, 3);
              const extra = aid.lines.length - preview.length;
              const cargoText = preview.length
                ? preview.map((l) => `${num(l.quantity)} ${l.name}`).join(' · ') +
                  (extra > 0 ? ` · +${extra} más` : '')
                : 'Sin cantidades registradas';
              return (
                <li key={aid.id}>
                  <Link
                    className="rt-aid-card"
                    data-tone={aid.tone}
                    to={href}
                    onClick={onSelectAid}
                  >
                    <div className="rt-aid-top">
                      <AidStatusPill aid={aid} />
                      {aid.code && <span className="rt-aid-code">{aid.code}</span>}
                    </div>
                    <h3 className="rt-aid-cargo">{cargoText}</h3>
                    <div className="rt-aid-foot">
                      <span className="rt-aid-date">
                        {aid.updatedAt ? <Stamp at={aid.updatedAt} compact /> : ''}
                      </span>
                      <span className="rt-aid-go">
                        <span>Ver más</span>
                        <ArrowRight size={15} aria-hidden="true" />
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
          {pagination.totalPages > 1 && (
            <PublicPagination pagination={pagination} itemLabel="ayudas" onPage={onPage} />
          )}
          {hasObservations && <p className="rt-privacy-note">{PRIVACY_OBS_NOTE}</p>}
        </>
      )}
    </section>
  );
}

interface HistoryEntry {
  key: string;
  at: string | null;
  category: string;
  categoryLabel: string;
  actionLabel: string;
  code: string | null;
  tone: Tone;
  lines: MovementRow[];
}

function historyEventTone(lines: MovementRow[]): Tone {
  const first = lines[0];
  if (
    first.category === 'incidencias' ||
    lines.some((line) => line.hasDifference || (line.observations ?? 0) > 0)
  ) {
    return 'attention';
  }
  if (first.category === 'entregas' && first.type !== 'RECEPCION_PARCIAL') return 'confirmed';
  if (
    first.category === 'traslados' ||
    first.category === 'aportes' ||
    first.type === 'RECEPCION_PARCIAL'
  ) {
    return 'moving';
  }
  return 'start';
}

function groupHistoryByDay(items: MovementRow[]): Array<{ day: string; entries: HistoryEntry[] }> {
  const entries: HistoryEntry[] = [];
  for (const item of items) {
    const seq = item.id.split(':')[0] || item.id;
    const last = entries.at(-1);
    if (last && last.key === seq) {
      last.lines.push(item);
      if (item.hasDifference || (item.observations ?? 0) > 0) {
        last.actionLabel = item.actionLabel;
        last.tone = 'attention';
      }
      continue;
    }
    entries.push({
      key: seq,
      at: item.at,
      category: item.category,
      categoryLabel: item.categoryLabel,
      actionLabel: item.actionLabel,
      code: item.code,
      tone: historyEventTone([item]),
      lines: [item],
    });
  }

  const days: Array<{ day: string; entries: HistoryEntry[] }> = [];
  for (const entry of entries) {
    const parsed = entry.at ? Date.parse(entry.at) : Number.NaN;
    const day = Number.isFinite(parsed) ? dayClock.format(new Date(parsed)) : 'Sin fecha';
    const lastDay = days.at(-1);
    if (lastDay && lastDay.day === day) {
      lastDay.entries.push(entry);
    } else {
      days.push({ day, entries: [entry] });
    }
  }
  return days;
}

function cleanHistoryUnit(name: string, unit?: string | null) {
  const clean = unit?.trim() ?? '';
  if (!clean || clean.toLowerCase() === 'unidad') return null;
  if (name.toLowerCase().startsWith(clean.toLowerCase())) return null;
  return clean;
}

function HistoryLine({ item }: { item: MovementRow }) {
  if (!item.productName) {
    return <li className="rt-log-line">{item.summary}</li>;
  }
  const unit = cleanHistoryUnit(item.productName, item.productUnit);
  const qty = item.quantity ?? item.units ?? 0;
  const obs = item.observations ?? 0;
  const expected = item.expectedQuantity ?? null;
  const released = item.releasedQuantity ?? 0;

  if (item.type === 'RECEPCION_CON_OBSERVACIONES' && obs > 0) {
    return (
      <li className="rt-log-line">
        <span className="rt-log-prod">
          {item.productName}
          {unit && <span className="rt-meta"> · {unit}</span>}
        </span>
        <span className="rt-log-note">
          <span className={qty > 0 ? 'mv-ok' : undefined}>{num(qty)} recibidos</span>
          <span className="rt-sep" aria-hidden="true">
            ·
          </span>
          <span className="mv-warn">{num(obs)} con observaciones</span>
        </span>
      </li>
    );
  }

  if (
    item.type === 'RECEPCION_CONFORME' ||
    (item.type === 'RECEPCION_CON_OBSERVACIONES' && obs === 0)
  ) {
    return (
      <li className="rt-log-line">
        <span className="rt-log-prod">
          {item.productName}
          {unit && <span className="rt-meta"> · {unit}</span>}
        </span>
        <span className="rt-log-note">
          <span className="mv-ok">{num(qty)} recibidos</span>
        </span>
      </li>
    );
  }

  if (item.type === 'RECEPCION_PARCIAL') {
    return (
      <li className="rt-log-line">
        <span className="rt-log-prod">
          {item.productName}
          {unit && <span className="rt-meta"> · {unit}</span>}
        </span>
        <span className="rt-log-note">
          <span>
            {expected && expected > 0
              ? `${num(qty)} de ${num(expected)} verificados`
              : `${num(qty)} verificados`}
          </span>
          {obs > 0 && (
            <>
              <span className="rt-sep" aria-hidden="true">
                ·
              </span>
              <span className="mv-warn">{num(obs)} con observaciones</span>
            </>
          )}
        </span>
      </li>
    );
  }

  if (item.type === 'RETIRO_PARCIAL_CONFIRMADO') {
    return (
      <li className="rt-log-line">
        <span className="rt-log-prod">
          {item.productName}
          {unit && <span className="rt-meta"> · {unit}</span>}
        </span>
        <span className="rt-log-note">
          <span>
            {expected && expected > 0
              ? qty > 0
                ? `${num(qty)} de ${num(expected)} en camino`
                : `0 de ${num(expected)} retirados`
              : `${num(qty)} en camino`}
          </span>
          {released > 0 && (
            <>
              <span className="rt-sep" aria-hidden="true">
                ·
              </span>
              <span className="mv-warn">{num(released)} vuelven a faltar</span>
            </>
          )}
        </span>
      </li>
    );
  }

  if (
    item.type === 'RESERVA_LIBERADA' ||
    item.type === 'ACCEPT_RETURN' ||
    item.type === 'RESOLVE_LOSS'
  ) {
    const verb =
      item.type === 'RESERVA_LIBERADA'
        ? 'vuelven a faltar'
        : item.type === 'ACCEPT_RETURN'
          ? 'devueltos'
          : 'perdidos';
    return (
      <li className="rt-log-line">
        <span className="rt-log-prod">
          {item.productName}
          {unit && <span className="rt-meta"> · {unit}</span>}
        </span>
        <span className="rt-log-note">
          <span className="mv-warn">
            {num(qty)} {verb}
          </span>
        </span>
      </li>
    );
  }

  return (
    <li className="rt-log-line">
      <span className="rt-log-prod">
        <strong>{num(qty)}</strong> {item.productName}
        {unit && <span className="rt-meta"> · {unit}</span>}
      </span>
    </li>
  );
}

function CaseHistoryBody({
  requestCode,
  dispatchCode,
  tail,
  enabled,
  sort,
  onSortChange,
  onPageChange,
}: {
  requestCode: string;
  dispatchCode?: string;
  tail: string;
  enabled: boolean;
  sort: 'oldest' | 'recent';
  onSortChange: (next: 'oldest' | 'recent') => void;
  onPageChange?: () => void;
}) {
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({
    sort,
    page: String(page),
    pageSize: '20',
  });
  if (dispatchCode) params.set('dispatch', dispatchCode);
  const url = enabled
    ? `/api/public/track/${encodeURIComponent(requestCode)}/movements?${params}`
    : null;
  const result = usePublicQuery(url, validMovements, 0, true);
  const { data } = result;
  const isUpdating = Boolean(result.pending && data);
  const days = data ? groupHistoryByDay(data.items) : [];

  function changeSort(next: 'oldest' | 'recent') {
    if (next === sort) return;
    onSortChange(next);
    setPage(1);
  }

  return (
    <div className="rt-log-shell">
      <div className="rt-log-bar">
        <div className="rt-log-order" role="group" aria-label="Orden de la bitácora">
          <button
            type="button"
            className="rt-log-order-btn"
            aria-pressed={sort === 'oldest'}
            onClick={() => changeSort('oldest')}
          >
            Del inicio al fin
          </button>
          <button
            type="button"
            className="rt-log-order-btn"
            aria-pressed={sort === 'recent'}
            onClick={() => changeSort('recent')}
          >
            Más recientes
          </button>
        </div>
      </div>

      {result.pending && !data && (
        <p role="status" className="rt-message">
          Cargando historial…
        </p>
      )}
      {result.issue && enabled && (
        <div role="alert" className="rt-message rt-warning">
          <CircleAlert size={18} aria-hidden="true" className="rt-message-icon" />
          <div className="rt-message-body">
            <p>{notices[result.issue]}</p>
            {(result.issue === 'busy' || result.issue === 'unavailable') && (
              <button
                className="rt-inline-btn"
                type="button"
                disabled={result.pending}
                onClick={result.retry}
              >
                <RotateCw size={15} aria-hidden="true" />
                <span>{result.pending ? 'Reintentando…' : 'Reintentar'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {data &&
        (days.length ? (
          <div
            className="rt-log-groups"
            data-loading={isUpdating ? '' : undefined}
            aria-busy={isUpdating || undefined}
          >
            {days.map((group) => (
              <div key={group.day} className="rt-log-day-group">
                <h3 className="rt-log-day">{group.day}</h3>
                <ol className="rt-log-list">
                  {group.entries.map((entry) => {
                    const parsed = entry.at ? Date.parse(entry.at) : Number.NaN;
                    const hhmm = Number.isFinite(parsed) ? timeClock.format(new Date(parsed)) : '';
                    const linkShipment =
                      !dispatchCode && entry.code && entry.code.startsWith('ENV-');
                    return (
                      <li key={entry.key} className="rt-log-item" data-tone={entry.tone}>
                        <span className="rt-log-dot" aria-hidden="true" />
                        <div className="rt-log-card">
                          <div className="rt-log-head">
                            {hhmm && entry.at && (
                              <time className="rt-log-time" dateTime={entry.at}>
                                {hhmm}
                              </time>
                            )}
                            <span className="mv-cat" data-cat={entry.category}>
                              {entry.categoryLabel}
                            </span>
                            <strong className="rt-log-action">{entry.actionLabel}</strong>
                            {linkShipment && entry.code && (
                              <Link
                                className="rt-log-code"
                                to={'/rastrear/' + encodeURIComponent(entry.code) + tail}
                              >
                                {shortCode(entry.code)}
                              </Link>
                            )}
                          </div>
                          <ul className="rt-log-lines">
                            {entry.lines.map((line) => (
                              <HistoryLine key={line.id} item={line} />
                            ))}
                          </ul>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
            {data.pagination.totalPages > 1 && (
              <PublicPagination
                pagination={data.pagination}
                itemLabel="registros"
                onPage={(next) => {
                  setPage(next);
                  onPageChange?.();
                }}
              />
            )}
            <p className="rt-privacy-note">
              Hora de Perú. Por privacidad, no se muestran organizaciones, brigadas, puntos exactos
              ni motivos detallados de observaciones.
            </p>
          </div>
        ) : (
          <p className="rt-aids-empty">Sin movimientos públicos registrados aún.</p>
        ))}
    </div>
  );
}

function HistorySection({
  requestCode,
  tail,
  active,
  sort,
  onSortChange,
  onPageChange,
}: {
  requestCode: string;
  tail: string;
  active: boolean;
  sort: 'oldest' | 'recent';
  onSortChange: (next: 'oldest' | 'recent') => void;
  onPageChange: () => void;
}) {
  const [loaded, setLoaded] = useState(active);
  if (active && !loaded) setLoaded(true);

  return (
    <section
      id="rt-panel-history"
      role="tabpanel"
      aria-labelledby="rt-tab-history"
      hidden={!active}
      className="rt-section rt-history-section"
    >
      {loaded && (
        <CaseHistoryBody
          requestCode={requestCode}
          tail={tail}
          enabled={loaded}
          sort={sort}
          onSortChange={onSortChange}
          onPageChange={onPageChange}
        />
      )}
    </section>
  );
}

function DispatchHistoryDisclosure({
  requestCode,
  dispatchCode,
  tail,
  sort,
  onSortChange,
}: {
  requestCode: string;
  dispatchCode: string;
  tail: string;
  sort: 'oldest' | 'recent';
  onSortChange: (next: 'oldest' | 'recent') => void;
}) {
  const [opened, setOpened] = useState(false);

  return (
    <details
      className="rt-log-disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open && !opened) setOpened(true);
      }}
    >
      <summary className="rt-log-summary">
        <span className="rt-log-summary-title">
          <BookOpen size={17} aria-hidden="true" />
          <span>Bitácora de este envío</span>
        </span>
        <ChevronDown size={17} aria-hidden="true" className="rt-log-chevron" />
      </summary>
      {opened && (
        <div className="rt-log-disclosure-body">
          <CaseHistoryBody
            requestCode={requestCode}
            dispatchCode={dispatchCode}
            tail={tail}
            enabled={opened}
            sort={sort}
            onSortChange={onSortChange}
          />
        </div>
      )}
    </details>
  );
}

function Detail({
  code,
  search,
  filters,
  target,
  aidsPageRef,
  fromList,
}: {
  code: string;
  search: string;
  filters: Filters;
  target: ReturnTarget;
  aidsPageRef: RefObject<number>;
  fromList: boolean;
}) {
  const tail = suffix(filters);
  const ayudaParam = new URLSearchParams(search).get('ayuda')?.trim() || null;
  const url = validCode(code) ? '/api/public/track/' + encodeURIComponent(code) : null;
  const result = usePublicQuery(url, validTracking, 60_000);
  const data = result.data;
  const aids = data ? buildAidSummaries(data) : [];
  const focusDispatch = data?.dispatches.find((d) => d.code === data.focusedDispatchCode);
  const focusAid = focusDispatch
    ? aids.find((a) => a.kind === 'dispatch' && a.code === focusDispatch.code)
    : ayudaParam
      ? aids.find((a) => a.id === ayudaParam)
      : undefined;
  const returningFromAid = Boolean(target.current && /\/ENV-|[?&]ayuda=/.test(target.current));
  const [activeTab, setActiveTab] = useState<'needs' | 'aids' | 'history'>(() =>
    returningFromAid ? 'aids' : 'needs',
  );
  const [historySort, setHistorySort] = useState<'oldest' | 'recent'>('oldest');
  const [needsPage, setNeedsPage] = useState(1);
  const [aidsPage, setAidsPage] = useState(() => (returningFromAid ? aidsPageRef.current : 1));
  const tabsRef = useRef<HTMLDivElement>(null);
  const needsTabRef = useRef<HTMLButtonElement>(null);
  const aidsTabRef = useRef<HTMLButtonElement>(null);
  const historyTabRef = useRef<HTMLButtonElement>(null);
  useReturnFocus(target, !!data);

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const order = ['needs', 'aids', 'history'] as const;
    const index = order.indexOf(activeTab);
    const next =
      event.key === 'Home'
        ? 'needs'
        : event.key === 'End'
          ? 'history'
          : event.key === 'ArrowRight'
            ? order[(index + 1) % order.length]
            : event.key === 'ArrowLeft'
              ? order[(index - 1 + order.length) % order.length]
              : null;
    if (!next) return;
    event.preventDefault();
    setActiveTab(next);
    const refMap = { needs: needsTabRef, aids: aidsTabRef, history: historyTabRef };
    refMap[next].current?.focus();
  }

  function scrollToTabs() {
    tabsRef.current?.scrollIntoView?.({ block: 'start' });
  }

  // Fallback to request-wide item receipt metrics only if this shipment is the sole matching load.
  const soleLoad = Boolean(
    focusDispatch &&
    data &&
    aids.length === 1 &&
    data.dispatches.length === 1 &&
    focusDispatch.withdrawnAt &&
    data.items.length === focusDispatch.lines.length &&
    data.items.every((item) =>
      focusDispatch.lines.some(
        (line) => line.productId === item.productId && line.quantity === item.withdrawn,
      ),
    ),
  );

  const parent = focusAid && data?.code.startsWith('ALV-') ? data.code : null;
  const backLabel = parent
    ? 'Volver a la solicitud'
    : tail
      ? 'Volver a resultados'
      : fromList
        ? 'Volver a solicitudes'
        : 'Todas las solicitudes';

  const back =
    code.startsWith('ENV-') && !data && !result.issue ? (
      <span />
    ) : (
      <Link
        className="rt-back"
        title={parent ?? undefined}
        to={'/rastrear' + (parent ? '/' + encodeURIComponent(parent) : '') + tail}
        onClick={() => {
          if (parent) setActiveTab('aids');
          target.current = parent
            ? focusDispatch
              ? '/rastrear/' + encodeURIComponent(focusDispatch.code)
              : '/rastrear/' +
                encodeURIComponent(code) +
                (focusAid ? suffixWithAyuda(filters, focusAid.id) : '')
            : tail || fromList
              ? '/rastrear/' + code
              : null;
        }}
      >
        <ArrowLeft size={17} aria-hidden="true" />
        <span>
          {backLabel}
          {parent && <small>{shortCode(parent)}</small>}
        </span>
      </Link>
    );

  if (!data) {
    return (
      <Shell back={back}>
        <section className="rt-wrap rt-lookup-fallback">
          {result.issue && <h1>Rastrear ayuda</h1>}
          <Notice result={result} detail />
          {(result.issue === 'missing' || result.issue === 'invalid') && (
            <div className="rt-fallback-search">
              <SearchForm errorCode={code} filters={filters} />
              <Link className="rt-clear-link" to="/rastrear">
                Explorar solicitudes públicas
              </Link>
            </div>
          )}
        </section>
      </Shell>
    );
  }

  const community = data.communityName?.trim() || '';
  const district = formatPlace(data.communeName);
  const province = formatPlace(data.provinceName);
  const department = formatPlace(
    data.departmentName || (data.zone && data.zone !== district ? data.zone : ''),
  );
  const areaLabel = formatTerritory(district, province, department, Boolean(community));
  const start = [data.createdAt, data.steps[0]?.at].find(isValidIso) ?? null;
  const tracks = buildProductTracks(data);
  const openActiveDispatches = data.dispatches.filter(
    (d) => !closedWithoutReceipt(d) && !d.confirmedAt,
  );
  const allComplete =
    tracks.length > 0 &&
    tracks.every(
      (t) =>
        t.receivedCount >= t.item.requested &&
        t.item.differences === 0 &&
        t.progressPercent === 100,
    ) &&
    openActiveDispatches.length === 0 &&
    (data.commitments?.length ?? 0) === 0 &&
    data.dispatches.some((d) => Boolean(d.confirmedAt));
  const rawDeliveredAt = allComplete ? latestIso(data.dispatches.map((d) => d.confirmedAt)) : null;
  const deliveredAt =
    rawDeliveredAt && (!start || Date.parse(rawDeliveredAt) >= Date.parse(start))
      ? rawDeliveredAt
      : null;

  const aidHero = focusAid
    ? {
        label: focusAid.statusText,
        tone: focusDispatch ? shipmentTone(focusDispatch) : 'start',
        stepperTone: focusAid.tone,
        steps: levelsToSteps(focusAid.levels),
        stepperLabel: focusDispatch ? 'Etapas del envío' : 'Etapas de la ayuda',
      }
    : null;

  const displayCode = focusDispatch ? focusDispatch.code : data.code;
  const isReservationDetail = Boolean(focusAid && !focusDispatch);
  const sharePath =
    '/rastrear/' +
    encodeURIComponent(displayCode) +
    (isReservationDetail && focusAid ? '?ayuda=' + encodeURIComponent(focusAid.id) : '');
  const shareUrl = typeof window !== 'undefined' ? window.location.origin + sharePath : sharePath;
  const exportBase = `/api/public/track/${encodeURIComponent(displayCode)}/export`;

  return (
    <Shell back={back}>
      <section className="rt-detail-top">
        <div className="rt-wrap">
          <Notice result={result} detail />

          <div className="rt-detail-head">
            <div className="rt-detail-identity">
              <h1>{community || `Distrito de ${district}`}</h1>
              {(focusAid || areaLabel) && (
                <p className="rt-detail-sub">
                  {focusDispatch
                    ? `Envío de ayuda${areaLabel ? ` · ${areaLabel}` : ''}`
                    : focusAid
                      ? `Ayuda comprometida${areaLabel ? ` · ${areaLabel}` : ''}`
                      : areaLabel}
                </p>
              )}
              {focusAid ? (
                focusAid.updatedAt && (
                  <p className="rt-detail-time" title="Actualizado · Hora de Perú">
                    Actualizado: <Stamp at={focusAid.updatedAt} /> (hora de Perú)
                  </p>
                )
              ) : (
                <>
                  <p className="rt-detail-time">
                    Ayuda solicitada:{' '}
                    {start ? (
                      <>
                        <Stamp at={start} /> (hora de Perú)
                      </>
                    ) : (
                      'Sin fecha registrada'
                    )}
                  </p>
                  {deliveredAt && (
                    <p className="rt-detail-time rt-detail-delivered">
                      Ayuda entregada: <Stamp at={deliveredAt} /> (hora de Perú)
                    </p>
                  )}
                </>
              )}
            </div>

            <div className="rt-detail-tools">
              {!isReservationDetail && (
                <span className="rt-code-display" title={displayCode}>
                  <span className="rt-meta">{focusDispatch ? 'Envío' : 'Código'}</span>
                  <code>{shortCode(displayCode)}</code>
                </span>
              )}
              <div className="rt-tool-actions">
                {!isReservationDetail && (
                  <CopyAction
                    value={displayCode}
                    label="Copiar código"
                    doneLabel="Código copiado"
                    kind="code"
                  />
                )}
                <CopyAction
                  value={shareUrl}
                  label="Copiar enlace"
                  doneLabel="Enlace copiado"
                  kind="link"
                />
                {!isReservationDetail && (
                  <PublicExportMenu
                    panelLabel={`Exportar ${focusDispatch ? 'envío' : 'solicitud'} ${displayCode}`}
                    scopeSummary={`${focusDispatch ? 'Envío' : 'Solicitud'} ${shortCode(displayCode)}`}
                    options={[
                      {
                        key: 'pdf',
                        label: 'PDF',
                        hint: focusDispatch
                          ? 'Ficha, etapas, productos y bitácora'
                          : 'Resumen, ayudas y bitácora cronológica',
                        url: `${exportBase}?format=pdf`,
                        fallbackFilename: `alivia-${displayCode}.pdf`,
                        expectedMime: 'application/pdf',
                      },
                      {
                        key: 'xlsx',
                        label: 'Excel (.xlsx)',
                        hint: focusDispatch
                          ? '2 hojas: Envío y Bitácora'
                          : '3 hojas: Resumen, Ayudas e Historial',
                        url: `${exportBase}?format=xlsx`,
                        fallbackFilename: `alivia-${displayCode}.xlsx`,
                        expectedMime:
                          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                      },
                    ]}
                  />
                )}
              </div>
            </div>
          </div>

          {aidHero && (
            <div className="rt-status-panel" data-tone={aidHero.tone}>
              <div className="rt-status-head">
                <span className="rt-status-icon" aria-hidden="true">
                  <StatusIcon tone={aidHero.tone} size={20} />
                </span>
                <h2 className="rt-status-title">{aidHero.label}</h2>
              </div>
              <Stepper
                steps={aidHero.steps}
                tone={aidHero.stepperTone}
                label={aidHero.stepperLabel}
              />
            </div>
          )}
        </div>
      </section>

      <div
        className={
          focusAid ? 'rt-wrap rt-detail-body rt-detail-shipment' : 'rt-wrap rt-detail-body'
        }
      >
        {focusAid ? (
          <>
            <AidProducts aid={focusAid} data={data} soleLoad={soleLoad} />
            {focusDispatch && (
              <DispatchHistoryDisclosure
                requestCode={data.code}
                dispatchCode={focusDispatch.code}
                tail={tail}
                sort={historySort}
                onSortChange={setHistorySort}
              />
            )}
          </>
        ) : (
          <div className="rt-request-view" data-tab={activeTab}>
            <div
              ref={tabsRef}
              className="rt-detail-tabs"
              role="tablist"
              aria-label="Secciones de la solicitud"
              onKeyDown={onTabKeyDown}
            >
              <button
                ref={needsTabRef}
                type="button"
                role="tab"
                id="rt-tab-needs"
                aria-selected={activeTab === 'needs'}
                aria-controls="rt-panel-needs"
                tabIndex={activeTab === 'needs' ? 0 : -1}
                onClick={() => setActiveTab('needs')}
              >
                <span>Necesidades</span>
                <span className="rt-tab-count">({data.items.length})</span>
              </button>
              <button
                ref={aidsTabRef}
                type="button"
                role="tab"
                id="rt-tab-aids"
                aria-selected={activeTab === 'aids'}
                aria-controls="rt-panel-aids"
                tabIndex={activeTab === 'aids' ? 0 : -1}
                onClick={() => setActiveTab('aids')}
              >
                <span>Ayudas</span>
                <span className="rt-tab-count">({aids.length})</span>
              </button>
              <button
                ref={historyTabRef}
                type="button"
                role="tab"
                id="rt-tab-history"
                aria-selected={activeTab === 'history'}
                aria-controls="rt-panel-history"
                tabIndex={activeTab === 'history' ? 0 : -1}
                onClick={() => setActiveTab('history')}
              >
                <span>Historial</span>
              </button>
            </div>
            <NeedsSection
              tracks={tracks}
              active={activeTab === 'needs'}
              page={needsPage}
              onPage={(next) => {
                setNeedsPage(next);
                scrollToTabs();
              }}
            />
            <AidsSection
              data={data}
              aids={aids}
              filters={filters}
              tail={tail}
              active={activeTab === 'aids'}
              page={aidsPage}
              onPage={(next) => {
                setAidsPage(next);
                aidsPageRef.current = next;
                scrollToTabs();
              }}
              onSelectAid={() => {
                aidsPageRef.current = aidsPage;
              }}
            />
            <HistorySection
              requestCode={data.code}
              tail={tail}
              active={activeTab === 'history'}
              sort={historySort}
              onSortChange={setHistorySort}
              onPageChange={scrollToTabs}
            />
          </div>
        )}
      </div>
    </Shell>
  );
}

export default function PublicTracking({ code, search }: { code?: string; search: string }) {
  const target = useRef<string | null>(null);
  const aidsPageRef = useRef<number>(1);
  const filters = directoryFilters(search);
  const selected = (code || new URLSearchParams(search).get('codigo') || '').trim().toUpperCase();
  const [fromList, setFromList] = useState(!selected);
  if (!selected && !fromList) setFromList(true);

  useEffect(() => {
    document.title =
      !selected || !validCode(selected)
        ? 'Rastrear ayuda · Alivía'
        : selected.startsWith('ENV-')
          ? 'Envío ' + shortCode(selected) + ' · Alivía'
          : 'Solicitud ' + shortCode(selected) + ' · Alivía';
  }, [selected]);

  return selected ? (
    <Detail
      key={selected}
      code={selected}
      search={search}
      filters={filters}
      target={target}
      aidsPageRef={aidsPageRef}
      fromList={fromList}
    />
  ) : (
    <Shell>
      <Directory filters={filters} target={target} />
    </Shell>
  );
}
