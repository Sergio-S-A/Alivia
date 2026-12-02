import {
  audit,
  balance,
  fail,
  owned,
  requireRole,
  validLines,
  now,
  effectiveCommitment,
} from './domain-core.mjs';
import { isOpenRequest } from './community-access.mjs';

export function checkDuplicate(d, user, body) {
  const products = new Set(body.lines.map((l) => l.productId));
  const matches = d.requests.filter(
    (r) =>
      r.communeId === user.entityId &&
      isOpenRequest(d, r) &&
      Date.now() - Date.parse(r.createdAt) < 86400000 &&
      balance(d, r).some((l) => products.has(l.productId) && l.unsatisfied > 0),
  );
  if (matches.length && !body.duplicateReason)
    fail(
      'Hay solicitudes recientes de estos productos. Revisa si corresponde corregir o reponer antes de crear otra.',
      409,
      {
        duplicateReason: `Solicitudes: ${matches.map((r) => r.code).join(', ')}. Explica por qué es una necesidad adicional.`,
      },
    );
  return matches.map((r) => r.id);
}
export function amendRequest(d, user, body) {
  requireRole(user, 'COM');
  const request = owned(d.requests, body.id, user, 'communeId');
  if (request.version !== body.version)
    fail('La solicitud cambió. Revisa la versión vigente.', 409);
  if (!isOpenRequest(d, request))
    fail('La solicitud histórica ya no admite cambios de demanda.', 409);
  validLines(d, body.lines);
  for (const b of balance(d, request))
    if (
      (body.lines.find((l) => l.productId === b.productId)?.quantity ?? 0) <
      Math.max(b.approved, b.received)
    )
      fail(
        'No puedes reducir por debajo de lo comprometido o recibido. Resuelve primero los compromisos.',
        409,
      );
  (request.revisions ??= []).push({
    version: request.version,
    at: now(),
    userId: user.id,
    reason: body.reason,
    population: request.population,
    situation: request.situation,
    justification: request.justification,
    lines: structuredClone(request.lines),
  });
  Object.assign(request, {
    population: body.population,
    situation: body.situation.trim(),
    justification:
      body.justification === undefined ? request.justification : body.justification.trim(),
    lines: body.lines.map(({ productId, quantity }) => ({ productId, quantity })),
    version: request.version + 1,
  });
  audit(d, user, 'SOLICITUD_ENMENDADA', request.id, {
    reason: body.reason,
    version: request.version,
    lines: request.lines,
  });
  return {
    id: request.id,
    message: 'Corrección registrada. La versión anterior permanece en el historial.',
  };
}
export function authorizeReplacement(d, user, body) {
  requireRole(user, 'COM');
  const receipt = owned(d.receipts, body.id, user, 'communeId');
  if (receipt.final === false || (receipt.version ?? 1) !== body.version)
    fail('Revisa la recepción final vigente.', 409);
  const request = d.requests.find((r) => r.id === receipt.requestId);
  if (!isOpenRequest(d, request)) fail('La solicitud histórica ya no admite reposición.', 409);
  let changed = false;
  for (const line of receipt.lines) {
    if (!line.replacement && line.damaged + line.wrong + line.missing > 0) {
      line.replacement = { damaged: line.damaged, wrong: line.wrong, missing: line.missing };
      changed = true;
    }
  }
  if (!changed)
    fail('La discrepancia ya tiene reposición autorizada o no requiere reposición.', 409);
  receipt.version = (receipt.version ?? 1) + 1;
  (receipt.replacementEvents ??= []).push({ at: now(), userId: user.id, reason: body.reason });
  audit(d, user, 'REPOSICION_VINCULADA_AUTORIZADA', receipt.id, {
    requestId: request.id,
    reason: body.reason,
    lines: receipt.lines,
  });
  return {
    id: request.id,
    message: 'Reposición vinculada habilitada sin aumentar la necesidad original.',
  };
}

export function replacementLinks(d, requestId, productId, quantity) {
  const links = [];
  for (const receipt of d.receipts.filter((r) => r.requestId === requestId)) {
    const credit = receipt.lines.find((l) => l.productId === productId)?.replacement;
    if (!credit) continue;
    const used = d.assignments
      .filter((a) => a.requestId === requestId)
      .reduce((sum, assignment) => {
        const linked =
          assignment.lines
            .find((l) => l.productId === productId)
            ?.replacementLinks?.find((l) => l.receiptId === receipt.id)?.quantity ?? 0;
        return sum + Math.min(linked, effectiveCommitment(d, assignment, productId));
      }, 0);
    const amount = Math.min(
      quantity,
      Math.max(0, credit.damaged + credit.missing + credit.wrong - used),
    );
    if (amount) {
      links.push({ receiptId: receipt.id, quantity: amount });
      quantity -= amount;
    }
    if (!quantity) break;
  }
  return links;
}
