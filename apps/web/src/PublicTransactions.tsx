import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  CircleAlert,
  ClipboardList,
  Download,
  Home,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import Wordmark from './landing/Wordmark';
import PublicPagination from './PublicPagination';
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

function summarizeItems(raw: string, max = 3) {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= max) return parts.join(' · ');
  return `${parts.slice(0, max).join(' · ')} · +${parts.length - max} más`;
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

function MovementItem({ item }: { item: MovementRow }) {
  const community = item.communityName?.trim() || '';
  const district = formatPlace(item.communeName || item.destination || item.origin || '');
  const province = formatPlace(item.provinceName);
  const department = formatPlace(item.departmentName);
  const territory = territoryLine(district, province, department, Boolean(community));
  const placeTitle = community || (district ? 'Distrito de ' + district : 'Comunidad');
  const isAlert = item.category === 'incidencias' || item.hasDifference;
  const detailText = summarizeItems(item.summary, 3);

  return (
    <li className="tx-row">
      <article className="mv-entry">
        <div className="mv-what">
          <div className="mv-head-row">
            <span className="mv-cat" data-cat={item.category} data-alert={isAlert ? '' : undefined}>
              {item.categoryLabel}
            </span>
            <h3>{item.actionLabel}</h3>
          </div>
          <div className="mv-place">
            <span className="mv-community">{placeTitle}</span>
            {territory && <span className="rt-meta">{territory}</span>}
          </div>
        </div>

        <div className="mv-detail">
          <p className="mv-summary" data-alert={item.hasDifference ? '' : undefined}>
            {detailText}
          </p>
          {item.code && (
            <code className="mv-code" title={item.code}>
              {shortCode(item.code)}
            </code>
          )}
        </div>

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

  const searchInputId = useId();
  const datePopoverId = useId();
  const mobileSheetId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const desktopSentinelRef = useRef<HTMLDivElement>(null);
  const mobileSentinelRef = useRef<HTMLDivElement>(null);
  const dateWrapRef = useRef<HTMLDivElement>(null);
  const dateTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const desktopStuck = useSentinelStuck(desktopSentinelRef);
  const mobileStuck = useSentinelStuck(mobileSentinelRef);

  useEffect(() => {
    document.title = 'Registro de movimientos · Alivía';
  }, []);

  useEffect(() => {
    if (!dateOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!dateWrapRef.current?.contains(event.target as Node)) setDateOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setDateOpen(false);
        dateTriggerRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [dateOpen]);

  useEffect(() => {
    if (!mobileSheetOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMobileSheetOpen(false);
        mobileTriggerRef.current?.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileSheetOpen]);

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
    if (closePopover) setDateOpen(false);
  }

  function handleResetClick() {
    setDateOpen(false);
    setMobileSheetOpen(false);
  }

  const hasSearch = Boolean(filters.q);
  const hasDate = Boolean(filters.from || filters.to);
  const hasCustomSort = filters.sort !== 'recent';
  const hasCategory = filters.category !== 'all';
  const hasAnyFilter = hasSearch || hasDate || hasCategory || hasCustomSort;
  const toolsCount = (hasCustomSort ? 1 : 0) + (hasDate ? 1 : 0);
  const dateChip = formatDateRangeChip(filters.from, filters.to);
  const activePreset = detectDatePreset(filters.from, filters.to);

  const csvParams = new URLSearchParams({ format: 'csv' });
  if (filters.category !== 'all') csvParams.set('category', filters.category);
  if (filters.q) csvParams.set('q', filters.q);
  if (filters.sort !== 'recent') csvParams.set('sort', filters.sort);
  if (filters.from) csvParams.set('from', filters.from);
  if (filters.to) csvParams.set('to', filters.to);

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
                Bitácora pública de solicitudes, reservas, traslados y entregas confirmadas.
              </p>
            </div>
            <a
              className="rt-utility-btn mv-export-btn"
              href={`/api/public/transactions?${csvParams}`}
              download="alivia-movimientos.csv"
              aria-label="Exportar CSV"
            >
              <Download size={16} aria-hidden="true" />
              <span className="mv-export-full">Exportar CSV</span>
              <span className="mv-export-short" aria-hidden="true">
                CSV
              </span>
            </a>
          </section>

          <div ref={desktopSentinelRef} className="rt-sticky-sentinel" aria-hidden="true" />
          <div className={desktopStuck ? 'rt-controls-outer is-stuck' : 'rt-controls-outer'}>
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
              <div className={mobileStuck ? 'rt-stages-sticky is-stuck' : 'rt-stages-sticky'}>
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
                              onClick={() => setDateOpen(false)}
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
              (data.items.length ? (
                <>
                  <div
                    className="rt-cases-table"
                    data-loading={isUpdating ? '' : undefined}
                    aria-busy={isUpdating || undefined}
                  >
                    <div className="mv-head" aria-hidden="true">
                      <span>Movimiento y comunidad</span>
                      <span>Detalle</span>
                      <span className="mv-head-when">Fecha (Perú)</span>
                    </div>
                    <ul className="rt-list" aria-labelledby="mv-list">
                      {data.items.map((item) => (
                        <MovementItem key={item.id} item={item} />
                      ))}
                    </ul>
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
                    Hora de Perú. Por privacidad, no se muestran motivos detallados de observaciones
                    ni datos de organizaciones, brigadas o puntos de acopio.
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
                  setMobileSheetOpen(false);
                  mobileTriggerRef.current?.focus();
                }
              }}
            >
              <div
                id={mobileSheetId}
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
                    onClick={() => {
                      setMobileSheetOpen(false);
                      mobileTriggerRef.current?.focus();
                    }}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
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
                        handleResetClick();
                        navigate('/movimientos');
                      }}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Limpiar todo</span>
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    className="rt-sheet-done"
                    onClick={() => {
                      setMobileSheetOpen(false);
                      mobileTriggerRef.current?.focus();
                    }}
                  >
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
