import { roadGraph } from './config.mjs';

const records = (rows) => rows.map((row) => JSON.parse(row.data));
const catalogs = ['products', 'communes', 'ngos', 'warehouses', 'brigades', 'emergencies'];

// Read projection only. Domain commands continue using complete transactional state.
export function readQueryScope(query, user, reportId) {
  const d = Object.fromEntries(
    query('SELECT key, value FROM settings')
      .all()
      .map((r) => [r.key, JSON.parse(r.value)]),
  );
  for (const table of catalogs)
    d[table] = records(query(`SELECT data FROM ${table} ORDER BY ordinal`).all());
  Object.assign(d, {
    users: [user],
    requests: [],
    proposals: [],
    assignments: [],
    dispatches: [],
    receipts: [],
    lots: [],
    audit: [],
    reports: [],
    caps: {},
    responses: {},
    commands: {},
    processedEvents: [],
  });
  if (d.communityAccessVersion) {
    const all = user.role === 'ADMIN';
    d.memberships = records(
      query(
        all
          ? 'SELECT data FROM memberships ORDER BY ordinal'
          : 'SELECT data FROM memberships WHERE user_id = ? OR commune_id = ? ORDER BY ordinal',
      ).all(...(all ? [] : [user.id, user.role === 'COM' ? user.entityId : null])),
    );
    d.admissions = records(
      query(
        all
          ? 'SELECT data FROM admissions ORDER BY ordinal'
          : 'SELECT data FROM admissions WHERE applicant_id = ? ORDER BY ordinal',
      ).all(...(all ? [] : [user.id])),
    );
    d.invitations = records(
      query(
        all
          ? "SELECT data FROM invitations WHERE json_extract(data, '$.kind') != 'MEMBER' ORDER BY ordinal"
          : 'SELECT data FROM invitations WHERE commune_id = ? ORDER BY ordinal',
      ).all(...(all ? [] : [user.role === 'COM' ? user.entityId : null])),
    );
    d.centers = records(
      query('SELECT data FROM centers WHERE commune_id = ? ORDER BY ordinal').all(
        user.role === 'COM' ? user.entityId : null,
      ),
    );
    const people = [
      ...new Set([
        user.id,
        ...d.memberships.map((m) => m.userId),
        ...d.admissions.map((a) => a.applicantId),
      ]),
    ];
    d.users = records(
      query(
        'SELECT data FROM users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY ordinal',
      ).all(JSON.stringify(people)),
    );
  }
  if (d.ngoAccessVersion) {
    const all = user.role === 'ADMIN',
      ngoId = user.role === 'ONG' ? user.entityId : null;
    d.ngoMemberships = records(
      query(
        all
          ? 'SELECT data FROM ngoMemberships ORDER BY ordinal'
          : 'SELECT data FROM ngoMemberships WHERE user_id = ? OR ngo_id = ? ORDER BY ordinal',
      ).all(...(all ? [] : [user.id, ngoId])),
    );
    d.ngoAdmissions = records(
      query(
        all
          ? 'SELECT data FROM ngoAdmissions ORDER BY ordinal'
          : 'SELECT data FROM ngoAdmissions WHERE applicant_id = ? ORDER BY ordinal',
      ).all(...(all ? [] : [user.id])),
    );
    d.ngoInvitations = records(
      query(
        all
          ? "SELECT data FROM ngoInvitations WHERE json_extract(data, '$.kind') = 'NGO' ORDER BY ordinal"
          : 'SELECT data FROM ngoInvitations WHERE ngo_id = ? ORDER BY ordinal',
      ).all(...(all ? [] : [ngoId])),
    );
    const people = [
      ...new Set([
        ...d.users.map((u) => u.id),
        ...d.ngoMemberships.map((m) => m.userId),
        ...d.ngoAdmissions.map((a) => a.applicantId),
      ]),
    ];
    d.users = records(
      query(
        'SELECT data FROM users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY ordinal',
      ).all(JSON.stringify(people)),
    );
  }
  if (d.responderAccessVersion) {
    const admin = user.role === 'ADMIN',
      allMembers = admin || ['ONG', 'BRI'].includes(user.role),
      brigadeId = user.role === 'BRI' ? user.entityId : null;
    d.brigadeMemberships = records(
      query(
        allMembers
          ? 'SELECT data FROM brigadeMemberships ORDER BY ordinal'
          : 'SELECT data FROM brigadeMemberships WHERE user_id = ? ORDER BY ordinal',
      ).all(...(allMembers ? [] : [user.id])),
    );
    d.brigadeAdmissions = records(
      query(
        admin
          ? 'SELECT data FROM brigadeAdmissions ORDER BY ordinal'
          : 'SELECT data FROM brigadeAdmissions WHERE applicant_id = ? ORDER BY ordinal',
      ).all(...(admin ? [] : [user.id])),
    );
    d.responderInvitations = records(
      query(
        admin
          ? "SELECT data FROM responderInvitations WHERE json_extract(data, '$.kind') != 'BRIGADE_MEMBER' ORDER BY ordinal"
          : 'SELECT data FROM responderInvitations WHERE brigade_id = ? ORDER BY ordinal',
      ).all(...(admin ? [] : [brigadeId])),
    );
    const allSupervisors = admin || (d.emergencyAccessVersion && user.role === 'DC');
    d.supervisionAccesses = records(
      query(
        allSupervisors
          ? 'SELECT data FROM supervisionAccesses ORDER BY ordinal'
          : 'SELECT data FROM supervisionAccesses WHERE user_id = ? ORDER BY ordinal',
      ).all(...(allSupervisors ? [] : [user.id])),
    );
    const people = [
      ...new Set([
        ...d.users.map((u) => u.id),
        ...d.brigadeMemberships.map((m) => m.userId),
        ...d.brigadeAdmissions.map((a) => a.applicantId),
        ...d.supervisionAccesses.map((a) => a.userId),
      ]),
    ];
    d.users = records(
      query(
        'SELECT data FROM users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY ordinal',
      ).all(JSON.stringify(people)),
    );
  }
  if (d.emergencyAccessVersion) {
    const all = ['ADMIN', 'DC'].includes(user.role);
    d.coordinationAccesses = records(
      query(
        all
          ? 'SELECT data FROM coordinationAccesses ORDER BY ordinal'
          : 'SELECT data FROM coordinationAccesses WHERE user_id = ? ORDER BY ordinal',
      ).all(...(all ? [] : [user.id])),
    );
    const people = [
      ...new Set([...d.users.map((u) => u.id), ...d.coordinationAccesses.map((a) => a.userId)]),
    ];
    d.users = records(
      query(
        'SELECT data FROM users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY ordinal',
      ).all(JSON.stringify(people)),
    );
  }
  d.loginAliases = [];
  if (d.identityAccessVersion) {
    if (user.role === 'ADMIN')
      d.users = records(query('SELECT data FROM users ORDER BY ordinal').all());
    d.loginAliases = records(
      query(
        'SELECT data FROM loginAliases WHERE user_id IN (SELECT value FROM json_each(?)) ORDER BY ordinal',
      ).all(JSON.stringify(d.users.map((u) => u.id))),
    );
  }
  d.graph ??= roadGraph;
  let communities = [];
  if (user.role === 'COM') communities = [user.entityId];
  if (user.role === 'ONG') {
    d.proposals = records(
      query('SELECT data FROM proposals WHERE ngo_id = ? ORDER BY ordinal').all(user.entityId),
    );
    const ownedAssignments = records(
      query('SELECT data FROM assignments WHERE ngo_id = ? ORDER BY ordinal').all(user.entityId),
    );
    const ids = new Set([...d.proposals, ...ownedAssignments].map((r) => r.requestId));
    communities = [
      ...new Set(
        query(
          "SELECT commune_id FROM requests WHERE id IN (SELECT value FROM json_each(?)) OR json_extract(data, '$.emergencyId') IS NULL OR json_extract(data, '$.emergencyId') IN (SELECT id FROM emergencies WHERE json_extract(data, '$.state') = 'ACTIVA')",
        )
          .all(JSON.stringify([...ids]))
          .map((r) => r.commune_id),
      ),
    ];
    d.lots = records(
      query('SELECT data FROM lots WHERE ngo_id = ? ORDER BY ordinal').all(user.entityId),
    );
    d.caps = Object.fromEntries(
      query('SELECT key, value FROM caps WHERE ngo_id = ?')
        .all(user.entityId)
        .map((r) => [r.key, JSON.parse(r.value)]),
    );
    d.audit = records(
      query(
        'SELECT data FROM audit WHERE object_id IN (SELECT id FROM lots WHERE ngo_id = ?) ORDER BY ordinal',
      ).all(user.entityId),
    );
  }
  if (user.role === 'BRI') {
    const ownedDispatches = records(
      query(
        "SELECT data FROM dispatches WHERE brigade_id = ? OR json_extract(data, '$.pendingHandoff.brigadeId') = ? ORDER BY ordinal",
      ).all(user.entityId, user.entityId),
    );
    const ready = records(
      query(
        "SELECT data FROM assignments WHERE json_extract(data, '$.state') = 'RESERVADA' AND json_extract(data, '$.preparedAt') IS NOT NULL OR json_extract(data, '$.state') = 'SALIDA_AUTORIZADA' AND id IN (SELECT assignment_id FROM dispatches WHERE json_extract(data, '$.state') IN ('AUTORIZADO', 'INTERRUMPIDO') AND json_extract(data, '$.withdrawnAt') IS NULL AND json_extract(data, '$.acceptedAt') IS NULL) ORDER BY ordinal",
      ).all(),
    );
    const readyIds = ready.map((a) => a.requestId);
    communities = [
      ...new Set([
        ...ownedDispatches.map((x) => x.communeId),
        ...query('SELECT commune_id FROM requests WHERE id IN (SELECT value FROM json_each(?))')
          .all(JSON.stringify(readyIds))
          .map((r) => r.commune_id),
      ]),
    ];
    const lotIds = [
      ...new Set(ready.flatMap((a) => a.lines.flatMap((l) => l.allocations.map((a) => a.lotId)))),
    ];
    d.lots = records(
      query(
        'SELECT data FROM lots WHERE id IN (SELECT value FROM json_each(?)) ORDER BY ordinal',
      ).all(JSON.stringify(lotIds)),
    );
  }
  const allRequests = user.role === 'DC' || (user.role === 'ADMIN' && d.emergencyAccessVersion);
  if (allRequests) {
    d.requests = records(query('SELECT data FROM requests ORDER BY ordinal').all());
    d.reports =
      query(`SELECT id, json_extract(data, '$.code') AS code, json_extract(data, '$.emergency') AS emergency,
      json_extract(data, '$.publishedAt') AS publishedAt, json_array_length(data, '$.requests') AS requestsCount,
      json_array_length(data, '$.receipts') AS receiptsCount,
      (SELECT json_group_array(DISTINCT json_extract(request.value, '$.communeId')) FROM json_each(reports.data, '$.requests') AS request) AS communeIds
      FROM reports ORDER BY ordinal`)
        .all()
        .map((r) => ({
          ...r,
          emergency: JSON.parse(r.emergency),
          communeIds: JSON.parse(r.communeIds),
          requests: [],
          receipts: [],
          dispatches: [],
          assignments: [],
          proposals: [],
          audit: [],
          summaryOnly: true,
        }));
    if (reportId) {
      const row = query('SELECT data FROM reports WHERE id = ?').get(reportId);
      if (row) d.reports = [JSON.parse(row.data)];
    }
  } else if (communities.length) {
    // Priority is shared across roles: include the community's other requests on the server,
    // then let view() apply the existing role projection before sending anything.
    d.requests = records(
      query(
        'SELECT data FROM requests WHERE commune_id IN (SELECT value FROM json_each(?)) ORDER BY ordinal',
      ).all(JSON.stringify(communities)),
    );
  }
  if (d.requests.length) {
    const requestIds = allRequests ? null : JSON.stringify(d.requests.map((request) => request.id));
    for (const table of ['assignments', 'dispatches', 'receipts']) {
      const rows = allRequests
        ? query(`SELECT data FROM ${table} ORDER BY ordinal`).all()
        : query(
            `SELECT data FROM ${table} WHERE request_id IN (SELECT value FROM json_each(?)) ORDER BY ordinal`,
          ).all(requestIds);
      d[table] = records(rows);
    }
  }
  return d;
}
