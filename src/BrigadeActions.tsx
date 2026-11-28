import { ActionForm, RouteVerification } from './StabilizationActions';
import { CommunityDialog } from './CommunityFeedback';
import { Alert } from './ui';
import type { Dispatch, PageProps } from './types';

export type BrigadeAction = 'route' | 'incident' | 'partial' | 'cancel' | 'resume' | 'return' | 'handoff' | 'accept-handoff';
const titles: Record<BrigadeAction, string> = { route: 'Comprobar acceso', incident: 'Informar un problema', partial: 'Registrar retiro parcial', cancel: 'Cerrar sin recoger', resume: 'Reanudar traslado', return: 'Solicitar devolución', handoff: 'Ofrecer transferencia', 'accept-handoff': 'Aceptar transferencia' };

export default function BrigadeActions(p: PageProps & { dispatch: Dispatch; action: BrigadeAction; close: () => void }) {
  const x = p.dispatch, action = p.action;
  const location = { name: 'location', label: 'Ubicación conocida', initial: x.custody?.location ?? '' };
  const available = p.data.brigades.filter(brigade => brigade.id !== x.brigadeId && (!p.data.responderAccessVersion || p.data.eligibleBrigadeIds?.includes(brigade.id)));
  const common = { data: p.data, command: p.command, busy: p.busy, expanded: true, onSaved: () => p.close() };
  return <CommunityDialog title={titles[action]} busy={p.busy} close={p.close}>
    {action === 'route' && <RouteVerification {...p} primary onSaved={p.close}/>}
    {action === 'incident' && <><p>Una incidencia pausa el traslado. La reserva o la custodia se conservan hasta resolverla.</p><ActionForm {...common} title="Registrar incidencia" type="DISPATCH_INCIDENT" payload={{ id: x.id }} fields={[{ name: 'kind', label: 'Qué ocurrió', kind: 'select', initial: '', options: [{ id: 'INTERRUPCION', name: 'Interrupción temporal' }, { id: 'RUTA_BLOQUEADA', name: 'Acceso bloqueado' }, { id: 'ENTREGA_FALLIDA', name: 'Entrega no realizada' }] }, location]}/></>}
    {action === 'partial' && <><p>Registra lo que realmente recogiste. Las cantidades no retiradas se liberan de este aporte.</p><ActionForm {...common} title="Confirmar cantidades retiradas" type="WITHDRAW" draftScope="partial" payload={{ id: x.id }} lines={x.lines} quantityLimits={x.lines.map(line => ({ productId: line.productId, max: line.quantity }))}/></>}
    {action === 'cancel' && <><Alert tone="warning">Se cerrará este traslado sin retirar productos y se liberará su reserva. Si solo necesitas una pausa, informa una interrupción temporal.</Alert><ActionForm {...common} title="Cerrar traslado sin recoger" type="WITHDRAW" draftScope="cancel" payload={{ id: x.id, lines: x.lines.map(line => ({ productId: line.productId, quantity: 0 })) }}/></>}
    {action === 'resume' && <><p>La reanudación continúa desde el avance anterior; no registra retiro, llegada ni recepción.</p><ActionForm {...common} title="Reanudar traslado" type="RESUME_DISPATCH" payload={{ id: x.id }} fields={[location]}/></>}
    {action === 'return' && <><p>La ONG debe recibir y aceptar físicamente la devolución. Hasta entonces tu brigada conserva la custodia.</p><ActionForm {...common} title="Solicitar devolución de productos" type="REQUEST_RETURN" payload={{ id: x.id }} fields={[location]} lines={(x.custody?.lines ?? []).map(line => ({ ...line, quantity: 0 }))} quantityLimits={x.custody?.lines.map(line => ({ productId: line.productId, max: line.quantity }))}/></>}
    {action === 'handoff' && <><p>La brigada receptora debe aceptar. Hasta entonces no cambia la custodia.</p><ActionForm {...common} title="Ofrecer transferencia de custodia" type="OFFER_HANDOFF" payload={{ id: x.id }} fields={[{ name: 'brigadeId', label: 'Brigada receptora', kind: 'select', initial: '', options: available }, location]}/></>}
    {action === 'accept-handoff' && <><p>Comprueba los productos antes de aceptar. Esta decisión no reanuda un traslado interrumpido.</p><ActionForm {...common} title="Aceptar transferencia de custodia" type="ACCEPT_HANDOFF" payload={{ id: x.id }} fields={[location]}/></>}
  </CommunityDialog>;
}
