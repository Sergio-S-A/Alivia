import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, ClipboardList, Copy, FileCheck2, Search, Share2, ShieldCheck, Truck } from 'lucide-react';
import Wordmark from './landing/Wordmark';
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
  state: string;
  updatedAt: string | null;
  itemsSummary: string;
  unitsRequested: number;
  unitsCommitted: number;
  unitsDelivered: number;
}

interface PublicSummary {
  updatedAt: string;
  totals: {
    requestsTotal: number;
    requestsOpen: number;
    deliveriesConfirmed: number;
    unitsRequested: number;
    unitsCommitted: number;
    unitsDelivered: number;
    transactionsTotal: number;
  };
  recentCases: SummaryCase[];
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
  warehouseName: string;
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

function formatDateTime(value: string | null) {
  if (!value) return 'Pendiente';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function statusClass(state: string) {
  if (['ENTREGADA', 'CONFORME'].includes(state)) return 'pub-status-badge';
  if (['INTERRUMPIDO', 'CON_OBSERVACIONES', 'RETIRO_IMPOSIBLE'].includes(state)) return 'pub-status-badge is-alert';
  if (['PRESENTADA'].includes(state)) return 'pub-status-badge is-waiting';
  return 'pub-status-badge is-progress';
}

export default function PublicTracking({ code, search }: { code?: string; search: string }) {
  const queryCode = code || new URLSearchParams(search).get('codigo') || '';
  const [input, setInput] = useState(queryCode);
  const [summary, setSummary] = useState<PublicSummary | null>(null);
  const [tracking, setTracking] = useState<TrackData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setInput(queryCode);
    setCopied(false);
  }, [queryCode]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/public/summary', { signal: controller.signal })
      .then(res => res.ok ? res.json() : Promise.reject(new Error('No se pudo cargar el resumen público.')))
      .then((data: PublicSummary) => { if (!controller.signal.aborted) setSummary(data); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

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
        if (!res.ok) throw new Error(body.error || 'No encontramos una solicitud o entrega con ese código.');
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

  return <div className="pub-page">
    <div className="pub-shell">
      <header className="pub-topbar">
        <Link className="pub-topbar-brand" to="/" aria-label="Volver al inicio de Alivía"><Wordmark/></Link>
        <nav className="pub-nav" aria-label="Navegación pública">
          <Link className="pub-nav-link" to="/"><ArrowLeft size={16} aria-hidden="true"/>Inicio</Link>
          <Link className="pub-nav-link is-active" to="/rastrear" aria-current="page"><Search size={15} aria-hidden="true"/>Rastrear</Link>
          <Link className="pub-nav-link" to="/transacciones"><ClipboardList size={15} aria-hidden="true"/>Transacciones</Link>
        </nav>
      </header>

      <main id="main" tabIndex={-1} className="pub-shell">
        <section className="pub-hero">
          <h1>Rastrear ayuda humanitaria</h1>
          {!tracking && <p>Consulta en tiempo real en qué etapa del recorrido se encuentra una solicitud o entrega, sin necesidad de cuenta.</p>}
          <form className="pub-search" onSubmit={onSubmit} role="search" aria-label="Buscar por código de seguimiento">
            <input
              type="text"
              value={input}
              onChange={event => setInput(event.target.value)}
              placeholder="Ej. SOL-001 o DESP-001"
              aria-label="Código de solicitud o traslado"
              autoCapitalize="characters"
            />
            <button type="submit"><Search size={18} aria-hidden="true"/>Buscar</button>
          </form>
        </section>

        {loading && <section className="pub-section" role="status"><p>Consultando estado verificado de <strong>{queryCode.toUpperCase()}</strong>…</p></section>}

        {error && <section className="pub-section" role="alert">
          <div className="pub-code-row"><AlertTriangle size={18} aria-hidden="true"/><strong>{error}</strong></div>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.9rem' }}>Verifica el código (por ejemplo <code>SOL-001</code> o <code>DESP-001</code>) o selecciona una solicitud activa más abajo.</p>
        </section>}

        {tracking && <>
          <section className="pub-section" aria-label="Resumen del caso rastreado">
            <div className="pub-case-header">
              <div style={{ display: 'grid', gap: '0.35rem' }}>
                <div className="pub-code-row">
                  <span className="pub-code-pill">{tracking.code}</span>
                  {tracking.focusedDispatchCode && <span className="pub-code-pill">{tracking.focusedDispatchCode}</span>}
                  <span className={statusClass(tracking.state)}>{tracking.stageLabel}</span>
                </div>
                <h2 style={{ margin: 0, fontSize: '1.35rem' }}>{tracking.communeName}{tracking.zone ? ` · ${tracking.zone}` : ''}</h2>
                {tracking.emergencyName && <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.9rem' }}>Emergencia: {tracking.emergencyName} · Actualizado {formatDateTime(tracking.updatedAt)}</p>}
              </div>
              <div className="pub-share-actions">
                <button type="button" className="pub-mini-btn" onClick={() => void copyLink()}>
                  {copied ? <Check size={15} aria-hidden="true"/> : <Copy size={15} aria-hidden="true"/>}
                  {copied ? 'Enlace copiado' : 'Copiar enlace'}
                </button>
                <a className="pub-mini-btn" href={whatsappHref} target="_blank" rel="noopener noreferrer">
                  <Share2 size={15} aria-hidden="true"/>WhatsApp
                </a>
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
              <h2>Detalle de insumos ({tracking.unitsDelivered} de {tracking.unitsRequested} confirmados)</h2>
              <Link className="tx-track-link" to={`/transacciones?q=${encodeURIComponent(tracking.code)}`}>
                Ver transacciones de {tracking.code}<ArrowRight size={15} aria-hidden="true"/>
              </Link>
            </div>
            <div className="track-items">
              {tracking.items.map(item => <div key={item.productId} className="track-item-card">
                <div className="track-item-head">
                  <strong>{item.name}</strong>
                  <span>{item.unit}</span>
                </div>
                <div className="track-metrics">
                  <div className="track-metric"><b>{item.requested}</b><small>Solicitado</small></div>
                  <div className="track-metric"><b>{item.committed}</b><small>Aportado</small></div>
                  <div className="track-metric"><b>{item.withdrawn}</b><small>Enviado</small></div>
                  <div className="track-metric"><b>{item.confirmed}</b><small>Confirmado</small></div>
                </div>
                {item.differences > 0 && <p style={{ margin: 0, fontSize: '0.84rem', color: '#9a4a00', fontWeight: 600 }}>Diferencias registradas en recepción: {item.differences} {item.unit}.</p>}
              </div>)}
            </div>
          </section>

          {tracking.dispatches.length > 0 && <section className="pub-section" aria-label="Traslados vinculados">
            <div className="pub-section-head">
              <h2>Traslados y cadena de custodia</h2>
            </div>
            {tracking.dispatches.map(dispatch => <div key={dispatch.code} className="pub-dispatch-card">
              <div className="pub-code-row">
                <span className="pub-code-pill"><Truck size={14} aria-hidden="true" style={{ marginRight: '0.3rem' }}/>{dispatch.code}</span>
                <span className={statusClass(dispatch.state)}>{dispatch.stateLabel}</span>
                {dispatch.hasEvidence && <span className="pub-status-badge"><FileCheck2 size={13} aria-hidden="true"/>Con evidencia verificada</span>}
              </div>
              <p><strong>Origen:</strong> {dispatch.ngoName} ({dispatch.warehouseName}) · <strong>Brigada:</strong> {dispatch.brigadeName}</p>
              <p><strong>Carga:</strong> {dispatch.lines.map(l => `${l.quantity} ${l.name}`).join(', ')}</p>
              <p>Retiro: {formatDateTime(dispatch.withdrawnAt)} · Llegada: {formatDateTime(dispatch.arrivedAt)} · Confirmación: {formatDateTime(dispatch.confirmedAt)}</p>
            </div>)}
          </section>}
        </>}

        {summary && summary.recentCases.length > 0 && <section className="pub-section" aria-label="Solicitudes y entregas activas">
          <div className="pub-section-head">
            <h2>{tracking ? 'Otras solicitudes activas' : 'Solicitudes y entregas activas'}</h2>
            <Link className="tx-track-link" to="/transacciones">Ver todas las transacciones<ArrowRight size={15} aria-hidden="true"/></Link>
          </div>
          <div className="pub-cases-grid">
            {summary.recentCases.map(item => <Link key={item.code} className="pub-case-card" to={`/rastrear/${encodeURIComponent(item.code)}`}>
              <div className="pub-code-row">
                <span className="pub-code-pill">{item.code}</span>
                <span className={statusClass(item.state)}>{item.stageLabel}</span>
              </div>
              <strong>{item.communeName}{item.zone ? ` · ${item.zone}` : ''}</strong>
              <p>{item.itemsSummary}</p>
              <div className="pub-case-meta">
                <span>Etapa {item.stage} de 5 · {item.unitsCommitted}/{item.unitsRequested} comprometidas</span>
                <span className="tx-track-link">Seguir <ArrowRight size={13} aria-hidden="true"/></span>
              </div>
            </Link>)}
          </div>
        </section>}

        <aside className="pub-privacy-note" aria-label="Aviso de privacidad pública">
          <ShieldCheck size={18} aria-hidden="true" style={{ flex: '0 0 auto', color: 'var(--primary-dark)' }}/>
          <span>Por seguridad y privacidad de las familias, esta consulta pública muestra únicamente entidades, códigos, cantidades, fechas y estados verificados de la cadena de custodia.</span>
        </aside>
      </main>
    </div>
  </div>;
}
