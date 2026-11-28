import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Info, SlidersHorizontal } from 'lucide-react';
import type { PageProps } from './types';
import { Badge, Empty, Header, Link, Meta, navigate, num, productName, unit } from './ui';
import { CommunityDialog } from './CommunityFeedback';
import RouteScenarioMap from './RouteScenarioMap';
import AssessmentSummary from './AssessmentSummary';
import { attentionStates, attentionStatus, attentionSummary, defensaReportLink } from './defensa-overview';
import './defensa.css';

const risks: Record<string, string> = { ALTO: 'Alto', MEDIO: 'Medio', BAJO: 'Bajo', SIN_EVALUAR: 'Sin evaluar' };
export default function DefensaHome({ data }: PageProps) {
  const readSelection = () => new URLSearchParams(window.location.search).get('zonaId') ?? '';
  const mapRequested = new URLSearchParams(window.location.search).get('map') === '1';
  const [selected, setSelected] = useState(readSelection), [risk, setRisk] = useState(''), [dialog, setDialog] = useState<'filters' | 'sources' | null>(null), [scenarioId, setScenarioId] = useState('');
  const [mapOpen, setMapOpen] = useState(mapRequested), [mapViewed, setMapViewed] = useState(mapRequested);
  useEffect(() => { if (mapRequested) { setMapOpen(true); setMapViewed(true); } }, [mapRequested]);
  const communityField = useId(), filtersButton = useRef<HTMLButtonElement>(null), sourcesButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { const update = () => setSelected(readSelection()); window.addEventListener('popstate', update); return () => window.removeEventListener('popstate', update); }, []);
  const visible = data.communes.filter(c => !risk || c.risk === risk);
  const commune = visible.find(c => c.id === selected);
  useEffect(() => { if (dialog === 'sources' && !commune) setDialog(null); }, [dialog, commune?.id]);
  const summary = attentionSummary(data, commune ? [commune.id] : visible.map(c => c.id));
  const pending = summary.totals.filter(line => line.unsatisfied > 0);
  const scenarios = data.geographicScenarios.filter(s => s.destinationId === commune?.id);
  const scenario = scenarios.find(s => s.id === scenarioId);
  const sourceFacts: [string, ReactNode][] = commune ? [['Referencia', commune.geography?.reference || commune.zone], ['Riesgo territorial', risks[commune.risk] ?? commune.risk], ['Prioridad de atención', <Badge state={commune.priority}/>]] : [];
  const district = commune?.administrativeArea?.districtName, locality = commune?.locality?.trim() || commune?.zone?.trim();
  if (district) sourceFacts.unshift(['Distrito', district]);
  if (locality && locality !== district) sourceFacts.unshift(['Localidad', locality]);
  if (commune?.geography?.source && !commune.geography.source.startsWith('https://')) sourceFacts.push(['Fuente de ubicación', commune.geography.source === 'DECLARADA_POR_USUARIO' ? 'Registro de la comunidad' : commune.geography.source]);
  const statuses = Object.fromEntries(data.communes.map(c => [c.id, attentionStatus(data.workspace.territories.find(row => row.communeId === c.id))]));
  const select = useCallback((id: string) => {
    setSelected(id); setScenarioId('');
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('zonaId', id); else url.searchParams.delete('zonaId');
    navigate(url.pathname + url.search + url.hash, true);
  }, []);
  const selectedAvailable = data.communes.some(c => c.id === selected);
  const workspaceIsCurrent = data.workspace.screen === window.location.pathname + window.location.search;
  useEffect(() => { if (workspaceIsCurrent && selected && !selectedAvailable) select(''); }, [workspaceIsCurrent, selected, selectedAvailable, select]);
  function changeRisk(value: string) {
    setRisk(value);
    if (selected && !data.communes.some(c => c.id === selected && (!value || c.risk === value))) select('');
  }
  function closeDialog() {
    const button = dialog === 'filters' ? filtersButton : sourcesButton;
    setDialog(null); requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  }
  const renderSummary = (inMap = false) => <div className="dc-summary" aria-label="Resumen de atención" aria-live="polite">
    <div className="dc-summary-heading"><div><h2>{commune?.name ?? (risk ? 'Comunidades con este filtro' : 'Todas las comunidades')}</h2><p>{summary.requests} {summary.requests === 1 ? 'solicitud' : 'solicitudes'} · {summary.fulfilled} {summary.fulfilled === 1 ? 'atendida' : 'atendidas'}</p></div>{commune && !inMap && <button ref={sourcesButton} className="icon-btn dc-sources" aria-label={`Datos y fuentes de ${commune.name}`} title="Datos y fuentes" aria-haspopup="dialog" onClick={() => setDialog('sources')}><Info size={18}/></button>}</div>
    {summary.requests > 0 ? <>
      {pending.length ? <div><h3>Por recibir</h3><ul className="dc-pending-list">{pending.slice(0, 2).map(line => <li key={line.productId}><span>{productName(data, line.productId)}</span><strong>{num(line.unsatisfied)}<small>{unit(data, line.productId)}</small></strong></li>)}</ul>{pending.length > 2 && <small>+{pending.length - 2} productos pendientes</small>}</div> : <p className="dc-fulfilled">Sin ayuda pendiente</p>}
      <Link className="btn primary" to={defensaReportLink(data, commune?.id)}>Ver reportes</Link>
      {summary.incidents > 0 && <Link className="dc-incidents" to={defensaReportLink(data, commune?.id, 'rutas', true)}>Revisar {summary.incidents} {summary.incidents === 1 ? 'traslado' : 'traslados'}</Link>}
    </> : <p>No hay reportes con estos filtros.</p>}
  </div>;
  const filters = <div className="dc-community-filter"><label htmlFor={communityField}>Comunidad</label><div><select id={communityField} value={commune?.id ?? ''} onChange={event => select(event.target.value)}><option value="">Todas</option>{visible.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select><button ref={filtersButton} className={`icon-btn ${risk ? 'active' : ''}`} aria-label={risk ? `Filtros: riesgo ${risks[risk]}` : 'Filtros'} aria-haspopup="dialog" onClick={() => setDialog('filters')}><SlidersHorizontal size={18}/></button></div></div>;
  const riskControl = <label>Riesgo territorial<select value={risk} onChange={event => changeRisk(event.target.value)}><option value="">Todos</option>{Object.entries(risks).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>;
  const legend = <>{visible.length === 0 && <div className="dc-map-empty" role="status"><strong>No hay comunidades con este filtro</strong><button className="btn secondary" onClick={() => changeRisk('')}>Quitar filtro de riesgo</button></div>}<div className="dc-map-key" aria-label="Leyenda de atención">{Object.values(attentionStates).map(item => <span key={item.label}><i style={{ background: item.color }}/>{item.label}</span>)}</div></>;
  return <section className="dc-overview"><Header title="Atención por comunidad" filters={filters}/>
    <div className="dc-map-layout">
      {data.communes.length ? <>
        <aside className="dc-side">{visible.length > 0 ? renderSummary() : <Empty title="No hay comunidades con este filtro" action={<button className="btn secondary" onClick={() => changeRisk('')}>Quitar filtro de riesgo</button>}/>}</aside>
        <details className="details dc-map-disclosure" open={mapOpen} onToggle={event => {
          const open = event.currentTarget.open;
          setMapOpen(open);
          if (open) setMapViewed(true);
        }}>
          <summary>Ver mapa de atención</summary>
          {mapViewed && <section className="dc-map" aria-label="Mapa de atención">
            <RouteScenarioMap controls={riskControl} config={data.map} communes={visible} route={scenario?.route} origin={scenario?.origin} selected={commune?.id} onSelect={select} selectionContent={visible.length ? renderSummary(true) : undefined} communityView={{ statuses, legend }}/>
          </section>}
        </details>
      </> : <Empty title="No hay comunidades en esta selección"/>}
    </div>
    {dialog === 'filters' && <CommunityDialog title="Filtros de atención" close={closeDialog}><div className="community-form">{riskControl}<div className="form-actions"><button className="btn secondary" onClick={() => changeRisk('')}>Limpiar filtro</button><button className="btn primary" onClick={closeDialog}>Ver resultados</button></div></div></CommunityDialog>}
    {dialog === 'sources' && commune && <CommunityDialog title={`Datos de ${commune.name}`} close={closeDialog}><Meta items={sourceFacts}/>
      <p className="dc-reference-note">Ubicación registrada de la comunidad; no delimita un área afectada.</p>{commune.geography?.source?.startsWith('https://') && <a className="btn text" href={commune.geography.source} target="_blank" rel="noopener noreferrer">Consultar fuente de ubicación</a>}
      <AssessmentSummary commune={commune} method={data.assessmentMethod}/><Link className="btn secondary" to={defensaReportLink(data, commune.id, '', false, true)}>Ver cantidades completas</Link>
      {scenarios.length > 0 && <label className="dc-reference-route">Recorrido de referencia<select value={scenario?.id ?? ''} onChange={event => setScenarioId(event.target.value)}><option value="">No mostrar</option>{scenarios.map(item => <option value={item.id} key={item.id}>{item.label || item.origin.reference}</option>)}</select><small>Referencia para consulta; la brigada confirma las condiciones de acceso.</small></label>}
    </CommunityDialog>}
  </section>;
}
