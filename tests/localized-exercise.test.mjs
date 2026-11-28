import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {emergencyFixture} from './helpers/emergency-fixture.mjs';
import {emergencyIncludesCommunity} from '../server/emergency-access.mjs';
import {validateState} from '../server/model.mjs';
import {administrativeMetadata} from '../server/administrative-territory.mjs';
import {prepareReset,applyReset} from '../server/reset-operation.mjs';
import {openStore} from '../server/database.mjs';
import {clientModuleUrl} from './helpers/client-module.mjs';
const {exerciseScope}=await import(clientModuleUrl(new URL('../src/exercise-input.ts',import.meta.url)));
const district=code=>({level:'DISTRICT',countryCode:'PE',departmentCode:'20',provinceCode:'2001',districtCode:code,catalogVersion:administrativeMetadata.version});
function secondCommunity(f){
 const user=f.person('representante_segundo','COM','Otra persona');
 const {level,...area}=district('200107');
 const admission=f.run(user,'SUBMIT_COMMUNITY',{name:'Chato Chico',zone:'',population:null,administrativeArea:area,position:[-5.36711336999997,-80.66517925999995],reference:'Chato Chico, punto censal INEI2017',locationConfirmed:true});
 const id=f.run(f.admin,'REVIEW_ADMISSION',{id:admission.id,approve:true}).id;
 return {id,user};
}
test('ejercicio localizado exige punto y selección explícita; fallos no escriben',()=>{
 const f=emergencyFixture();try{
  const before=f.store.read();
  for(const overrides of [{communityIds:[]},{location:{reference:'Castilla',position:null}},{districts:[]},{districts:null},{districts:[district('200104'),district('200104')]},{location:{reference:'Fuera',position:[-12,-77]}}])assert.throws(()=>f.create(overrides),e=>e.status===422);
  assert.deepEqual(f.store.read(),before);
  const id=f.create(), e=f.store.read().emergencies.find(e=>e.id===id);
  assert.equal(e.registrationVersion,3);assert.equal(e.scope.level,'DISTRICT');assert.equal(e.location.position.length,2);assert.equal(e.districts[0].districtCode,'200104');
  assert.throws(()=>validateState({...f.store.read(),emergencies:[{...e,communityIds:[]}]}),/localizado/);
 }finally{f.store.close();}
});
test('alta posterior no se incorpora a un ejercicio explícito; registro anterior conserva su inclusión',()=>{
 const f=emergencyFixture();try{
  const explicit=f.create();const legacy=f.createLegacy({communityIds:[]});
  const other=secondCommunity(f), d=f.store.read(), c=d.communes.find(c=>c.id===other.id);
  assert.equal(emergencyIncludesCommunity(d.emergencies.find(e=>e.id===explicit),c),false);
  assert.equal(emergencyIncludesCommunity(d.emergencies.find(e=>e.id===legacy),c),true);
  assert.throws(()=>f.run(other.user,'CREATE_REQUEST',{emergencyId:explicit,population:1,situation:'Situación',justification:'Caso',destinationConfirmed:true,destinationVersion:1,lines:[{productId:'frazada',quantity:1}]}),e=>e.status===422);
 }finally{f.store.close();}
});
test('dos distritos conservan ubicación y comunidades reales sin ampliar al conjunto de la provincia',()=>{
 const f=emergencyFixture();try{
  const other=secondCommunity(f);
  const id=f.create({districts:[district('200104'),district('200107')],communityIds:[f.communeId,other.id]});
  const d=f.store.read(), e=d.emergencies.find(e=>e.id===id);
  assert.equal(e.scope.level,'PROVINCE');assert.equal(e.districts.length,2);
  assert.ok(e.communityIds.every(id=>emergencyIncludesCommunity(e,d.communes.find(c=>c.id===id))));
  assert.equal(emergencyIncludesCommunity(e,{...d.communes[0],id:'nueva'}),false);
 }finally{f.store.close();}
});
test('edición localizada no excluye el destino histórico tras trasladar una comunidad',()=>{
 const f=emergencyFixture();try{
  const id=f.create(), request=f.request(id,1), before=f.store.read(), c=before.communes[0], old=before.requests.find(r=>r.id===request).destination;
  const {level,...area}=district('200107');
  f.run(f.representative,'UPDATE_COMMUNITY',{version:c.version,name:c.name,zone:'',population:null,administrativeArea:area,position:[-5.36711336999997,-80.66517925999995],reference:'Chato Chico',locationConfirmed:true});
  const state=f.store.read();
  assert.throws(()=>f.run(f.admin,'UPDATE_EMERGENCY',{...f.profile({districts:[district('200107')],location:{reference:'Chato Chico',position:[-5.36711336999997,-80.66517925999995]}}),id,version:1,reason:'Corregir distrito'}),e=>e.status===409);
  assert.deepEqual(f.store.read(),state);assert.deepEqual(f.store.read().requests.find(r=>r.id===request).destination,old);
 }finally{f.store.close();}
});
test('reinicio mantiene el modo práctica y modo habitual sin mezclar base ni credenciales',async()=>{
 for(const trainingWorkspace of [true,false]){
  const f=emergencyFixture({trainingWorkspace}), root=mkdtempSync(join(tmpdir(),'alivia-reset-mode-'));
  const prepared=await prepareReset(f.directory,'super_admin','Validación de modo',join(root,'prepared'));f.store.close();
  applyReset(prepared,join(root,'archive'));
  const next=openStore(f.directory,{allowCreate:false});try{assert.equal(next.read().trainingWorkspace,trainingWorkspace);assert.equal(next.read().users.length,1);assert.deepEqual(next.read().emergencies,[]);}finally{next.close();}
 }
});
test('selector de distritos resume el ámbito administrativo sin inventar un área afectada',()=>{
 assert.equal(exerciseScope([district('200104')]).level,'DISTRICT');
 assert.equal(exerciseScope([district('200104'),district('200107')]).level,'PROVINCE');
 assert.equal(exerciseScope([{...district('200104'),provinceCode:'2002'},district('200107')]).level,'DEPARTMENT');
});

test('editar contenido de un registro anterior no convierte su selección ni requiere coordenadas nuevas',()=>{
 const f=emergencyFixture();try{
  const id=f.createLegacy({communityIds:[],location:{reference:'Referencia anterior',position:null}}), before=f.store.read().emergencies.find(e=>e.id===id);
  f.run(f.admin,'UPDATE_EMERGENCY',{...f.profile({communityIds:[],location:before.location,scope:{level:'COUNTRY',countryCode:'PE'},description:'Situación corregida'}),id,version:1,reason:'Corregir texto'});
  const after=f.store.read().emergencies.find(e=>e.id===id);assert.equal(after.registrationVersion,2);assert.deepEqual(after.communityIds,[]);assert.deepEqual(after.scope,before.scope);assert.deepEqual(after.location,before.location);
 }finally{f.store.close();}
});
