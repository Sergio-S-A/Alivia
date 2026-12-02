import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { audit, fail, id, integer, now, requireRole } from './domain-core.mjs';
import {
  brigadePermissions,
  brigadeHasOpenDispatches,
  eligibleBrigade,
  personalRoles,
  protectBrigadeOperator,
  requireBrigadePermission,
  responderActor,
  responderTables,
} from './responder-access.mjs';
import {
  assertPersonalAccess,
  attachInvitedAccess,
  identityEnabled,
  invitationMatches,
  invitationRecipient,
  publicIdentity,
  sameInvitationRecipient,
} from './identity-access.mjs';
import { selectRemainingContext } from './ngo-access.mjs';
import {
  administrativeInput,
  resolveAdministrativeArea,
  resolveEnrollmentArea,
} from './administrative-territory.mjs';
import { sameOrganizationProfile } from '@alivia/contracts/organization-profile.mjs';

const text = (value, max) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const digest = (value) => createHash('sha256').update(value).digest('hex');
const invitationKinds = ['BRIGADE', 'BRIGADE_MEMBER', 'BRIGADE_RESPONSIBLE', 'SUPERVISOR'];
function only(body, keys) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !keys.includes(k))
  )
    fail('El formulario contiene campos no permitidos.', 422);
}
function permissions(value) {
  if (
    !Array.isArray(value) ||
    new Set(value).size !== value.length ||
    value.some((p) => !brigadePermissions.includes(p))
  )
    fail('Selecciona permisos válidos para la brigada.', 422);
  return [...value];
}
function profile(body, enrollment = false) {
  const fields = {};
  if (!text(body.name, 180)) fields.name = 'Indica el nombre de la brigada (hasta 180 caracteres).';
  if (body.zone != null && (typeof body.zone !== 'string' || body.zone.length > 200))
    fields.zone = 'Indica hasta 200 caracteres para la zona de referencia.';
  if (
    !text(body.contact, 254) ||
    (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.contact.trim()) &&
      (!/^\+?[\d(][\d\s()-]*\d$/.test(body.contact.trim()) ||
        body.contact.replace(/\D/g, '').length < 7 ||
        body.contact.replace(/\D/g, '').length > 15))
  )
    fields.contact = 'Indica un teléfono de 7 a 15 dígitos o un correo de contacto.';
  if (Object.keys(fields).length) fail('Revisa los datos de la brigada.', 422, fields);
  const administrativeArea = enrollment
    ? resolveEnrollmentArea(body.administrativeArea)
    : body.administrativeArea
      ? resolveAdministrativeArea(body.administrativeArea)
      : null;
  if (!administrativeArea && !text(body.zone, 200))
    fail('Indica una zona de referencia o selecciona un distrito.', 422, {
      zone: 'Indica la zona de referencia.',
    });
  return {
    name: body.name.trim(),
    zone: body.zone?.trim() || administrativeArea.districtName,
    contact: body.contact.trim(),
    ...(administrativeArea ? { administrativeArea } : {}),
  };
}
const sameBrigade = (a, b) =>
  a.name.toLocaleLowerCase() === b.name.toLocaleLowerCase() &&
  (a.administrativeArea?.districtCode ?? a.zone ?? '').toLocaleLowerCase() ===
    (b.administrativeArea?.districtCode ?? b.zone ?? '').toLocaleLowerCase();
function addMember(d, person, brigadeId, role, granted, actorId) {
  const member = {
    id: id(),
    userId: person.id,
    brigadeId,
    role,
    permissions: role === 'RESPONSIBLE' ? [...brigadePermissions] : granted,
    active: true,
    version: 1,
    createdAt: now(),
    createdBy: actorId,
  };
  d.brigadeMemberships.push(member);
  if (person.role === 'PENDING') Object.assign(person, { role: 'BRI', entityId: brigadeId });
  return member;
}
function admit(d, admission, actor) {
  resolveEnrollmentArea(administrativeInput(admission.profile?.administrativeArea));
  const person = d.users.find(
    (u) => u.id === admission.applicantId && u.active && personalRoles.includes(u.role),
  );
  if (!person) fail('La cuenta solicitante ya no está disponible.', 409);
  if (d.brigades.some((b) => sameBrigade(b, admission.profile)))
    fail('Ya existe una brigada con ese nombre y zona. Solicita acceso a su equipo.', 409);
  const brigade = {
    ...admission.profile,
    id: id(),
    active: true,
    responsibleId: person.id,
    version: 1,
    registeredAt: now(),
    authorizedBy: actor.id,
  };
  d.brigades.push(brigade);
  addMember(d, person, brigade.id, 'RESPONSIBLE', [], actor.id);
  Object.assign(admission, {
    state: 'APPROVED',
    brigadeId: brigade.id,
    decidedAt: now(),
    authorizedBy: actor.id,
  });
  audit(d, actor, 'BRIGADA_REGISTRADA', brigade.id, {
    admissionId: admission.id,
    responsibleId: person.id,
  });
  return brigade;
}
function transferResponsible(d, brigade, next, actor, reason) {
  const previous = d.brigadeMemberships.find(
    (m) => m.brigadeId === brigade.id && m.active && m.role === 'RESPONSIBLE',
  );
  Object.assign(previous, { role: 'MEMBER', permissions: [], version: previous.version + 1 });
  Object.assign(next, {
    role: 'RESPONSIBLE',
    permissions: [...brigadePermissions],
    version: next.version + 1,
  });
  brigade.responsibleId = next.userId;
  brigade.version = (brigade.version ?? 1) + 1;
  for (const person of d.users.filter((u) => [previous.userId, next.userId].includes(u.id)))
    person.authVersion = (person.authVersion ?? 0) + 1;
  audit(d, actor, 'RESPONSABLE_BRIGADA_CAMBIADO', brigade.id, {
    previousUserId: previous.userId,
    nextUserId: next.userId,
    reason,
  });
}

export function findResponderInvitation(d, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = digest(token),
    invite = d.responderInvitations?.find(
      (i) =>
        typeof i.tokenHash === 'string' &&
        i.tokenHash.length === hash.length &&
        timingSafeEqual(Buffer.from(i.tokenHash), Buffer.from(hash)),
    );
  if (!invite) return null;
  assertInvitationAuthority(d, invite);
  if (invite.acceptedAt || invite.revokedAt || Date.parse(invite.expiresAt) <= Date.now())
    fail('La invitación no está disponible. Solicita un enlace nuevo.', 410);
  return invite;
}
function assertInvitationAuthority(d, invite) {
  const issuer = d.users.find((u) => u.id === invite.createdBy && u.active);
  const brigade = invite.brigadeId ? d.brigades.find((b) => b.id === invite.brigadeId) : null;
  if (
    !issuer ||
    (invite.kind === 'BRIGADE_MEMBER'
      ? !brigade ||
        brigade.active === false ||
        !d.brigadeMemberships.some(
          (m) =>
            m.userId === issuer.id &&
            m.brigadeId === brigade.id &&
            m.active &&
            (m.role === 'RESPONSIBLE' || m.permissions.includes('members')) &&
            invite.permissions.every((p) => m.role === 'RESPONSIBLE' || m.permissions.includes(p)),
        )
      : issuer.role !== 'ADMIN')
  )
    fail('La autorización de esta invitación ya no está vigente.', 410);
  const responsible =
    brigade &&
    d.brigadeMemberships.find(
      (m) => m.brigadeId === brigade.id && m.active && m.role === 'RESPONSIBLE',
    );
  if (
    invite.kind === 'BRIGADE_RESPONSIBLE' &&
    (!responsible ||
      responsible.userId !== invite.previousResponsibleId ||
      responsible.version !== invite.previousResponsibleVersion)
  )
    fail('La responsabilidad de la brigada cambió. Solicita una invitación nueva.', 410);
}
export function acceptResponderInvitation(d, person, invite) {
  if (invite.kind === 'SUPERVISOR') fail('Este tipo de invitación ya no está disponible.', 410);
  if (!personalRoles.includes(person.role) || !invitationMatches(d, person, invite))
    fail('Inicia sesión con la cuenta personal invitada.', 403);
  attachInvitedAccess(d, person, invite);
  if (invite.kind === 'BRIGADE') {
    const previous = d.brigadeAdmissions.find(
      (a) => a.applicantId === person.id && ['PENDING', 'INVITED'].includes(a.state),
    );
    if (previous?.state === 'PENDING') fail('Ya tienes un registro de brigada en revisión.', 409);
    if (previous)
      Object.assign(previous, {
        invitedBy: invite.createdBy,
        invitationId: invite.id,
        reauthorizedAt: now(),
      });
    else
      d.brigadeAdmissions.push({
        id: id(),
        applicantId: person.id,
        state: 'INVITED',
        invitedBy: invite.createdBy,
        invitationId: invite.id,
        createdAt: now(),
      });
  } else {
    const brigade = d.brigades.find((b) => b.id === invite.brigadeId);
    if (!brigade || brigade.active === false) fail('La brigada no está habilitada.', 409);
    let member = d.brigadeMemberships.find(
      (m) => m.userId === person.id && m.brigadeId === brigade.id && m.active,
    );
    if (member && invite.kind === 'BRIGADE_MEMBER')
      fail('La persona ya pertenece a esta brigada.', 409);
    member ??= addMember(d, person, brigade.id, 'MEMBER', invite.permissions, invite.createdBy);
    if (invite.kind === 'BRIGADE_RESPONSIBLE')
      transferResponsible(
        d,
        brigade,
        member,
        d.users.find((u) => u.id === invite.createdBy),
        invite.reason,
      );
  }
  invite.acceptedAt = now();
  invite.acceptedBy = person.id;
  delete invite.shareToken;
  audit(d, person, 'INVITACION_RESPUESTA_ACEPTADA', invite.id, {
    kind: invite.kind,
    brigadeId: invite.brigadeId ?? null,
  });
  return {
    message:
      invite.kind === 'BRIGADE'
        ? 'Invitación aceptada. Completa el registro de tu brigada.'
        : 'Acceso a la brigada activado.',
  };
}

export const responderCommands = new Set([
  'SUBMIT_BRIGADE',
  'REVIEW_BRIGADE',
  'INVITE_BRIGADE',
  'INVITE_BRIGADE_MEMBER',
  'INVITE_BRIGADE_RESPONSIBLE',
  'REVOKE_RESPONDER_INVITATION',
  'UPDATE_BRIGADE_MEMBER',
  'TRANSFER_BRIGADE_RESPONSIBLE',
  'UPDATE_BRIGADE',
  'SET_BRIGADE_ACTIVE',
  'SWITCH_BRIGADE',
]);
export function executeResponder(d, user, type, body) {
  if (!d.responderAccessVersion)
    fail('El registro de brigadas requiere cuentas personales actualizadas.', 409);
  if (type === 'SUBMIT_BRIGADE') {
    assertPersonalAccess(d, user, 'BRI');
    only(body, ['name', 'zone', 'contact', 'administrativeArea']);
    if (!personalRoles.includes(user.role))
      fail('Esta cuenta no puede registrar una brigada.', 403);
    const previous = d.brigadeAdmissions.find(
      (a) => a.applicantId === user.id && ['PENDING', 'INVITED'].includes(a.state),
    );
    if (previous?.state === 'PENDING') fail('El registro de brigada ya está en revisión.', 409);
    const values = profile(body, true);
    if (d.brigades.some((b) => b.active !== false && sameBrigade(b, values)))
      fail('Ya existe una brigada con ese nombre y zona. Solicita acceso a su equipo.', 409);
    const admission = previous ?? { id: id(), applicantId: user.id, createdAt: now() };
    Object.assign(admission, { profile: values, state: 'PENDING' });
    if (!previous) d.brigadeAdmissions.push(admission);
    if (admission.invitedBy) {
      const invite = d.responderInvitations.find((i) => i.id === admission.invitationId);
      if (!invite || invite.revokedAt || Date.parse(invite.expiresAt) <= Date.now())
        fail('La invitación inicial venció o fue cancelada. Solicita una nueva.', 410);
      assertInvitationAuthority(d, invite);
      return {
        id: admit(
          d,
          admission,
          d.users.find((u) => u.id === admission.invitedBy),
        ).id,
        message: 'Brigada registrada. Ya puedes incorporar a tu equipo.',
      };
    }
    audit(d, user, 'REGISTRO_BRIGADA_SOLICITADO', admission.id, {});
    return { id: admission.id, message: 'Registro de brigada enviado al administrador.' };
  }
  if (type === 'REVIEW_BRIGADE') {
    requireRole(user, 'ADMIN');
    only(body, ['id', 'approve', 'reason']);
    const admission = d.brigadeAdmissions.find((a) => a.id === body.id && a.state === 'PENDING');
    if (!admission || typeof body.approve !== 'boolean')
      fail('El registro ya fue revisado o no existe.', 409);
    if (body.approve)
      return { id: admit(d, admission, user).id, message: 'Registro de brigada aprobado.' };
    if (!text(body.reason, 2000))
      fail('Indica el motivo del rechazo.', 422, { reason: 'El motivo es obligatorio.' });
    Object.assign(admission, {
      state: 'REJECTED',
      reason: body.reason.trim(),
      decidedAt: now(),
      authorizedBy: user.id,
    });
    audit(d, user, 'REGISTRO_BRIGADA_RECHAZADO', admission.id, { reason: admission.reason });
    return { message: 'Registro rechazado. La persona solicitante podrá consultar el motivo.' };
  }
  if (['INVITE_BRIGADE', 'INVITE_BRIGADE_MEMBER', 'INVITE_BRIGADE_RESPONSIBLE'].includes(type)) {
    const memberInvite = type === 'INVITE_BRIGADE_MEMBER',
      succession = type === 'INVITE_BRIGADE_RESPONSIBLE';
    const actor = memberInvite
      ? requireBrigadePermission(d, user, 'members')
      : (requireRole(user, 'ADMIN'), user);
    const recipientKey = identityEnabled(d) ? 'username' : 'email';
    only(body, [
      recipientKey,
      ...(memberInvite ? ['permissions'] : succession ? ['brigadeId', 'reason'] : []),
    ]);
    const accessType = 'BRI';
    const recipient = identityEnabled(d)
      ? invitationRecipient(d, body, accessType)
      : {
          email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : '',
          accessType,
        };
    if (!identityEnabled(d) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient.email))
      fail('Indica un correo personal válido.', 422);
    const granted = memberInvite ? permissions(body.permissions) : [];
    if (granted.some((p) => !actor.brigadePermissions.includes(p)))
      fail('Solo puedes delegar permisos que tienes.', 403);
    const brigadeId = memberInvite ? user.entityId : succession ? body.brigadeId : null;
    const brigade = brigadeId
      ? d.brigades.find((b) => b.id === brigadeId && b.active !== false)
      : null;
    if ((memberInvite || succession) && !brigade) fail('Brigada no disponible.', 404);
    const target = recipient.targetUserId ?? d.users.find((u) => u.email === recipient.email)?.id;
    const existing = d.brigadeMemberships.find(
      (m) => m.brigadeId === brigadeId && m.userId === target && m.active,
    );
    if (memberInvite && existing) fail('La persona ya pertenece a esta brigada.', 409);
    if (succession && (!text(body.reason, 2000) || existing?.role === 'RESPONSIBLE'))
      fail('Indica otra persona y el motivo del relevo.', 422);
    const kind = succession ? 'BRIGADE_RESPONSIBLE' : memberInvite ? 'BRIGADE_MEMBER' : 'BRIGADE';
    for (const old of d.responderInvitations.filter(
      (i) =>
        sameInvitationRecipient(i, recipient) &&
        i.kind === kind &&
        i.brigadeId === brigadeId &&
        !i.acceptedAt &&
        !i.revokedAt,
    )) {
      old.revokedAt = now();
      delete old.shareToken;
    }
    const token = randomBytes(32).toString('hex');
    const invite = {
      id: id(),
      kind,
      ...recipient,
      brigadeId,
      permissions: granted,
      tokenHash: digest(token),
      shareToken: token,
      createdAt: now(),
      createdBy: user.id,
      expiresAt: new Date(Date.now() + 72 * 3600000).toISOString(),
      ...(succession
        ? {
            reason: body.reason.trim(),
            previousResponsibleId: d.brigadeMemberships.find(
              (m) => m.brigadeId === brigadeId && m.active && m.role === 'RESPONSIBLE',
            ).userId,
            previousResponsibleVersion: d.brigadeMemberships.find(
              (m) => m.brigadeId === brigadeId && m.active && m.role === 'RESPONSIBLE',
            ).version,
          }
        : {}),
    };
    d.responderInvitations.push(invite);
    audit(d, user, 'INVITACION_RESPUESTA_CREADA', invite.id, {
      kind,
      brigadeId,
      permissions: granted,
    });
    return { id: invite.id, invitationToken: token, message: 'Enlace de invitación generado.' };
  }
  if (type === 'REVOKE_RESPONDER_INVITATION') {
    only(body, ['id']);
    const invite = d.responderInvitations.find((i) => i.id === body.id);
    if (!invite) fail('Invitación no disponible.', 404);
    if (invite.kind === 'BRIGADE_MEMBER') {
      requireBrigadePermission(d, user, 'members');
      if (invite.brigadeId !== user.entityId) fail('Invitación no disponible.', 404);
    } else requireRole(user, 'ADMIN');
    if (invite.acceptedAt || invite.revokedAt) fail('La invitación ya no está pendiente.', 409);
    invite.revokedAt = now();
    delete invite.shareToken;
    audit(d, user, 'INVITACION_RESPUESTA_CANCELADA', invite.id, {});
    return { message: 'Invitación cancelada.' };
  }
  if (type === 'SWITCH_BRIGADE') {
    only(body, ['brigadeId']);
    if (
      !d.brigadeMemberships.some(
        (m) => m.userId === user.id && m.brigadeId === body.brigadeId && m.active,
      ) ||
      !d.brigades.some((b) => b.id === body.brigadeId && b.active !== false)
    )
      fail('Ese espacio de trabajo no está autorizado.', 403);
    Object.assign(
      d.users.find((u) => u.id === user.id),
      { role: 'BRI', entityId: body.brigadeId },
    );
    return { message: 'Espacio de trabajo seleccionado.' };
  }
  if (type === 'UPDATE_BRIGADE_MEMBER') {
    const actor = requireBrigadePermission(d, user, 'members');
    only(body, ['id', 'version', 'active', 'permissions']);
    const member = d.brigadeMemberships.find(
      (m) => m.id === body.id && m.brigadeId === user.entityId && m.active,
    );
    if (!member) fail('Integrante no disponible.', 404);
    if (member.role === 'RESPONSIBLE' || member.userId === user.id)
      fail('No puedes cambiar tu propio acceso ni la responsabilidad de la brigada.', 403);
    if (member.version !== body.version || typeof body.active !== 'boolean')
      fail('El acceso cambió. Revisa su versión vigente.', 409);
    const granted = permissions(body.permissions);
    if ([...granted, ...member.permissions].some((p) => !actor.brigadePermissions.includes(p)))
      fail('No puedes modificar permisos fuera de tu delegación.', 403);
    protectBrigadeOperator(d, member, granted, body.active);
    Object.assign(member, {
      permissions: granted,
      active: body.active,
      version: member.version + 1,
      updatedAt: now(),
      updatedBy: user.id,
    });
    const person = d.users.find((u) => u.id === member.userId);
    if (!member.active && person.role === 'BRI' && person.entityId === member.brigadeId)
      selectRemainingContext(d, person);
    person.authVersion = (person.authVersion ?? 0) + 1;
    audit(d, user, 'ACCESO_BRIGADA_ACTUALIZADO', member.id, {
      userId: person.id,
      active: member.active,
      permissions: granted,
    });
    return {
      message: member.active
        ? 'Permisos actualizados. El integrante debe iniciar sesión de nuevo.'
        : 'Acceso a la brigada retirado.',
    };
  }
  if (type === 'TRANSFER_BRIGADE_RESPONSIBLE') {
    requireRole(user, 'ADMIN');
    only(body, ['brigadeId', 'membershipId', 'version', 'reason']);
    const brigade = d.brigades.find((b) => b.id === body.brigadeId),
      next = d.brigadeMemberships.find(
        (m) =>
          m.id === body.membershipId &&
          m.brigadeId === body.brigadeId &&
          m.active &&
          m.role === 'MEMBER',
      );
    if (
      !brigade ||
      !next ||
      !d.users.some((u) => u.id === next.userId && u.active) ||
      !text(body.reason, 2000)
    )
      fail('Selecciona una persona activa del equipo e indica el motivo.', 422);
    if ((brigade.version ?? 1) !== body.version)
      fail('La brigada cambió. Revisa la versión vigente.', 409);
    transferResponsible(d, brigade, next, user, body.reason.trim());
    return { message: 'Responsable de brigada actualizado.' };
  }
  if (type === 'UPDATE_BRIGADE' || type === 'SET_BRIGADE_ACTIVE') {
    if (type === 'UPDATE_BRIGADE') requireBrigadePermission(d, user, 'responsible');
    else requireRole(user, 'ADMIN');
    only(
      body,
      type === 'UPDATE_BRIGADE'
        ? ['version', 'name', 'zone', 'contact', 'administrativeArea']
        : ['id', 'version', 'active', 'reason'],
    );
    const brigade = d.brigades.find(
      (b) => b.id === (type === 'UPDATE_BRIGADE' ? user.entityId : body.id),
    );
    if (!brigade) fail('Brigada no disponible.', 404);
    if ((brigade.version ?? 1) !== body.version)
      fail('La brigada cambió. Revisa la versión vigente.', 409);
    if (type === 'UPDATE_BRIGADE') {
      const next = profile(body);
      if (sameOrganizationProfile(brigade, next))
        return { message: 'No hay cambios para guardar.', unchanged: true };
      if (d.brigades.some((b) => b.id !== brigade.id && b.active !== false && sameBrigade(b, next)))
        fail('Ya existe una brigada con ese nombre y zona.', 409);
      delete brigade.administrativeArea;
      Object.assign(brigade, next);
    } else {
      if (
        typeof body.active !== 'boolean' ||
        body.active === (brigade.active !== false) ||
        !text(body.reason, 2000)
      )
        fail('Indica el estado y el motivo del cambio.', 422);
      if (!body.active && brigadeHasOpenDispatches(d, brigade.id))
        fail(
          'La brigada tiene traslados o custodia pendientes. Resuélvelos antes de desactivarla.',
          409,
        );
      brigade.active = body.active;
      for (const member of d.brigadeMemberships.filter(
        (m) => m.brigadeId === brigade.id && m.active,
      )) {
        const person = d.users.find((u) => u.id === member.userId);
        person.authVersion = (person.authVersion ?? 0) + 1;
        if (!body.active && person.role === 'BRI' && person.entityId === brigade.id)
          selectRemainingContext(d, person);
      }
    }
    brigade.version = (brigade.version ?? 1) + 1;
    audit(d, user, type, brigade.id, {
      version: brigade.version,
      active: brigade.active,
      ...(body.reason ? { reason: body.reason.trim() } : {}),
    });
    return {
      message:
        type === 'UPDATE_BRIGADE'
          ? 'Datos de la brigada guardados.'
          : body.active
            ? 'Brigada habilitada.'
            : 'Brigada desactivada.',
    };
  }
  fail('Operación desconocida.', 404);
}

export function responderView(d, user) {
  const admin = user.role === 'ADMIN',
    manage =
      admin ||
      (user.role === 'BRI' && responderActor(d, user).brigadePermissions.includes('members'));
  return {
    responderAccessVersion: 1,
    brigadeMemberships: d.brigadeMemberships
      .filter(
        (m) =>
          m.userId === user.id &&
          m.active &&
          d.brigades.some((b) => b.id === m.brigadeId && b.active !== false),
      )
      .map((m) => ({ ...m, brigadeName: d.brigades.find((b) => b.id === m.brigadeId)?.name })),
    brigadeTeam: manage
      ? d.brigadeMemberships
          .filter((m) => admin || m.brigadeId === user.entityId)
          .map((m) => ({
            ...m,
            person: publicIdentity(
              d,
              d.users.find((u) => u.id === m.userId),
              'BRI',
            ),
          }))
      : [],
    brigadeAdmissions: d.brigadeAdmissions
      .filter((a) => admin || a.applicantId === user.id)
      .map((a) => ({
        ...a,
        applicant: publicIdentity(
          d,
          d.users.find((u) => u.id === a.applicantId),
          'BRI',
        ),
      })),
    responderInvitations: manage
      ? d.responderInvitations
          .filter((i) =>
            admin
              ? ['BRIGADE', 'BRIGADE_RESPONSIBLE'].includes(i.kind)
              : i.brigadeId === user.entityId && i.kind === 'BRIGADE_MEMBER',
          )
          .map(({ tokenHash, shareToken, ...i }) => ({
            ...i,
            ...(!i.acceptedAt && !i.revokedAt && Date.parse(i.expiresAt) > Date.now() && shareToken
              ? { shareToken }
              : {}),
          }))
      : [],
    eligibleBrigadeIds: ['ADMIN', 'ONG', 'BRI'].includes(user.role)
      ? d.brigades.filter((b) => eligibleBrigade(d, b.id)).map((b) => b.id)
      : [],
  };
}
export function validateResponderAccess(d) {
  if (!d.responderAccessVersion) return;
  for (const key of responderTables)
    if (!Array.isArray(d[key]) || new Set(d[key].map((r) => r.id)).size !== d[key].length)
      fail('Registro de brigadas y supervisión inválido.', 500);
  const active = new Set();
  for (const m of d.brigadeMemberships) {
    if (
      !d.users.some((u) => u.id === m.userId) ||
      !d.brigades.some((b) => b.id === m.brigadeId) ||
      !['RESPONSIBLE', 'MEMBER'].includes(m.role) ||
      typeof m.active !== 'boolean' ||
      !integer(m.version, 1)
    )
      fail('Membresía de brigada inválida.', 500);
    permissions(m.permissions);
    if (m.active) {
      const key = `${m.userId}:${m.brigadeId}`;
      if (active.has(key)) fail('Membresía de brigada duplicada.', 500);
      active.add(key);
    }
  }
  for (const brigade of d.brigades) {
    const owners = d.brigadeMemberships.filter(
      (m) => m.brigadeId === brigade.id && m.active && m.role === 'RESPONSIBLE',
    );
    if (
      owners.length !== 1 ||
      (brigade.responsibleId && brigade.responsibleId !== owners[0].userId)
    )
      fail('La brigada debe conservar un responsable.', 500);
  }
  const supervisors = new Set();
  for (const a of d.supervisionAccesses) {
    if (
      !d.users.some((u) => u.id === a.userId) ||
      typeof a.active !== 'boolean' ||
      !integer(a.version, 1)
    )
      fail('Acceso de supervisión inválido.', 500);
    if (a.active) {
      if (supervisors.has(a.userId)) fail('Acceso de supervisión duplicado.', 500);
      supervisors.add(a.userId);
    }
  }
  for (const a of d.brigadeAdmissions)
    if (
      !d.users.some((u) => u.id === a.applicantId) ||
      !['PENDING', 'INVITED', 'APPROVED', 'REJECTED'].includes(a.state) ||
      (a.state === 'APPROVED' && !d.brigades.some((b) => b.id === a.brigadeId))
    )
      fail('Registro de brigada inválido.', 500);
  for (const i of d.responderInvitations)
    if (
      !invitationKinds.includes(i.kind) ||
      !d.users.some((u) => u.id === i.createdBy) ||
      (i.brigadeId && !d.brigades.some((b) => b.id === i.brigadeId)) ||
      !Number.isFinite(Date.parse(i.expiresAt))
    )
      fail('Invitación de respuesta inválida.', 500);
  for (const person of d.users.filter((u) => u.role === 'BRI'))
    if (
      !d.brigadeMemberships.some(
        (m) => m.userId === person.id && m.brigadeId === person.entityId && m.active,
      )
    )
      fail('Cuenta sin membresía de brigada.', 500);
  for (const person of d.users.filter((u) => u.role === 'DC'))
    if (!d.supervisionAccesses.some((a) => a.userId === person.id && a.active))
      fail('Cuenta sin acceso de supervisión.', 500);
}
