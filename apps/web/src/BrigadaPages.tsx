import { PickupOffers } from './AvailablePickups';
import './brigade.css';
import BrigadeRoute from './BrigadeRoute';
import BrigadeActions, { type BrigadeAction } from './BrigadeActions';
import { CommunityResult } from './CommunityFeedback';
import { brigadeDashboardTasks } from './workspace-selection';
import {
  needsAccessCheck,
  brigadeTaskLabel,
  brigadeStatus,
  brigadeCargo,
} from './dispatch-guidance';
import { canBrigade } from './responder-permissions';
import { DispatchActions } from './StabilizationActions';
import { useEffect, useState, type ReactNode } from 'react';
import { MapPin, PackageCheck, ArrowRight } from 'lucide-react';
import type { Dispatch, PageProps } from './types';
import {
  Header,
  Panel,
  Empty,
  ErrorBox,
  Table,
  Cell,
  Meta,
  LineTable,
  Link,
  ActionLink,
  ConfirmDialog,
  date,
  communeName,
  ngoName,
  num,
  productName,
} from './ui';
import Missing from './Missing';

export function BrigadaDashboard(p: PageProps) {
  const { data } = p;
  const pending = brigadeDashboardTasks(data);
  if (data.responderAccessVersion && !pending.length && !data.availablePickups?.length)
    return (
      <div className="brigade-shell">
        <Header title="Inicio" />
        <Panel>
          <Empty
            title={
              data.workspace.totals.dispatchHistory
                ? 'No hay traslados pendientes'
                : 'No hay ayuda preparada ni traslados pendientes'
            }
            action={
              <Link
                className="btn primary"
                to={
                  data.workspace.totals.dispatchHistory
                    ? '/brigada/despachos'
                    : '/brigada/disponibles'
                }
              >
                {data.workspace.totals.dispatchHistory
                  ? 'Consultar historial'
                  : 'Consultar ayuda disponible'}
                <ArrowRight size={17} />
              </Link>
            }
          >
            {data.workspace.totals.dispatchHistory
              ? 'Puedes consultar el historial de traslados finalizados.'
              : 'Las ONG preparan la ayuda y tu brigada elige qué entregas puede asumir.'}
          </Empty>
        </Panel>
      </div>
    );
  return (
    <div className="brigade-shell">
      <Header title="Inicio" />
      <div className="brigade-home">
        {pending.length > 0 && (
          <section>
            <h2>Traslados del equipo</h2>
            <BrigadeDispatchList data={data} dispatches={pending} highlightFirst />
          </section>
        )}
        {Boolean(data.availablePickups?.length) && (
          <section>
            <h2>Ayuda disponible para recoger</h2>
            <PickupOffers {...p} preview />
          </section>
        )}
        <ActionLink to="/brigada/despachos">Historial de traslados</ActionLink>
      </div>
    </div>
  );
}
function BrigadeDispatchList({
  data,
  dispatches,
  highlightFirst = false,
}: {
  data: PageProps['data'];
  dispatches: Dispatch[];
  highlightFirst?: boolean;
}) {
  if (!dispatches.length)
    return (
      <Empty
        title={
          data.dispatches.length
            ? 'No hay traslados en esta etapa'
            : 'No hay salidas autorizadas para tu brigada'
        }
      />
    );
  return (
    <ul className="brigade-dispatch-list">
      {dispatches.map((dispatch, index) => {
        const to = `/brigada/despachos/${dispatch.id}`;
        const next = highlightFirst && index === 0;
        const action = brigadeTaskLabel(data, dispatch);
        const pickup =
          dispatch.originAtWithdrawal?.name ??
          data.warehouses.find((w) => w.id === dispatch.warehouseId)?.name ??
          ngoName(data, dispatch.ngoId);
        const destination = dispatch.destination?.name ?? communeName(data, dispatch.communeId);
        const lines = dispatch.authorizedLines ?? dispatch.lines;
        return (
          <li className={next ? 'brigade-dispatch-next' : ''} key={dispatch.id}>
            <div className="brigade-dispatch-info">
              <div className="brigade-dispatch-head">
                <h3>{destination}</h3>
                <BrigadeStatus data={data} dispatch={dispatch} />
              </div>
              <p>Recogida en {pickup}</p>
              <p className="community-request-items">
                {lines.slice(0, 3).map((line) => (
                  <span key={line.productId}>
                    {num(line.quantity)} {productName(data, line.productId)}
                  </span>
                ))}
                {lines.length > 3 && (
                  <span className="community-request-more">+{lines.length - 3} más</span>
                )}
              </p>
            </div>
            <Link className={next ? 'btn primary' : 'btn secondary'} to={to}>
              {action}
              <ArrowRight size={16} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
function BrigadeStatus({ data, dispatch }: { data: PageProps['data']; dispatch: Dispatch }) {
  const status = brigadeStatus(data, dispatch);
  return <span className={`brigade-status ${status.tone}`}>{status.label}</span>;
}
export function BrigadeDispatches(p: PageProps) {
  const { data } = p;
  return (
    <div className="brigade-shell">
      <Header title="Traslados" />
      <p className="brigade-guide-hint">
        Cómo funciona: 1. Verifica el acceso · 2. Recoge la carga · 3. Confirma la llegada.
      </p>
      <BrigadeDispatchList data={data} dispatches={data.dispatches} highlightFirst />
      {Boolean(data.availablePickups?.length) && (
        <section className="brigade-available-section">
          <h2>Ayuda disponible para asumir</h2>
          <PickupOffers {...p} preview />
        </section>
      )}
    </div>
  );
}
export function BrigadeDispatchDetail({
  data,
  command,
  busy,
  id,
  embedded = false,
  headerAction,
}: PageProps & { id: string; embedded?: boolean; headerAction?: ReactNode }) {
  const x = data.dispatches.find((x) => x.id === id);
  const receipt = data.receipts.find((r) => r.dispatchId === id),
    warehouse = data.warehouses.find((w) => w.id === x?.warehouseId);
  const [confirm, setConfirm] = useState<'withdraw' | 'arrive' | null>(null),
    [error, setError] = useState<unknown>(null);
  const [action, setAction] = useState<BrigadeAction | null>(null),
    [message, setMessage] = useState(''),
    [mapViewed, setMapViewed] = useState(false);
  const [, updateClock] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => updateClock((value) => value + 1), 30000);
    return () => clearInterval(timer);
  }, []);
  if (!x) return <Missing />;
  const status = brigadeStatus(data, x),
    closed = status.closed;
  const owns = !data.responderAccessVersion || x.brigadeId === data.user.entityId;
  const canMove = owns && canBrigade(data, 'transfers') && !closed;
  const regular = canMove && !x.pendingReturn && !x.pendingHandoff;
  const needsCheck = needsAccessCheck(x),
    cargo = brigadeCargo(x);
  const destination = x.destination?.name ?? communeName(data, x.communeId);
  const pickup = x.originAtWithdrawal?.name ?? warehouse?.name ?? ngoName(data, x.ngoId);
  const localCommand: PageProps['command'] = async (type, payload, options) => {
    const result = await command(type, payload, { ...options, feedback: 'local' });
    setMessage(result.message);
    return result;
  };
  async function save() {
    try {
      await localCommand(confirm === 'withdraw' ? 'WITHDRAW' : 'ARRIVE', {
        id,
        version: x!.version ?? 1,
        ...(confirm === 'withdraw'
          ? { complete: true }
          : { location: (x!.destination?.reference || destination).slice(0, 300) }),
      });
      setConfirm(null);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }
  const milestones = [
    { name: 'Asumido', at: x.acceptedAt },
    {
      name: x.state === 'RETIRO_IMPOSIBLE' ? 'Retiro no realizado' : 'Retiro',
      at: x.withdrawnAt ?? x.withdrawal?.at,
    },
    { name: 'Llegada', at: x.arrivedAt },
    { name: 'Recepción', at: receipt?.final !== false ? receipt?.confirmedAt : undefined },
  ];
  const brigadeStep = closed ? 4 : x.arrivedAt ? 4 : x.withdrawnAt ? 3 : !needsCheck ? 2 : 1;
  return (
    <div className="brigade-detail">
      {!embedded && (
        <Header
          title={destination}
          description={`Desde ${pickup}`}
          back="/brigada/despachos"
          action={headerAction}
        />
      )}
      <CommunityResult message={message} />
      <ErrorBox error={confirm ? null : error} />
      {!closed && (
        <ol className="guided-steps" aria-label="Pasos del traslado">
          <li className={brigadeStep > 1 ? 'done' : 'current'}>
            <span>1</span>Acceso
          </li>
          <li className={brigadeStep > 2 ? 'done' : brigadeStep === 2 ? 'current' : ''}>
            <span>2</span>Recoger
          </li>
          <li className={brigadeStep > 3 ? 'done' : brigadeStep === 3 ? 'current' : ''}>
            <span>3</span>Llegada
          </li>
        </ol>
      )}
      <section className={`brigade-decision ${status.tone}`} aria-label="Estado y siguiente paso">
        <div>
          <h2>{status.label}</h2>
          <p>{status.message}</p>
          {x.state === 'RETIRO_IMPOSIBLE' && x.withdrawal?.reason && (
            <p className="brigade-reason">
              <strong>Motivo:</strong> {x.withdrawal.reason}
            </p>
          )}
          {!closed && x.incidents?.at(-1) && (
            <small>
              {x.incidents.at(-1)!.location} · {date(x.incidents.at(-1)!.at)}
            </small>
          )}
        </div>
        <div className="brigade-main-actions">
          {canBrigade(data, 'transfers') &&
          !closed &&
          x.pendingHandoff?.brigadeId === data.user.entityId ? (
            <button
              id="operation-primary"
              className="btn primary"
              disabled={busy}
              onClick={() => setAction('accept-handoff')}
            >
              Revisar transferencia
            </button>
          ) : regular &&
            (x.state === 'INTERRUMPIDO' || (x.state === 'AUTORIZADO' && !x.preparationPending)) &&
            needsCheck ? (
            <button
              id="operation-primary"
              className="btn primary"
              disabled={busy}
              onClick={() => setAction('route')}
            >
              Paso 1: Comprobar acceso
            </button>
          ) : regular && x.state === 'AUTORIZADO' && !x.preparationPending && !needsCheck ? (
            <button
              id="operation-primary"
              className="btn primary"
              disabled={busy}
              onClick={() => {
                setError(null);
                setConfirm('withdraw');
              }}
            >
              <PackageCheck size={17} />
              Paso 2: Confirmar retiro
            </button>
          ) : regular && x.state === 'INTERRUMPIDO' ? (
            <button
              id="operation-primary"
              className="btn primary"
              disabled={busy}
              onClick={() => setAction('resume')}
            >
              Reanudar traslado
            </button>
          ) : regular && x.state === 'EN_TRANSITO' ? (
            <button
              id="operation-primary"
              className="btn primary"
              disabled={busy}
              onClick={() => {
                setError(null);
                setConfirm('arrive');
              }}
            >
              <MapPin size={17} />
              Paso 3: Registrar llegada
            </button>
          ) : null}
          {canMove && (
            <button
              className="btn text brigade-problem-btn"
              disabled={busy}
              onClick={() => setAction('incident')}
            >
              Informar problema
            </button>
          )}
        </div>
      </section>
      {embedded && (
        <p className="brigade-trip-endpoints">
          <strong>Recogida:</strong> {pickup} · <strong>Entrega:</strong> {destination}
        </p>
      )}
      <div className={closed ? 'brigade-result-layout' : 'brigade-journey-layout'}>
        <section className="brigade-cargo" aria-label="Carga del traslado">
          <h2>{!x.withdrawnAt && !closed ? 'Productos por recoger' : 'Resultado de la carga'}</h2>
          {!cargo.length ? (
            <p>No hay cantidades registradas para este traslado.</p>
          ) : !x.withdrawnAt && !closed ? (
            <ul className="cargo-lines">
              {cargo.map((line) => (
                <li key={line.productId}>
                  <span>
                    {data.products.find((product) => product.id === line.productId)?.name}
                  </span>
                  <div>
                    <strong>{line.authorized}</strong>
                    <small>
                      {data.products.find((product) => product.id === line.productId)?.unit}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Table columns={['Producto', 'Autorizado', 'Retirado', 'En custodia']}>
              {cargo.map((line) => (
                <tr key={line.productId}>
                  <Cell label="Producto">
                    <strong>
                      {data.products.find((product) => product.id === line.productId)?.name}
                    </strong>
                    <small>
                      {data.products.find((product) => product.id === line.productId)?.unit}
                    </small>
                  </Cell>
                  <Cell label="Autorizado">{line.authorized}</Cell>
                  <Cell label="Retirado">{line.withdrawn}</Cell>
                  <Cell label="En custodia">{line.custody}</Cell>
                </tr>
              ))}
            </Table>
          )}
          {Boolean(
            x.withdrawnAt || closed || x.custody?.lines.some((line) => line.quantity > 0),
          ) && (
            <p className="brigade-custody-label">
              {x.custody?.lines.some((line) => line.quantity > 0)
                ? `Custodia: ${data.brigades.find((brigade) => brigade.id === x.brigadeId)?.name ?? 'Brigada'}. Ubicación: ${x.custody.location ?? 'Sin registrar'}.`
                : 'Sin productos en custodia.'}
            </p>
          )}
          {canMove && !x.pendingHandoff && !x.pendingReturn && (
            <details className="details brigade-other-actions">
              <summary>Otras acciones</summary>
              <div>
                {!x.withdrawnAt && (
                  <>
                    <button
                      className="btn secondary"
                      disabled={
                        busy ||
                        Boolean(x.preparationPending) ||
                        needsCheck ||
                        x.state === 'INTERRUMPIDO'
                      }
                      onClick={() => setAction('partial')}
                    >
                      Registrar retiro parcial
                    </button>
                    <button
                      className="btn danger-outline"
                      disabled={busy}
                      onClick={() => setAction('cancel')}
                    >
                      Cerrar sin recoger
                    </button>
                  </>
                )}
                {x.withdrawnAt && x.custody?.lines.some((line) => line.quantity > 0) && (
                  <>
                    <button
                      className="btn secondary"
                      disabled={busy}
                      onClick={() => setAction('return')}
                    >
                      Solicitar devolución
                    </button>
                    {data.brigades.some(
                      (brigade) =>
                        brigade.id !== x.brigadeId &&
                        (!data.responderAccessVersion ||
                          data.eligibleBrigadeIds?.includes(brigade.id)),
                    ) && (
                      <button
                        className="btn secondary"
                        disabled={busy}
                        onClick={() => setAction('handoff')}
                      >
                        Ofrecer transferencia
                      </button>
                    )}
                  </>
                )}
              </div>
            </details>
          )}
        </section>
      </div>
      <details
        className="details brigade-history"
        onToggle={(event) => {
          if (event.currentTarget.open) setMapViewed(true);
        }}
      >
        <summary>
          {closed ? 'Consultar origen, destino y recorrido registrado' : 'Más detalles y recorrido'}
        </summary>
        {mapViewed && <BrigadeRoute data={data} dispatch={x} closed={closed} />}
        <ol className="brigade-milestones" aria-label="Avance del traslado">
          {milestones.map((item) => (
            <li className={item.at ? 'recorded' : ''} key={item.name}>
              <strong>{item.name}</strong>
              <small>{item.at ? date(item.at) : 'Sin registro'}</small>
            </li>
          ))}
        </ol>
        {Boolean(
          x.incidents?.length ||
          x.withdrawal ||
          x.routeVerification ||
          x.pendingHandoff ||
          x.pendingReturn ||
          x.returns?.length ||
          x.losses?.length,
        ) && (
          <>
            {x.withdrawal && (
              <p>
                <strong>
                  {x.withdrawnAt ? 'Retiro registrado' : 'Retiro no realizado'} ·{' '}
                  {date(x.withdrawal.at)}
                </strong>
                {x.withdrawal.reason && <> — {x.withdrawal.reason}</>}
              </p>
            )}
            <DispatchActions data={data} command={localCommand} busy={busy} dispatch={x} readOnly />
          </>
        )}
        <Meta
          items={[
            ['Solicitud', data.requests.find((request) => request.id === x.requestId)?.code],
            ['ONG de origen', ngoName(data, x.ngoId)],
            ['Almacén', x.originAtWithdrawal?.name ?? warehouse?.name],
            ['Destino', destination],
            ['Asumido', date(x.acceptedAt)],
          ]}
        />
        {x.authorizedLines && (
          <LineTable data={data} lines={x.authorizedLines} label="Autorizado originalmente" />
        )}
      </details>
      {action && (
        <BrigadeActions
          data={data}
          command={localCommand}
          busy={busy}
          dispatch={x}
          action={action}
          close={() => {
            const wasRoute = action === 'route';
            setAction(null);
            if (wasRoute)
              requestAnimationFrame(() => document.getElementById('operation-primary')?.focus());
          }}
        />
      )}
      {confirm && (
        <ConfirmDialog
          resultFocus="local"
          title={confirm === 'withdraw' ? 'Confirmar retiro' : 'Registrar llegada'}
          label={confirm === 'withdraw' ? 'Confirmar retiro' : 'Confirmar llegada'}
          busy={busy}
          confirmDisabled={confirm === 'withdraw' && (needsCheck || Boolean(x.preparationPending))}
          onClose={() => setConfirm(null)}
          onConfirm={save}
        >
          <ErrorBox error={error} />
          <p>
            {warehouse?.name} → <strong>{destination}</strong>
          </p>
          <LineTable
            data={data}
            lines={x.lines}
            label={confirm === 'withdraw' ? 'Cantidad a retirar' : 'Cantidad retirada'}
          />
        </ConfirmDialog>
      )}
    </div>
  );
}
