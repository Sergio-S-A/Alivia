export interface SimulationSummary {
  requests: number;
  fulfilled: number;
  unassigned: number;
  preparing: number;
  pickup: number;
  transit: number;
  receiptPending: number;
  incidents: number;
  pendingOperations: number;
}

export const participantStates = {
  idle: { label: 'Sin actividad', color: '#687f8b' },
  active: { label: 'En atención', color: '#087f9c' },
  incident: { label: 'Incidencia pendiente', color: '#c23b49' },
  completed: { label: 'Ayuda recibida', color: '#258060' },
};

export function participantActivity(summary?: SimulationSummary) {
  const key = !summary?.requests
    ? 'idle'
    : summary.incidents
      ? 'incident'
      : summary.fulfilled === summary.requests && !summary.pendingOperations
        ? 'completed'
        : 'active';
  return { key, ...participantStates[key] };
}
