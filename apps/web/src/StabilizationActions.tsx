import { needsAccessCheck } from './dispatch-guidance';
import { assignmentReservesStock } from '@alivia/contracts/assignment-state.mjs';
import { canBrigade } from './responder-permissions';
import { useContext, useRef, useState } from 'react';
import type { Assignment, Dispatch, Line, PageProps, Receipt } from './types';
import {
  Panel,
  Alert,
  ErrorBox,
  ConfirmDialog,
  LineTable,
  OperationResultContext,
  productName,
  unit,
} from './ui';
import { useDraft } from './useDraft';
import IntegerInput from './IntegerInput';
import { canNgo } from './ngo-permissions';
import { CommunityResult as NgoResult } from './CommunityFeedback';
import { QuickChips } from './QuickChips';

type Field = {
  name: string;
  label: string;
  kind?: 'number' | 'select' | 'text';
  options?: { id: string; name: string }[];
  initial?: string;
  optional?: boolean;
  min?: number;
};
type QuantityLimit = { productId: string; min?: number; max?: number };
const incidentLabels: Record<string, string> = {
  RUTA_BLOQUEADA: 'Acceso bloqueado',
  INTERRUPCION: 'Interrupción temporal',
  ENTREGA_FALLIDA: 'Entrega no realizada',
  RETIRO_IMPOSIBLE: 'Retiro no realizado',
};
export function ActionForm({
  data,
  command,
  busy,
  title,
  type,
  payload = {},
  fields = [],
  lines,
  quantityLimits = [],
  positiveOnly = false,
  draftScope,
  expanded = false,
  reasonPresets,
  onSaved,
}: PageProps & {
  title: string;
  type: string;
  payload?: Record<string, unknown>;
  fields?: Field[];
  lines?: Line[];
  quantityLimits?: QuantityLimit[];
  positiveOnly?: boolean;
  draftScope?: string;
  expanded?: boolean;
  reasonPresets?: readonly string[];
  onSaved?: (message: string) => void;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const publishResult = useContext(OperationResultContext);
  const reviewLabel =
    type === 'DISPATCH_INCIDENT'
      ? 'Revisar incidencia'
      : type === 'ACCEPT_HANDOFF'
        ? 'Revisar transferencia'
        : 'Revisar cambios';
  const confirmLabel =
    type === 'DISPATCH_INCIDENT'
      ? 'Registrar incidencia'
      : type === 'ACCEPT_HANDOFF'
        ? 'Aceptar transferencia'
        : 'Confirmar cambios';
  const [baseVersion, setBaseVersion] = useState(payload.version);
  const stale = baseVersion !== undefined && payload.version !== baseVersion;
  const draftId = `${data.user.id}${data.user.role === 'ONG' ? ':' + data.user.entityId : ''}:${type}:${payload.id ?? payload.productId ?? draftScope ?? ''}:${baseVersion ?? ''}${payload.id && draftScope ? ':' + draftScope : ''}`;
  const [draft, setDraft, clear, warning, draftState] = useDraft(draftId, {
    values: Object.fromEntries(fields.map((f) => [f.name, f.initial ?? f.options?.[0]?.id ?? ''])),
    lines: lines ?? [],
    reason: '',
  });
  const [review, setReview] = useState(false),
    [error, setError] = useState<unknown>(null),
    [success, setSuccess] = useState('');
  async function save() {
    const values = Object.fromEntries(
      fields.flatMap((f) => {
        const value = draft.values[f.name] ?? '';
        if (f.optional && value === '') return [];
        return [[f.name, f.kind === 'number' ? (value === '' ? null : Number(value)) : value]];
      }),
    );
    try {
      const result = await command(
        type,
        {
          ...payload,
          ...(baseVersion !== undefined ? { version: baseVersion } : {}),
          ...values,
          reason: draft.reason,
          ...(lines
            ? { lines: positiveOnly ? draft.lines.filter((l) => l.quantity > 0) : draft.lines }
            : {}),
        },
        {
          draftKeys: [`alivia:draft:${draftId}`],
          ...(data.user.role === 'ONG' ? { feedback: 'local' as const } : {}),
        },
      );
      if (type === 'DISPATCH_INCIDENT') {
        draftState.discard();
        if (details.current) details.current.open = false;
      } else clear();
      if (typeof baseVersion === 'number') setBaseVersion(baseVersion + 1);
      setReview(false);
      if (data.user.role === 'ONG' && publishResult) publishResult(result.message);
      else setSuccess(result.message);
      setError(null);
      onSaved?.(result.message);
    } catch (e) {
      setError(e);
      if (!['COM', 'ONG'].includes(data.user.role)) setReview(false);
    }
  }
  return (
    <details
      ref={details}
      open={expanded || undefined}
      className="details"
      id={
        type === 'DISPATCH_INCIDENT'
          ? `incident-${String(payload.id)}`
          : type === 'ACCEPT_HANDOFF'
            ? `handoff-${String(payload.id)}`
            : undefined
      }
    >
      <summary hidden={expanded}>{title}</summary>
      {stale && (
        <Alert tone="warning">
          El registro cambió durante la edición. Conservamos tu borrador; vuelve a abrir esta ficha
          para revisar la versión vigente.
        </Alert>
      )}
      <ErrorBox error={review ? null : error} />
      {warning && <Alert tone="warning">{warning}</Alert>}
      {success &&
        (data.user.role === 'ONG' ? (
          <NgoResult message={success} />
        ) : (
          <Alert tone="success">{success}</Alert>
        ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (
            type === 'WITHDRAW' &&
            draftScope === 'partial' &&
            !draft.lines.some((line) => line.quantity > 0)
          ) {
            setError(
              new Error('Para cerrar sin recoger productos, utiliza la acción Cerrar sin recoger.'),
            );
            return;
          }
          setReview(true);
          setSuccess('');
        }}
      >
        <div className="form-grid">
          {fields.map((f) => (
            <label key={f.name}>
              {f.label}
              {f.kind === 'select' ? (
                <select
                  required={!f.optional}
                  value={draft.values[f.name]}
                  onChange={(e) =>
                    setDraft({ ...draft, values: { ...draft.values, [f.name]: e.target.value } })
                  }
                >
                  {f.initial === '' && <option value="">Selecciona una opción</option>}
                  {f.options?.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              ) : f.kind === 'number' ? (
                <IntegerInput
                  aria-label={f.label}
                  min={f.min ?? 0}
                  required={!f.optional && f.name !== 'cap'}
                  value={draft.values[f.name]}
                  onValueChange={(value) =>
                    setDraft({ ...draft, values: { ...draft.values, [f.name]: value } })
                  }
                />
              ) : (
                <input
                  required={!f.optional}
                  value={draft.values[f.name]}
                  onChange={(e) =>
                    setDraft({ ...draft, values: { ...draft.values, [f.name]: e.target.value } })
                  }
                />
              )}
            </label>
          ))}
          {lines &&
            draft.lines.map((l, i) => (
              <label key={l.productId}>
                {productName(data, l.productId)} ({unit(data, l.productId)})
                <IntegerInput
                  aria-label={`${productName(data, l.productId)} (${unit(data, l.productId)})`}
                  required
                  min={quantityLimits.find((limit) => limit.productId === l.productId)?.min ?? 0}
                  max={quantityLimits.find((limit) => limit.productId === l.productId)?.max}
                  value={l.quantity}
                  onValueChange={(value) =>
                    setDraft({
                      ...draft,
                      lines: draft.lines.map((line, index) =>
                        index === i ? { ...line, quantity: Number(value) } : line,
                      ),
                    })
                  }
                />
              </label>
            ))}
          {reasonPresets && (
            <div className="full">
              <QuickChips
                label="Motivos rápidos"
                options={reasonPresets}
                value={draft.reason}
                onSelect={(reason) => setDraft({ ...draft, reason })}
              />
            </div>
          )}
          <label className="full">
            Motivo
            <textarea
              required
              maxLength={2000}
              rows={2}
              value={draft.reason}
              onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
            />
          </label>
        </div>
        <button className="btn secondary" disabled={busy || stale}>
          {reviewLabel}
        </button>
      </form>
      {type === 'WITHDRAW' && (
        <p className="field-hint">
          Si no retiras ningún producto, se cancelará el retiro y se liberará la reserva. Una
          incidencia temporal conserva la reserva.
        </p>
      )}
      {review && (
        <ConfirmDialog
          title={title}
          label={confirmLabel}
          busy={busy}
          onClose={() => setReview(false)}
          onConfirm={save}
          confirmDisabled={stale}
          resultFocus={['COM', 'ONG'].includes(data.user.role) ? 'local' : 'global'}
        >
          <ErrorBox error={error} />
          {type === 'DISPATCH_INCIDENT' &&
            data.dispatches.some((x) => x.id === payload.id && x.pendingHandoff) && (
              <Alert tone="warning">
                Esta incidencia cancelará la transferencia pendiente. La brigada actual conservará
                la custodia.
              </Alert>
            )}
          {fields.map((f) => (
            <p key={f.name}>
              {f.label}:{' '}
              <strong>
                {f.options?.find((o) => o.id === draft.values[f.name])?.name ??
                  draft.values[f.name] ??
                  'Sin cambio'}
              </strong>
            </p>
          ))}
          {lines && <LineTable data={data} lines={draft.lines} label="Cantidad" />}
          <p>Motivo: {draft.reason}</p>
        </ConfirmDialog>
      )}
    </details>
  );
}

export function ReservationActions(p: PageProps & { assignment: Assignment }) {
  if (!canNgo(p.data, 'contributions')) return null;
  const a = p.assignment;
  if (!assignmentReservesStock(a)) return null;
  const assignmentVersion = a.version ?? a.preparationVersion ?? 1;
  return (
    <details className="details" open={Boolean(a.issues?.length)}>
      <summary>Ajustar aporte confirmado</summary>
      <Panel>
        {Boolean(a.issues?.length) && (
          <Alert tone="warning">
            Hay lotes comprometidos que ya no son utilizables. Sustituye los lotes o libera el
            compromiso.
          </Alert>
        )}
        <ActionForm
          {...p}
          title="Sustituir lotes de la reserva"
          type="RESOLVE_RESERVATION"
          payload={{ id: a.id, version: assignmentVersion, mode: 'SUBSTITUTE' }}
        />
        <ActionForm
          {...p}
          title="Liberar reserva y cancelar salida pendiente"
          type="RESOLVE_RESERVATION"
          payload={{ id: a.id, version: assignmentVersion, mode: 'RELEASE' }}
        />
      </Panel>
    </details>
  );
}
export function InventoryActions(p: PageProps & { productId: string }) {
  if (!canNgo(p.data, 'inventory')) return null;
  const lots = p.data.workspace.lotOptions;
  const markLotCommand: PageProps['command'] = (type, payload, options) => {
    const body = payload as Record<string, unknown>;
    const selected =
      lots.find((l) => l.id === body.id) ?? p.data.lots.find((l) => l.id === body.id);
    return p.command(type, { ...body, version: selected?.version ?? 1 }, options);
  };
  return (
    <Panel title="Revisión de inventario">
      {Boolean(p.data.stock.find((s) => s.productId === p.productId)?.unusableReserved) && (
        <Alert tone="warning">
          Reservado en lotes no utilizables:{' '}
          {p.data.stock.find((s) => s.productId === p.productId)?.unusableReserved}. Resuelve los
          aportes afectados.
        </Alert>
      )}
      <ActionForm
        {...p}
        title="Cambiar tope por solicitud"
        type="SET_CAP"
        payload={{ productId: p.productId }}
        fields={[
          {
            name: 'cap',
            label: 'Tope (vacío elimina el límite)',
            kind: 'number',
            min: 1,
            initial: String(p.data.stock.find((s) => s.productId === p.productId)?.cap ?? ''),
          },
        ]}
      />
      {lots.length > 0 && (
        <ActionForm
          {...p}
          command={markLotCommand}
          title="Registrar condición o recuento"
          type="MARK_LOT"
          draftScope={p.productId}
          fields={[
            {
              name: 'id',
              label: 'Almacén / registro',
              kind: 'select',
              options: lots.map((l) => ({
                id: l.id,
                name: `${p.data.warehouses.find((w) => w.id === l.warehouseId)?.name ?? 'Almacén'}${l.expiry ? ` · vence ${l.expiry}` : ''} · físico ${l.physical}`,
              })),
            },
            {
              name: 'condition',
              label: 'Condición comprobada',
              kind: 'select',
              initial: '',
              options: ['APTO', 'CUARENTENA', 'DANADO', 'VENCIDO'].map((id) => ({
                id,
                name: (
                  {
                    APTO: 'Utilizable',
                    CUARENTENA: 'En cuarentena',
                    DANADO: 'Dañado',
                    VENCIDO: 'Vencido',
                  } as Record<string, string>
                )[id],
              })),
            },
            {
              name: 'physical',
              label: 'Recuento físico (vacío conserva cantidad)',
              kind: 'number',
              optional: true,
            },
          ]}
        />
      )}
      <p className="panel-text">
        Una merma por debajo de lo reservado libera los compromisos afectados y queda auditada. Las
        devoluciones entran en cuarentena.
      </p>
    </Panel>
  );
}
export { default as RequestCorrection } from './RequestCorrection';
export function ReplacementAction(p: PageProps & { receipt: Receipt }) {
  if (p.data.communityAccessVersion && p.data.user.communityRole !== 'REPRESENTATIVE') return null;
  const r = p.receipt;
  if (
    r.final === false ||
    !r.lines.some((l) => !l.replacement && l.damaged + l.wrong + l.missing > 0)
  )
    return null;
  return (
    <Panel title="Resolver la necesidad pendiente">
      <Alert>La reposición se vincula a esta recepción y conserva la necesidad original.</Alert>
      <ActionForm
        {...p}
        command={(type, payload, options) =>
          p.command(type, payload, { ...options, feedback: 'local' })
        }
        title="Autorizar reposición vinculada"
        type="AUTHORIZE_REPLACEMENT"
        payload={{ id: r.id, version: r.version ?? 1 }}
      />
    </Panel>
  );
}
export function DispatchActions(p: PageProps & { dispatch: Dispatch; readOnly?: boolean }) {
  const x = p.dispatch,
    otherBrigades = p.data.brigades.filter(
      (b) =>
        b.id !== x.brigadeId &&
        (!p.data.responderAccessVersion || p.data.eligibleBrigadeIds?.includes(b.id)),
    );
  const closed =
    ['DEVUELTO', 'CONCILIADO', 'CANCELADO', 'RETIRO_IMPOSIBLE'].includes(x.state) ||
    (p.data.receipts.some((r) => r.dispatchId === x.id && r.final !== false) &&
      !x.custody?.lines.some((l) => l.quantity > 0));
  const location: Field = {
    name: 'location',
    label: 'Ubicación conocida',
    initial: x.custody?.location ?? '',
  };
  const quantities = x.custody?.lines.map((l) => ({ ...l, quantity: 0 })) ?? [];
  return (
    <Panel title="Custodia e incidencias">
      <p className="panel-text">
        Responsable: {p.data.brigades.find((b) => b.id === x.brigadeId)?.name} · Ubicación:{' '}
        {x.custody?.location ?? 'No registrada'}
      </p>
      {x.withdrawnAt && (
        <LineTable data={p.data} lines={x.custody?.lines ?? []} label="Pendiente bajo custodia" />
      )}
      {x.routeVerification && (
        <Alert tone={x.routeVerification.available ? 'info' : 'warning'}>
          Verificación de Brigada:{' '}
          {x.routeVerification.available
            ? 'recorrido reportado transitable'
            : 'recorrido bloqueado'}
          . Fuente: {x.routeVerification.source}. El trazado del mapa es una referencia.
        </Alert>
      )}
      {x.incidents?.map((i) => (
        <Alert key={i.id} tone="warning">
          {incidentLabels[i.kind] ?? i.kind}: {i.reason} · {i.location}
        </Alert>
      ))}
      {!p.readOnly && !closed && p.data.user.role === 'ONG' && canNgo(p.data, 'deliveries') && (
        <>
          {x.pendingReturn && (
            <>
              <LineTable
                data={p.data}
                lines={x.pendingReturn.lines}
                label="Devuelto por verificar"
              />
              <ActionForm
                {...p}
                title="Aceptar devolución física en cuarentena"
                type="ACCEPT_RETURN"
                payload={{ id: x.id, version: x.version ?? 1 }}
              />
            </>
          )}
          {x.withdrawnAt && quantities.length > 0 && (
            <ActionForm
              {...p}
              title="Conciliar pérdida física comprobada"
              type="RESOLVE_LOSS"
              payload={{ id: x.id, version: x.version ?? 1 }}
              fields={[location]}
              lines={quantities}
              quantityLimits={x.custody?.lines.map((l) => ({
                productId: l.productId,
                max: l.quantity,
              }))}
            />
          )}
        </>
      )}
      {!p.readOnly && !closed && p.data.user.role === 'BRI' && canBrigade(p.data, 'transfers') && (
        <>
          {x.pendingHandoff?.brigadeId === p.data.user.entityId ? (
            <ActionForm
              {...p}
              title="Aceptar transferencia de custodia"
              type="ACCEPT_HANDOFF"
              payload={{ id: x.id, version: x.version ?? 1 }}
              fields={[location]}
            />
          ) : (
            <>
              {['AUTORIZADO', 'INTERRUMPIDO', 'EN_TRANSITO'].includes(x.state) &&
                !(x.state === 'AUTORIZADO' && needsAccessCheck(x)) && <RouteVerification {...p} />}
              {!x.withdrawnAt &&
                ['AUTORIZADO', 'INTERRUMPIDO'].includes(x.state) &&
                (x.preparationPending ? (
                  <ActionForm
                    {...p}
                    title="Cancelar retiro y liberar la reserva"
                    type="WITHDRAW"
                    payload={{
                      id: x.id,
                      version: x.version ?? 1,
                      lines: x.lines.map((l) => ({ productId: l.productId, quantity: 0 })),
                    }}
                  />
                ) : (
                  <ActionForm
                    {...p}
                    title="Registrar retiro parcial o cancelar retiro"
                    type="WITHDRAW"
                    payload={{ id: x.id, version: x.version ?? 1 }}
                    lines={x.lines.map((l) => ({ ...l }))}
                    quantityLimits={x.lines.map((l) => ({
                      productId: l.productId,
                      max: l.quantity,
                    }))}
                  />
                ))}
              <ActionForm
                {...p}
                title="Registrar una incidencia temporal"
                type="DISPATCH_INCIDENT"
                payload={{ id: x.id, version: x.version ?? 1 }}
                fields={[
                  {
                    name: 'kind',
                    label: 'Qué ocurrió',
                    kind: 'select',
                    initial: '',
                    options: ['RUTA_BLOQUEADA', 'INTERRUPCION', 'ENTREGA_FALLIDA'].map((id) => ({
                      id,
                      name: incidentLabels[id],
                    })),
                  },
                  location,
                ]}
              />
              {x.state === 'INTERRUMPIDO' && (
                <ActionForm
                  {...p}
                  title="Reanudar traslado verificado"
                  type="RESUME_DISPATCH"
                  payload={{ id: x.id, version: x.version ?? 1 }}
                  fields={[location]}
                />
              )}
              {x.withdrawnAt && !x.pendingReturn && (
                <ActionForm
                  {...p}
                  title="Registrar devolución pendiente de aceptación"
                  type="REQUEST_RETURN"
                  payload={{ id: x.id, version: x.version ?? 1 }}
                  fields={[location]}
                  lines={quantities}
                  quantityLimits={x.custody?.lines.map((l) => ({
                    productId: l.productId,
                    max: l.quantity,
                  }))}
                />
              )}
              {x.withdrawnAt && otherBrigades.length > 0 && !x.pendingHandoff && (
                <ActionForm
                  {...p}
                  title="Ofrecer transferencia de custodia"
                  type="OFFER_HANDOFF"
                  payload={{ id: x.id, version: x.version ?? 1 }}
                  fields={[
                    {
                      name: 'brigadeId',
                      label: 'Brigada receptora',
                      kind: 'select',
                      options: otherBrigades,
                    },
                    location,
                  ]}
                />
              )}
              {x.pendingHandoff && (
                <Alert>
                  Transferencia pendiente. La brigada actual conserva la custodia hasta la
                  aceptación.
                </Alert>
              )}
            </>
          )}
        </>
      )}
    </Panel>
  );
}
const routeSourcePresets = [
  'En campo',
  'Llamada a comunidad',
  'Reporte vecinal',
  'Defensa Civil',
] as const;

export function RouteVerification(
  p: PageProps & { dispatch: Dispatch; primary?: boolean; onSaved?: () => void },
) {
  const [available, setAvailable] = useState<'yes' | 'no' | ''>('');
  const [sourceChoice, setSourceChoice] = useState('');
  const [customSource, setCustomSource] = useState('');
  const [location, setLocation] = useState(
    p.dispatch.custody?.location ??
      p.data.warehouses.find((w) => w.id === p.dispatch.warehouseId)?.name ??
      '',
  );
  const [error, setError] = useState<unknown>(null);
  const finalSource = sourceChoice === 'Otro' ? customSource.trim() : sourceChoice;
  const ready = Boolean(available && finalSource && location.trim());
  return (
    <details
      className="details route-verify-box"
      open={p.primary || undefined}
      id={
        !p.dispatch.withdrawnAt && needsAccessCheck(p.dispatch)
          ? 'operation-prerequisite'
          : undefined
      }
    >
      <summary>Comprobar acceso</summary>
      <ErrorBox error={error} />
      <form
        className="route-verify-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          void p
            .command('VERIFY_ROUTE', {
              id: p.dispatch.id,
              version: p.dispatch.version ?? 1,
              available: available === 'yes',
              source: finalSource,
              location: location.trim(),
            })
            .then(() => {
              setError(null);
              p.onSaved?.();
            })
            .catch(setError);
        }}
      >
        <div className="route-verify-step">
          <span className="route-verify-label">1. ¿La ruta está transitable?</span>
          <div className="route-passable-choices" role="group" aria-label="Estado de la ruta">
            <button
              type="button"
              className={`route-passable-btn is-open${available === 'yes' ? ' active' : ''}`}
              aria-pressed={available === 'yes'}
              disabled={p.busy}
              onClick={() => setAvailable('yes')}
            >
              Sí, transitable
            </button>
            <button
              type="button"
              className={`route-passable-btn is-blocked${available === 'no' ? ' active' : ''}`}
              aria-pressed={available === 'no'}
              disabled={p.busy}
              onClick={() => setAvailable('no')}
            >
              No, bloqueada
            </button>
          </div>
        </div>

        <div className="route-verify-step">
          <QuickChips
            label="2. ¿Cómo lo confirmaste?"
            options={[...routeSourcePresets, 'Otro']}
            value={sourceChoice}
            onSelect={(value) => {
              setSourceChoice(value);
              if (value !== 'Otro') setCustomSource('');
            }}
          />
          {sourceChoice === 'Otro' && (
            <label>
              Indica cómo se confirmó
              <input
                required
                autoFocus
                placeholder="Ej. Policía de carreteras o foto local"
                value={customSource}
                onChange={(e) => setCustomSource(e.target.value)}
              />
            </label>
          )}
        </div>

        <label className="route-verify-location">
          3. Punto o tramo verificado
          <input required value={location} onChange={(e) => setLocation(e.target.value)} />
        </label>

        <button className="btn primary route-verify-submit" disabled={p.busy || !ready}>
          {available === 'yes'
            ? 'Confirmar vía transitable'
            : available === 'no'
              ? 'Reportar vía bloqueada'
              : 'Guardar comprobación'}
        </button>
      </form>
    </details>
  );
}
