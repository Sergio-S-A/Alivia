import { useEffect, useState } from 'react';
import type { Line, PageProps } from './types';
import { useDraft } from './useDraft';
import IntegerInput from './IntegerInput';
import { Alert, ConfirmDialog, ErrorBox, FieldError, LineItems, productName, unit } from './ui';
import { supportBounds } from './ngo-workflow';
import { canNgo } from './ngo-permissions';

export default function SupportRequest({ data, command, busy, id, onWarehouseChange }: PageProps & { id: string; onWarehouseChange?: (id: string) => void }) {
  const request = data.requests.find(r => r.id === id)!;
  const warehouses = data.warehouses.filter(w => w.active !== false);
  const [draftId] = useState(`${data.user.id}:${data.user.entityId}:support:${id}:${request.version}`);
  const [draft, setDraft, clear, warning] = useDraft(draftId, { warehouseId: warehouses.length === 1 ? warehouses[0].id : '', lines: request.lines.map(l => ({ productId: l.productId, quantity: '' })) });
  const [review, setReview] = useState<{ signature: string; lines: Line[]; warehouseId: string; version: number; allowDirect: boolean; hasExcess: boolean }>();
  useEffect(() => { onWarehouseChange?.(draft.warehouseId); }, [draft.warehouseId, onWarehouseChange]);
  const [error, setError] = useState<unknown>();
  const [fillNotice, setFillNotice] = useState('');
  const signature = JSON.stringify([request.version, request.balance, data.warehouses, data.warehouseStock, data.assignments.map(a => [a.id, a.state, a.lines])]);
  const open = request.emergencyId == null || data.emergencies.some(e => e.id === request.emergencyId && e.state === 'ACTIVA');
  const allowed = canNgo(data, 'contributions') && open;
  const changed = Boolean(review && (review.signature !== signature || !allowed));
  const limits = request.balance.map(need => {
    const bounds = supportBounds(data, id, need.productId, draft.warehouseId);
    return { ...need, available: bounds.available, max: bounds.maxAllowed, recommended: bounds.recommended };
  });
  async function commit() {
    if (!review || busy || changed) return;
    try {
      await command(
        'COMMIT_SUPPORT',
        { id, version: review.version, warehouseId: review.warehouseId, lines: review.lines, allowDirect: review.allowDirect },
        { feedback: 'local', draftKeys: [`alivia:draft:${draftId}`] },
      );
      clear();
      setReview(undefined);
    } catch (error) { setError(error); }
  }
  const pendingLines = limits.filter(l => l.unassigned > 0);
  const selectedProducts = draft.lines.filter(l => Number(l.quantity) > 0).length;
  function setLineQty(productId: string, max: number, next: number) {
    setFillNotice('');
    const qty = Math.max(0, Math.min(max, Math.trunc(next)));
    setDraft({ ...draft, lines: draft.lines.map(l => l.productId === productId ? { ...l, quantity: qty ? String(qty) : '' } : l) });
  }
  function fillAll() {
    const filled = draft.lines.map(l => {
      const lim = limits.find(item => item.productId === l.productId);
      return lim && lim.recommended > 0 ? { ...l, quantity: String(lim.recommended) } : l;
    });
    const count = filled.filter(l => Number(l.quantity) > 0).length;
    setDraft({ ...draft, lines: filled });
    setFillNotice(count > 0 ? `Listo: se completaron ${count} ${count === 1 ? 'producto' : 'productos'} según lo pendiente.` : '');
  }
  return <div className="ngo-support-card">{warning && <Alert tone="warning">{warning}</Alert>}{!review && <ErrorBox error={error}/>}
    {allowed && <label className="ngo-warehouse-choice">Almacén o punto de recogida<select required disabled={busy} value={draft.warehouseId} onChange={e => { setFillNotice(''); setDraft({ ...draft, warehouseId: e.target.value }); }}><option value="">Selecciona punto de recogida</option>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}
    <form onSubmit={event => {
      event.preventDefault();
      if (!allowed || busy || !draft.warehouseId) return;
      const lines = draft.lines.filter(l => Number(l.quantity) > 0).map(l => ({ productId: l.productId, quantity: Number(l.quantity) }));
      if (!lines.length) { setError(new Error('Indica la cantidad de al menos un producto.')); return; }
      const allowDirect = lines.some(line => line.quantity > (limits.find(x => x.productId === line.productId)?.available ?? 0));
      const hasExcess = lines.some(line => line.quantity > (limits.find(x => x.productId === line.productId)?.unassigned ?? 0));
      setError(undefined);
      setReview({ signature, lines, warehouseId: draft.warehouseId, version: request.version ?? 1, allowDirect, hasExcess });
    }}>
      <section className="ngo-support-list">
        <div className="ngo-support-head">
          <h2>¿Cuánto puedes aportar?</h2>
          {allowed && draft.warehouseId && pendingLines.some(l => l.recommended > 0) && <button type="button" className="quick-chip" onClick={fillAll}>Cubrir lo pedido</button>}
        </div>
        {fillNotice && <p className="ngo-support-live" role="status">{fillNotice}</p>}
        {pendingLines.map(line => {
          const raw = draft.lines.find(l => l.productId === line.productId)?.quantity ?? '';
          const qty = Number(raw || 0);
          const excess = Math.max(0, qty - line.unassigned);
          const direct = qty > line.available;
          return <div className="ngo-support-row" key={line.productId}>
            <div className="ngo-support-info">
              <strong>{productName(data, line.productId)}</strong>
              <small>
                Faltan {line.unassigned} {unit(data, line.productId)} · {line.available > 0 ? `Stock: ${line.available}` : 'Sin stock cargado'}
              </small>
              {direct && <small className="ngo-support-note">Sin reserva previa · se valida al retirar y recibir</small>}
              {excess > 0 && <small className="ngo-support-excess">+{excess} sobre lo pedido (máx. {line.max}) · cuida el balance con otras zonas</small>}
            </div>
            {allowed ? <div className="qty-stepper">
              <button type="button" aria-label={`Quitar ${productName(data, line.productId)}`} disabled={busy || !draft.warehouseId || qty <= 0} onClick={() => setLineQty(line.productId, line.max, qty - 1)}>−</button>
              <IntegerInput aria-label={`Aporte ${productName(data, line.productId)}`} min={0} max={line.max} disabled={busy || !draft.warehouseId || !line.max} value={raw} placeholder="0" onValueChange={quantity => { setFillNotice(''); setDraft({ ...draft, lines: draft.lines.map(l => l.productId === line.productId ? { ...l, quantity } : l) }); }}/>
              <button type="button" aria-label={`Sumar ${productName(data, line.productId)}`} disabled={busy || !draft.warehouseId || qty >= line.max} onClick={() => setLineQty(line.productId, line.max, qty + 1)}>+</button>
            </div> : <small>Solo consulta</small>}
          </div>;
        })}
        <FieldError error={error} field="lines"/>
      </section>
      {allowed && <div className="ngo-operation-actions"><button className="btn primary" disabled={busy || !draft.warehouseId || !warehouses.length || selectedProducts === 0}>Confirmar aporte{selectedProducts > 0 ? ` (${selectedProducts})` : ''}</button></div>}
    </form>
    {!warehouses.length && <Alert>Registra primero un almacén o punto de recogida para coordinar entregas.</Alert>}
    {review && <ConfirmDialog title="Confirmar aporte" label={review.allowDirect ? 'Confirmar aporte' : 'Confirmar y reservar'} busy={busy} confirmDisabled={changed} resultFocus="local" onClose={() => setReview(undefined)} onConfirm={commit}>
      <ErrorBox error={error}/>
      {changed && <Alert tone="warning">El saldo cambió. Revisa antes de confirmar.</Alert>}
      {review.allowDirect && <Alert>Sin stock cargado para todo el aporte. La brigada y la comunidad validarán lo entregado.</Alert>}
      {review.hasExcess && <Alert tone="warning">Incluye unidades extra sobre lo pedido. Confirma que no afecte a otras comunidades.</Alert>}
      <LineItems data={data} lines={review.lines}/>
      <p>{data.warehouses.find(w => w.id === review.warehouseId)?.name}</p>
    </ConfirmDialog>}
  </div>;
}
