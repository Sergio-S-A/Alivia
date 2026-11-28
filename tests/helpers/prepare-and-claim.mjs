export function prepareAndClaim(run, ngo, assignmentId, brigade) {
  run(ngo, 'PREPARE_DELIVERY', { id: assignmentId, confirmed: true, version: 0 });
  return run(brigade, 'CLAIM_DELIVERY', { id: assignmentId, version: 1, capacityConfirmed: true });
}
