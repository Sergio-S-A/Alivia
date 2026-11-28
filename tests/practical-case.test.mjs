import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';import {gunzipSync} from 'node:zlib';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {openStore} from '../server/database.mjs';import {cleanUsernameState} from '../server/clean-start.mjs';import {activateAdministrator} from '../server/communities.mjs';import {validateState} from '../server/model.mjs';
import {populatePracticalCase,exercisePracticalCase,caseGeography} from '../scripts/practical-case.mjs';
test('caso práctico usa puntos censales originales, sin población actual ni instalaciones acreditadas inventadas',()=>{
 const census=JSON.parse(gunzipSync(readFileSync(new URL('../docs/geography/territory/inei-2017/page-00000.json.gz',import.meta.url)))).features;
 for(const p of caseGeography.places){const f=census.find(f=>f.attributes.codccpp===p.censusCode);assert.ok(f);assert.deepEqual(p.position,[f.geometry.y,f.geometry.x]);assert.equal(p.currentPopulationVerified,false);assert.equal(p.kind,'PUNTO_CENSAL');}
});
test('inicio del caso conserva cinco actores, delegación, lugares y saldos; demostración opera con comandos',()=>{
 const directory=mkdtempSync(join(tmpdir(),'alivia-case-')), {state,token}=cleanUsernameState('super_admin',{trainingWorkspace:true});
 writeFileSync(join(directory,'state.json'),JSON.stringify(state));const store=openStore(directory);
 try{
  store.enroll(d=>activateAdministrator(d,{token,name:'Administración',password:'Clave-de-prueba-para-el-caso!'}));
  const actors=populatePracticalCase(store,'Clave-de-prueba-para-el-caso!'), before=store.read();
  assert.equal(before.users.length,12);assert.equal(before.communes.length,3);assert.equal(before.centers.length,3);assert.equal(before.ngos.length,2);assert.equal(before.brigades.length,2);assert.equal(before.requests.length,0);assert.equal(before.emergencies.length,0);
  assert.ok(before.communes.every(c=>c.population===null&&c.administrativeArea.pointWithinReference));
  assert.ok(before.users.every(u=>!/F1|ensayo|UX/.test(u.name)));assert.ok(before.ngoMemberships.some(m=>m.role==='MEMBER'&&m.permissions.join()==='inventory'));
  const caseResult=exercisePracticalCase(store,actors), after=store.read();validateState(after);
  assert.equal(after.emergencies.length,1);assert.equal(after.emergencies[0].registrationVersion,3);assert.equal(after.requests.length,3);assert.equal(after.dispatches.length,2);assert.equal(after.receipts.length,1);
  const receipt=after.receipts[0];assert.equal(receipt.final,true);assert.equal(receipt.state,'CONFORME');assert.equal(receipt.dispatchId,caseResult.fulfilledDispatch);assert.equal(receipt.lines.find(l=>l.productId==='agua').conforming,12);assert.equal(receipt.lines.find(l=>l.productId==='kit-alimentario').conforming,10);
  assert.equal(after.requests.find(r=>r.id===caseResult.fulfilledRequest).destination.kind,'CENTER');
  assert.equal(after.dispatches.find(d=>d.id===caseResult.pickupDispatch).withdrawnAt,undefined);
  assert.ok(after.audit.some(a=>a.type==='RECEPCION_CONFORME'));assert.throws(()=>populatePracticalCase(store,'Otra-clave-de-prueba!'),/recién reiniciada/);
 }finally{store.close();}
});
