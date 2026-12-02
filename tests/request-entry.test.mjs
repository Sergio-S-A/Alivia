import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { operationalFixture, fixturePassword } from './helpers/operational-fixture.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';
import { validateCommand } from '../apps/api/src/validation.mjs';
import { view } from '../apps/api/src/model.mjs';
import { assessPriority, compareAttention } from '../apps/api/src/assessments.mjs';
import { communityReport } from '../apps/api/src/report-documents.mjs';
import { inspectDatabase } from '../apps/api/src/recovery.mjs';
import { projectWorkspace, workspaceLocation } from '../apps/api/src/workspace.mjs';

const { prepareRequestReview, requestReviewChanged, relatedPendingRequests } = await import(
  clientModuleUrl(new URL('../apps/web/src/request-draft.ts', import.meta.url))
);
const body = (overrides) => ({
  emergencyId: null,
  population: null,
  situation: 'Necesidad de abrigo para el caso de regresión.',
  destinationConfirmed: true,
  destinationVersion: 1,
  lines: [{ productId: 'frazada', quantity: 2 }],
  ...overrides,
});
function workspace(f, path = '/comuna/solicitudes/nueva') {
  const d = f.store.read(),
    user = d.users.find((u) => u.id === f.representative);
  return projectWorkspace(d, user, workspaceLocation(path, user), 'test');
}
function draft(overrides) {
  return {
    population: '',
    populationUnknown: true,
    situation: 'Necesidad de prueba.',
    justification: '',
    duplicateReason: '',
    emergencyId: '',
    centerId: '',
    destinationVersion: 1,
    lines: [{ productId: 'frazada', quantity: 2 }],
    ...overrides,
  };
}

test('el contrato admite personas por confirmar y detalle opcional, sin aceptar cero ni inventar valores ausentes', () => {
  for (const type of ['CREATE_REQUEST', 'AMEND_REQUEST']) {
    const input =
      type === 'CREATE_REQUEST'
        ? body()
        : {
            id: 'request-test',
            version: 1,
            reason: 'Corrección de prueba',
            population: null,
            situation: 'Situación',
            lines: body().lines,
          };
    assert.doesNotThrow(() => validateCommand(type, input));
    assert.doesNotThrow(() => validateCommand(type, { ...input, justification: '' }));
    for (const population of [undefined, 0, -1, '10', 1.5])
      assert.throws(
        () => validateCommand(type, { ...input, population }),
        (e) => e.status === 422 && Boolean(e.fields.population),
      );
    assert.throws(
      () => validateCommand(type, { ...input, situation: ' ' }),
      (e) => e.status === 422 && Boolean(e.fields.situation),
    );
  }
});

test('una solicitud sin censo confirmado completa aporte, retiro, llegada y recepción y se exporta sin un cero ficticio', async () => {
  const f = operationalFixture();
  try {
    const request = f.run(f.representative, 'CREATE_REQUEST', body()).id;
    let saved = f.store.read().requests.find((r) => r.id === request);
    assert.equal(saved.population, null);
    assert.equal(saved.justification, '');
    f.deliver(f.authorize(f.accept(request)));
    const d = f.store.read(),
      user = d.users.find((u) => u.id === f.representative),
      data = view(d, user);
    const result = data.requests.find((r) => r.id === request);
    assert.equal(result.state, 'ATENDIDA');
    assert.equal(result.balance[0].received, 2);
    assert.equal(result.population, null);
    assert.equal(result.priorityAssessment.factors.population, null);
    const report = join(f.directory, 'request.pdf');
    writeFileSync(report, await communityReport(data, result));
    const text = execFileSync('pdftotext', ['-layout', report, '-'], { encoding: 'utf8' });
    assert.match(text, /Por confirmar/);
    assert.doesNotMatch(text, /Justificaci[oó]n de urgencia/);
    saved = f.store.read().requests.find((r) => r.id === request);
    assert.equal(saved.population, null);
    assert.equal(inspectDatabase(join(f.directory, 'state.sqlite')).ok, true);
  } finally {
    f.store.close();
  }
});

test('corregir una solicitud conserva su descripción histórica y permite confirmar o retirar una estimación', () => {
  const f = operationalFixture();
  try {
    const id = f.run(
      f.representative,
      'CREATE_REQUEST',
      body({ population: 12, justification: 'Detalle histórico' }),
    ).id;
    const amend = (values) =>
      f.run(f.representative, 'AMEND_REQUEST', {
        id,
        version: f.store.read().requests.find((r) => r.id === id).version,
        population: null,
        situation: 'Conteo pendiente',
        lines: body().lines,
        reason: 'Conteo aún no confirmado',
        ...values,
      });
    amend({});
    let r = f.store.read().requests.find((r) => r.id === id);
    assert.equal(r.population, null);
    assert.equal(r.justification, 'Detalle histórico');
    assert.equal(r.revisions[0].population, 12);
    assert.equal(r.revisions[0].justification, 'Detalle histórico');
    amend({ population: 18, justification: '' });
    r = f.store.read().requests.find((r) => r.id === id);
    assert.equal(r.population, 18);
    assert.equal(r.justification, '');
    assert.equal(r.revisions[1].population, null);
    assert.throws(
      () =>
        f.run(f.representative, 'AMEND_REQUEST', {
          id,
          version: 1,
          population: 18,
          situation: 'Actualizada',
          lines: body().lines,
          reason: 'Versión antigua',
        }),
      (e) => e.status === 409,
    );
  } finally {
    f.store.close();
  }
});

test('solo el producto coincidente con saldo pendiente activa la alerta de duplicidad', () => {
  const f = operationalFixture();
  try {
    const lines = [
      { productId: 'frazada', quantity: 2 },
      { productId: 'higiene', quantity: 4 },
    ];
    const previous = f.run(f.representative, 'CREATE_REQUEST', body({ lines })).id;
    f.deliver(f.authorize(f.accept(previous)));
    const before = f.store.read();
    assert.equal(
      view(
        before,
        before.users.find((u) => u.id === f.representative),
      ).requests[0].balance.find((l) => l.productId === 'higiene').unsatisfied,
      4,
    );
    const next = f.run(f.representative, 'CREATE_REQUEST', body()).id;
    assert.deepEqual(f.store.read().requests.find((r) => r.id === next).possibleDuplicates, []);
    const snapshot = f.store.read();
    assert.throws(
      () =>
        f.run(
          f.representative,
          'CREATE_REQUEST',
          body({ lines: [{ productId: 'higiene', quantity: 1 }] }),
        ),
      (e) => e.status === 409 && Boolean(e.fields.duplicateReason),
    );
    assert.deepEqual(f.store.read(), snapshot, 'un aviso de duplicidad no escribe operaciones');
    const additional = f.run(
      f.representative,
      'CREATE_REQUEST',
      body({
        lines: [{ productId: 'higiene', quantity: 1 }],
        duplicateReason: 'Una familia adicional necesita atención.',
      }),
    ).id;
    assert.ok(
      f.store
        .read()
        .requests.find((r) => r.id === additional)
        .possibleDuplicates.includes(previous),
    );
  } finally {
    f.store.close();
  }
});

test('la población desconocida sigue siendo null y no cambia la prioridad ni el desempate por antigüedad', () => {
  const unknown = assessPriority(undefined, [
    { population: null, lines: [{ productId: 'agua', quantity: 2 }] },
  ]);
  assert.equal(unknown.factors.population, null);
  assert.equal(unknown.level, 'Alta');
  assert.equal(assessPriority(undefined, []).factors.population, null);
  assert.equal(
    assessPriority(undefined, [
      { population: null, lines: [] },
      { population: 20, lines: [] },
    ]).factors.population,
    20,
  );
  const rows = [
    { id: 'c', population: 100, priority: 'Media', createdAt: '2026-01-03' },
    { id: 'b', population: null, priority: 'Media', createdAt: '2026-01-02' },
    { id: 'a', population: 1, priority: 'Media', createdAt: '2026-01-01' },
  ];
  assert.deepEqual(
    rows.sort(compareAttention).map((r) => r.id),
    ['a', 'b', 'c'],
  );
  assert.ok(compareAttention({ ...rows[0], id: 'a' }, { ...rows[0], id: 'b' }) < 0);
});

test('la revisión congela destino y datos; un cambio de versión o comunidad exige revisar de nuevo', () => {
  const f = operationalFixture();
  try {
    const data = workspace(f),
      values = draft();
    const { review, fields } = prepareRequestReview(data, values);
    assert.deepEqual(fields, {});
    assert.equal(review.payload.population, null);
    assert.equal(review.payload.justification, '');
    assert.equal(review.payload.destinationConfirmed, true);
    assert.equal(review.payload.destinationVersion, 1);
    values.lines[0].quantity = 25;
    assert.equal(review.payload.lines[0].quantity, 2);
    assert.equal(requestReviewChanged(data, review), false);
    data.communes[0].version++;
    assert.equal(requestReviewChanged(data, review), true);
    assert.equal(review.destination.version, 1);
    assert.ok(prepareRequestReview(data, draft()).fields.centerId);
    assert.ok(prepareRequestReview(data, draft({ centerId: 'punto-inexistente' })).fields.centerId);
    assert.ok(
      prepareRequestReview(data, draft({ populationUnknown: false, population: '' })).fields
        .population,
    );
    assert.ok(prepareRequestReview(data, draft({ lines: [] })).fields.lines);
    assert.equal(
      requestReviewChanged({ ...data, user: { ...data.user, entityId: 'otra-comunidad' } }, review),
      true,
    );
    const event = f.create(),
      current = workspace(f, `/comuna/solicitudes/nueva?emergency=${event}`);
    const linked = prepareRequestReview(current, draft({ emergencyId: event })).review;
    current.emergencies.find((e) => e.id === event).state = 'FINALIZADA';
    assert.equal(linked.payload.emergencyId, null);
    assert.equal(requestReviewChanged(current, linked), false);
  } finally {
    f.store.close();
  }
});

test('el formulario recibe solo advertencias propias de duplicidad sin transferir historiales completos', () => {
  const f = operationalFixture();
  try {
    const first = f.create(),
      second = f.create({ name: 'Otro evento de regresión' });
    const request = f.request(first, 2),
      other = f.request(second, 3);
    const before = f.store.read(),
      data = workspace(f, `/comuna/solicitudes/nueva?emergency=${second}`);
    assert.deepEqual(data.requests, []);
    assert.equal(data.workspace.requestWarnings.length, 2);
    assert.deepEqual(Object.keys(data.workspace.requestWarnings[0]).sort(), [
      'balance',
      'code',
      'communeId',
      'createdAt',
      'emergencyId',
      'id',
    ]);
    assert.deepEqual(
      relatedPendingRequests(data, draft({ emergencyId: first }))
        .map((r) => r.id)
        .sort(),
      [request, other].sort(),
    );
    assert.equal(
      relatedPendingRequests(
        data,
        draft({ emergencyId: first, lines: [{ productId: 'agua', quantity: 1 }] }),
      ).length,
      0,
    );
    assert.equal(workspace(f, '/comuna/dashboard').workspace.requestWarnings, undefined);
    assert.deepEqual(f.store.read(), before);
  } finally {
    f.store.close();
  }
});

test('HTTP: personas por confirmar, destino versionado y doble envío conservan una única solicitud', async (t) => {
  const f = operationalFixture();
  const listener = createServer();
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      PUBLIC_ORIGIN: origin,
      RETO21_MODE: 'operation',
      RETO21_DATA_DIR: f.directory,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    server.kill('SIGTERM');
    f.store.close();
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Servidor de regresión no disponible')), 10000);
    server.stdout.on('data', (value) => {
      if (String(value).includes('Prototipo local:')) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    server.once('exit', (code) => {
      if (code) {
        clearTimeout(timer);
        reject(new Error(`Servidor terminó ${code}`));
      }
    });
  });
  const login = await fetch(`${origin}/api/login`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'comunidad_f1',
      accessType: 'COM',
      password: fixturePassword,
    }),
  });
  assert.equal(login.status, 200);
  const { user } = await login.json();
  const headers = {
    Origin: origin,
    Cookie: login.headers.get('set-cookie').split(';')[0],
    'Content-Type': 'application/json',
    'X-Workspace': `${user.role}:${user.entityId}`,
    'X-Emergency': 'none',
  };
  const act = async (type, payload, key = randomUUID()) => {
    const response = await fetch(`${origin}/api/action`, {
      method: 'POST',
      headers: { ...headers, 'X-Request-ID': key },
      body: JSON.stringify({ type, payload }),
    });
    return { status: response.status, data: await response.json() };
  };
  const key = randomUUID(),
    input = body(),
    first = await act('CREATE_REQUEST', input, key),
    repeated = await act('CREATE_REQUEST', input, key);
  assert.equal(first.status, 200);
  assert.equal(repeated.data.id, first.data.id);
  assert.equal(f.store.read().requests.length, 1);
  const invalid = await act('CREATE_REQUEST', body({ population: 0 }));
  assert.equal(invalid.status, 422);
  assert.ok(invalid.data.fields.population);
  const stale = await act(
    'CREATE_REQUEST',
    body({ destinationVersion: 99, lines: [{ productId: 'agua', quantity: 1 }] }),
  );
  assert.equal(stale.status, 409);
  assert.equal(f.store.read().requests.length, 1);
  const amended = await act('AMEND_REQUEST', {
    id: first.data.id,
    version: 1,
    population: null,
    situation: 'Descripción corregida',
    reason: 'Confirmación pendiente del conteo',
    lines: input.lines,
  });
  assert.equal(amended.status, 200);
  const saved = f.store.read().requests[0];
  assert.equal(saved.population, null);
  assert.equal(saved.justification, '');
  assert.equal(saved.version, 2);
});
