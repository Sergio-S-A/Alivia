import test from 'node:test';
import assert from 'node:assert/strict';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';
import { projectWorkspace, workspaceLocation } from '../server/workspace.mjs';
import { requestInEmergencyContext } from '../server/emergency-context.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';

const { requestInContext, emergencyLink } = await import(clientModuleUrl(new URL('../src/emergency-context.ts', import.meta.url)));
const workspace = (f, userId, path) => {
  const d = f.store.read(), user = d.users.find(u => u.id === userId);
  return projectWorkspace(d, user, workspaceLocation(path, user), 'filter-test');
};

test('Todas, En curso y Sin emergencia mantienen ámbitos distintos en los cuatro actores', () => {
  const f = emergencyFixture();
  try {
    const active = f.create({ name: 'Sismo activo' }), closing = f.create({ name: 'Incendio en cierre' }), closed = f.create({ name: 'Evento finalizado' });
    const activeRequest = f.request(active, 2), closingRequest = f.request(closing, 2), closedRequest = f.request(closed, 2), none = f.request(null, 2);
    for (const id of [activeRequest, closingRequest, closedRequest, none]) f.deliver(f.authorize(f.accept(id)));
    for (const id of [closing, closed]) f.run(f.admin, 'CLOSE_EMERGENCY_ASSIGNMENTS', { id, version: 1, reason: 'Cierre de la prueba de filtros.' });
    f.run(f.admin, 'FINALIZE_EMERGENCY', { id: closed, version: 2, reason: 'Finalización de la prueba de filtros.' });
    const before = f.store.read();
    for (const [actor, root] of [[f.representative, '/comuna'], [f.ngo, '/ong'], [f.brigade, '/brigada'], [f.dc1, '/defensa-civil']]) {
      const path = root + (['/brigada', '/ong'].includes(root) ? '/despachos' : '/solicitudes');
      // DC's operational projection is its reports page.
      const screen = root === '/defensa-civil' ? root + '/informes' : path;
      for (const [filter, expected] of [['all', [activeRequest, closingRequest, closedRequest, none]], ['active', [activeRequest]], ['none', [none]], [closing, [closingRequest]], [closed, [closedRequest]], ['open', [activeRequest, closingRequest, closedRequest, none]]]) {
        const data = workspace(f, actor, `${screen}?emergency=${filter}`);
        assert.equal(data.workspace.emergencyContext, filter === 'open' ? 'all' : filter);
        assert.equal(data.workspace.summary.requests, expected.length);
        for (const r of before.requests) {
          assert.equal(requestInContext(data, r), expected.includes(r.id));
          assert.equal(requestInEmergencyContext({ ...before, emergencyContext: filter }, r), expected.includes(r.id));
        }
      }
      assert.equal(workspace(f, actor, `${root}/dashboard`).workspace.emergencyContext, 'all');
    }
    const detail = id => `/comuna/solicitudes/${id}?emergency=active`;
    assert.equal(workspace(f, f.representative, detail(activeRequest)).workspace.emergencyContext, active);
    for (const id of [closingRequest, closedRequest, none]) assert.throws(() => workspace(f, f.representative, detail(id)), e => e.status === 409);
    assert.equal(workspace(f, f.representative, `/comuna/solicitudes/${closedRequest}?emergency=open`).workspace.emergencyContext, closed);
    assert.deepEqual(f.store.read(), before);
  } finally { f.store.close(); }
});

test('enlaces conservan active, none y eventos concretos; normalizan open a all', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location');
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'location', previous); else delete globalThis.location; });
  for (const [context, expected] of [['active', 'active'], ['none', 'none'], ['evento-1', 'evento-1'], ['open', 'all']]) {
    Object.defineProperty(globalThis, 'location', { value: new URL(`http://localhost/ong/solicitudes?emergency=${context}`), configurable: true });
    assert.equal(emergencyLink('/ong/solicitudes/registro'), `/ong/solicitudes/registro?emergency=${expected}`);
  }
  assert.equal(emergencyLink('/ong/solicitudes?emergency=open'), '/ong/solicitudes?emergency=all');
  assert.equal(emergencyLink('/brigada/dashboard'), '/brigada/dashboard');
});
