import { password as passwordSchema } from '@alivia/contracts/api';
import { databaseUrl } from '../src/infra/config.ts';
import { connect, transaction } from '../src/infra/database.ts';
import { bootstrapAdministrator, logIn, signUp } from '../src/modules/identity/repository.ts';
import {
  applyForOrganization,
  decideAdmission,
  savePlace,
} from '../src/modules/organizations/repository.ts';
import { territoryRows } from '../src/modules/territory/repository.ts';
import { submitRequest } from '../src/modules/requests/repository.ts';
import { addLot, commit, prepareAssignment } from '../src/modules/inventory/repository.ts';
import {
  claimDispatch,
  registerArrival,
  verifyDispatchRoute,
  withdrawDispatch,
} from '../src/modules/dispatch/repository.ts';

const url = new URL(databaseUrl.parse(process.env.ALIVIA_DATABASE_URL));
if (
  !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
  url.pathname !== '/alivia_v2_demo'
)
  throw new Error('La semilla solo se aplica a una base local alivia_v2_demo.');
const password = passwordSchema.parse(process.env.ALIVIA_REVIEW_PASSWORD);
const pool = connect(url.href);
try {
  const result = await transaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(16223302)');
    const {
      rows: [existing],
    } = await db.query<{ total: number }>('SELECT count(*)::int AS total FROM identity.users');
    if (existing.total) return null;
    await bootstrapAdministrator(db, {
      username: 'admin_revision',
      name: 'Administración sintética',
      password,
    });
    const { actor: admin } = await logIn(db, { username: 'admin_revision', password });
    const area = {
      countryCode: 'PE',
      departmentCode: '20',
      provinceCode: '2001',
      districtCode: '200104',
      catalogVersion: territoryRows('departments').version,
    } as const;
    const location = {
      latitude: -5.201467,
      longitude: -80.622789,
      reference: 'Ubicación sintética en Castilla',
    };
    const communityData = await signUp(db, {
      name: 'Comunidad de revisión',
      username: 'comunidad_revision',
      role: 'COM',
      password,
    });
    const ngoData = await signUp(db, {
      name: 'ONG de revisión',
      username: 'ong_revision',
      role: 'ONG',
      password,
    });
    const brigadeData = await signUp(db, {
      name: 'Brigada de revisión',
      username: 'brigada_revision',
      role: 'BRI',
      password,
    });
    const communityAdmission = await applyForOrganization(db, communityData.actor, {
      kind: 'COM',
      name: 'Comunidad de revisión',
      area,
      location,
    });
    const ngoAdmission = await applyForOrganization(db, ngoData.actor, {
      kind: 'ONG',
      name: 'ONG de revisión',
      area,
      contact: '999000001',
    });
    const brigadeAdmission = await applyForOrganization(db, brigadeData.actor, {
      kind: 'BRI',
      name: 'Brigada de revisión',
      area,
      contact: '999000002',
    });
    for (const row of [communityAdmission, ngoAdmission, brigadeAdmission])
      await decideAdmission(db, admin, row.id, { approved: true });
    const { actor: community } = await logIn(db, { username: 'comunidad_revision', password });
    const { actor: ngo } = await logIn(db, { username: 'ong_revision', password });
    const { actor: brigade } = await logIn(db, { username: 'brigada_revision', password });
    const center = await savePlace(db, community, {
      name: 'Punto comunal',
      location,
      function: 'Recepción',
    });
    const warehouse = await savePlace(db, ngo, { name: 'Almacén de revisión', location });
    await addLot(db, ngo, {
      warehouseId: warehouse.id,
      productId: 'frazada',
      quantity: 30,
      batch: 'Lote sintético',
      expiry: null,
    });
    const base = {
      centerId: center.id,
      destinationVersion: center.version,
      destinationConfirmed: true,
      population: null,
      justification: 'Validación local',
    } as const;
    const request = await submitRequest(db, community, {
      ...base,
      situation: 'Entrega de prueba lista para recibir',
      lines: [{ productId: 'frazada', quantity: 6 }],
    });
    const open = await submitRequest(db, community, {
      ...base,
      situation: 'Otra solicitud para evaluar el aporte directo',
      duplicateReason: 'Necesidad de otro sector',
      lines: [{ productId: 'frazada', quantity: 12 }],
    });
    const assignment = await commit(db, ngo, request.id, {
      version: request.version,
      warehouseId: warehouse.id,
      lines: [{ productId: 'frazada', quantity: 6 }],
    });
    const prepared = await prepareAssignment(db, ngo, assignment.id, {
      version: assignment.version,
      confirmed: true,
    });
    const dispatch = await claimDispatch(db, brigade, assignment.id, {
      version: prepared.version,
      capacityConfirmed: true,
    });
    const verified = await verifyDispatchRoute(db, brigade, dispatch.id, {
      version: dispatch.version,
      available: true,
      source: 'Comprobación de ensayo',
      location: 'Origen',
    });
    const withdrawn = await withdrawDispatch(db, brigade, dispatch.id, {
      version: verified.version,
      complete: true,
    });
    await registerArrival(db, brigade, dispatch.id, {
      version: withdrawn.version,
      location: 'Punto comunal',
    });
    // Los usuarios obtienen su sesión propia al abrir la revisión.
    await db.query('DELETE FROM identity.sessions WHERE user_id=ANY($1)', [
      [admin.id, community.id, ngo.id, brigade.id],
    ]);
    return { dispatchId: dispatch.id, trackingCode: request.code, openRequestId: open.id };
  });
  if (result) console.log(JSON.stringify(result));
  else console.log('Los datos de la revisión local ya están preparados.');
} finally {
  await pool.end();
}
