import Missing from './Missing';
import { useWorkspaceFilter } from './WorkspaceControls';
import RequestCorrection from './RequestCorrection';
export { ReceiptDetail } from './ReceptionForm';
import { PriorityReason } from './AssessmentSummary';
import { useContext, useEffect, useId } from 'react';
import { communityRequestStep } from './request-progress';
import { Plus } from 'lucide-react';
import type { PageProps, Request, Dispatch } from './types';
import {
  Header,
  Panel,
  Empty,
  Alert,
  Badge,
  Table,
  Cell,
  Meta,
  LineItems,
  Link,
  ActionLink,
  date,
  num,
  productName,
  unit,
  ngoName,
  tabKeys,
  WorkspaceRefreshContext,
} from './ui';

export function RequestList({ data, rows }: { data: PageProps['data']; rows: Request[] }) {
  if (!rows.length)
    return (
      <Empty
        title={
          data.workspace.summary.requests
            ? 'No hay solicitudes con estos filtros'
            : 'Aún no tienes solicitudes'
        }
      >
        {data.workspace.summary.requests
          ? 'Cambia el filtro de estado para consultar otras solicitudes.'
          : 'Registra los productos que necesita tu comunidad.'}
      </Empty>
    );
  return (
    <ul className="community-list">
      {rows.map((r) => {
        const deliveries = data.dispatches.filter((x) => x.requestId === r.id);
        const delivery =
          deliveries.find(
            (x) =>
              x.arrivedAt &&
              !data.receipts.some(
                (receipt) => receipt.dispatchId === x.id && receipt.final !== false,
              ),
          ) ??
          deliveries.find((x) => x.state === 'INTERRUMPIDO' || x.state === 'EN_TRANSITO') ??
          deliveries.find((x) => x.state === 'AUTORIZADO') ??
          deliveries.at(-1);
        const step = communityRequestStep(data, r, delivery);
        const awaitingPickup = delivery?.state === 'AUTORIZADO' && step.tone === 'normal';
        const status =
          r.state === 'ATENDIDA' ? 'Atendida' : awaitingPickup ? 'Por recoger' : step.title;
        const requestedTotal = r.balance.reduce((sum, l) => sum + l.requested, 0);
        const receivedCapped = r.balance.reduce(
          (sum, l) => sum + Math.min(l.received, l.requested),
          0,
        );
        const receivedTotal = r.balance.reduce((sum, l) => sum + l.received, 0);
        const committedCapped = r.balance.reduce(
          (sum, l) => sum + Math.min(Math.max(l.approved, l.received), l.requested),
          0,
        );
        const committedTotal = r.balance.reduce(
          (sum, l) => sum + Math.max(l.approved, l.received),
          0,
        );
        const receivedPct =
          requestedTotal > 0
            ? Math.min(100, Math.round((receivedCapped / requestedTotal) * 100))
            : 0;
        const committedPct =
          requestedTotal > 0
            ? Math.min(100, Math.round((committedCapped / requestedTotal) * 100))
            : 0;
        const completedProducts = r.balance.filter(
          (l) => l.received >= l.requested && l.unsatisfied === 0,
        ).length;
        const extraUnits = Math.max(0, Math.max(committedTotal, receivedTotal) - requestedTotal);
        return (
          <li className="community-list-item request-list-item" key={r.id}>
            <div className="community-list-title">
              <div className="request-preview-head">
                <span className="community-list-status">{status}</span>
                <small>
                  <time dateTime={r.createdAt}>{date(r.createdAt, true)}</time>
                </small>
              </div>
              <p className="community-request-items">
                {r.lines.slice(0, 3).map((line) => (
                  <span key={line.productId}>
                    {num(line.quantity)} {productName(data, line.productId)}
                  </span>
                ))}
                {r.lines.length > 3 && (
                  <span className="community-request-more">+{r.lines.length - 3} más</span>
                )}
              </p>
              {requestedTotal > 0 && (
                <div
                  className="request-preview-progress"
                  aria-label={`Avance del paquete: ${receivedPct}% recibido, ${committedPct}% cubierto`}
                >
                  <div className="request-progress-track">
                    <span
                      className="request-progress-committed"
                      style={{ width: `${committedPct}%` }}
                    />
                    <span
                      className="request-progress-received"
                      style={{ width: `${receivedPct}%` }}
                    />
                  </div>
                  <div className="request-progress-meta">
                    <span>
                      {receivedPct}% recibido ({num(receivedTotal)}/{num(requestedTotal)})
                    </span>
                    {r.balance.length > 1 && (
                      <span>
                        {completedProducts} de {r.balance.length} completos
                      </span>
                    )}
                    {committedPct > receivedPct && <span>{committedPct}% en curso</span>}
                    {extraUnits > 0 && (
                      <span className="request-progress-extra">+{num(extraUnits)} extra</span>
                    )}
                  </div>
                </div>
              )}
            </div>
            <ActionLink to={`/comuna/solicitudes/${r.id}`}>Ver detalles</ActionLink>
          </li>
        );
      })}
    </ul>
  );
}
export function RequestsPage({ data }: PageProps) {
  const [status, setStatus] = useWorkspaceFilter('status');
  const workspace = useContext(WorkspaceRefreshContext);
  const rows = data.requests.filter((request) => !status || request.state === status);
  const total = data.workspace.pagination.requests?.total ?? rows.length;
  const canRequest = data.communityAccessVersion
    ? data.user.permissions?.includes('requests')
    : true;
  return (
    <section className="community-requests">
      <WorkspaceRefreshContext.Provider
        value={workspace && { ...workspace, emergencyFilter: undefined }}
      >
        <Header
          title="Solicitudes"
          action={
            canRequest && (
              <Link to="/comuna/solicitudes/nueva" className="btn primary">
                <Plus size={17} aria-hidden="true" />
                Nueva solicitud
              </Link>
            )
          }
        />
      </WorkspaceRefreshContext.Provider>
      <div
        className="requests-filter-pills"
        role="group"
        aria-label="Filtrar solicitudes por estado"
      >
        {(
          [
            ['', 'Todas'],
            ['PRESENTADA', 'Presentadas'],
            ['EN_ATENCION', 'En atención'],
            ['PARCIAL', 'Parciales'],
            ['ATENDIDA', 'Atendidas'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value || 'all'}
            type="button"
            className={`requests-filter-pill${status === value ? ' is-active' : ''}`}
            aria-pressed={status === value}
            onClick={() => setStatus(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {rows.length < total && (
        <p className="community-request-count">
          {rows.length} de {total} solicitudes
        </p>
      )}
      <RequestList data={data} rows={rows} />
    </section>
  );
}
export function RequestDetail({
  data,
  command,
  busy,
  id,
  embedded = false,
  concise = false,
}: PageProps & { id: string; embedded?: boolean; concise?: boolean }) {
  const r = data.requests.find((x) => x.id === id);
  if (!r) return <Missing />;
  const dispatches = data.dispatches.filter((x) => x.requestId === id);
  return (
    <>
      {!embedded && (
        <Header
          title={r.situation?.trim() || 'Solicitud de ayuda'}
          description={`Ref. ${r.code}`}
          back="/comuna/solicitudes"
          action={<Badge state={r.state} />}
        />
      )}
      <Panel>
        <Meta
          items={
            concise
              ? [
                  ['Situación', r.situation],
                  ...(r.justification
                    ? [['Detalle adicional', r.justification] as [string, string]]
                    : []),
                  [
                    'Prioridad de atención',
                    <>
                      <Badge state={r.priority} />
                      <PriorityReason assessment={r.priorityAssessment} />
                    </>,
                  ],
                ]
              : [
                  ['Comunidad', data.communes[0]?.name],
                  ['Personas afectadas', r.population ?? 'Por confirmar'],
                  ['Registro', date(r.createdAt)],
                  [
                    'Prioridad de atención',
                    <>
                      <Badge state={r.priority} />
                      <PriorityReason assessment={r.priorityAssessment} />
                    </>,
                  ],
                  ['Situación', r.situation],
                  ...(r.justification
                    ? [['Detalle adicional', r.justification] as [string, string]]
                    : []),
                ]
          }
        />
      </Panel>
      {!embedded && (
        <>
          <Panel
            title="Cobertura por producto"
            subtitle="Aprobado o en traslado todavía no significa recibido."
          >
            <Table
              columns={[
                'Producto / unidad',
                'Solicitado',
                'Aprobado no recibido',
                'Recibido conforme',
                'Sin asignar',
                'Aún no satisfecho',
              ]}
            >
              {r.balance.map((l) => (
                <tr key={l.productId}>
                  <Cell label="Producto / unidad">
                    <strong>{productName(data, l.productId)}</strong>
                    <small>{unit(data, l.productId)}</small>
                  </Cell>
                  <Cell label="Solicitado" className="numeric">
                    {l.requested}
                  </Cell>
                  <Cell label="Aprobado no recibido" className="numeric">
                    {l.approvedNotReceived}
                  </Cell>
                  <Cell label="Recibido conforme" className="numeric highlight">
                    {l.received}
                  </Cell>
                  <Cell label="Sin asignar" className="numeric">
                    {l.unassigned}
                  </Cell>
                  <Cell label="Aún no satisfecho" className="numeric">
                    {l.unsatisfied}
                  </Cell>
                </tr>
              ))}
            </Table>
          </Panel>
          <Panel title="Traslados asociados">
            {dispatches.length ? (
              <Table columns={['Traslado', 'Origen', 'Productos', 'Avance', 'Recepción']}>
                {dispatches.map((x) => (
                  <tr key={x.id}>
                    <Cell label="Traslado">
                      <strong>{x.code}</strong>
                    </Cell>
                    <Cell label="Origen">{ngoName(data, x.ngoId)}</Cell>
                    <Cell label="Productos">
                      <LineItems data={data} lines={x.lines} />
                    </Cell>
                    <Cell label="Avance">
                      <Badge
                        state={data.receipts.find((r) => r.dispatchId === x.id)?.state ?? x.state}
                      />
                    </Cell>
                    <Cell label="Recepción">
                      <ActionLink to={`/comuna/recepciones/${x.id}`}>
                        {data.receipts.some((r) => r.dispatchId === x.id)
                          ? 'Ver recepción'
                          : x.arrivedAt
                            ? 'Confirmar recepción'
                            : 'Ver entrega esperada'}
                      </ActionLink>
                    </Cell>
                  </tr>
                ))}
              </Table>
            ) : (
              <Empty title="Todavía no hay traslados autorizados">
                La ONG debe confirmar su aporte y autorizar la salida.
              </Empty>
            )}
          </Panel>
        </>
      )}
      {!concise && (
        <Alert>
          Las diferencias de una recepción permanecen como observaciones. Las cantidades nunca
          aprobadas continúan sin asignar. La reposición se autoriza desde la recepción original; no
          registres otra necesidad para la misma discrepancia.
        </Alert>
      )}
      {!concise && (
        <RequestCorrection
          compact={concise}
          key={r.id}
          data={data}
          command={command}
          busy={busy}
          request={r}
        />
      )}
    </>
  );
}
export function ReceiptsPage({ data }: PageProps) {
  const [section, setSection] = useWorkspaceFilter('receiptSection', 'pending'),
    tabsId = useId();
  const workspace = useContext(WorkspaceRefreshContext);
  const groups = data.workspace.receiptGroups ?? { pending: 0, expected: 0, completed: 0 };
  const labels = { pending: 'Por confirmar', expected: 'Esperadas', completed: 'Finalizadas' };
  const current = Object.hasOwn(labels, section) ? (section as keyof typeof labels) : 'pending';
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('receiptSection')) return;
    if (groups.pending > 0) return;
    const next = groups.expected > 0 ? 'expected' : groups.completed > 0 ? 'completed' : null;
    if (next && next !== current) setSection(next);
  }, [groups.pending, groups.expected, groups.completed, current, setSection]);
  return (
    <>
      <WorkspaceRefreshContext.Provider
        value={workspace && { ...workspace, emergencyFilter: undefined, emergencyLabel: undefined }}
      >
        <Header title="Recepciones" />
      </WorkspaceRefreshContext.Provider>
      <div
        className="community-receipt-tabs"
        role="tablist"
        aria-label="Entregas"
        onKeyDown={tabKeys}
      >
        {Object.entries(labels).map(([key, label]) => (
          <button
            key={key}
            id={`${tabsId}-${key}`}
            role="tab"
            aria-selected={current === key}
            aria-controls={`${tabsId}-content`}
            tabIndex={current === key ? 0 : -1}
            onClick={() => setSection(key)}
          >
            {label}
            <span>{groups[key as keyof typeof groups]}</span>
          </button>
        ))}
      </div>
      <section role="tabpanel" id={`${tabsId}-content`} aria-labelledby={`${tabsId}-${current}`}>
        {data.dispatches.length ? (
          <ReceiptList data={data} rows={data.dispatches} />
        ) : (
          <Empty
            title={
              current === 'pending'
                ? 'Sin entregas por confirmar'
                : current === 'expected'
                  ? 'Sin entregas esperadas'
                  : 'Sin recepciones finalizadas'
            }
          />
        )}
      </section>
    </>
  );
}
function ReceiptList({ data, rows }: { data: PageProps['data']; rows: Dispatch[] }) {
  if (!rows.length) return <Empty title="No hay entregas en esta sección" />;
  return (
    <ul className="community-receipt-cards">
      {rows.map((x) => {
        const receipt = data.receipts.find((r) => r.dispatchId === x.id);
        const closed = ['CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO'].includes(
          x.state,
        );
        const when = x.arrivedAt ?? x.createdAt;
        const action = receipt
          ? receipt.final === false
            ? 'Continuar recepción'
            : 'Ver constancia'
          : closed
            ? 'Consultar cierre'
            : x.arrivedAt
              ? 'Verificar entrega'
              : 'Ver detalle';
        const destination = x.destination?.name;
        return (
          <li className="community-receipt-card" key={x.id}>
            <div className="community-receipt-card-top">
              <div className="community-list-title">
                <strong>{ngoName(data, x.ngoId)}</strong>
                <small>
                  <time dateTime={when}>{date(when, true)}</time>
                  {destination ? ` · ${destination}` : ''}
                </small>
              </div>
              <Badge state={receipt?.state ?? x.state} />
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
            <div className="community-receipt-card-foot">
              <ActionLink to={`/comuna/recepciones/${x.id}`}>{action}</ActionLink>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
export { default as Missing } from './Missing';
