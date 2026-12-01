import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Activity, ArrowRight, CheckCircle2, ClipboardList, Download, HandHeart, HelpCircle, Home, PackageOpen, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import Wordmark from './landing/Wordmark';
import PublicBottomNav from './PublicBottomNav';
import PublicPagination, { type PaginationInfo } from './PublicPagination';
import { Link, navigate } from './ui';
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
  { id: 'ingresos', label: 'Ingresos' },
  { id: 'solicitudes', label: 'Solicitudes' },
  { id: 'aportes', label: 'Aportes ONG' },
  { id: 'traslados', label: 'Traslados' },
  { id: 'entregas', label: 'Entregas' },
  { id: 'incidencias', label: 'Incidencias' },
];

function formatDateTime(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const day = parsed.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
  const time = parsed.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${day} · ${time}`;
}

export default function PublicTransactions({ search }: { search: string }) {
  const params = new URLSearchParams(search);
  const category = params.get('category') || 'all';
  const q = params.get('q') || '';
  const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(10, Number.parseInt(params.get('pageSize') || '10', 10) || 10));

  const [queryInput, setQueryInput] = useState(q);
  const [summary, setSummary] = useState<PublicSummary | null>(null);
  const [data, setData] = useState<TransactionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [error, setError] = useState('');
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => { setQueryInput(q); }, [q]);

  const loadAll = useCallback(async (silent = false) => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    if (silent) setRefreshing(true);
    else {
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
        fetch('/api/public/summary', { signal: controller.signal, cache: 'no-store' }),
        fetch(`/api/public/transactions?${qs}`, { signal: controller.signal, cache: 'no-store' }),
      ]);
      if (controller.signal.aborted) return;
      if (summaryRes.ok) {
        const summaryPayload = (await summaryRes.json()) as PublicSummary;
        if (!controller.signal.aborted) setSummary(summaryPayload);
      }
      if (!txRes.ok) throw new Error('No se pudo cargar el registro de transacciones.');
      const txPayload = (await txRes.json()) as TransactionsResponse;
      if (!controller.signal.aborted) {
        setData(txPayload);
        setUpdatedAt(new Date());
        setError('');
      }
    } catch (err) {
      if (!controller.signal.aborted && !silent) {
        setError(err instanceof Error ? err.message : 'Error al consultar transacciones.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [category, q, page, pageSize]);

  useEffect(() => {
    void loadAll(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void loadAll(true);
      }
    }, 12_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void loadAll(true);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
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

  const coveragePct = summary && summary.totals.unitsRequested > 0
    ? Math.min(100, Math.round((summary.totals.unitsCommitted / summary.totals.unitsRequested) * 100))
    : 0;

  return <div className="pub-page">
    <div className="pub-header-bar">
      <header className="pub-topbar">
        <Link className="pub-topbar-brand" to="/" aria-label="Volver al inicio de Alivía"><Wordmark/></Link>
        <span className="pub-mobile-badge"><ShieldCheck size={13} aria-hidden="true"/>Registro abierto</span>
        <nav className="pub-nav" aria-label="Navegación pública">
          <Link className="pub-nav-link" to="/"><Home size={14} aria-hidden="true"/>Inicio</Link>
          <Link className="pub-nav-link" to="/rastrear"><Search size={14} aria-hidden="true"/>Rastrear</Link>
          <Link className="pub-nav-link is-active" to="/transacciones" aria-current="page"><ClipboardList size={14} aria-hidden="true"/>Transacciones</Link>
        </nav>
      </header>
    </div>

    <main id="main" tabIndex={-1} className="pub-shell">
      <section className="pub-hero">
        <span className="pub-hero-eyebrow"><ShieldCheck size={14} aria-hidden="true"/>Transparencia abierta</span>
        <h1>Registro público de transacciones</h1>
        <p>Cada ingreso, pedido comunitario, aporte de ONG, traslado y entrega confirmada en un solo lugar, sin cuenta.</p>
        <details className="pub-guide">
          <summary><HelpCircle size={15} aria-hidden="true"/>¿Cómo leer este registro abierto?</summary>
          <ul>
            <li><strong>Filtra por tipo:</strong> revisa solo entregas confirmadas, traslados, pedidos o incidencias.</li>
            <li><strong>Sigue un caso:</strong> pulsa «Rastrear ALV-…» en cualquier fila para ver sus 5 pasos de avance.</li>
            <li><strong>Descarga CSV:</strong> exporta la lista filtrada para auditoría ciudadana o reportes en Excel.</li>
          </ul>
        </details>
      </section>

      {summary && <section className="pub-kpis" aria-label="Indicadores operativos en vivo">
        <div className="pub-kpi tone-slate">
          <div className="pub-kpi-top"><span>Solicitudes</span><PackageOpen size={15} aria-hidden="true"/></div>
          <strong>{summary.totals.requestsTotal.toLocaleString('es-PE')}</strong>
          <small>{summary.totals.requestsOpen.toLocaleString('es-PE')} en curso</small>
        </div>
        <div className="pub-kpi tone-teal">
          <div className="pub-kpi-top"><span>Ayuda comprometida</span><HandHeart size={15} aria-hidden="true"/></div>
          <strong>{summary.totals.unitsCommitted.toLocaleString('es-PE')}</strong>
          <div className="pub-mini-bar"><span style={{ width: `${coveragePct}%` }}/></div>
          <small>{coveragePct}% de {summary.totals.unitsRequested.toLocaleString('es-PE')} solicitadas</small>
        </div>
        <div className="pub-kpi tone-green">
          <div className="pub-kpi-top"><span>Entregas confirmadas</span><CheckCircle2 size={15} aria-hidden="true"/></div>
          <strong>{summary.totals.deliveriesConfirmed.toLocaleString('es-PE')}</strong>
          <small>{summary.totals.unitsDelivered.toLocaleString('es-PE')} u. conformes</small>
        </div>
        <div className="pub-kpi tone-blue">
          <div className="pub-kpi-top"><span>Movimientos</span><Activity size={15} aria-hidden="true"/></div>
          <strong>{summary.totals.transactionsTotal.toLocaleString('es-PE')}</strong>
          <small>{summary.totals.communitiesReached} comunidades</small>
        </div>
      </section>}

      <section className="pub-section" aria-label="Filtros y listado de transacciones">
        <div className="tx-controls">
          <div className="tx-filter-pills" role="group" aria-label="Filtrar por tipo de movimiento">
            {CATEGORIES.map(cat => <button
              key={cat.id}
              type="button"
              className={`tx-pill${category === cat.id ? ' is-active' : ''}`}
              onClick={() => updateQuery({ category: cat.id, page: 1 })}
            >
              {cat.label}
              {data?.facets.countsByCategory[cat.id] !== undefined && <span>({data.facets.countsByCategory[cat.id].toLocaleString('es-PE')})</span>}
            </button>)}
          </div>

          <form className="tx-search-row" onSubmit={onSearch}>
            <input
              type="search"
              value={queryInput}
              onChange={event => setQueryInput(event.target.value)}
              placeholder="Buscar código ALV-…, comunidad, ONG o insumo…"
              aria-label="Buscar en transacciones"
            />
            <button type="submit" className="pub-mini-btn is-primary"><Search size={14} aria-hidden="true"/>Filtrar</button>
            <button
              type="button"
              className="pub-mini-btn"
              disabled={refreshing}
              onClick={() => void loadAll(true)}
              aria-label="Actualizar transacciones"
            >
              <RefreshCw size={14} className={refreshing ? 'spin' : undefined} aria-hidden="true"/>
              {refreshing ? 'Actualizando…' : 'Actualizar'}
            </button>
            <a className="pub-mini-btn" href={`/api/public/transactions?${csvQs}`} download="alivia-transacciones.csv">
              <Download size={14} aria-hidden="true"/>CSV
            </a>
          </form>
          <div className="tx-live-bar" role="status" aria-live="polite">
            <span className="tx-live-dot" aria-hidden="true" />
            <span>
              En vivo{updatedAt ? ` · ${updatedAt.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}` : ''}
            </span>
          </div>
        </div>

        {loading && <p role="status" style={{ margin: 0, color: 'var(--muted)' }}>Cargando movimientos verificados…</p>}
        {error && <p role="alert" style={{ margin: 0, color: '#9a4a00', fontWeight: 600 }}>{error}</p>}

        {!loading && data && data.items.length === 0 && <p style={{ margin: 0, color: 'var(--muted)' }}>No hay movimientos registrados con los filtros seleccionados.</p>}

        {!loading && data && data.items.length > 0 && <>
          <ul className="tx-list">
            {data.items.map(tx => <li key={tx.id} className={`tx-row cat-${tx.category}`}>
              <div className="tx-row-top">
                <div className="tx-row-badges">
                  <span className={`tx-cat cat-${tx.category}`}>{tx.categoryLabel}</span>
                  {tx.code && <span className="pub-code-pill">{tx.code}</span>}
                  {tx.hasDifference && <span className="pub-status-badge is-alert">Con observación</span>}
                </div>
                <time style={{ fontSize: '0.78rem', color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{formatDateTime(tx.at)}</time>
              </div>
              <div className="tx-row-route">
                {tx.actionLabel}
                {tx.origin && tx.destination && tx.origin !== tx.destination ? ` · ${tx.origin} → ${tx.destination}` : tx.origin ? ` · ${tx.origin}` : ''}
              </div>
              <p className="tx-row-summary">{tx.summary}</p>
              <div className="tx-row-foot">
                <span>Operación verificada{tx.units > 0 ? ` · ${tx.units.toLocaleString('es-PE')} u.` : ''}</span>
                {tx.trackCode && <Link className="tx-track-link" to={`/rastrear/${encodeURIComponent(tx.trackCode)}`}>
                  Rastrear {tx.trackCode}<ArrowRight size={13} aria-hidden="true"/>
                </Link>}
              </div>
            </li>)}
          </ul>

          <PublicPagination
            pagination={data.pagination}
            itemLabel="movimientos"
            pageSizes={[10, 25, 50]}
            onPage={nextPage => updateQuery({ page: nextPage })}
            onPageSize={nextSize => updateQuery({ pageSize: nextSize, page: 1 })}
          />
        </>}
      </section>

      <aside className="pub-privacy-note" aria-label="Aviso de privacidad y seguridad pública">
        <ShieldCheck size={18} aria-hidden="true" style={{ flex: '0 0 auto', color: 'var(--primary-dark)' }}/>
        <span>Registro público protegido: usa códigos verificables no secuenciales y omite datos personales y ubicaciones de almacenes privados.</span>
      </aside>
    </main>
    <PublicBottomNav active="transactions" />
  </div>;
}
