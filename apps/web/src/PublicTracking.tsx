import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, Search } from 'lucide-react';
import Wordmark from './landing/Wordmark';
import PublicBottomNav from './PublicBottomNav';
import PublicPagination, { type PaginationInfo } from './PublicPagination';
import { Link, formatPlace, navigate } from './ui';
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
  { id: 'all', label: 'Todas' },
  { id: 'open', label: 'Abiertas' },
  { id: 'transit', label: 'En traslado' },
  { id: 'delivered', label: 'Entregadas' },
];

function summarizeList(raw: string, max = 3) {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= max) return parts.join(' · ');
  return `${parts.slice(0, max).join(' · ')} y ${parts.length - max} más`;
}

function formatShortTrackingCode(code: string) {
  if (code.length <= 14) return code;
  return `${code.slice(0, 8)}…${code.slice(-4)}`;
}

function formatDateTime(value: string | null) {
  if (!value) return 'Pendiente';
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

function statusClass(state: string) {
  if (['ENTREGADA', 'CONFORME'].includes(state)) return 'pub-status-badge';
  if (['INTERRUMPIDO', 'CON_OBSERVACIONES', 'RETIRO_IMPOSIBLE'].includes(state))
    return 'pub-status-badge is-alert';
  if (['PRESENTADA'].includes(state)) return 'pub-status-badge is-waiting';
  return 'pub-status-badge is-progress';
}

function looksLikeCode(value: string) {
  return /^(?:ALV|ENV)-[A-Z0-9]{4,}$/i.test(value.trim());
}

export default function PublicTracking({ code, search }: { code?: string; search: string }) {
  const params = new URLSearchParams(search);
  const queryCode = code || params.get('codigo') || '';
  const stageFilter = params.get('stage') || 'all';
  const listQuery = params.get('q') || '';
  const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
  const pageSize = Math.min(
    48,
    Math.max(12, Number.parseInt(params.get('pageSize') || '12', 10) || 12),
  );

  const [input, setInput] = useState(listQuery);
  const [casesData, setCasesData] = useState<CasesResponse | null>(null);
  const [tracking, setTracking] = useState<TrackData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [itemFilter, setItemFilter] = useState<'all' | 'pending' | 'complete'>('all');
  const [itemQuery, setItemQuery] = useState('');
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setInput(listQuery);
    setCopied(false);
    setItemFilter('all');
    setItemQuery('');
    setOpenItems({});
  }, [queryCode, listQuery]);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (stageFilter && stageFilter !== 'all') qs.set('stage', stageFilter);
    if (listQuery) qs.set('q', listQuery);
    fetch(`/api/public/cases?${qs}`, { signal: controller.signal })
      .then((res) =>
        res.ok ? res.json() : Promise.reject(new Error('No se pudo cargar el listado público.')),
      )
      .then((data: CasesResponse) => {
        if (!controller.signal.aborted) setCasesData(data);
      })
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
    fetch(`/api/public/track/${encodeURIComponent(queryCode.trim().toUpperCase())}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok)
          throw new Error(body.error || 'No encontramos una solicitud o entrega con ese código.');
        return body as TrackData;
      })
      .then((data) => {
        if (!controller.signal.aborted) setTracking(data);
      })
      .catch((err) => {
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

  function onUnifiedSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = input.trim();
    if (!cleaned) {
      navigate('/rastrear');
      return;
    }
    if (looksLikeCode(cleaned)) {
      navigate(`/rastrear/${encodeURIComponent(cleaned.toUpperCase())}`);
      return;
    }
    updateDirectory({ q: cleaned, page: 1 }, true);
  }

  function updateDirectory(
    next: { stage?: string; q?: string; page?: number; pageSize?: number },
    clearCode = false,
  ) {
    const qs = new URLSearchParams();
    const nextStage = next.stage ?? stageFilter;
    const nextQ = next.q ?? listQuery;
    const nextPage = next.page ?? 1;
    const nextSize = next.pageSize ?? pageSize;
    if (nextStage && nextStage !== 'all') qs.set('stage', nextStage);
    if (nextQ.trim()) qs.set('q', nextQ.trim());
    if (nextPage > 1) qs.set('page', String(nextPage));
    if (nextSize !== 12) qs.set('pageSize', String(nextSize));
    const basePath = !clearCode && code ? `/rastrear/${encodeURIComponent(code)}` : '/rastrear';
    navigate(`${basePath}${qs.toString() ? `?${qs}` : ''}`);
  }

  async function copyLink() {
    if (!tracking) return;
    const url = `${window.location.origin}/rastrear/${encodeURIComponent(tracking.code)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
    }
  }

  const shareUrl = tracking
    ? `${window.location.origin}/rastrear/${encodeURIComponent(tracking.code)}`
    : '';
  const trackingPlace = tracking
    ? [formatPlace(tracking.communeName), formatPlace(tracking.zone)].filter(Boolean).join(' · ')
    : '';
  const whatsappHref = tracking
    ? `https://wa.me/?text=${encodeURIComponent(`Seguimiento de ayuda en Alivía (${trackingPlace}): ${tracking.stageLabel}. ${shareUrl}`)}`
    : '';
  const featuredTone = tracking
    ? ['ENTREGADA', 'CONFORME'].includes(tracking.state)
      ? ' tone-delivered'
      : ['INTERRUMPIDO', 'CON_OBSERVACIONES'].includes(tracking.state)
        ? ' tone-alert'
        : ''
    : '';

  const visibleStages = casesData
    ? CASE_STAGES.filter(
        (st) =>
          st.id === 'all' ||
          stageFilter === st.id ||
          (casesData.facets.countsByStage[st.id] ?? 0) > 0,
      )
    : [];

  const inDetail = Boolean(queryCode || tracking);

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
            <Link className="pub-nav-link is-active" to="/rastrear" aria-current="page">
              Rastrear
            </Link>
            <Link className="pub-nav-link" to="/transacciones">
              Transacciones
            </Link>
          </nav>
        </header>
      </div>

      <main id="main" tabIndex={-1} className="pub-shell">
        <section className="pub-head-bar">
          {inDetail ? (
            <Link className="pub-back-link" to="/rastrear">
              <ArrowLeft size={16} aria-hidden="true" />
              Volver al listado
            </Link>
          ) : (
            <>
              <h1>Rastrear ayuda</h1>
              <form
                className="pub-search-compact"
                onSubmit={onUnifiedSearch}
                role="search"
                aria-label="Buscar por zona, producto o código"
              >
                <Search size={16} className="pub-search-icon" aria-hidden="true" />
                <input
                  type="search"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  placeholder="Zona, producto o código ALV-…"
                  aria-label="Buscar por zona, producto o código"
                />
                <button type="submit">Buscar</button>
              </form>
            </>
          )}
        </section>

        {loading && (
          <section className="pub-section" role="status">
            <p className="pub-muted">Consultando seguimiento…</p>
          </section>
        )}

        {error && (
          <section className="pub-section is-featured tone-alert" role="alert">
            <strong>{error}</strong>
            <p className="pub-muted">Revisa el código o elige una solicitud activa abajo.</p>
          </section>
        )}

        {tracking && (
          <div className="pub-track-layout">
            <div className="pub-track-main">
              <section
                className={`pub-section is-featured${featuredTone}`}
                aria-label="Resumen del caso rastreado"
              >
                <div className="pub-case-header">
                  <div className="pub-case-title-block">
                    <span className={statusClass(tracking.state)}>{tracking.stageLabel}</span>
                    <h1>{trackingPlace}</h1>
                    <p className="pub-case-submeta">
                      <span>Ref. {formatShortTrackingCode(tracking.code)}</span>
                      {tracking.updatedAt && (
                        <>
                          {' '}
                          · <span>Actualizado {formatDateTime(tracking.updatedAt)}</span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="pub-share-actions">
                    <button type="button" className="pub-mini-btn" onClick={() => void copyLink()}>
                      {copied ? 'Enlace copiado' : 'Copiar enlace'}
                    </button>
                    <a
                      className="pub-mini-btn is-primary"
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      WhatsApp
                    </a>
                  </div>
                </div>

                <div className="track-progress-band">
                  <div className="track-progress-meta">
                    <strong>Etapa {tracking.stage} de 5</strong>
                    <span>{tracking.progressPercent}%</span>
                  </div>
                  <div
                    className="track-progress-bar"
                    role="progressbar"
                    aria-valuenow={tracking.progressPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={`track-progress-fill${['ENTREGADA', 'CONFORME'].includes(tracking.state) ? ' is-delivered' : ['INTERRUMPIDO', 'CON_OBSERVACIONES'].includes(tracking.state) ? ' is-alert' : ''}`}
                      style={{ width: `${tracking.progressPercent}%` }}
                    />
                  </div>
                </div>

                {tracking.steps.length > 0 && (
                  <ol className="track-steps" aria-label="Recorrido de la ayuda en 5 etapas">
                    {tracking.steps.map((step) => (
                      <li key={step.key} className={`track-step is-${step.status}`}>
                        <span className="track-step-dot" aria-hidden="true">
                          {step.status === 'done' ? <Check size={14} /> : step.step}
                        </span>
                        <div className="track-step-body">
                          <div className="track-step-title">
                            <strong>{step.title}</strong>
                            {step.at && <time>{formatDateTime(step.at)}</time>}
                          </div>
                          <p>{step.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>

            <div className="pub-track-side">
              <section className="pub-section" aria-label="Balance de productos">
                <div className="pub-section-head">
                  <h2>
                    Detalle de insumos ({tracking.unitsDelivered} de {tracking.unitsRequested}{' '}
                    confirmados)
                  </h2>
                  <Link
                    className="tx-track-link"
                    to={`/transacciones?q=${encodeURIComponent(tracking.code)}`}
                  >
                    Ver movimientos
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>

                {tracking.items.length >= 6 && (
                  <div className="tx-controls">
                    <div
                      className="tx-filter-pills"
                      role="group"
                      aria-label="Filtrar insumos por estado"
                    >
                      {(() => {
                        const completeCount = tracking.items.filter(
                          (i) => i.pending === 0 && i.confirmed >= i.requested,
                        ).length;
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
                        onChange={(e) => setItemQuery(e.target.value)}
                        placeholder="Filtrar producto…"
                        aria-label="Filtrar insumos del caso"
                      />
                    </div>
                  </div>
                )}

                {(() => {
                  const cleaned = itemQuery.trim().toLocaleLowerCase('es');
                  const compact = tracking.items.length >= 6;
                  const visibleItems = tracking.items.filter((item) => {
                    const complete = item.pending === 0 && item.confirmed >= item.requested;
                    if (itemFilter === 'pending' && complete) return false;
                    if (itemFilter === 'complete' && !complete) return false;
                    if (!cleaned) return true;
                    return `${item.name} ${item.unit}`.toLocaleLowerCase('es').includes(cleaned);
                  });
                  if (!visibleItems.length) {
                    return <p className="pub-muted">No hay insumos con este filtro.</p>;
                  }
                  return (
                    <div className={`track-items${compact ? ' is-compact' : ''}`}>
                      {visibleItems.map((item) => {
                        const pct =
                          item.requested > 0
                            ? Math.min(
                                100,
                                Math.round(
                                  ((item.confirmed || item.committed) / item.requested) * 100,
                                ),
                              )
                            : 0;
                        const isOpen = !compact || Boolean(openItems[item.productId]);
                        return (
                          <div key={item.productId} className="track-item-card">
                            {compact ? (
                              <button
                                type="button"
                                className="track-item-toggle"
                                aria-expanded={isOpen}
                                onClick={() =>
                                  setOpenItems((prev) => ({
                                    ...prev,
                                    [item.productId]: !prev[item.productId],
                                  }))
                                }
                              >
                                <div className="track-item-head">
                                  <strong>{item.name}</strong>
                                  <span>
                                    {item.confirmed}/{item.requested} {item.unit}
                                  </span>
                                </div>
                                <div className="pub-mini-bar">
                                  <span style={{ width: `${pct}%` }} />
                                </div>
                              </button>
                            ) : (
                              <>
                                <div className="track-item-head">
                                  <strong>{item.name}</strong>
                                  <span>{item.unit}</span>
                                </div>
                                <div className="pub-mini-bar">
                                  <span style={{ width: `${pct}%` }} />
                                </div>
                              </>
                            )}
                            {isOpen && (
                              <div className="track-metrics">
                                <div className="track-metric">
                                  <b>{item.requested}</b>
                                  <small>Solicitado</small>
                                </div>
                                <div className="track-metric">
                                  <b>{item.committed}</b>
                                  <small>Aportado</small>
                                </div>
                                <div className="track-metric">
                                  <b>{item.withdrawn}</b>
                                  <small>Enviado</small>
                                </div>
                                <div className="track-metric">
                                  <b>{item.confirmed}</b>
                                  <small>Confirmado</small>
                                </div>
                              </div>
                            )}
                            {item.differences > 0 && (
                              <p className="pub-diff-note">
                                Diferencias registradas: {item.differences} {item.unit}.
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </section>

              {tracking.dispatches.length > 0 && (
                <section className="pub-section" aria-label="Traslados vinculados">
                  <div className="pub-section-head">
                    <h2>Entregas ({tracking.dispatches.length})</h2>
                  </div>
                  {tracking.dispatches.map((dispatch) => {
                    const milestones = [
                      dispatch.withdrawnAt
                        ? `Retiro ${formatDateTime(dispatch.withdrawnAt)}`
                        : null,
                      dispatch.arrivedAt ? `Llegada ${formatDateTime(dispatch.arrivedAt)}` : null,
                      dispatch.confirmedAt
                        ? `Confirmación ${formatDateTime(dispatch.confirmedAt)}`
                        : null,
                    ].filter(Boolean);
                    return (
                      <div key={dispatch.code} className="pub-dispatch-card">
                        <div className="pub-dispatch-top">
                          <strong>
                            {dispatch.ngoName} · {dispatch.brigadeName}
                          </strong>
                          <span className={statusClass(dispatch.state)}>{dispatch.stateLabel}</span>
                        </div>
                        <p>
                          {summarizeList(
                            dispatch.lines.map((l) => `${l.quantity} ${l.name}`).join(', '),
                            3,
                          )}
                        </p>
                        {milestones.length > 0 && (
                          <small className="pub-muted">{milestones.join(' · ')}</small>
                        )}
                      </div>
                    );
                  })}
                </section>
              )}
            </div>
          </div>
        )}

        {!inDetail && !casesData && (
          <section className="pub-section" role="status" aria-label="Solicitudes activas">
            <p className="pub-muted">Cargando solicitudes…</p>
          </section>
        )}

        {(!inDetail || Boolean(error)) && casesData && (
          <section className="pub-section" aria-label="Solicitudes activas">
            <div className="pub-section-head">
              <h2>Solicitudes ({casesData.pagination.total})</h2>
              {listQuery && (
                <button
                  type="button"
                  className="pub-clear-link"
                  onClick={() => updateDirectory({ q: '', page: 1 }, true)}
                >
                  Limpiar “{listQuery}”
                </button>
              )}
            </div>

            {visibleStages.length > 1 && (
              <div className="tx-filter-pills" role="group" aria-label="Filtrar por estado">
                {visibleStages.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    className={`tx-pill${stageFilter === st.id ? ' is-active' : ''}`}
                    onClick={() => updateDirectory({ stage: st.id, page: 1 })}
                  >
                    {st.label}
                    {casesData.facets.countsByStage[st.id] !== undefined && (
                      <span>({casesData.facets.countsByStage[st.id].toLocaleString('es-PE')})</span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {casesData.items.length === 0 ? (
              <p className="pub-muted">No hay solicitudes con este filtro.</p>
            ) : (
              <div className="pub-cases-grid">
                {casesData.items.map((item) => {
                  const place = [formatPlace(item.communeName), formatPlace(item.zone)]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <Link
                      key={item.code}
                      className="pub-case-card"
                      to={`/rastrear/${encodeURIComponent(item.code)}`}
                    >
                      <div className="pub-case-card-top">
                        <strong>{place}</strong>
                        <span className={statusClass(item.state)}>{item.stageLabel}</span>
                      </div>
                      <p>{summarizeList(item.itemsSummary, 3)}</p>
                      <div className="pub-mini-bar">
                        <span style={{ width: `${item.progressPercent}%` }} />
                      </div>
                      <div className="pub-case-meta">
                        <span>
                          Etapa {item.stage} de 5 · {item.unitsCommitted}/{item.unitsRequested} u.
                        </span>
                        <span className="tx-track-link">
                          Ver
                          <ArrowRight size={13} aria-hidden="true" />
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

            <PublicPagination
              pagination={casesData.pagination}
              itemLabel="solicitudes"
              pageSizes={[12, 24, 48]}
              onPage={(nextPage) => updateDirectory({ page: nextPage })}
              onPageSize={(nextSize) => updateDirectory({ pageSize: nextSize, page: 1 })}
            />
          </section>
        )}

        <p className="pub-footnote">
          Consulta pública sin datos personales ni direcciones de almacenes.
        </p>
      </main>
      <PublicBottomNav active="track" />
    </div>
  );
}
