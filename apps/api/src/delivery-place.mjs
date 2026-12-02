export function deliveryPlace(d, operation) {
  const request = operation.requestId
    ? d.requests.find((r) => r.id === operation.requestId)
    : operation;
  const snapshot = operation.destination ?? request?.destination;
  if (snapshot) return snapshot;
  const commune = d.communes.find((c) => c.id === operation.communeId);
  return {
    name: commune.name,
    position: commune.position,
    reference: commune.geography?.reference ?? commune.zone,
    source: commune.geography?.source ?? 'CATALOGO_LEGADO',
  };
}
