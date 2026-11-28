import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeed } from '../server/seed.mjs';
import { view } from '../server/model.mjs';
import { presentOperations, storagePayload } from '../server/presentation.mjs';

const seed = createSeed();
test('presentación 2017 conserva identidades, cantidades, cronología y evidencia geográfica sin alterar el origen', () => {
  const raw = view(seed, seed.users.find(user => user.role === 'DC')), before = JSON.stringify(raw);
  const result = presentOperations(raw);
  assert.equal(result.presentationYear, 2017);
  assert.equal(result.emergencies.find(item => item.id === raw.activeEmergencyId).startAt, '2017-03-27T13:00:00.000Z');
  assert.equal(result.products.find(item => item.id === 'agua').name, 'Agua potable');
  assert.deepEqual(result.requests.map(item => [item.id, item.lines]), raw.requests.map(item => [item.id, item.lines]));
  const originalInterval = Date.parse(raw.dispatches[3].arrivedAt) - Date.parse(raw.dispatches[3].withdrawnAt);
  assert.equal(Date.parse(result.dispatches[3].arrivedAt) - Date.parse(result.dispatches[3].withdrawnAt), originalInterval);
  assert.deepEqual(result.dispatches[3].route.points, raw.dispatches[3].route.points);
  assert.equal(result.dispatches[3].route.capturedAt, raw.dispatches[3].route.capturedAt);
  assert.equal(result.dispatches[3].route.source, raw.dispatches[3].route.source);
  assert.equal(JSON.stringify(raw), before);
  assert.deepEqual(presentOperations(result), result);
});
test('vencimientos en la presentación se convierten al guardar; el modo de operación conserva sus fechas', () => {
  const result = presentOperations(seed), rawLot = seed.lots.find(item => item.expiry && item.condition === 'APTO');
  const visibleLot = result.lots.find(item => item.id === rawLot.id);
  assert.equal(storagePayload(seed, 'ADD_STOCK', { expiry: visibleLot.expiry }).expiry, rawLot.expiry);
  assert.equal(presentOperations(seed, false).emergencies[0].startAt, seed.emergencies[0].startAt);
  assert.equal(storagePayload(seed, 'ADD_STOCK', { expiry: '2027-02-28' }, false).expiry, '2027-02-28');
  assert.equal(storagePayload(seed, 'ADD_STOCK', { expiry: 'fecha inválida' }).expiry, 'fecha inválida');
});
test('los textos de presentación conservan las situaciones ingresadas por usuarios y los cierres siguen sin evidencia oficial inventada', () => {
  const input = structuredClone(seed), situation = 'La conversación con las familias confirma falta de agua.';
  input.requests[0].situation = situation;
  const result = presentOperations(input);
  assert.equal(result.requests[0].situation, situation);
  const raw = view(input, input.users.find(user => user.role === 'DC')), presented = presentOperations(raw);
  for (const scenario of presented.geographicScenarios) for (const closure of scenario.route.scenario?.closures ?? []) {
    assert.equal(closure.evidence, 'SIMULADO'); assert.equal(closure.source, null);
    assert.doesNotMatch(closure.name, /simulad/);
  }
});
