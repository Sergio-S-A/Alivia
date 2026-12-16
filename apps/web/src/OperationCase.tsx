import { deferredPage } from './deferred-page';
import { Suspense, useState } from 'react';
import { Share2 } from 'lucide-react';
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
  ngoName,
  shortCode,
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
  import('./SupportRequest').then((m) => m.default),
);
const Assignment = deferredPage('AssignmentDetail', () =>
  import('./OngPages').then((m) => m.AssignmentDetail),
);
const Dispatch = deferredPage('OngDispatchDetail', () =>
  import('./OngPages').then((m) => m.OngDispatchDetail),
);
const Receipt = deferredPage('ReceiptDetail', () =>
  import('./ReceptionForm').then((m) => m.ReceiptDetail),
);
const Brigade = deferredPage('BrigadeDispatchDetail', () =>
  import('./BrigadaPages').then((m) => m.BrigadeDispatchDetail),
);

export default function OperationCase(p: PageProps & { id: string; kind: string }) {
  const { data, id, kind } = p;
  const [supportWarehouse, setSupportWarehouse] = useState('');
  const [committedId, setCommittedId] = useState('');
  const [transitionMessage, setTransitionMessage] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  const command: PageProps['command'] = async (type, payload, options) => {
    const result = await p.command(type, payload, {
      ...options,
      feedback: data.user.role === 'ONG' ? 'local' : options?.feedback,
    });
    if (data.user.role === 'ONG' && ['COMMIT_SUPPORT', 'PREPARE_DELIVERY'].includes(type)) {
      setTransitionMessage(result.message);
    }
    if (type === 'COMMIT_SUPPORT' && result.id) setCommittedId(result.id);
    if (data.user.role === 'ONG') setHistoryOpen(false);
    return result;
  };

  const assignment = data.assignments.find(
    (x) => x.id === (kind === 'asignaciones' ? id : committedId),
  );
  const dispatch = data.dispatches.find(
    (x) => x.id === (['despachos', 'recepciones'].includes(kind) ? id : assignment?.dispatchId),
  );
  const requestId = kind === 'solicitudes' ? id : (assignment?.requestId ?? dispatch?.requestId);
  const request = data.requests.find((x) => x.id === requestId);
  const deliveries = data.dispatches.filter((x) => x.requestId === requestId);
  const [selected] = useState(dispatch?.id ?? '');
  const active =
    deliveries.find((x) => x.id === selected) ??
    dispatch ??
    deliveries.find(
      (x) => x.arrivedAt && !data.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
    ) ??
    deliveries.find((x) => x.state === 'INTERRUMPIDO' || x.state === 'EN_TRANSITO') ??
    deliveries.find((x) => x.state === 'AUTORIZADO') ??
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
    const publicCommuneLabel = communeName(data, dispatch.communeId);
    return (
      <div className="brigade-shell">
        <Suspense fallback={<p role="status">Cargando traslado…</p>}>
          <Brigade
            {...p}
            id={dispatch.id}
            headerAction={
              <button
                type="button"
                className="btn secondary request-share-trigger"
                onClick={() => setShareOpen(true)}
              >
                <Share2 size={15} aria-hidden="true" />
                Compartir
              </button>
            }
          />
        </Suspense>
        {shareOpen && (
          <NgoDialog title="Seguimiento público" close={() => setShareOpen(false)}>
            <ShareTrackingBar
              requestId={requestId}
              publicCode={request?.publicCode ?? request?.code ?? dispatch.code}
              communeName={publicCommuneLabel}
            />
          </NgoDialog>
        )}
      </div>
    );
  }

  if (data.user.role === 'COM' && kind === 'recepciones' && dispatch) {
    const dispatchLabel = shortCode(dispatch.publicCode ?? dispatch.code, 'dispatch', dispatch.id);
    const destinationLabel = dispatch.destination?.name ?? communeName(data, dispatch.communeId);
    const publicCommuneLabel = communeName(data, dispatch.communeId);
    const senderLabel = ngoName(data, dispatch.ngoId);
    return (
      <div className="community-case-shell">
        <Header
          title={`Entrega de ${senderLabel}`}
          description={`${destinationLabel} · Ref. ${dispatchLabel}`}
          back={back}
          action={
            <div className="request-header-actions">
              <Badge
                state={
                  data.receipts.find((r) => r.dispatchId === dispatch.id)?.state ?? dispatch.state
                }
              />
              <button
                type="button"
                className="btn secondary request-share-trigger"
                onClick={() => setShareOpen(true)}
              >
                <Share2 size={15} aria-hidden="true" />
                Compartir
              </button>
            </div>
          }
        />
        <div className="community-case-single">
          <Suspense fallback={<p role="status">Cargando recepción…</p>}>
            <Receipt {...p} id={dispatch.id} embedded />
          </Suspense>
          <details className="details operation-background request-card">
            <summary>Ver contexto de solicitud y seguimiento</summary>
            <OperationSummary data={data} requestId={requestId} dispatch={dispatch} />
          </details>
        </div>
        {shareOpen && (
          <NgoDialog title="Seguimiento público" close={() => setShareOpen(false)}>
            <ShareTrackingBar
              requestId={requestId}
              publicCode={request?.publicCode ?? request?.code ?? dispatch.code}
              communeName={publicCommuneLabel}
            />
          </NgoDialog>
        )}
      </div>
    );
  }

  if (data.user.role === 'COM' && kind === 'solicitudes' && request) {
    const requestLabel = shortCode(request.publicCode ?? request.code, 'request', request.id);
    const communeLabel = communeName(data, request.communeId);
    const requestHeading = request.situation?.trim() || 'Solicitud de ayuda';
    const arrivedPending = deliveries.find(
      (x) =>
        x.state === 'LLEGADA_REGISTRADA' &&
        x.arrivedAt &&
        !data.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
    );
    const canConfirmInline = Boolean(
      arrivedPending &&
      (!data.communityAccessVersion ||
        data.user.communityRole === 'REPRESENTATIVE' ||
        data.user.permissions?.includes('receipts')),
    );

    const headerActions = (
      <div className="request-header-actions">
        <RequestCorrection {...p} request={request} />
        <button
          type="button"
          className="btn secondary request-share-trigger"
          onClick={() => setShareOpen(true)}
        >
          <Share2 size={15} aria-hidden="true" />
          Compartir
        </button>
      </div>
    );

    const requestDetailsPanel = (
      <div className="request-info-stack">
        <section className="request-card request-info-card" aria-label="Detalle de la solicitud">
          <h2>Información de la solicitud</h2>
          <Meta
            items={[
              ['Código', requestLabel],
              ['Registro', date(request.createdAt)],
              ['Personas afectadas', request.population ?? 'Por confirmar'],
              [
                'Prioridad de atención',
                <>
                  <Badge state={request.priority} />
                  <PriorityReason assessment={request.priorityAssessment} />
                </>,
              ],
              ['Situación', request.situation],
              ...(request.justification
                ? ([['Detalle adicional', request.justification]] as [string, string][])
                : []),
            ]}
          />
          {Boolean(request.revisions?.length) && (
            <details className="request-revisions">
              <summary>Historial de correcciones ({request.revisions!.length})</summary>
              <ul>
                {request.revisions!.map((revision) => (
                  <li key={revision.version}>
                    Versión {revision.version}: {revision.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <ShareTrackingBar
          requestId={request.id}
          publicCode={request.publicCode ?? request.code}
          communeName={communeLabel}
        />
      </div>
    );

    const deliveriesList =
      deliveries.length > 0 ? (
        <section
          className="request-deliveries community-deliveries"
          aria-label="Entregas asociadas"
        >
          <h2>Entregas ({deliveries.length})</h2>
          {deliveries.map((item) => (
            <Link
              className="community-delivery-link"
              key={item.id}
              to={`/comuna/recepciones/${item.id}`}
            >
              <div>
                <strong>{ngoName(data, item.ngoId)}</strong>
                <small>
                  {item.destination?.name ?? communeLabel} · Ref.{' '}
                  {shortCode(item.publicCode ?? item.code, 'dispatch', item.id)}
                </small>
              </div>
              <Badge
                state={
                  data.receipts.find((receipt) => receipt.dispatchId === item.id)?.state ??
                  item.state
                }
              />
            </Link>
          ))}
        </section>
      ) : (
        <section className="request-card request-deliveries-empty" aria-label="Entregas asociadas">
          <h2>Aún no hay entregas en curso</h2>
          <p>
            Cuando una organización confirme un aporte y prepare la carga, aparecerán aquí las
            entregas y sus recepciones.
          </p>
        </section>
      );

    return (
      <div className="community-case-shell">
        <Header
          title={requestHeading}
          description={`Ref. ${requestLabel}`}
          back={back}
          action={headerActions}
        />
        {canConfirmInline && arrivedPending ? (
          <div className="community-case-single">
            <Suspense fallback={<p role="status">Cargando recepción…</p>}>
              <Receipt {...p} id={arrivedPending.id} embedded />
            </Suspense>
            <details className="details operation-background request-card">
              <summary>Ver información de la solicitud</summary>
              {requestDetailsPanel}
            </details>
          </div>
        ) : (
          <RequestOverview
            data={data}
            request={request}
            dispatch={active}
            deliveryTo={active ? `/comuna/recepciones/${active.id}` : undefined}
            deliveriesCount={deliveries.length}
            deliveriesPanel={deliveriesList}
            detailsPanel={requestDetailsPanel}
            contextSummary={{
              population: request.population,
              createdAt: date(request.createdAt, true),
              priority: request.priority,
            }}
          />
        )}
        {shareOpen && (
          <NgoDialog title="Seguimiento público" close={() => setShareOpen(false)}>
            <ShareTrackingBar
              requestId={request.id}
              publicCode={request.publicCode ?? request.code}
              communeName={communeLabel}
            />
          </NgoDialog>
        )}
      </div>
    );
  }

  if (data.user.role === 'ONG' && request) {
    const state = receiptStatus(
      data.receipts.find((r) => r.dispatchId === dispatch?.id),
      dispatch?.preparationPending
        ? 'RESERVADA'
        : dispatch && !dispatch.withdrawnAt && !dispatch.acceptedAt
          ? 'PREPARADA'
          : (dispatch?.state ??
            (assignment?.state === 'RESERVADA' && assignment.preparedAt
              ? 'PREPARADA'
              : assignment?.state) ??
            request.state),
    );
    const requestRef = `Solicitud ${shortCode(request.publicCode ?? request.code, 'request', request.id)}`;
    const ngoDescription = request.situation?.trim()
      ? `${request.situation.trim()} · ${requestRef}`
      : requestRef;
    return (
      <>
        <Header
          title={communeName(data, request.communeId)}
          description={ngoDescription}
          back={back}
          action={
            <div className="request-header-actions">
              <NgoStatus state={state} />
              <button
                type="button"
                className="btn secondary request-share-trigger"
                onClick={() => setShareOpen(true)}
              >
                <Share2 size={15} aria-hidden="true" />
                Compartir
              </button>
            </div>
          }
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
                warehouseId={assignment?.warehouseId ?? supportWarehouse}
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
                {shortCode(assignment.code, 'request', assignment.requestId)} · Confirmado{' '}
                {date(assignment.createdAt)}
              </p>
              <LineItems data={data} lines={assignment.lines} />
            </NgoDialog>
          )}
          {shareOpen && (
            <NgoDialog title="Seguimiento público" close={() => setShareOpen(false)}>
              <ShareTrackingBar
                requestId={request.id}
                publicCode={request.publicCode ?? request.code}
                communeName={communeName(data, request.communeId)}
              />
            </NgoDialog>
          )}
        </OperationResultContext.Provider>
      </>
    );
  }

  return <Alert>No se encontró una operación accesible para esta cuenta.</Alert>;
}
