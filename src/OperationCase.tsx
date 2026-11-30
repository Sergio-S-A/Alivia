import { deferredPage } from './deferred-page';
import { Suspense, useState } from 'react';
import type { PageProps } from './types';
import OperationSummary from './OperationSummary';
import {
  Alert,
  Badge,
  Header,
  Link,
  LineItems,
  Meta,
  OperationResultContext,
  communeName,
  date,
} from './ui';
import RequestOverview from './RequestOverview';
import NgoOperationSummary from './NgoOperationSummary';
import RequestCorrection from './RequestCorrection';
import { CommunityDialog as NgoDialog, CommunityResult as NgoResult } from './CommunityFeedback';
import NgoStatus from './NgoStatus';
import ShareTrackingBar from './ShareTrackingBar';
import { PriorityReason } from './AssessmentSummary';
import { receiptStatus } from './ngo-workflow';

const Support = deferredPage('SupportRequest', () =>
  import('./SupportRequest').then(m => m.default),
);
const Proposal = deferredPage('ProposalDetail', () =>
  import('./OngPages').then(m => m.ProposalDetail),
);
const Assignment = deferredPage('AssignmentDetail', () =>
  import('./OngPages').then(m => m.AssignmentDetail),
);
const Dispatch = deferredPage('OngDispatchDetail', () =>
  import('./OngPages').then(m => m.OngDispatchDetail),
);
const Receipt = deferredPage('ReceiptDetail', () =>
  import('./ReceptionForm').then(m => m.ReceiptDetail),
);
const Brigade = deferredPage('BrigadeDispatchDetail', () =>
  import('./BrigadaPages').then(m => m.BrigadeDispatchDetail),
);

export default function OperationCase(p: PageProps & { id: string; kind: string }) {
  const { data, id, kind } = p;
  const [supportWarehouse, setSupportWarehouse] = useState('');
  const [committedId, setCommittedId] = useState('');
  const [transitionMessage, setTransitionMessage] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);

  const command: PageProps['command'] = async (type, payload, options) => {
    const result = await p.command(type, payload, {
      ...options,
      feedback: data.user.role === 'ONG' ? 'local' : options?.feedback,
    });
    if (
      data.user.role === 'ONG' &&
      ['COMMIT_SUPPORT', 'PREPARE_DELIVERY', 'DECIDE_PROPOSAL', 'RECONSIDER_PROPOSAL'].includes(
        type,
      )
    ) {
      setTransitionMessage(result.message);
    }
    if (type === 'COMMIT_SUPPORT' && result.id) setCommittedId(result.id);
    if (data.user.role === 'ONG') setHistoryOpen(false);
    return result;
  };

  const proposal = kind === 'propuestas' ? data.proposals.find(x => x.id === id) : undefined;
  const assignment = data.assignments.find(
    x => x.id === (kind === 'asignaciones' ? id : committedId || proposal?.assignmentId),
  );
  const dispatch = data.dispatches.find(
    x => x.id === (['despachos', 'recepciones'].includes(kind) ? id : assignment?.dispatchId),
  );
  const requestId =
    kind === 'solicitudes'
      ? id
      : (proposal?.requestId ?? assignment?.requestId ?? dispatch?.requestId);
  const request = data.requests.find(x => x.id === requestId);
  const deliveries = data.dispatches.filter(x => x.requestId === requestId);
  const [selected] = useState(dispatch?.id ?? '');
  const active =
    deliveries.find(x => x.id === selected) ??
    dispatch ??
    deliveries.find(
      x => x.arrivedAt && !data.receipts.some(r => r.dispatchId === x.id && r.final !== false),
    ) ??
    deliveries.at(-1);

  if (!requestId) {
    return <Alert>No se encontró una operación accesible para esta cuenta.</Alert>;
  }

  const back =
    data.user.role === 'COM'
      ? `/comuna/${kind === 'recepciones' ? 'recepciones' : 'solicitudes'}`
      : data.user.role === 'ONG'
        ? `/ong/${kind}`
        : '/brigada/despachos';

  if (data.user.role === 'BRI' && dispatch) {
    return (
      <div className="brigade-shell">
        <Suspense fallback={<p role="status">Cargando traslado…</p>}>
          <Brigade {...p} id={dispatch.id} />
        </Suspense>
        <ShareTrackingBar
          requestId={requestId}
          communeName={dispatch.destination?.name ?? communeName(data, dispatch.communeId)}
        />
      </div>
    );
  }

  if (data.user.role === 'COM' && kind === 'recepciones' && dispatch) {
    return (
      <div className="community-case-shell">
        <Header
          title={`Recepción ${dispatch.code}`}
          description={dispatch.destination?.name ?? communeName(data, dispatch.communeId)}
          back={back}
          action={
            <Badge state={data.receipts.find(r => r.dispatchId === dispatch.id)?.state ?? dispatch.state} />
          }
        />
        <div className="community-case-grid">
          <div className="community-case-main">
            <Suspense fallback={<p role="status">Cargando recepción…</p>}>
              <Receipt {...p} id={dispatch.id} embedded />
            </Suspense>
          </div>
          <aside className="community-case-aside" aria-label="Seguimiento y detalles">
            <ShareTrackingBar
              requestId={requestId}
              communeName={dispatch.destination?.name ?? communeName(data, dispatch.communeId)}
            />
            <details className="details operation-background request-card">
              <summary>Solicitud y seguimiento</summary>
              <OperationSummary data={data} requestId={requestId} dispatch={dispatch} />
            </details>
          </aside>
        </div>
      </div>
    );
  }

  if (data.user.role === 'COM' && kind === 'solicitudes' && request) {
    const arrivedPending = deliveries.find(
      x =>
        x.state === 'LLEGADA_REGISTRADA' &&
        x.arrivedAt &&
        !data.receipts.some(r => r.dispatchId === x.id && r.final !== false),
    );
    const canConfirmInline = Boolean(
      arrivedPending &&
        (!data.communityAccessVersion ||
          data.user.communityRole === 'REPRESENTATIVE' ||
          data.user.permissions?.includes('receipts')),
    );
    const emergency = data.emergencies.find(e => e.id === request.emergencyId);

    const requestAside = (
      <>
        <section className="request-card request-aside-actions" aria-label="Acciones de la solicitud">
          <h2>Acciones</h2>
          <RequestCorrection {...p} request={request} />
          <ShareTrackingBar
            requestId={request.id}
            communeName={communeName(data, request.communeId)}
          />
        </section>

        <section className="request-card request-aside-meta" aria-label="Detalle de la solicitud">
          <h2>Detalle</h2>
          <Meta
            items={[
              ['Situación', request.situation],
              ...(request.justification
                ? ([['Detalle adicional', request.justification]] as [string, string][])
                : []),
              ['Personas afectadas', request.population ?? 'Por confirmar'],
              ['Registro', date(request.createdAt)],
              [
                'Prioridad de atención',
                <>
                  <Badge state={request.priority} />
                  <PriorityReason assessment={request.priorityAssessment} />
                </>,
              ],
            ]}
          />
          {Boolean(request.revisions?.length) && (
            <details className="request-revisions">
              <summary>Historial de correcciones ({request.revisions!.length})</summary>
              <ul>
                {request.revisions!.map(revision => (
                  <li key={revision.version}>
                    Versión {revision.version}: {revision.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      </>
    );

    const deliveriesList =
      deliveries.length > 0 && !canConfirmInline ? (
        <section className="request-deliveries community-deliveries">
          <h2>Entregas ({deliveries.length})</h2>
          {deliveries.map(item => (
            <Link
              className="community-delivery-link"
              key={item.id}
              to={`/comuna/recepciones/${item.id}`}
            >
              <div>
                <strong>
                  {item.code} · {data.ngos.find(ngo => ngo.id === item.ngoId)?.name}
                </strong>
                <small>{item.destination?.name}</small>
              </div>
              <Badge
                state={
                  data.receipts.find(receipt => receipt.dispatchId === item.id)?.state ?? item.state
                }
              />
            </Link>
          ))}
        </section>
      ) : null;

    return (
      <div className="community-case-shell">
        <Header
          title={`Solicitud ${request.code}`}
          description={emergency?.name}
          back={back}
        />
        {canConfirmInline && arrivedPending ? (
          <div className="community-case-grid">
            <div className="community-case-main">
              <Suspense fallback={<p role="status">Cargando recepción…</p>}>
                <Receipt {...p} id={arrivedPending.id} embedded />
              </Suspense>
            </div>
            <aside className="community-case-aside" aria-label="Acciones y seguimiento">
              {requestAside}
            </aside>
          </div>
        ) : (
          <RequestOverview
            data={data}
            request={request}
            dispatch={active}
            deliveryTo={active ? `/comuna/recepciones/${active.id}` : undefined}
            extraMain={deliveriesList}
            aside={requestAside}
          />
        )}
      </div>
    );
  }

  if (data.user.role === 'ONG' && request) {
    const state = receiptStatus(
      data.receipts.find(r => r.dispatchId === dispatch?.id),
      dispatch?.preparationPending
        ? 'RESERVADA'
        : dispatch && !dispatch.withdrawnAt && !dispatch.acceptedAt
          ? 'PREPARADA'
          : (dispatch?.state ??
            (assignment?.state === 'RESERVADA' && assignment.preparedAt
              ? 'PREPARADA'
              : assignment?.state) ??
            proposal?.state ??
            request.state),
    );
    const emergency = data.emergencies.find(e => e.id === request.emergencyId);
    return (
      <>
        <Header
          title={`Solicitud ${request.code}`}
          description={[communeName(data, request.communeId), emergency?.name]
            .filter(Boolean)
            .join(' · ')}
          back={back}
          action={<NgoStatus state={state} />}
        />
        <OperationResultContext.Provider value={setTransitionMessage}>
          <div className="ngo-case-layout">
            <section className="ngo-case-work" id="operation-action" tabIndex={-1}>
              <NgoResult message={transitionMessage} />
              <Suspense fallback={<p role="status">Cargando solicitud…</p>}>
                {dispatch ? (
                  <Dispatch {...p} command={command} id={dispatch.id} embedded />
                ) : assignment ? (
                  <Assignment {...p} command={command} id={assignment.id} embedded />
                ) : proposal ? (
                  <Proposal {...p} command={command} id={proposal.id} embedded />
                ) : (
                  <Support
                    {...p}
                    command={command}
                    id={request.id}
                    onWarehouseChange={setSupportWarehouse}
                  />
                )}
              </Suspense>
              {assignment && (
                <button
                  type="button"
                  className="btn text ngo-history-button"
                  onClick={() => setHistoryOpen(true)}
                >
                  Historial del aporte
                </button>
              )}
            </section>
            <aside className="ngo-case-context">
              <NgoOperationSummary
                data={data}
                request={request}
                dispatch={dispatch}
                state={state}
                warehouseId={assignment?.warehouseId ?? proposal?.warehouseId ?? supportWarehouse}
              />
              <ShareTrackingBar
                requestId={request.id}
                communeName={communeName(data, request.communeId)}
              />
            </aside>
          </div>
          {historyOpen && assignment && (
            <NgoDialog
              title="Historial del aporte"
              busy={p.busy}
              close={() => setHistoryOpen(false)}
            >
              <p>
                {assignment.code} · Confirmado {date(assignment.createdAt)}
              </p>
              <LineItems data={data} lines={assignment.lines} />
              <Suspense fallback={<p role="status">Cargando respuesta original…</p>}>
                <Proposal {...p} command={command} id={assignment.proposalId} embedded />
              </Suspense>
            </NgoDialog>
          )}
        </OperationResultContext.Provider>
      </>
    );
  }

  return <Alert>No se encontró una operación accesible para esta cuenta.</Alert>;
}
