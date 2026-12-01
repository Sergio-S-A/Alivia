import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowRight, Check, ClipboardList, Copy, FileCheck2, HelpCircle, Home, Search, Share2, ShieldCheck, Truck } from 'lucide-react';
import Wordmark from './landing/Wordmark';
import PublicBottomNav from './PublicBottomNav';
import PublicPagination, { type PaginationInfo } from './PublicPagination';
import { Link, navigate } from './ui';
import './public-transparency.css';

interface SummaryCase {
  code: string;
  dispatchCodes: string[];
  communeName: string;
  zone: string;
  emergencyName: string | null;
  stage: number;
  stageLabel: string;
  progressPercent: number;
  state: string;
  updatedAt: string | null;
  itemsSummary: string;
  unitsRequested: number;
  unitsCommitted: number;
  unitsDelivered: number;
}

interface CasesResponse {
  items: SummaryCase[];
  pagination: PaginationInfo;
  facets: {
    countsByStage: Record<string, number>;
    emergencies: { id: string; name: string; state: string }[];
  };
}

interface TrackStep {
  step: number;
  key: string;
  title: string;
  status: 'done' | 'current' | 'pending' | 'alert';
  at: string | null;
  detail: string;
}

interface TrackItem {
  productId: string;
  name: string;
  unit: string;
  requested: number;
  committed: number;
  withdrawn: number;
  confirmed: number;
  differences: number;
  pending: number;
}

interface TrackDispatch {
  code: string;
  state: string;
  stateLabel: string;
  ngoName: string;
  brigadeName: string;
  acceptedAt: string | null;
  withdrawnAt: string | null;
  arrivedAt: string | null;
  confirmedAt: string | null;
  hasEvidence: boolean;
  incidentsCount: number;
  lines: { productId: string; name: string; unit: string; quantity: number }[];
}

interface TrackData {
  matchedBy: 'request' | 'dispatch';
  queriedCode: string;
  focusedDispatchCode: string | null;
  code: string;
  communeName: string;
  zone: string;
  emergencyName: string | null;
  stage: number;
  stageLabel: string;
  progressPercent: number;
  state: string;
  createdAt: string | null;
  updatedAt: string | null;
  unitsRequested: number;
  unitsCommitted: number;
  unitsWithdrawn: number;
  unitsDelivered: number;
  steps: TrackStep[];
  items: TrackItem[];
  dispatches: TrackDispatch[];
}

const CASE_STAGES: { id: string; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'open', label: 'Abiertas' },
  { id: 'transit', label: 'En traslado' },
  { id: 'delivered', label: 'Entregadas' },
];

function formatDateTime(value: string | null) {
  if (!value) return 'Pendiente';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const day = parsed.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
  const time = parsed.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${day} · ${time}`;
}

function statusClass(state: string) {
  if (['ENTREGADA', 'CONFORME'].includes(state)) return 'pub-status-badge';
  if (['INTERRUMPIDO', 'CON_OBSERVACIONES', 'RETIRO_IMPOSIBLE'].includes(state)) return 'pub-status-badge is-alert';
  if (['PRESENTADA'].includes(state)) return 'pub-status-badge is-waiting';
  return 'pub-status-badge is-progress';
}

export default function PublicTracking({ code, search }: { code?: string; search: string }) {
  const params = new URLSearchParams(search);
  const queryCode = code || params.get('codigo') || '';
  const stageFilter = params.get('stage') || 'all';
  const listQuery = params.get('q') || '';
  const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
  const pageSize = Math.min(48, Math.max(12, Number.parseInt(params.get('pageSize') || '12', 10) || 12));

  const [input, setInput] = useState(queryCode);
  const [listSearch, setListSearch] = useState(listQuery);
  const [casesData, setCasesData] = useState<CasesResponse | null>(null);
  const [tracking, setTracking] = useState<TrackData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [itemFilter, setItemFilter] = useState<'all' | 'pending' | 'complete'>('all');
  const [itemQuery, setItemQuery] = useState('');
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setInput(queryCode);
    setCopied(false);
    setItemFilter('all');
    setItemQuery('');
    setOpenItems({});
  }, [queryCode]);

  useEffect(() => { setListSearch(listQuery); }, [listQuery]);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (stageFilter && stageFilter !== 'all') qs.set('stage', stageFilter);
    if (listQuery) qs.set('q', listQuery);
    fetch(`/api/public/cases?${qs}`, { signal: controller.signal })
      .then(res => res.ok ? res.json() : Promise.reject(new Error('No se pudo cargar el listado público.')))
      .then((data: CasesResponse) => { if (!controller.signal.aborted) setCasesData(data); })
      .catch(() => {});
    return () => controller.abort();
  }, [stageFilter, listQuery, page, pageSize]);

  useEffect(() => {
    if (!queryCode.trim()) {
      setTracking(null);
      setError('');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    fetch(`/api/public/track/${encodeURIComponent(queryCode.trim().toUpperCase())}`, { signal: controller.signal })
      .then(async res => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'No encontramos una solicitud o entrega con ese código verificable.');
        return body as TrackData;
      })
      .then(data => {
        if (!controller.signal.aborted) setTracking(data);
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setTracking(null);
          setError(err instanceof Error ? err.message : 'No pudimos consultar este código.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [queryCode]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = input.trim().toUpperCase();
    if (!cleaned) { navigate('/rastrear'); return; }
    navigate(`/rastrear/${encodeURIComponent(cleaned)}`);
  }

  function updateDirectory(next: { stage?: string; q?: string; page?: number; pageSize?: number }) {
    const qs = new URLSearchParams();
    const nextStage = next.stage ?? stageFilter;
    const nextQ = next.q ?? listQuery;
    const nextPage = next.page ?? 1;
    const nextSize = next.pageSize ?? pageSize;
    if (nextStage && nextStage !== 'all') qs.set('stage', nextStage);
    if (nextQ.trim()) qs.set('q', nextQ.trim());
    if (nextPage > 1) qs.set('page', String(nextPage));
    if (nextSize !== 12) qs.set('pageSize', String(nextSize));
    const basePath = code ? `/rastrear/${encodeURIComponent(code)}` : '/rastrear';
    navigate(`${basePath}${qs.toString() ? `?${qs}` : ''}`);
  }

  async function copyLink() {
    if (!tracking) return;
    const shareUrl = `${window.location.origin}/rastrear/${encodeURIComponent(tracking.code)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
    }
  }

  const shareUrl = tracking ? `${window.location.origin}/rastrear/${encodeURIComponent(tracking.code)}` : '';
  const whatsappHref = tracking
    ? `https://wa.me/?text=${encodeURIComponent(`Seguimiento de ayuda en Alivía (${tracking.code} · ${tracking.communeName}): ${tracking.stageLabel}. Consulta en vivo: ${shareUrl}`)}`
    : '';
  const featuredTone = tracking
    ? ['ENTREGADA', 'CONFORME'].includes(tracking.state) ? ' tone-delivered'
      : ['INTERRUMPIDO', 'CON_OBSERVACIONES'].includes(tracking.state) ? ' tone-alert' : ''
    : '';

  return <div className="pub-page">
    <div className="pub-header-bar">
      <header className="pub-topbar">
        <Link className="pub-topbar-brand" to="/" aria-label="Volver al inicio de Alivía"><Wordmark/></Link>
        <span className="pub-mobile-badge"><ShieldCheck size={13} aria-hidden="true"/>Consulta abierta</span>
        <nav className="pub-nav" aria-label="Navegación pública">
          <Link className="pub-nav-link" to="/"><Home size={14} aria-hidden="true"/>Inicio</Link>
          <Link className="pub-nav-link is-active" to="/rastrear" aria-current="page"><Search size={14} aria-hidden="true"/>Rastrear</Link>
          <Link className="pub-nav-link" to="/transacciones"><ClipboardList size={14} aria-hidden="true"/>Transacciones</Link>
        </nav>
      </header>
    </div>

    <main id="main" tabIndex={-1} className="pub-shell">
      <section className={`pub-hero${tracking ? ' is-compact' : ''}`}>
        {!tracking && <>
          <span className="pub-hero-eyebrow"><ShieldCheck size={14} aria-hidden="true"/>Seguimiento público verificado</span>
          <h1>Rastrear ayuda humanitaria</h1>
          <p>Escribe el código de una solicitud o envío para ver su avance real paso a paso, sin crear cuenta.</p>
        </>}
        <form className="pub-search" onSubmit={onSubmit} role="search" aria-label="Buscar por código de seguimiento">
          <input
            type="text"
            value={input}
            onChange={event => setInput(event.target.value)}
            placeholder="Ej. ALV-7K9M2P o ENV-4R8W3N"
            aria-label="Código verificable de solicitud o envío"
            autoCapitalize="characters"
          />
          <button type="submit"><Search size={17} aria-hidden="true"/>Buscar</button>
        </form>
        {!tracking && <details className="pub-guide">
          <summary><HelpCircle size={15} aria-hidden="true"/>¿Primera vez aquí? Cómo leer este seguimiento</summary>
          <ul>
            <li><strong>Código ALV-:</strong> identifica una solicitud comunitaria.</li>
            <li><strong>Etapas 1 a 5:</strong> van desde que la comunidad pide ayuda hasta que confirma la entrega recibida.</li>
            <li><strong>Sin código a la mano:</strong> elige cualquier solicitud activa en la lista de abajo para ver su avance.</li>
          </ul>
        </details>}
      </section>

      {loading && <section className="pub-section" role="status"><p style={{ margin: 0 }}>Consultando estado verificado de <strong>{queryCode.toUpperCase()}</strong>…</p></section>}

      {error && <section className="pub-section is-featured tone-alert" role="alert">
        <div className="pub-code-row"><AlertTriangle size={18} aria-hidden="true"/><strong>{error}</strong></div>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.88rem' }}>Los códigos públicos empiezan por <code>ALV-</code> o <code>ENV-</code>. También puedes seleccionar una solicitud activa en el directorio de abajo.</p>
      </section>}

      {tracking && <>
        <section className={`pub-section is-featured${featuredTone}`} aria-label="Resumen del caso rastreado">
          <div className="pub-case-header">
            <div style={{ display: 'grid', gap: '0.35rem' }}>
              <div className="pub-code-row">
                <span className="pub-code-pill">{tracking.code}</span>
                {tracking.focusedDispatchCode && <span className="pub-code-pill"><Truck size={13} aria-hidden="true"/>{tracking.focusedDispatchCode}</span>}
                <span className={statusClass(tracking.state)}>{tracking.stageLabel}</span>
              </div>
              <h1 style={{ margin: 0, fontSize: 'clamp(1.3rem, 4.5vw, 1.65rem)', lineHeight: 1.15 }}>{tracking.communeName}{tracking.zone ? ` · ${tracking.zone}` : ''}</h1>
              {tracking.emergencyName && <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.88rem' }}>{tracking.emergencyName} · Actualizado {formatDateTime(tracking.updatedAt)}</p>}
            </div>
            <div className="pub-share-actions">
              <button type="button" className="pub-mini-btn" onClick={() => void copyLink()}>
                {copied ? <Check size={15} aria-hidden="true"/> : <Copy size={15} aria-hidden="true"/>}
                {copied ? 'Enlace copiado' : 'Copiar enlace'}
              </button>
              <a className="pub-mini-btn is-primary" href={whatsappHref} target="_blank" rel="noopener noreferrer">
                <Share2 size={15} aria-hidden="true"/>WhatsApp
              </a>
            </div>
          </div>

          <div className="track-progress-band">
            <div className="track-progress-meta">
              <strong>Avance del recorrido · Etapa {tracking.stage} de 5</strong>
              <span>{tracking.progressPercent}%</span>
            </div>
            <div className="track-progress-bar" role="progressbar" aria-valuenow={tracking.progressPercent} aria-valuemin={0} aria-valuemax={100}>
              <div
                className={`track-progress-fill${['ENTREGADA', 'CONFORME'].includes(tracking.state) ? ' is-delivered' : ['INTERRUMPIDO', 'CON_OBSERVACIONES'].includes(tracking.state) ? ' is-alert' : ''}`}
                style={{ width: `${tracking.progressPercent}%` }}
              />
            </div>
          </div>

          <ol className="track-steps" aria-label="Recorrido de la ayuda en 5 etapas">
            {tracking.steps.map(step => <li key={step.key} className={`track-step is-${step.status}`}>
              <span className="track-step-dot" aria-hidden="true">
                {step.status === 'done' ? <Check size={15}/> : step.status === 'alert' ? <AlertTriangle size={14}/> : step.step}
              </span>
              <div className="track-step-body">
                <div className="track-step-title">
                  <strong>{step.title}</strong>
                  <time>{formatDateTime(step.at)}</time>
                </div>
                <p>{step.detail}</p>
              </div>
            </li>)}
          </ol>
        </section>

        <section className="pub-section" aria-label="Balance de productos">
          <div className="pub-section-head">
            <h2>
              Detalle de insumos ({tracking.unitsDelivered} de {tracking.unitsRequested} confirmados)
            </h2>
            <Link className="tx-track-link" to={`/transacciones?q=${encodeURIComponent(tracking.code)}`}>
              Ver movimientos<ArrowRight size={15} aria-hidden="true"/>
            </Link>
          </div>
          {tracking.items.length >= 6 && (
            <div className="tx-controls">
              <div className="tx-filter-pills" role="group" aria-label="Filtrar insumos por estado">
                {(() => {
                  const completeCount = tracking.items.filter(i => i.pending === 0 && i.confirmed >= i.requested).length;
                  const pendingCount = tracking.items.length - completeCount;
                  return (
                    [
                      ['all', `Todos (${tracking.items.length})`],
                      ['pending', `Faltan (${pendingCount})`],
                      ['complete', `Completos (${completeCount})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`tx-pill${itemFilter === id ? ' is-active' : ''}`}
                      onClick={() => setItemFilter(id)}
                    >
                      {label}
                    </button>
                  ));
                })()}
              </div>
              <div className="tx-search-row">
                <input
                  type="search"
                  value={itemQuery}
                  onChange={e => setItemQuery(e.target.value)}
                  placeholder="Filtrar producto…"
                  aria-label="Filtrar insumos del caso"
                />
              </div>
            </div>
          )}
          {(() => {
            const cleaned = itemQuery.trim().toLocaleLowerCase('es');
            const compact = tracking.items.length >= 6;
            const visibleItems = tracking.items.filter(item => {
              const complete = item.pending === 0 && item.confirmed >= item.requested;
              if (itemFilter === 'pending' && complete) return false;
              if (itemFilter === 'complete' && !complete) return false;
              if (!cleaned) return true;
              return `${item.name} ${item.unit}`.toLocaleLowerCase('es').includes(cleaned);
            });
            if (!visibleItems.length) {
              return <p style={{ margin: 0, color: 'var(--muted)' }}>No hay insumos que coincidan con este filtro.</p>;
            }
            return (
              <div className={`track-items${compact ? ' is-compact' : ''}`}>
                {visibleItems.map(item => {
                  const pct = item.requested > 0 ? Math.min(100, Math.round(((item.confirmed || item.committed) / item.requested) * 100)) : 0;
                  const isOpen = !compact || Boolean(openItems[item.productId]);
                  return (
                    <div key={item.productId} className="track-item-card">
                      {compact ? (
                        <button
                          type="button"
                          className="track-item-toggle"
                          aria-expanded={isOpen}
                          onClick={() => setOpenItems(prev => ({ ...prev, [item.productId]: !prev[item.productId] }))}
                        >
                          <div className="track-item-head">
                            <strong>{item.name}</strong>
                            <span>{item.confirmed}/{item.requested} {item.unit}</span>
                          </div>
                          <div className="pub-mini-bar"><span style={{ width: `${pct}%` }}/></div>
                        </button>
                      ) : (
                        <>
                          <div className="track-item-head">
                            <strong>{item.name}</strong>
                            <span>{item.unit}</span>
                          </div>
                          <div className="pub-mini-bar"><span style={{ width: `${pct}%` }}/></div>
                        </>
                      )}
                      {isOpen && (
                        <div className="track-metrics">
                          <div className="track-metric"><b>{item.requested}</b><small>Solicitado</small></div>
                          <div className="track-metric"><b>{item.committed}</b><small>Aportado</small></div>
                          <div className="track-metric"><b>{item.withdrawn}</b><small>Enviado</small></div>
                          <div className="track-metric"><b>{item.confirmed}</b><small>Confirmado</small></div>
                        </div>
                      )}
                      {item.differences > 0 && <p style={{ margin: 0, fontSize: '0.82rem', color: '#9a4a00', fontWeight: 600 }}>Diferencias registradas: {item.differences} {item.unit}.</p>}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </section>

        {tracking.dispatches.length > 0 && <section className="pub-section" aria-label="Traslados vinculados">
          <div className="pub-section-head">
            <h2>Traslados y entregas verificadas</h2>
          </div>
          {tracking.dispatches.map(dispatch => <div key={dispatch.code} className="pub-dispatch-card">
            <div className="pub-code-row">
              <span className="pub-code-pill"><Truck size={13} aria-hidden="true"/>{dispatch.code}</span>
              <span className={statusClass(dispatch.state)}>{dispatch.stateLabel}</span>
              {dispatch.hasEvidence && <span className="pub-status-badge"><FileCheck2 size={13} aria-hidden="true"/>Con evidencia</span>}
            </div>
            <p><strong>Organización:</strong> {dispatch.ngoName} · <strong>Brigada:</strong> {dispatch.brigadeName}</p>
            <p><strong>Carga:</strong> {dispatch.lines.map(l => `${l.quantity} ${l.name}`).join(', ')}</p>
            <p>Retiro: {formatDateTime(dispatch.withdrawnAt)} · Llegada: {formatDateTime(dispatch.arrivedAt)} · Confirmación: {formatDateTime(dispatch.confirmedAt)}</p>
          </div>)}
        </section>}
      </>}

      {casesData && <section className="pub-section" aria-label="Directorio paginado de solicitudes">
        <div className="pub-section-head">
          <h2>{tracking ? 'Otras solicitudes verificadas' : 'Solicitudes y entregas activas'}</h2>
          <Link className="tx-track-link" to="/transacciones">Ver registro completo<ArrowRight size={15} aria-hidden="true"/></Link>
        </div>

        <div className="tx-controls">
          <div className="tx-filter-pills" role="group" aria-label="Filtrar solicitudes por estado">
            {CASE_STAGES.map(st => <button
              key={st.id}
              type="button"
              className={`tx-pill${stageFilter === st.id ? ' is-active' : ''}`}
              onClick={() => updateDirectory({ stage: st.id, page: 1 })}
            >
              {st.label}
              {casesData.facets.countsByStage[st.id] !== undefined && <span>({casesData.facets.countsByStage[st.id].toLocaleString('es-PE')})</span>}
            </button>)}
          </div>
          <form className="tx-search-row" onSubmit={e => { e.preventDefault(); updateDirectory({ q: listSearch, page: 1 }); }}>
            <input
              type="search"
              value={listSearch}
              onChange={e => setListSearch(e.target.value)}
              placeholder="Filtrar por sector, insumo o código ALV-…"
              aria-label="Filtrar directorio de solicitudes"
            />
            <button type="submit" className="pub-mini-btn"><Search size={14} aria-hidden="true"/>Filtrar</button>
          </form>
        </div>

        {casesData.items.length === 0 ? <p style={{ margin: 0, color: 'var(--muted)' }}>No hay solicitudes que coincidan con este filtro.</p>
          : <div className="pub-cases-grid">
              {casesData.items.map(item => <Link key={item.code} className="pub-case-card" to={`/rastrear/${encodeURIComponent(item.code)}`}>
                <div className="pub-code-row">
                  <span className="pub-code-pill">{item.code}</span>
                  <span className={statusClass(item.state)}>{item.stageLabel}</span>
                </div>
                <strong>{item.communeName}{item.zone ? ` · ${item.zone}` : ''}</strong>
                <p>{item.itemsSummary}</p>
                <div className="pub-mini-bar"><span style={{ width: `${item.progressPercent}%` }}/></div>
                <div className="pub-case-meta">
                  <span>Etapa {item.stage}/5 · {item.unitsCommitted}/{item.unitsRequested} u. aportadas</span>
                  <span className="tx-track-link">Seguir<ArrowRight size={13} aria-hidden="true"/></span>
                </div>
              </Link>)}
            </div>}

        <PublicPagination
          pagination={casesData.pagination}
          itemLabel="solicitudes"
          pageSizes={[12, 24, 48]}
          onPage={nextPage => updateDirectory({ page: nextPage })}
          onPageSize={nextSize => updateDirectory({ pageSize: nextSize, page: 1 })}
        />
      </section>}

      <aside className="pub-privacy-note" aria-label="Aviso de privacidad y seguridad pública">
        <ShieldCheck size={18} aria-hidden="true" style={{ flex: '0 0 auto', color: 'var(--primary-dark)' }}/>
        <span>Por seguridad de las familias y centros de acopio, esta consulta pública usa códigos verificables no secuenciales y no expone datos personales ni direcciones de almacenes privados.</span>
      </aside>
    </main>
    <PublicBottomNav active="track" />
  </div>;
}
