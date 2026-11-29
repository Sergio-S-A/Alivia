import './emergency.css';
import { useEffect, useRef, useState } from 'react';
import RouteScenarioMap from './RouteScenarioMap';
import { AdminDetails } from './AdminRecord';
import { participantActivity, participantStates } from './simulation-activity';
import { Plus, ArrowRight } from 'lucide-react';
import type { Emergency, PageProps } from './types';
import { Alert, Badge, ConfirmDialog, Empty, ErrorBox, Header, Link, Meta, Panel, date, navigate, prefixes } from './ui';
import { useWorkspaceFilter, setWorkspaceFilters, WorkspacePagination } from './WorkspaceControls';
import { EmergencyFields } from './EmergencyForms';

const basePath = (p: PageProps) => `${prefixes[p.data.user.role]}/emergencias`;
export function EmergenciesPage(p: PageProps) {
  const admin = p.data.user.role === 'ADMIN', path = basePath(p);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const header = admin && document.querySelector('.admin-workspace > .mobile-bar');
    if (!header) return;
    const measure = () => page.current?.style.setProperty('--admin-header-height', `${header.getBoundingClientRect().height}px`);
    const resize = new ResizeObserver(measure); resize.observe(header); measure();
    return () => resize.disconnect();
  }, [admin]);
  const [state, setState] = useWorkspaceFilter('state'), [hazard, setHazard] = useWorkspaceFilter('hazard');
  const rows = p.data.emergencies.filter(e => !admin || e.simulation);
  return <div ref={page} className={admin ? 'admin-simulations' : undefined}><Header title={admin ? 'Simulacros' : 'Eventos reportados'} action={admin && p.data.trainingWorkspace && <Link className="btn primary" to={`${path}/nueva`}><Plus size={17}/>Iniciar simulacro</Link>}/>
    {admin && !p.data.trainingWorkspace && <Alert>Los simulacros se realizan en una instancia de ensayo separada. Esta instancia conserva los datos habituales.{p.data.map.simulationOrigin && <p><a className="btn secondary" href={`${p.data.map.simulationOrigin}/login`}>Abrir instancia de ensayo</a></p>}</Alert>}
    {(rows.length > 0 || Boolean(state || hazard)) && <div className={admin ? 'simulation-filters' : undefined}><Panel><div className="filters"><label>Estado<select value={state} onChange={e => setState(e.target.value)}><option value="">Todos</option><option value="ACTIVA">En curso</option><option value="CONCILIACION">En cierre</option><option value="FINALIZADA">Finalizado</option></select></label><label>Peligro<select value={hazard} onChange={e => setHazard(e.target.value)}><option value="">Todos</option>{Object.entries(p.data.hazardTypes ?? {}).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>{(state || hazard) && <button className="btn text" onClick={() => setWorkspaceFilters({ state: '', hazard: '' })}>Limpiar filtros</button>}</div></Panel></div>}
    {!rows.length && <Empty title={admin ? 'No hay simulacros en esta selección' : 'No hay eventos reportados'}>{state || hazard ? 'Cambia los filtros.' : admin && p.data.trainingWorkspace ? 'Inicia un ejercicio con los participantes registrados en esta instancia.' : undefined}</Empty>}
    <div className="emergency-list">{rows.map(e => <article className="panel emergency-card" key={e.id}><div className="emergency-card-title"><h2>{e.name}</h2>{admin ? <SimulationStatus state={e.state}/> : <Badge state={e.state}/>}</div>
      {admin ? <div className="simulation-card-meta"><span>{e.scope?.label ?? 'Territorio sin precisar'}</span><time dateTime={e.registeredAt ?? e.startAt}>{date(e.registeredAt ?? e.startAt)}</time></div> : <p>{p.data.hazardTypes?.[e.hazardType ?? ''] ?? 'Peligro sin clasificar'} · {e.scope?.label ?? 'Territorio sin precisar'}</p>}
      <div className="emergency-card-bottom">{!admin && <span>{e.summary?.requests ?? 0} {(e.summary?.requests ?? 0) === 1 ? 'solicitud' : 'solicitudes'}</span>}<Link className="row-link simulation-card-link" to={`${path}/${e.id}`}>Ver seguimiento <ArrowRight size={15}/></Link></div></article>)}</div>
  </div>;
}

export function NewEmergency(p: PageProps) {
  return <div className="focused-form-shell"><Header title="Iniciar simulacro" back={basePath(p)} hideRefresh/>{p.data.user.role === 'ADMIN' && p.data.trainingWorkspace ? <Panel><EmergencyFields {...p} saved={id => navigate(`${basePath(p)}/${id}`)}/></Panel> : <Empty title="El simulacro requiere una instancia de ensayo y acceso de superadmin"/>}</div>;
}

function SimulationStatus({ state }: { state: string }) {
  const status = state === 'ACTIVA' ? { className: 'active', label: 'En curso' } : state === 'CONCILIACION' ? { className: 'closing', label: 'En cierre' } : { className: 'finished', label: 'Finalizado' };
  return <span className={`simulation-status ${status.className}`}>{status.label}</span>;
}

export function EmergencyDetail(p: PageProps & { id: string }) {
  const event = p.data.emergencies.find(e => e.id === p.id);
  if (!event) return <Empty title="Evento no disponible"/>;
  return p.data.user.role === 'ADMIN' ? <AdminSimulationDetail {...p} event={event}/> : <ReportedEventDetail {...p} event={event}/>;
}

function AdminSimulationDetail(p: PageProps & { event: Emergency }) {
  const e = p.event, path = basePath(p);
  const [selected, setSelected] = useWorkspaceFilter('community');
  const [dialog, setDialog] = useState<'data' | 'edit' | null>(null), [transition, setTransition] = useState<string | null>(null), [error, setError] = useState<unknown>();
  const editable = e.canManageSimulation && e.state !== 'FINALIZADA', closing = transition === 'FINALIZE_EMERGENCY';
  const blocked = Boolean(e.summary?.reservations || e.summary?.pendingDispatches);
  const communities = e.progress?.communities ?? [];
  const points = communities.map(c => ({ ...c, zone: '', population: null, risk: 'SIN_EVALUAR', priority: 'SIN_EVALUAR' }));
  const current = communities.find(c => c.id === (selected || e.progress?.selectedCommunityId)) ?? communities[0];
  const statuses = Object.fromEntries(communities.map(c => [c.id, participantActivity(c.summary)]));
  const currentStatus = participantActivity(current?.summary), summary = current?.summary;
  const operations = e.progress?.operations ?? [];
  const selectionLoading = current?.id !== e.progress?.selectedCommunityId;
  const stageCounts = summary ? [
    ['Aporte por definir', summary.unassigned], ['En preparación', summary.preparing], ['Por retirar', summary.pickup],
    ['En traslado', summary.transit], ['Recepción por confirmar', summary.receiptPending], ['Incidencias pendientes', summary.incidents],
  ] as [string, number][] : [];
  return <><Header title={e.name} description={e.location?.reference ?? e.scope?.label} back={path} action={<div className="simulation-detail-actions"><SimulationStatus state={e.state}/><button className="btn secondary" onClick={() => setDialog('data')}>Datos del ejercicio</button></div>}/><ErrorBox error={error}/>
    <div className="operational-map-layout simulation-followup"><section className="operational-map-pane" aria-label="Comunidades participantes">
      {points.length ? <RouteScenarioMap exercisePoint={e.location?.position ? { reference: e.location.reference, position: e.location.position } : undefined} participantView participantStatuses={statuses} config={p.data.map} communes={points} selected={current?.id} onSelect={setSelected} showTerritoryBrowser={false}
        selectionContent={current && <><small>{e.name}</small><strong>{current.name}</strong><span className={`participant-state ${currentStatus.key}`}>{currentStatus.label}</span></>}/>
        : <Empty title="Sin comunidades participantes"/>}
      {points.length > 0 && <div className="participant-key" aria-label="Actividad de las comunidades">{Object.entries(participantStates).map(([key, state]) => <span key={key} className={`participant-state ${key}`}>{state.label}</span>)}</div>}
    </section><section className="map-work-selection" aria-label="Actividad de la comunidad">
      {current && <><div className="simulation-participant-header"><h2>{current.name}</h2><span className={`participant-state ${currentStatus.key}`}>{currentStatus.label}</span></div>
        {communities.length > 1 && <label>Comunidad<select value={current.id} onChange={event => setSelected(event.target.value)}>{communities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        {selectionLoading ? <p role="status">Actualizando…</p> : <>
          {stageCounts.some(([, count]) => count > 0) && <dl className="simulation-stage-counts">{stageCounts.filter(([, count]) => count > 0).map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>}
          {operations.length > 0 && <details className="simulation-activity"><summary>Ver atención registrada</summary>{operations.map(r => <article className="simulation-operation" key={r.id}><div><strong>{r.code}</strong><Badge state={r.state}/></div><p>{[r.unassigned && 'Aporte pendiente', r.preparing > 0 && 'Preparación', r.pickup > 0 && 'Retiro pendiente', r.transit > 0 && 'Traslado', r.receiptPending > 0 && 'Recepción pendiente', r.incidents > 0 && 'Incidencia pendiente', r.state === 'ATENDIDA' && 'Ayuda recibida'].filter(Boolean).join(' · ')}</p></article>)}<WorkspacePagination data={p.data} collection="simulationOperations"/></details>}
        </>}
      </>}
    </section></div>
    {editable && <div className="simulation-controls"><button className="btn secondary" disabled={p.busy || (e.state === 'CONCILIACION' && blocked)} onClick={() => setTransition(e.state === 'ACTIVA' ? 'CLOSE_EMERGENCY_ASSIGNMENTS' : 'FINALIZE_EMERGENCY')}>{e.state === 'ACTIVA' ? 'Pasar a cierre' : 'Finalizar simulacro'}</button>{e.state === 'CONCILIACION' && blocked && <p className="field-hint">Aún hay aportes o traslados pendientes.</p>}</div>}
    {dialog && <AdminDetails title={dialog === 'edit' ? 'Editar ejercicio' : 'Datos del ejercicio'} busy={p.busy} close={() => setDialog(null)}>
      {dialog === 'edit' && editable ? <EmergencyFields {...p} initial={e} saved={() => setDialog('data')}/> : <>
        <Meta items={[["Nombre", e.name], ["Tipo", p.data.hazardTypes?.[e.hazardType ?? ''] ?? 'Sin clasificar'], ["Distritos", e.districts?.map(a => a.label).join("; ") ?? e.scope?.label], ["Lugar", e.location?.reference], ["Inicio", date(e.registeredAt ?? e.startAt)], ["Estado", <SimulationStatus state={e.state}/>], ["Comunidades participantes", communities.length]]}/>
        <p>{e.description}</p>{editable && <button className="btn secondary" disabled={p.busy} onClick={() => setDialog('edit')}>Editar ejercicio</button>}
        {Boolean(e.history?.length) && <section className="admin-detail-section"><h3>Historial</h3>{e.history!.slice().reverse().map(h => <p key={h.id}>{date(h.at)} · {h.actor.name}<br/>{h.reason}</p>)}</section>}
      </>}
    </AdminDetails>}
    {transition && <ConfirmDialog title={closing ? 'Finalizar simulacro' : 'Pasar el simulacro a cierre'} label={closing ? 'Finalizar simulacro' : 'Iniciar cierre'} busy={p.busy} onClose={() => setTransition(null)} onConfirm={async () => { try { await p.command(transition, { id: e.id, version: e.version ?? 1, reason: closing ? 'Fin del ejercicio con operaciones resueltas.' : 'Fin de la captura del ejercicio; continúa la resolución de pendientes.' }, { emergencyContext: e.id }); setTransition(null); } catch (error) { setError(error); setTransition(null); } }}><p>{closing ? `Se conservará el informe del ejercicio.${e.summary?.unsatisfiedRequests ? ` Quedarán ${e.summary.unsatisfiedRequests} solicitudes con ayuda pendiente en el informe.` : ''}` : 'No se admitirán nuevas solicitudes o aportes. Los participantes podrán completar las operaciones ya comprometidas.'}</p></ConfirmDialog>}
  </>;
}

function ReportedEventDetail(p: PageProps & { event: Emergency }) {
  const e = p.event;
  return <><Header title={e.name} description={`${p.data.hazardTypes?.[e.hazardType ?? ''] ?? 'Peligro sin clasificar'} · ${e.scope?.label ?? 'Territorio sin precisar'}`} back={basePath(p)} action={<Badge state={e.state}/>}/>
    <Panel title="Seguimiento"><div className="emergency-balances"><div><strong>{e.summary?.requests ?? 0}</strong><span>Solicitudes</span></div><div><strong>{e.summary?.unsatisfiedRequests ?? 0}</strong><span>Con ayuda pendiente</span></div><div><strong>{e.summary?.reservations ?? 0}</strong><span>Aportes por completar</span></div><div><strong>{e.summary?.pendingDispatches ?? 0}</strong><span>Traslados pendientes</span></div></div><Link className="btn secondary" to={`/defensa-civil/informes?emergency=${e.id}`}>Consultar reportes</Link></Panel>
    <details className="details"><summary>Datos del ejercicio</summary><p>{e.description}</p><Meta items={[["Inicio", date(e.registeredAt ?? e.startAt)], ...(!e.simulation ? [["Fuente", e.source?.reference ?? 'Sin declarar'], ["Referencia", e.location?.reference ?? 'Sin precisar']] as [string, string][] : [])]}/></details>
    {Boolean(e.history?.length) && <details className="details"><summary>Historial de cambios</summary>{e.history!.slice().reverse().map(h => <p key={h.id}>{date(h.at)} · {h.actor.name}<br/>{h.reason}</p>)}</details>}
  </>;
}
