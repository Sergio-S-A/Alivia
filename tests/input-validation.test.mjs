import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCommand } from '../apps/api/src/validation.mjs';

const request = {
  population: 12,
  situation: 'Necesidad de prueba',
  justification: 'Motivo de prueba',
  lines: [{ productId: 'frazada', quantity: 2 }],
};

test('cantidades inválidas identifican el campo concreto del formulario', () => {
  for (const value of [-1, 0.5, '2', 1_000_000_001]) {
    assert.throws(
      () => validateCommand('CREATE_REQUEST', { ...request, population: value }),
      (error) => error.status === 422 && /entero mayor que cero/.test(error.fields.population),
    );
    assert.throws(
      () =>
        validateCommand('CREATE_REQUEST', {
          ...request,
          lines: [{ productId: 'frazada', quantity: value }],
        }),
      (error) => error.status === 422 && Boolean(error.fields['lines.0.quantity']),
    );
    for (const key of ['conforming', 'damaged', 'wrong', 'missing']) {
      const line = {
        productId: 'frazada',
        conforming: 2,
        damaged: 0,
        wrong: 0,
        missing: 0,
        [key]: value,
      };
      assert.throws(
        () => validateCommand('RECEIVE', { id: 'dispatch-test', lines: [line] }),
        (error) => error.status === 422 && Boolean(error.fields[`lines.0.${key}`]),
      );
    }
  }
});

test('cero tiene significado según operación y los ajustes admiten variaciones negativas', () => {
  assert.throws(
    () => validateCommand('CREATE_REQUEST', { ...request, population: 0 }),
    (error) => error.status === 422,
  );
  assert.throws(
    () => validateCommand('SET_CAP', { productId: 'frazada', cap: 0, reason: 'Prueba' }),
    (error) => error.status === 422,
  );
  assert.doesNotThrow(() =>
    validateCommand('SET_CAP', { productId: 'frazada', cap: null, reason: 'Sin límite' }),
  );
  assert.doesNotThrow(() =>
    validateCommand('MARK_LOT', {
      id: 'lot-test',
      condition: 'APTO',
      physical: 0,
      reason: 'Conteo verificado',
    }),
  );
  assert.doesNotThrow(() =>
    validateCommand('ADJUST_STOCK', { id: 'lot-test', delta: -2, reason: 'Merma verificada' }),
  );
  assert.throws(
    () => validateCommand('ADJUST_STOCK', { id: 'lot-test', delta: 0, reason: 'Prueba' }),
    (error) => error.status === 422 && Boolean(error.fields.delta),
  );
});
