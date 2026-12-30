import { administrativeMetadata } from '../administrative-territory.mjs';
import { enrollmentInvitation, signInvite } from '../modules/identity/repository.ts';
import { rolePermissions } from '../modules/identity/permissions.ts';

export const rows = async (db, text, values = []) => (await db.query(text, values)).rows;
export const iso = (stamp) => (stamp instanceof Date ? stamp.toISOString() : (stamp ?? undefined));

function area(record) {
  return {
    countryCode: 'PE',
    departmentCode: record.department_code ?? record.district_code.slice(0, 2),
    departmentName: record.department_name,
    provinceCode: record.district_code.slice(0, 4),
    provinceName: record.province_name,
    districtCode: record.district_code,
    districtName: record.district_name,
    catalogVersion: administrativeMetadata.version,
    ...(typeof record.point_within_reference === 'boolean'
      ? { pointWithinReference: record.point_within_reference }
      : {}),
  };
}

function geography(record) {
  if (record.latitude === null) return undefined;
  return {
    position: [record.latitude, record.longitude],
    reference: record.location_reference,
    source: 'DECLARADA_POR_USUARIO',
  };
}

export function browserUser(actor) {
  const membership = actor.contexts.find((entry) => entry.membershipId === actor.membershipId);
  return {
    id: actor.id,
    name: actor.name,
    username: actor.username,
    role: actor.role,
    ...(actor.role === 'ADMIN' ? { adminLevel: actor.adminLevel ?? 'ROOT' } : {}),
    entityId: actor.organizationId,
    active: true,
    identityType: actor.role === 'ADMIN' ? 'ADMIN' : actor.primaryRole,
    accessType: actor.role === 'PENDING' ? actor.primaryRole : actor.role,
    primaryRole: actor.primaryRole,
    ...(membership?.role === 'COM'
      ? { membershipId: membership.membershipId, permissions: actor.permissions }
      : {}),
    ...(membership?.role === 'ONG'
      ? { ngoMembershipId: membership.membershipId, ngoPermissions: actor.permissions }
      : {}),
    ...(membership?.role === 'BRI'
      ? { brigadeMembershipId: membership.membershipId, brigadePermissions: actor.permissions }
      : {}),
  };
}

export async function browserInstallation(db) {
  const [row] = await rows(db, 'SELECT id FROM identity.installation');
  return row.id;
}

function member(row, key, leader, participant) {
  return {
    id: row.id,
    userId: row.user_id,
    [key]: row.organization_id,
    role: row.responsible ? leader : participant,
    permissions: row.responsible ? rolePermissions[row.kind] : row.permissions,
    active: row.active,
    version: row.version,
    createdAt: iso(row.created_at),
  };
}

const group = {
  COM: {
    organizations: 'communes',
    key: 'communeId',
    memberships: 'memberships',
    admissions: 'admissions',
    invitations: 'invitations',
    leader: 'REPRESENTATIVE',
    member: 'COLLABORATOR',
    enrollment: 'COMMUNITY',
    invitation: 'MEMBER',
    succession: 'REPRESENTATIVE',
  },
  ONG: {
    organizations: 'ngos',
    key: 'ngoId',
    memberships: 'ngoMemberships',
    admissions: 'ngoAdmissions',
    invitations: 'ngoInvitations',
    leader: 'RESPONSIBLE',
    member: 'MEMBER',
    enrollment: 'NGO',
    invitation: 'NGO_MEMBER',
    succession: 'NGO_MEMBER',
  },
  BRI: {
    organizations: 'brigades',
    key: 'brigadeId',
    memberships: 'brigadeMemberships',
    admissions: 'brigadeAdmissions',
    invitations: 'responderInvitations',
    leader: 'RESPONSIBLE',
    member: 'MEMBER',
    enrollment: 'BRIGADE',
    invitation: 'BRIGADE_MEMBER',
    succession: 'BRIGADE_RESPONSIBLE',
  },
};

export async function directoryScope(db, actor, secret, options = {}) {
  const role = actor?.role ?? 'PUBLIC';
  const logistics = options.logistics;
  const scopedOperational = Boolean(
    actor && logistics && ['COM', 'ONG', 'BRI', 'PENDING'].includes(role),
  );
  let organizations;
  if (scopedOperational) {
    const orgIds = new Set(
      [
        actor.organizationId,
        ...(actor.contexts ?? []).map((ctx) => ctx.organizationId),
        ...(logistics.requests ?? []).map((r) => r.communeId),
        ...(logistics.assignments ?? []).map((a) => a.ngoId),
        ...(logistics.dispatches ?? []).flatMap((d) => [
          d.communeId,
          d.ngoId,
          d.brigadeId,
          d.pendingHandoff?.brigadeId,
        ]),
      ].filter(Boolean),
    );
    const includeActiveBrigades = role === 'ONG' || role === 'BRI';
    organizations = await rows(
      db,
      `SELECT o.id,o.kind,o.name,o.district_code,o.active,o.version,
      o.contact,o.latitude,o.longitude,o.location_reference,o.point_within_reference,
      o.locality,o.population,
      d.name AS district_name,p.name AS province_name,p.department_code,dep.name AS department_name,m.user_id AS responsible
      FROM org.organizations o JOIN territory.districts d ON d.code=o.district_code
      JOIN territory.provinces p ON p.code=d.province_code
      JOIN territory.departments dep ON dep.code=p.department_code
      LEFT JOIN org.memberships m ON m.organization_id=o.id AND m.active AND m.responsible
      WHERE o.id = ANY($1::uuid[])
        OR ($2::boolean AND o.kind='BRI' AND o.active)
        OR EXISTS (SELECT 1 FROM org.memberships um WHERE um.organization_id=o.id AND um.user_id=$3)
        OR EXISTS (SELECT 1 FROM org.admissions ua WHERE ua.organization_id=o.id AND ua.applicant_id=$3)
      ORDER BY o.created_at,o.id`,
      [[...orgIds], includeActiveBrigades, actor.id],
    );
  } else {
    organizations = await rows(
      db,
      `SELECT o.id,o.kind,o.name,o.district_code,o.active,o.version,
      CASE WHEN $1 <> 'PUBLIC' THEN o.contact END AS contact,
      CASE WHEN $1 <> 'PUBLIC' THEN o.latitude END AS latitude,
      CASE WHEN $1 <> 'PUBLIC' THEN o.longitude END AS longitude,
      CASE WHEN $1 <> 'PUBLIC' THEN o.location_reference END AS location_reference,
      CASE WHEN $1 <> 'PUBLIC' THEN o.point_within_reference END AS point_within_reference,
      CASE WHEN $1 <> 'PUBLIC' THEN o.locality END AS locality,
      CASE WHEN $1 <> 'PUBLIC' THEN o.population END AS population,
      d.name AS district_name,p.name AS province_name,p.department_code,dep.name AS department_name,m.user_id AS responsible
      FROM org.organizations o JOIN territory.districts d ON d.code=o.district_code
      JOIN territory.provinces p ON p.code=d.province_code
      JOIN territory.departments dep ON dep.code=p.department_code
      LEFT JOIN org.memberships m ON m.organization_id=o.id AND m.active AND m.responsible
      ORDER BY o.created_at,o.id`,
      [role],
    );
  }
  let places = [];
  if (role === 'COM' && actor?.organizationId) {
    places = await rows(
      db,
      "SELECT * FROM org.places WHERE organization_id=$1 AND kind='COM' ORDER BY created_at,id",
      [actor.organizationId],
    );
  } else if (role === 'ONG' && actor?.organizationId) {
    places = await rows(
      db,
      "SELECT * FROM org.places WHERE organization_id=$1 AND kind='ONG' ORDER BY created_at,id",
      [actor.organizationId],
    );
  } else if (role === 'BRI') {
    if (logistics) {
      const warehouseIds = [
        ...new Set(
          [
            ...(logistics.assignments ?? []).map((a) => a.warehouseId),
            ...(logistics.dispatches ?? []).map((d) => d.warehouseId),
          ].filter(Boolean),
        ),
      ];
      places = warehouseIds.length
        ? await rows(
            db,
            "SELECT * FROM org.places WHERE kind='ONG' AND id=ANY($1::uuid[]) ORDER BY created_at,id",
            [warehouseIds],
          )
        : [];
    } else {
      places = await rows(db, "SELECT * FROM org.places WHERE kind='ONG' ORDER BY created_at,id");
    }
  }
  const products =
    role === 'ADMIN' || role === 'PENDING'
      ? []
      : await rows(
          db,
          'SELECT id,name,unit,category,expires FROM logistics.products ORDER BY name,id',
        );
  const scope = {
    products,
    communes: [],
    ngos: [],
    brigades: [],
    warehouses: [],
    centers: [],
    users: [],
    loginAliases: [],
    memberships: [],
    ngoMemberships: [],
    brigadeMemberships: [],
    admissions: [],
    ngoAdmissions: [],
    brigadeAdmissions: [],
    invitations: [],
    ngoInvitations: [],
    responderInvitations: [],
    adminInvitations: [],
    emergencies: [],
    supervisionAccesses: [],
    coordinationAccesses: [],
    reports: [],
    graph: { nodes: [], edges: [], endpoints: {}, source: 'Red operativa', capturedAt: null },
    communityAccessVersion: 1,
    ngoAccessVersion: 1,
    responderAccessVersion: 1,
    identityAccessVersion: 1,
    administrativeAccessVersion: 1,
    simulatedOperations: false,
  };
  for (const record of organizations) {
    const geo = geography(record);
    const publicName =
      record.kind === 'COM'
        ? record.district_name
        : record.kind === 'ONG'
          ? 'Organización aliada'
          : 'Brigada voluntaria';
    scope[group[record.kind].organizations].push({
      id: record.id,
      name: role === 'PUBLIC' ? publicName : record.name,
      ...(record.kind === 'ONG' && { short: role === 'PUBLIC' ? 'ONG' : record.name }),
      zone:
        role === 'PUBLIC'
          ? (record.department_name ?? 'Perú')
          : (record.locality ?? record.district_name),
      contact: record.contact ?? undefined,
      locality: record.locality ?? undefined,
      population: record.population,
      administrativeArea: area(record),
      position: geo?.position ?? null,
      geography: geo,
      active: record.active,
      version: record.version,
      [record.kind === 'COM' ? 'representativeId' : 'responsibleId']:
        record.responsible ?? undefined,
    });
  }
  for (const place of places) {
    const geo = geography(place);
    const data = {
      id: place.id,
      name: place.name,
      active: place.active,
      version: place.version,
      position: geo.position,
      geography: geo,
      createdAt: iso(place.created_at),
    };
    if (place.kind === 'COM') {
      scope.centers.push({
        ...data,
        communeId: place.organization_id,
        function: place.function,
        administrativeArea: scope.communes.find((c) => c.id === place.organization_id)
          ?.administrativeArea,
      });
    } else scope.warehouses.push({ ...data, ngoId: place.organization_id });
  }
  if (!actor) return scope;

  const isRoot = role === 'ADMIN' && actor.adminLevel !== 'OPERATOR';
  const isOperator = role === 'ADMIN' && actor.adminLevel === 'OPERATOR';
  const adminScope = isRoot ? 'ROOT' : isOperator ? 'OPERATOR' : role;
  const params = [role, actor.id, actor.organizationId];
  const memberships = await rows(
    db,
    `SELECT m.*,o.kind FROM org.memberships m JOIN org.organizations o ON o.id=m.organization_id
    WHERE $1='ADMIN' OR m.user_id=$2 OR m.organization_id=$3 OR o.kind='BRI' ORDER BY m.created_at,m.id`,
    params,
  );
  const people = await rows(
    db,
    `SELECT u.id,u.name,u.username,u.admin,u.admin_level,u.primary_role,u.state,u.version
    ,u.extra_roles::text[] AS extra_roles FROM identity.users u
    WHERE $1='ROOT'
      OR ($1='OPERATOR' AND (NOT u.admin OR u.id=$2))
      OR u.id=$2
      OR EXISTS (SELECT FROM org.memberships m JOIN org.organizations o ON o.id=m.organization_id
        WHERE m.user_id=u.id AND (m.organization_id=$3 OR o.kind='BRI'))
    ORDER BY u.created_at NULLS FIRST,u.id`,
    [adminScope, actor.id, actor.organizationId],
  );
  const admissions = await rows(
    db,
    `SELECT a.*,d.name AS district_name,p.name AS province_name,p.department_code,dep.name AS department_name FROM org.admissions a
    JOIN territory.districts d ON d.code=a.district_code
    JOIN territory.provinces p ON p.code=d.province_code
    JOIN territory.departments dep ON dep.code=p.department_code
    WHERE $1='ADMIN' OR a.applicant_id=$2 ORDER BY a.created_at,a.id`,
    params.slice(0, 2),
  );
  const invitations =
    role === 'ADMIN' || actor.permissions.includes('members')
      ? await rows(
          db,
          `SELECT i.id,i.kind,i.invite_admin_level,i.organization_id,i.username,i.permissions,i.issuer,i.succession,
          i.expires_at,i.revoked_at,i.accepted_by,i.created_at FROM identity.invitations i
          WHERE $1='ROOT'
            OR ($1='OPERATOR' AND i.invite_admin_level IS NULL AND NOT i.succession AND i.organization_id IS NULL)
            OR (i.issuer=$2 AND i.organization_id=$3)
          ORDER BY i.created_at,i.id`,
          [adminScope, actor.id, actor.organizationId],
        )
      : [];
  const aliases = await rows(
    db,
    `SELECT a.username,a.user_id,a.access_type FROM identity.login_aliases a
    JOIN identity.users u ON u.id=a.user_id
    WHERE $1='ROOT' OR ($1='OPERATOR' AND (NOT u.admin OR u.id=$2)) OR a.user_id=$2`,
    [adminScope, actor.id],
  );
  const operationId = await browserInstallation(db);
  scope.operationId = operationId;
  for (const row of memberships) {
    const config = group[row.kind];
    scope[config.memberships].push(member(row, config.key, config.leader, config.member));
  }
  for (const person of people) {
    const current =
      person.id === actor.id
        ? browserUser(actor)
        : {
            id: person.id,
            name: person.name,
            username: person.username,
            active: person.state === 'ACTIVE',
            role: person.admin ? 'ADMIN' : 'PENDING',
            ...(person.admin ? { adminLevel: person.admin_level ?? 'ROOT' } : {}),
            entityId: null,
          };
    scope.users.push({
      ...current,
      ...(person.admin ? { adminLevel: person.admin_level ?? 'ROOT' } : {}),
      accountState: person.state,
      accountVersion: person.version,
      primaryRole: person.admin ? 'ADMIN' : person.primary_role,
      identityType: person.admin ? 'ADMIN' : person.primary_role,
    });
    const tagged = aliases.filter((row) => row.user_id === person.id && row.access_type);
    const accessTypes = new Set(
      [
        person.admin ? 'ADMIN' : person.primary_role,
        ...person.extra_roles,
        ...memberships
          .filter((row) => row.user_id === person.id && row.active)
          .map((row) => row.kind),
        ...tagged.map((row) => row.access_type),
      ].filter(Boolean),
    );
    for (const accessType of accessTypes) {
      scope.loginAliases.push({
        userId: person.id,
        accessType,
        username: tagged.find((row) => row.access_type === accessType)?.username ?? person.username,
      });
    }
  }
  for (const row of admissions) {
    const config = group[row.kind],
      geo = geography(row);
    scope[config.admissions].push({
      id: row.id,
      applicantId: row.applicant_id,
      state: row.state,
      createdAt: iso(row.created_at),
      reason: row.reason ?? undefined,
      [config.key]: row.organization_id ?? undefined,
      profile: {
        name: row.name,
        zone: row.locality ?? row.district_name,
        population: row.population,
        administrativeArea: area(row),
        contact: row.contact ?? undefined,
        position: geo?.position,
        geography: geo,
      },
    });
  }
  for (const { accessType } of scope.loginAliases.filter((alias) => alias.userId === actor.id)) {
    const config = group[accessType];
    if (!config || scope[config.admissions].some((admission) => admission.state === 'PENDING'))
      continue;
    const invite = await enrollmentInvitation(db, actor, accessType);
    if (invite)
      scope[config.admissions].push({
        id: invite.id,
        applicantId: actor.id,
        state: 'INVITED',
        authorizedBy: invite.issuer,
        createdAt: iso(invite.created_at),
      });
  }
  const orgActiveById = new Map(organizations.map((org) => [org.id, org.active]));
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const activeMembershipsByOrgUser = new Map(
    memberships.filter((m) => m.active).map((m) => [`${m.organization_id}:${m.user_id}`, m]),
  );
  const now = Date.now();
  for (const row of invitations) {
    if (row.invite_admin_level === 'OPERATOR') {
      if (!isRoot) continue;
      let shareToken;
      if (!row.accepted_by && !row.revoked_at && row.expires_at.getTime() > now) {
        const issuer = peopleById.get(row.issuer);
        const issuerActive = issuer ? issuer.state === 'ACTIVE' : row.issuer === actor.id;
        const issuerRoot = issuer
          ? issuer.admin && (issuer.admin_level ?? 'ROOT') === 'ROOT'
          : isRoot && row.issuer === actor.id;
        if (issuerActive && issuerRoot) shareToken = signInvite(secret, row.id);
      }
      scope.adminInvitations.push({
        id: row.id,
        kind: 'ADMIN_OPERATOR',
        username: row.username,
        accessType: 'ADMIN',
        createdBy: row.issuer,
        shareToken,
        createdAt: iso(row.created_at),
        expiresAt: iso(row.expires_at),
        revokedAt: iso(row.revoked_at),
        acceptedAt: row.accepted_by ? iso(row.created_at) : undefined,
      });
      continue;
    }
    const config = group[row.kind];
    if (!config) continue;
    let shareToken;
    if (!row.accepted_by && !row.revoked_at && row.expires_at.getTime() > now) {
      const issuer = peopleById.get(row.issuer);
      const issuerActive = issuer ? issuer.state === 'ACTIVE' : row.issuer === actor.id;
      const issuerAdmin = issuer ? issuer.admin : actor.role === 'ADMIN' && row.issuer === actor.id;
      const canManage =
        isRoot ||
        (isOperator && !row.succession && !row.organization_id && row.issuer === actor.id) ||
        (row.organization_id &&
          row.organization_id === actor.organizationId &&
          row.issuer === actor.id &&
          actor.permissions.includes('members'));
      let authorized = false;
      if (canManage && issuerActive) {
        if (!row.organization_id) {
          authorized = issuerAdmin;
        } else if (orgActiveById.get(row.organization_id)) {
          if (issuerAdmin) {
            authorized = true;
          } else {
            const memberRow = activeMembershipsByOrgUser.get(
              `${row.organization_id}:${row.issuer}`,
            );
            authorized = Boolean(
              memberRow &&
              (memberRow.responsible ||
                (memberRow.permissions.includes('members') &&
                  row.permissions.every((p) => memberRow.permissions.includes(p)))),
            );
          }
        }
      }
      if (authorized) shareToken = signInvite(secret, row.id);
    }
    scope[config.invitations].push({
      id: row.id,
      kind: row.succession
        ? config.succession
        : row.organization_id
          ? config.invitation
          : config.enrollment,
      username: row.username,
      accessType: row.kind,
      [config.key]: row.organization_id,
      permissions: row.permissions,
      createdBy: isOperator && row.issuer !== actor.id ? undefined : row.issuer,
      shareToken,
      createdAt: iso(row.created_at),
      expiresAt: iso(row.expires_at),
      revokedAt: iso(row.revoked_at),
      acceptedAt: row.accepted_by ? iso(row.created_at) : undefined,
    });
  }
  return scope;
}
