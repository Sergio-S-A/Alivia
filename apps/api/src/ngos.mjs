import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { fail, id, now, audit, integer, requireRole } from './domain-core.mjs';
import {
  ngoActor,
  ngoPermissions,
  requireNgoPermission,
  selectRemainingContext,
} from './ngo-access.mjs';
import { administrativeInput, resolveEnrollmentArea } from './administrative-territory.mjs';
import {
  assertPersonalAccess,
  attachInvitedAccess,
  identityEnabled,
  invitationMatches,
  invitationRecipient,
  publicIdentity,
  sameInvitationRecipient,
} from './identity-access.mjs';
import { personalRoles } from './responder-access.mjs';
import { sameOrganizationProfile } from '@alivia/contracts/organization-profile.mjs';

const text = (value, max) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const emailOf = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const digest = (value) => createHash('sha256').update(value).digest('hex');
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
    value.some((p) => !ngoPermissions.includes(p))
  )
    fail('Selecciona permisos válidos para la ONG.', 422);
  return [...value];
}
function profile(body) {
  const fields = {};
  for (const [key, label, max] of [
    ['name', 'nombre de la ONG', 180],
    ['zone', 'localidad', 200],
    ['contact', 'contacto institucional', 254],
  ])
    if (!text(body[key], max)) fields[key] = `Indica ${label} (hasta ${max} caracteres).`;
  if (
    text(body.contact, 254) &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.contact.trim()) &&
    !/^\+?[\d(][\d\s()-]*\d$/.test(body.contact.trim())
  )
    fields.contact = 'Indica un correo o teléfono de contacto.';
  if (
    text(body.contact, 254) &&
    !body.contact.includes('@') &&
    (body.contact.replace(/\D/g, '').length < 7 || body.contact.replace(/\D/g, '').length > 15)
  )
    fields.contact = 'Indica un teléfono de 7 a 15 dígitos, o un correo.';
  if (Object.keys(fields).length) fail('Revisa los datos de la ONG.', 422, fields);
  return { name: body.name.trim(), zone: body.zone.trim(), contact: body.contact.trim() };
}
function warehousePlace(body) {
  const fields = {};
  if (!text(body.name, 180)) fields.name = 'Indica el nombre del almacén.';
  if (
    !Array.isArray(body.position) ||
    body.position.length !== 2 ||
    !body.position.every(Number.isFinite) ||
    Math.abs(body.position[0]) > 90 ||
    Math.abs(body.position[1]) > 180
  )
    fields.position = 'Selecciona coordenadas válidas.';
  else if (body.locationConfirmed !== true) fields.position = 'Confirma la ubicación del almacén.';
  if (!text(body.reference, 600)) fields.reference = 'Indica una dirección o referencia.';
  if (Object.keys(fields).length) fail('Revisa los datos del almacén.', 422, fields);
  return {
    name: body.name.trim(),
    position: [...body.position],
    geography: {
      position: [...body.position],
      source: 'DECLARADA_POR_USUARIO',
      reference: body.reference.trim(),
      confirmedAt: now(),
    },
  };
}
const sameName = (a, b) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
function addMember(d, user, ngo, role, granted, actorId) {
  const member = {
    id: id(),
    userId: user.id,
    ngoId: ngo.id,
    role,
    permissions: role === 'RESPONSIBLE' ? [...ngoPermissions] : granted,
    active: true,
    version: 1,
    createdAt: now(),
    createdBy: actorId,
  };
  d.ngoMemberships.push(member);
  if (user.role === 'PENDING') Object.assign(user, { role: 'ONG', entityId: ngo.id });
  return member;
}
function admit(d, admission, actor) {
  resolveEnrollmentArea(administrativeInput(admission.profile?.administrativeArea));
  const person = d.users.find((u) => u.id === admission.applicantId && u.active);
  if (!person || !personalRoles.includes(person.role))
    fail('La cuenta solicitante ya no está disponible.', 409);
  if (
    d.ngos.some(
      (n) =>
        n.active !== false &&
        sameName(n.name, admission.profile.name) &&
        sameName(n.zone ?? '', admission.profile.zone),
    )
  )
    fail('Ya existe una ONG con ese nombre y localidad. Solicita acceso a su equipo.', 409);
  const ngo = {
    ...admission.profile,
    id: id(),
    short: admission.profile.name,
    responsibleId: person.id,
    version: 1,
    registeredAt: now(),
    authorizedBy: actor.id,
  };
  d.ngos.push(ngo);
  addMember(d, person, ngo, 'RESPONSIBLE', [], actor.id);
  Object.assign(admission, {
    state: 'APPROVED',
    ngoId: ngo.id,
    decidedAt: now(),
    authorizedBy: actor.id,
  });
  audit(d, actor, 'ONG_REGISTRADA', ngo.id, {
    admissionId: admission.id,
    responsibleId: person.id,
  });
  return ngo;
}
export function findNgoInvitation(d, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = digest(token),
    invite = d.ngoInvitations?.find(
      (i) =>
        typeof i.tokenHash === 'string' &&
        i.tokenHash.length === hash.length &&
        timingSafeEqual(Buffer.from(i.tokenHash), Buffer.from(hash)),
    );
  if (!invite) return null;
  if (invite.acceptedAt || invite.revokedAt || Date.parse(invite.expiresAt) <= Date.now())
    fail('La invitación no está disponible. Solicita un enlace nuevo.', 410);
  const issuer = d.users.find((u) => u.id === invite.createdBy && u.active);
  const member = d.ngoMemberships.find(
    (m) => m.userId === issuer?.id && m.ngoId === invite.ngoId && m.active,
  );
  if (
    !issuer ||
    (invite.kind === 'NGO'
      ? issuer.role !== 'ADMIN'
      : !member ||
        !(member.role === 'RESPONSIBLE' || member.permissions.includes('members')) ||
        invite.permissions.some(
          (p) => !(member.role === 'RESPONSIBLE' || member.permissions.includes(p)),
        ))
  )
    fail('La autorización de esta invitación ya no está vigente.', 410);
  return invite;
}
export function acceptNgoInvitation(d, user, invite) {
  if (!invitationMatches(d, user, invite) || !personalRoles.includes(user.role))
    fail('Inicia sesión con la cuenta personal invitada.', 403);
  attachInvitedAccess(d, user, invite);
  if (invite.kind === 'NGO') {
    if (
      d.ngoAdmissions.some(
        (a) => a.applicantId === user.id && ['PENDING', 'INVITED'].includes(a.state),
      )
    )
      fail('Ya tienes un registro de ONG en curso.', 409);
    d.ngoAdmissions.push({
      id: id(),
      applicantId: user.id,
      state: 'INVITED',
      invitedBy: invite.createdBy,
      invitationId: invite.id,
      createdAt: now(),
    });
  } else {
    const ngo = d.ngos.find((n) => n.id === invite.ngoId);
    if (
      !ngo ||
      d.ngoMemberships.some((m) => m.userId === user.id && m.ngoId === ngo.id && m.active)
    )
      fail('La persona ya pertenece a esta ONG o la ONG no está disponible.', 409);
    addMember(d, user, ngo, 'MEMBER', invite.permissions, invite.createdBy);
  }
  invite.acceptedAt = now();
  invite.acceptedBy = user.id;
  delete invite.shareToken;
  audit(d, user, 'INVITACION_ONG_ACEPTADA', invite.id, {
    ngoId: invite.ngoId ?? null,
    kind: invite.kind,
  });
  return {
    message:
      invite.kind === 'NGO'
        ? 'Invitación aceptada. Completa el registro de tu ONG.'
        : 'Acceso al equipo de la ONG activado.',
  };
}
export const ngoCommands = new Set([
  'SUBMIT_NGO',
  'REVIEW_NGO',
  'INVITE_NGO',
  'INVITE_NGO_MEMBER',
  'REVOKE_NGO_INVITATION',
  'UPDATE_NGO_MEMBER',
  'TRANSFER_NGO_RESPONSIBLE',
  'UPDATE_NGO',
  'SET_NGO_ACTIVE',
  'SAVE_WAREHOUSE',
  'SET_WAREHOUSE_ACTIVE',
  'SWITCH_NGO',
]);
export function executeNgo(d, user, type, body) {
  if (!d.ngoAccessVersion || !d.communityAccessVersion)
    fail('El registro de ONG requiere una instalación operativa con cuentas personales.', 409);
  if (type === 'SUBMIT_NGO') {
    assertPersonalAccess(d, user, 'ONG');
    only(body, ['name', 'zone', 'contact', 'administrativeArea']);
    if (!personalRoles.includes(user.role))
      fail('Esta cuenta no puede solicitar el registro de una ONG.', 403);
    const previous = d.ngoAdmissions.find(
      (a) => a.applicantId === user.id && ['PENDING', 'INVITED'].includes(a.state),
    );
    if (previous?.state === 'PENDING') fail('El registro de ONG ya está en revisión.', 409);
    const administrativeArea = resolveEnrollmentArea(body.administrativeArea);
    const values = {
      ...profile({ ...body, zone: administrativeArea.districtName }),
      administrativeArea,
    };
    if (
      d.ngos.some(
        (n) =>
          n.active !== false &&
          sameName(n.name, values.name) &&
          sameName(n.zone ?? '', values.zone),
      )
    )
      fail('Ya existe una ONG con ese nombre y localidad. Solicita acceso a su equipo.', 409);
    const admission = previous ?? { id: id(), applicantId: user.id, createdAt: now() };
    admission.profile = values;
    admission.state = 'PENDING';
    admission.submittedAt = now();
    if (!previous) d.ngoAdmissions.push(admission);
    audit(d, user, 'REGISTRO_ONG_SOLICITADO', admission.id, {});
    if (admission.invitedBy) {
      const issuer = d.users.find(
        (u) => u.id === admission.invitedBy && u.role === 'ADMIN' && u.active,
      );
      if (!issuer) fail('La autorización inicial ya no está vigente.', 409);
      return {
        id: admit(d, admission, issuer).id,
        message: 'ONG registrada. Configura su primer almacén.',
      };
    }
    return { id: admission.id, message: 'Registro de ONG enviado al administrador.' };
  }
  if (type === 'REVIEW_NGO') {
    requireRole(user, 'ADMIN');
    only(body, ['id', 'approve', 'reason']);
    const admission = d.ngoAdmissions.find((a) => a.id === body.id && a.state === 'PENDING');
    if (!admission || typeof body.approve !== 'boolean')
      fail('El registro ya fue revisado o no existe.', 409);
    if (body.approve)
      return { id: admit(d, admission, user).id, message: 'Registro de ONG aprobado.' };
    if (!text(body.reason, 2000))
      fail('Indica el motivo del rechazo.', 422, { reason: 'El motivo es obligatorio.' });
    Object.assign(admission, {
      state: 'REJECTED',
      reason: body.reason.trim(),
      decidedAt: now(),
      authorizedBy: user.id,
    });
    audit(d, user, 'REGISTRO_ONG_RECHAZADO', admission.id, { reason: admission.reason });
    return { message: 'Registro de ONG rechazado. El solicitante podrá consultar el motivo.' };
  }
  if (['INVITE_NGO', 'INVITE_NGO_MEMBER'].includes(type)) {
    const recipientKey = identityEnabled(d) ? 'username' : 'email';
    only(body, type === 'INVITE_NGO' ? [recipientKey] : [recipientKey, 'permissions']);
    const actor =
      type === 'INVITE_NGO'
        ? (requireRole(user, 'ADMIN'), user)
        : requireNgoPermission(d, user, 'members');
    const email = emailOf(body.email),
      granted = type === 'INVITE_NGO_MEMBER' ? permissions(body.permissions) : [];
    const recipient = identityEnabled(d) ? invitationRecipient(d, body, 'ONG') : { email };
    if (!identityEnabled(d) && (!text(email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
      fail('Indica un correo personal válido.', 422, { email: 'Revisa el correo.' });
    if (granted.some((p) => !actor.ngoPermissions.includes(p)))
      fail('Solo puedes delegar permisos que tienes.', 403);
    if (
      type === 'INVITE_NGO_MEMBER' &&
      d.ngoMemberships.some(
        (m) =>
          m.ngoId === user.entityId &&
          m.active &&
          (identityEnabled(d)
            ? m.userId === recipient.targetUserId
            : d.users.some((u) => u.id === m.userId && u.email === email)),
      )
    )
      fail('La persona ya pertenece a esta ONG.', 409);
    const token = randomBytes(32).toString('hex'),
      kind = type === 'INVITE_NGO' ? 'NGO' : 'NGO_MEMBER',
      ngoId = kind === 'NGO' ? null : user.entityId;
    for (const previous of d.ngoInvitations.filter(
      (i) =>
        sameInvitationRecipient(i, recipient) &&
        i.kind === kind &&
        i.ngoId === ngoId &&
        !i.acceptedAt &&
        !i.revokedAt,
    )) {
      previous.revokedAt = now();
      delete previous.shareToken;
    }
    const invite = {
      id: id(),
      kind,
      ...recipient,
      ngoId,
      permissions: granted,
      tokenHash: digest(token),
      shareToken: token,
      createdAt: now(),
      createdBy: user.id,
      expiresAt: new Date(Date.now() + 72 * 3600000).toISOString(),
    };
    d.ngoInvitations.push(invite);
    audit(d, user, 'INVITACION_ONG_CREADA', invite.id, { kind, ngoId, permissions: granted });
    return { id: invite.id, invitationToken: token, message: 'Enlace de invitación generado.' };
  }
  if (type === 'REVOKE_NGO_INVITATION') {
    only(body, ['id']);
    const invite = d.ngoInvitations.find((i) => i.id === body.id);
    if (!invite) fail('Invitación no disponible.', 404);
    if (invite.kind === 'NGO') requireRole(user, 'ADMIN');
    else {
      requireNgoPermission(d, user, 'members');
      if (invite.ngoId !== user.entityId) fail('Invitación no disponible.', 404);
    }
    if (invite.acceptedAt || invite.revokedAt) fail('La invitación ya no está pendiente.', 409);
    invite.revokedAt = now();
    delete invite.shareToken;
    audit(d, user, 'INVITACION_ONG_CANCELADA', invite.id, {});
    return { message: 'Invitación cancelada.' };
  }
  if (type === 'SWITCH_NGO') {
    only(body, ['ngoId']);
    if (!d.ngoMemberships.some((m) => m.userId === user.id && m.ngoId === body.ngoId && m.active))
      fail('No perteneces a esta ONG.', 403);
    Object.assign(
      d.users.find((u) => u.id === user.id),
      { role: 'ONG', entityId: body.ngoId },
    );
    return { message: 'ONG de trabajo seleccionada.' };
  }
  if (type === 'UPDATE_NGO_MEMBER') {
    const actor = requireNgoPermission(d, user, 'members');
    only(body, ['id', 'version', 'permissions', 'active']);
    const member = d.ngoMemberships.find(
      (m) => m.id === body.id && m.ngoId === user.entityId && m.active,
    );
    if (!member) fail('Integrante de ONG no disponible.', 404);
    if (member.role === 'RESPONSIBLE' || member.userId === user.id)
      fail('No puedes cambiar tu propio acceso ni la responsabilidad de la ONG.', 403);
    if (member.version !== body.version || typeof body.active !== 'boolean')
      fail('El acceso cambió. Revisa la versión vigente.', 409);
    const granted = permissions(body.permissions);
    if ([...granted, ...member.permissions].some((p) => !actor.ngoPermissions.includes(p)))
      fail('No puedes modificar permisos fuera de tu delegación.', 403);
    Object.assign(member, {
      permissions: granted,
      active: body.active,
      version: member.version + 1,
      updatedAt: now(),
      updatedBy: user.id,
    });
    const person = d.users.find((u) => u.id === member.userId);
    if (!member.active && person.role === 'ONG' && person.entityId === member.ngoId)
      selectRemainingContext(d, person);
    person.authVersion = (person.authVersion ?? 0) + 1;
    audit(d, user, 'ACCESO_ONG_ACTUALIZADO', member.id, {
      active: member.active,
      permissions: granted,
      userId: person.id,
    });
    return {
      message: member.active
        ? 'Permisos actualizados. El integrante debe iniciar sesión de nuevo.'
        : 'Acceso a la ONG retirado.',
    };
  }
  if (type === 'TRANSFER_NGO_RESPONSIBLE') {
    requireRole(user, 'ADMIN');
    only(body, ['ngoId', 'membershipId', 'version', 'reason']);
    const ngo = d.ngos.find((n) => n.id === body.ngoId),
      next = d.ngoMemberships.find(
        (m) =>
          m.id === body.membershipId && m.ngoId === body.ngoId && m.active && m.role === 'MEMBER',
      );
    if (
      !ngo ||
      !next ||
      !d.users.some((u) => u.id === next.userId && u.active) ||
      !text(body.reason, 2000)
    )
      fail('Selecciona una persona activa del equipo e indica el motivo.', 422);
    if ((ngo.version ?? 1) !== body.version)
      fail('La ONG cambió. Revisa su responsable actual.', 409);
    const previous = d.ngoMemberships.find(
      (m) => m.ngoId === ngo.id && m.active && m.role === 'RESPONSIBLE',
    );
    Object.assign(previous, { role: 'MEMBER', permissions: [], version: previous.version + 1 });
    Object.assign(next, {
      role: 'RESPONSIBLE',
      permissions: [...ngoPermissions],
      version: next.version + 1,
    });
    ngo.responsibleId = next.userId;
    ngo.version = (ngo.version ?? 1) + 1;
    for (const person of d.users.filter((u) => [previous.userId, next.userId].includes(u.id)))
      person.authVersion = (person.authVersion ?? 0) + 1;
    audit(d, user, 'RESPONSABLE_ONG_CAMBIADO', ngo.id, {
      previousUserId: previous.userId,
      nextUserId: next.userId,
      reason: body.reason.trim(),
    });
    return { message: 'Responsable de ONG actualizado.' };
  }
  if (type === 'UPDATE_NGO') {
    requireNgoPermission(d, user, 'responsible');
    only(body, ['name', 'zone', 'contact', 'version']);
    const ngo = d.ngos.find((n) => n.id === user.entityId);
    if (body.version !== (ngo.version ?? 1)) fail('La ONG cambió. Revisa sus datos actuales.', 409);
    const next = profile(body);
    if (sameOrganizationProfile(ngo, { ...next, administrativeArea: ngo.administrativeArea }))
      return { message: 'No hay cambios para guardar.', unchanged: true };
    if (
      d.ngos.some(
        (n) => n.id !== ngo.id && sameName(n.name, next.name) && sameName(n.zone ?? '', next.zone),
      )
    )
      fail('Ya existe una ONG con ese nombre y localidad.', 409);
    Object.assign(ngo, next, { short: next.name, version: (ngo.version ?? 1) + 1 });
    audit(d, user, 'ONG_ACTUALIZADA', ngo.id, { version: ngo.version });
    return { message: 'Datos de la ONG guardados.' };
  }
  if (['SAVE_WAREHOUSE', 'SET_WAREHOUSE_ACTIVE'].includes(type)) {
    requireNgoPermission(d, user, 'inventory');
    only(
      body,
      type === 'SAVE_WAREHOUSE'
        ? ['id', 'version', 'name', 'position', 'reference', 'locationConfirmed']
        : ['id', 'version', 'active'],
    );
    let warehouse = body.id
      ? d.warehouses.find((w) => w.id === body.id && w.ngoId === user.entityId)
      : null;
    if (body.id && !warehouse) fail('Almacén no disponible.', 404);
    if (warehouse && body.version !== (warehouse.version ?? 1))
      fail('El almacén cambió. Revisa la versión vigente.', 409);
    if (type === 'SET_WAREHOUSE_ACTIVE') {
      if (!warehouse || typeof body.active !== 'boolean')
        fail('Selecciona un almacén y estado válidos.', 422);
      if (
        !body.active &&
        (d.lots.some((l) => l.warehouseId === warehouse.id && (l.physical > 0 || l.reserved > 0)) ||
          d.assignments.some(
            (a) =>
              a.warehouseId === warehouse.id &&
              ['RESERVADA', 'SALIDA_AUTORIZADA', 'EN_ENTREGA'].includes(a.state),
          ) ||
          d.dispatches.some(
            (x) =>
              x.warehouseId === warehouse.id &&
              !['CANCELADO', 'DEVUELTO', 'CONCILIADO', 'RETIRO_IMPOSIBLE'].includes(x.state) &&
              !d.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
          ))
      )
        fail(
          'El almacén conserva existencias o entregas pendientes. Resuélvelas antes de desactivarlo.',
          409,
        );
      warehouse.active = body.active;
    } else {
      const values = warehousePlace(body);
      if (
        warehouse &&
        (d.assignments.some(
          (a) => a.warehouseId === warehouse.id && a.state === 'RESERVADA' && a.preparedAt,
        ) ||
          d.dispatches.some(
            (x) =>
              x.warehouseId === warehouse.id &&
              !d.receipts.some((r) => r.dispatchId === x.id && r.final !== false) &&
              !['CANCELADO', 'DEVUELTO', 'CONCILIADO', 'RETIRO_IMPOSIBLE'].includes(x.state),
          )) &&
        warehouse.position.some((v, i) => v !== values.position[i])
      )
        fail('Resuelve las entregas pendientes antes de cambiar el punto de salida.', 409);
      if (!warehouse) {
        warehouse = { id: id(), ngoId: user.entityId, active: true, version: 0, createdAt: now() };
        d.warehouses.push(warehouse);
      }
      Object.assign(warehouse, values);
    }
    warehouse.version = (warehouse.version ?? 1) + 1;
    const ngo = d.ngos.find((n) => n.id === user.entityId);
    ngo.warehouseId ??= warehouse.id;
    audit(
      d,
      user,
      type === 'SAVE_WAREHOUSE' ? 'ALMACEN_GUARDADO' : 'ESTADO_ALMACEN_ACTUALIZADO',
      warehouse.id,
      { version: warehouse.version, active: warehouse.active },
    );
    return {
      id: warehouse.id,
      message:
        type === 'SAVE_WAREHOUSE'
          ? 'Almacén guardado.'
          : warehouse.active
            ? 'Almacén habilitado.'
            : 'Almacén desactivado.',
    };
  }
  if (type === 'SET_NGO_ACTIVE') {
    requireRole(user, 'ADMIN');
    only(body, ['id', 'version', 'active', 'reason']);
    const ngo = d.ngos.find((n) => n.id === body.id);
    if (!ngo) fail('ONG no disponible.', 404);
    if ((ngo.version ?? 1) !== body.version) fail('La ONG cambió. Revisa la versión vigente.', 409);
    if (
      typeof body.active !== 'boolean' ||
      body.active === (ngo.active !== false) ||
      !text(body.reason, 2000)
    )
      fail('Indica el estado y el motivo del cambio.', 422);
    if (!body.active) {
      const hasOpen =
        d.assignments.some(
          (a) =>
            a.ngoId === ngo.id &&
            ['RESERVADA', 'SALIDA_AUTORIZADA', 'EN_ENTREGA'].includes(a.state),
        ) ||
        d.dispatches.some(
          (x) =>
            x.ngoId === ngo.id &&
            !['CANCELADO', 'DEVUELTO', 'CONCILIADO', 'RETIRO_IMPOSIBLE'].includes(x.state) &&
            !d.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
        );
      if (hasOpen) fail('Concilia los aportes o traslados pendientes antes de desactivar.', 409);
    } else {
      const activeResp = d.ngoMemberships.some(
        (m) =>
          m.ngoId === ngo.id &&
          m.active &&
          m.role === 'RESPONSIBLE' &&
          d.users.some((u) => u.id === m.userId && u.active),
      );
      if (!activeResp) fail('La organización requiere una persona responsable activa.', 409);
      if (
        d.ngos.some(
          (n) =>
            n.id !== ngo.id &&
            n.active !== false &&
            sameName(n.name, ngo.name) &&
            sameName(n.zone ?? '', ngo.zone ?? ''),
        )
      )
        fail('Ya existe otra organización activa con ese nombre en el mismo distrito.', 409);
    }
    ngo.active = body.active;
    ngo.version = (ngo.version ?? 1) + 1;
    for (const member of d.ngoMemberships.filter((m) => m.ngoId === ngo.id && m.active)) {
      const person = d.users.find((u) => u.id === member.userId);
      if (!person) continue;
      person.authVersion = (person.authVersion ?? 0) + 1;
      if (!body.active && person.role === 'ONG' && person.entityId === ngo.id)
        selectRemainingContext(d, person);
    }
    audit(d, user, 'ORGANIZACION_ESTADO_ACTUALIZADO', ngo.id, {
      kind: 'ONG',
      active: ngo.active,
      reason: body.reason.trim(),
    });
    return { message: ngo.active ? 'ONG habilitada.' : 'ONG desactivada.' };
  }
  fail('Operación desconocida.', 404);
}
export function ngoView(d, user) {
  const manage =
    user.role === 'ADMIN' ||
    (user.role === 'ONG' && ngoActor(d, user).ngoPermissions.includes('members'));
  return {
    ngoAccessVersion: d.ngoAccessVersion ?? null,
    ngoMemberships: (d.ngoMemberships ?? [])
      .filter(
        (m) =>
          m.userId === user.id &&
          m.active &&
          d.ngos.some((n) => n.id === m.ngoId && n.active !== false),
      )
      .map((m) => ({ ...m, ngoName: d.ngos.find((n) => n.id === m.ngoId)?.name })),
    ngoTeam: manage
      ? d.ngoMemberships
          .filter((m) => user.role === 'ADMIN' || m.ngoId === user.entityId)
          .map((m) => ({
            ...m,
            person: publicIdentity(
              d,
              d.users.find((u) => u.id === m.userId),
              'ONG',
            ),
          }))
      : [],
    ngoAdmissions: (d.ngoAdmissions ?? [])
      .filter((a) => user.role === 'ADMIN' || a.applicantId === user.id)
      .map((a) => ({
        ...a,
        applicant: publicIdentity(
          d,
          d.users.find((u) => u.id === a.applicantId),
          'ONG',
        ),
      })),
    ngoInvitations: manage
      ? d.ngoInvitations
          .filter((i) =>
            user.role === 'ADMIN'
              ? i.kind === 'NGO'
              : i.ngoId === user.entityId && i.kind === 'NGO_MEMBER',
          )
          .map(({ tokenHash, shareToken, ...i }) => ({
            ...i,
            ...(!i.acceptedAt && !i.revokedAt && Date.parse(i.expiresAt) > Date.now() && shareToken
              ? { shareToken }
              : {}),
          }))
      : [],
  };
}
export function validateNgoAccess(d) {
  if (!d.ngoAccessVersion) return;
  for (const key of ['ngoMemberships', 'ngoAdmissions', 'ngoInvitations'])
    if (!Array.isArray(d[key]) || new Set(d[key].map((r) => r.id)).size !== d[key].length)
      fail('Registro de ONG inválido.', 500);
  const active = new Set();
  for (const member of d.ngoMemberships) {
    if (
      !d.users.some((u) => u.id === member.userId) ||
      !d.ngos.some((n) => n.id === member.ngoId) ||
      !['RESPONSIBLE', 'MEMBER'].includes(member.role) ||
      typeof member.active !== 'boolean' ||
      !integer(member.version, 1)
    )
      fail('Membresía de ONG inválida.', 500);
    permissions(member.permissions);
    if (member.active) {
      const key = `${member.userId}:${member.ngoId}`;
      if (active.has(key)) fail('Membresía de ONG duplicada.', 500);
      active.add(key);
    }
  }
  for (const ngo of d.ngos) {
    const owners = d.ngoMemberships.filter(
      (m) => m.ngoId === ngo.id && m.active && m.role === 'RESPONSIBLE',
    );
    if (owners.length !== 1 || (ngo.responsibleId && ngo.responsibleId !== owners[0].userId))
      fail('La ONG debe conservar un responsable.', 500);
  }
  for (const person of d.users.filter((u) => u.role === 'ONG'))
    if (
      !d.ngoMemberships.some(
        (m) => m.userId === person.id && m.ngoId === person.entityId && m.active,
      )
    )
      fail('Cuenta sin membresía activa de ONG.', 500);
}
