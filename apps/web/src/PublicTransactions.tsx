import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import Wordmark from './landing/Wordmark';
import PublicBottomNav from './PublicBottomNav';
import PublicPagination, { type PaginationInfo } from './PublicPagination';
import { Link, formatPlace, navigate } from './ui';
import './public-transparency.css';

interface TransactionRow {
  id: string;
  at: string;
  category: string;
  categoryLabel: string;
  type: string;
  actionLabel: string;
  code: string | null;
  trackCode: string | null;
  emergencyId: string | null;
  emergencyName: string | null;
  origin: string | null;
  destination: string | null;
  summary: string;
  units: number;
  status: string;
  hasDifference: boolean;
}

interface TransactionsResponse {
  items: TransactionRow[];
  filteredTotal: number;
  pagination: PaginationInfo;
  facets: {
    countsByCategory: Record<string, number>;
    emergencies: { id: string; name: string; state: string }[];
  };
}

interface PublicSummary {
  totals: {
    requestsTotal: number;
    requestsOpen: number;
    deliveriesConfirmed: number;
    unitsRequested: number;
    unitsCommitted: number;
    unitsDelivered: number;
    communitiesReached: number;
    transactionsTotal: number;
  };
}

const CATEGORIES: { id: string; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'solicitudes', label: 'Solicitudes' },
  { id: 'aportes', label: 'Aportes' },
  { id: 'traslados', label: 'Traslados' },
  { id: 'entregas', label: 'Entregas' },
  { id: 'ingresos', label: 'Ingresos' },
  { id: 'incidencias', label: 'Incidencias' },
];

function summarizeItems(raw: string, max = 3) {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= max) return parts.join(' · ');
  return `${parts.slice(0, max).join(' · ')} y ${parts.length - max} más`;
}

function formatDateTime(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const day = parsed.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
  const time = parsed.toLocaleTimeString('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${day} · ${time}`;
}

export default function PublicTransactions({ search }: { search: string }) {
  const params = new URLSearchParams(search);
  const category = params.get('category') || 'all';
  const q = params.get('q') || '';
  const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(10, Number.parseInt(params.get('pageSize') || '10', 10) || 10),
  );

  const [queryInput, setQueryInput] = useState(q);
  const [summary, setSummary] = useState<PublicSummary | null>(null);
  const [data, setData] = useState<TransactionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    setQueryInput(q);
  }, [q]);

  const loadAll = useCallback(
    async (silent = false) => {
      activeRequest.current?.abort();
      const controller = new AbortController();
      activeRequest.current = controller;
      if (!silent) {
        setLoading(true);
        setError('');
      }
      const qs = new URLSearchParams();
      if (category && category !== 'all') qs.set('category', category);
      if (q) qs.set('q', q);
      qs.set('page', String(page));
      qs.set('pageSize', String(pageSize));
      try {
        const [summaryRes, txRes] = await Promise.all([
          fetch('/api/public/summary', { signal: controller.signal }),
          fetch(`/api/public/transactions?${qs}`, { signal: controller.signal }),
        ]);
        if (controller.signal.aborted) return;
        if (summaryRes.ok) {
          const summaryPayload = (await summaryRes.json()) as PublicSummary;
          if (!controller.signal.aborted) setSummary(summaryPayload);
        }
        if (!txRes.ok) throw new Error('No se pudo cargar el registro de movimientos.');
        const txPayload = (await txRes.json()) as TransactionsResponse;
        if (!controller.signal.aborted) {
          setData(txPayload);
          setError('');
        }
      } catch (err) {
        if (!controller.signal.aborted && !silent) {
          setError(err instanceof Error ? err.message : 'Error al consultar movimientos.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [category, q, page, pageSize],
  );

  useEffect(() => {
    let lastRefreshAt = Date.now();
    const triggerRefresh = (force = false) => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      if (!force && Date.now() - lastRefreshAt < 10_000) return;
      lastRefreshAt = Date.now();
      void loadAll(true);
    };
    void loadAll(false);
    const timer = window.setInterval(() => {
      triggerRefresh(true);
    }, 45_000);
    const onVisible = () => triggerRefresh(false);
    const onOnline = () => triggerRefresh(true);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      activeRequest.current?.abort();
    };
  }, [loadAll]);

  function updateQuery(next: { category?: string; q?: string; page?: number; pageSize?: number }) {
    const qs = new URLSearchParams();
    const nextCat = next.category ?? category;
    const nextQ = next.q ?? q;
    const nextPage = next.page ?? 1;
    const nextSize = next.pageSize ?? pageSize;
    if (nextCat && nextCat !== 'all') qs.set('category', nextCat);
    if (nextQ.trim()) qs.set('q', nextQ.trim());
    if (nextPage > 1) qs.set('page', String(nextPage));
    if (nextSize !== 10) qs.set('pageSize', String(nextSize));
    navigate(`/transacciones${qs.toString() ? `?${qs}` : ''}`);
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateQuery({ q: queryInput, page: 1 });
  }

  const csvQs = new URLSearchParams({ format: 'csv' });
  if (category && category !== 'all') csvQs.set('category', category);
  if (q) csvQs.set('q', q);

  const visibleCategories = data
    ? CATEGORIES.filter(
        (cat) =>
          cat.id === 'all' ||
          category === cat.id ||
          (data.facets.countsByCategory[cat.id] ?? 0) > 0,
      )
    : [];

  return (
    <div className="pub-page">
      <div className="pub-header-bar">
        <header className="pub-topbar">
          <Link className="pub-topbar-brand" to="/" aria-label="Volver al inicio de Alivía">
            <Wordmark />
          </Link>
          <nav className="pub-nav" aria-label="Navegación pública">
            <Link className="pub-nav-link" to="/">
              Inicio
            </Link>
            <Link className="pub-nav-link" to="/rastrear">
              Rastrear
            </Link>
            <Link className="pub-nav-link is-active" to="/transacciones" aria-current="page">
              Transacciones
            </Link>
          </nav>
        </header>
      </div>

      <main id="main" tabIndex={-1} className="pub-shell">
        <section className="pub-tx-header">
          <div className="pub-tx-title-row">
            <div>
              <h1>Movimientos</h1>
              <span className="tx-live-bar" role="status" aria-live="polite">
                <span className="tx-live-dot" aria-hidden="true" />
                En vivo
              </span>
            </div>
            <a
              className="pub-mini-btn"
              href={`/api/public/transactions?${csvQs}`}
              download="alivia-transacciones.csv"
            >
              Exportar CSV
            </a>
          </div>

          <dl className="pub-summary-strip" aria-label="Resumen general">
            <div>
              <dd>{summary ? summary.totals.requestsTotal.toLocaleString('es-PE') : '—'}</dd>
              <dt>Solicitudes</dt>
            </div>
            <div>
              <dd>{summary ? summary.totals.unitsCommitted.toLocaleString('es-PE') : '—'}</dd>
              <dt>Unidades en curso</dt>
            </div>
            <div>
              <dd>{summary ? summary.totals.deliveriesConfirmed.toLocaleString('es-PE') : '—'}</dd>
              <dt>Entregas confirmadas</dt>
            </div>
          </dl>
        </section>

        <section className="pub-section" aria-label="Listado de movimientos">
          <div className="tx-controls">
            {visibleCategories.length > 1 && (
              <div className="tx-filter-pills" role="group" aria-label="Filtrar por tipo">
                {visibleCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`tx-pill${category === cat.id ? ' is-active' : ''}`}
                    onClick={() => updateQuery({ category: cat.id, page: 1 })}
                  >
                    {cat.label}
                    {data?.facets.countsByCategory[cat.id] !== undefined && (
                      <span>({data.facets.countsByCategory[cat.id].toLocaleString('es-PE')})</span>
                    )}
                  </button>
                ))}
              </div>
            )}

            <form className="pub-search-compact" onSubmit={onSearch}>
              <Search size={16} className="pub-search-icon" aria-hidden="true" />
              <input
                type="search"
                value={queryInput}
                onChange={(event) => setQueryInput(event.target.value)}
                placeholder="Filtrar por zona, producto o código…"
                aria-label="Buscar en movimientos"
              />
              <button type="submit">Filtrar</button>
            </form>
          </div>

          {loading && (
            <p role="status" className="pub-muted">
              Cargando movimientos…
            </p>
          )}
          {error && (
            <p role="alert" className="pub-diff-note">
              {error}
            </p>
          )}

          {!loading && data && data.items.length === 0 && (
            <p className="pub-muted">No hay movimientos con estos filtros.</p>
          )}

          {!loading && data && data.items.length > 0 && (
            <>
              <ul className="tx-list">
                {data.items.map((tx) => {
                  const origin = formatPlace(tx.origin);
                  const destination = formatPlace(tx.destination);
                  const place =
                    origin && destination && origin !== destination
                      ? `${origin} → ${destination}`
                      : origin || destination;
                  return (
                    <li key={tx.id} className={`tx-row cat-${tx.category}`}>
                      <div className="tx-row-badges">
                        <span className={`tx-cat cat-${tx.category}`}>{tx.categoryLabel}</span>
                        {tx.hasDifference && (
                          <span className="pub-status-badge is-alert">Con observación</span>
                        )}
                      </div>
                      <div className="tx-row-main">
                        <div className="tx-row-route">
                          {tx.actionLabel}
                          {place ? ` · ${place}` : ''}
                        </div>
                        <p className="tx-row-summary">{summarizeItems(tx.summary, 3)}</p>
                      </div>
                      <span className="tx-row-units">
                        {tx.units > 0 ? `${tx.units.toLocaleString('es-PE')} u.` : ''}
                      </span>
                      <time className="tx-row-time">{formatDateTime(tx.at)}</time>
                      <div className="tx-row-action">
                        {tx.trackCode && (
                          <Link
                            className="tx-track-link"
                            to={`/rastrear/${encodeURIComponent(tx.trackCode)}`}
                          >
                            Ver seguimiento
                            <ArrowRight size={13} aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              <PublicPagination
                pagination={data.pagination}
                itemLabel="movimientos"
                pageSizes={[10, 25, 50]}
                onPage={(nextPage) => updateQuery({ page: nextPage })}
                onPageSize={(nextSize) => updateQuery({ pageSize: nextSize, page: 1 })}
              />
            </>
          )}
        </section>

        <p className="pub-footnote">
          Registro público sin datos personales ni direcciones de almacenes.
        </p>
      </main>
      <PublicBottomNav active="transactions" />
    </div>
  );
}
