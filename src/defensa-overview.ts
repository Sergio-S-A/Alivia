import type { Balance, Data } from './types';

const quantities = ['requested', 'approved', 'withdrawn', 'received', 'approvedNotReceived', 'unassigned', 'unsatisfied'] as const;
export const attentionStates = {
  pending: { label: 'Ayuda pendiente', color: '#9a6500' },
  received: { label: 'Ayuda recibida', color: '#247d68' },
  empty: { label: 'Sin reportes', color: '#687f8b' },
};
export function attentionSummary(data: Data, communeIds: string[]) {
  const ids = new Set(communeIds), totals = new Map<string, Balance>();
  const rows = data.workspace.territories.filter(row => ids.has(row.communeId));
  for (const row of rows) for (const line of row.totals) {
    const total = totals.get(line.productId) ?? { productId: line.productId, quantity: 0, requested: 0, approved: 0, withdrawn: 0, received: 0, approvedNotReceived: 0, unassigned: 0, unsatisfied: 0 };
    for (const key of quantities) total[key] += line[key];
    totals.set(line.productId, total);
  }
  return { requests: rows.reduce((sum, row) => sum + row.requests, 0), fulfilled: rows.reduce((sum, row) => sum + row.fulfilled, 0), incidents: rows.reduce((sum, row) => sum + (row.incidents ?? 0), 0), totals: [...totals.values()] };
}

export function attentionStatus(row?: Data['workspace']['territories'][number]) {
  if (!row?.requests) return attentionStates.empty;
  return row.totals.some(line => line.unsatisfied > 0) ? attentionStates.pending : attentionStates.received;
}

export function defensaContext(data: Data) {
  const context = data.workspace.emergencyContext ?? new URL(data.workspace.screen ?? '/', 'http://workspace.local').searchParams.get('emergency');
  return new URLSearchParams(context ? { emergency: context } : {});
}

export function defensaReportLink(data: Data, communeId = '', type = '', attention = false, summary = false) {
  const params = defensaContext(data);
  if (communeId) params.set('zone', communeId);
  if (type) params.set('tipo', type);
  if (attention) params.set('attention', '1');
  if (summary) params.set('resumen', '1');
  return `/defensa-civil/informes?${params}`;
}

export function defensaHomeLink(data: Data, communeId = '') {
  const params = defensaContext(data);
  if (communeId) params.set('zonaId', communeId);
  return `/defensa-civil/dashboard?${params}`;
}

export function defensaNavigationLink(data: Data, destination: 'home' | 'reports', search: string) {
  const current = new URLSearchParams(search), params = defensaContext(data);
  const emergency = current.get('emergency'), communeId = current.get('zone') ?? current.get('zonaId');
  if (emergency) params.set('emergency', emergency);
  if (communeId) params.set(destination === 'home' ? 'zonaId' : 'zone', communeId);
  return `/defensa-civil/${destination === 'home' ? 'dashboard' : 'informes'}${params.size ? `?${params}` : ''}`;
}
