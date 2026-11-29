import { assignmentNeedsPreparation } from '../shared/assignment-state.mjs';
import './ngo.css';
import { QuickChips } from './QuickChips';
import { selectedRows, ngoAttentionTasks } from './workspace-selection';
import { WorkspacePagination, useWorkspaceFilter } from './WorkspaceControls';
import { ReservationActions, InventoryActions, ProposalRecovery, DispatchActions } from './StabilizationActions';
import { useDraft } from './useDraft';
import IntegerInput from './IntegerInput';
import { useEffect, useState } from 'react';
import { Plus, ArrowRight } from 'lucide-react';
import type { PageProps, Line } from './types';
import { Header, Panel, Empty, Alert, ErrorBox, FieldError, Badge, Table, Cell, LineTable, LineItems, Link, ActionLink, ConfirmDialog, Timeline, date, productName, unit, communeName, navigate } from './ui';
import Missing from './Missing';
import { ApiError } from './api';
import { OngNeedsMap } from './OperationalMaps';
import DeliveryDestination from './DeliveryDestination';
import NgoStatus from './NgoStatus';
import { donationStockImpact } from './donation-stock';
import { canNgo } from './ngo-permissions';
import { CommunityDialog as NgoDialog, CommunityResult as NgoResult } from './CommunityFeedback';
import { contributionErrors, contributionSignature, preparationSignature, receiptStatus, receiptTitle, ngoMapContext } from './ngo-workflow';

export function OngDashboard({ data }: PageProps) {
  const context = data.workspace.emergencyContext ?? 'all';
  const [selection, setSelection] = useState({ id: '', context });
  const [mapOpen, setMapOpen] = useState(false), [mapViewed, setMapViewed] = useState(false), [mapDialog, setMapDialog] = useState(false);
  const tasks = data.workspace.tasks, summary = data.workspace.summary;
  const proposals = selectedRows(data.proposals, tasks?.proposals);
  const needs = selectedRows(data.requests, tasks?.requests).filter(r => r.balance.some(l => l.unassigned > 0) && (r.emergencyId == null || data.emergencies.some(e => e.id === r.emergencyId && e.state === 'ACTIVA')));
  const recovery = proposals.filter(p => p.recoverable && p.state !== 'PENDIENTE');
  const assignments = selectedRows(data.assignments, tasks?.assignments).filter(assignment => assignmentNeedsPreparation(assignment) || assignment.issues?.length);
  const attention = ngoAttentionTasks(data), recoverable = summary.recoverableProposals ?? recovery.length;
  const preparationPending = summary.pendingAuthorization > 0 || summary.affectedReservations > 0 || assignments.length > 0;
  const inventory = canNgo(data, 'inventory'), contributions = canNgo(data, 'contributions'), deliveries = canNgo(data, 'deliveries');
  const needsWarehouse = !data.warehouses.some(w => w.active !== false);
  const firstTask = attention[0]?.id ?? assignments[0]?.id ?? needs[0]?.id ?? recovery[0]?.id;
  const showSetup = data.ngoAccessVersion && !summary.pendingProposals && !preparationPending && !recoverable && (needsWarehouse || !summary.lots);
  const locations = [...attention, ...assignments, ...needs.map(r => ({ id: r.id, requestId: r.id, warehouseId: '', lines: r.lines })), ...recovery, ...data.dispatches];
  const firstId = locations[0]?.id ?? '';
  const selected = selection.context === context ? selection.id || firstId : firstId;
  useEffect(() => {
    if (selection.context !== context || !selection.id && firstId) {
      setSelection({ id: firstId, context });
      if (selection.context !== context) { setMapOpen(false); setMapViewed(false); setMapDialog(false); }
    }
  }, [context, firstId, selection.context, selection.id]);
  const current = selected ? locations.find(item => item.id === selected) : locations[0];
  const missingSelection = Boolean(selected && !current);
  const selectedDispatch = data.dispatches.find(d => d.id === current?.id);
  const request = data.requests.find(r => r.id === current?.requestId);
  const { warehouse, origin, route } = ngoMapContext(data, current?.warehouseId, selectedDispatch);
  if (new URLSearchParams(location.search).has('map')) return <><Header title="Mapa de solicitudes" back="/ong/dashboard"/>{data.workspace.screen.includes('map=1') ? <OngNeedsMap data={data}/> : <p role="status">Cargando mapa…</p>}</>;
  function selectLocation(id: string) {
    setSelection({ id, context });
    if (window.matchMedia('(max-width: 760px)').matches) setMapDialog(true);
    else { setMapOpen(true); setMapViewed(true); }
  }
  const task = (id: string, requestId: string, lines: Line[], to: string, action: string) => {
    const target = data.requests.find(r => r.id === requestId);
    const community = communeName(data, target?.communeId ?? '');
    const warehouse = data.warehouses.find(w => w.id === locations.find(item => item.id === id)?.warehouseId);
    const next = id === firstTask;
    return <article className={`ngo-task${next ? ' ngo-task-next' : ''}${mapOpen && current?.id === id ? ' selected' : ''}`} key={id}>
      <div className="ngo-task-info">
        <strong>{community}</strong>
        <div className="ngo-task-products">{lines.map(line => <span key={line.productId}><strong>{line.quantity}</strong> {productName(data, line.productId)} <small>{unit(data, line.productId)}</small></span>)}</div>
        {warehouse && <small>{warehouse.name}</small>}
      </div>
      <div className="ngo-task-actions">
        <Link to={to} className={next ? 'btn primary' : 'btn secondary'}>{action}</Link>
        {target && <button type="button" className="btn text ngo-locate-btn" aria-label={`Ubicar ${community}, ${target.code}`} onClick={() => selectLocation(id)}>Ver ubicación</button>}
      </div>
    </article>;
  };
  const map = request && <DeliveryDestination key={`${current?.id}`} data={data} operation={selectedDispatch ?? request} origin={origin} originLabel={origin ? warehouse?.name : undefined} route={route} compact presentation="inline"/>;
  const distinctRecovery = recovery.filter(p => !needs.some(n => n.id === p.requestId));
  const showMapColumn = Boolean((request && firstTask && mapOpen) || missingSelection);
  return <div className={showMapColumn ? 'ngo-home-shell is-wide' : 'ngo-home-shell'}><Header title="Inicio"/>
    {showSetup && !firstTask && <NgoSetup needsWarehouse={needsWarehouse} inventory={inventory}/>}
    <div className={`ngo-home-layout${showMapColumn ? '' : ' without-map'}`}><div className="ngo-work-queue">
      {attention.length > 0 && <section className="ngo-attention" aria-label="Entregas que requieren atención"><div className="ngo-queue-heading"><h2>Revisar entregas</h2></div>{attention.map(x => task(x.id, x.requestId, x.lines, `/ong/despachos/${x.id}`, x.pendingReturn ? 'Ver devolución' : x.pendingHandoff ? 'Ver transferencia' : x.state === 'INTERRUMPIDO' ? 'Ver incidencia' : 'Ver diferencias'))}</section>}
      {preparationPending && <section><div className="ngo-queue-heading"><h2>{summary.affectedReservations > 0 ? 'Productos por revisar' : 'Productos por preparar'}</h2><ActionLink to="/ong/asignaciones">Ver todos</ActionLink></div>{assignments.slice(0, 3).map(a => task(a.id, a.requestId, a.lines, `/ong/asignaciones/${a.id}`, a.issues?.length ? 'Revisar productos' : deliveries ? 'Preparar ayuda' : 'Ver aporte'))}{!assignments.length && <ActionLink to="/ong/asignaciones">Ver aportes confirmados</ActionLink>}</section>}
      {summary.unassigned > 0 && <section><div className="ngo-queue-heading"><h2>Necesidades por cubrir</h2><ActionLink to="/ong/solicitudes">Ver todas</ActionLink></div>{needs.slice(0, 3).map(r => task(r.id, r.id, r.balance.filter(l => l.unassigned > 0).map(l => ({ productId: l.productId, quantity: l.unassigned })), `/ong/solicitudes/${r.id}`, contributions ? 'Apoyar' : 'Ver solicitud'))}</section>}
      {recoverable > 0 && (distinctRecovery.length > 0 || !needs.length
        ? <section><div className="ngo-queue-heading"><h2>Recomendaciones anteriores</h2><ActionLink to="/ong/propuestas?tab=recoverable">Ver todas</ActionLink></div>{(distinctRecovery.length ? distinctRecovery : recovery).slice(0, 3).map(p => task(p.id, p.requestId, p.lines, `/ong/propuestas/${p.id}`, contributions ? 'Retomar solicitud' : 'Ver solicitud'))}{!recovery.length && <ActionLink to="/ong/propuestas?tab=recoverable">Ver solicitudes para retomar</ActionLink>}</section>
        : <details className="ngo-more-views ngo-recoverable-fold"><summary>Recomendaciones anteriores ({recoverable})</summary>{recovery.slice(0, 3).map(p => task(p.id, p.requestId, p.lines, `/ong/propuestas/${p.id}`, contributions ? 'Retomar solicitud' : 'Ver solicitud'))}<ActionLink to="/ong/propuestas?tab=recoverable">Ver todas las recomendaciones</ActionLink></details>)}
      {!summary.unassigned && !preparationPending && !recoverable && !attention.length && !needsWarehouse && summary.lots > 0 && <div className="ngo-empty-work"><p>No hay solicitudes ni salidas pendientes.</p><ActionLink to="/ong/solicitudes">Consultar necesidades verificadas</ActionLink></div>}
      {showSetup && firstTask && <NgoSetup needsWarehouse={needsWarehouse} inventory={inventory} secondary/>}
      {(summary.preparedPickups ?? 0) > 0 && <Link className="ngo-tracking-link" to="/ong/asignaciones">Ver ayuda preparada<ArrowRight size={16}/></Link>}
      {(summary.pendingWithdrawal > 0 || summary.inTransit > 0 || summary.arrived > 0 ) && <Link className="ngo-tracking-link" to="/ong/despachos">Ver seguimiento de entregas<ArrowRight size={16}/></Link>}
    </div>{request && firstTask && <aside className="ngo-home-map">
      <details open={mapOpen} onToggle={event => {
        const open = event.currentTarget.open;
        setMapOpen(open);
        if (open) setMapViewed(true);
      }}>
        <summary>Ubicación de la solicitud seleccionada</summary>
        {mapViewed && <>{(selectedDispatch?.destination ?? request.destination)?.name !== communeName(data, request.communeId) && <h2>{communeName(data, request.communeId)}</h2>}{map}</>}
        <Link className="btn text" to="/ong/dashboard?map=1">Mapa de todas las solicitudes</Link>
      </details>
    </aside>}{missingSelection && <aside className="ngo-home-map"><p>La selección quedó fuera de esta lista.</p><button type="button" className="btn secondary" onClick={() => setSelection({ id: '', context })}>Ver primer pendiente</button></aside>}</div>
    {mapDialog && request && <NgoDialog title={communeName(data, request.communeId)} close={() => setMapDialog(false)} map>{map}</NgoDialog>}
  </div>;
}
function NgoSetup({ needsWarehouse, inventory, secondary = false }: { needsWarehouse: boolean; inventory: boolean; secondary?: boolean }) {
  return <section className="ngo-setup">
    <h2>{needsWarehouse ? 'Registra el primer almacén' : 'Registra los productos disponibles'}</h2>
    {inventory
      ? <Link className={secondary ? 'btn secondary' : 'btn primary'} to={needsWarehouse ? '/ong/almacenes' : '/ong/inventario/ingresos/nuevo'}>{needsWarehouse ? 'Registrar almacén' : 'Registrar ingreso'}</Link>
      : <p>El equipo de inventario puede completar este paso.</p>}
  </section>;
}

export function NgoRequestsPage({ data }: PageProps) {
  const action = canNgo(data, 'contributions') ? 'Apoyar esta necesidad' : 'Ver solicitud';
  return <div className="ngo-list-shell"><Header title="Atender"/><ContributionNavigation active="needs"/>
    {data.requests.length ? <ul className="ngo-needs-list">{data.requests.map((request, index) => <li key={request.id}>
      <div className="ngo-need">
        <h2>{communeName(data, request.communeId)}</h2>
        <LineItems data={data} lines={request.balance.filter(line => line.unassigned > 0).map(line => ({ productId: line.productId, quantity: line.unassigned }))}/>
        {request.priority === 'Alta' && <small className="ngo-priority">Prioridad alta</small>}
      </div>
      <Link className={index === 0 ? 'btn primary ngo-need-cta' : 'btn secondary ngo-need-cta'} to={`/ong/solicitudes/${request.id}`}>{action}</Link>
    </li>)}</ul> : <Empty title="No hay necesidades pendientes"/>}
    <ContributionMore active="needs"/>
  </div>;
}
function ContributionNavigation({ active }: { active: 'needs' | 'pending' | 'confirmed' | 'history' | 'recoverable' }) {
  return <nav className="tabs contribution-nav" aria-label="Solicitudes">
    <Link to="/ong/solicitudes" className={active === 'needs' ? 'active' : ''}>Por atender</Link>
    <Link to="/ong/asignaciones" className={active === 'confirmed' ? 'active' : ''}>Con aporte</Link>
  </nav>;
}
function ContributionMore({ active }: { active: 'needs' | 'pending' | 'confirmed' | 'history' | 'recoverable' }) {
  const secondary = ['pending', 'recoverable', 'history'].includes(active);
  return <details className="ngo-more-views" open={secondary}>
    <summary>Otras vistas</summary>
    <div className="ngo-more-links">
      <Link to="/ong/propuestas" className={active === 'pending' ? 'active' : ''}>Recomendadas</Link>
      <Link to="/ong/propuestas?tab=recoverable" className={active === 'recoverable' ? 'active' : ''}>Para retomar</Link>
      <Link to="/ong/propuestas?tab=history" className={active === 'history' ? 'active' : ''}>Historial</Link>
    </div>
  </details>;
}
export function ProposalsPage({ data }: PageProps) {
  const [tab] = useWorkspaceFilter('tab', 'pending'), rows = data.proposals.filter(p => tab === 'recoverable' ? p.state === 'EXPIRADA' : tab === 'pending' ? p.state === 'PENDIENTE' : p.state !== 'PENDIENTE');
  return <><Header title="Solicitudes"/><ContributionNavigation active={tab === 'recoverable' ? 'recoverable' : tab === 'pending' ? 'pending' : 'history'}/>
    {rows.length ? <ul className="ngo-needs-list">{rows.map(p => {
      const request = data.requests.find(r => r.id === p.requestId)!;
      return <li key={p.id}>
        <div className="ngo-need">
          <h2>{communeName(data, request.communeId)}</h2>
          <LineItems data={data} lines={p.lines}/>
          <small>{request.priority === 'Alta' && 'Prioridad alta · '}{request.code} · {data.warehouses.find(w => w.id === p.warehouseId)?.name}</small>
        </div>
        <div className="ngo-row-end"><NgoStatus state={p.state}/><ActionLink to={`/ong/propuestas/${p.id}`}>{p.state === 'PENDIENTE' ? canNgo(data, 'contributions') ? 'Responder' : 'Ver' : p.state === 'EXPIRADA' && p.recoverable ? 'Retomar' : 'Ver'}</ActionLink></div>
      </li>;
    })}</ul> : <Empty title={tab === 'recoverable' ? 'Sin solicitudes para retomar' : tab === 'pending' ? 'Sin recomendaciones pendientes' : 'Sin historial'}/>}
  </>;
}
export function ProposalDetail({ data, command, busy, id, embedded = false }: PageProps & { id: string; embedded?: boolean }) {
  const proposal = data.proposals.find(p => p.id === id);
  const [draftId] = useState(`${data.user.id}:${data.user.entityId}:contribution:${id}:${proposal?.requestVersion ?? 0}:${proposal?.inventoryRevision ?? 0}`);
  const [draft, setDraft, clear, warning] = useDraft(draftId, { lines: proposal?.lines.map(line => ({ ...line })) ?? [], reason: '', rejectionKind: 'TEMPORAL' });
  const [review, setReview] = useState<{ kind: 'approve' | 'reject'; lines: Line[]; reason: string; rejectionKind: string; signature: string }>();
  const [error, setError] = useState<unknown>();
  if (!proposal) return <Missing/>;
  const request = data.requests.find(r => r.id === proposal.requestId)!;
  const pending = proposal.state === 'PENDIENTE' && canNgo(data, 'contributions');
  const stock = data.warehouseStock.filter(s => s.warehouseId === proposal.warehouseId);
  const impact = donationStockImpact(stock, review?.lines ?? draft.lines);
  const lowStock = impact.filter(row => row.low);
  const signature = contributionSignature(data, proposal);
  const changed = Boolean(review && (proposal.state !== 'PENDIENTE' || !canNgo(data, 'contributions') || review.kind === 'approve' && review.signature !== signature));
  function prepare(kind: 'approve' | 'reject') {
    if (busy || !pending) return;
    const fields = kind === 'approve' ? contributionErrors(data, proposal!, draft.lines) : {};
    if (Object.keys(fields).length) { setError(new ApiError('Revisa los campos señalados.', 422, fields)); return; }
    setError(undefined); setReview(structuredClone({ kind, lines: draft.lines, reason: draft.reason, rejectionKind: draft.rejectionKind, signature }));
  }
  async function decide() {
    if (!review || busy || changed) return;
    try { const result = await command('DECIDE_PROPOSAL', { id, lines: review.lines, reject: review.kind === 'reject', reason: review.kind === 'reject' ? draft.reason : review.reason, rejectionKind: review.kind === 'reject' ? draft.rejectionKind : review.rejectionKind, retryMinutes: 60 }, { draftKeys: [`alivia:draft:${draftId}`], feedback: 'local' }); clear(); setReview(undefined); if (!embedded) navigate(result.id ? `/ong/asignaciones/${result.id}` : '/ong/propuestas'); }
    catch (error) { setError(error); }
  }
  return <>{!embedded && <Header title={`Solicitud ${request.code}`} description={communeName(data, request.communeId)} back="/ong/propuestas" action={<NgoStatus state={proposal.state}/>}/>}
    {warning && <Alert tone="warning">{warning}</Alert>}<ProposalRecovery data={data} command={command} busy={busy} id={id}/>
    <section className="ngo-contribution"><div className="ngo-cargo-heading"><h2>{pending ? '¿Cuánto puedes aportar?' : 'Cantidades sugeridas'}</h2><span>{data.warehouses.find(w => w.id === proposal.warehouseId)?.name ?? 'Almacén no disponible'}</span></div>
      <Table columns={pending ? ['Producto', 'Por cubrir', 'Disponible', 'Aportar'] : ['Producto', 'Cantidad sugerida']}>{proposal.lines.map(line => {
        const index = draft.lines.findIndex(item => item.productId === line.productId), quantity = draft.lines[index]?.quantity ?? 0;
        const available = stock.find(s => s.productId === line.productId)?.available ?? 0, unassigned = request.balance.find(b => b.productId === line.productId)?.unassigned ?? 0;
        return <tr key={line.productId}><Cell label="Producto"><strong>{productName(data, line.productId)}</strong><small>{unit(data, line.productId)}</small></Cell>{pending ? <><Cell label="Por cubrir" className="numeric">{unassigned}</Cell><Cell label="Disponible" className="numeric">{available}</Cell><Cell label="Aportar"><IntegerInput aria-label={`Aporte ${productName(data, line.productId)}`} id={`donation-${line.productId}`} min={0} max={Math.min(line.quantity, available, unassigned)} disabled={busy} value={quantity} onValueChange={value => setDraft({ ...draft, lines: draft.lines.map(item => item.productId === line.productId ? { ...item, quantity: Number(value) } : item) })}/>{line.quantity < Math.min(available, unassigned) && <small>Tope de este aporte: {line.quantity}</small>}<FieldError error={error} field={`lines.${index}.quantity`}/></Cell></> : <Cell label="Cantidad sugerida" className="numeric">{line.quantity}</Cell>}</tr>;
      })}</Table><FieldError error={error} field="lines"/>
    </section>
    {!review && <ErrorBox error={error}/>}
    {pending && <div className="ngo-operation-actions"><button type="button" className="btn secondary" disabled={busy} onClick={() => prepare('reject')}>No puedo aportar</button><button id="operation-primary" type="button" className="btn primary" disabled={busy} onClick={() => prepare('approve')}>Confirmar aporte</button></div>}
    {!pending && proposal.decisionReason && <p className="ngo-decision-reason">Motivo: {proposal.decisionReason}</p>}
    {review && <ConfirmDialog title={review.kind === 'reject' ? 'No aportar a esta necesidad' : 'Confirmar aporte'} label={review.kind === 'reject' ? 'Confirmar decisión' : 'Confirmar y reservar'} resultFocus="local" busy={busy} danger={review.kind === 'reject'} confirmDisabled={changed || review.kind === 'reject' && !draft.reason.trim()} onClose={() => { setReview(undefined); setError(undefined); }} onConfirm={decide}>
      <ErrorBox error={error}/>{changed && <Alert tone="warning">La propuesta o la disponibilidad cambió. Vuelve a revisar las cantidades; tu borrador se conserva.</Alert>}
      <p><strong>{communeName(data, request.communeId)}</strong></p>{review.kind === 'reject' ? <><label>Disponibilidad<select disabled={busy} value={draft.rejectionKind} onChange={e => setDraft({ ...draft, rejectionKind: e.target.value })}><option value="TEMPORAL">Revisar de nuevo en 60 minutos</option><option value="PERMANENTE">No atender esta necesidad</option></select></label><QuickChips label="Motivos frecuentes" options={['Sin stock ahora', 'Sin transporte', 'Fuera de zona']} value={draft.reason} onSelect={reason => setDraft({ ...draft, reason })}/><label>Motivo<input required disabled={busy} maxLength={2000} value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })}/><FieldError error={error} field="reason"/></label></> : <><LineItems data={data} lines={review.lines.filter(line => line.quantity > 0)}/>{lowStock.length > 0 && <Alert tone="warning">{lowStock.map(item => `${productName(data, item.productId)}: quedarán ${item.remaining} disponibles`).join(' · ')}</Alert>}<p>Quedarán reservadas para la comunidad.</p></>}
    </ConfirmDialog>}
  </>;
}
export function AssignmentsPage({ data }: PageProps) {
  return <><Header title="Solicitudes"/><ContributionNavigation active="confirmed"/>
    {data.assignments.length ? <ul className="ngo-needs-list">{data.assignments.map(a => {
      const request = data.requests.find(r => r.id === a.requestId)!;
      const needsPrep = assignmentNeedsPreparation(a) && canNgo(data, 'deliveries');
      return <li key={a.id}>
        <div className="ngo-need">
          <h2>{communeName(data, request.communeId)}</h2>
          <LineItems data={data} lines={a.lines}/>
          <small>{request.code} · {data.warehouses.find(w => w.id === a.warehouseId)?.name}</small>
        </div>
        <div className="ngo-row-end"><NgoStatus state={a.state === 'RESERVADA' && a.preparedAt ? 'PREPARADA' : a.state}/>{needsPrep ? <Link className="btn primary" to={`/ong/asignaciones/${a.id}`}>Preparar ayuda</Link> : <ActionLink to={`/ong/asignaciones/${a.id}`}>Ver aporte</ActionLink>}</div>
      </li>;
    })}</ul> : <Empty title="Sin aportes confirmados" action={<Link className="btn primary" to="/ong/solicitudes">Ver necesidades</Link>}/>}
  </>;
}
export function AssignmentDetail({ data, command, busy, id, embedded = false }: PageProps & { id: string; embedded?: boolean }) {
  const [review, setReview] = useState<{ signature: string; lines: Line[]; version: number }>(), [error, setError] = useState<unknown>();
  const assignment = data.assignments.find(a => a.id === id); if (!assignment) return <Missing/>;
  const request = data.requests.find(r => r.id === assignment.requestId)!, dispatch = data.dispatches.find(x => x.assignmentId === id);
  const signature = preparationSignature(assignment);
  const changed = Boolean(review && (review.signature !== signature || !canNgo(data, 'deliveries')));
  async function authorize() {
    if (!review || busy || changed) return;
    try {
      await command('PREPARE_DELIVERY', { id, confirmed: true, version: review.version }, { feedback: 'local' });
      setReview(undefined);
      if (!embedded) navigate(`/ong/asignaciones/${id}`);
    } catch (error) {
      setError(error);
    }
  }
  return <>{!embedded && <Header title={`Solicitud ${request.code}`} description={communeName(data, request.communeId)} back="/ong/asignaciones" action={<NgoStatus state={assignment.state}/>}/>}
    <section className="ngo-contribution"><div className="ngo-cargo-heading"><h2>{!assignment.preparedAt && !dispatch?.withdrawnAt ? 'Preparar aporte' : 'Aporte confirmado'}</h2><span>{data.warehouses.find(w => w.id === assignment.warehouseId)?.name}</span></div><LineItems data={data} lines={assignment.lines}/></section>
    {!review && <ErrorBox error={error}/>}<ReservationActions data={data} command={command} busy={busy} assignment={assignment}/>
    {assignmentNeedsPreparation(assignment) && !dispatch?.withdrawnAt && canNgo(data, 'deliveries') && <section className="ngo-preparation">
      <div className="ngo-operation-actions"><button id="operation-primary" className="btn primary" disabled={busy || Boolean(assignment.issues?.length)} onClick={() => { setError(undefined); setReview(structuredClone({ signature, lines: assignment.lines, version: assignment.preparationVersion ?? 0 })); }}>Dejar disponible para recojo</button></div>
    </section>}
    {dispatch && !embedded && <Link className="btn primary" to={`/ong/despachos/${dispatch.id}`}>Ver seguimiento<ArrowRight size={17}/></Link>}
    {review && <ConfirmDialog title="Dejar lista para recojo" label="Confirmar" resultFocus="local" busy={busy} confirmDisabled={changed} onClose={() => { setReview(undefined); setError(undefined); }} onConfirm={authorize}><ErrorBox error={error}/>{changed && <Alert tone="warning">La carga cambió. Revisa antes de confirmar.</Alert>}<p>{data.warehouses.find(w => w.id === assignment.warehouseId)?.name} → <strong>{communeName(data, request.communeId)}</strong></p><LineItems data={data} lines={review.lines}/></ConfirmDialog>}
  </>;
}
export function DispatchesPage({ data }: PageProps) {
  return <><Header title="Entregas"/>
    {data.dispatches.length ? <ul className="ngo-needs-list">{data.dispatches.map(x => <li key={x.id}>
      <div className="ngo-need">
        <h2>{communeName(data, x.communeId)}</h2>
        <LineItems data={data} lines={x.lines}/>
        <small>{x.code} · {data.brigades.find(b => b.id === x.brigadeId)?.name ?? 'Sin brigada'}</small>
      </div>
      <div className="ngo-row-end"><NgoStatus state={receiptStatus(data.receipts.find(r => r.dispatchId === x.id), x.state)}/><ActionLink to={`/ong/despachos/${x.id}`}>Ver seguimiento</ActionLink></div>
    </li>)}</ul> : <Empty title="Sin entregas activas" action={<Link className="btn secondary" to="/ong/asignaciones">Ver aportes</Link>}/>}
  </>;
}
export function OngDispatchDetail({ data, command, busy, id, embedded = false }: PageProps & { id: string; embedded?: boolean }) {
  const [managing, setManaging] = useState(false), [message, setMessage] = useState('');
  const x = data.dispatches.find(d => d.id === id); if (!x) return <Missing/>;
  const receipt = data.receipts.find(r => r.dispatchId === id), assignment = data.assignments.find(a => a.id === x.assignmentId);
  const needsReview = Boolean(x.pendingReturn || x.pendingHandoff || x.state === 'INTERRUMPIDO' || receipt?.state === 'CON_OBSERVACIONES');
  const managementCommand: PageProps['command'] = async (type, payload, options) => { const result = await command(type, payload, { ...options, feedback: 'local' }); if (!embedded) setMessage(result.message); setManaging(false); return result; };
  if (assignment && !assignment.preparedAt && !x.withdrawnAt) return <AssignmentDetail data={data} command={command} busy={busy} id={assignment.id} embedded/>;
  const stepIndex = receipt?.final !== false && receipt ? 3 : x.arrivedAt ? 3 : x.withdrawnAt ? 2 : 1;
  return <>{!embedded && <Header title={communeName(data, x.communeId)} back="/ong/despachos" action={<NgoStatus state={receiptStatus(receipt, x.state)}/>}/>}
    <NgoResult message={message}/>
    <ol className="guided-steps" aria-label="Etapa de la entrega">
      <li className={stepIndex > 1 ? 'done' : 'current'}><span>1</span>Preparado</li>
      <li className={stepIndex > 2 ? 'done' : stepIndex === 2 ? 'current' : ''}><span>2</span>En camino</li>
      <li className={stepIndex >= 3 ? 'current' : ''}><span>3</span>Entregado</li>
    </ol>

    {assignment?.issues?.length && !x.withdrawnAt ? <ReservationActions data={data} command={command} busy={busy} assignment={assignment}/> : null}
    <section className="ngo-contribution ngo-delivery"><div className="ngo-cargo-heading"><h2>{x.withdrawnAt ? 'Productos retirados' : 'Productos por recoger'}</h2></div><LineItems data={data} lines={x.lines}/>
      <dl className="ngo-delivery-facts"><div><dt>Brigada</dt><dd>{data.brigades.find(b => b.id === x.brigadeId)?.name ?? 'Por asignar'}</dd></div><div><dt>Retiro</dt><dd>{x.withdrawnAt ? date(x.withdrawnAt) : 'Pendiente'}</dd></div><div><dt>Llegada</dt><dd>{x.arrivedAt ? date(x.arrivedAt) : 'Pendiente'}</dd></div></dl>
    </section>
    {receipt && <Panel title={receiptTitle(receipt)}><p className="ngo-receipt-date">{date(receipt.confirmedAt)}</p><Table columns={['Producto', 'Enviado', 'Conforme', 'Diferencia']}>{receipt.lines.map(l => <tr key={l.productId}><Cell label="Producto">{productName(data, l.productId)}<small>{unit(data, l.productId)}</small></Cell><Cell label="Enviado" className="numeric">{x.lines.find(s => s.productId === l.productId)?.quantity}</Cell><Cell label="Conforme" className="numeric highlight">{l.conforming}</Cell><Cell label="Diferencia">{l.missing + l.damaged + l.wrong}<small>{l.reason}</small></Cell></tr>)}</Table></Panel>}
    <button type="button" className={`btn ${needsReview ? 'primary' : 'secondary'}`} onClick={() => setManaging(true)}>{x.pendingReturn ? 'Verificar devolución' : needsReview ? 'Revisar incidencia' : 'Gestionar entrega'}</button>
    {managing && <NgoDialog title="Gestionar entrega" busy={busy} close={() => setManaging(false)}>
      {!x.withdrawnAt && assignment && <ReservationActions data={data} command={managementCommand} busy={busy} assignment={assignment}/>}
      <DispatchActions data={data} command={managementCommand} busy={busy} dispatch={x}/>
      <details className="details"><summary>Datos de la autorización</summary><p>{date(x.createdAt)}</p>{x.authorizedLines && <LineTable data={data} lines={x.authorizedLines} label="Cantidad autorizada"/>}</details>
    </NgoDialog>}
    {!embedded && <ActionLink to={`/ong/asignaciones/${x.assignmentId}`}>Ver aporte confirmado</ActionLink>}
  </>;
}
function InventoryList({ data, rows = data.stock }: { data: PageProps['data']; rows?: PageProps['data']['stock'] }) {
  return <ul className="ngo-stock-list">{rows.map(stock => <li key={stock.productId}>
    <div className="ngo-stock-info">
      <strong>{productName(data, stock.productId)}</strong>
      <small>{stock.available} disponibles · {stock.reserved} reservados · {unit(data, stock.productId)}</small>
    </div>
    <ActionLink to={`/ong/inventario/productos/${stock.productId}`}>Ver</ActionLink>
  </li>)}</ul>;
}
export function InventoryPage(p: PageProps) {
  const { data } = p;
  const [entry, setEntry] = useState(false), [message, setMessage] = useState('');
  const hasStock = (stock: PageProps['data']['stock'][number]) => stock.physical > 0 || stock.reserved > 0 || Boolean(stock.unusablePhysical);
  const current = data.stock.filter(hasStock), empty = data.stock.filter(stock => !hasStock(stock));
  const hasWarehouse = data.warehouses.some(w => w.active !== false);
  return <div className="ngo-list-shell"><Header title="Inventario" action={canNgo(data, 'inventory') && (hasWarehouse ? <button className="btn primary" disabled={p.busy} onClick={() => setEntry(true)}><Plus size={17}/>Registrar ingreso</button> : <Link className="btn primary" to="/ong/almacenes">Registrar almacén</Link>)}/>
    <nav className="ngo-inventory-nav"><span aria-current="page">Inventario</span><Link to="/ong/almacenes">Almacenes</Link></nav><NgoResult message={message}/>
    {current.length ? <InventoryList data={data} rows={current}/> : <p className="empty-inline">{data.workspace.summary.lots ? 'Sin existencias disponibles.' : 'Sin existencias registradas.'}</p>}
    {empty.length > 0 && data.workspace.summary.lots > 0 && <details className="dashboard-stock"><summary>Sin existencias ({empty.length})</summary><InventoryList data={data} rows={empty}/></details>}
    {entry && <NgoDialog title="Registrar ingreso" busy={p.busy} close={() => setEntry(false)}><StockEntry {...p} embedded cancel={() => setEntry(false)} saved={text => { setMessage(text); setEntry(false); }}/></NgoDialog>}
  </div>;
}
export function StockEntry({ data, command, busy, embedded = false, cancel, saved }: PageProps & { embedded?: boolean; cancel?: () => void; saved?: (message: string) => void }) {
  const activeWarehouses = data.warehouses.filter(w => w.active !== false);
  const draftKey = `${data.user.id}:stock-entry${data.ngoAccessVersion ? ':' + data.user.entityId : ''}`;
  const [draft, setDraft, clear, warning] = useDraft(draftKey, { productId: '', quantity: '', warehouseId: activeWarehouses.length === 1 ? activeWarehouses[0].id : '', batch: '', expiry: '' });
  const [review, setReview] = useState<{ productId: string; warehouseId: string; quantity: number; batch: string; expiry: string | null }>(), [error, setError] = useState<unknown>();
  const product = data.products.find(p => p.id === draft.productId);
  const changed = Boolean(review && (!activeWarehouses.some(w => w.id === review.warehouseId) || !canNgo(data, 'inventory')));
  async function save() {
    if (!review || busy || changed) return;
    try { const result = await command('ADD_STOCK', review, { draftKeys: [`alivia:draft:${draftKey}`], ...(embedded ? { feedback: 'local' as const } : {}) }); clear(); if (saved) saved(result.message); else navigate('/ong/inventario'); }
    catch (error) { setError(error); }
  }
  if (!canNgo(data, 'inventory')) return <div className={embedded ? undefined : 'focused-form-shell'}><Header title="Registrar ingreso" back="/ong/inventario"/><Alert>No tienes permiso para registrar ingresos.</Alert></div>;
  if (!activeWarehouses.length) return <div className={embedded ? undefined : 'focused-form-shell'}>{!embedded && <Header title="Registrar ingreso" back="/ong/inventario"/>}<Empty title="Primero registra un almacén" action={<Link className="btn primary" to="/ong/almacenes">Ir a almacenes</Link>}/></div>;
  const content = <>{!embedded && <Header title="Registrar ingreso" back="/ong/inventario"/>}{warning && <Alert tone="warning">{warning}</Alert>}<ErrorBox error={error}/>
    {review ? <div className="ngo-stock-review"><p><strong>{review.quantity} {unit(data, review.productId)} · {productName(data, review.productId)}</strong></p><p>{data.warehouses.find(w => w.id === review.warehouseId)?.name}</p>{review.batch && <p>Lote: {review.batch}</p>}{review.expiry && <p>Vencimiento: {review.expiry}</p>}{changed && <Alert tone="warning">El almacén ya no está disponible. Vuelve a revisar el ingreso.</Alert>}<div className="form-actions"><button className="btn secondary" disabled={busy} onClick={() => { setReview(undefined); setError(undefined); }}>Volver a editar</button><button className="btn primary" disabled={busy || changed} onClick={save}>{busy ? 'Guardando…' : 'Registrar ingreso'}</button></div></div>
    : <form className="community-form ngo-stock-entry" onSubmit={event => { event.preventDefault(); if (busy || !product) return; setError(undefined); setReview(structuredClone({ productId: product.id, warehouseId: draft.warehouseId, quantity: Number(draft.quantity), batch: draft.batch, expiry: product.expires ? draft.expiry : null })); }}>
      <label>Producto<select required value={draft.productId} disabled={busy} onChange={event => setDraft({ ...draft, productId: event.target.value })}><option value="">Selecciona un producto</option>{data.products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
      <label>Cantidad{product ? ` (${product.unit})` : ''}<IntegerInput required min={1} disabled={busy} value={draft.quantity} onValueChange={quantity => setDraft({ ...draft, quantity })} aria-label="Cantidad de ingreso"/><FieldError error={error} field="quantity"/></label>
      <label>Almacén<select required disabled={busy} value={draft.warehouseId} onChange={event => setDraft({ ...draft, warehouseId: event.target.value })}><option value="">Selecciona un almacén</option>{draft.warehouseId && !activeWarehouses.some(w => w.id === draft.warehouseId) && <option value={draft.warehouseId} disabled>Almacén no disponible</option>}{activeWarehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select><FieldError error={error} field="warehouseId"/></label>
      <label>Lote (opcional)<input maxLength={200} disabled={busy} value={draft.batch} onChange={event => setDraft({ ...draft, batch: event.target.value })}/></label>
      {product?.expires && <label>Fecha de vencimiento<input type="date" required disabled={busy} min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)} value={draft.expiry} onChange={event => setDraft({ ...draft, expiry: event.target.value })}/><FieldError error={error} field="expiry"/></label>}
      <div className="form-actions">{cancel ? <button type="button" className="btn secondary" disabled={busy} onClick={cancel}>Cancelar</button> : <Link className="btn secondary" to="/ong/inventario">Salir</Link>}<button className="btn primary" disabled={busy}>Revisar ingreso</button></div>
    </form>}
  </>;
  return embedded ? content : <div className="focused-form-shell">{content}</div>;
}
export function ProductDetail({ data, command, busy, id }: PageProps & { id: string }) {
  const product = data.products.find(p => p.id === id), lots = data.lots.filter(l => l.productId === id), s = data.stock.find(s => s.productId === id);
  const options = data.workspace.lotOptions;
  const [lotId, setLotId] = useState(options[0]?.id ?? ''), [direction, setDirection] = useState<'add' | 'subtract'>('add'), [amount, setAmount] = useState(''), [reason, setReason] = useState(''), [adjusting, setAdjusting] = useState(false), [managing, setManaging] = useState(false), [movementsOpen, setMovementsOpen] = useState(false), [adjustment, setAdjustment] = useState<{ lotId: string; delta: number; reason: string; physical: number; reserved: number }>(), [confirm, setConfirm] = useState(false), [error, setError] = useState<unknown>(null);
  const [savedAdjustment, setSavedAdjustment] = useState('');
  const selectedLot = options.find(l => l.id === lotId);
  const freeStock = selectedLot ? Math.max(0, selectedLot.physical - selectedLot.reserved) : 0;
  const effectiveDirection: 'add' | 'subtract' = direction === 'subtract' && freeStock > 0 ? 'subtract' : 'add';
  const currentLot = options.find(l => l.id === adjustment?.lotId);
  const changedAdjustment = Boolean(adjustment && (!currentLot || currentLot.physical !== adjustment.physical || currentLot.reserved !== adjustment.reserved));
  if (!product || !s) return <Missing/>;
  async function adjust() { if (!adjustment || busy || changedAdjustment) return; try { await command('ADJUST_STOCK', { id: adjustment.lotId, delta: adjustment.delta, reason: adjustment.reason }, { feedback: 'local' }); setConfirm(false); setAdjusting(false); setAmount(''); setDirection('add'); setReason(''); setError(null); setSavedAdjustment('Ajuste registrado.'); } catch (e) { setError(e); } }
  return <><Header title={product.name} description={product.unit} back="/ong/inventario" action={canNgo(data, 'inventory') && lots.length > 0 && <button className="btn secondary" aria-expanded={adjusting} aria-controls="stock-adjustment" onClick={() => setAdjusting(!adjusting)}>{adjusting ? 'Cerrar ajuste' : 'Ajustar stock'}</button>}/><ErrorBox error={!adjusting && !confirm ? error : undefined}/><NgoResult message={savedAdjustment}/>{adjusting && canNgo(data, 'inventory') && <NgoDialog title="Ajustar cantidad del lote" busy={busy} close={() => setAdjusting(false)}><ErrorBox error={confirm ? undefined : error}/><form id="stock-adjustment" className="community-form" onSubmit={e => { e.preventDefault(); const lot = options.find(l => l.id === lotId); if (!lot || !amount) return; const signedDelta = effectiveDirection === 'subtract' ? -Number(amount) : Number(amount); setError(undefined); setAdjustment({ lotId, delta: signedDelta, reason, physical: lot.physical, reserved: lot.reserved }); setConfirm(true); }}><p className="field-hint">Elige si deseas sumar unidades al lote o descontar por merma o daño.</p><div className="form-grid"><label className="full">Lote afectado<select autoFocus value={lotId} onChange={e => { setLotId(e.target.value); setAmount(''); }}>{options.map(l => <option value={l.id} key={l.id}>{l.batch} · físico {l.physical} / reservado {l.reserved}</option>)}</select></label><label>Tipo de ajuste<select value={effectiveDirection} onChange={e => { setDirection(e.target.value === 'subtract' ? 'subtract' : 'add'); setAmount(''); }}><option value="add">Sumar al lote</option><option value="subtract" disabled={freeStock === 0}>{freeStock === 0 ? 'Restar (sin stock libre)' : `Restar por merma o daño (máx. ${freeStock})`}</option></select></label><label>Cantidad ({product.unit})<IntegerInput aria-label={`Cantidad (${product.unit})`} required min={1} max={effectiveDirection === 'subtract' ? freeStock : 1_000_000_000} value={amount} onValueChange={setAmount} placeholder="Ej.: 5"/><FieldError error={error} field="delta"/></label><label className="full">Motivo del ajuste<textarea required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} rows={2}/><FieldError error={error} field="reason"/></label></div><Alert>Nunca puedes descontar por debajo del stock reservado ni dejar un lote en negativo.</Alert><div className="form-actions"><button className="btn secondary" type="button" onClick={() => setAdjusting(false)}>Cancelar ajuste</button><button className="btn primary" disabled={busy}>Revisar ajuste</button></div></form></NgoDialog>}<dl className="ngo-stock-summary"><div><dt>Disponible</dt><dd>{s.available}</dd></div><div><dt>Reservado</dt><dd>{s.reserved}</dd></div><div><dt>Físico utilizable</dt><dd>{s.physical}</dd></div></dl>    {canNgo(data, 'inventory') && <button className="btn secondary ngo-manage-lots" onClick={() => setManaging(true)}>Gestionar lotes y tope</button>}{managing && <NgoDialog title="Gestionar inventario" busy={busy} close={() => setManaging(false)}><InventoryActions data={data} command={command} busy={busy} productId={id}/></NgoDialog>}<Panel title="Lotes y almacenes" subtitle={`Tope por solicitud: ${s.cap === null ? 'sin tope adicional' : `${s.cap} ${product.unit}`}.`}>{lots.length ? <Table columns={['Lote / almacén', 'Vencimiento', 'Condición', 'Físico en lote', 'Reservado']}>{lots.map(l => <tr key={l.id}><Cell label="Lote / almacén"><strong>{l.batch === 'Sin lote' || !l.batch ? 'Sin referencia de lote' : l.batch}</strong><small>{data.warehouses.find(w => w.id === l.warehouseId)?.name}</small></Cell><Cell label="Vencimiento">{l.expiry ?? 'No aplica'}</Cell><Cell label="Condición"><Badge state={l.expiry && l.expiry <= (data.presentationNow ?? new Date().toISOString()).slice(0, 10) ? 'VENCIDO' : l.condition}/></Cell><Cell label="Físico en lote" className="numeric">{l.physical}</Cell><Cell label="Reservado" className="numeric">{l.reserved}</Cell></tr>)}</Table> : <Empty title="Este producto aún no tiene lotes" action={<Link to="/ong/inventario/ingresos/nuevo" className="btn secondary">Registrar ingreso</Link>}/>}<WorkspacePagination data={data} collection="lots"/></Panel>
    <button type="button" className="btn secondary" onClick={() => setMovementsOpen(true)}>Ver movimientos</button>{movementsOpen && <NgoDialog title="Movimientos del producto" close={() => setMovementsOpen(false)}><section><Timeline data={data} events={data.movements}/><WorkspacePagination data={data} collection="movements"/></section></NgoDialog>}
    {confirm && <ConfirmDialog title="Confirmar ajuste de inventario" label="Guardar ajuste" resultFocus="local" confirmDisabled={changedAdjustment} busy={busy} onClose={() => setConfirm(false)} onConfirm={adjust}><ErrorBox error={error}/>{changedAdjustment && <Alert tone="warning">El lote cambió. Vuelve a revisar el ajuste; tus datos se conservan.</Alert>}<p>{product.name} · Lote {options.find(l => l.id === adjustment?.lotId)?.batch}</p><p>Ajuste: <strong>{adjustment && adjustment.delta > 0 ? `+${adjustment.delta}` : adjustment?.delta ?? 0} {product.unit}</strong></p><p>Motivo: {adjustment?.reason}</p></ConfirmDialog>}
  </>;
}
