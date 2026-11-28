import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { emergencyFixture, fixturePassword } from '../tests/helpers/emergency-fixture.mjs';
import { openStore } from '../server/database.mjs';

const actors = {
  COM: { username: 'comunidad_f1', screen: '/comuna/solicitudes' },
  ONG: { username: 'ong_f1', screen: '/ong/dashboard' },
  BRI: { username: 'brigada_f1', screen: '/brigada/despachos' },
  DC: { username: 'coord_f1', screen: '/defensa-civil/dashboard' },
  ADMIN: { username: 'admin_f1', screen: '/admin/dashboard' },
};
const roleMix = ['COM', 'COM', 'COM', 'ONG', 'ONG', 'BRI', 'BRI', 'DC', 'DC', 'ADMIN'];
const periodMs = 15_000;
const stock = warehouseId => ({ warehouseId, productId: 'frazada', quantity: 1 });
const request = {
  emergencyId: null, population: 8, situation: 'Necesidad de prueba de carga.',
  justification: 'Caso independiente sintético.', duplicateReason: 'Operación separada de ensayo.',
  destinationConfirmed: true, destinationVersion: 1, lines: [{ productId: 'frazada', quantity: 1 }],
};

async function createFixture(path) {
  const fixture = emergencyFixture();
  try {
    const a = fixture.create({ name: 'Sismo de prueba de carga' });
    const b = fixture.create({ name: 'Incendio de prueba de carga', hazardType: 'INCENDIO' });
    const delivered = fixture.authorize(fixture.accept(fixture.request(a, 1)));
    fixture.deliver(delivered);
    // Single transaction for fixture construction. Load itself uses individual HTTP commands.
    const { execute } = await import('../server/model.mjs');
    fixture.store.update(state => {
      const ngo = state.users.find(user => user.id === fixture.ngo);
      const community = state.users.find(user => user.id === fixture.representative);
      for (let i = 0; i < 450; i++) execute(state, ngo, 'ADD_STOCK', stock(fixture.warehouseId));
      for (let i = 1; i < 150; i++) execute(state, community, 'CREATE_REQUEST', {
        ...request, emergencyId: [null, a, b][i % 3],
      });
    });
    const state = fixture.store.read();
    const metadata = {
      warehouseId: fixture.warehouseId, reportDispatchId: delivered,
      requests: state.requests.length, lots: state.lots.length, proposals: state.proposals.length,
      accounts: state.users.length, initialAudit: state.audit.length, emergencyCount: state.emergencies.length,
    };
    await fixture.store.backup(path);
    writeFileSync(path + '.json', JSON.stringify(metadata, null, 2), { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify(metadata));
  } finally { fixture.store.close(); }
}

const memory = child => {
  const value = readFileSync(`/proc/${child.pid}/status`, 'utf8');
  return Number(value.match(/^VmRSS:\s+(\d+)/m)[1]) * 1024;
};
const cpuTicks = child => {
  const fields = readFileSync(`/proc/${child.pid}/stat`, 'utf8').split(') ')[1].split(' ');
  return Number(fields[11]) + Number(fields[12]);
};
const disk = directory => ['state.sqlite', 'state.sqlite-wal', 'state.sqlite-shm'].map(name => {
  try { return statSync(join(directory, name)).size; } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return 0;
  }
}).reduce((sum, bytes) => sum + bytes, 0);
const round = value => Math.round(value * 100) / 100;
const summary = samples => {
  const sorted = samples.map(sample => sample.ms).sort((a, b) => a - b);
  const percentile = p => sorted.length ? round(sorted[Math.ceil(sorted.length * p) - 1]) : null;
  const status = {};
  for (const sample of samples) status[sample.status] = (status[sample.status] ?? 0) + 1;
  return { count: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95),
    p99Ms: percentile(0.99), bytes: samples.reduce((sum, sample) => sum + sample.bytes, 0), status };
};

async function measure(path, metadata, users, seconds) {
  const directory = mkdtempSync(join(tmpdir(), 'alivia-load-'));
  copyFileSync(path, join(directory, 'state.sqlite'));
  const listener = createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const serverEnv = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG,
    RETO21_MODE: 'operation', NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port),
    PUBLIC_ORIGIN: base, RETO21_DATA_DIR: directory };
  const core = process.env.ALIVIA_LOAD_CORE;
  const executable = core ? 'taskset' : process.execPath;
  const args = core ? ['-c', core, process.execPath, 'server/index.mjs'] : ['server/index.mjs'];
  const start = performance.now();
  const child = spawn(executable, args, { env: serverEnv, stdio: ['ignore', 'ignore', 'inherit'] });
  const exited = once(child, 'exit');
  try {
    await waitReady(base, child);
    const startupMs = round(performance.now() - start), initialRss = memory(child);
    const headersByRole = {};
    // Authenticate ordinary accounts once. VUs emulate active browser schedules and
    // intentionally share these real sessions. Login stress is a separate measurement.
    for (const [role, { username }] of Object.entries(actors)) {
      const response = await fetch(base + '/api/login', {
        method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, accessType: role, password: fixturePassword }),
      });
      assert.equal(response.status, 200, role);
      const { user } = await response.json();
      headersByRole[role] = { Cookie: response.headers.get('set-cookie').split(';')[0],
        Origin: base, 'X-Workspace': `${user.role}:${user.entityId}` };
    }
    const reads = [], writes = [], groups = new Map();
    const before = disk(directory), ticks = cpuTicks(child);
    let rssPeak = memory(child), active = 0, maxInFlight = 0, missed = 0;
    const meter = setInterval(() => { rssPeak = Math.max(rssPeak, memory(child)); }, 500);
    const started = performance.now(), end = started + seconds * 1000;
    async function send(endpoint, group, headers, command, key) {
      active++; maxInFlight = Math.max(maxInFlight, active);
      const start = performance.now();
      let status = 0, bytes = 0, etag = null;
      try {
        const response = await fetch(base + endpoint, { headers: { ...headers, 'Accept-Encoding': 'gzip',
          ...(command ? { 'Content-Type': 'application/json', 'X-Request-ID': key,
            ...(command.type === 'CREATE_REQUEST' ? { 'X-Emergency': 'none' } : {}) } : {}) },
          ...(command ? { method: 'POST', body: JSON.stringify(command) } : {}), signal: AbortSignal.timeout(10_000) });
        status = response.status;
        etag = response.headers.get('etag');
        const body = await response.arrayBuffer();
        bytes = Number(response.headers.get('content-length') ?? body.byteLength);
      } catch { status = 0; }
      finally { active--; }
      const result = { ms: performance.now() - start, status, bytes };
      (command ? writes : reads).push(result);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(result);
      return { status, etag };
    }
    try {
      await Promise.all(Array.from({ length: users }, async (_, i) => {
        const role = roleMix[i % roleMix.length], headers = headersByRole[role];
        const screen = actors[role].screen;
        let etag;
        for (let due = started + periodMs * i / users, turn = 0; due < end; due += periodMs, turn++) {
          const wait = due - performance.now();
          if (wait > 0) await delay(wait);
          if (performance.now() >= end) { missed++; continue; }
          const serial = i + turn * users;
          if ((role === 'COM' || role === 'ONG') && (i + turn) % 7 === 0) {
            const writing = role === 'COM' ? { type: 'CREATE_REQUEST', payload: request }
              : { type: 'ADD_STOCK', payload: stock(metadata.warehouseId) };
            await send('/api/action', writing.type, headers, writing, randomUUID());
          } else if (serial % 47 === 0) {
            await send('/api/public-status', 'public-status', {});
          } else if (serial % 67 === 0) {
            await send('/api/health', 'health', {});
          } else if (role === 'DC' && (i + turn) % 19 === 0) {
            await send(`/api/defensa/reports/receipt/${metadata.reportDispatchId}.pdf`, 'report-pdf', headers);
          } else {
            const result = await send(`/api/workspace?screen=${encodeURIComponent(screen)}`, 'workspace', {
              ...headers, ...(etag ? { 'If-None-Match': etag } : {}),
            });
            etag = result.etag ?? etag;
          }
        }
      }));
    } finally { clearInterval(meter); }
    const wall = (performance.now() - started) / 1000;
    rssPeak = Math.max(rssPeak, memory(child));
    const ticksPerSecond = Number(execFileSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }));
    const cpu = (cpuTicks(child) - ticks) / ticksPerSecond;
    const bytesAfter = disk(directory);
    const expected = reads.filter(row => row.status === 200 || row.status === 304).length +
      writes.filter(row => row.status === 200).length;
    const attempted = reads.length + writes.length;
    const total5xx = [...reads, ...writes].filter(row => row.status >= 500).length;
    const report = { users, authenticatedSessions: Object.keys(headersByRole).length, seconds, wallSeconds: round(wall), startupMs,
      requestedRps: round(users / (periodMs / 1000)), completedRps: round(attempted / wall), maxInFlight, missed,
      read: summary(reads), write: summary(writes), endpoints: Object.fromEntries([...groups].map(([name, rows]) => [name, summary(rows)])),
      total5xx, unexpected: attempted - expected, rssInitialBytes: initialRss, rssPeakBytes: rssPeak,
      cpuSeconds: round(cpu), cpuPercentOfOneCore: round(100 * cpu / wall), diskInitialBytes: before, diskPeakSampleBytes: bytesAfter };
    child.kill('SIGTERM');
    await exited;
    const persisted = openStore(directory, { allowCreate: false });
    try {
      const state = persisted.read();
      const successfulRequests = report.endpoints.CREATE_REQUEST?.status[200] ?? 0;
      const successfulStock = report.endpoints.ADD_STOCK?.status[200] ?? 0;
      report.integrity = persisted.integrity();
      report.requestsAdded = state.requests.length - metadata.requests;
      report.inventoryRowsAdded = state.lots.length - metadata.lots;
      report.reconciliation = report.requestsAdded === successfulRequests && report.inventoryRowsAdded === successfulStock;
    } finally { persisted.close(); }
    return report;
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await exited;
    }
  }
}

async function waitReady(base, child) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) break;
    if ((await fetch(base + '/api/health').catch(() => null))?.ok) return;
    await delay(100);
  }
  throw new Error('El servidor de carga no inició en loopback.');
}

const [operation, fixture, reportPath, durationArg = '60', levelsArg = '100,500,1000'] = process.argv.slice(2);
if (operation === 'prepare' && fixture) await createFixture(fixture);
else if (operation === 'run' && fixture && reportPath) {
  const seconds = Number(durationArg), levels = levelsArg.split(',').map(Number);
  assert.ok(Number.isSafeInteger(seconds) && seconds >= 15 && seconds <= 1800);
  assert.ok(levels.every(value => Number.isSafeInteger(value) && value >= 1 && value <= 5000));
  const metadata = JSON.parse(readFileSync(fixture + '.json', 'utf8'));
  const report = { fixture: metadata, node: process.version, cpu: cpus()[0].model,
    cpuAffinity: process.env.ALIVIA_LOAD_CORE ?? 'host', pollSeconds: periodMs / 1000,
    profiles: [] };
  for (const users of levels) {
    const profile = await measure(fixture, metadata, users, seconds);
    report.profiles.push(profile);
    console.log(JSON.stringify(profile));
  }
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
} else {
  throw new Error('Uso: node scripts/measure-pilot-load.mjs prepare BASE.sqlite | run BASE.sqlite REPORTE.json [SEGUNDOS] [USUARIOS]');
}
