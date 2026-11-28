import { fail } from './domain-core.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (max = 2000, min = 1) => value => typeof value === 'string' && value.trim().length >= min && value.length <= max;
const quantity = value => Number.isSafeInteger(value) && value >= 0 && value <= 1000000000;
const positive = value => quantity(value) && value > 0;
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const boolean = value => typeof value === 'boolean';
const oneOf = (...values) => value => values.includes(value);
const optional = rule => value => value === undefined || rule(value);
const nullable = rule => value => value === null || rule(value);
const reason = text(2000, 1);
const line = value => object(value) && identifier(value.productId) && quantity(value.quantity) && (value.unit === undefined || text(100)(value.unit));
const lines = value => Array.isArray(value) && value.length > 0 && value.length <= 100 && value.every(line);
const receiptLines = value => Array.isArray(value) && value.length <= 100 && value.every(l =>
  object(l) && identifier(l.productId) && ['conforming', 'damaged', 'wrong', 'missing'].every(k => quantity(l[k])) && optional(text(2000, 0))(l.reason));
const evidence = value => value === null || (object(value) && text(200)(value.name) && typeof value.data === 'string' && value.data.length <= 1500000);
const base = { id: identifier };
const schemas = {
  CREATE_REQUEST: { emergencyId: optional(nullable(identifier)), centerId: optional(nullable(identifier)), destinationConfirmed: optional(boolean), destinationVersion: optional(positive), population: nullable(positive), situation: text(4000), justification: optional(text(4000, 0)), lines, duplicateReason: optional(reason) },
  AMEND_REQUEST: { ...base, version: positive, population: nullable(positive), situation: text(4000), justification: optional(text(4000, 0)), lines, reason },
  ADD_STOCK: { productId: identifier, warehouseId: identifier, quantity: positive, unit: optional(text(100)), batch: optional(text(200, 0)), expiry: optional(nullable(text(10))), cap: optional(nullable(positive)) },
  ADJUST_STOCK: { ...base, delta: v => Number.isSafeInteger(v) && v !== 0 && Math.abs(v) <= 1000000000, reason },
  SET_CAP: { productId: identifier, cap: nullable(positive), reason },
  MARK_LOT: { ...base, condition: oneOf('APTO', 'CUARENTENA', 'DANADO', 'VENCIDO'), physical: optional(quantity), reason },
  RESOLVE_RESERVATION: { ...base, mode: oneOf('RELEASE', 'SUBSTITUTE'), reason },
  DECIDE_PROPOSAL: { ...base, reject: optional(boolean), lines: optional(lines), reason: optional(text(2000, 0)), rejectionKind: optional(oneOf('TEMPORAL', 'PERMANENTE')), retryMinutes: optional(v => positive(v) && v <= 10080) },
  RECONSIDER_PROPOSAL: { ...base, reason },
  COMMIT_SUPPORT: { ...base, version: positive, warehouseId: identifier, lines },
  PREPARE_DELIVERY: { ...base, confirmed: boolean, version: quantity },
  CLAIM_DELIVERY: { ...base, version: quantity, capacityConfirmed: boolean },
  AUTHORIZE: { ...base, brigadeId: optional(identifier) },
  REASSIGN_DISPATCH: { ...base, brigadeId: identifier, reason },
  WITHDRAW: { ...base, complete: optional(boolean), lines: optional(lines), reason: optional(reason) },
  VERIFY_ROUTE: { ...base, available: boolean, source: reason, location: text(300) },
  ARRIVE: { ...base, complete: optional(boolean), location: optional(text(300)) },
  DISPATCH_INCIDENT: { ...base, kind: oneOf('RUTA_BLOQUEADA', 'INTERRUPCION', 'ENTREGA_FALLIDA', 'RETIRO_IMPOSIBLE'), reason, location: text(300) },
  RESUME_DISPATCH: { ...base, reason, location: text(300) },
  OFFER_HANDOFF: { ...base, brigadeId: identifier, reason, location: text(300) },
  ACCEPT_HANDOFF: { ...base, reason, location: text(300) },
  REQUEST_RETURN: { ...base, lines, reason, location: text(300) },
  ACCEPT_RETURN: { ...base, reason },
  RESOLVE_LOSS: { ...base, lines, reason, location: text(300) },
  RECEIVE: { ...base, lines: receiptLines, final: optional(boolean), version: optional(quantity), observation: optional(text(4000, 0)), evidence: optional(evidence) },
  AUTHORIZE_REPLACEMENT: { ...base, reason, version: positive },
};

export function validateCommand(type, payload) {
  if (typeof type !== 'string' || !Object.hasOwn(schemas, type)) fail('Operación desconocida.', 404);
  if (!object(payload)) fail('El formulario debe ser un objeto.', 422, { form: 'Formato inválido.' });
  const fields = {};
  for (const [key, rule] of Object.entries(schemas[type])) if (!rule(payload[key])) fields[key] = 'Tipo, formato o longitud inválidos.';
  for (const key of ['population', 'quantity', 'cap']) if (fields[key]) fields[key] = 'Indica un número entero mayor que cero dentro del límite permitido.';
  if (fields.physical) fields.physical = 'Indica una cantidad entera igual o mayor que cero.';
  if (fields.delta) fields.delta = 'Indica una variación entera distinta de cero dentro del límite permitido.';
  if (Array.isArray(payload.lines)) payload.lines.forEach((item, index) => {
    if (!object(item)) return;
    if (type === 'RECEIVE') {
      for (const key of ['conforming', 'damaged', 'wrong', 'missing']) if (!quantity(item[key])) fields[`lines.${index}.${key}`] = 'Indica una cantidad entera igual o mayor que cero dentro del límite permitido.';
    } else if (!quantity(item.quantity)) fields[`lines.${index}.quantity`] = 'Indica una cantidad entera igual o mayor que cero dentro del límite permitido.';
  });
  for (const key of Object.keys(payload)) if (!Object.hasOwn(schemas[type], key)) fields[key] = 'Campo no permitido.';
  if (type === 'DECIDE_PROPOSAL' && payload.reject !== true && !lines(payload.lines)) fields.lines = 'Revisa los productos.';
  if (type === 'DECIDE_PROPOSAL' && payload.reject === true && (typeof payload.reason !== 'string' || !payload.reason.trim())) fields.reason = 'El motivo es obligatorio.';
  if (Object.keys(fields).length) fail('Revisa los campos señalados.', 422, fields);
}
