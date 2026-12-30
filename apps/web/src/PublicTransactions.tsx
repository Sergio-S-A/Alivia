import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  CircleAlert,
  ClipboardList,
  Copy,
  Home,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import Wordmark from './landing/Wordmark';
import PublicExportMenu from './PublicExportMenu';
import PublicPagination from './PublicPagination';
import { useDatePopoverFocus, useMobileFilterFocus } from './public-filter-focus';
import { PERU_DEPARTMENTS, departmentLabel } from './peru-departments';
import { Link, formatPlace, navigate, num } from './ui';
import {
  datePresets,
  detectDatePreset,
  formatDateRangeChip,
  movementCategories,
  movementFilters,
  movementSorts,
  movementSuffix,
  presetFromDate,
  quickDatePresets,
  usePublicQuery,
  validMovements,
  type MovementCategory,
  type MovementRow,
  type MovementSort,
  type QuickDatePreset,
} from './public-tracking';
import './public-route-styles';
import './public-tracking.css';

const peruDateTime = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  hour12: false,
  timeZone: 'America/Lima',
});

function formatPeruStamp(at?: string | null) {
  if (!at) return 'Sin fecha';
  const parsed = Date.parse(at);
  return Number.isFinite(parsed) ? peruDateTime.format(new Date(parsed)) : 'Sin fecha';
}

function shortCode(code: string) {
  return code.length > 16 ? code.slice(0, 8) + '…' + code.slice(-4) : code;
}

function territoryLine(
  district: string,
  province: string,
  department: string,
  hasCommunity: boolean,
) {
  const parts: string[] = [];
  if (hasCommunity && district) parts.push(district);
  if (province && province !== district) {
    parts.push(province);
  } else if (!hasCommunity && province) {
    parts.push('Provincia de ' + province);
  }
  const base = parts.join(', ');
  if (department && department !== province && department !== district) {
    return base ? `${base} · ${department}` : department;
  }
  return base;
}

function displayUnit(name: string, unit?: string | null) {
  const clean = unit?.trim() ?? '';
  if (!clean || clean.toLowerCase() === 'unidad') return null;
  if (name.toLowerCase().startsWith(clean.toLowerCase())) return null;
  return clean;
}

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset:0;opacity:0';
  document.body.append(field);
  field.select();
  const ok = document.execCommand?.('copy') ?? false;
  field.remove();
  previousFocus?.focus();
  return ok;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback to legacy copy below.
  }
  return legacyCopy(text);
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
      <Link to="/rastrear" className="rt-thumb-item">
        <ClipboardList size={20} aria-hidden="true" />
        <span>Solicitudes</span>
      </Link>
      <button
        type="button"
        className="rt-thumb-item rt-thumb-active"
        aria-current="page"
        onClick={onActiveTap}
      >
        <BookOpen size={20} aria-hidden="true" />
        <span>Movimientos</span>
      </button>
    </nav>
  );
}

const notices = {
  offline: 'Sin conexión. Los datos se actualizarán cuando vuelva internet.',
  unavailable: 'No pudimos consultar el registro de movimientos.',
  busy: 'Hay muchas consultas. Inténtalo en un minuto.',
  invalid: 'No pudimos consultar el registro de movimientos.',
  missing: 'No encontramos movimientos registrados.',
};

function MovementDetail({ item }: { item: MovementRow }) {
  if (!item.productName) {
    return (
      <p className="mv-summary" data-alert={item.hasDifference ? '' : undefined}>
        {item.summary}
      </p>
    );
  }

  const unit = displayUnit(item.productName, item.productUnit);
  const qty = item.quantity ?? item.units ?? 0;
  const obs = item.observations ?? 0;
  const expected = item.expectedQuantity ?? null;
  const released = item.releasedQuantity ?? 0;

  if (item.type === 'RECEPCION_CON_OBSERVACIONES' && obs > 0) {
    return (
      <div className="mv-product-block">
        <p className="mv-product-line">
          <span className="mv-product-name">{item.productName}</span>
          {unit && <span className="mv-unit"> · {unit}</span>}
        </p>
        <p className="mv-note">
          <span className={qty > 0 ? 'mv-ok' : undefined}>{num(qty)} recibidos</span>
          <span className="rt-sep"> · </span>
          <span className="mv-warn">{num(obs)} con observaciones</span>
        </p>
      </div>
    );
  }

  if (
    item.type === 'RECEPCION_CONFORME' ||
    (item.type === 'RECEPCION_CON_OBSERVACIONES' && obs === 0)
  ) {
    return (
      <div className="mv-product-block">
        <p className="mv-product-line">
          <span className="mv-product-name">{item.productName}</span>
          {unit && <span className="mv-unit"> · {unit}</span>}
        </p>
        <p className="mv-note">
          <span className="mv-ok">{num(qty)} recibidos</span>
        </p>
      </div>
    );
  }

  if (item.type === 'RECEPCION_PARCIAL') {
    return (
      <div className="mv-product-block">
        <p className="mv-product-line">
          <span className="mv-product-name">{item.productName}</span>
          {unit && <span className="mv-unit"> · {unit}</span>}
        </p>
        <p className="mv-note">
          <span>
            {expected && expected > 0
              ? `${num(qty)} de ${num(expected)} verificados`
              : `${num(qty)} verificados`}
          </span>
          {obs > 0 && (
            <>
              <span className="rt-sep"> · </span>
              <span className="mv-warn">{num(obs)} con observaciones</span>
            </>
          )}
        </p>
      </div>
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
      <div className="mv-product-block">
        <p className="mv-product-line">
          <span className="mv-product-name">{item.productName}</span>
          {unit && <span className="mv-unit"> · {unit}</span>}
        </p>
        <p className="mv-note">
          <span className="mv-warn">
            {num(qty)} {verb}
          </span>
        </p>
      </div>
    );
  }

  if (item.type === 'RETIRO_PARCIAL_CONFIRMADO') {
    return (
      <div className="mv-product-block">
        <p className="mv-product-line">
          <span className="mv-product-name">{item.productName}</span>
          {unit && <span className="mv-unit"> · {unit}</span>}
        </p>
        <p className="mv-note">
          {expected && expected > 0 ? (
            <>
              <span>
                {qty > 0
                  ? `${num(qty)} de ${num(expected)} en camino`
                  : `0 de ${num(expected)} retirados`}
              </span>
              {released > 0 && (
                <>
                  <span className="rt-sep"> · </span>
                  <span className="mv-warn">{num(released)} vuelven a faltar</span>
                </>
              )}
            </>
          ) : (
            <span>{num(qty)} en camino</span>
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="mv-product-block">
      <p className="mv-product-line">
        <strong className="mv-qty">{num(qty)}</strong>{' '}
        <span className="mv-product-name">{item.productName}</span>
      </p>
      {unit && <p className="mv-unit-line">{unit}</p>}
    </div>
  );
}

function MovementItem({
  item,
  copied,
  onCopy,
}: {
  item: MovementRow;
  copied: boolean;
  onCopy: (id: string, code: string) => void;
}) {
  const community = item.communityName?.trim() || '';
  const district = formatPlace(item.communeName || item.destination || item.origin || '');
  const province = formatPlace(item.provinceName);
  const department = formatPlace(item.departmentName);
  const territory = territoryLine(district, province, department, Boolean(community));
  const placeTitle = community || (district ? 'Distrito de ' + district : 'Comunidad');

  return (
    <li className="tx-row">
      <article className="mv-entry">
        <span className="mv-cat" data-cat={item.category}>
          {item.categoryLabel}
        </span>
        <h3 className="mv-action">{item.actionLabel}</h3>

        <div className="mv-place">
          <span className="mv-community">{placeTitle}</span>
          {territory && <span className="rt-meta">{territory}</span>}
        </div>

        <div className="mv-detail">
          <MovementDetail item={item} />
        </div>

        {item.code && (
          <div className="mv-code-cell">
            <span className="mv-code-kind">
              {item.code.startsWith('ENV-') ? 'Envío' : 'Solicitud'}
            </span>
            <button
              type="button"
              className="mv-code-chip"
              title={
                copied
                  ? 'Código copiado'
                  : `Copiar código de ${item.code.startsWith('ENV-') ? 'envío' : 'solicitud'} ${item.code}`
              }
              aria-label={copied ? `Código ${item.code} copiado` : `Copiar código ${item.code}`}
              data-copied={copied ? '' : undefined}
              onClick={() => onCopy(item.id, item.code!)}
            >
              {copied ? (
                <span className="mv-chip-done">
                  <Check size={14} aria-hidden="true" />
                  <span>Copiado</span>
                </span>
              ) : (
                <>
                  <code className="mv-code-text">{shortCode(item.code)}</code>
                  <span className="mv-chip-icon" aria-hidden="true">
                    <Copy size={13} />
                  </span>
                </>
              )}
            </button>
          </div>
        )}

        <div className="mv-when">
          {item.at ? (
            <time dateTime={item.at}>{formatPeruStamp(item.at)}</time>
          ) : (
            <span>Sin fecha</span>
          )}
        </div>
      </article>
    </li>
  );
}

export default function PublicTransactions({ search }: { search: string }) {
  const filters = movementFilters(search);
  const tail = movementSuffix(filters);
  const apiParams = new URLSearchParams(tail.startsWith('?') ? tail.slice(1) : '');
  apiParams.set('pageSize', String(filters.pageSize));
  const result = usePublicQuery(
    '/api/public/transactions?' + apiParams.toString(),
    validMovements,
    45_000,
    true,
  );
  const { data } = result;
  const isUpdating = Boolean(result.pending && data);

  const [queryInput, setQueryInput] = useState(filters.q);
  const [prevQ, setPrevQ] = useState(filters.q);
  if (prevQ !== filters.q) {
    setPrevQ(filters.q);
    setQueryInput(filters.q);
  }

  const [dateOpen, setDateOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyNotice, setCopyNotice] = useState('');
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function handleCopyCode(rowId: string, code: string) {
    const ok = await copyText(code);
    if (!ok) return;
    setCopiedId(rowId);
    setCopyNotice(`Código ${code} copiado`);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId(null);
      setCopyNotice('');
    }, 2200);
  }

  const searchInputId = useId();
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

  useEffect(() => {
    document.title = 'Registro de movimientos · Alivía';
  }, []);

  const closeDatePopover = useDatePopoverFocus(dateOpen, setDateOpen, dateTriggerRef, dateWrapRef);
  const { sheet: mobileSheetRef, close: closeMobileSheet } = useMobileFilterFocus(
    mobileSheetOpen,
    setMobileSheetOpen,
    mobileTriggerRef,
  );

  function change(next: Partial<ReturnType<typeof movementFilters>>) {
    const nextSuffix = movementSuffix({ ...filters, page: 1, ...next });
    if (nextSuffix !== tail) navigate('/movimientos' + nextSuffix);
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = queryInput.trim();
    if (term === filters.q && filters.page === 1) {
      document.getElementById('mv-list')?.focus();
      return;
    }
    change({ q: term, page: 1 });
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

  const hasSearch = Boolean(filters.q);
  const hasDepartment = Boolean(filters.department);
  const hasDate = Boolean(filters.from || filters.to);
  const hasCustomSort = filters.sort !== 'recent';
  const hasCategory = filters.category !== 'all';
  const hasAnyFilter = hasSearch || hasDepartment || hasDate || hasCategory || hasCustomSort;
  const toolsCount = (hasDepartment ? 1 : 0) + (hasCustomSort ? 1 : 0) + (hasDate ? 1 : 0);
  const dateChip = formatDateRangeChip(filters.from, filters.to);
  const activePreset = detectDatePreset(filters.from, filters.to);

  const totalRows = data?.pagination.total ?? 0;
  const exceedsLimit = totalRows > 5000;
  const exceedsPdfLimit = totalRows > 1000;
  const buildExportUrl = (format: 'xlsx' | 'pdf' | 'csv') => {
    const params = new URLSearchParams({ format });
    if (filters.category !== 'all') params.set('category', filters.category);
    if (filters.department) params.set('department', filters.department);
    if (filters.q) params.set('q', filters.q);
    if (filters.sort !== 'recent') params.set('sort', filters.sort);
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    return `/api/public/transactions?${params}`;
  };
  const exportScopeSummary = `${hasAnyFilter ? 'Vista filtrada' : 'Todos los movimientos'} · ${num(totalRows)} ${totalRows === 1 ? 'registro' : 'registros'}`;

  return (
    <div className="rt-page">
      <a href="#main" className="skip-link">
        Ir al contenido
      </a>
      <header className="rt-header">
        <div className="rt-wrap rt-header-bar">
          <Link to="/" className="rt-brand" aria-label="Alivía · Inicio">
            <Wordmark />
          </Link>
          <nav aria-label="Navegación principal" className="rt-top-nav">
            <Link to="/" className="rt-nav-link">
              <Home size={16} aria-hidden="true" />
              <span>Inicio</span>
            </Link>
            <Link to="/rastrear" className="rt-nav-link">
              <ClipboardList size={16} aria-hidden="true" />
              <span>Solicitudes</span>
            </Link>
            <Link to="/movimientos" className="rt-nav-link" aria-current="page">
              <BookOpen size={16} aria-hidden="true" />
              <span>Movimientos</span>
            </Link>
          </nav>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <div className="rt-directory-shell">
          <section className="rt-wrap rt-intro mv-intro">
            <div className="mv-intro-copy">
              <h1>
                Registro de{' '}
                <span>
                  movimientos
                  <svg aria-hidden="true" viewBox="0 0 180 12" preserveAspectRatio="none">
                    <path d="M3 9 Q75 0 177 6" />
                  </svg>
                </span>
              </h1>
              <p className="rt-intro-text">
                Bitácora pública paso a paso. Copia un código ALV (solicitud) o ENV (envío) para
                buscarlo en Solicitudes.
              </p>
            </div>
            {!data || result.issue ? null : exceedsLimit ? (
              <p role="status" className="rt-message rt-warning">
                La exportación admite hasta 5.000 filas (1.000 en PDF). Filtra por fecha, producto o
                tipo para descargar el resultado completo.
              </p>
            ) : (
              <PublicExportMenu
                className="mv-export-btn"
                panelLabel="Exportar registro de movimientos"
                scopeSummary={exportScopeSummary}
                options={[
                  {
                    key: 'xlsx',
                    label: 'Excel (.xlsx)',
                    hint: 'Tabla formateada con filtros',
                    url: buildExportUrl('xlsx'),
                    fallbackFilename: 'alivia-movimientos.xlsx',
                    expectedMime:
                      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                  },
                  {
                    key: 'pdf',
                    label: 'PDF',
                    hint: 'Documento listo para imprimir o compartir',
                    url: buildExportUrl('pdf'),
                    fallbackFilename: 'alivia-movimientos.pdf',
                    expectedMime: 'application/pdf',
                    disabled: exceedsPdfLimit,
                    disabledReason: 'Máx. 1.000 filas en PDF; acota fechas o filtros',
                  },
                  {
                    key: 'csv',
                    label: 'CSV',
                    hint: 'Datos planos para análisis',
                    url: buildExportUrl('csv'),
                    fallbackFilename: 'alivia-movimientos.csv',
                    expectedMime: 'text/csv',
                  },
                ]}
              />
            )}
          </section>

          <div ref={desktopSentinelRef} className="rt-sticky-sentinel" aria-hidden="true" />
          <div className="rt-controls-outer">
            <div className="rt-wrap rt-controls-bar">
              <div className="rt-search-slot">
                <form
                  role="search"
                  aria-label="Buscar movimientos"
                  className="rt-search rt-search-compact"
                  onSubmit={onSearch}
                >
                  <label htmlFor={searchInputId} className="rt-sr-only">
                    Código, comunidad, zona o producto
                  </label>
                  <div className="rt-search-controls">
                    <div className="rt-search-field">
                      <Search aria-hidden="true" size={17} className="rt-search-icon" />
                      <input
                        ref={searchInputRef}
                        id={searchInputId}
                        name="term"
                        type="search"
                        value={queryInput}
                        maxLength={60}
                        placeholder="Código, comunidad o zona"
                        onChange={(event) => setQueryInput(event.target.value)}
                        autoComplete="off"
                      />
                    </div>
                    <button type="submit">
                      <span>Buscar</span>
                    </button>
                  </div>
                </form>
              </div>
              <div
                ref={mobileSentinelRef}
                className="rt-sticky-sentinel rt-mobile-sentinel"
                aria-hidden="true"
              />
              <div className="rt-stages-sticky">
                <fieldset className="rt-stages mv-categories">
                  <legend className="rt-sr-only">Filtrar por tipo de movimiento</legend>
                  {Object.entries(movementCategories).map(([id, label]) => (
                    <label key={id} className="rt-stage-option">
                      <input
                        type="radio"
                        name="mv-category"
                        value={id}
                        className="rt-sr-only"
                        checked={filters.category === id}
                        onChange={() => change({ category: id as MovementCategory })}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </fieldset>
              </div>
            </div>
          </div>

          <section aria-labelledby="mv-list" className="rt-wrap rt-directory">
            <div className="rt-list-head">
              <div className="rt-list-title">
                <h2 id="mv-list" tabIndex={-1}>
                  {hasSearch ? 'Resultados' : 'Movimientos'}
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
                    to="/movimientos"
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
                      aria-label="Filtrar movimientos por departamento"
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
                      aria-label="Ordenar movimientos por fecha"
                      value={filters.sort}
                      onChange={(event) => change({ sort: event.target.value as MovementSort })}
                    >
                      {Object.entries(movementSorts).map(([id, label]) => (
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
                      aria-label="Filtrar movimientos por fecha"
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
                            <button
                              type="button"
                              className="rt-sheet-done"
                              onClick={closeDatePopover}
                            >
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

            {result.pending && !data && (
              <p role="status" className="rt-message">
                Cargando movimientos…
              </p>
            )}
            {result.issue && (
              <div role="alert" className="rt-message rt-warning">
                <CircleAlert size={18} aria-hidden="true" className="rt-message-icon" />
                <div className="rt-message-body">
                  <p>
                    {result.issue === 'offline' && !data
                      ? 'Búsqueda pendiente de conexión.'
                      : notices[result.issue]}
                  </p>
                  {result.checked && (
                    <p className="rt-meta">
                      Última consulta exitosa: {formatPeruStamp(result.checked)} (hora de Perú).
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
            )}

            {data &&
              (data.items.length ? (
                <>
                  <div
                    className="rt-cases-table"
                    data-loading={isUpdating ? '' : undefined}
                    aria-busy={isUpdating || undefined}
                  >
                    <div className="mv-head" aria-hidden="true">
                      <span>Movimiento</span>
                      <span>Comunidad</span>
                      <span>Producto</span>
                      <span>Código</span>
                      <span className="mv-head-when">Fecha (Perú)</span>
                    </div>
                    <ul className="rt-list" aria-labelledby="mv-list">
                      {data.items.map((item) => (
                        <MovementItem
                          key={item.id}
                          item={item}
                          copied={copiedId === item.id}
                          onCopy={handleCopyCode}
                        />
                      ))}
                    </ul>
                    <p className="rt-sr-only" aria-live="polite">
                      {copyNotice}
                    </p>
                  </div>

                  {data.pagination.total > 12 && (
                    <PublicPagination
                      pagination={data.pagination}
                      itemLabel="movimientos"
                      pageSizes={[12, 24, 48]}
                      onPage={(page) => {
                        change({ page });
                        document.getElementById('mv-list')?.scrollIntoView?.();
                      }}
                      onPageSize={(pageSize) => change({ pageSize })}
                    />
                  )}
                  <p className="rt-legend">
                    Hora de Perú. Cada fila muestra un producto por movimiento. Por privacidad, no
                    se muestran motivos detallados de observaciones ni datos de organizaciones,
                    brigadas o puntos de acopio.
                  </p>
                </>
              ) : (
                <div role="status" className="rt-empty">
                  <p>
                    {hasAnyFilter
                      ? 'No hay movimientos con estos criterios. Prueba con otra comunidad, tipo o fecha.'
                      : 'Aún no hay movimientos públicos registrados.'}
                  </p>
                  {hasAnyFilter && (
                    <Link className="rt-clear-link" to="/movimientos" onClick={handleResetClick}>
                      Ver todos los movimientos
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
                      aria-label="Filtrar movimientos por departamento"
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
                    {Object.entries(movementSorts).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className="rt-sheet-chip"
                        aria-pressed={filters.sort === id}
                        onClick={() => change({ sort: id as MovementSort })}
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
                        navigate('/movimientos');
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
      </main>
    </div>
  );
}
