import type { Commune, CommunityCenter, Data, Line } from './types';

export interface RequestDraft {
  population: string;
  populationUnknown?: boolean;
  situation: string;
  justification: string;
  duplicateReason: string;
  emergencyId: string;
  centerId: string;
  destinationVersion?: number;
  lines: Line[];
}

export interface RequestReview {
  communeId: string | null;
  destination: Commune | CommunityCenter;
  emergencyName?: string;
  payload: {
    emergencyId: string | null;
    centerId?: string | null;
    destinationConfirmed?: boolean;
    destinationVersion?: number;
    population: number | null;
    situation: string;
    justification: string;
    lines: Line[];
  };
}

export function requestDestination(data: Data, centerId: string) {
  return centerId ? data.centers?.find(c => c.id === centerId) : data.communes.find(c => c.id === data.user.entityId);
}

export function prepareRequestReview(data: Data, draft: RequestDraft): { fields: Record<string, string>; review?: RequestReview } {
  const fields: Record<string, string> = {};
  if (!draft.lines.length) fields.lines = 'Selecciona al menos un producto.';
  const seen = new Set<string>();
  draft.lines.forEach((line, index) => {
    if (!data.products.some(p => p.id === line.productId) || seen.has(line.productId)) fields[`lines.${index}.productId`] = 'Selecciona un producto disponible y sin repetir.';
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0 || line.quantity > 1_000_000_000) fields[`lines.${index}.quantity`] = 'Indica una cantidad entera mayor que cero.';
    seen.add(line.productId);
  });
  const population = draft.populationUnknown === true ? null : Number(draft.population);
  if (population !== null && (!Number.isSafeInteger(population) || population <= 0 || population > 1_000_000_000)) fields.population = 'Indica una estimación o marca Por confirmar.';
  if (!draft.situation.trim()) fields.situation = 'Describe brevemente qué está pasando.';
  const emergencyId = data.communityAccessVersion ? draft.emergencyId || null : data.activeEmergencyId;
  const emergency = data.emergencies.find(e => e.id === emergencyId);
  if (emergencyId && emergency?.state !== 'ACTIVA') fields.emergencyId = 'Este evento ya no admite solicitudes. Revisa la selección.';
  const destination = requestDestination(data, draft.centerId);
  if (!destination || draft.centerId && !data.centers?.some(c => c.id === draft.centerId && c.active)) fields.centerId = 'Elige un lugar de entrega disponible.';
  else if (data.communityAccessVersion && draft.destinationVersion && destination.version !== draft.destinationVersion) fields.centerId = 'El lugar de entrega cambió. Revísalo con Cambiar.';
  if (Object.keys(fields).length || !destination) return { fields };
  return { fields, review: structuredClone({
    communeId: data.user.entityId, destination, emergencyName: emergency?.name,
    payload: { emergencyId, population, situation: draft.situation.trim(), justification: draft.justification?.trim() ?? '',
      ...(data.communityAccessVersion ? { centerId: draft.centerId || null, destinationConfirmed: true, destinationVersion: destination.version } : {}),
      lines: draft.lines.map(line => ({ productId: line.productId, quantity: line.quantity })) },
  }) };
}

export function requestReviewChanged(data: Data, review: RequestReview) {
  if (data.user.entityId !== review.communeId) return true;
  if (review.payload.emergencyId && !data.emergencies.some(e => e.id === review.payload.emergencyId && e.state === 'ACTIVA')) return true;
  if (!data.communityAccessVersion) return false;
  const place = requestDestination(data, review.payload.centerId ?? '');
  return !place || place.version !== review.payload.destinationVersion || Boolean(review.payload.centerId && !data.centers?.some(c => c.id === review.payload.centerId && c.active));
}

// Advisory only: the server repeats this check against the current transaction.
export function relatedPendingRequests(data: Data, draft: RequestDraft, now = Date.now()) {
  const products = new Set(draft.lines.map(line => line.productId));
  const event = data.communityAccessVersion ? draft.emergencyId || null : data.activeEmergencyId;
  return (data.workspace.requestWarnings ?? data.requests).filter(request => request.communeId === data.user.entityId && request.emergencyId === event && now - Date.parse(request.createdAt) < 86_400_000 && request.balance.some(line => products.has(line.productId) && line.unsatisfied > 0));
}
