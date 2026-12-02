import type { Data, Dispatch } from './types';

export function selectedRows<T extends { id: string }>(rows: T[], ids?: string[]): T[] {
  if (!ids) return rows;
  const available = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = available.get(id);
    return row ? [row] : [];
  });
}

export function brigadeDashboardTasks(data: Data) {
  const tasks = data.workspace.tasks;
  const pending = selectedRows(data.dispatches, tasks?.dispatches).filter(
    (x) =>
      !['DEVUELTO', 'CONCILIADO', 'CANCELADO', 'RETIRO_IMPOSIBLE'].includes(x.state) &&
      (!x.arrivedAt || x.custody?.lines.some((l) => l.quantity > 0)),
  );
  if (!tasks) {
    const rank = (x: Dispatch) =>
      x.pendingHandoff || x.pendingReturn || x.state === 'INTERRUMPIDO'
        ? 0
        : x.state === 'EN_TRANSITO'
          ? 1
          : x.state === 'AUTORIZADO'
            ? 2
            : 3;
    pending.sort((a, b) => rank(a) - rank(b));
  }
  return pending.slice(0, 3);
}

export function ngoAttentionTasks(data: Data) {
  return selectedRows(data.dispatches, data.workspace.tasks?.dispatches).filter(
    (x) =>
      x.pendingReturn ||
      x.pendingHandoff ||
      x.state === 'INTERRUMPIDO' ||
      (x.custody?.lines.some((l) => l.quantity > 0) &&
        data.receipts.some(
          (r) => r.dispatchId === x.id && r.final !== false && r.state === 'CON_OBSERVACIONES',
        )),
  );
}
