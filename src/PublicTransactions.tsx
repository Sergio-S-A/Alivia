import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, ClipboardList, Download, Search, ShieldCheck } from 'lucide-react';
import Wordmark from './landing/Wordmark';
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
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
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
  return parsed.toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function PublicTransactions({ search }: { search: string }) {
  const params = new URLSearchParams(search);
  const category = params.get('category') || 'all';
  const emergencyId = params.get('emergencyId') || '';
  const q = params.get('q') || '';
  const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);

  const [queryInput, setQueryInput] = useState(q);
  const [summary, setSummary] = useState<PublicSummary | null>(null);
  const [data, setData] = useState<TransactionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { setQueryInput(q); }, [q]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/public/summary', { signal: controller.signal })
      .then(res => res.ok ? res.json() : null)
      .then((res: PublicSummary | null) => { if (!controller.signal.aborted && res) setSummary(res); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const qs = new URLSearchParams();
    if (category && category !== 'all') qs.set('category', category);
    if (emergencyId) qs.set('emergencyId', emergencyId);
    if (q) qs.set('q', q);
    qs.set('page', String(page));
    qs.set('pageSize', '20');
    fetch(`/api/public/transactions?${qs}`, { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error('No se pudo cargar el registro de transacciones.');
        return res.json() as Promise<TransactionsResponse>;
      })
      .then(payload => { if (!controller.signal.aborted) setData(payload); })
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Error al consultar transacciones.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [category, emergencyId, q, page]);

  function updateQuery(next: { category?: string; emergencyId?: string; q?: string; page?: number }) {
    const qs = new URLSearchParams();
    const nextCat = next.category ?? category;
    const nextEm = next.emergencyId ?? emergencyId;
    const nextQ = next.q ?? q;
    const nextPage = next.page ?? 1;
    if (nextCat && nextCat !== 'all') qs.set('category', nextCat);
    if (nextEm) qs.set('emergencyId', nextEm);
    if (nextQ.trim()) qs.set('q', nextQ.trim());
    if (nextPage > 1) qs.set('page', String(nextPage));
    navigate(`/transacciones${qs.toString() ? `?${qs}` : ''}`);
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateQuery({ q: queryInput, page: 1 });
  }

  const csvQs = new URLSearchParams({ format: 'csv' });
  if (category && category !== 'all') csvQs.set('category', category);
  if (emergencyId) csvQs.set('emergencyId', emergencyId);
  if (q) csvQs.set('q', q);

  return <div className="pub-page">
    <div className="pub-shell">
      <header className="pub-topbar">
        <Link className="pub-topbar-brand" to="/" aria-label="Volver al inicio de Alivía"><Wordmark/></Link>
        <nav className="pub-nav" aria-label="Navegación pública">
          <Link className="pub-nav-link" to="/"><ArrowLeft size={16} aria-hidden="true"/>Inicio</Link>
          <Link className="pub-nav-link" to="/rastrear"><Search size={15} aria-hidden="true"/>Rastrear</Link>
          <Link className="pub-nav-link is-active" to="/transacciones" aria-current="page"><ClipboardList size={15} aria-hidden="true"/>Transacciones</Link>
        </nav>
      </header>

      <main id="main" tabIndex={-1} className="pub-shell">
        <section className="pub-hero">
          <h1>Registro público de transacciones</h1>
          <p>Historial abierto y auditable de ingresos, solicitudes, aportes, traslados, entregas confirmadas e incidencias.</p>
        </section>

        {summary && <section className="pub-kpis" aria-label="Indicadores operativos en vivo">
          <div className="pub-kpi">
            <strong>{summary.totals.requestsTotal}</strong>
            <span>Solicitudes</span>
            <small>{summary.totals.requestsOpen} en curso</small>
          </div>
          <div className="pub-kpi">
            <strong>{summary.totals.unitsCommitted}</strong>
            <span>Unidades aportadas</span>
            <small>de {summary.totals.unitsRequested} solicitadas</small>
          </div>
          <div className="pub-kpi">
            <strong>{summary.totals.deliveriesConfirmed}</strong>
            <span>Entregas confirmadas</span>
            <small>{summary.totals.unitsDelivered} unidades conformes</small>
          </div>
          <div className="pub-kpi">
            <strong>{summary.totals.transactionsTotal}</strong>
            <span>Movimientos auditados</span>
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
                {data?.facets.countsByCategory[cat.id] !== undefined && <span>({data.facets.countsByCategory[cat.id]})</span>}
              </button>)}
            </div>

            <form className="tx-search-row" onSubmit={onSearch}>
              <input
                type="search"
                value={queryInput}
                onChange={event => setQueryInput(event.target.value)}
                placeholder="Buscar código (SOL-001), comunidad, ONG o insumo…"
                aria-label="Buscar en transacciones"
              />
              {data && data.facets.emergencies.length > 0 && <select
                aria-label="Filtrar por emergencia"
                value={emergencyId}
                onChange={event => updateQuery({ emergencyId: event.target.value, page: 1 })}
              >
                <option value="">Todas las emergencias</option>
                {data.facets.emergencies.map(em => <option key={em.id} value={em.id}>{em.name}</option>)}
              </select>}
              <button type="submit" className="pub-mini-btn"><Search size={15} aria-hidden="true"/>Filtrar</button>
              <a className="pub-mini-btn" href={`/api/public/transactions?${csvQs}`} download="alivia-transacciones.csv">
                <Download size={15} aria-hidden="true"/>Descargar CSV
              </a>
            </form>
          </div>

          {loading && <p role="status" style={{ margin: 0, color: 'var(--muted)' }}>Cargando movimientos verificados…</p>}
          {error && <p role="alert" style={{ margin: 0, color: '#9a4a00', fontWeight: 600 }}>{error}</p>}

          {!loading && data && data.items.length === 0 && <p style={{ margin: 0, color: 'var(--muted)' }}>No hay movimientos registrados con los filtros seleccionados.</p>}

          {!loading && data && data.items.length > 0 && <>
            <ul className="tx-list">
              {data.items.map(tx => <li key={tx.id} className="tx-row">
                <div className="tx-row-top">
                  <div className="tx-row-badges">
                    <span className={`tx-cat cat-${tx.category}`}>{tx.categoryLabel}</span>
                    {tx.code && <span className="pub-code-pill">{tx.code}</span>}
                    {tx.hasDifference && <span className="pub-status-badge is-alert">Con observación</span>}
                  </div>
                  <time style={{ fontSize: '0.8rem', color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{formatDateTime(tx.at)}</time>
                </div>
                <div className="tx-row-route">
                  {tx.actionLabel}
                  {tx.origin && tx.destination && tx.origin !== tx.destination ? ` · ${tx.origin} → ${tx.destination}` : tx.origin ? ` · ${tx.origin}` : ''}
                </div>
                <p className="tx-row-summary">{tx.summary}</p>
                <div className="tx-row-foot">
                  <span>{tx.emergencyName ? `Emergencia: ${tx.emergencyName}` : 'Operación verificada'}{tx.units > 0 ? ` · ${tx.units} u.` : ''}</span>
                  {tx.trackCode && <Link className="tx-track-link" to={`/rastrear/${encodeURIComponent(tx.trackCode)}`}>
                    Rastrear {tx.trackCode}<ArrowRight size={14} aria-hidden="true"/>
                  </Link>}
                </div>
              </li>)}
            </ul>

            {data.pagination.totalPages > 1 && <nav className="pub-pagination" aria-label="Paginación de transacciones">
              <button
                type="button"
                className="pub-mini-btn"
                disabled={data.pagination.page <= 1}
                onClick={() => updateQuery({ page: data.pagination.page - 1 })}
              >Anterior</button>
              <span style={{ fontSize: '0.86rem', color: 'var(--muted)' }}>
                Página {data.pagination.page} de {data.pagination.totalPages} ({data.pagination.total} movimientos)
              </span>
              <button
                type="button"
                className="pub-mini-btn"
                disabled={data.pagination.page >= data.pagination.totalPages}
                onClick={() => updateQuery({ page: data.pagination.page + 1 })}
              >Siguiente</button>
            </nav>}
          </>}
        </section>

        <aside className="pub-privacy-note" aria-label="Aviso de privacidad pública">
          <ShieldCheck size={18} aria-hidden="true" style={{ flex: '0 0 auto', color: 'var(--primary-dark)' }}/>
          <span>Registro público sin datos personales (sin nombres de vecinos, teléfonos ni correos). Solo se muestran entidades, insumos, cantidades, fechas y estados auditados.</span>
        </aside>
      </main>
    </div>
  </div>;
}
