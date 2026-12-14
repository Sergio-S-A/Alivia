import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleDot,
  ClipboardList,
  Clock3,
  Copy,
  Home,
  Link2,
  PackageCheck,
  RotateCw,
  Search,
  Truck,
} from 'lucide-react';
import Wordmark from './landing/Wordmark';
import PublicPagination from './PublicPagination';
import { Link, formatPlace, navigate, num } from './ui';
import {
  directoryFilters,
  stages,
  suffix,
  usePublicQuery,
  validCode,
  validDirectory,
  validMovements,
  validTracking,
  type Product,
  type PublicCase,
  type Shipment,
  type Tracking,
} from './public-tracking';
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

const dayFmt = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const hourFmt = new Intl.DateTimeFormat('es-PE', {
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
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [announcement, setAnnouncement] = useState('');
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(timerRef.current);
  }, []);

  async function handleCopy() {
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

  return (
    <span className="rt-copy">
      <button
        type="button"
        className="rt-utility-btn"
        data-copied={state === 'copied' ? '' : undefined}
        data-failed={state === 'failed' ? '' : undefined}
        onClick={() => void handleCopy()}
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
            <Link to="/transacciones" className="rt-nav-link">
              <BookOpen size={17} aria-hidden="true" />
              <span>Movimientos</span>
            </Link>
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
      const links = document.querySelectorAll<HTMLAnchorElement>('.rt-record, .rt-shipment-card');
      Array.from(links)
        .find((link) => link.pathname === origin)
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
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('term') as HTMLInputElement;
    const term = input.value.trim();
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
            defaultValue={errorCode ?? filters.q}
            maxLength={60}
            placeholder={compact ? 'Código, comunidad o zona' : 'ALV-… o ENV-…'}
            onInput={(event) => event.currentTarget.setCustomValidity('')}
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
        <p>{notices[result.issue]}</p>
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

const milestones = ['Solicitud', 'Reserva', 'Preparación', 'Traslado', 'Llegada', 'Recepción'];

function listStatus(
  item: PublicCase,
  confirmed: boolean,
): { label: string; reached: number; tone: Tone } {
  switch (item.state) {
    case 'PRESENTADA':
      return { label: 'Solicitud registrada', reached: 1, tone: 'start' };
    case 'EN_ATENCION':
      return { label: 'Apoyo comprometido', reached: 2, tone: 'start' };
    case 'PREPARADA':
      return { label: 'Lista para traslado', reached: 3, tone: 'moving' };
    case 'EN_TRANSITO':
      return { label: 'Ayuda en camino', reached: 4, tone: 'moving' };
    case 'INTERRUMPIDO':
      return { label: 'Traslado con incidencia', reached: 3, tone: 'attention' };
    case 'LLEGADA_REGISTRADA':
      return { label: 'Llegó · por confirmar', reached: 5, tone: 'moving' };
    case 'CON_OBSERVACIONES':
      return { label: 'Recibida con diferencias', reached: 5, tone: 'attention' };
    case 'PARCIAL':
      return {
        label: item.stageBucket === 'transit' ? 'Verificando entrega' : 'Entregada parcialmente',
        reached: 5,
        tone: 'attention',
      };
    case 'ENTREGADA':
      return confirmed
        ? { label: 'Entrega completa', reached: 6, tone: 'confirmed' }
        : { label: 'Entrega registrada', reached: 5, tone: 'attention' };
    default:
      return { label: item.stageLabel, reached: 0, tone: 'start' };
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

function DirectoryItem({ item, tail }: { item: PublicCase; tail: string }) {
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
  const { label, reached, tone } = listStatus(item, Boolean(received));
  const pending = tone === 'attention';
  return (
    <li>
      <Link
        className="rt-record"
        data-tone={tone}
        to={'/rastrear/' + encodeURIComponent(item.code) + tail}
      >
        <article className="rt-card">
          <div className="rt-place">
            <h3>{community || 'Distrito de ' + district}</h3>
            {territory && <span className="rt-meta">{territory}</span>}
          </div>
          <div className="rt-dates">
            <span>
              Inicio: <Stamp at={item.createdAt} />
            </span>
            {received && (
              <span className="rt-received">
                Entregada: <Stamp at={received} />
              </span>
            )}
          </div>
          <div className="rt-state" data-tone={tone}>
            <span className="rt-state-text">
              <StatusIcon tone={tone} size={16} />
              <strong>{label}</strong>
            </span>
            {reached > 0 && (
              <span
                className="rt-milestones"
                role="img"
                aria-label={'Etapa: ' + milestones[pending ? reached : reached - 1]}
                title={milestones.join(' → ')}
              >
                {milestones.map((name, index) => (
                  <span
                    key={name}
                    className={
                      index < reached
                        ? 'rt-reached'
                        : pending && index === reached
                          ? 'rt-unresolved'
                          : undefined
                    }
                  />
                ))}
              </span>
            )}
          </div>
          <span className="rt-go" aria-hidden="true">
            <ArrowRight size={18} />
          </span>
        </article>
      </Link>
    </li>
  );
}

function useSentinelStuck(ref: RefObject<HTMLDivElement | null>) {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStuck(!entry.isIntersecting && entry.boundingClientRect.top < 0);
      },
      { threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return stuck;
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
      <Link to="/transacciones" className="rt-thumb-item">
        <BookOpen size={20} aria-hidden="true" />
        <span>Movimientos</span>
      </Link>
    </nav>
  );
}

function Directory({ filters, target }: { filters: Filters; target: ReturnTarget }) {
  const tail = suffix(filters);
  const result = usePublicQuery('/api/public/cases' + tail, validDirectory);
  const { data } = result;
  useReturnFocus(target, !!data);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const desktopSentinelRef = useRef<HTMLDivElement>(null);
  const mobileSentinelRef = useRef<HTMLDivElement>(null);
  const desktopStuck = useSentinelStuck(desktopSentinelRef);
  const mobileStuck = useSentinelStuck(mobileSentinelRef);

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
  const filtered = hasSearch || filters.stage !== 'all';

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
          Consulta el estado de cada entrega por código, comunidad, distrito o producto.
        </p>
      </section>

      <div ref={desktopSentinelRef} className="rt-sticky-sentinel" aria-hidden="true" />
      <div className={desktopStuck ? 'rt-controls-outer is-stuck' : 'rt-controls-outer'}>
        <div className="rt-wrap rt-controls-bar">
          <div className="rt-search-slot">
            <SearchForm filters={filters} inputRef={searchInputRef} compact />
          </div>
          <div
            ref={mobileSentinelRef}
            className="rt-sticky-sentinel rt-mobile-sentinel"
            aria-hidden="true"
          />
          <div className={mobileStuck ? 'rt-stages-sticky is-stuck' : 'rt-stages-sticky'}>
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
          <h2 id="rt-list" tabIndex={-1}>
            {hasSearch ? 'Resultados' : 'Solicitudes'}
            {data && <span className="rt-count"> ({num(data.pagination.total)})</span>}
          </h2>
          {hasSearch && (
            <div className="rt-active-search">
              <span>
                Búsqueda: <strong>«{filters.q}»</strong>
              </span>
              <Link
                className="rt-clear-link"
                to={'/rastrear' + suffix({ ...filters, q: '', page: 1 })}
              >
                Limpiar búsqueda
              </Link>
            </div>
          )}
        </div>

        <Notice result={result} />

        {data &&
          (data.items.length ? (
            <>
              <ul className="rt-list" aria-labelledby="rt-list">
                {data.items.map((item) => (
                  <DirectoryItem key={item.code} item={item} tail={tail} />
                ))}
              </ul>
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
          ) : (
            <div role="status" className="rt-empty">
              <p>
                {filtered
                  ? 'No hay solicitudes con estos criterios. Prueba con otra comunidad, distrito o etapa.'
                  : 'Aún no hay solicitudes públicas.'}
              </p>
              {filtered && (
                <Link className="rt-clear-link" to="/rastrear">
                  Ver todas las solicitudes
                </Link>
              )}
            </div>
          ))}
      </section>

      <MobileThumbNav onActiveTap={focusSearch} />
    </div>
  );
}

const closedWithoutReceipt = (s: Shipment) =>
  !s.confirmedAt && ['DEVUELTO', 'CANCELADO', 'RETIRO_IMPOSIBLE', 'CONCILIADO'].includes(s.state);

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

function shipmentStatus(s: Shipment) {
  if (s.receiptState === 'PARCIAL') return 'Conteo en curso';
  if (s.confirmedAt)
    return s.receiptState === 'CON_OBSERVACIONES' ? 'Recibido con diferencias' : s.stateLabel;
  if (closedWithoutReceipt(s) || s.state === 'INTERRUMPIDO') return s.stateLabel;
  if (s.arrivedAt) return 'Llegó · falta confirmación';
  return s.withdrawnAt ? 'En camino' : s.stateLabel;
}

function shipmentNote(data: Tracking, focus: Shipment): string | null {
  if (focus.receiptState === 'PARCIAL') {
    return 'Falta que la comunidad termine de contar los productos de este envío.';
  }
  if (focus.confirmedAt) {
    if (focus.receiptState === 'CON_OBSERVACIONES' && data.dispatches.length > 1) {
      return 'La solicitud completa muestra el detalle de diferencias por producto.';
    }
    return null;
  }
  if (closedWithoutReceipt(focus)) {
    switch (focus.state) {
      case 'DEVUELTO':
        return 'La carga volvió al centro de acopio sin confirmación de entrega.';
      case 'CANCELADO':
        return 'Este traslado fue cancelado antes de completarse.';
      case 'RETIRO_IMPOSIBLE':
        return 'La brigada no pudo retirar la ayuda para este envío.';
      default:
        return 'El envío se cerró sin confirmación de recepción de la comunidad.';
    }
  }
  if (focus.state === 'INTERRUMPIDO') {
    return 'Se registró una incidencia durante el traslado de esta carga.';
  }
  if (focus.arrivedAt) {
    return 'La brigada registró la llegada; falta que la comunidad confirme lo recibido.';
  }
  if (focus.withdrawnAt) {
    return 'La brigada retiró la carga y sigue rumbo a la comunidad.';
  }
  return 'La brigada todavía no ha registrado el retiro de esta carga.';
}

function requestHeadline(data: Tracking): { label: string; tone: Tone } {
  const { state, stageLabel, dispatches, items } = data;
  if (dispatches.length && dispatches.every(closedWithoutReceipt)) {
    return { label: 'Sin confirmación de recepción', tone: 'attention' };
  }
  const confirmed = dispatches.filter((s) => s.confirmedAt && s.receiptState !== 'PARCIAL');
  const counting = dispatches.some((s) => s.receiptState === 'PARCIAL');
  if (confirmed.length) {
    const differences =
      confirmed.some((s) => s.receiptState === 'CON_OBSERVACIONES') ||
      items.some((item) => item.differences > 0);
    if (differences) return { label: 'Recepción con diferencias', tone: 'attention' };
    if (confirmed.length < dispatches.length) {
      return {
        label: counting ? 'Conteo en curso' : 'Recepción parcial en curso',
        tone: 'moving',
      };
    }
    if (state === 'ENTREGADA' && items.every((item) => item.confirmed === item.requested)) {
      return { label: 'Se recibió todo lo solicitado', tone: 'confirmed' };
    }
    return items.some((item) => item.confirmed > 0)
      ? { label: 'Recepción parcial', tone: 'attention' }
      : { label: 'Sin recepción confirmada', tone: 'attention' };
  }
  if (counting) return { label: 'Conteo en curso', tone: 'attention' };
  switch (state) {
    case 'PRESENTADA':
      return { label: 'Solicitud registrada', tone: 'start' };
    case 'EN_ATENCION':
      return { label: 'Ayuda reservada', tone: 'start' };
    case 'PREPARADA':
      return { label: 'Lista para recoger', tone: 'moving' };
    case 'EN_TRANSITO':
      return { label: 'En camino', tone: 'moving' };
    case 'INTERRUMPIDO':
      return { label: 'Traslado interrumpido', tone: 'attention' };
    case 'LLEGADA_REGISTRADA':
      return { label: 'Llegó · falta confirmar', tone: 'moving' };
    case 'CON_OBSERVACIONES':
      return { label: 'Recepción con diferencias', tone: 'attention' };
    case 'PARCIAL':
      return { label: 'Recepción parcial', tone: 'attention' };
    case 'ENTREGADA':
      return { label: 'Falta verificar recepción', tone: 'attention' };
    default:
      return { label: stageLabel, tone: 'start' };
  }
}

function requestProgress({ state, stageLabel, dispatches, items }: Tracking) {
  if (dispatches.length && dispatches.every(closedWithoutReceipt)) {
    if (dispatches.length > 1) return 'Ningún envío tiene confirmación de recepción.';
    switch (dispatches[0].state) {
      case 'DEVUELTO':
        return 'La ayuda se devolvió al centro de acopio.';
      case 'CANCELADO':
        return 'El traslado se canceló.';
      case 'RETIRO_IMPOSIBLE':
        return 'La brigada no pudo recoger la ayuda.';
      default:
        return 'El envío se cerró sin confirmación de la comunidad.';
    }
  }

  const confirmed = dispatches.filter((s) => s.confirmedAt && s.receiptState !== 'PARCIAL');
  const moving = dispatches.some(
    (s) => s.state === 'EN_TRANSITO' && s.withdrawnAt && !s.arrivedAt && !s.confirmedAt,
  );
  const counting = dispatches.some((s) => s.receiptState === 'PARCIAL');
  if (confirmed.length) {
    const differences = confirmed.some((s) => s.receiptState === 'CON_OBSERVACIONES');
    if (confirmed.length < dispatches.length) {
      if (dispatches.length === 2 && moving)
        return differences
          ? 'Un envío sigue en camino y la comunidad reportó diferencias en el otro.'
          : 'Un envío se recibió y el otro sigue en camino.';
      const count =
        'La comunidad confirmó ' + confirmed.length + ' de ' + dispatches.length + ' envíos';
      if (dispatches.some((s) => s.state === 'INTERRUMPIDO' && !s.confirmedAt))
        return count + '; un traslado se interrumpió.';
      if (counting) return count + '; hay un conteo parcial.';
      return count + (differences ? ' y reportó diferencias.' : '.');
    }
    if (differences || items.some((item) => item.differences))
      return 'La comunidad informó que lo recibido no coincide con lo enviado.';
    if (state === 'ENTREGADA' && items.every((item) => item.confirmed === item.requested))
      return 'La comunidad confirmó que recibió todo lo solicitado.';
    return items.some((item) => item.confirmed > 0)
      ? 'La comunidad confirmó que recibió parte de la ayuda.'
      : 'No hay ayuda confirmada como recibida.';
  }

  if (counting) return 'La comunidad registró un conteo parcial y aún no confirma el total.';
  if (moving && dispatches.some((s) => s.arrivedAt && !closedWithoutReceipt(s)))
    return 'Un envío sigue en camino y otro espera la confirmación de la comunidad.';
  switch (state) {
    case 'PRESENTADA':
      return 'La solicitud está registrada, aún sin ayuda reservada.';
    case 'EN_ATENCION':
      return 'Hay ayuda reservada para esta solicitud.';
    case 'PREPARADA':
      return 'La ayuda está lista para que la recoja una brigada.';
    case 'EN_TRANSITO':
      return 'La ayuda está en camino.';
    case 'INTERRUMPIDO':
      return 'El traslado de la ayuda se interrumpió.';
    case 'LLEGADA_REGISTRADA':
      return 'La brigada registró la llegada; falta que la comunidad confirme lo recibido.';
    case 'ENTREGADA':
    case 'PARCIAL':
    case 'CON_OBSERVACIONES':
      return 'Falta verificar la recepción de la ayuda.';
    default:
      return stageLabel;
  }
}

function shipmentUpdate(data: Tracking, focus: Shipment) {
  const times = [focus.acceptedAt, focus.withdrawnAt, focus.arrivedAt, focus.confirmedAt];
  if (Array.isArray(data.timeline)) {
    for (const event of data.timeline) {
      if (event?.code === focus.code) times.push(event.at);
    }
  }
  return times.reduce<string | null>(
    (latest, time) =>
      typeof time === 'string' && Date.parse(time) > (latest ? Date.parse(latest) : -Infinity)
        ? time
        : latest,
    null,
  );
}

interface VisualStep {
  key: string;
  title: string;
  at: string | null;
  status: StepStatus;
}

const DEFAULT_STEP_TITLES: Record<string, string> = {
  requested: 'Solicitud registrada',
  committed: 'Ayuda reservada',
  prepared: 'Lista para recoger',
  transit: 'Traslado con brigada',
  confirmed: 'Recepción comunitaria',
};

function buildRequestSteps(data: Tracking): VisualStep[] {
  const allClosed = data.dispatches.length > 0 && data.dispatches.every(closedWithoutReceipt);
  const confirmedComplete =
    data.state === 'ENTREGADA' &&
    data.dispatches.length > 0 &&
    data.dispatches.every((s) => s.confirmedAt && s.receiptState === 'CONFORME') &&
    data.items.every((item) => item.confirmed === item.requested && item.differences === 0);

  return data.steps.map((step) => {
    let status: StepStatus = step.status;
    let title = DEFAULT_STEP_TITLES[step.key] ?? step.title ?? step.key;
    if (step.key === 'transit' && (allClosed || data.state === 'INTERRUMPIDO')) {
      status = 'alert';
    }
    if (step.key === 'confirmed') {
      if (allClosed) {
        status = 'pending';
      } else if (
        data.items.some((i) => i.differences > 0) ||
        data.dispatches.some(
          (s) => s.receiptState === 'CON_OBSERVACIONES' || s.receiptState === 'PARCIAL',
        )
      ) {
        status = 'alert';
        title = data.dispatches.some((s) => s.receiptState === 'PARCIAL')
          ? 'Conteo en curso'
          : 'Con diferencias';
      } else if (confirmedComplete) {
        status = 'done';
        title = 'Recepción confirmada';
      } else if (status === 'done' && !confirmedComplete) {
        status = 'current';
        title = 'Recepción parcial';
      }
    }
    return {
      key: step.key,
      title,
      at: isValidIso(step.at) ? step.at : null,
      status,
    };
  });
}

function buildShipmentSteps(focus: Shipment): VisualStep[] {
  const closed = closedWithoutReceipt(focus);
  const interrupted = focus.state === 'INTERRUMPIDO';
  const confirmedOk = Boolean(focus.confirmedAt && focus.receiptState !== 'CON_OBSERVACIONES');
  const confirmedAlert = Boolean(
    focus.receiptState === 'CON_OBSERVACIONES' || focus.receiptState === 'PARCIAL',
  );
  const steps: VisualStep[] = [
    {
      key: 'accepted',
      title: 'Traslado asumido',
      at: isValidIso(focus.acceptedAt) ? focus.acceptedAt : null,
      status: focus.acceptedAt ? 'done' : closed ? 'alert' : 'current',
    },
    {
      key: 'withdrawn',
      title: 'Retiro de carga',
      at: isValidIso(focus.withdrawnAt) ? focus.withdrawnAt : null,
      status: focus.withdrawnAt
        ? 'done'
        : closed
          ? 'alert'
          : focus.acceptedAt
            ? 'current'
            : 'pending',
    },
    {
      key: 'arrived',
      title: interrupted ? 'Traslado interrumpido' : 'Llegada al destino',
      at: isValidIso(focus.arrivedAt) ? focus.arrivedAt : null,
      status: focus.arrivedAt
        ? 'done'
        : interrupted || (closed && focus.withdrawnAt)
          ? 'alert'
          : focus.withdrawnAt
            ? 'current'
            : 'pending',
    },
    {
      key: 'confirmed',
      title:
        focus.receiptState === 'CON_OBSERVACIONES'
          ? 'Con diferencias'
          : focus.receiptState === 'PARCIAL'
            ? 'Conteo en curso'
            : 'Recepción confirmada',
      at: isValidIso(focus.confirmedAt) ? focus.confirmedAt : null,
      status: confirmedAlert
        ? 'alert'
        : confirmedOk
          ? 'done'
          : focus.arrivedAt && !closed
            ? 'current'
            : 'pending',
    },
  ];
  return steps;
}

function Stepper({ steps, label }: { steps: VisualStep[]; label: string }) {
  return (
    <ol className="rt-stepper" aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step.key}
          className="rt-step"
          data-status={step.status}
          aria-current={step.status === 'current' ? 'step' : undefined}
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
              ) : step.status === 'current' ? (
                'En curso'
              ) : step.status === 'alert' ? (
                'Requiere revisión'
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

function Cargo({
  shipment,
  parentCode,
  tail,
}: {
  shipment: Shipment;
  parentCode?: string;
  tail: string;
}) {
  return (
    <section className="rt-section rt-cargo" aria-labelledby="rt-cargo">
      <div className="rt-section-head">
        <h2 id="rt-cargo">{shipment.withdrawnAt ? 'Carga retirada' : 'Carga prevista'}</h2>
        {shipment.lines.length > 0 && (
          <span className="rt-count">
            {shipment.lines.length} {shipment.lines.length === 1 ? 'producto' : 'productos'}
          </span>
        )}
      </div>
      {!shipment.lines.length ? (
        <p className="rt-meta">Sin cantidades registradas para este envío.</p>
      ) : (
        <ul className="rt-quantities">
          {shipment.lines.map((line) => (
            <li key={line.productId}>
              <strong>{num(line.quantity)}</strong>
              <ProductName {...line} />
            </li>
          ))}
        </ul>
      )}
      {parentCode && (
        <p className="rt-cargo-note">
          Este envío corresponde a parte de la solicitud.{' '}
          <Link to={'/rastrear/' + encodeURIComponent(parentCode) + tail}>
            Ver balance completo de la solicitud
          </Link>
        </p>
      )}
    </section>
  );
}

const groups = [
  { id: 'difference', title: 'Con diferencias', Icon: CircleAlert },
  { id: 'counting', title: 'Conteo en curso', Icon: Clock3 },
  { id: 'partial', title: 'Recepción parcial', Icon: PackageCheck },
  { id: 'pending', title: 'Enviado · por confirmar', Icon: Truck },
  { id: 'unsent', title: 'Sin enviar', Icon: ClipboardList },
  { id: 'closed', title: 'Sin recepción confirmada', Icon: CircleDot },
  { id: 'complete', title: 'Recibido según lo pedido', Icon: CircleCheck },
] as const;

function productSummary(item: Product, dispatches: Shipment[]) {
  const shipments = dispatches.filter((s) =>
    s.lines.some((line) => line.productId === item.productId),
  );
  const counting = shipments.some((s) => s.receiptState === 'PARCIAL');
  const awaiting = shipments.some(
    (s) => s.withdrawnAt && !s.confirmedAt && !closedWithoutReceipt(s),
  );
  const counted =
    item.confirmed > 0 || item.differences > 0 || shipments.some((s) => s.confirmedAt);
  let group: (typeof groups)[number]['id'];
  if (item.differences) group = 'difference';
  else if (counting) group = 'counting';
  else if (!item.withdrawn && !counted) group = 'unsent';
  else if (!counted) group = awaiting ? 'pending' : 'closed';
  else if (awaiting || item.confirmed !== item.requested || item.withdrawn !== item.requested)
    group = 'partial';
  else group = 'complete';
  return { item, group, counting, counted, awaiting };
}

function Quantities({ row }: { row: ReturnType<typeof productSummary> }) {
  const { item, counting, counted, awaiting } = row;
  const pending = counting ? 'En conteo' : awaiting ? 'Pendiente' : 'Sin confirmar';
  return (
    <li className="rt-product" data-diff={item.differences > 0 ? '' : undefined}>
      <h3>
        <ProductName {...item} />
      </h3>
      <dl className="rt-metrics">
        <div>
          <dt>Pedido</dt>
          <dd>{num(item.requested)}</dd>
        </div>
        {item.committed > item.withdrawn && (
          <div>
            <dt>Reservado</dt>
            <dd>{num(item.committed)}</dd>
          </div>
        )}
        {(item.withdrawn > 0 || counted) && (
          <>
            <div>
              <dt>Enviado</dt>
              <dd>{num(item.withdrawn)}</dd>
            </div>
            <div>
              <dt>{counting ? 'Conteo parcial' : 'Confirmado'}</dt>
              <dd>{counted ? num(item.confirmed) : <span>{pending}</span>}</dd>
            </div>
          </>
        )}
      </dl>
      {item.differences > 0 && (
        <p className="rt-diff-alert">
          <CircleAlert size={16} aria-hidden="true" />
          <span>Diferencia: {num(item.differences)}</span>
        </p>
      )}
    </li>
  );
}

function Balance({ data }: { data: Tracking }) {
  const rows = data.items.map((item) => productSummary(item, data.dispatches));
  const single = rows.length === 1;
  return (
    <section
      className={single ? 'rt-section rt-balance rt-single' : 'rt-section rt-balance'}
      aria-label="Cantidades de la solicitud"
    >
      <div className="rt-section-head">
        <h2>{single ? 'Producto de la solicitud' : 'Productos de la solicitud'}</h2>
        {!single && <span className="rt-count">{rows.length} productos</span>}
      </div>
      {groups.map(({ id, title, Icon }) => {
        const products = rows.filter((row) => row.group === id);
        if (!products.length) return null;
        // Group equal amounts only when the heading identifies exactly what the count means.
        const concise =
          !single &&
          (id === 'complete' ||
            (id === 'pending' &&
              products.every(
                ({ item }) => item.withdrawn === item.requested && item.committed <= item.withdrawn,
              )));
        return (
          <div key={id} className="rt-group" data-kind={id}>
            {!single && (
              <h3 className="rt-group-title">
                <Icon size={17} aria-hidden="true" />
                <span>{title}</span>
                <span className="rt-count">({products.length})</span>
              </h3>
            )}
            <ul
              className={concise ? 'rt-quantities' : 'rt-product-list'}
              aria-label={single ? 'Productos de la solicitud' : title}
            >
              {products.map((row) =>
                concise ? (
                  <li key={row.item.productId}>
                    <strong>{num(row.item.withdrawn)}</strong>
                    <ProductName {...row.item} />
                  </li>
                ) : (
                  <Quantities key={row.item.productId} row={row} />
                ),
              )}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

function Shipments({ data, tail }: { data: Tracking; tail: string }) {
  const order: Record<Tone, number> = { attention: 0, moving: 1, start: 2, confirmed: 3 };
  const sorted = [...data.dispatches].sort(
    (a, b) => order[shipmentTone(a)] - order[shipmentTone(b)],
  );

  return (
    <section className="rt-section rt-shipments" aria-labelledby="rt-shipments">
      <div className="rt-section-head">
        <h2 id="rt-shipments">{sorted.length === 1 ? 'Envío asociado' : 'Envíos asociados'}</h2>
        {sorted.length > 0 && <span className="rt-count">({sorted.length})</span>}
      </div>
      {!sorted.length ? (
        <p className="rt-meta">Aún no hay envíos asignados a esta solicitud.</p>
      ) : (
        <ul className="rt-shipment-list">
          {sorted.map((s) => {
            const tone = shipmentTone(s);
            const status = shipmentStatus(s);
            const latest = shipmentUpdate(data, s);
            const preview = s.lines.slice(0, 3);
            const extra = s.lines.length - preview.length;
            return (
              <li key={s.code}>
                <Link
                  className="rt-shipment-card"
                  data-tone={tone}
                  to={'/rastrear/' + encodeURIComponent(s.code) + tail}
                >
                  <div className="rt-shipment-top">
                    <span className="rt-state-text" data-tone={tone}>
                      <StatusIcon tone={tone} size={15} />
                      <strong>{status}</strong>
                    </span>
                    <span className="rt-shipment-code">
                      <code>{s.code}</code>
                      <ArrowRight size={15} aria-hidden="true" />
                    </span>
                  </div>
                  <p className="rt-shipment-lines">
                    {preview.length
                      ? preview.map((line) => `${num(line.quantity)} ${line.name}`).join(' · ') +
                        (extra > 0 ? ` · +${extra} más` : '')
                      : 'Sin cantidades registradas'}
                  </p>
                  {latest && (
                    <p className="rt-shipment-time">
                      Último registro: <Stamp at={latest} compact />
                    </p>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

type EventRole = 'Comunidad' | 'Organización' | 'Brigada';
type EventTone = 'alert' | 'partial';

const events: Record<string, [EventRole, string, EventTone?]> = {
  SOLICITUD_PRESENTADA: ['Comunidad', 'Solicitud registrada'],
  SOLICITUD_CORREGIDA: ['Comunidad', 'Solicitud corregida'],
  APORTE_ELEGIDO_Y_RESERVADO: ['Organización', 'Reserva de productos'],
  PROPUESTA_APROBADA_Y_RESERVADA: ['Organización', 'Reserva de productos'],
  APORTE_PREPARADO: ['Organización', 'Preparación del envío'],
  RESERVA_LIBERADA: ['Organización', 'Reserva liberada', 'alert'],
  ENTREGA_ASUMIDA: ['Brigada', 'Traslado aceptado'],
  ASIGNACION_ANTERIOR_ACEPTADA: ['Brigada', 'Traslado aceptado'],
  RETIRO_COMPLETO_CONFIRMADO: ['Brigada', 'Retiro de la carga'],
  RETIRO_PARCIAL_CONFIRMADO: ['Brigada', 'Retiro parcial de la carga', 'partial'],
  LLEGADA_REGISTRADA: ['Brigada', 'Llegada al destino'],
  RECEPCION_CONFORME: ['Comunidad', 'Recepción confirmada'],
  RECEPCION_CON_OBSERVACIONES: ['Comunidad', 'Recepción con observaciones', 'alert'],
  RECEPCION_PARCIAL: ['Comunidad', 'Conteo parcial', 'partial'],
  DISPATCH_INCIDENT: ['Brigada', 'Incidencia en ruta', 'alert'],
  ACCEPT_HANDOFF: ['Brigada', 'Relevo entre brigadas'],
  RESUME_DISPATCH: ['Brigada', 'Traslado reanudado'],
  REQUEST_RETURN: ['Brigada', 'Devolución solicitada', 'alert'],
  ACCEPT_RETURN: ['Organización', 'Devolución verificada'],
  RESOLVE_LOSS: ['Organización', 'Diferencia conciliada'],
};

interface RecordEvent {
  code: string;
  title: string;
  role: EventRole;
  at: string | null;
  tone?: EventTone;
}

function journeyEvents(data: Tracking, focus?: Shipment): RecordEvent[] {
  const entries: RecordEvent[] = [];
  const shipments = focus ? [focus] : data.dispatches;
  const codes = new Set(shipments.map((s) => s.code));
  if (!focus) codes.add(data.code);

  function add(type: string, code: string, at: string | null) {
    if (!Object.hasOwn(events, type)) return;
    const [role, title, tone] = events[type];
    entries.push({ code, role, title, tone, at });
  }

  if (Array.isArray(data.timeline)) {
    for (const event of data.timeline.slice().reverse()) {
      if (
        event &&
        event.code &&
        codes.has(event.code) &&
        typeof event.at === 'string' &&
        Number.isFinite(Date.parse(event.at)) &&
        typeof event.type === 'string'
      ) {
        add(event.type, event.code, event.at);
      }
    }
  }

  function fill(type: string, code: string, at: string | null) {
    const title = events[type][1];
    const exists = entries.some(
      (e) =>
        e.code === code &&
        (!at || e.at === at) &&
        (e.title === title ||
          (type === 'RETIRO_COMPLETO_CONFIRMADO' &&
            e.title === events.RETIRO_PARCIAL_CONFIRMADO[1])),
    );
    if (!exists) add(type, code, at);
  }

  if (!focus) {
    const [reqStep, commitStep, prepStep] = data.steps;
    if (isValidIso(reqStep?.at)) fill('SOLICITUD_PRESENTADA', data.code, reqStep.at);
    if (commitStep?.status === 'done' && isValidIso(commitStep.at))
      fill('APORTE_ELEGIDO_Y_RESERVADO', data.code, commitStep.at);
    if (prepStep?.status === 'done' && isValidIso(prepStep.at))
      fill('APORTE_PREPARADO', data.code, prepStep.at);
  }

  for (const s of shipments) {
    if (isValidIso(s.acceptedAt)) fill('ENTREGA_ASUMIDA', s.code, s.acceptedAt);
    if (isValidIso(s.withdrawnAt)) fill('RETIRO_COMPLETO_CONFIRMADO', s.code, s.withdrawnAt);
    if (isValidIso(s.arrivedAt)) fill('LLEGADA_REGISTRADA', s.code, s.arrivedAt);
    if (isValidIso(s.confirmedAt)) {
      fill(
        s.receiptState === 'CON_OBSERVACIONES'
          ? 'RECEPCION_CON_OBSERVACIONES'
          : 'RECEPCION_CONFORME',
        s.code,
        s.confirmedAt,
      );
    } else if (s.receiptState === 'PARCIAL') {
      fill('RECEPCION_PARCIAL', s.code, null);
    }
  }

  const timestamp = (e: RecordEvent) => (e.at ? Date.parse(e.at) : Infinity);
  return entries.sort((a, b) => timestamp(b) - timestamp(a));
}

function MovementLedger({ data, focus }: { data: Tracking; focus?: Shipment }) {
  const [paging, setPaging] = useState({ page: 1, size: 10 });
  const params = new URLSearchParams({
    page: String(paging.page),
    pageSize: String(paging.size),
  });
  if (focus) params.set('dispatch', focus.code);
  const result = usePublicQuery(
    '/api/public/track/' + encodeURIComponent(data.code) + '/movements?' + params,
    validMovements,
    0,
  );
  const ledger = result.data;
  return (
    <div className="rt-ledger" aria-busy={result.pending}>
      {result.pending && !ledger ? (
        <p role="status" className="rt-meta">
          Consultando movimientos…
        </p>
      ) : (
        <Notice result={result} detail />
      )}
      {ledger && (
        <>
          {!ledger.items.length ? (
            <p className="rt-meta">Sin movimientos públicos registrados.</p>
          ) : (
            <ol className="rt-ledger-list">
              {ledger.items.map((row) => (
                <li key={row.id} data-diff={row.hasDifference ? '' : undefined}>
                  <div className="rt-ledger-head">
                    <strong>{row.actionLabel}</strong>
                    <span className="rt-meta">
                      <Stamp at={row.at} compact />
                    </span>
                  </div>
                  {!focus && row.code?.startsWith('ENV-') && (
                    <code className="rt-ledger-code">{row.code}</code>
                  )}
                  {row.summary && row.summary !== row.actionLabel && (
                    <p className="rt-ledger-summary">{row.summary}</p>
                  )}
                </li>
              ))}
            </ol>
          )}
          {ledger.pagination.total > 10 && (
            <PublicPagination
              itemLabel="movimientos"
              pagination={ledger.pagination}
              pageSizes={[10, 25]}
              onPage={(page) => setPaging((prev) => ({ ...prev, page }))}
              onPageSize={(size) => setPaging({ page: 1, size })}
            />
          )}
        </>
      )}
    </div>
  );
}

function Journey({
  entries,
  data,
  focus,
}: {
  entries: RecordEvent[];
  data: Tracking;
  focus?: Shipment;
}) {
  const [showAll, setShowAll] = useState(false);
  const [showLedger, setShowLedger] = useState(false);
  const many = !focus && data.dispatches.length > 1;
  const visible = showAll ? entries : entries.slice(0, 6);
  const hiddenCount = entries.length - visible.length;
  const dateOf = (e: RecordEvent) =>
    e.at && Number.isFinite(Date.parse(e.at)) ? dayFmt.format(new Date(e.at)) : 'Sin fecha';

  return (
    <section aria-labelledby="rt-journey-heading" className="rt-section rt-journey">
      <div className="rt-section-head">
        <h2 id="rt-journey-heading">Historial del recorrido</h2>
        <span className="rt-meta">Hora de Perú</span>
      </div>
      {!entries.length ? (
        <p className="rt-meta">Aún no hay eventos registrados.</p>
      ) : (
        <>
          <ol className="rt-path">
            {visible.map((event, index) => {
              const { title, at, role, tone, code } = event;
              const currentDay = dateOf(event);
              const showDay = index === 0 || currentDay !== dateOf(visible[index - 1]);
              const nextSameDay =
                index + 1 < visible.length && dateOf(visible[index + 1]) === currentDay;
              return (
                <li
                  key={`${code}-${title}-${at ?? index}`}
                  data-tone={tone || 'done'}
                  data-linked={nextSameDay ? '' : undefined}
                >
                  {showDay && <div className="rt-day">{currentDay}</div>}
                  <div className="rt-event">
                    <span className="rt-event-dot" aria-hidden="true" />
                    <div className="rt-event-body">
                      <div className="rt-event-row">
                        <strong>{title}</strong>
                        {at ? (
                          <time dateTime={at} title={clock.format(new Date(at))}>
                            {hourFmt.format(new Date(at))}
                          </time>
                        ) : (
                          <span className="rt-meta">En curso</span>
                        )}
                      </div>
                      <span className="rt-meta">
                        {role}
                        {many && code !== data.code && ' · ' + code}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          {hiddenCount > 0 && (
            <button type="button" className="rt-more-btn" onClick={() => setShowAll(true)}>
              Mostrar {hiddenCount} {hiddenCount === 1 ? 'evento anterior' : 'eventos anteriores'}
            </button>
          )}
        </>
      )}
      <div className="rt-ledger-toggle">
        <button
          type="button"
          className="rt-inline-btn"
          aria-expanded={showLedger}
          aria-controls="rt-movements-panel"
          onClick={() => setShowLedger((open) => !open)}
        >
          <BookOpen size={15} aria-hidden="true" />
          <span>
            {showLedger ? 'Ocultar movimientos detallados' : 'Ver movimientos detallados'}
          </span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            className={showLedger ? 'rt-chevron is-open' : 'rt-chevron'}
          />
        </button>
        <div id="rt-movements-panel" hidden={!showLedger}>
          {showLedger && <MovementLedger data={data} focus={focus} />}
        </div>
      </div>
    </section>
  );
}

function Detail({
  code,
  filters,
  target,
  fromList,
}: {
  code: string;
  filters: Filters;
  target: ReturnTarget;
  fromList: boolean;
}) {
  const tail = suffix(filters);
  const url = validCode(code) ? '/api/public/track/' + encodeURIComponent(code) : null;
  const result = usePublicQuery(url, validTracking, 60_000);
  const data = result.data;
  const focus = data?.dispatches.find((d) => d.code === data.focusedDispatchCode);
  useReturnFocus(target, !!data);

  const updated = data && focus ? shipmentUpdate(data, focus) : null;
  // A request-wide balance belongs to a specific shipment only if it is the sole matching load.
  const showBalance =
    !focus ||
    Boolean(
      data &&
      data.dispatches.length === 1 &&
      focus.withdrawnAt &&
      data.items.length === focus.lines.length &&
      data.items.every((item) =>
        focus.lines.some(
          (line) => line.productId === item.productId && line.quantity === item.withdrawn,
        ),
      ),
    );

  const parent = focus && data?.code.startsWith('ALV-') ? data.code : null;
  const backLabel = parent
    ? 'Volver a la solicitud'
    : tail
      ? 'Volver a resultados'
      : fromList
        ? 'Volver a solicitudes'
        : 'Buscar otra ayuda';

  const back =
    code.startsWith('ENV-') && !data && !result.issue ? (
      <span />
    ) : (
      <Link
        className="rt-back"
        title={parent ?? undefined}
        to={'/rastrear' + (parent ? '/' + encodeURIComponent(parent) : '') + tail}
        onClick={() => {
          target.current = parent || tail || fromList ? '/rastrear/' + code : null;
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

  const district = formatPlace(data.communeName);
  const province = formatPlace(data.provinceName);
  const zone = formatPlace(data.zone);
  const areaLabel = province ? `Provincia de ${province}` : zone && zone !== district ? zone : '';
  const start = [data.createdAt, data.steps[0]?.at].find(isValidIso) ?? null;
  const statusInfo = focus
    ? { label: shipmentStatus(focus), tone: shipmentTone(focus) }
    : requestHeadline(data);
  const summaryText = focus ? shipmentNote(data, focus) : requestProgress(data);
  const visualSteps = focus ? buildShipmentSteps(focus) : buildRequestSteps(data);
  const entries = journeyEvents(data, focus);
  const shareUrl =
    typeof window !== 'undefined'
      ? window.location.origin + '/rastrear/' + encodeURIComponent(code)
      : '/rastrear/' + encodeURIComponent(code);

  return (
    <Shell back={back}>
      <section className="rt-band rt-detail-band">
        <div className="rt-wrap">
          <Notice result={result} detail />

          <div className="rt-detail-head">
            <div className="rt-detail-identity">
              <h1>Distrito de {district}</h1>
              <p className="rt-detail-sub">
                {focus ? 'Envío de ayuda' : 'Solicitud de ayuda'}
                {areaLabel && ` · ${areaLabel}`}
              </p>
              {focus ? (
                updated && (
                  <p className="rt-detail-time" title="Último registro · Hora de Perú">
                    Último registro: <Stamp at={updated} /> (hora de Perú)
                  </p>
                )
              ) : (
                <p className="rt-detail-time">
                  Inicio:{' '}
                  {start ? (
                    <>
                      <Stamp at={start} /> (hora de Perú)
                    </>
                  ) : (
                    'Sin fecha registrada'
                  )}
                </p>
              )}
            </div>

            <div className="rt-detail-tools">
              <span className="rt-code-display" title={code}>
                <span className="rt-meta">{focus ? 'Envío' : 'Código'}</span>
                <code>{shortCode(code)}</code>
              </span>
              <div className="rt-tool-actions">
                <CopyAction
                  value={code}
                  label="Copiar código"
                  doneLabel="Código copiado"
                  kind="code"
                />
                <CopyAction
                  value={shareUrl}
                  label="Copiar enlace"
                  doneLabel="Enlace copiado"
                  kind="link"
                />
              </div>
            </div>
          </div>

          <div className="rt-status-panel" data-tone={statusInfo.tone}>
            <div className="rt-status-head">
              <span className="rt-status-icon" aria-hidden="true">
                <StatusIcon tone={statusInfo.tone} size={22} />
              </span>
              <div>
                <h2 className="rt-status-title">{statusInfo.label}</h2>
                {summaryText && <p className="rt-status-desc">{summaryText}</p>}
              </div>
            </div>
            <Stepper
              steps={visualSteps}
              label={focus ? 'Etapas del envío' : 'Etapas de la solicitud'}
            />
          </div>
        </div>
      </section>

      <div className="rt-wrap rt-detail-grid">
        <div className="rt-detail-primary">
          {showBalance ? (
            <Balance data={data} />
          ) : (
            focus && <Cargo shipment={focus} parentCode={data.code} tail={tail} />
          )}
        </div>
        <div className="rt-detail-side">
          {!focus && <Shipments data={data} tail={tail} />}
          <Journey entries={entries} data={data} focus={focus} />
        </div>
      </div>
    </Shell>
  );
}

export default function PublicTracking({ code, search }: { code?: string; search: string }) {
  const target = useRef<string | null>(null);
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
      key={selected + suffix(filters)}
      code={selected}
      filters={filters}
      target={target}
      fromList={fromList}
    />
  ) : (
    <Shell>
      <Directory key={suffix(filters)} filters={filters} target={target} />
    </Shell>
  );
}
