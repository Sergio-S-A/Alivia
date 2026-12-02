import { supportPayload } from './helpers/operation-inputs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { operationalFixture } from './helpers/operational-fixture.mjs';
import { projectWorkspace, workspaceLocation } from '../apps/api/src/workspace.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';
const { nextAction } = await import(
  clientModuleUrl(new URL('../apps/web/src/operation-guidance.ts', import.meta.url))
);
const areaPayload = (area) =>
  Object.fromEntries(
    ['countryCode', 'departmentCode', 'provinceCode', 'districtCode', 'catalogVersion'].map(
      (key) => [key, area[key]],
    ),
  );
const workspace = (f, userId, path) => {
  const d = f.store.read(),
    user = d.users.find((u) => u.id === userId);
  return projectWorkspace(d, user, workspaceLocation(path, user), 'test');
};

function partialContribution(f, request, quantity) {
  const payload = supportPayload(f.store.read(), request, f.warehouseId, [
    { productId: 'frazada', quantity },
  ]);
  return f.run(f.ngo, 'COMMIT_SUPPORT', payload).id;
}

test('ayuda pendiente conserva recepción final conforme y orienta el saldo hacia ONG', () => {
  const f = operationalFixture();
  try {
    const request = f.request(f.create(), 8),
      dispatch = f.authorize(partialContribution(f, request, 4));
    f.deliver(dispatch);
    const data = workspace(f, f.representative, `/comuna/solicitudes/${request}`);
    assert.equal(data.receipts.find((r) => r.dispatchId === dispatch).final, true);
    assert.equal(
      data.receipts.some((r) => r.evidence || r.evidenceUrl),
      false,
    );
    const pendingDispatch = data.dispatches.find(
      (x) =>
        x.requestId === request &&
        !data.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
    );
    assert.equal(pendingDispatch, undefined);
    assert.equal(nextAction(data, pendingDispatch, request).actor, 'ONG');
    assert.match(nextAction(data, pendingDispatch, request).action, /saldo pendiente/);
    assert.deepEqual(data.assignments, []);
    assert.deepEqual(data.lots, []);
    assert.equal(data.requests.find((r) => r.id === request).balance[0].received, 4);
  } finally {
    f.store.close();
  }
});

test('edición de comunidad conserva destinos históricos y permite mantener ubicación confirmada', () => {
  const f = operationalFixture();
  try {
    const request = f.request(f.create(), 2),
      before = f.store.read(),
      c = before.communes[0];
    f.run(f.representative, 'UPDATE_COMMUNITY', {
      version: c.version,
      name: 'Nombre corregido de ensayo',
      zone: c.locality ?? c.zone,
      population: c.population,
      position: c.position,
      reference: c.geography.reference,
      locationConfirmed: true,
      administrativeArea: areaPayload(c.administrativeArea),
    });
    const after = f.store.read();
    assert.equal(after.communes[0].name, 'Nombre corregido de ensayo');
    assert.deepEqual(
      after.requests.find((r) => r.id === request).destination,
      before.requests.find((r) => r.id === request).destination,
    );
  } finally {
    f.store.close();
  }
});
