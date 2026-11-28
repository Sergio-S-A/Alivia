import type { EmergencyScope } from './types';

export function simulationText(draft: { name: string; description: string; hazardType: string; scope: EmergencyScope; reference?: string }, hazards: Record<string, string>) {
  const hazard = hazards[draft.hazardType]?.toLocaleLowerCase('es') ?? 'emergencia';
  return {
    name: draft.name.trim() || (draft.reference?.trim() ? `${hazard.charAt(0).toUpperCase() + hazard.slice(1)} en ${draft.reference.trim()}`.slice(0,180) : `Simulacro de ${hazard}`),
    description: draft.description.trim() || `Ejercicio de ${hazard}. Ámbito: ${draft.scope.label ?? 'territorio seleccionado'}.`,
  };
}
