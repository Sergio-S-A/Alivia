import type { z } from 'zod';
import type {
  activeOrganization,
  admission,
  editMembership,
  editOrganization,
  editPlace,
  place,
  reviewAdmission,
  transferResponsible,
} from '@alivia/contracts/api';
import { audit } from '../audit/repository.ts';
import { enrollmentInvitation } from '../identity/repository.ts';
import {
  isRootAdmin,
  mayDelegate,
  need,
  requireAdmin,
  requireRootAdmin,
  type Actor,
  type Permission,
  type Role,
} from '../identity/permissions.ts';
import {
  checkDepartmentPoint,
  checkPeruPoint,
  isPointWithinDistrict,
  validateTerritory,
} from '../territory/repository.ts';
import { fail, required, type PoolClient, type Queryable } from '../../infra/database.ts';

interface AdmissionRow {
  id: string;
  applicant_id: string;
  kind: Role;
  name: string;
  district_code: string;
  contact: string | null;
  latitude: number | null;
  longitude: number | null;
  location_reference: string | null;
  point_within_reference: boolean | null;
  state: string;
  population: number | null;
  locality: string | null;
}
export interface PlaceRow {
  function: 'Recepción' | 'Distribución' | null;
  id: string;
  organization_id: string;
  kind: Role;
  name: string;
  latitude: number;
  longitude: number;
  location_reference: string;
  active: boolean;
  version: number;
}
interface OrganizationRow extends Omit<
  PlaceRow,
  'organization_id' | 'latitude' | 'longitude' | 'location_reference'
> {
  latitude: number | null;
  longitude: number | null;
  location_reference: string | null;
}

function profile(
  input: {
    area: z.infer<typeof admission>['area'];
    contact?: string;
    location?: z.infer<typeof admission>['location'];
  },
  kind: Role,
) {
  if (kind === 'COM' && !input.location) fail(422, 'Confirma la ubicación de la comunidad.');
  if (kind !== 'COM' && !input.contact) fail(422, 'Indica el contacto institucional.');
  if (
    input.contact &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.contact) &&
    (!/^\+?[\d(][\d\s()-]*\d$/.test(input.contact) ||
      !/^\d{7,15}$/.test(input.contact.replace(/\D/g, '')))
  )
    fail(422, 'Indica un teléfono o correo institucional válido.');
  return validateTerritory(input.area, input.location);
}

async function approve(db: PoolClient, row: AdmissionRow, reviewer: string) {
  const duplicate = await db.query(
    `SELECT 1 FROM org.organizations
     WHERE active AND kind=$1 AND lower(name)=lower($2) AND district_code=$3
     LIMIT 1`,
    [row.kind, row.name, row.district_code],
  );
  if (duplicate.rows.length)
    fail(409, 'Ya existe una organización activa con ese nombre en el mismo distrito.');
  const pointWithinRef =
    row.point_within_reference ??
    (row.latitude !== null && row.longitude !== null
      ? isPointWithinDistrict(row.district_code, row.latitude, row.longitude)
      : null);
  const { id } = await required<{ id: string }>(
    db,
    `INSERT INTO org.organizations
    (kind,name,district_code,contact,latitude,longitude,location_reference,point_within_reference,population,locality)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    RETURNING id`,
    [
      row.kind,
      row.name,
      row.district_code,
      row.contact,
      row.latitude,
      row.longitude,
      row.location_reference,
      pointWithinRef,
      row.population,
      row.locality,
    ],
  );
  const { id: membershipId } = await required<{ id: string }>(
    db,
    'INSERT INTO org.memberships(organization_id,user_id,responsible) VALUES ($1,$2,true) RETURNING id',
    [id, row.applicant_id],
  );
  await db.query(
    'UPDATE identity.sessions SET membership_id=$2 WHERE user_id=$1 AND membership_id IS NULL',
    [row.applicant_id, membershipId],
  );
  await db.query(
    `UPDATE org.admissions SET state='APPROVED', reviewed_by=$2, reviewed_at=now(), organization_id=$3 WHERE id=$1`,
    [row.id, reviewer, id],
  );
  return id;
}

export async function applyForOrganization(
  db: PoolClient,
  actor: Actor,
  input: z.infer<typeof admission>,
) {
  if (actor.role === 'ADMIN') fail(403, 'Utiliza una cuenta personal para solicitar un alta.');
  const area = profile(input, input.kind);
  const pointWithinRef = input.location
    ? isPointWithinDistrict(area.code, input.location.latitude, input.location.longitude)
    : null;
  const row = await required<AdmissionRow>(
    db,
    `INSERT INTO org.admissions
    (applicant_id,kind,name,district_code,contact,latitude,longitude,location_reference,point_within_reference,population,locality)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [
      actor.id,
      input.kind,
      input.name,
      area.code,
      input.contact ?? null,
      input.location?.latitude ?? null,
      input.location?.longitude ?? null,
      input.location?.reference ?? null,
      pointWithinRef,
      input.population ?? null,
      input.locality ?? null,
    ],
  );
  await audit(db, actor, 'ALTA_SOLICITADA', row.id, {
    data: { kind: row.kind, name: row.name },
  });
  const invitation = await enrollmentInvitation(db, actor, input.kind);
  if (invitation) {
    const { issuer } = invitation;
    const orgId = await approve(db, row, issuer);
    await audit(db, actor, 'ALTA_POR_INVITACION', row.id, {
      organizationId: orgId,
      data: { issuer, kind: row.kind, name: row.name },
    });
    return { id: row.id, organizationId: orgId };
  }
  return { id: row.id };
}

export async function decideAdmission(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof reviewAdmission>,
) {
  requireAdmin(actor);
  const row = await required<AdmissionRow>(
    db,
    'SELECT * FROM org.admissions WHERE id=$1 FOR UPDATE',
    [id],
  );
  if (row.state !== 'PENDING') fail(409, 'El alta ya fue revisada.');
  const applicant = await required<{ state: string }>(
    db,
    'SELECT state FROM identity.users WHERE id=$1 FOR SHARE',
    [row.applicant_id],
  );
  if (applicant.state !== 'ACTIVE') fail(409, 'La cuenta solicitante ya no está activa.');
  if (!input.approved && !input.reason) fail(422, 'Indica el motivo del rechazo.');
  if (input.approved) {
    const orgId = await approve(db, row, actor.id);
    await audit(db, actor, 'ALTA_APROBADA', id, {
      organizationId: orgId,
      data: { kind: row.kind, name: row.name },
    });
    return { id, organizationId: orgId };
  }
  await db.query(
    "UPDATE org.admissions SET state='REJECTED',reason=$2,reviewed_by=$3,reviewed_at=now() WHERE id=$1",
    [id, input.reason, actor.id],
  );
  await audit(db, actor, 'ALTA_RECHAZADA', id, {
    data: { kind: row.kind, name: row.name, reason: input.reason },
  });
  return { id };
}

export async function organization(db: Queryable, id: string, lock = false) {
  return required<OrganizationRow>(
    db,
    'SELECT * FROM org.organizations WHERE id=$1' + (lock ? ' FOR SHARE' : ''),
    [id],
    'Organización no disponible.',
  );
}

async function manager(db: Queryable, actor: Actor, orgId: string, permission: Permission) {
  if (isRootAdmin(actor)) return;
  if (actor.organizationId !== orgId || !actor.permissions.includes(permission))
    fail(403, 'Tu cuenta no puede administrar esta organización.');
  const member = await required<{ responsible: boolean }>(
    db,
    'SELECT responsible FROM org.memberships WHERE id=$1 AND active',
    [actor.membershipId],
  );
  return member.responsible;
}

export async function updateOrganization(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof editOrganization>,
) {
  if (actor.role === 'ADMIN')
    fail(403, 'Los datos operativos corresponden a la persona responsable.');
  if (!(await manager(db, actor, id, 'members')))
    fail(403, 'La organización debe autorizar este cambio.');
  const org = await organization(db, id);
  const area = profile(input, org.kind);
  const pointWithinRef = input.location
    ? isPointWithinDistrict(area.code, input.location.latitude, input.location.longitude)
    : null;
  const result = await db.query<{ version: number }>(
    `UPDATE org.organizations SET name=$3,district_code=$4,contact=$5,
    latitude=$6,longitude=$7,location_reference=$8,point_within_reference=$9,
    population=CASE WHEN $10 THEN $11 ELSE population END,locality=coalesce($12,locality),
    version=version+1 WHERE id=$1 AND version=$2 RETURNING version`,
    [
      id,
      input.version,
      input.name,
      area.code,
      input.contact ?? null,
      input.location?.latitude ?? null,
      input.location?.longitude ?? null,
      input.location?.reference ?? null,
      pointWithinRef,
      input.population !== undefined,
      input.population ?? null,
      input.locality ?? null,
    ],
  );
  if (!result.rows[0]) fail(409, 'La organización cambió. Actualiza su versión.');
  await audit(db, actor, 'ORGANIZACION_ACTUALIZADA', id);
  return { id, version: result.rows[0].version };
}

export async function ensureOrganizationCanDeactivate(db: PoolClient, id: string) {
  const { rows } = await db.query(
    `SELECT 1 FROM logistics.assignments a JOIN logistics.requests r ON r.id=a.request_id
    LEFT JOIN logistics.dispatches d ON d.assignment_id=a.id
    WHERE (a.ngo_id=$1 OR r.community_id=$1 OR d.brigade_id=$1)
      AND (a.state IN ('RESERVADA','PREPARADA','ASUMIDA','EN_ENTREGA')
        OR EXISTS (SELECT 1 FROM logistics.dispatch_lines l LEFT JOIN logistics.receipt_lines x
           ON x.dispatch_id=l.dispatch_id AND x.product_id=l.product_id
           WHERE l.dispatch_id=d.id AND l.sent>l.returned+l.lost+
            coalesce(x.conforming+x.damaged+x.wrong+x.missing,0))) LIMIT 1`,
    [id],
  );
  if (rows.length) fail(409, 'Concilia los aportes o traslados pendientes antes de desactivar.');
}

export async function setOrganizationActive(
  db: PoolClient,
  actor: Actor,
  id: string,
  input: z.infer<typeof activeOrganization>,
) {
  requireRootAdmin(actor);
  const org = await required<{
    kind: Role;
    name: string;
    district_code: string;
    active: boolean;
    version: number;
  }>(
    db,
    'SELECT kind,name,district_code,active,version FROM org.organizations WHERE id=$1 FOR UPDATE',
    [id],
  );
  if (org.version !== input.version) fail(409, 'La organización cambió. Actualiza su versión.');
  if (org.active === input.active) fail(409, 'La organización ya tiene ese estado.');
  if (!input.active) {
    await ensureOrganizationCanDeactivate(db, id);
    await db.query(
      `UPDATE identity.sessions SET membership_id=NULL
       WHERE membership_id IN (SELECT id FROM org.memberships WHERE organization_id=$1)`,
      [id],
    );
  }
  if (input.active) {
    const { rows } = await db.query(
      `SELECT 1 FROM org.memberships m JOIN identity.users u ON u.id=m.user_id
      WHERE m.organization_id=$1 AND m.responsible AND m.active AND u.state='ACTIVE'`,
      [id],
    );
    if (!rows.length) fail(409, 'La organización requiere una persona responsable activa.');
    const duplicate = await db.query(
      `SELECT 1 FROM org.organizations
       WHERE id<>$1 AND active AND kind=$2 AND lower(name)=lower($3) AND district_code=$4
       LIMIT 1`,
      [id, org.kind, org.name, org.district_code],
    );
    if (duplicate.rows.length)
      fail(409, 'Ya existe otra organización activa con ese nombre en el mismo distrito.');
  }
  await db.query('UPDATE org.organizations SET active=$2,version=version+1 WHERE id=$1', [
    id,
    input.active,
  ]);
  await audit(db, actor, 'ORGANIZACION_ESTADO_ACTUALIZADO', id, {
    organizationId: id,
    data: { kind: org.kind, active: input.active, reason: input.reason },
  });
  return { id, version: org.version + 1 };
}

export async function updateMember(
  db: PoolClient,
  actor: Actor,
  orgId: string,
  memberId: string,
  input: z.infer<typeof editMembership>,
) {
  await manager(db, actor, orgId, 'members');
  const org = await organization(db, orgId, true);
  mayDelegate(org.kind, input.permissions, actor.role === 'ADMIN' ? undefined : actor.permissions);
  const member = await required<{
    user_id: string;
    responsible: boolean;
    version: number;
    active: boolean;
    permissions: Permission[];
  }>(
    db,
    'SELECT user_id,responsible,version,active,permissions FROM org.memberships WHERE id=$1 AND organization_id=$2 FOR UPDATE',
    [memberId, orgId],
  );
  if (!member.active || member.version !== input.version)
    fail(409, 'El acceso cambió. Actualiza su versión.');
  if (member.responsible || member.user_id === actor.id)
    fail(403, 'El cambio de responsable usa su propio flujo.');
  if (actor.role !== 'ADMIN') mayDelegate(org.kind, member.permissions, actor.permissions);
  if (
    org.kind === 'BRI' &&
    member.permissions.includes('transfers') &&
    (!input.active || !input.permissions.includes('transfers'))
  ) {
    const { rows } = await db.query(
      `SELECT 1 FROM logistics.dispatches d WHERE d.brigade_id=$1
      AND d.state IN ('AUTORIZADO','EN_TRANSITO','INTERRUMPIDO','LLEGADA_REGISTRADA') AND NOT EXISTS
      (SELECT 1 FROM org.memberships m JOIN identity.users u ON u.id=m.user_id WHERE m.organization_id=$1 AND m.id<>$2
       AND m.active AND u.state='ACTIVE' AND (m.responsible OR 'transfers'=ANY(m.permissions))) LIMIT 1`,
      [orgId, memberId],
    );
    if (rows.length)
      fail(409, 'La brigada necesita un operador activo para completar el traslado.');
  }
  await db.query(
    'UPDATE org.memberships SET permissions=$2,active=$3,version=version+1 WHERE id=$1',
    [memberId, input.permissions, input.active],
  );
  await audit(db, actor, 'MEMBRESIA_ACTUALIZADA', memberId, {
    organizationId: orgId,
    data: { active: input.active, permissions: input.permissions },
  });
  return { id: memberId, version: member.version + 1 };
}

export async function handOverOrganization(
  db: PoolClient,
  actor: Actor,
  orgId: string,
  input: z.infer<typeof transferResponsible>,
) {
  requireRootAdmin(actor);
  const org = await required<{ version: number }>(
    db,
    'SELECT version FROM org.organizations WHERE id=$1 FOR UPDATE',
    [orgId],
  );
  if (org.version !== input.version) fail(409, 'La organización cambió.');
  const member = await required<{ id: string }>(
    db,
    `SELECT m.id FROM org.memberships m JOIN identity.users u ON u.id=m.user_id
    WHERE m.id=$1 AND m.organization_id=$2 AND m.active AND NOT m.responsible AND u.state='ACTIVE' FOR UPDATE OF m`,
    [input.membershipId, orgId],
    'Elige otro integrante activo.',
  );
  await db.query(
    'UPDATE org.memberships SET responsible=false,version=version+1 WHERE organization_id=$1 AND active AND responsible',
    [orgId],
  );
  await db.query('UPDATE org.memberships SET responsible=true,version=version+1 WHERE id=$1', [
    member.id,
  ]);
  await db.query('UPDATE org.organizations SET version=version+1 WHERE id=$1', [orgId]);
  await audit(db, actor, 'RESPONSABLE_CAMBIADO', member.id, {
    organizationId: orgId,
    data: { reason: input.reason },
  });
  return { id: orgId, version: org.version + 1 };
}

export async function usePlace(db: Queryable, id: string, orgId: string, lock = false) {
  return required<PlaceRow>(
    db,
    'SELECT * FROM org.places WHERE id=$1 AND organization_id=$2' + (lock ? ' FOR SHARE' : ''),
    [id, orgId],
    'Ubicación no disponible para esta organización.',
  );
}

export async function savePlace(
  db: PoolClient,
  actor: Actor,
  data: z.infer<typeof place> | z.infer<typeof editPlace>,
  id?: string,
) {
  if (actor.role !== 'COM' && actor.role !== 'ONG')
    fail(403, 'Esta cuenta no registra ubicaciones operativas.');
  const orgId = need(actor, actor.role, actor.role === 'COM' ? 'centers' : 'inventory');
  if ((actor.role === 'COM') !== Boolean(data.function))
    fail(422, 'Selecciona una función válida para el punto de ayuda.');
  if (actor.role === 'COM') {
    const org = await required<{ district_code: string }>(
      db,
      'SELECT district_code FROM org.organizations WHERE id=$1',
      [orgId],
    );
    checkDepartmentPoint(data.location, org.district_code);
  } else {
    checkPeruPoint(data.location);
  }
  const values = [
    data.name,
    data.function ?? null,
    data.location.latitude,
    data.location.longitude,
    data.location.reference,
  ];
  if (id && 'version' in data) {
    const current = await required<PlaceRow>(
      db,
      'SELECT * FROM org.places WHERE id=$1 AND organization_id=$2 FOR UPDATE',
      [id, orgId],
    );
    if (current.version !== data.version) fail(409, 'La ubicación cambió. Actualiza su versión.');
    if (
      actor.role === 'ONG' &&
      (!data.active ||
        current.latitude !== data.location.latitude ||
        current.longitude !== data.location.longitude)
    ) {
      const { rows } = await db.query(
        `SELECT 1 FROM logistics.assignments WHERE warehouse_id=$1 AND state IN ('RESERVADA','PREPARADA','ASUMIDA','EN_ENTREGA') LIMIT 1`,
        [id],
      );
      if (rows.length)
        fail(409, 'Concilia los aportes pendientes antes de mover o desactivar el almacén.');
    }
    await db.query(
      `UPDATE org.places SET name=$2,function=$3,latitude=$4,longitude=$5,location_reference=$6,active=$7,
      version=version+1 WHERE id=$1`,
      [id, ...values, data.active],
    );
    await audit(db, actor, 'UBICACION_ACTUALIZADA', id);
    return { id, version: current.version + 1 };
  }
  const row = await required<{ id: string; version: number }>(
    db,
    `INSERT INTO org.places
    (organization_id,kind,name,function,latitude,longitude,location_reference) VALUES ($1,$2,$3,$4,$5,$6,$7)
    RETURNING id,version`,
    [orgId, actor.role, ...values],
  );
  await audit(db, actor, 'UBICACION_REGISTRADA', row.id);
  return row;
}
