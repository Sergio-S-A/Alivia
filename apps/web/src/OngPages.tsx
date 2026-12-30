import { assignmentNeedsPreparation } from '@alivia/contracts/assignment-state.mjs';
import './ngo.css';
import { selectedRows, ngoAttentionTasks } from './workspace-selection';
import { WorkspacePagination, setWorkspaceFilters } from './WorkspaceControls';
import { RegionScopeBar } from './RegionScopeBar';
import { departmentLabel, formatAreaLabel } from './peru-departments';
import { ReservationActions, InventoryActions, DispatchActions } from './StabilizationActions';
import { useDraft } from './useDraft';
import IntegerInput from './IntegerInput';
import ExpiryDateInput from './ExpiryDateInput';
import { useEffect, useState } from 'react';
import { Plus, ArrowRight, Search } from 'lucide-react';
import type { PageProps, Line } from './types';
import {
  Header,
  Panel,
  Empty,
  Alert,
  ErrorBox,
  FieldError,
  Badge,
  Table,
  Cell,
  LineTable,
  LineItems,
  Link,
  ActionLink,
  ConfirmDialog,
  Timeline,
  date,
  num,
  productName,
  unit,
  communeName,
  navigate,
} from './ui';
import Missing from './Missing';
import { OngNeedsMap } from './OperationalMaps';
import DeliveryDestination from './DeliveryDestination';
import NgoStatus from './NgoStatus';
import { canNgo } from './ngo-permissions';
import { CommunityDialog as NgoDialog, CommunityResult as NgoResult } from './CommunityFeedback';
import { preparationSignature, receiptStatus, receiptTitle, ngoMapContext } from './ngo-workflow';

export function OngDashboard({ data }: PageProps) {
  const context = data.workspace.emergencyContext ?? 'all';
  const [selection, setSelection] = useState({ id: '', context });
  const [mapOpen, setMapOpen] = useState(false),
    [mapViewed, setMapViewed] = useState(false),
    [mapDialog, setMapDialog] = useState(false);
  const tasks = data.workspace.tasks,
    summary = data.workspace.summary;
  const needs = selectedRows(data.requests, tasks?.requests).filter(
    (r) =>
      r.balance.some((l) => l.unassigned > 0) &&
      (r.emergencyId == null ||
        data.emergencies.some((e) => e.id === r.emergencyId && e.state === 'ACTIVA')),
  );
  const assignments = selectedRows(data.assignments, tasks?.assignments).filter(
    (assignment) => assignmentNeedsPreparation(assignment) || assignment.issues?.length,
  );
  const attention = ngoAttentionTasks(data);
  const preparationPending =
    summary.pendingAuthorization > 0 || summary.affectedReservations > 0 || assignments.length > 0;
  const inventory = canNgo(data, 'inventory'),
    contributions = canNgo(data, 'contributions'),
    deliveries = canNgo(data, 'deliveries');
  const needsWarehouse = !data.warehouses.some((w) => w.active !== false);
  const firstTask = attention[0]?.id ?? assignments[0]?.id ?? needs[0]?.id;
  const showSetup =
    data.ngoAccessVersion && !preparationPending && (needsWarehouse || !summary.lots);
  const locations = [
    ...attention,
    ...assignments,
    ...needs.map((r) => ({ id: r.id, requestId: r.id, warehouseId: '', lines: r.lines })),
    ...data.dispatches,
  ];
  const firstId = locations[0]?.id ?? '';
  const selected = selection.context === context ? selection.id || firstId : firstId;
  useEffect(() => {
    if (selection.context !== context || (!selection.id && firstId)) {
      setSelection({ id: firstId, context });
      if (selection.context !== context) {
        setMapOpen(false);
        setMapViewed(false);
        setMapDialog(false);
      }
    }
  }, [context, firstId, selection.context, selection.id]);
  useEffect(() => {
    if (!firstTask || !firstId) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1100px)').matches) {
      setMapOpen(true);
      setMapViewed(true);
    }
  }, [context, firstId, firstTask]);
  const current = selected ? locations.find((item) => item.id === selected) : locations[0];
  const missingSelection = Boolean(selected && !current);
  const selectedDispatch = data.dispatches.find((d) => d.id === current?.id);
  const request = data.requests.find((r) => r.id === current?.requestId);
  const { warehouse, origin, route } = ngoMapContext(data, current?.warehouseId, selectedDispatch);
  if (new URLSearchParams(location.search).has('map'))
    return (
      <>
        <Header title="Mapa de solicitudes" back="/ong/dashboard" />
        {data.workspace.screen.includes('map=1') ? (
          <OngNeedsMap data={data} />
        ) : (
          <p role="status">Cargando mapa…</p>
        )}
      </>
    );
  function selectLocation(id: string) {
    setSelection({ id, context });
    if (window.matchMedia('(max-width: 760px)').matches) setMapDialog(true);
    else {
      setMapOpen(true);
      setMapViewed(true);
    }
  }
  const task = (id: string, requestId: string, lines: Line[], to: string, action: string) => {
    const target = data.requests.find((r) => r.id === requestId);
    const commune = data.communes.find((c) => c.id === target?.communeId);
    const community = communeName(data, target?.communeId ?? '');
    const place = commune ? formatAreaLabel(commune.administrativeArea, commune.zone) : '';
    const warehouse = data.warehouses.find(
      (w) => w.id === locations.find((item) => item.id === id)?.warehouseId,
    );
    const next = id === firstTask;
    return (
      <article
        className={`ngo-task${next ? ' ngo-task-next' : ''}${mapOpen && current?.id === id ? ' selected' : ''}`}
        key={id}
      >
        <div className="ngo-task-info">
          <strong>{community}</strong>
          {place && <small className="ngo-need-place">{place}</small>}
          <div className="ngo-task-products">
            {lines.slice(0, 3).map((line) => (
              <span key={line.productId}>
                <strong>{line.quantity}</strong> {productName(data, line.productId)}{' '}
                <small>{unit(data, line.productId)}</small>
              </span>
            ))}
            {lines.length > 3 && (
              <small className="community-request-more">+{lines.length - 3} productos más</small>
            )}
          </div>
          {warehouse && <small>{warehouse.name}</small>}
        </div>
        <div className="ngo-task-actions">
          <Link to={to} className={next ? 'btn primary' : 'btn secondary'}>
            {action}
          </Link>
          {target && (
            <button
              type="button"
              className="btn text ngo-locate-btn"
              aria-label={`Ubicar ${community}, ${target.code}`}
              onClick={() => selectLocation(id)}
            >
              Ver ubicación
            </button>
          )}
        </div>
      </article>
    );
  };
  const map = request && (
    <DeliveryDestination
      key={`${current?.id}`}
      data={data}
      operation={selectedDispatch ?? request}
      origin={origin}
      originLabel={origin ? warehouse?.name : undefined}
      route={route}
      compact
      presentation="inline"
    />
  );
  const showMapColumn = Boolean((request && firstTask && mapOpen) || missingSelection);
  return (
    <div className={showMapColumn ? 'ngo-home-shell is-wide' : 'ngo-home-shell'}>
      <Header title="Inicio" />
      {showSetup && !firstTask && (
        <NgoSetup needsWarehouse={needsWarehouse} inventory={inventory} />
      )}
      <div className={`ngo-home-layout${showMapColumn ? '' : ' without-map'}`}>
        <div className="ngo-work-queue">
          {attention.length > 0 && (
            <section className="ngo-attention" aria-label="Entregas que requieren atención">
              <div className="ngo-queue-heading">
                <h2>Revisar entregas</h2>
              </div>
              {attention.map((x) =>
                task(
                  x.id,
                  x.requestId,
                  x.lines,
                  `/ong/despachos/${x.id}`,
                  x.pendingReturn
                    ? 'Ver devolución'
                    : x.pendingHandoff
                      ? 'Ver transferencia'
                      : x.state === 'INTERRUMPIDO'
                        ? 'Ver incidencia'
                        : 'Ver diferencias',
                ),
              )}
            </section>
          )}
          {preparationPending && (
            <section>
              <div className="ngo-queue-heading">
                <h2>
                  {summary.affectedReservations > 0
                    ? 'Productos por revisar'
                    : 'Productos por preparar'}
                </h2>
                <ActionLink to="/ong/asignaciones">Ver todos</ActionLink>
              </div>
              {assignments
                .slice(0, 3)
                .map((a) =>
                  task(
                    a.id,
                    a.requestId,
                    a.lines,
                    `/ong/asignaciones/${a.id}`,
                    a.issues?.length
                      ? 'Revisar productos'
                      : deliveries
                        ? 'Preparar ayuda'
                        : 'Ver aporte',
                  ),
                )}
              {!assignments.length && (
                <ActionLink to="/ong/asignaciones">Ver aportes confirmados</ActionLink>
              )}
            </section>
          )}
          {summary.unassigned > 0 && (
            <section>
              <div className="ngo-queue-heading">
                <h2>Necesidades por cubrir</h2>
                <ActionLink to="/ong/solicitudes">Ver todas</ActionLink>
              </div>
              {needs.slice(0, 3).map((r) =>
                task(
                  r.id,
                  r.id,
                  r.balance
                    .filter((l) => l.unassigned > 0)
                    .map((l) => ({ productId: l.productId, quantity: l.unassigned })),
                  `/ong/solicitudes/${r.id}`,
                  contributions ? 'Apoyar' : 'Ver solicitud',
                ),
              )}
            </section>
          )}
          {!summary.unassigned &&
            !preparationPending &&
            !attention.length &&
            !needsWarehouse &&
            summary.lots > 0 && (
              <div className="ngo-empty-work">
                <p>No hay solicitudes ni salidas pendientes.</p>
                <ActionLink to="/ong/solicitudes">Consultar necesidades verificadas</ActionLink>
              </div>
            )}
          {showSetup && firstTask && (
            <NgoSetup needsWarehouse={needsWarehouse} inventory={inventory} secondary />
          )}
          {(summary.preparedPickups ?? 0) > 0 && (
            <Link className="ngo-tracking-link" to="/ong/asignaciones">
              Ver ayuda preparada
              <ArrowRight size={16} />
            </Link>
          )}
          {(summary.pendingWithdrawal > 0 || summary.inTransit > 0 || summary.arrived > 0) && (
            <Link className="ngo-tracking-link" to="/ong/despachos">
              Ver seguimiento de entregas
              <ArrowRight size={16} />
            </Link>
          )}
        </div>
        {request && firstTask && (
          <aside className="ngo-home-map">
            <details
              open={mapOpen}
              onToggle={(event) => {
                const open = event.currentTarget.open;
                setMapOpen(open);
                if (open) setMapViewed(true);
              }}
            >
              <summary>Ubicación de la solicitud seleccionada</summary>
              {mapViewed && (
                <>
                  {(selectedDispatch?.destination ?? request.destination)?.name !==
                    communeName(data, request.communeId) && (
                    <h2>{communeName(data, request.communeId)}</h2>
                  )}
                  {map}
                </>
              )}
              <Link className="btn text" to="/ong/dashboard?map=1">
                Mapa de todas las solicitudes
              </Link>
            </details>
          </aside>
        )}
        {missingSelection && (
          <aside className="ngo-home-map">
            <p>La selección quedó fuera de esta lista.</p>
            <button
              type="button"
              className="btn secondary"
              onClick={() => setSelection({ id: '', context })}
            >
              Ver primer pendiente
            </button>
          </aside>
        )}
      </div>
      {mapDialog && request && (
        <NgoDialog
          title={communeName(data, request.communeId)}
          close={() => setMapDialog(false)}
          map
        >
          {map}
        </NgoDialog>
      )}
    </div>
  );
}
function NgoSetup({
  needsWarehouse,
  inventory,
  secondary = false,
}: {
  needsWarehouse: boolean;
  inventory: boolean;
  secondary?: boolean;
}) {
  return (
    <section className="ngo-setup">
      <h2>
        {needsWarehouse ? 'Registra el primer almacén' : 'Registra los productos disponibles'}
      </h2>
      {inventory ? (
        <Link
          className={secondary ? 'btn secondary' : 'btn primary'}
          to={needsWarehouse ? '/ong/almacenes' : '/ong/inventario/ingresos/nuevo'}
        >
          {needsWarehouse ? 'Registrar almacén' : 'Registrar ingreso'}
        </Link>
      ) : (
        <p>El equipo de inventario puede completar este paso.</p>
      )}
    </section>
  );
}

export function NgoRequestsPage({ data }: PageProps) {
  const action = canNgo(data, 'contributions') ? 'Apoyar esta necesidad' : 'Ver solicitud';
  const regionSummary = data.workspace.regionSummary;
  const communeLocation = (communeId: string) => {
    const commune = data.communes.find((c) => c.id === communeId);
    return formatAreaLabel(commune?.administrativeArea, commune?.zone);
  };
  return (
    <div className="ngo-list-shell">
      <Header title="Atender" />
      <ContributionNavigation active="needs" />
      <RegionScopeBar summary={regionSummary} label="Filtrar necesidades por departamento" />
      {data.requests.length ? (
        <ul className="ngo-needs-list">
          {data.requests.map((request, index) => {
            const requested = request.balance.reduce((sum, l) => sum + l.requested, 0);
            const covered = request.balance.reduce(
              (sum, l) => sum + Math.min(Math.max(l.approved, l.received), l.requested),
              0,
            );
            const received = request.balance.reduce(
              (sum, l) => sum + Math.min(l.received, l.requested),
              0,
            );
            const coveredPct =
              requested > 0 ? Math.min(100, Math.round((covered / requested) * 100)) : 0;
            const receivedPct =
              requested > 0 ? Math.min(100, Math.round((received / requested) * 100)) : 0;
            const pendingItems = request.balance
              .filter((line) => line.unassigned > 0)
              .map((line) => ({ productId: line.productId, quantity: line.unassigned }));
            const completedCount = request.balance.filter(
              (l) => l.received >= l.requested && l.unsatisfied === 0,
            ).length;
            const place = communeLocation(request.communeId);
            return (
              <li key={request.id}>
                <div className="ngo-need">
                  <div className="ngo-need-head">
                    <h2>{communeName(data, request.communeId)}</h2>
                    {request.priority === 'Alta' && (
                      <span className="badge red">Prioridad alta</span>
                    )}
                  </div>
                  {place && <p className="ngo-need-place">{place}</p>}
                  <p className="community-request-items">
                    {pendingItems.slice(0, 3).map((line) => (
                      <span key={line.productId}>
                        {num(line.quantity)} {productName(data, line.productId)}
                      </span>
                    ))}
                    {pendingItems.length > 3 && (
                      <span className="community-request-more">+{pendingItems.length - 3} más</span>
                    )}
                  </p>
                  {requested > 0 && (
                    <div
                      className="request-preview-progress"
                      aria-label={`Cobertura del paquete: ${coveredPct}%`}
                    >
                      <div className="request-progress-track">
                        <span
                          className="request-progress-committed"
                          style={{ width: `${coveredPct}%` }}
                        />
                        <span
                          className="request-progress-received"
                          style={{ width: `${receivedPct}%` }}
                        />
                      </div>
                      <div className="request-progress-meta">
                        <span>
                          {coveredPct}% cubierto ({covered}/{requested})
                        </span>
                        {request.balance.length > 1 && (
                          <span>
                            {completedCount} de {request.balance.length} completos
                          </span>
                        )}
                        {receivedPct > 0 && <span>{receivedPct}% recibido</span>}
                      </div>
                    </div>
                  )}
                </div>
                <Link
                  className={
                    index === 0 ? 'btn primary ngo-need-cta' : 'btn secondary ngo-need-cta'
                  }
                  to={`/ong/solicitudes/${request.id}`}
                >
                  {action}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty
          title={
            regionSummary && regionSummary.activeDepartment !== 'all'
              ? `No hay necesidades pendientes en ${departmentLabel(regionSummary.activeDepartment, regionSummary.ownDepartmentName)}`
              : 'No hay necesidades pendientes'
          }
          action={
            regionSummary &&
            regionSummary.activeDepartment !== 'all' &&
            regionSummary.nationalCount > 0 ? (
              <button
                type="button"
                className="btn primary"
                onClick={() => setWorkspaceFilters({ department: 'all' })}
              >
                Ver solicitudes de todo el Perú ({regionSummary.nationalCount})
              </button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
function ContributionNavigation({ active }: { active: 'needs' | 'confirmed' }) {
  return (
    <nav className="tabs contribution-nav" aria-label="Solicitudes">
      <Link to="/ong/solicitudes" className={active === 'needs' ? 'active' : ''}>
        Por atender
      </Link>
      <Link to="/ong/asignaciones" className={active === 'confirmed' ? 'active' : ''}>
        Con aporte
      </Link>
    </nav>
  );
}
export function AssignmentsPage({ data }: PageProps) {
  return (
    <>
      <Header title="Solicitudes" />
      <ContributionNavigation active="confirmed" />
      {data.assignments.length ? (
        <ul className="ngo-needs-list">
          {data.assignments.map((a) => {
            const request = data.requests.find((r) => r.id === a.requestId)!;
            const needsPrep = assignmentNeedsPreparation(a) && canNgo(data, 'deliveries');
            const warehouseName = data.warehouses.find((w) => w.id === a.warehouseId)?.name;
            return (
              <li key={a.id}>
                <div className="ngo-need">
                  <div className="ngo-need-head">
                    <h2>{communeName(data, request.communeId)}</h2>
                    <NgoStatus
                      state={a.state === 'RESERVADA' && a.preparedAt ? 'PREPARADA' : a.state}
                    />
                  </div>
                  <p className="community-request-items">
                    {a.lines.slice(0, 3).map((line) => (
                      <span key={line.productId}>
                        {num(line.quantity)} {productName(data, line.productId)}
                      </span>
                    ))}
                    {a.lines.length > 3 && (
                      <span className="community-request-more">+{a.lines.length - 3} más</span>
                    )}
                  </p>
                  {warehouseName && <small>{warehouseName}</small>}
                </div>
                <div className="ngo-row-end">
                  {needsPrep ? (
                    <Link className="btn primary" to={`/ong/asignaciones/${a.id}`}>
                      Preparar ayuda
                    </Link>
                  ) : (
                    <ActionLink to={`/ong/asignaciones/${a.id}`}>Ver aporte</ActionLink>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty
          title="Sin aportes confirmados"
          action={
            <Link className="btn primary" to="/ong/solicitudes">
              Ver necesidades
            </Link>
          }
        />
      )}
    </>
  );
}
export function AssignmentDetail({
  data,
  command,
  busy,
  id,
  embedded = false,
}: PageProps & { id: string; embedded?: boolean }) {
  const [review, setReview] = useState<{ signature: string; lines: Line[]; version: number }>(),
    [error, setError] = useState<unknown>();
  const assignment = data.assignments.find((a) => a.id === id);
  if (!assignment) return <Missing />;
  const request = data.requests.find((r) => r.id === assignment.requestId)!,
    dispatch = data.dispatches.find((x) => x.assignmentId === id);
  const signature = preparationSignature(assignment);
  const changed = Boolean(
    review && (review.signature !== signature || !canNgo(data, 'deliveries')),
  );
  async function authorize() {
    if (!review || busy || changed) return;
    try {
      await command(
        'PREPARE_DELIVERY',
        { id, confirmed: true, version: review.version },
        { feedback: 'local' },
      );
      setReview(undefined);
      if (!embedded) navigate(`/ong/asignaciones/${id}`);
    } catch (error) {
      setError(error);
    }
  }
  const hasDirectLines = assignment.lines.some((line) => (line.directQuantity ?? 0) > 0);
  return (
    <>
      {!embedded && (
        <Header
          title={`Solicitud ${request.code}`}
          description={communeName(data, request.communeId)}
          back="/ong/asignaciones"
          action={<NgoStatus state={assignment.state} />}
        />
      )}
      <section className="ngo-contribution">
        <div className="ngo-cargo-heading">
          <h2>
            {!assignment.preparedAt && !dispatch?.withdrawnAt
              ? 'Preparar aporte'
              : 'Aporte confirmado'}
          </h2>
          <span>{data.warehouses.find((w) => w.id === assignment.warehouseId)?.name}</span>
        </div>
        {hasDirectLines && (
          <p className="ngo-direct-badge">
            Incluye aporte directo sin reserva previa · se valida al retirar y recibir.
          </p>
        )}
        <LineItems data={data} lines={assignment.lines} />
      </section>
      {!review && <ErrorBox error={error} />}
      <ReservationActions data={data} command={command} busy={busy} assignment={assignment} />
      {assignmentNeedsPreparation(assignment) &&
        !dispatch?.withdrawnAt &&
        canNgo(data, 'deliveries') && (
          <section className="ngo-preparation">
            <div className="ngo-operation-actions">
              <button
                id="operation-primary"
                className="btn primary"
                disabled={busy || Boolean(assignment.issues?.length)}
                onClick={() => {
                  setError(undefined);
                  setReview(
                    structuredClone({
                      signature,
                      lines: assignment.lines,
                      version: assignment.preparationVersion ?? 0,
                    }),
                  );
                }}
              >
                Dejar disponible para recojo
              </button>
            </div>
          </section>
        )}
      {dispatch && !embedded && (
        <Link className="btn primary" to={`/ong/despachos/${dispatch.id}`}>
          Ver seguimiento
          <ArrowRight size={17} />
        </Link>
      )}
      {review && (
        <ConfirmDialog
          title="Dejar lista para recojo"
          label="Confirmar"
          resultFocus="local"
          busy={busy}
          confirmDisabled={changed}
          onClose={() => {
            setReview(undefined);
            setError(undefined);
          }}
          onConfirm={authorize}
        >
          <ErrorBox error={error} />
          {changed && <Alert tone="warning">La carga cambió. Revisa antes de confirmar.</Alert>}
          <p>
            {data.warehouses.find((w) => w.id === assignment.warehouseId)?.name} →{' '}
            <strong>{communeName(data, request.communeId)}</strong>
          </p>
          <LineItems data={data} lines={review.lines} />
        </ConfirmDialog>
      )}
    </>
  );
}
export function DispatchesPage({ data }: PageProps) {
  return (
    <>
      <Header title="Entregas" />
      {data.dispatches.length ? (
        <ul className="ngo-needs-list">
          {data.dispatches.map((x) => (
            <li key={x.id}>
              <div className="ngo-need">
                <div className="ngo-need-head">
                  <h2>{communeName(data, x.communeId)}</h2>
                  <NgoStatus
                    state={receiptStatus(
                      data.receipts.find((r) => r.dispatchId === x.id),
                      x.state,
                    )}
                  />
                </div>
                <p className="community-request-items">
                  {x.lines.slice(0, 3).map((line) => (
                    <span key={line.productId}>
                      {num(line.quantity)} {productName(data, line.productId)}
                    </span>
                  ))}
                  {x.lines.length > 3 && (
                    <span className="community-request-more">+{x.lines.length - 3} más</span>
                  )}
                </p>
                <small>
                  {data.brigades.find((b) => b.id === x.brigadeId)?.name ?? 'Sin brigada asignada'}
                </small>
              </div>
              <div className="ngo-row-end">
                <ActionLink to={`/ong/despachos/${x.id}`}>Ver seguimiento</ActionLink>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          title="Sin entregas activas"
          action={
            <Link className="btn secondary" to="/ong/asignaciones">
              Ver aportes
            </Link>
          }
        />
      )}
    </>
  );
}
export function OngDispatchDetail({
  data,
  command,
  busy,
  id,
  embedded = false,
}: PageProps & { id: string; embedded?: boolean }) {
  const [managing, setManaging] = useState(false),
    [message, setMessage] = useState('');
  const x = data.dispatches.find((d) => d.id === id);
  if (!x) return <Missing />;
  const receipt = data.receipts.find((r) => r.dispatchId === id),
    assignment = data.assignments.find((a) => a.id === x.assignmentId);
  const needsReview = Boolean(
    x.pendingReturn ||
    x.pendingHandoff ||
    x.state === 'INTERRUMPIDO' ||
    receipt?.state === 'CON_OBSERVACIONES',
  );
  const managementCommand: PageProps['command'] = async (type, payload, options) => {
    const result = await command(type, payload, { ...options, feedback: 'local' });
    if (!embedded) setMessage(result.message);
    setManaging(false);
    return result;
  };
  if (assignment && !assignment.preparedAt && !x.withdrawnAt)
    return (
      <AssignmentDetail data={data} command={command} busy={busy} id={assignment.id} embedded />
    );
  const stepIndex =
    receipt?.final !== false && receipt ? 3 : x.arrivedAt ? 3 : x.withdrawnAt ? 2 : 1;
  return (
    <>
      {!embedded && (
        <Header
          title={communeName(data, x.communeId)}
          back="/ong/despachos"
          action={<NgoStatus state={receiptStatus(receipt, x.state)} />}
        />
      )}
      <NgoResult message={message} />
      <ol className="guided-steps" aria-label="Etapa de la entrega">
        <li className={stepIndex > 1 ? 'done' : 'current'}>
          <span>1</span>Preparado
        </li>
        <li className={stepIndex > 2 ? 'done' : stepIndex === 2 ? 'current' : ''}>
          <span>2</span>En camino
        </li>
        <li className={stepIndex >= 3 ? 'current' : ''}>
          <span>3</span>Entregado
        </li>
      </ol>

      {assignment?.issues?.length && !x.withdrawnAt ? (
        <ReservationActions data={data} command={command} busy={busy} assignment={assignment} />
      ) : null}
      <section className="ngo-contribution ngo-delivery">
        <div className="ngo-cargo-heading">
          <h2>{x.withdrawnAt ? 'Productos retirados' : 'Productos por recoger'}</h2>
        </div>
        <LineItems data={data} lines={x.lines} />
        <dl className="ngo-delivery-facts">
          <div>
            <dt>Brigada</dt>
            <dd>{data.brigades.find((b) => b.id === x.brigadeId)?.name ?? 'Por asignar'}</dd>
          </div>
          <div>
            <dt>Retiro</dt>
            <dd>{x.withdrawnAt ? date(x.withdrawnAt) : 'Pendiente'}</dd>
          </div>
          <div>
            <dt>Llegada</dt>
            <dd>{x.arrivedAt ? date(x.arrivedAt) : 'Pendiente'}</dd>
          </div>
        </dl>
      </section>
      {receipt && (
        <Panel title={receiptTitle(receipt)}>
          <p className="ngo-receipt-date">{date(receipt.confirmedAt)}</p>
          <Table columns={['Producto', 'Enviado', 'Conforme', 'Diferencia']}>
            {receipt.lines.map((l) => (
              <tr key={l.productId}>
                <Cell label="Producto">
                  {productName(data, l.productId)}
                  <small>{unit(data, l.productId)}</small>
                </Cell>
                <Cell label="Enviado" className="numeric">
                  {x.lines.find((s) => s.productId === l.productId)?.quantity}
                </Cell>
                <Cell label="Conforme" className="numeric highlight">
                  {l.conforming}
                </Cell>
                <Cell label="Diferencia">
                  {l.missing + l.damaged + l.wrong}
                  <small>{l.reason}</small>
                </Cell>
              </tr>
            ))}
          </Table>
        </Panel>
      )}
      <button
        type="button"
        className={`btn ${needsReview ? 'primary' : 'secondary'}`}
        onClick={() => setManaging(true)}
      >
        {x.pendingReturn
          ? 'Verificar devolución'
          : needsReview
            ? 'Revisar incidencia'
            : 'Gestionar entrega'}
      </button>
      {managing && (
        <NgoDialog title="Gestionar entrega" busy={busy} close={() => setManaging(false)}>
          {!x.withdrawnAt && assignment && (
            <ReservationActions
              data={data}
              command={managementCommand}
              busy={busy}
              assignment={assignment}
            />
          )}
          <DispatchActions data={data} command={managementCommand} busy={busy} dispatch={x} />
          <details className="details">
            <summary>Datos de la autorización</summary>
            <p>{date(x.createdAt)}</p>
            {x.authorizedLines && (
              <LineTable data={data} lines={x.authorizedLines} label="Cantidad autorizada" />
            )}
          </details>
        </NgoDialog>
      )}
      {!embedded && (
        <ActionLink to={`/ong/asignaciones/${x.assignmentId}`}>Ver aporte confirmado</ActionLink>
      )}
    </>
  );
}
function InventoryList({
  data,
  rows = data.stock,
}: {
  data: PageProps['data'];
  rows?: PageProps['data']['stock'];
}) {
  return (
    <ul className="ngo-stock-list">
      {rows.map((stock) => (
        <li key={stock.productId}>
          <div className="ngo-stock-info">
            <strong>{productName(data, stock.productId)}</strong>
            <small>
              {stock.available} disponibles · {stock.reserved} reservados ·{' '}
              {unit(data, stock.productId)}
            </small>
          </div>
          <ActionLink to={`/ong/inventario/productos/${stock.productId}`}>Ver</ActionLink>
        </li>
      ))}
    </ul>
  );
}
export function InventoryPage(p: PageProps) {
  const { data } = p;
  const [entry, setEntry] = useState(false),
    [message, setMessage] = useState('');
  const hasStock = (stock: PageProps['data']['stock'][number]) =>
    stock.physical > 0 || stock.reserved > 0 || Boolean(stock.unusablePhysical);
  const current = data.stock.filter(hasStock),
    empty = data.stock.filter((stock) => !hasStock(stock));
  const hasWarehouse = data.warehouses.some((w) => w.active !== false);
  return (
    <div className="ngo-list-shell">
      <Header
        title="Inventario"
        action={
          canNgo(data, 'inventory') &&
          (hasWarehouse ? (
            <button className="btn primary" disabled={p.busy} onClick={() => setEntry(true)}>
              <Plus size={17} />
              Registrar ingreso
            </button>
          ) : (
            <Link className="btn primary" to="/ong/almacenes">
              Registrar almacén
            </Link>
          ))
        }
      />
      <nav className="ngo-inventory-nav">
        <span aria-current="page">Inventario</span>
        <Link to="/ong/almacenes">Almacenes</Link>
      </nav>
      <NgoResult message={message} />
      {current.length ? (
        <InventoryList data={data} rows={current} />
      ) : (
        <p className="empty-inline">
          {data.workspace.summary.lots
            ? 'Sin existencias disponibles.'
            : 'Sin existencias registradas.'}
        </p>
      )}
      {empty.length > 0 && data.workspace.summary.lots > 0 && (
        <details className="dashboard-stock">
          <summary>Sin existencias ({empty.length})</summary>
          <InventoryList data={data} rows={empty} />
        </details>
      )}
      {entry && (
        <NgoDialog title="Registrar ingreso" busy={p.busy} close={() => setEntry(false)}>
          <StockEntry
            {...p}
            embedded
            cancel={() => setEntry(false)}
            saved={(text) => {
              setMessage(text);
              setEntry(false);
            }}
          />
        </NgoDialog>
      )}
    </div>
  );
}
interface StockChecklistItem {
  selected: boolean;
  quantity: string;
  expiry: string;
}

export function StockEntry({
  data,
  command,
  busy,
  embedded = false,
  cancel,
  saved,
}: PageProps & { embedded?: boolean; cancel?: () => void; saved?: (message: string) => void }) {
  const activeWarehouses = data.warehouses.filter((w) => w.active !== false);
  const draftKey = `${data.user.id}:stock-entry-batch${data.ngoAccessVersion ? ':' + data.user.entityId : ''}`;
  const [draft, setDraft, clear, warning] = useDraft<{
    warehouseId: string;
    items: Record<string, StockChecklistItem>;
  }>(draftKey, {
    warehouseId: activeWarehouses.length === 1 ? activeWarehouses[0].id : '',
    items: {},
  });
  const [query, setQuery] = useState('');
  const [review, setReview] = useState<{
    warehouseId: string;
    items: { productId: string; quantity: number; expiry: string | null }[];
  }>();
  const [error, setError] = useState<unknown>();

  const selectedEntries = data.products
    .map((product) => ({ product, item: draft.items[product.id] }))
    .filter((entry) => entry.item?.selected);
  const filteredProducts = query.trim()
    ? data.products.filter((p) =>
        `${p.name} ${p.unit} ${p.category ?? ''}`
          .toLocaleLowerCase('es')
          .includes(query.trim().toLocaleLowerCase('es')),
      )
    : data.products;
  const changed = Boolean(
    review &&
    (!activeWarehouses.some((w) => w.id === review.warehouseId) || !canNgo(data, 'inventory')),
  );

  function toggleProduct(productId: string) {
    setError(undefined);
    setDraft((previous) => {
      const current = previous.items[productId];
      const nextSelected = !current?.selected;
      return {
        ...previous,
        items: {
          ...previous.items,
          [productId]: {
            selected: nextSelected,
            quantity: current?.quantity || (nextSelected ? '1' : ''),
            expiry: current?.expiry ?? '',
          },
        },
      };
    });
  }

  function updateItem(productId: string, patch: Partial<StockChecklistItem>) {
    setError(undefined);
    setDraft((previous) => ({
      ...previous,
      items: {
        ...previous.items,
        [productId]: {
          selected: true,
          quantity: previous.items[productId]?.quantity ?? '',
          expiry: previous.items[productId]?.expiry ?? '',
          ...patch,
        },
      },
    }));
  }

  function handleReview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!selectedEntries.length) {
      setError(new Error('Marca al menos un producto para guardar en el almacén.'));
      return;
    }
    if (!draft.warehouseId) {
      setError(new Error('Selecciona el almacén donde guardarás los productos.'));
      return;
    }
    const prepared: { productId: string; quantity: number; expiry: string | null }[] = [];
    for (const { product, item } of selectedEntries) {
      const quantity = Number(item?.quantity);
      if (!Number.isInteger(quantity) || quantity < 1) {
        setError(new Error(`Indica una cantidad válida para ${product.name}.`));
        return;
      }
      if (product.expires && !item?.expiry) {
        setError(new Error(`Indica una fecha de vencimiento futura para ${product.name}.`));
        return;
      }
      prepared.push({
        productId: product.id,
        quantity,
        expiry: product.expires ? item!.expiry : null,
      });
    }
    setError(undefined);
    setReview({ warehouseId: draft.warehouseId, items: prepared });
  }

  async function save() {
    if (!review || busy || changed) return;
    try {
      const result = await command('ADD_STOCK_BATCH', review, {
        draftKeys: [`alivia:draft:${draftKey}`],
        ...(embedded ? { feedback: 'local' as const } : {}),
      });
      clear();
      setReview(undefined);
      if (saved) saved(result.message);
      else navigate('/ong/inventario');
    } catch (err) {
      setError(err);
    }
  }

  if (!canNgo(data, 'inventory'))
    return (
      <div className={embedded ? undefined : 'focused-form-shell'}>
        <Header title="Guardar en almacén" back="/ong/inventario" />
        <Alert>No tienes permiso para registrar ingresos.</Alert>
      </div>
    );
  if (!activeWarehouses.length)
    return (
      <div className={embedded ? undefined : 'focused-form-shell'}>
        {!embedded && <Header title="Guardar en almacén" back="/ong/inventario" />}
        <Empty
          title="Primero registra un almacén"
          action={
            <Link className="btn primary" to="/ong/almacenes">
              Ir a almacenes
            </Link>
          }
        />
      </div>
    );

  const content = (
    <>
      {!embedded && <Header title="Guardar en almacén" back="/ong/inventario" />}
      {warning && <Alert tone="warning">{warning}</Alert>}
      <ErrorBox error={error} />
      {review ? (
        <div className="ngo-stock-review">
          <p className="ngo-stock-review-warehouse">
            Almacén:{' '}
            <strong>{data.warehouses.find((w) => w.id === review.warehouseId)?.name}</strong>
          </p>
          <ul className="ngo-stock-review-list">
            {review.items.map((item) => (
              <li key={item.productId}>
                <strong>
                  {item.quantity} {unit(data, item.productId)}
                </strong>{' '}
                · {productName(data, item.productId)}
                {item.expiry && <small>Vence: {item.expiry.split('-').reverse().join('/')}</small>}
              </li>
            ))}
          </ul>
          {changed && (
            <Alert tone="warning">
              El almacén ya no está disponible. Vuelve a revisar el ingreso.
            </Alert>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="btn secondary"
              disabled={busy}
              onClick={() => {
                setReview(undefined);
                setError(undefined);
              }}
            >
              Volver a editar
            </button>
            <button type="button" className="btn primary" disabled={busy || changed} onClick={save}>
              {busy ? 'Guardando…' : 'Guardar en almacén'}
            </button>
          </div>
        </div>
      ) : (
        <form className="community-form ngo-stock-entry" onSubmit={handleReview}>
          <section className="ngo-checklist-section" aria-label="Productos a ingresar">
            <div className="ngo-checklist-header">
              <h3>1. Marca los productos</h3>
              <span className="ngo-checklist-count">
                {selectedEntries.length} {selectedEntries.length === 1 ? 'marcado' : 'marcados'}
              </span>
            </div>
            <label className="ngo-checklist-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={query}
                disabled={busy}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar producto…"
                aria-label="Buscar producto"
              />
            </label>
            <ul className="ngo-checklist">
              {filteredProducts.map((product) => {
                const item = draft.items[product.id];
                const checked = Boolean(item?.selected);
                return (
                  <li key={product.id} className={`ngo-check-row${checked ? ' is-selected' : ''}`}>
                    <div className="ngo-check-main">
                      <label className="ngo-check-toggle">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy}
                          onChange={() => toggleProduct(product.id)}
                        />
                        <span>
                          <strong>{product.name}</strong>
                          <small>{product.unit}</small>
                        </span>
                      </label>
                      {checked && (
                        <div className="ngo-check-qty">
                          <IntegerInput
                            required
                            min={1}
                            disabled={busy}
                            value={item?.quantity ?? ''}
                            placeholder="Cant."
                            aria-label={`Cantidad de ${product.name}`}
                            onValueChange={(quantity) => updateItem(product.id, { quantity })}
                          />
                        </div>
                      )}
                    </div>
                    {checked && product.expires && (
                      <div className="ngo-check-expiry">
                        <span className="ngo-check-expiry-label">Vencimiento</span>
                        <ExpiryDateInput
                          disabled={busy}
                          label={`Vencimiento de ${product.name}`}
                          value={item?.expiry ?? ''}
                          onChange={(expiry) => updateItem(product.id, { expiry })}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
              {filteredProducts.length === 0 && (
                <li className="ngo-check-empty">Sin coincidencias para «{query}».</li>
              )}
            </ul>
          </section>

          <section className="ngo-general-section" aria-label="Datos generales">
            <h3>2. Datos generales</h3>
            <label>
              Almacén de destino
              <select
                required
                disabled={busy}
                value={draft.warehouseId}
                onChange={(event) => setDraft({ ...draft, warehouseId: event.target.value })}
              >
                <option value="">Selecciona un almacén</option>
                {draft.warehouseId && !activeWarehouses.some((w) => w.id === draft.warehouseId) && (
                  <option value={draft.warehouseId} disabled>
                    Almacén no disponible
                  </option>
                )}
                {activeWarehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                  </option>
                ))}
              </select>
              <FieldError error={error} field="warehouseId" />
            </label>
          </section>

          <div className="form-actions">
            {cancel ? (
              <button type="button" className="btn secondary" disabled={busy} onClick={cancel}>
                Cancelar
              </button>
            ) : (
              <Link className="btn secondary" to="/ong/inventario">
                Salir
              </Link>
            )}
            <button className="btn primary" disabled={busy || selectedEntries.length === 0}>
              Revisar y guardar{selectedEntries.length > 0 ? ` (${selectedEntries.length})` : ''}
            </button>
          </div>
        </form>
      )}
    </>
  );
  return embedded ? content : <div className="focused-form-shell">{content}</div>;
}
export function ProductDetail({ data, command, busy, id }: PageProps & { id: string }) {
  const product = data.products.find((p) => p.id === id),
    lots = data.lots.filter((l) => l.productId === id),
    s = data.stock.find((s) => s.productId === id);
  const options = data.workspace.lotOptions;
  const [lotId, setLotId] = useState(options[0]?.id ?? ''),
    [direction, setDirection] = useState<'add' | 'subtract'>('add'),
    [amount, setAmount] = useState(''),
    [reason, setReason] = useState(''),
    [adjusting, setAdjusting] = useState(false),
    [managing, setManaging] = useState(false),
    [movementsOpen, setMovementsOpen] = useState(false),
    [adjustment, setAdjustment] = useState<{
      lotId: string;
      delta: number;
      reason: string;
      physical: number;
      reserved: number;
      version: number;
    }>(),
    [confirm, setConfirm] = useState(false),
    [error, setError] = useState<unknown>(null);
  const [savedAdjustment, setSavedAdjustment] = useState('');
  const selectedLot = options.find((l) => l.id === lotId);
  const freeStock = selectedLot ? Math.max(0, selectedLot.physical - selectedLot.reserved) : 0;
  const effectiveDirection: 'add' | 'subtract' =
    direction === 'subtract' && freeStock > 0 ? 'subtract' : 'add';
  const currentLot = options.find((l) => l.id === adjustment?.lotId);
  const changedAdjustment = Boolean(
    adjustment &&
    (!currentLot ||
      currentLot.physical !== adjustment.physical ||
      currentLot.reserved !== adjustment.reserved ||
      (currentLot.version ?? 1) !== adjustment.version),
  );
  const warehouseLabel = (warehouseId: string) =>
    data.warehouses.find((w) => w.id === warehouseId)?.name ?? 'Almacén';
  if (!product || !s) return <Missing />;
  async function adjust() {
    if (!adjustment || busy || changedAdjustment) return;
    try {
      await command(
        'ADJUST_STOCK',
        {
          id: adjustment.lotId,
          delta: adjustment.delta,
          reason: adjustment.reason,
          version: adjustment.version,
        },
        { feedback: 'local' },
      );
      setConfirm(false);
      setAdjusting(false);
      setAmount('');
      setDirection('add');
      setReason('');
      setError(null);
      setSavedAdjustment('Ajuste registrado.');
    } catch (e) {
      setError(e);
    }
  }
  return (
    <>
      <Header
        title={product.name}
        description={product.unit}
        back="/ong/inventario"
        action={
          canNgo(data, 'inventory') &&
          lots.length > 0 && (
            <button
              className="btn secondary"
              aria-expanded={adjusting}
              aria-controls="stock-adjustment"
              onClick={() => setAdjusting(!adjusting)}
            >
              {adjusting ? 'Cerrar ajuste' : 'Ajustar stock'}
            </button>
          )
        }
      />
      <ErrorBox error={!adjusting && !confirm ? error : undefined} />
      <NgoResult message={savedAdjustment} />
      {adjusting && canNgo(data, 'inventory') && (
        <NgoDialog title="Ajustar existencias" busy={busy} close={() => setAdjusting(false)}>
          <ErrorBox error={confirm ? undefined : error} />
          <form
            id="stock-adjustment"
            className="community-form"
            onSubmit={(e) => {
              e.preventDefault();
              const lot = options.find((l) => l.id === lotId);
              if (!lot || !amount) return;
              const signedDelta =
                effectiveDirection === 'subtract' ? -Number(amount) : Number(amount);
              setError(undefined);
              setAdjustment({
                lotId,
                delta: signedDelta,
                reason,
                physical: lot.physical,
                reserved: lot.reserved,
                version: lot.version ?? lots.find((l) => l.id === lotId)?.version ?? 1,
              });
              setConfirm(true);
            }}
          >
            <p className="field-hint">Suma unidades o descuenta por merma o daño.</p>
            <div className="form-grid">
              <label className="full">
                Almacén / registro
                <select
                  autoFocus
                  value={lotId}
                  onChange={(e) => {
                    setLotId(e.target.value);
                    setAmount('');
                  }}
                >
                  {options.map((l) => (
                    <option value={l.id} key={l.id}>
                      {warehouseLabel(l.warehouseId)}
                      {l.expiry ? ` · vence ${l.expiry}` : ''} · físico {l.physical} / reservado{' '}
                      {l.reserved}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Tipo de ajuste
                <select
                  value={effectiveDirection}
                  onChange={(e) => {
                    setDirection(e.target.value === 'subtract' ? 'subtract' : 'add');
                    setAmount('');
                  }}
                >
                  <option value="add">Sumar existencias</option>
                  <option value="subtract" disabled={freeStock === 0}>
                    {freeStock === 0
                      ? 'Restar (sin stock libre)'
                      : `Restar por merma o daño (máx. ${freeStock})`}
                  </option>
                </select>
              </label>
              <label>
                Cantidad ({product.unit})
                <IntegerInput
                  aria-label={`Cantidad (${product.unit})`}
                  required
                  min={1}
                  max={effectiveDirection === 'subtract' ? freeStock : 1_000_000_000}
                  value={amount}
                  onValueChange={setAmount}
                  placeholder="Ej.: 5"
                />
                <FieldError error={error} field="delta" />
              </label>
              <label className="full">
                Motivo del ajuste
                <textarea
                  required
                  maxLength={2000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={2}
                />
                <FieldError error={error} field="reason" />
              </label>
            </div>
            <Alert>
              Nunca puedes descontar por debajo del stock reservado ni quedar en negativo.
            </Alert>
            <div className="form-actions">
              <button className="btn secondary" type="button" onClick={() => setAdjusting(false)}>
                Cancelar
              </button>
              <button className="btn primary" disabled={busy}>
                Revisar ajuste
              </button>
            </div>
          </form>
        </NgoDialog>
      )}
      <dl className="ngo-stock-summary">
        <div>
          <dt>Disponible</dt>
          <dd>{s.available}</dd>
        </div>
        <div>
          <dt>Reservado</dt>
          <dd>{s.reserved}</dd>
        </div>
        <div>
          <dt>Físico utilizable</dt>
          <dd>{s.physical}</dd>
        </div>
      </dl>{' '}
      {canNgo(data, 'inventory') && (
        <button className="btn secondary ngo-manage-lots" onClick={() => setManaging(true)}>
          Gestionar existencias y tope
        </button>
      )}
      {managing && (
        <NgoDialog title="Gestionar inventario" busy={busy} close={() => setManaging(false)}>
          <InventoryActions data={data} command={command} busy={busy} productId={id} />
        </NgoDialog>
      )}
      <Panel
        title="Existencias por almacén"
        subtitle={`Tope por solicitud: ${s.cap === null ? 'sin tope adicional' : `${s.cap} ${product.unit}`}.`}
      >
        {lots.length ? (
          <Table columns={['Almacén', 'Vencimiento', 'Condición', 'Físico', 'Reservado']}>
            {lots.map((l) => (
              <tr key={l.id}>
                <Cell label="Almacén">
                  <strong>{warehouseLabel(l.warehouseId)}</strong>
                </Cell>
                <Cell label="Vencimiento">
                  {l.expiry ? l.expiry.split('-').reverse().join('/') : 'No aplica'}
                </Cell>
                <Cell label="Condición">
                  <Badge
                    state={
                      l.expiry &&
                      l.expiry <= (data.presentationNow ?? new Date().toISOString()).slice(0, 10)
                        ? 'VENCIDO'
                        : l.condition
                    }
                  />
                </Cell>
                <Cell label="Físico" className="numeric">
                  {l.physical}
                </Cell>
                <Cell label="Reservado" className="numeric">
                  {l.reserved}
                </Cell>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty
            title="Sin existencias registradas"
            action={
              <Link to="/ong/inventario/ingresos/nuevo" className="btn secondary">
                Guardar en almacén
              </Link>
            }
          />
        )}
        <WorkspacePagination data={data} collection="lots" />
      </Panel>
      <button type="button" className="btn secondary" onClick={() => setMovementsOpen(true)}>
        Ver movimientos
      </button>
      {movementsOpen && (
        <NgoDialog title="Movimientos del producto" close={() => setMovementsOpen(false)}>
          <section>
            <Timeline data={data} events={data.movements} />
            <WorkspacePagination data={data} collection="movements" />
          </section>
        </NgoDialog>
      )}
      {confirm && (
        <ConfirmDialog
          title="Confirmar ajuste de inventario"
          label="Guardar ajuste"
          resultFocus="local"
          confirmDisabled={changedAdjustment}
          busy={busy}
          onClose={() => setConfirm(false)}
          onConfirm={adjust}
        >
          <ErrorBox error={error} />
          {changedAdjustment && (
            <Alert tone="warning">
              Las existencias cambiaron. Vuelve a revisar el ajuste; tus datos se conservan.
            </Alert>
          )}
          <p>
            {product.name} · {currentLot ? warehouseLabel(currentLot.warehouseId) : 'Almacén'}
          </p>
          <p>
            Ajuste:{' '}
            <strong>
              {adjustment && adjustment.delta > 0
                ? `+${adjustment.delta}`
                : (adjustment?.delta ?? 0)}{' '}
              {product.unit}
            </strong>
          </p>
          <p>Motivo: {adjustment?.reason}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
