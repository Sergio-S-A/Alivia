import { useEffect, useState } from 'react';
import type { Line, PageProps } from './types';
import { useDraft } from './useDraft';
import IntegerInput from './IntegerInput';
import { Alert, Cell, ConfirmDialog, ErrorBox, FieldError, LineItems, Table, productName, unit } from './ui';
import { supportMaximum } from './ngo-workflow';
import { canNgo } from './ngo-permissions';

export default function SupportRequest({ data, command, busy, id, onWarehouseChange }: PageProps & { id: string; onWarehouseChange?: (id: string) => void }) {
  const request = data.requests.find(r => r.id === id)!;
  const warehouses = data.warehouses.filter(w => w.active !== false);
  const [draftId] = useState(`${data.user.id}:${data.user.entityId}:support:${id}:${request.version}`);
  const [draft, setDraft, clear, warning] = useDraft(draftId, { warehouseId: warehouses.length === 1 ? warehouses[0].id : '', lines: request.lines.map(l => ({ productId: l.productId, quantity: '' })) });
  const [review, setReview] = useState<{ signature: string; lines: Line[]; warehouseId: string; version: number }>();
  useEffect(() => { onWarehouseChange?.(draft.warehouseId); }, [draft.warehouseId, onWarehouseChange]);
  const [error, setError] = useState<unknown>();
  const signature = JSON.stringify([request.version, request.balance, data.warehouses, data.warehouseStock, data.assignments.map(a => [a.id, a.state, a.lines])]);
  const open = request.emergencyId == null || data.emergencies.some(e => e.id === request.emergencyId && e.state === 'ACTIVA');
  const allowed = canNgo(data, 'contributions') && open;
  const changed = Boolean(review && (review.signature !== signature || !allowed));
  const limits = request.balance.map(need => {
    const inventory = data.warehouseStock.find(s => s.warehouseId === draft.warehouseId && s.productId === need.productId);
    return { ...need, available: inventory?.available ?? 0, max: supportMaximum(data, id, need.productId, draft.warehouseId) };
  });
  async function commit() {
    if (!review || busy || changed) return;
    try { await command('COMMIT_SUPPORT', { id, version: review.version, warehouseId: review.warehouseId, lines: review.lines }, { feedback: 'local', draftKeys: [`alivia:draft:${draftId}`] }); clear(); setReview(undefined); }
    catch (error) { setError(error); }
  }
  return <>{warning && <Alert tone="warning">{warning}</Alert>}{!review && <ErrorBox error={error}/>}
    {allowed && <label className="ngo-warehouse-choice">Almacén de recogida<select required disabled={busy} value={draft.warehouseId} onChange={e => setDraft({ ...draft, warehouseId: e.target.value })}><option value="">Selecciona almacén</option>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}
    <form onSubmit={event => { event.preventDefault(); if (!allowed || busy || !draft.warehouseId) return; const lines = draft.lines.filter(l => Number(l.quantity) > 0).map(l => ({ productId: l.productId, quantity: Number(l.quantity) })); if (!lines.length) { setError(new Error('Indica la cantidad de al menos un producto.')); return; } setError(undefined); setReview({ signature, lines, warehouseId: draft.warehouseId, version: request.version ?? 1 }); }}>
      <section className="ngo-contribution"><div className="ngo-cargo-heading"><h2>¿Cuánto puedes aportar?</h2></div><Table columns={['Producto', 'Por cubrir', 'Disponible', 'Aportar']}>{limits.filter(l => l.unassigned > 0).map(line => <tr key={line.productId}><Cell label="Producto"><strong>{productName(data, line.productId)}</strong><small>{unit(data, line.productId)}</small></Cell><Cell label="Por cubrir">{line.unassigned}</Cell><Cell label="Disponible">{line.available}</Cell><Cell label="Aportar">{allowed ? <IntegerInput aria-label={`Aporte ${productName(data, line.productId)}`} min={0} max={line.max} disabled={busy || !draft.warehouseId || !line.max} value={draft.lines.find(l => l.productId === line.productId)?.quantity ?? ''} onValueChange={quantity => setDraft({ ...draft, lines: draft.lines.map(l => l.productId === line.productId ? { ...l, quantity } : l) })}/> : 'Consulta'}<FieldError error={error} field="lines"/></Cell></tr>)}</Table></section>
      {allowed && <div className="ngo-operation-actions"><button className="btn primary" disabled={busy || !draft.warehouseId || !warehouses.length}>Confirmar aporte</button></div>}
    </form>
    {!warehouses.length && <Alert>Registra un almacén y sus existencias para aportar.</Alert>}
    {review && <ConfirmDialog title="Confirmar aporte" label="Confirmar y reservar" busy={busy} confirmDisabled={changed} resultFocus="local" onClose={() => setReview(undefined)} onConfirm={commit}><ErrorBox error={error}/>{changed && <Alert tone="warning">La solicitud o el inventario cambió. Revisa otra vez; tus cantidades se conservan.</Alert>}<LineItems data={data} lines={review.lines}/><p>{data.warehouses.find(w => w.id === review.warehouseId)?.name}</p><p>Quedarán reservadas para esta solicitud. Después podrás dejarlas preparadas para las brigadas.</p></ConfirmDialog>}
  </>;
}
