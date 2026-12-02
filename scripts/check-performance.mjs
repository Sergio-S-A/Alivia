import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { demoPassword } from '../apps/api/src/config.mjs';
import { createSeed } from '../apps/api/src/seed.mjs';
import { execute, validateState } from '../apps/api/src/model.mjs';

const fixture = createSeed(),
  com = fixture.users.find((u) => u.entityId === 'catacaos'),
  ong = fixture.users.find((u) => u.entityId === 'ong-amanecer');
const stockInput = {
  productId: 'kit-alimentario',
  quantity: 1,
  warehouseId: 'acopio-amanecer',
  expiry: '2027-08-28',
  cap: null,
};
const duplicateReason = 'Necesidad independiente del ensayo de rendimiento.';
const requestInput = {
  population: 8,
  situation: 'Caso simulado de rendimiento',
  justification: 'Validación RNF-06',
  duplicateReason,
  lines: [
    { productId: 'kit-alimentario', quantity: 2 },
    { productId: 'agua', quantity: 1 },
    { productId: 'frazada', quantity: 1 },
  ],
};
for (let i = 0; i < 100; i++) execute(fixture, ong, 'ADD_STOCK', stockInput);
while (fixture.requests.length < 30) execute(fixture, com, 'CREATE_REQUEST', requestInput);
validateState(fixture);
const dir = mkdtempSync(join(tmpdir(), 'reto21-performance-')),
  port = 5400 + Math.floor(Math.random() * 400),
  base = `http://127.0.0.1:${port}`;
writeFileSync(join(dir, 'state.json'), JSON.stringify(fixture));
const child = spawn(process.execPath, ['apps/api/src/index.mjs'], {
  cwd: resolve('.'),
  env: {
    ...process.env,
    PORT: String(port),
    RETO21_DATA_DIR: dir,
    RETO21_MODE: 'demo',
    NODE_ENV: 'test',
    PUBLIC_ORIGIN: base,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const rows = [];
async function times(label, operation, thresholdMs) {
  const values = [];
  for (let i = 0; i < 20; i++) {
    const start = performance.now();
    await operation();
    values.push(performance.now() - start);
  }
  const sorted = [...values].sort((a, b) => a - b),
    p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
  rows.push({
    operation: label,
    repetitions: 20,
    samplesMs: values,
    p95Ms: p95,
    maxMs: sorted.at(-1),
    thresholdMs,
    passed: p95 <= thresholdMs,
  });
}
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Servidor no disponible')), 15000);
    child.stdout.on('data', (v) => {
      if (String(v).includes('Prototipo local:')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code) {
        clearTimeout(timer);
        reject(new Error('Fallo de arranque'));
      }
    });
  });
  async function login(user) {
    const response = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: demoPassword }),
    });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  const cookieCom = await login(com),
    cookieOng = await login(ong);
  async function command(cookie, type, payload) {
    const response = await fetch(`${base}/api/action`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Request-ID': randomUUID() },
      body: JSON.stringify({ type, payload }),
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  for (const role of ['COM', 'ONG', 'BRI']) {
    const cookie = await login(fixture.users.find((u) => u.role === role));
    await times(
      `Lectura de estado ${role}`,
      async () => {
        const response = await fetch(`${base}/api/state`, { headers: { Cookie: cookie } });
        assert.equal(response.status, 200);
        await response.json();
      },
      3000,
    );
  }
  await times(
    'Ingreso de inventario (API + disco)',
    () => command(cookieOng, 'ADD_STOCK', stockInput),
    3000,
  );
  await times(
    'Presentación de solicitud (API + disco)',
    () =>
      command(cookieCom, 'CREATE_REQUEST', {
        population: 4,
        situation: 'Validación de guardado',
        justification: 'Escenario ficticio',
        duplicateReason,
        lines: [{ productId: 'kit-alimentario', quantity: 1 }],
      }),
    3000,
  );
  await times(
    'Matching incluido en ingreso (modelo, corte fijo clonado)',
    () => {
      const d = structuredClone(fixture);
      execute(
        d,
        d.users.find((u) => u.id === ong.id),
        'ADD_STOCK',
        stockInput,
      );
      validateState(d);
    },
    5000,
  );
  const report = {
    checkedAt: new Date().toISOString(),
    environment: {
      node: process.version,
      cpu: cpus()[0].model,
      deployment:
        'Proceso Node único; SQLite WAL en disco local; medición secuencial HTTP loopback',
    },
    fixture: {
      communes: fixture.communes.length,
      ngos: fixture.ngos.length,
      brigades: fixture.brigades.length,
      requests: fixture.requests.length,
      maxLines: Math.max(...fixture.requests.map((r) => r.lines.length)),
      inventoryMovements: fixture.audit.filter((a) => a.type.includes('INVENTARIO')).length,
    },
    rows,
    allPassed: rows.every((r) => r.passed),
    scope:
      'Lecturas por rol, ingresos, solicitudes. No es una prueba de carga concurrente, disponibilidad pública ni latencia de teselas.',
  };
  const reportPath = join(dir, 'rnf-06.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify(
      {
        fixture: report.fixture,
        results: rows.map(({ operation, p95Ms, passed }) => ({
          operation,
          p95Ms: Math.round(p95Ms),
          passed,
        })),
      },
      null,
      2,
    ),
  );
  console.log(`Informe completo: ${reportPath}`);
  assert.equal(report.allPassed, true);
} finally {
  if (child.exitCode === null) {
    const done = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await done;
  }
}
