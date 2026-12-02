import test from 'node:test';
import assert from 'node:assert/strict';
import { operationalFixture } from './helpers/operational-fixture.mjs';
import { projectWorkspace, workspaceLocation } from '../apps/api/src/workspace.mjs';

function screen(f, query = '') {
  const state = f.store.read(),
    user = state.users.find((u) => u.id === f.representative);
  return projectWorkspace(
    state,
    user,
    workspaceLocation(`/comuna/recepciones${query}`, user),
    'test',
  );
}
function arrive(f, dispatch) {
  f.run(f.brigade, 'VERIFY_ROUTE', {
    id: dispatch,
    available: true,
    source: 'Verificación de prueba',
    location: 'Origen de prueba',
  });
  f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true });
  f.run(f.brigade, 'ARRIVE', { id: dispatch });
}

test('recepciones filtra antes de paginar y conserva conteos fuera de la página visible', () => {
  const f = operationalFixture();
  try {
    const event = f.create(),
      pending = f.authorize(f.accept(f.request(event, 1)));
    arrive(f, pending);
    const completed = [];
    for (let i = 0; i < 21; i++) {
      const dispatch = f.authorize(f.accept(f.request(event, 1)));
      f.deliver(dispatch);
      completed.push(dispatch);
    }
    const expected = f.authorize(f.accept(f.request(event, 1))),
      before = f.store.read();
    const current = screen(f);
    assert.deepEqual(
      current.dispatches.map((x) => x.id),
      [pending],
    );
    assert.deepEqual(current.workspace.receiptGroups, { pending: 1, expected: 1, completed: 21 });
    assert.equal(current.workspace.pagination.dispatches.total, 1);
    const first = screen(f, '?receiptSection=completed'),
      second = screen(f, '?receiptSection=completed&dispatchesPage=2'),
      third = screen(f, '?receiptSection=completed&dispatchesPage=3');
    assert.equal(first.dispatches.length, 10);
    assert.equal(second.dispatches.length, 10);
    assert.equal(third.dispatches.length, 1);
    assert.deepEqual(
      new Set([...first.dispatches, ...second.dispatches, ...third.dispatches].map((x) => x.id)),
      new Set(completed),
    );
    assert.deepEqual(
      screen(f, '?receiptSection=expected').dispatches.map((x) => x.id),
      [expected],
    );
    assert.throws(
      () => screen(f, '?receiptSection=incorrecta'),
      (e) => e.status === 422,
    );
    assert.deepEqual(f.store.read(), before);
  } finally {
    f.store.close();
  }
});

test('conteo parcial permanece por confirmar y las pestañas incluyen traslados de distintos registros históricos', () => {
  const f = operationalFixture();
  try {
    const event = f.create(),
      other = f.create(),
      partial = f.authorize(f.accept(f.request(event, 4)));
    arrive(f, partial);
    f.run(f.representative, 'RECEIVE', {
      id: partial,
      final: false,
      version: 0,
      observation: '',
      lines: [
        { productId: 'frazada', conforming: 1, damaged: 0, wrong: 0, missing: 0, reason: '' },
      ],
    });
    f.authorize(f.accept(f.request(other, 1)));
    const result = screen(f, `?emergency=${event}&receiptSection=pending`);
    assert.deepEqual(result.workspace.receiptGroups, { pending: 1, expected: 1, completed: 0 });
    assert.deepEqual(
      result.dispatches.map((x) => x.id),
      [partial],
    );
    assert.equal(result.receipts[0].final, false);
    assert.equal(result.receipts[0].lines[0].conforming, 1);
  } finally {
    f.store.close();
  }
});

test('retiro cancelado no se presenta como entrega esperada ni como recepción conforme', () => {
  const f = operationalFixture();
  try {
    const event = f.create(),
      dispatch = f.authorize(f.accept(f.request(event, 2)));
    f.run(f.brigade, 'WITHDRAW', {
      id: dispatch,
      lines: [{ productId: 'frazada', quantity: 0 }],
      reason: 'Retiro cancelado en la prueba.',
    });
    const result = screen(f, '?receiptSection=completed');
    assert.deepEqual(result.workspace.receiptGroups, { pending: 0, expected: 0, completed: 1 });
    assert.deepEqual(
      result.dispatches.map((x) => x.id),
      [dispatch],
    );
    assert.equal(result.receipts.length, 0);
    assert.equal(screen(f, '?receiptSection=expected').dispatches.length, 0);
  } finally {
    f.store.close();
  }
});

test('recepciones elige automáticamente la primera sección con entregas cuando no se indica pestaña', () => {
  const f = operationalFixture();
  try {
    const event = f.create(),
      expected = f.authorize(f.accept(f.request(event, 1)));
    const first = screen(f);
    assert.equal(first.workspace.receiptSection, 'expected');
    assert.deepEqual(
      first.dispatches.map((x) => x.id),
      [expected],
    );
    assert.equal(screen(f, '?receiptSection=pending').dispatches.length, 0);
    f.deliver(expected);
    const second = screen(f);
    assert.equal(second.workspace.receiptSection, 'completed');
    assert.deepEqual(
      second.dispatches.map((x) => x.id),
      [expected],
    );
  } finally {
    f.store.close();
  }
});
