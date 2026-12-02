import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { preparePublicDemo } from '../apps/api/src/public-demo.mjs';

async function unusedPort() {
  const socket = createServer();
  await new Promise((done, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', done);
  });
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  return port;
}

function summarize(label, samples, errors, p95ThresholdMs) {
  const sorted = [...samples].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
  const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
  const max = sorted.at(-1) ?? 0;
  return {
    label,
    total: samples.length,
    errors,
    p50Ms: Math.round(p50 * 10) / 10,
    p95Ms: Math.round(p95 * 10) / 10,
    maxMs: Math.round(max * 10) / 10,
    thresholdMs: p95ThresholdMs,
    passed: errors === 0 && p95 <= p95ThresholdMs,
  };
}

async function runPool(total, concurrency, task) {
  const samples = [];
  let errors = 0;
  let next = 0;
  async function worker() {
    while (true) {
      const index = next++;
      if (index >= total) return;
      const start = performance.now();
      try {
        await task(index);
      } catch {
        errors++;
      } finally {
        samples.push(performance.now() - start);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { samples, errors };
}

const dir = join(mkdtempSync(join(tmpdir(), 'alivia-load-')), 'data');
preparePublicDemo(dir);
const port = await unusedPort();
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ['apps/api/src/index.mjs'], {
  cwd: resolve('.'),
  env: {
    ...process.env,
    NODE_ENV: 'production',
    RETO21_MODE: 'operation',
    RETO21_PUBLIC_DEMO: 'true',
    TRUST_PROXY: 'true',
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_ORIGIN: base,
    RETO21_DATA_DIR: dir,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

try {
  await new Promise((done, reject) => {
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => reject(new Error(`Timeout al arrancar: ${stderr}`)), 15000);
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('Prototipo local:')) {
        clearTimeout(timer);
        done();
      }
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Salida inesperada (${code}): ${stderr}`));
    });
  });

  const rows = [];

  // 1. 1,200 lecturas públicas concurrentes (concurrencia 100)
  const initialSummary = await (await fetch(`${base}/api/public/summary`)).json();
  const samplePublicCode = initialSummary.recentCases[0].code;
  const publicEndpoints = [
    { path: '/api/health', method: 'GET' },
    { path: '/api/health', method: 'HEAD' },
    { path: '/api/public-status', method: 'GET' },
    { path: '/api/public/summary', method: 'GET' },
    { path: '/api/public/cases?page=1&pageSize=12', method: 'GET' },
    { path: '/api/public/transactions?page=1&pageSize=20', method: 'GET' },
    { path: `/api/public/track/${encodeURIComponent(samplePublicCode)}`, method: 'GET' },
    { path: '/api/territory/departments', method: 'GET' },
  ];
  const pub = await runPool(1200, 100, async (i) => {
    const ep = publicEndpoints[i % publicEndpoints.length];
    const res = await fetch(base + ep.path, {
      method: ep.method,
      headers: { 'CF-Connecting-IP': `198.51.100.${(i % 200) + 1}` },
    });
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    await res.arrayBuffer();
  });
  rows.push(summarize('1,200 lecturas públicas (c=100)', pub.samples, pub.errors, 300));

  // 2. 40 logins concurrentes desde 40 IPs distintas (scrypt asíncrono + aislamiento por IP)
  const accounts = [
    { accessType: 'COM', username: 'jose.ramos', screen: '/comuna/dashboard' },
    { accessType: 'ONG', username: 'pablo.rivas', screen: '/ong/dashboard' },
    { accessType: 'BRI', username: 'diego.salazar', screen: '/brigada/dashboard' },
  ];
  const cookiesByRole = new Map();
  const logins = await runPool(40, 20, async (i) => {
    const acc = accounts[i % accounts.length];
    const res = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: base,
        'CF-Connecting-IP': `203.0.113.${i + 1}`,
      },
      body: JSON.stringify({ accessType: acc.accessType, username: acc.username, password: '123' }),
    });
    if (res.status !== 200) throw new Error(`Login HTTP ${res.status}`);
    const cookie = res.headers.get('set-cookie')?.split(';')[0];
    if (!cookie) throw new Error('Sin cookie');
    cookiesByRole.set(acc.accessType, cookie);
    await res.json();
  });
  rows.push(
    summarize('40 logins concurrentes multi-IP (c=20)', logins.samples, logins.errors, 1500),
  );

  // 3. 600 lecturas autenticadas de workspace concurrentes (concurrencia 60)
  const workspaces = await runPool(600, 60, async (i) => {
    const acc = accounts[i % accounts.length];
    const res = await fetch(`${base}/api/workspace?screen=${encodeURIComponent(acc.screen)}`, {
      headers: { Cookie: cookiesByRole.get(acc.accessType) },
    });
    if (res.status !== 200) throw new Error(`Workspace HTTP ${res.status}`);
    await res.arrayBuffer();
  });
  rows.push(
    summarize(
      '600 lecturas workspace autenticadas (c=60)',
      workspaces.samples,
      workspaces.errors,
      300,
    ),
  );

  // 4. 60 escrituras concurrentes (ADD_STOCK con X-Request-ID únicos, concurrencia 12)
  const ongCookie = cookiesByRole.get('ONG');
  const ongWorkspace = await (
    await fetch(`${base}/api/workspace?screen=%2Fong%2Finventario`, {
      headers: { Cookie: ongCookie },
    })
  ).json();
  const warehouseId = ongWorkspace.warehouses[0].id;
  const writes = await runPool(60, 12, async () => {
    const res = await fetch(`${base}/api/action`, {
      method: 'POST',
      headers: {
        Cookie: ongCookie,
        Origin: base,
        'Content-Type': 'application/json',
        'X-Request-ID': randomUUID(),
      },
      body: JSON.stringify({
        type: 'ADD_STOCK',
        payload: { productId: 'frazada', quantity: 5, warehouseId, expiry: null, cap: null },
      }),
    });
    if (res.status !== 200) throw new Error(`Write HTTP ${res.status}`);
    await res.json();
  });
  rows.push(
    summarize('60 escrituras concurrentes ADD_STOCK (c=12)', writes.samples, writes.errors, 300),
  );

  const report = {
    checkedAt: new Date().toISOString(),
    node: process.version,
    cpu: cpus()[0]?.model ?? 'unknown',
    allPassed: rows.every((r) => r.passed),
    results: rows,
  };
  console.log(JSON.stringify(report, null, 2));
  assert.equal(
    report.allPassed,
    true,
    'Una o más pruebas de carga superaron el umbral o devolvieron errores.',
  );
} finally {
  if (child.exitCode === null) {
    const done = new Promise((r) => child.once('exit', r));
    child.kill('SIGTERM');
    await done;
  }
}
