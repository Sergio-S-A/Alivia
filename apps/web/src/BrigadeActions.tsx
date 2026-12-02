import { ActionForm, RouteVerification } from './StabilizationActions';
import { CommunityDialog } from './CommunityFeedback';
import { Alert } from './ui';
import type { Dispatch, PageProps } from './types';

export type BrigadeAction =
  'route' | 'incident' | 'partial' | 'cancel' | 'resume' | 'return' | 'handoff' | 'accept-handoff';
const titles: Record<BrigadeAction, string> = {
  route: 'Comprobar acceso',
  incident: 'Informar un problema',
  partial: 'Registrar retiro parcial',
  cancel: 'Cerrar sin recoger',
  resume: 'Reanudar traslado',
  return: 'Solicitar devolución',
  handoff: 'Ofrecer transferencia',
  'accept-handoff': 'Aceptar transferencia',
};

export default function BrigadeActions(
  p: PageProps & { dispatch: Dispatch; action: BrigadeAction; close: () => void },
) {
  const x = p.dispatch,
    action = p.action;
  const location = {
    name: 'location',
    label: 'Ubicación conocida',
    initial: x.custody?.location ?? '',
  };
  const available = p.data.brigades.filter(
    (brigade) =>
      brigade.id !== x.brigadeId &&
      (!p.data.responderAccessVersion || p.data.eligibleBrigadeIds?.includes(brigade.id)),
  );
  const common = {
    data: p.data,
    command: p.command,
    busy: p.busy,
    expanded: true,
    onSaved: () => p.close(),
  };
  const version = x.version ?? 1;
  return (
    <CommunityDialog title={titles[action]} busy={p.busy} close={p.close}>
      {action === 'route' && <RouteVerification {...p} primary onSaved={p.close} />}
      {action === 'incident' && (
        <>
          <p>Pausa el traslado sin perder la carga registrada.</p>
          <ActionForm
            {...common}
            title="Registrar incidencia"
            type="DISPATCH_INCIDENT"
            payload={{ id: x.id, version }}
            reasonPresets={['Vía bloqueada', 'Lluvia intensa', 'Vehículo averiado', 'Sin acceso']}
            fields={[
              {
                name: 'kind',
                label: 'Qué ocurrió',
                kind: 'select',
                initial: '',
                options: [
                  { id: 'INTERRUPCION', name: 'Interrupción temporal' },
                  { id: 'RUTA_BLOQUEADA', name: 'Acceso bloqueado' },
                  { id: 'ENTREGA_FALLIDA', name: 'Entrega no realizada' },
                ],
              },
              location,
            ]}
          />
        </>
      )}
      {action === 'partial' && (
        <>
          <p>Indica lo que realmente recogiste.</p>
          <ActionForm
            {...common}
            title="Confirmar retiro parcial"
            type="WITHDRAW"
            draftScope="partial"
            payload={{ id: x.id, version }}
            reasonPresets={['Falta stock al recoger', 'Sin espacio en vehículo']}
            lines={x.lines}
            quantityLimits={x.lines.map((line) => ({
              productId: line.productId,
              max: line.quantity,
            }))}
          />
        </>
      )}
      {action === 'cancel' && (
        <>
          <Alert tone="warning">Cierra el traslado sin recoger y libera la reserva.</Alert>
          <ActionForm
            {...common}
            title="Cerrar sin recoger"
            type="WITHDRAW"
            draftScope="cancel"
            payload={{
              id: x.id,
              version,
              lines: x.lines.map((line) => ({ productId: line.productId, quantity: 0 })),
            }}
            reasonPresets={['Almacén cerrado', 'Sin stock disponible', 'Acceso cortado']}
          />
        </>
      )}
      {action === 'resume' && (
        <>
          <p>Continúa el traslado desde el último paso.</p>
          <ActionForm
            {...common}
            title="Reanudar traslado"
            type="RESUME_DISPATCH"
            payload={{ id: x.id, version }}
            reasonPresets={['Vía habilitada', 'Problema resuelto']}
            fields={[location]}
          />
        </>
      )}
      {action === 'return' && (
        <>
          <p>La ONG confirmará la recepción de lo devuelto.</p>
          <ActionForm
            {...common}
            title="Solicitar devolución"
            type="REQUEST_RETURN"
            payload={{ id: x.id, version }}
            reasonPresets={['Destino inaccesible', 'Entrega no recibida']}
            fields={[location]}
            lines={(x.custody?.lines ?? []).map((line) => ({ ...line, quantity: 0 }))}
            quantityLimits={x.custody?.lines.map((line) => ({
              productId: line.productId,
              max: line.quantity,
            }))}
          />
        </>
      )}
      {action === 'handoff' && (
        <>
          <p>La otra brigada debe aceptar la entrega.</p>
          <ActionForm
            {...common}
            title="Ofrecer transferencia"
            type="OFFER_HANDOFF"
            payload={{ id: x.id, version }}
            fields={[
              {
                name: 'brigadeId',
                label: 'Brigada receptora',
                kind: 'select',
                initial: '',
                options: available,
              },
              location,
            ]}
          />
        </>
      )}
      {action === 'accept-handoff' && (
        <>
          <p>Verifica los productos antes de aceptar.</p>
          <ActionForm
            {...common}
            title="Aceptar transferencia"
            type="ACCEPT_HANDOFF"
            payload={{ id: x.id, version }}
            fields={[location]}
          />
        </>
      )}
    </CommunityDialog>
  );
}
