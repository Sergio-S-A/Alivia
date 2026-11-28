import {readFileSync} from 'node:fs';
import {registerIdentity} from '../server/communities.mjs';
import {execute} from '../server/model.mjs';
import {audit} from '../server/domain-core.mjs';
import {administrativeMetadata} from '../server/administrative-territory.mjs';

export const caseGeography=JSON.parse(readFileSync(new URL('../server/data/practical-case.json',import.meta.url),'utf8'));
export function populatePracticalCase(store,password){
 const initial=store.read(), admin=initial.users.find(u=>u.role==='ADMIN'&&u.active);
 if(!initial.trainingWorkspace||initial.users.length!==1||!admin||['communes','ngos','brigades','requests','lots','emergencies'].some(k=>initial[k].length))throw Error('El caso requiere una base de práctica recién reiniciada, con un único superadmin.');
 const accounts=[];
 const command=(userId,type,payload)=>store.update(d=>execute(d,d.users.find(u=>u.id===userId),type,payload));
 const register=(username,accessType,name,invitationToken)=>{
  const userId=store.enroll(d=>registerIdentity(d,{username,accessType,name,password,...(invitationToken?{invitationToken}:{})})).user.id;
  accounts.push({userId,username,accessType,name});return userId;
 };
 store.update(d=>{const person=d.users.find(u=>u.id===admin.id);person.name='Administración';audit(d,person,'PERFIL_ADMIN_ACTUALIZADO',person.id,{reason:'Nombre visible normalizado durante el inicio limpio autorizado.'});});
 accounts.push({userId:admin.id,username:initial.loginAliases.find(a=>a.userId===admin.id).username,accessType:'ADMIN',name:'Administración',passwordPreserved:true});
 const area=code=>({countryCode:'PE',departmentCode:'20',provinceCode:'2001',districtCode:code,catalogVersion:administrativeMetadata.version});
 const people=[['maria.torres','María Torres'],['jose.ramos','José Ramos'],['lucia.rojas','Lucía Rojas']];
 const communities=caseGeography.places.map((place,i)=>{
  const owner=register(people[i][0],'COM',people[i][1]);
  const a=command(owner,'SUBMIT_COMMUNITY',{name:place.name,zone:'',population:null,administrativeArea:area(place.districtCode),position:place.position,reference:place.name,locationConfirmed:true});
  const id=command(admin.id,'REVIEW_ADMISSION',{id:a.id,approve:true}).id;
  const center=command(owner,'SAVE_CENTER',{name:`Punto de recepción ${place.name}`,function:'Recepción',position:place.position,reference:`Punto de encuentro en ${place.name}`,locationConfirmed:true}).id;
  return {id,owner,center,place};
 });
 const communityInvite=command(communities[1].owner,'INVITE_MEMBER',{username:'elena.vega',permissions:['requests','centers']});register('elena.vega','COM','Elena Vega',communityInvite.invitationToken);
 const organizations=[['rosa.medina','Rosa Medina','Red de Apoyo Norte','contacto@rednorte.example'],['pablo.rivas','Pablo Rivas','Manos del Valle','contacto@manosvalle.example']].map((row,i)=>{
  const owner=register(row[0],'ONG',row[1]);const request=command(owner,'SUBMIT_NGO',{name:row[2],zone:'Castilla, Piura',contact:row[3]});const id=command(admin.id,'REVIEW_NGO',{id:request.id,approve:true}).id;
  const warehouse=command(owner,'SAVE_WAREHOUSE',{name:i?'Punto logístico del Valle':'Punto logístico Castilla',position:communities[0].place.position,reference:'Castilla, referencia urbana del caso práctico',locationConfirmed:true}).id;
  const expiry=new Date(Date.now()+365*86400000).toISOString().slice(0,10);
  for(const [productId,quantity] of (i?[['frazada',60],['higiene',30],['agua',30]]:[['agua',40],['kit-alimentario',30],['higiene',20]]))command(owner,'ADD_STOCK',{warehouseId:warehouse,productId,quantity,expiry,batch:'Ingreso inicial'});
  return {id,owner,warehouse};
 });
 const inventoryInvite=command(organizations[0].owner,'INVITE_NGO_MEMBER',{username:'nina.soto',permissions:['inventory']});register('nina.soto','ONG','Nina Soto',inventoryInvite.invitationToken);
 const brigades=[['diego.salazar','Diego Salazar','Brigada Castilla','contacto@brigadacastilla.example'],['carmen.ruiz','Carmen Ruiz','Brigada del Valle','contacto@brigadavalle.example']].map(row=>{
  const owner=register(row[0],'BRI',row[1]);const request=command(owner,'SUBMIT_BRIGADE',{name:row[2],zone:'Piura y Cura Mori',contact:row[3],administrativeArea:area('200104')});const id=command(admin.id,'REVIEW_BRIGADE',{id:request.id,approve:true}).id;return {id,owner};
 });
 const brigadeInvite=command(brigades[0].owner,'INVITE_BRIGADE_MEMBER',{username:'mateo.flores',permissions:['transfers']});register('mateo.flores','BRI','Mateo Flores',brigadeInvite.invitationToken);
 const dcInvite=command(admin.id,'INVITE_SUPERVISOR',{username:'ana.campos'});const dc=register('ana.campos','DC','Ana Campos',dcInvite.invitationToken);
 return {admin:admin.id,communities,organizations,brigades,dc,accounts};
}

export function exercisePracticalCase(store,participants){
 const command=(userId,type,payload)=>store.update(d=>execute(d,d.users.find(u=>u.id===userId),type,payload));
 const {admin,communities,organizations,brigades}=participants;
 const communityIds=communities.slice(1).map(c=>c.id), code='200107';
 const scope={level:'DISTRICT',countryCode:'PE',departmentCode:'20',provinceCode:'2001',districtCode:code,catalogVersion:administrativeMetadata.version};
 const event=command(admin,'CREATE_EMERGENCY',{name:'Lluvias intensas en Cura Mori',hazardType:'INUNDACION',description:'Las lluvias dificultan el acceso a Chato Chico y Nuevo San Pedro. El caso práctico comprueba la atención de necesidades y la entrega de ayuda con seguimiento.',scope,districts:[scope],location:{reference:'Chato Chico',position:communities[1].place.position},informationStatus:'REPORTADA',source:{reference:'Situación ficticia preparada para el caso práctico.',observedAt:null},communityIds}).id;
 const request=(community,lines,situation)=>command(community.owner,'CREATE_REQUEST',{emergencyId:event,population:40,situation,justification:'Atender a las familias participantes en el caso práctico.',centerId:community.center,destinationConfirmed:true,destinationVersion:1,lines}).id;
 const first=request(communities[1],[{productId:'agua',quantity:12},{productId:'kit-alimentario',quantity:10}],'Se necesita agua y alimentación para las familias del sector.');
 const proposal=(requestId,ngoId)=>store.read().proposals.find(p=>p.requestId===requestId&&p.ngoId===ngoId&&p.state==='PENDIENTE');
 const approve=(requestId,org)=>{const p=proposal(requestId,org.id);if(!p)throw Error('No se generó un aporte disponible.');return command(org.owner,'DECIDE_PROPOSAL',{id:p.id,lines:p.lines}).id;};
 const firstAssignment=approve(first,organizations[0]);const firstDispatch=(command(organizations[0].owner,'PREPARE_DELIVERY',{id:firstAssignment,confirmed:true, version: 0}),command(brigades[1].owner,'CLAIM_DELIVERY',{id:firstAssignment,version:1,capacityConfirmed:true})).id;
 command(brigades[1].owner,'VERIFY_ROUTE',{id:firstDispatch,available:true,source:'Comprobación de acceso representada para el caso práctico; sin verificación de campo real.',location:'Punto logístico Castilla'});
 command(brigades[1].owner,'WITHDRAW',{id:firstDispatch,complete:true});command(brigades[1].owner,'ARRIVE',{id:firstDispatch,location:'Punto de recepción Chato Chico'});
 const dispatch=store.read().dispatches.find(x=>x.id===firstDispatch);
 command(communities[1].owner,'RECEIVE',{id:firstDispatch,final:true,observation:'Cantidades comprobadas en el caso práctico.',lines:dispatch.lines.map(l=>({productId:l.productId,conforming:l.quantity,damaged:0,missing:0,wrong:0,reason:''}))});
 const second=request(communities[2],[{productId:'frazada',quantity:8}],'Se necesitan frazadas para pasar la noche.');
 const secondAssignment=approve(second,organizations[1]);const secondDispatch=(command(organizations[1].owner,'PREPARE_DELIVERY',{id:secondAssignment,confirmed:true, version: 0}),command(brigades[0].owner,'CLAIM_DELIVERY',{id:secondAssignment,version:1,capacityConfirmed:true})).id;
 const pending=request(communities[1],[{productId:'higiene',quantity:6}],'Se requieren kits de higiene para las familias del sector.');
 return {event,fulfilledRequest:first,fulfilledDispatch:firstDispatch,pickupRequest:second,pickupDispatch:secondDispatch,pendingRequest:pending};
}
