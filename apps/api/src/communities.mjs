import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { audit, fail, id, now, requireRole, integer, publicUser } from './domain-core.mjs';
import {
  communityActor,
  communityPermissions,
  requireCommunityPermission,
} from './community-access.mjs';
import { passwordRecord } from './auth.mjs';
import { centerFunctions } from './center-functions.mjs';
import { findNgoInvitation, acceptNgoInvitation } from './ngos.mjs';
import { ngoActor, selectRemainingContext } from './ngo-access.mjs';
import {
  addLoginAlias,
  assertPersonalAccess,
  attachInvitedAccess,
  identityEnabled,
  invitationMatches,
  invitationRecipient,
  normalizeUsername,
  publicAccessTypes,
  publicIdentity,
  sameInvitationRecipient,
} from './identity-access.mjs';
import {
  administrativeInput,
  resolveAdministrativeArea,
  resolveEnrollmentArea,
} from './administrative-territory.mjs';
import { personalRoles, responderActor } from './responder-access.mjs';
import { acceptResponderInvitation, findResponderInvitation } from './responders.mjs';

export const tokenDigest = (token) => createHash('sha256').update(token).digest('hex');
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (value, max = 300) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const coordinates = (value) =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every(Number.isFinite) &&
  Math.abs(value[0]) <= 90 &&
  Math.abs(value[1]) <= 180;
const normalizedEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const validEmail = (value) => text(value, 254) && emailPattern.test(value);
const sameToken = (token, digest) =>
  typeof token === 'string' &&
  /^[a-f0-9]{64}$/.test(token) &&
  typeof digest === 'string' &&
  digest.length === 64 &&
  timingSafeEqual(Buffer.from(tokenDigest(token), 'hex'), Buffer.from(digest, 'hex'));

function fieldsOnly(body, names) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !names.includes(key))
  )
    fail('El formulario contiene campos no permitidos.', 422);
}
function permissions(value) {
  if (
    !Array.isArray(value) ||
    new Set(value).size !== value.length ||
    value.some((p) => !communityPermissions.includes(p))
  )
    fail('Selecciona permisos válidos.', 422);
  return [...value];
}
function point(body) {
  const fields = {};
  if (!coordinates(body.position))
    fields.position = 'Indica latitud entre -90 y 90 y longitud entre -180 y 180.';
  else if (body.locationConfirmed !== true) fields.position = 'Confirma la ubicación seleccionada.';
  if (!text(body.reference, 600))
    fields.reference = 'Indica una dirección o referencia (hasta 600 caracteres).';
  if (Object.keys(fields).length) fail('Confirma la ubicación y su referencia.', 422, fields);
  return {
    position: [...body.position],
    source: 'DECLARADA_POR_USUARIO',
    reference: body.reference.trim(),
    confirmedAt: now(),
  };
}
const communityLocationKey = (value) =>
  `${value.administrativeArea?.districtCode ?? ''}:${(value.locality ?? value.zone).trim().toLocaleLowerCase()}`;
const sameCommunity = (a, b) =>
  a.name.toLocaleLowerCase() === b.name.toLocaleLowerCase() &&
  communityLocationKey(a) === communityLocationKey(b);
function profile(body, territoryRequired = false, enrollment = false) {
  const fields = {};
  if (!text(body.name, 180))
    fields.name = 'Indica el nombre de la comunidad (hasta 180 caracteres).';
  if (
    territoryRequired
      ? body.zone != null && (typeof body.zone !== 'string' || body.zone.length > 200)
      : !text(body.zone, 200)
  )
    fields.zone = territoryRequired
      ? 'Indica hasta 200 caracteres para la localidad o sector.'
      : 'Indica la localidad o distrito (hasta 200 caracteres).';
  if (body.population !== null && !integer(body.population, 1))
    fields.population = 'Indica un número entero mayor que cero o deja el campo vacío.';
  if (Object.keys(fields).length) fail('Revisa los datos de la comunidad.', 422, fields);
  const geography = point(body);
  const administrativeArea = enrollment
    ? resolveEnrollmentArea(body.administrativeArea, geography.position)
    : territoryRequired || body.administrativeArea
      ? resolveAdministrativeArea(body.administrativeArea, geography.position)
      : null;
  const locality = (body.zone ?? '').trim();
  return {
    name: body.name.trim(),
    zone: locality || administrativeArea?.districtName,
    population: body.population,
    position: geography.position,
    geography,
    ...(administrativeArea ? { administrativeArea, locality } : {}),
  };
}
function addMembership(d, user, commune, role, granted, actor) {
  const membership = {
    id: id(),
    userId: user.id,
    communeId: commune.id,
    role,
    permissions: role === 'REPRESENTATIVE' ? [...communityPermissions] : granted,
    active: true,
    createdAt: now(),
    createdBy: actor.id,
    version: 1,
  };
  d.memberships.push(membership);
  if (user.role === 'PENDING') {
    user.role = 'COM';
    user.entityId = commune.id;
  }
  return membership;
}
function admit(d, admission, authorizer) {
  resolveEnrollmentArea(
    administrativeInput(admission.profile?.administrativeArea),
    admission.profile?.position,
  );
  const applicant = d.users.find((u) => u.id === admission.applicantId && u.active);
  if (!applicant || !personalRoles.includes(applicant.role))
    fail('El solicitante ya no puede representar esta comunidad.', 409);
  const commune = {
    ...structuredClone(admission.profile),
    id: id(),
    representativeId: applicant.id,
    admissionId: admission.id,
    registeredAt: now(),
    registeredBy: applicant.id,
    authorizedBy: authorizer.id,
    version: 1,
  };
  d.communes.push(commune);
  addMembership(d, applicant, commune, 'REPRESENTATIVE', [], authorizer);
  admission.state = 'APPROVED';
  admission.communeId = commune.id;
  admission.decidedAt = now();
  admission.authorizedBy = authorizer.id;
  audit(d, authorizer, 'COMUNIDAD_ADMITIDA', commune.id, {
    admissionId: admission.id,
    applicantId: applicant.id,
  });
  return commune;
}

function transferRepresentative(d, commune, next, actor, reason) {
  const previous = d.memberships.find(
    (m) => m.communeId === commune.id && m.role === 'REPRESENTATIVE' && m.active,
  );
  if (previous) {
    previous.role = 'COLLABORATOR';
    previous.permissions = [];
    previous.version++;
  }
  Object.assign(next, {
    role: 'REPRESENTATIVE',
    permissions: [...communityPermissions],
    version: next.version + 1,
  });
  commune.representativeId = next.userId;
  commune.version++;
  audit(d, actor, 'REPRESENTANTE_CAMBIADO', commune.id, {
    previousUserId: previous?.userId,
    nextUserId: next.userId,
    reason,
  });
}

export function findInvitation(d, token) {
  const responderInvite = findResponderInvitation(d, token);
  if (responderInvite) return responderInvite;
  const ngoInvite = findNgoInvitation(d, token);
  if (ngoInvite) return ngoInvite;
  const invite = d.invitations.find((i) => sameToken(token, i.tokenHash));
  if (
    !invite ||
    invite.revokedAt ||
    invite.acceptedAt ||
    Date.parse(invite.expiresAt) <= Date.now()
  )
    fail('La invitación no está disponible. Solicita un enlace nuevo.', 410);
  // A revoked or demoted issuer cannot leave a privileged invitation behind.
  const issuer = d.users.find((u) => u.id === invite.createdBy && u.active);
  if (
    !issuer ||
    (invite.kind !== 'MEMBER'
      ? issuer.role !== 'ADMIN'
      : !d.memberships.some(
          (m) =>
            m.userId === issuer.id &&
            m.communeId === invite.communeId &&
            m.active &&
            (m.role === 'REPRESENTATIVE' || m.permissions.includes('members')) &&
            invite.permissions.every(
              (p) => m.role === 'REPRESENTATIVE' || m.permissions.includes(p),
            ),
        ))
  )
    fail('La autorización de esta invitación ya no está vigente.', 410);
  if (invite.kind === 'SUPERVISOR') fail('Este tipo de invitación ya no está disponible.', 410);
  return invite;
}
export function acceptInvitation(d, user, token) {
  const invite = findInvitation(d, token);
  if (['BRIGADE', 'BRIGADE_MEMBER', 'BRIGADE_RESPONSIBLE', 'SUPERVISOR'].includes(invite.kind))
    return acceptResponderInvitation(d, user, invite);
  if (['NGO', 'NGO_MEMBER'].includes(invite.kind)) return acceptNgoInvitation(d, user, invite);
  if (!invitationMatches(d, user, invite) || !personalRoles.includes(user.role))
    fail('Inicia sesión con la cuenta personal invitada.', 403);
  attachInvitedAccess(d, user, invite);
  if (invite.kind === 'COMMUNITY') {
    if (
      d.admissions.some(
        (a) => a.applicantId === user.id && ['PENDING', 'INVITED'].includes(a.state),
      )
    )
      fail('Ya tienes un registro de comunidad en curso.', 409);
    d.admissions.push({
      id: id(),
      applicantId: user.id,
      state: 'INVITED',
      invitedBy: invite.createdBy,
      invitationId: invite.id,
      createdAt: now(),
    });
  } else if (invite.kind === 'REPRESENTATIVE') {
    const commune = d.communes.find((c) => c.id === invite.communeId);
    if (
      !commune ||
      commune.representativeId !== invite.previousRepresentativeId ||
      commune.representativeId === user.id
    )
      fail('La representación cambió. Solicita una invitación nueva al superadmin.', 409);
    const membership =
      d.memberships.find((m) => m.communeId === commune.id && m.userId === user.id && m.active) ??
      addMembership(d, user, commune, 'COLLABORATOR', [], { id: invite.createdBy });
    transferRepresentative(
      d,
      commune,
      membership,
      d.users.find((u) => u.id === invite.createdBy),
      invite.reason,
    );
  } else {
    const commune = d.communes.find((c) => c.id === invite.communeId);
    if (
      !commune ||
      d.memberships.some((m) => m.communeId === commune.id && m.userId === user.id && m.active)
    )
      fail('Ya existe una vinculación activa o la comunidad no está disponible.', 409);
    addMembership(d, user, commune, 'COLLABORATOR', invite.permissions, { id: invite.createdBy });
  }
  invite.acceptedAt = now();
  invite.acceptedBy = user.id;
  delete invite.shareToken;
  audit(d, user, 'INVITACION_ACEPTADA', invite.id, {
    communeId: invite.communeId ?? null,
    kind: invite.kind,
  });
  return {
    message:
      invite.kind === 'COMMUNITY'
        ? 'Invitación aceptada. Completa el registro de tu comunidad.'
        : 'Acceso a la comunidad activado.',
  };
}

export function registerIdentity(d, body, hashedPassword = null) {
  if (identityEnabled(d)) {
    fieldsOnly(body, [
      'name',
      'username',
      'accessType',
      'extraAccessTypes',
      'password',
      'invitationToken',
    ]);
    if (
      !text(body.name, 180) ||
      typeof body.password !== 'string' ||
      body.password.length < 12 ||
      body.password.length > 128
    )
      fail('Indica tu nombre y una contraseña de 12 a 128 caracteres.', 422);
    if (!d.communityAccessVersion || d.bootstrap)
      fail('El registro todavía no está habilitado.', 409);
    const username = normalizeUsername(body.username);
    const invite = body.invitationToken ? findInvitation(d, body.invitationToken) : null;
    if (!publicAccessTypes.includes(body.accessType))
      fail('Este tipo de acceso requiere una invitación administrativa.', 403);
    if (
      invite &&
      (invite.username !== username || invite.accessType !== body.accessType || invite.targetUserId)
    )
      fail('Usa el usuario reservado en la invitación. Si ya tienes cuenta, inicia sesión.', 403);
    const extras =
      !invite && Array.isArray(body.extraAccessTypes)
        ? [
            ...new Set(
              body.extraAccessTypes.filter((t) => typeof t === 'string' && t !== body.accessType),
            ),
          ]
        : [];
    if (extras.some((t) => !publicAccessTypes.includes(t)))
      fail('Solo puedes seleccionar roles operativos válidos.', 422);
    const user = {
      id: id(),
      name: body.name.trim(),
      role: 'PENDING',
      entityId: null,
      active: true,
      authVersion: 0,
      identityVersion: 1,
      identityType: body.accessType,
      primaryRole: body.accessType,
      accountState: 'ACTIVE',
      accountVersion: 1,
    };
    addLoginAlias(d, user, body.accessType, username, { invitationId: invite?.id });
    for (const extraType of extras) addLoginAlias(d, user, extraType, username);
    d.users.push(user);
    const credential = {
      userId: user.id,
      active: true,
      ...(hashedPassword ?? passwordRecord(body.password)),
    };
    audit(d, user, 'CUENTA_PERSONAL_REGISTRADA', user.id, {
      accessType: body.accessType,
      ...(extras.length ? { extraAccessTypes: extras } : {}),
    });
    if (invite) acceptInvitation(d, user, body.invitationToken);
    return {
      credential,
      result: { user: publicIdentity(d, responderActor(d, ngoActor(d, communityActor(d, user)))) },
    };
  }
  fieldsOnly(body, ['name', 'email', 'password', 'invitationToken']);
  const email = normalizedEmail(body.email);
  if (
    !text(body.name, 180) ||
    !validEmail(email) ||
    typeof body.password !== 'string' ||
    body.password.length < 12 ||
    body.password.length > 128
  )
    fail('Indica tu nombre, correo y una contraseña de 12 a 128 caracteres.', 422);
  if (!d.communityAccessVersion || d.bootstrap)
    fail('El registro todavía no está habilitado.', 409);
  if (d.users.some((u) => normalizedEmail(u.email) === email))
    fail('Ese correo ya tiene una cuenta. Inicia sesión para continuar.', 409);
  if (body.invitationToken) {
    const invite = findInvitation(d, body.invitationToken);
    if (invite.email !== email) fail('Usa el correo al que se dirigió la invitación.', 403);
  }
  const user = {
    id: id(),
    name: body.name.trim(),
    email,
    role: 'PENDING',
    entityId: null,
    active: true,
    authVersion: 0,
  };
  const credential = {
    userId: user.id,
    email,
    active: true,
    ...(hashedPassword ?? passwordRecord(body.password)),
  };
  d.users.push(user);
  audit(d, user, 'CUENTA_PERSONAL_REGISTRADA', user.id, {});
  if (body.invitationToken) acceptInvitation(d, user, body.invitationToken);
  return { credential, result: { user: publicUser(ngoActor(d, communityActor(d, user))) } };
}

export function activateAdministrator(d, body, hashedPassword = null) {
  fieldsOnly(body, ['token', 'name', 'password']);
  if (
    !d.bootstrap ||
    !sameToken(body.token, d.bootstrap.tokenHash) ||
    Date.parse(d.bootstrap.expiresAt) <= Date.now()
  )
    fail('La configuración inicial no está disponible o el código venció.', 410);
  if (
    !text(body.name, 180) ||
    typeof body.password !== 'string' ||
    body.password.length < 12 ||
    body.password.length > 128
  )
    fail('Indica tu nombre y una contraseña de 12 a 128 caracteres.', 422);
  if (d.users.some((u) => u.role === 'ADMIN' && u.active))
    fail('El superadmin ya está configurado.', 409);
  const user = d.users.find((u) => u.id === d.bootstrap.userId && u.role === 'ADMIN');
  if (!user) fail('Reserva de superadmin inválida.', 409);
  Object.assign(user, {
    name: body.name.trim(),
    active: true,
    authVersion: (user.authVersion ?? 0) + 1,
  });
  if (identityEnabled(d)) user.accountState = 'ACTIVE';
  const credential = {
    userId: user.id,
    email: user.email,
    active: true,
    ...(hashedPassword ?? passwordRecord(body.password)),
  };
  delete d.bootstrap;
  audit(d, user, 'SUPERADMIN_ACTIVADO', user.id, {});
  return { credential, result: { user: publicIdentity(d, user) } };
}

export const communityCommands = new Set([
  'SUBMIT_COMMUNITY',
  'REVIEW_ADMISSION',
  'INVITE_COMMUNITY',
  'INVITE_MEMBER',
  'INVITE_REPRESENTATIVE',
  'REVOKE_INVITATION',
  'ACCEPT_INVITATION',
  'UPDATE_COMMUNITY',
  'SET_COMMUNE_ACTIVE',
  'SAVE_CENTER',
  'SET_CENTER_ACTIVE',
  'UPDATE_MEMBER',
  'TRANSFER_REPRESENTATIVE',
  'SWITCH_COMMUNITY',
]);
export function executeCommunity(d, user, type, body) {
  if (!d.communityAccessVersion)
    fail('Inicializa el registro de comunidades antes de utilizar esta función.', 409);
  if (type === 'SUBMIT_COMMUNITY') {
    assertPersonalAccess(d, user, 'COM');
    fieldsOnly(body, [
      'name',
      'zone',
      'population',
      'position',
      'reference',
      'locationConfirmed',
      'administrativeArea',
    ]);
    if (!personalRoles.includes(user.role))
      fail('Esta cuenta no puede solicitar el registro de una comunidad.', 403);
    const previous = d.admissions.find(
      (a) => a.applicantId === user.id && ['PENDING', 'INVITED'].includes(a.state),
    );
    if (previous?.state === 'PENDING') fail('Tu solicitud de registro ya está en revisión.', 409);
    const data = profile(body, true, true);
    if (d.communes.some((c) => c.active !== false && sameCommunity(c, data)))
      fail(
        'Ya existe una comunidad con ese nombre en esa localidad. Solicita una invitación a su representante.',
        409,
      );
    const admission = previous ?? { id: id(), applicantId: user.id, createdAt: now() };
    admission.profile = data;
    admission.submittedAt = now();
    admission.state = 'PENDING';
    if (!previous) d.admissions.push(admission);
    audit(d, user, 'ALTA_COMUNIDAD_SOLICITADA', admission.id, {});
    if (admission.invitedBy) {
      const authorizer = d.users.find(
        (u) => u.id === admission.invitedBy && u.role === 'ADMIN' && u.active,
      );
      if (!authorizer) fail('La autorización inicial ya no está vigente.', 409);
      return {
        id: admit(d, admission, authorizer).id,
        message: 'Comunidad registrada. Ya puedes gestionar tu equipo y tus centros.',
      };
    }
    return { id: admission.id, message: 'Solicitud de registro enviada al administrador.' };
  }
  if (type === 'REVIEW_ADMISSION') {
    requireRole(user, 'ADMIN');
    fieldsOnly(body, ['id', 'approve', 'reason']);
    const admission = d.admissions.find((a) => a.id === body.id && a.state === 'PENDING');
    if (!admission || typeof body.approve !== 'boolean')
      fail('Esta solicitud ya fue revisada o no existe.', 409);
    if (body.approve) {
      if (d.communes.some((c) => c.active !== false && sameCommunity(c, admission.profile)))
        fail('Ya se registró una comunidad con ese nombre y localidad.', 409);
      return {
        id: admit(d, admission, user).id,
        message: 'Registro aprobado. La comunidad ya puede solicitar ayuda.',
      };
    }
    if (!text(body.reason, 2000)) fail('Indica el motivo del rechazo.', 422);
    Object.assign(admission, {
      state: 'REJECTED',
      reason: body.reason.trim(),
      decidedAt: now(),
      authorizedBy: user.id,
    });
    audit(d, user, 'ALTA_COMUNIDAD_RECHAZADA', admission.id, { reason: admission.reason });
    return { message: 'Registro rechazado. El solicitante podrá consultar el motivo.' };
  }
  if (['INVITE_COMMUNITY', 'INVITE_MEMBER', 'INVITE_REPRESENTATIVE'].includes(type)) {
    const recipientKey = identityEnabled(d) ? 'username' : 'email';
    fieldsOnly(
      body,
      type === 'INVITE_REPRESENTATIVE'
        ? [recipientKey, 'communeId', 'reason']
        : [recipientKey, 'permissions'],
    );
    if (type !== 'INVITE_MEMBER') requireRole(user, 'ADMIN');
    else requireCommunityPermission(d, user, 'members');
    const email = normalizedEmail(body.email),
      granted = type === 'INVITE_MEMBER' ? permissions(body.permissions) : [];
    const recipient = identityEnabled(d) ? invitationRecipient(d, body, 'COM') : { email };
    if (!identityEnabled(d) && !validEmail(email)) fail('Indica un correo válido.', 422);
    if (type === 'INVITE_COMMUNITY' && body.permissions !== undefined)
      fail('El registro no admite permisos del equipo.', 422);
    const commune =
      type === 'INVITE_REPRESENTATIVE' ? d.communes.find((c) => c.id === body.communeId) : null;
    if (type === 'INVITE_REPRESENTATIVE' && (!commune || !text(body.reason, 2000)))
      fail('Comunidad y motivo del relevo obligatorios.', 422);
    if (type === 'INVITE_MEMBER') {
      const actor = communityActor(d, user);
      if (granted.some((p) => !actor.permissions.includes(p)))
        fail('Solo puedes delegar permisos que tienes.', 403);
      if (
        d.memberships.some(
          (m) =>
            m.active &&
            m.communeId === user.entityId &&
            (identityEnabled(d)
              ? m.userId === recipient.targetUserId
              : d.users.some((u) => u.id === m.userId && u.email === email)),
        )
      )
        fail('La persona ya pertenece a esta comunidad.', 409);
    }
    const token = randomBytes(32).toString('hex');
    const invite = {
      id: id(),
      kind:
        type === 'INVITE_COMMUNITY'
          ? 'COMMUNITY'
          : type === 'INVITE_REPRESENTATIVE'
            ? 'REPRESENTATIVE'
            : 'MEMBER',
      ...recipient,
      permissions: granted,
      communeId: commune?.id ?? (type === 'INVITE_MEMBER' ? user.entityId : null),
      ...(commune
        ? { previousRepresentativeId: commune.representativeId, reason: body.reason.trim() }
        : {}),
      tokenHash: tokenDigest(token),
      shareToken: token,
      createdAt: now(),
      expiresAt: new Date(Date.now() + 72 * 3600000).toISOString(),
      createdBy: user.id,
    };
    for (const previous of d.invitations.filter(
      (i) =>
        sameInvitationRecipient(i, invite) &&
        i.kind === invite.kind &&
        i.communeId === invite.communeId &&
        !i.acceptedAt &&
        !i.revokedAt,
    )) {
      previous.revokedAt = now();
      delete previous.shareToken;
    }
    d.invitations.push(invite);
    audit(d, user, 'INVITACION_CREADA', invite.id, {
      kind: invite.kind,
      communeId: invite.communeId,
      ...recipient,
      permissions: granted,
    });
    return { id: invite.id, invitationToken: token, message: 'Enlace de invitación generado.' };
  }
  if (type === 'ACCEPT_INVITATION') {
    fieldsOnly(body, ['token']);
    return acceptInvitation(d, user, body.token);
  }
  if (type === 'REVOKE_INVITATION') {
    fieldsOnly(body, ['id']);
    const invite = d.invitations.find((i) => i.id === body.id);
    if (!invite) fail('Invitación no disponible.', 404);
    if (invite.kind !== 'MEMBER') requireRole(user, 'ADMIN');
    else {
      requireCommunityPermission(d, user, 'members');
      if (invite.communeId !== user.entityId) fail('Invitación no disponible.', 404);
    }
    if (invite.acceptedAt || invite.revokedAt) fail('Esta invitación ya no está pendiente.', 409);
    invite.revokedAt = now();
    delete invite.shareToken;
    audit(d, user, 'INVITACION_REVOCADA', invite.id, {});
    return { message: 'Invitación cancelada.' };
  }
  if (type === 'SWITCH_COMMUNITY') {
    fieldsOnly(body, ['communeId']);
    const membership = d.memberships.find(
      (m) => m.userId === user.id && m.communeId === body.communeId && m.active,
    );
    if (!membership) fail('No perteneces a esa comunidad.', 403);
    Object.assign(
      d.users.find((u) => u.id === user.id),
      { role: 'COM', entityId: membership.communeId },
    );
    return { message: 'Comunidad de trabajo seleccionada.' };
  }
  if (type === 'TRANSFER_REPRESENTATIVE') {
    requireRole(user, 'ADMIN');
    fieldsOnly(body, ['communeId', 'membershipId', 'version', 'reason']);
    const commune = d.communes.find((c) => c.id === body.communeId),
      next = d.memberships.find(
        (m) => m.id === body.membershipId && m.communeId === body.communeId && m.active,
      );
    if (
      !commune ||
      !next ||
      next.role === 'REPRESENTATIVE' ||
      !text(body.reason, 2000) ||
      !d.users.some((u) => u.id === next.userId && u.active)
    )
      fail('Selecciona un integrante activo del equipo e indica el motivo.', 422);
    if (commune.version !== body.version)
      fail('La comunidad cambió. Revisa la representación actual.', 409);
    transferRepresentative(d, commune, next, user, body.reason.trim());
    return { message: 'Representante actualizado.' };
  }
  if (type === 'UPDATE_MEMBER') {
    requireCommunityPermission(d, user, 'members');
    fieldsOnly(body, ['id', 'version', 'active', 'permissions']);
    const member = d.memberships.find(
      (m) => m.id === body.id && m.communeId === user.entityId && m.active,
    );
    if (!member) fail('Integrante del equipo no disponible.', 404);
    if (member.role === 'REPRESENTATIVE' || member.userId === user.id)
      fail(
        'El cambio de representante corresponde al superadmin. No puedes alterar tu propio acceso.',
        403,
      );
    if (member.version !== body.version || typeof body.active !== 'boolean')
      fail('El acceso cambió. Revisa la versión vigente.', 409);
    const granted = permissions(body.permissions),
      actor = communityActor(d, user);
    if (
      granted.some((p) => !actor.permissions.includes(p)) ||
      member.permissions.some((p) => !actor.permissions.includes(p))
    )
      fail('No puedes modificar permisos fuera de tu delegación.', 403);
    Object.assign(member, {
      active: body.active,
      permissions: granted,
      version: member.version + 1,
      updatedAt: now(),
      updatedBy: user.id,
    });
    const person = d.users.find((u) => u.id === member.userId);
    if (!member.active && person.entityId === member.communeId) {
      selectRemainingContext(d, person);
    }
    person.authVersion = (person.authVersion ?? 0) + 1;
    audit(d, user, 'ACCESO_COMUNIDAD_ACTUALIZADO', member.id, {
      userId: member.userId,
      active: member.active,
      permissions: member.permissions,
    });
    return {
      message: member.active
        ? 'Permisos actualizados. El integrante del equipo deberá iniciar sesión de nuevo.'
        : 'Acceso a la comunidad retirado.',
    };
  }
  if (type === 'UPDATE_COMMUNITY') {
    requireCommunityPermission(d, user, 'representative');
    fieldsOnly(body, [
      'version',
      'name',
      'zone',
      'population',
      'position',
      'reference',
      'locationConfirmed',
      'administrativeArea',
    ]);
    const commune = d.communes.find((c) => c.id === user.entityId);
    if (body.version !== commune.version)
      fail('La comunidad cambió. Revisa sus datos actuales.', 409);
    const next = profile(body, Boolean(d.administrativeAccessVersion));
    if (d.communes.some((c) => c.id !== commune.id && sameCommunity(c, next)))
      fail('Ya existe una comunidad con ese nombre y localidad.', 409);
    Object.assign(commune, next, {
      version: commune.version + 1,
      updatedAt: now(),
      updatedBy: user.id,
    });
    audit(d, user, 'COMUNIDAD_ACTUALIZADA', commune.id, { version: commune.version });
    return { message: 'Datos de la comunidad guardados.' };
  }
  if (type === 'SAVE_CENTER') {
    requireCommunityPermission(d, user, 'centers');
    fieldsOnly(body, [
      'id',
      'version',
      'name',
      'function',
      'position',
      'reference',
      'locationConfirmed',
    ]);
    if (!text(body.name, 180))
      fail('Indica el nombre del centro.', 422, { name: 'El nombre es obligatorio.' });
    if (!centerFunctions.includes(body.function))
      fail('Selecciona una función del catálogo.', 422, {
        function: 'Elige Recepción o Distribución.',
      });
    const geography = point(body),
      values = {
        name: body.name.trim(),
        function: body.function.trim(),
        position: geography.position,
        geography,
        updatedAt: now(),
        updatedBy: user.id,
      };
    let center = body.id
      ? d.centers.find((c) => c.id === body.id && c.communeId === user.entityId)
      : null;
    if (body.id && !center) fail('Centro no disponible.', 404);
    if (center && center.version !== body.version)
      fail('El centro cambió. Revisa la versión vigente.', 409);
    const area =
      center?.administrativeArea ??
      d.communes.find((c) => c.id === user.entityId)?.administrativeArea;
    if (area)
      values.administrativeArea = resolveAdministrativeArea(
        administrativeInput(area),
        geography.position,
      );
    if (!center) {
      center = {
        id: id(),
        communeId: user.entityId,
        active: true,
        version: 0,
        createdAt: now(),
        createdBy: user.id,
      };
      d.centers.push(center);
    }
    Object.assign(center, values, { version: center.version + 1 });
    audit(d, user, 'CENTRO_COMUNAL_GUARDADO', center.id, {
      communeId: center.communeId,
      version: center.version,
    });
    return { id: center.id, message: 'Centro guardado.' };
  }
  if (type === 'SET_CENTER_ACTIVE') {
    requireCommunityPermission(d, user, 'centers');
    fieldsOnly(body, ['id', 'version', 'active']);
    const center = d.centers.find((c) => c.id === body.id && c.communeId === user.entityId);
    if (!center) fail('Centro no disponible.', 404);
    if (center.version !== body.version || typeof body.active !== 'boolean')
      fail('El centro cambió. Revisa su estado actual.', 409);
    center.active = body.active;
    center.version++;
    audit(d, user, 'ESTADO_CENTRO_ACTUALIZADO', center.id, { active: center.active });
    return {
      message: center.active
        ? 'Centro habilitado para nuevas solicitudes.'
        : 'Centro desactivado. Los destinos anteriores se conservan.',
    };
  }
  if (type === 'SET_COMMUNE_ACTIVE') {
    requireRole(user, 'ADMIN');
    fieldsOnly(body, ['id', 'version', 'active', 'reason']);
    const commune = d.communes.find((c) => c.id === body.id);
    if (!commune) fail('Comunidad no disponible.', 404);
    if ((commune.version ?? 1) !== body.version)
      fail('La comunidad cambió. Revisa la versión vigente.', 409);
    if (
      typeof body.active !== 'boolean' ||
      body.active === (commune.active !== false) ||
      !text(body.reason, 2000)
    )
      fail('Indica el estado y el motivo del cambio.', 422);
    if (!body.active) {
      const requestIds = new Set(
        d.requests.filter((r) => r.communeId === commune.id).map((r) => r.id),
      );
      const hasOpen =
        d.assignments.some(
          (a) =>
            requestIds.has(a.requestId) &&
            ['RESERVADA', 'SALIDA_AUTORIZADA', 'EN_ENTREGA'].includes(a.state),
        ) ||
        d.dispatches.some(
          (x) =>
            requestIds.has(x.requestId) &&
            !['CANCELADO', 'DEVUELTO', 'CONCILIADO', 'RETIRO_IMPOSIBLE'].includes(x.state) &&
            !d.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
        );
      if (hasOpen) fail('Concilia los aportes o traslados pendientes antes de desactivar.', 409);
    } else {
      const activeRep = d.memberships.some(
        (m) =>
          m.communeId === commune.id &&
          m.active &&
          m.role === 'REPRESENTATIVE' &&
          d.users.some((u) => u.id === m.userId && u.active),
      );
      if (!activeRep) fail('La organización requiere una persona responsable activa.', 409);
      if (
        d.communes.some(
          (c) => c.id !== commune.id && c.active !== false && sameCommunity(c, commune),
        )
      )
        fail('Ya existe otra organización activa con ese nombre en el mismo distrito.', 409);
    }
    commune.active = body.active;
    commune.version = (commune.version ?? 1) + 1;
    for (const member of d.memberships.filter((m) => m.communeId === commune.id && m.active)) {
      const person = d.users.find((u) => u.id === member.userId);
      if (!person) continue;
      person.authVersion = (person.authVersion ?? 0) + 1;
      if (!body.active && person.role === 'COM' && person.entityId === commune.id)
        selectRemainingContext(d, person);
    }
    audit(d, user, 'ORGANIZACION_ESTADO_ACTUALIZADO', commune.id, {
      kind: 'COM',
      active: commune.active,
      reason: body.reason.trim(),
    });
    return { message: commune.active ? 'Comunidad habilitada.' : 'Comunidad desactivada.' };
  }
  fail('Operación desconocida.', 404);
}

export function communityView(d, user) {
  const ownMemberships = d.memberships
    .filter(
      (m) =>
        m.userId === user.id &&
        m.active &&
        d.communes.some((c) => c.id === m.communeId && c.active !== false),
    )
    .map((m) => ({ ...m, communeName: d.communes.find((c) => c.id === m.communeId)?.name }));
  const canManage =
    user.role === 'ADMIN' ||
    (user.role === 'COM' && communityActor(d, user).permissions.includes('members'));
  const team = canManage
    ? d.memberships
        .filter((m) => user.role === 'ADMIN' || m.communeId === user.entityId)
        .map((m) => ({
          ...m,
          person: publicIdentity(
            d,
            d.users.find((u) => u.id === m.userId),
            'COM',
          ),
        }))
    : [];
  const admissions = d.admissions
    .filter((a) => user.role === 'ADMIN' || a.applicantId === user.id)
    .map((a) => ({
      ...a,
      applicant: publicIdentity(
        d,
        d.users.find((u) => u.id === a.applicantId),
        'COM',
      ),
    }));
  const invitations = canManage
    ? d.invitations
        .filter((i) =>
          user.role === 'ADMIN'
            ? i.kind !== 'MEMBER'
            : i.kind === 'MEMBER' && i.communeId === user.entityId,
        )
        .map(({ tokenHash, shareToken, ...i }) => ({
          ...i,
          ...(!i.acceptedAt && !i.revokedAt && Date.parse(i.expiresAt) > Date.now() && shareToken
            ? { shareToken }
            : {}),
        }))
    : [];
  return {
    centerFunctions,
    memberships: ownMemberships,
    team,
    admissions,
    invitations,
    centers: d.centers.filter((c) => user.role === 'COM' && c.communeId === user.entityId),
  };
}

export function validateCommunities(d) {
  if (!d.communityAccessVersion) return;
  for (const key of ['memberships', 'admissions', 'invitations', 'centers'])
    if (!Array.isArray(d[key]) || new Set(d[key].map((r) => r.id)).size !== d[key].length)
      fail('Registro de comunidades inválido.', 500);
  const active = new Set();
  for (const m of d.memberships) {
    if (
      !d.users.some((u) => u.id === m.userId) ||
      !d.communes.some((c) => c.id === m.communeId) ||
      !['REPRESENTATIVE', 'COLLABORATOR'].includes(m.role) ||
      typeof m.active !== 'boolean' ||
      !integer(m.version, 1)
    )
      fail('Membresía inválida.', 500);
    permissions(m.permissions);
    if (m.active) {
      const key = `${m.userId}:${m.communeId}`;
      if (active.has(key)) fail('Membresía activa duplicada.', 500);
      active.add(key);
    }
  }
  for (const c of d.communes) {
    const representatives = d.memberships.filter(
      (m) => m.communeId === c.id && m.active && m.role === 'REPRESENTATIVE',
    );
    if (
      representatives.length !== 1 ||
      representatives[0].userId !== c.representativeId ||
      !coordinates(c.position)
    )
      fail('La comunidad debe conservar un representante y una ubicación válidos.', 500);
  }
  for (const c of d.centers)
    if (
      !d.communes.some((x) => x.id === c.communeId) ||
      !coordinates(c.position) ||
      typeof c.active !== 'boolean'
    )
      fail('Centro con comunidad o ubicación inválida.', 500);
  for (const u of d.users.filter((u) => u.role === 'COM'))
    if (!d.memberships.some((m) => m.userId === u.id && m.communeId === u.entityId && m.active))
      fail('Cuenta sin membresía activa.', 500);
  for (const request of d.requests) {
    const author = request.submittedBy,
      destination = request.destination;
    if (
      !author ||
      !d.users.some((u) => u.id === author.id) ||
      !d.memberships.some(
        (m) =>
          m.userId === author.id &&
          m.communeId === request.communeId &&
          m.id === author.membershipId,
      ) ||
      !destination ||
      destination.communeId !== request.communeId ||
      !coordinates(destination.position)
    )
      fail('Solicitud sin autor o destino trazable.', 500);
  }
}

export function requestDestination(d, user, body) {
  const commune = d.communes.find((c) => c.id === user.entityId);
  if (!d.communityAccessVersion)
    return commune?.position
      ? {
          kind: 'COMMUNITY',
          communeId: commune.id,
          name: commune.name,
          position: [...commune.position],
          reference: commune.geography?.reference ?? commune.zone,
          source: commune.geography?.source ?? 'CATALOGO_LEGADO',
        }
      : null;
  if (body.destinationConfirmed !== true)
    fail('Confirma el lugar de entrega.', 422, {
      destinationConfirmed: 'Confirma el destino de esta solicitud.',
    });
  const center = body.centerId
    ? d.centers.find((c) => c.id === body.centerId && c.communeId === user.entityId && c.active)
    : null;
  if (body.centerId && !center) fail('Selecciona un centro activo de tu comunidad.', 422);
  const place = center ?? commune;
  if (!place || !coordinates(place.position))
    fail('La comunidad necesita una ubicación confirmada.', 409);
  if (body.destinationVersion !== place.version)
    fail('El lugar de entrega cambió. Revisa sus datos y confirma la ubicación actual.', 409);
  return {
    kind: center ? 'CENTER' : 'COMMUNITY',
    communeId: commune.id,
    ...(center ? { centerId: center.id } : {}),
    name: place.name,
    position: [...place.position],
    reference: place.geography.reference,
    source: place.geography.source,
    confirmedAt: now(),
    confirmedBy: user.id,
    ...(place.administrativeArea
      ? { administrativeArea: structuredClone(place.administrativeArea) }
      : {}),
  };
}
