// Reproducible local F1 profile. Creates only temporary synthetic data.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { cpus, platform, release } from 'node:os';
import { performance } from 'node:perf_hooks';
import { emergencyFixture, fixturePassword } from '../tests/helpers/emergency-fixture.mjs';

const samples = values => ({ count: values.length, medianMs: +values.slice().sort((a,b) => a-b)[Math.floor(values.length/2)].toFixed(2), p95Ms: +values.slice().sort((a,b) => a-b)[Math.ceil(values.length*.95)-1].toFixed(2), maxMs: +Math.max(...values).toFixed(2) });
const f = emergencyFixture(), a = f.create({ name: 'Sismo sintético de medición F1' }), b = f.create({ name: 'Incendio sintético de medición F1', hazardType: 'INCENDIO' });
const socket = createServer(); await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve)); const port = socket.address().port; await new Promise(resolve => socket.close(resolve));
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ['server/index.mjs'], { env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), PUBLIC_ORIGIN: base, RETO21_MODE: 'operation', RETO21_DATA_DIR: f.directory }, stdio: ['ignore','pipe','pipe'] });
try {
  await new Promise((resolve,reject) => { const timeout = setTimeout(() => reject(new Error('Arranque de medición excedido')), 15000); child.stdout.on('data', value => { if (String(value).includes('Prototipo local:')) { clearTimeout(timeout); resolve(); } }); child.once('error', reject); child.once('exit', code => { clearTimeout(timeout); reject(new Error(`Arranque fallido: ${code}`)); }); });
  const login = async (username, accessType) => { const r = await fetch(`${base}/api/login`, { method:'POST', headers:{'Content-Type':'application/json',Origin:base}, body:JSON.stringify({username,accessType,password:fixturePassword}) }); assert.equal(r.status,200); const {user}=await r.json(); return {Cookie:r.headers.get('set-cookie').split(';')[0], Origin:base,'X-Workspace':`${user.role}:${user.entityId}`}; };
  const headers = Object.fromEntries(await Promise.all([['COM','comunidad_f1'],['ONG','ong_f1'],['BRI','brigada_f1'],['DC','coord_f1'],['ADMIN','admin_f1']].map(async ([role,name]) => [role,await login(name,role)])));
  const act = async (role,type,payload,context) => { const start=performance.now(); const r=await fetch(`${base}/api/action`,{method:'POST',headers:{...headers[role],'Content-Type':'application/json','X-Request-ID':randomUUID(),...(context?{'X-Emergency':context}:{})},body:JSON.stringify({type,payload})});const text=await r.text();assert.equal(r.status,200,text);return {elapsed:performance.now()-start,body:JSON.parse(text)}; };
  const creation=[];
  for(let i=0;i<30;i++) { const emergencyId=[a,b,null][i%3]; const r=await act('COM','CREATE_REQUEST',{emergencyId,population:1,situation:'Medición sintética F1.',justification:'Guion reproducible de rendimiento.',duplicateReason:'Solicitud independiente de ensayo.',destinationConfirmed:true,destinationVersion:1,lines:[{productId:'frazada',quantity:1}]},emergencyId??'none');creation.push(r.elapsed); }
  for(const event of [a,b,null]) { const request=f.store.read().requests.find(r=>r.emergencyId===event);f.authorize(f.accept(request.id)); }
  const paths={COM:'/comuna/solicitudes',ONG:'/ong/propuestas',BRI:'/brigada/despachos',DC:'/defensa-civil/dashboard'};
  const read=async (role,context,etag) => { const start=performance.now();const r=await fetch(`${base}/api/workspace?screen=${encodeURIComponent(`${paths[role]}?emergency=${context}`)}`,{headers:{...headers[role],...(etag?{'If-None-Match':etag}:{})}}); const body=await r.text(); assert.equal(r.status,etag?304:200); if(!etag)assert.equal(JSON.parse(body).workspace.emergencyContext,context);return {ms:performance.now()-start,bytes:Buffer.byteLength(body),etag:r.headers.get('etag'),status:r.status}; };
  const reads=[];
  for(const role of Object.keys(paths))for(const [context,label] of [[a,'evento A'],[b,'evento B'],['none','sin evento'],['active','abiertas'],['all','todos']]) { await read(role,context);const rows=[];for(let i=0;i<10;i++)rows.push(await read(role,context));reads.push({role,context:label,...samples(rows.map(r=>r.ms)),minBytes:Math.min(...rows.map(r=>r.bytes)),maxBytes:Math.max(...rows.map(r=>r.bytes))}); }
  const initial=await read('DC','active'),conditional=[]; for(let i=0;i<20;i++)conditional.push(await read('DC','active',initial.etag));
  const concurrency=await Promise.all(Array.from({length:20},(_,i)=>read(['COM','ONG','BRI','DC'][i%4],i%2?a:b)));
  const saves=[];for(let i=0;i<10;i++){const e=f.store.read().emergencies.find(e=>e.id===a);saves.push((await act('ADMIN','UPDATE_EMERGENCY',{id:a,version:e.version,...f.profile({name:e.name,description:`Corrección sintética de medición ${i}`}),reason:'Medición reproducible F1.'},a)).elapsed);}
  assert.equal(f.store.read().requests.length,30); assert.equal(f.store.read().lots[0].physical,100); assert.equal(f.store.read().lots[0].reserved,3);
  console.log(JSON.stringify({date:new Date().toISOString(),profile:'F1: 30 solicitudes, dos eventos y solicitudes sin evento; inventario compartido de 100 unidades; tres despachos autorizados',environment:{node:process.version,os:`${platform()} ${release()}`,cpu:cpus()[0].model,network:'127.0.0.1; sin limitación de CPU/red; sin navegador ni teléfono físico'},reads,requestCreationWithAutomaticMatching:samples(creation),simulationSaves:samples(saves),concurrentReads20:samples(concurrency.map(r=>r.ms)),unchangedPolls:{...samples(conditional.map(r=>r.ms)),responses304:conditional.length,bodyBytes:conditional.reduce((s,r)=>s+r.bytes,0)},limits:['No demuestra latencia de campo ni tiempo humano de respuesta.','La creación incluye matching; no mide matching aisladamente.','No existe comparación anterior equivalente para este perfil nuevo.']},null,2));
} finally { const exited=new Promise(resolve=>child.once('exit',resolve)); if(child.exitCode===null){child.kill('SIGTERM');await exited;} f.store.close(); }
