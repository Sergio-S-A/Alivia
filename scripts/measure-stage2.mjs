import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { createSeed } from '../server/seed.mjs';
import { execute, validateState } from '../server/model.mjs';
import { floodInBounds } from '../server/territory.mjs';

const measuredAt = new Date().toISOString();
const [phase, fixturePath, outputPath] = process.argv.slice(2);
if (!['baseline', 'optimized'].includes(phase) || !fixturePath || !outputPath) throw new Error('Uso: node scripts/measure-stage2.mjs baseline|optimized FIXTURE.json REPORTE.json');
if (existsSync(outputPath)) throw new Error('El reporte ya existe; usa un nombre nuevo para conservar mediciones.');
const stockInput = { productId: 'kit-alimentario', quantity: 1, warehouseId: 'acopio-amanecer', expiry: '2035-08-28' };
const requestInput = { population: 8, situation: 'Caso sintético de rendimiento', justification: 'Medición aislada', duplicateReason: 'Necesidad adicional independiente en conjunto sintético', lines: [{ productId: 'kit-alimentario', quantity: 2 }, { productId: 'agua', quantity: 1 }, { productId: 'frazada', quantity: 1 }] };
if (!existsSync(fixturePath)) {
  const fixture = createSeed(), ong = fixture.users.find(u => u.entityId === 'ong-amanecer'), com = fixture.users.find(u => u.entityId === 'catacaos');
  for (let i = 0; i < 100; i++) execute(fixture, ong, 'ADD_STOCK', stockInput);
  while (fixture.requests.length < 30) execute(fixture, com, 'CREATE_REQUEST', requestInput);
  validateState(fixture); writeFileSync(fixturePath, JSON.stringify(fixture), { flag: 'wx', mode: 0o600 });
}
const fixtureBytes = readFileSync(fixturePath), fixture = JSON.parse(fixtureBytes);
const businessClock = Date.parse(fixture.audit.at(-1).at) + 1000;
process.env.ALIVIA_BENCHMARK_NOW = String(businessClock);
await import('./benchmark-clock.mjs');
const dir = mkdtempSync(join(tmpdir(), 'alivia-stage2-measure-'));
writeFileSync(join(dir, 'state.json'), fixtureBytes, { mode: 0o600 });
const portProbe = createServer(); await new Promise(r => portProbe.listen(0, '127.0.0.1', r));
const port = portProbe.address().port; await new Promise(r => portProbe.close(r));
const base = `http://127.0.0.1:${port}`, rows = [];
const started = performance.now();
const child = spawn(process.execPath, ['--import', new URL('./benchmark-clock.mjs', import.meta.url).href, 'server/index.mjs'], { cwd: resolve('.'), env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', RETO21_DATA_DIR: dir, RETO21_MODE: 'demo', NODE_ENV: 'test', PUBLIC_ORIGIN: base }, stdio: ['ignore', 'pipe', 'pipe'] });
const percentile = values => [...values].sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1];
async function samples(name, fn, count = 20, thresholdMs = 3000) {
  const timings = [], bytes = [], statuses = {};
  for (let i = 0; i < count; i++) {
    const start = performance.now(), result = await fn(i); timings.push(performance.now() - start);
    if (result) { bytes.push(result.bytes); statuses[result.status] = (statuses[result.status] ?? 0) + 1; }
  }
  const row = { name, samples: count, firstMs: timings[0], p95Ms: percentile(timings), maxMs: Math.max(...timings), bytesPerResponse: bytes[0] ?? null, totalBytes: bytes.reduce((a, b) => a + b, 0), statuses, thresholdMs, passed: percentile(timings) <= thresholdMs };
  rows.push(row); return row;
}
try {
  await new Promise((yes, no) => { const timer = setTimeout(() => no(new Error('Arranque excedido')), 15000); child.stdout.on('data', value => { if (String(value).includes('Prototipo local:')) { clearTimeout(timer); yes(); } }); child.once('error', no); child.once('exit', code => { clearTimeout(timer); if (code) no(new Error(`Servidor terminó ${code}`)); }); });
  const startupMs = performance.now() - started, cookies = {}, etags = {}, prefixes = { COM: 'comuna', ONG: 'ong', BRI: 'brigada', DC: 'defensa-civil' };
  for (const role of Object.keys(prefixes)) {
    const user = fixture.users.find(u => u.role === role);
    const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email, password: 'Demo2026!' }) });
    assert.equal(r.status, 200); cookies[role] = r.headers.get('set-cookie').split(';')[0];
  }
  const endpoint = role => phase === 'baseline' ? '/api/state' : `/api/workspace?screen=${encodeURIComponent(`/${prefixes[role]}/dashboard`)}`;
  async function read(role, conditional = false, encoding = 'identity') {
    const response = await fetch(base + endpoint(role), { headers: { Cookie: cookies[role], 'Accept-Encoding': encoding, ...(conditional && etags[role] ? { 'If-None-Match': etags[role] } : {}) } });
    assert.ok([200, 304].includes(response.status), `lectura ${role}: ${response.status}`);
    etags[role] = response.headers.get('etag');
    const body = await response.arrayBuffer();
    return { bytes: Number(response.headers.get('content-length') ?? body.byteLength), status: response.status };
  }
  for (const role of Object.keys(prefixes)) {
    await samples(`read-${role}`, () => read(role));
    await samples(`poll-${role}`, () => read(role, true));
    await samples(`compressed-${role}`, () => read(role, false, 'gzip'), 5);
  }
  const concurrent = await Promise.all(Array.from({ length: 20 }, async (_, i) => { const start = performance.now(); await read(Object.keys(prefixes)[i % 4]); return performance.now() - start; }));
  rows.push({ name: '20-concurrent-reads', samples: 20, p95Ms: percentile(concurrent), maxMs: Math.max(...concurrent), passed: percentile(concurrent) <= 3000 });
  async function command(role, type, payload) {
    const response = await fetch(`${base}/api/action`, { method: 'POST', headers: { Cookie: cookies[role], 'Content-Type': 'application/json', 'X-Request-ID': randomUUID() }, body: JSON.stringify({ type, payload }) });
    assert.equal(response.status, 200, await response.clone().text()); await response.json();
  }
  await samples('stock-write-and-matching', () => command('ONG', 'ADD_STOCK', stockInput));
  await samples('request-write-and-matching', () => command('COM', 'CREATE_REQUEST', requestInput));
  const concurrentWrites = await Promise.all(Array.from({ length: 10 }, async () => { const start = performance.now(); await command('ONG', 'ADD_STOCK', stockInput); return performance.now() - start; }));
  rows.push({ name: '10-concurrent-stock-writes', samples: 10, p95Ms: percentile(concurrentWrites), maxMs: Math.max(...concurrentWrites), passed: percentile(concurrentWrites) <= 3000 });
  await samples('matching-domain', () => { const state = structuredClone(fixture); execute(state, state.users.find(u => u.role === 'ONG'), 'ADD_STOCK', stockInput); validateState(state); }, 20, 5000);
  const floodIndex = JSON.parse(readFileSync('server/data/flood-2017/index.json', 'utf8'));
  const [w, s, e, n] = floodIndex[Math.floor(floodIndex.length / 2)].bbox;
  const mapBounds = [w - .005, s - .005, e + .005, n + .005];
  const mapRow = await samples('flood-query-same-viewport', () => { const result = floodInBounds(mapBounds); return { bytes: Buffer.byteLength(JSON.stringify(result)), status: 200 }; });
  mapRow.bounds = mapBounds; mapRow.features = floodInBounds(mapBounds).features.length;
  const floodUrl = `${base}/api/geography/flood-2017?bbox=${mapBounds.join(',')}`;
  let floodTag;
  await samples('flood-http-gzip-repeat', async () => {
    const response = await fetch(floodUrl, { headers: { Cookie: cookies.DC, 'Accept-Encoding': 'gzip' } });
    assert.equal(response.status, 200); floodTag = response.headers.get('etag');
    const body = await response.arrayBuffer(); return { bytes: Number(response.headers.get('content-length') ?? body.byteLength), status: response.status };
  });
  await samples('flood-http-conditional', async () => {
    const response = await fetch(floodUrl, { headers: { Cookie: cookies.DC, 'Accept-Encoding': 'gzip', ...(floodTag ? { 'If-None-Match': floodTag } : {}) } });
    const body = await response.arrayBuffer(); assert.ok([200,304].includes(response.status));
    return { bytes: Number(response.headers.get('content-length') ?? body.byteLength), status: response.status };
  });
  const assets = existsSync('dist/assets') ? readdirSync('dist/assets').filter(f => /\.(js|css)$/.test(f)).map(file => ({ file, bytes: statSync(join('dist/assets', file)).size })) : [];
  const report = { phase, measuredAt, businessClock: new Date().toISOString(), revision: process.env.ALIVIA_BENCHMARK_REVISION || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), environment: { node: process.version, cpu: cpus()[0].model, network: 'HTTP loopback; no mobile radio throttling' }, fixture: { sha256: createHash('sha256').update(fixtureBytes).digest('hex'), requests: fixture.requests.length, inventoryMovements: fixture.audit.filter(a => a.type.includes('INVENTARIO')).length, communes: fixture.communes.length, ngos: fixture.ngos.length }, startupMs, rows, assets, allPassed: rows.every(r => r.passed), limits: 'Synthetic local scenario. Body bytes exclude headers. Map query measures server filtering/serialization, not GPU frames or external tiles. Matching measure includes a clone and domain validation. No production SLA.' };
  mkdirSync(dirname(resolve(outputPath)), { recursive: true }); writeFileSync(outputPath, JSON.stringify(report, null, 2), { flag: 'wx' });
  console.log(JSON.stringify({ phase, fixture: report.fixture, startupMs, rows }, null, 2));
} finally { if (child.exitCode === null) { const exited = new Promise(r => child.once('exit', r)); child.kill('SIGTERM'); await exited; } }
