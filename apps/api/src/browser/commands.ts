import { createHash } from 'node:crypto';
import { z } from 'zod';
import * as c from '@alivia/contracts/api';
import {
  ApiError,
  fail,
  required,
  transaction,
  type Pool,
  type PoolClient,
} from '../infra/database.ts';
import type { Attachment, ObjectStorage } from '../infra/storage.ts';
import { need, type Actor, type Role } from '../modules/identity/permissions.ts';
import * as identity from '../modules/identity/repository.ts';
import * as organizations from '../modules/organizations/repository.ts';
import * as requests from '../modules/requests/repository.ts';
import * as inventory from '../modules/inventory/repository.ts';
import * as dispatch from '../modules/dispatch/repository.ts';
import * as receipts from '../modules/receipts/repository.ts';

type Payload = Record<string, unknown>;

export function browserInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw Object.assign(new ApiError(422, 'Revisa los campos señalados.'), {
    fields: Object.fromEntries(
      result.error.issues.map(({ path }) => [path.join('.') || 'form', 'Campo inválido.']),
    ),
  });
}

const point = z.tuple([z.number(), z.number()]);
const lineInput = z
  .array(z.object({ productId: c.productId, quantity: c.qty }))
  .min(1)
  .max(100);
const identifier = (value: unknown) => browserInput(c.uuid, value);
const result = <T extends object>(data: T, message: string) => ({ ...data, message });
const lines = (value: unknown) => browserInput(lineInput, value);

function location(payload: Payload) {
  if (payload.position === undefined || payload.position === null) return undefined;
  if (payload.locationConfirmed !== true) fail(422, 'Confirma la ubicación elegida.');
  const [latitude, longitude] = browserInput(point, payload.position);
  return { latitude, longitude, reference: payload.reference };
}

const enrollment: Partial<Record<string, Role>> = {
  SUBMIT_COMMUNITY: 'COM',
  SUBMIT_NGO: 'ONG',
  SUBMIT_BRIGADE: 'BRI',
};
const reviews = new Set(['REVIEW_ADMISSION', 'REVIEW_NGO', 'REVIEW_BRIGADE']);
const invitations: Partial<Record<string, [Role, 'enroll' | 'member' | 'succession']>> = {
  INVITE_COMMUNITY: ['COM', 'enroll'],
  INVITE_MEMBER: ['COM', 'member'],
  INVITE_REPRESENTATIVE: ['COM', 'succession'],
  INVITE_NGO: ['ONG', 'enroll'],
  INVITE_NGO_MEMBER: ['ONG', 'member'],
  INVITE_BRIGADE: ['BRI', 'enroll'],
  INVITE_BRIGADE_MEMBER: ['BRI', 'member'],
  INVITE_BRIGADE_RESPONSIBLE: ['BRI', 'succession'],
};
const memberships: Partial<Record<string, Role>> = {
  UPDATE_MEMBER: 'COM',
  UPDATE_NGO_MEMBER: 'ONG',
  UPDATE_BRIGADE_MEMBER: 'BRI',
  SWITCH_COMMUNITY: 'COM',
  SWITCH_NGO: 'ONG',
  SWITCH_BRIGADE: 'BRI',
  TRANSFER_REPRESENTATIVE: 'COM',
  TRANSFER_NGO_RESPONSIBLE: 'ONG',
  TRANSFER_BRIGADE_RESPONSIBLE: 'BRI',
  UPDATE_COMMUNITY: 'COM',
  UPDATE_NGO: 'ONG',
  UPDATE_BRIGADE: 'BRI',
};
const orgKey: Record<Role, string> = { COM: 'communeId', ONG: 'ngoId', BRI: 'brigadeId' };

export const isInvitationCommand = (type: string) =>
  Boolean(invitations[type]) || type === 'INVITE_OPERATOR';

function parseEvidenceData(value: unknown) {
  const evidence = browserInput(
    z.strictObject({
      name: z.string().trim().min(1).max(200),
      data: z.string().max(2_000_040),
    }),
    value,
  );
  const match =
    /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
      evidence.data,
    );
  if (!match) fail(422, 'Formato de evidencia inválido.');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.toString('base64').replace(/=+$/, '') !== match[2].replace(/=+$/, ''))
    fail(422, 'Contenido de evidencia inválido.');
  const upload = browserInput(c.evidenceUpload, {
    name: evidence.name,
    mimeType: match[1],
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  return { bytes, upload };
}

export async function prepareActionEvidence(
  pool: Pool,
  actor: Actor,
  payload: Payload,
  key: string,
  storage?: ObjectStorage,
) {
  if (payload.evidence === undefined || payload.evidence === null) return undefined;
  const existing = await pool.query('SELECT 1 FROM audit.idempotency WHERE key=$1 LIMIT 1', [key]);
  if (existing.rowCount) return undefined;
  if (!storage) fail(503, 'Configura el almacenamiento para enviar evidencia.');
  const dispatchId = identifier(payload.id);
  const { bytes, upload } = parseEvidenceData(payload.evidence);
  const { id, file } = await transaction(pool, async (db) => {
    const reserved = await receipts.reserveUpload(db, actor, dispatchId, upload, storage);
    const row = await required<Attachment>(
      db,
      'SELECT storage_key,mime_type,size_bytes,sha256,file_name FROM logistics.evidence_files WHERE id=$1',
      [reserved.id],
    );
    return { id: reserved.id, file: row };
  });
  await storage.stagePrivate(file, bytes);
  await storage.confirm(file);
  return [id];
}

async function archiveEvidence(
  db: PoolClient,
  actor: Actor,
  dispatchId: string,
  value: unknown,
  storage?: ObjectStorage,
) {
  if (value === undefined || value === null) return [];
  if (!storage) fail(503, 'Configura el almacenamiento para enviar evidencia.');
  const { bytes, upload } = parseEvidenceData(value);
  const { id } = await receipts.reserveUpload(db, actor, dispatchId, upload, storage);
  const file = await required<Attachment>(
    db,
    'SELECT storage_key,mime_type,size_bytes,sha256,file_name FROM logistics.evidence_files WHERE id=$1',
    [id],
  );
  await storage.stagePrivate(file, bytes);
  return [id];
}

export async function browserCommand(
  db: PoolClient,
  actor: Actor,
  token: string,
  type: string,
  payload: Payload,
  secret: string,
  storage?: ObjectStorage,
  preconfirmedEvidenceIds?: string[],
) {
  const { id, version, reason, permissions, active } = payload;
  const enrollmentRole = enrollment[type];
  if (enrollmentRole) {
    const available = await db.query(
      `SELECT 1 FROM identity.users u WHERE u.id=$1 AND (u.primary_role=$2::org.kind OR $2::org.kind=ANY(u.extra_roles)
        OR EXISTS (SELECT FROM identity.login_aliases a WHERE a.user_id=u.id AND a.access_type=$2::org.kind)
        OR EXISTS (SELECT FROM org.memberships m JOIN org.organizations o ON o.id=m.organization_id
          WHERE o.kind=$2::org.kind AND m.user_id=u.id AND m.active))`,
      [actor.id, enrollmentRole],
    );
    if (!available.rowCount) fail(409, 'Primero registra tu usuario para este tipo de acceso.');
    const saved = await organizations.applyForOrganization(
      db,
      actor,
      browserInput(c.admission, {
        kind: enrollmentRole,
        name: payload.name,
        area: payload.administrativeArea,
        contact: payload.contact,
        location: location(payload),
        population: payload.population,
        locality: payload.zone,
      }),
    );
    if (saved.organizationId && !actor.organizationId) {
      const membership = await required<{ id: string }>(
        db,
        'SELECT id FROM org.memberships WHERE organization_id=$1 AND user_id=$2 AND active',
        [saved.organizationId, actor.id],
      );
      await identity.changeContext(db, actor, token, { membershipId: membership.id });
    }
    return result(
      { ...saved, id: saved.organizationId ?? saved.id },
      saved.organizationId ? 'Organización registrada.' : 'Solicitud de registro enviada.',
    );
  }
  if (reviews.has(type)) {
    const saved = await organizations.decideAdmission(
      db,
      actor,
      identifier(id),
      browserInput(c.reviewAdmission, { approved: payload.approve, reason: reason || undefined }),
    );
    return result(saved, payload.approve ? 'Registro aprobado.' : 'Registro rechazado.');
  }
  const invite = invitations[type];
  if (invite) {
    const [role, kind] = invite;
    const organizationId =
      kind === 'member'
        ? need(actor, role, 'members')
        : kind === 'succession'
          ? identifier(payload[orgKey[role]])
          : undefined;
    const input = browserInput(c.invitation, {
      username: payload.username,
      role,
      organizationId,
      permissions,
      succession: kind === 'succession' ? browserInput(c.reason, reason) : undefined,
    });
    const created = await identity.makeInvitation(db, actor, input, secret);
    return result({ id: created.id }, 'Invitación creada.');
  }
  const selectedRole = memberships[type];
  if (selectedRole) {
    if (type.startsWith('SWITCH_')) {
      const organizationId = identifier(payload[orgKey[selectedRole]]);
      const current = actor.contexts.find(
        (entry) => entry.role === selectedRole && entry.organizationId === organizationId,
      );
      if (!current) fail(403, 'Tu cuenta no pertenece a esta organización.');
      await identity.changeContext(db, actor, token, { membershipId: current.membershipId });
      return result({ id: organizationId }, 'Espacio operativo actualizado.');
    }
    if (type.startsWith('TRANSFER_'))
      return result(
        await organizations.handOverOrganization(
          db,
          actor,
          identifier(payload[orgKey[selectedRole]]),
          browserInput(c.transferResponsible, {
            membershipId: payload.membershipId,
            version,
            reason,
          }),
        ),
        'Responsabilidad transferida.',
      );
    if (type.endsWith('_MEMBER'))
      return result(
        await organizations.updateMember(
          db,
          actor,
          need(actor, selectedRole, 'members'),
          identifier(id),
          browserInput(c.editMembership, { version, permissions, active }),
        ),
        'Permisos actualizados.',
      );
    const organizationId = actor.organizationId;
    if (actor.role !== selectedRole || !organizationId)
      fail(403, 'Esta organización no pertenece a tu espacio.');
    return result(
      await organizations.updateOrganization(
        db,
        actor,
        organizationId,
        browserInput(c.editOrganization, {
          version,
          name: payload.name,
          area: payload.administrativeArea,
          contact: payload.contact,
          location: location(payload),
          population: payload.population,
          locality: payload.zone,
        }),
      ),
      'Datos actualizados.',
    );
  }
  switch (type) {
    case 'ADD_LOGIN_ACCESS':
      return result(
        await identity.addBrowserAccess(
          db,
          actor,
          browserInput(c.role, payload.accessType),
          browserInput(c.username, payload.username),
        ),
        'Usuario registrado.',
      );
    case 'SET_PRIMARY_ROLE':
      return result(
        await identity.changePrimary(
          db,
          actor,
          browserInput(c.selectPrimaryRole, { role: payload.accessType }),
        ),
        'Rol principal actualizado.',
      );
    case 'SET_ACCOUNT_STATE':
      return result(
        await identity.changeAccount(
          db,
          actor,
          identifier(id),
          browserInput(c.accountState, {
            version,
            reason,
            state: payload.state,
            ...(payload.deactivateOwnedOrganizations === true
              ? { deactivateOwnedOrganizations: true }
              : {}),
          }),
        ),
        payload.state === 'ACTIVE'
          ? 'Cuenta reactivada.'
          : payload.state === 'SUSPENDED'
            ? 'Cuenta suspendida.'
            : payload.deactivateOwnedOrganizations === true
              ? 'Cuenta dada de baja y organizaciones desactivadas.'
              : 'Cuenta dada de baja.',
      );
    case 'ACCEPT_INVITATION': {
      const value = browserInput(c.invitationToken, payload.token);
      const invite = await identity.browserInvitation(db, value);
      const accepted = await identity.acceptInvitation(db, actor, value);
      if (invite.organizationId && !actor.organizationId) {
        const membership = await required<{ id: string }>(
          db,
          'SELECT id FROM org.memberships WHERE user_id=$1 AND organization_id=$2 AND active',
          [actor.id, invite.organizationId],
        );
        await identity.changeContext(db, actor, token, { membershipId: membership.id });
      }
      return result(accepted, 'Invitación aceptada.');
    }
    case 'INVITE_OPERATOR':
      return result(
        await identity.makeAdminOperatorInvitation(
          db,
          actor,
          browserInput(c.username, payload.username),
          secret,
        ),
        'Invitación de gestor creada.',
      );
    case 'REVOKE_INVITATION':
    case 'REVOKE_NGO_INVITATION':
    case 'REVOKE_RESPONDER_INVITATION':
    case 'REVOKE_OPERATOR_INVITATION':
      return result(
        await identity.revokeInvitation(db, actor, identifier(id)),
        'Invitación revocada.',
      );
    case 'SET_BRIGADE_ACTIVE':
    case 'SET_NGO_ACTIVE':
    case 'SET_COMMUNE_ACTIVE':
      return result(
        await organizations.setOrganizationActive(
          db,
          actor,
          identifier(id),
          browserInput(c.activeOrganization, { version, reason, active }),
        ),
        type === 'SET_NGO_ACTIVE'
          ? active
            ? 'ONG habilitada.'
            : 'ONG desactivada.'
          : type === 'SET_COMMUNE_ACTIVE'
            ? active
              ? 'Comunidad habilitada.'
              : 'Comunidad desactivada.'
            : active
              ? 'Brigada habilitada.'
              : 'Brigada desactivada.',
      );
    case 'SAVE_CENTER':
    case 'SAVE_WAREHOUSE':
    case 'SET_CENTER_ACTIVE':
    case 'SET_WAREHOUSE_ACTIVE': {
      const role = type.includes('CENTER') ? 'COM' : 'ONG';
      const org = need(actor, role, role === 'COM' ? 'centers' : 'inventory');
      if (id !== undefined) {
        const placeId = identifier(id);
        const place = await organizations.usePlace(db, placeId, org, true);
        const input = browserInput(c.editPlace, {
          version,
          active: active ?? place.active,
          name: payload.name ?? place.name,
          function: payload.function ?? place.function ?? undefined,
          location: location(payload) ?? {
            latitude: place.latitude,
            longitude: place.longitude,
            reference: place.location_reference,
          },
        });
        return result(
          await organizations.savePlace(db, actor, input, placeId),
          'Ubicación actualizada.',
        );
      }
      return result(
        await organizations.savePlace(
          db,
          actor,
          browserInput(c.place, {
            name: payload.name,
            function: payload.function,
            location: location(payload),
          }),
        ),
        'Ubicación registrada.',
      );
    }
    case 'CREATE_REQUEST':
      return result(
        await requests.submitRequest(
          db,
          actor,
          browserInput(c.createRequest, {
            lines: lines(payload.lines),
            population: payload.population,
            situation: payload.situation,
            justification: payload.justification,
            centerId: payload.centerId ?? undefined,
            destinationVersion: payload.destinationVersion,
            destinationConfirmed: payload.destinationConfirmed,
            duplicateReason: payload.duplicateReason,
          }),
        ),
        'Solicitud registrada.',
      );
    case 'AMEND_REQUEST':
      return result(
        await requests.correctRequest(
          db,
          actor,
          identifier(id),
          browserInput(c.amendRequest, {
            version,
            reason,
            lines: lines(payload.lines),
            population: payload.population,
            situation: payload.situation,
            justification: payload.justification,
          }),
        ),
        'Corrección registrada.',
      );
    case 'ADD_STOCK': {
      const input = browserInput(c.addStock, {
        productId: payload.productId,
        warehouseId: payload.warehouseId,
        quantity: payload.quantity,
        batch: payload.batch || undefined,
        expiry: payload.expiry,
      });
      const saved = await inventory.addLot(db, actor, input);
      if (payload.cap !== undefined && payload.cap !== null)
        await inventory.setCap(
          db,
          actor,
          browserInput(c.stockCap, {
            productId: input.productId,
            maxQuantity: payload.cap,
            reason: 'Tope indicado al registrar el ingreso.',
          }),
        );
      return result(saved, 'Ingreso registrado. Inventario actualizado.');
    }
    case 'ADD_STOCK_BATCH': {
      const input = browserInput(c.addStockBatch, {
        warehouseId: payload.warehouseId,
        items: payload.items,
      });
      const saved = await inventory.addLots(db, actor, input);
      return result(
        saved,
        saved.count === 1
          ? 'Producto guardado en el almacén.'
          : `${saved.count} productos guardados en el almacén.`,
      );
    }
    case 'SET_CAP':
      return result(
        await inventory.setCap(
          db,
          actor,
          browserInput(c.stockCap, {
            productId: payload.productId,
            maxQuantity: payload.cap,
            reason,
          }),
        ),
        'Tope actualizado.',
      );
    case 'ADJUST_STOCK':
    case 'MARK_LOT': {
      const lotId = identifier(id);
      const expectedVersion = browserInput(z.int().min(1), version);
      const org = need(actor, 'ONG', 'inventory');
      const lot = await required<{ version: number; physical: number }>(
        db,
        'SELECT version,physical FROM logistics.lots WHERE id=$1 AND ngo_id=$2 FOR UPDATE',
        [lotId, org],
      );
      const physical =
        type === 'MARK_LOT'
          ? payload.physical
          : lot.physical +
            browserInput(
              z
                .int()
                .min(-1_000_000_000)
                .max(1_000_000_000)
                .refine((n) => n !== 0),
              payload.delta,
            );
      return result(
        await inventory.updateLot(
          db,
          actor,
          lotId,
          browserInput(c.editStock, {
            version: expectedVersion,
            reason,
            physical,
            condition: payload.condition,
          }),
        ),
        'Inventario actualizado.',
      );
    }
    case 'COMMIT_SUPPORT': {
      const allowDirect = Boolean(payload.allowDirect);
      return result(
        await inventory.commit(
          db,
          actor,
          identifier(id),
          browserInput(c.commitSupport, {
            version,
            warehouseId: payload.warehouseId,
            lines: lines(payload.lines),
            allowDirect,
          }),
        ),
        allowDirect
          ? 'Aporte confirmado. Se validará en el retiro y la recepción.'
          : 'Aporte confirmado y reservado.',
      );
    }
    case 'PREPARE_DELIVERY':
      return result(
        await inventory.prepareAssignment(
          db,
          actor,
          identifier(id),
          browserInput(c.prepare, { version, confirmed: payload.confirmed }),
        ),
        'Ayuda preparada para el recojo.',
      );
    case 'RESOLVE_RESERVATION': {
      const assignmentId = identifier(id);
      const expectedVersion = browserInput(z.int().min(1), version);
      return result(
        await inventory.resolveReservation(
          db,
          actor,
          assignmentId,
          browserInput(c.reservation, { version: expectedVersion, mode: payload.mode, reason }),
        ),
        'Reserva conciliada.',
      );
    }
    case 'CLAIM_DELIVERY':
      return result(
        await dispatch.claimDispatch(
          db,
          actor,
          identifier(id),
          browserInput(c.claim, { version, capacityConfirmed: payload.capacityConfirmed }),
        ),
        'Traslado asumido.',
      );
    case 'AUTHORIZE_REPLACEMENT':
      return result(
        await receipts.authorizeReplacement(
          db,
          actor,
          identifier(id),
          browserInput(c.replacement, { version, reason }),
        ),
        'Reposición vinculada autorizada.',
      );
    case 'RECEIVE': {
      const dispatchId = identifier(id);
      const receiptLines = browserInput(
        z
          .array(
            z.object({
              productId: c.productId,
              conforming: c.qty,
              missing: c.qty,
              damaged: c.qty,
              wrong: c.qty,
              reason: z.string().max(2000).optional(),
            }),
          )
          .max(100),
        payload.lines,
      ).map((line) => ({ ...line, reason: line.reason?.trim() || undefined }));
      const manifest = await dispatch.dispatchLines(db, dispatchId);
      for (const row of manifest)
        if (row.sent === 0 && !receiptLines.some((line) => line.productId === row.product_id))
          receiptLines.push({
            productId: row.product_id,
            conforming: 0,
            missing: 0,
            damaged: 0,
            wrong: 0,
            reason: undefined,
          });
      const input = browserInput(c.receive, {
        version: version ?? 0,
        final: payload.final !== false,
        observation: payload.observation,
        lines: receiptLines,
        evidenceIds:
          preconfirmedEvidenceIds ??
          (await archiveEvidence(db, actor, dispatchId, payload.evidence, storage)),
      });
      const saved = await receipts.receiveDispatch(
        db,
        actor,
        dispatchId,
        input,
        storage,
        Boolean(preconfirmedEvidenceIds),
      );
      return result(
        { ...saved, receiptId: saved.id, id: dispatchId },
        input.final ? 'Recepción finalizada.' : 'Conteo parcial guardado.',
      );
    }
    case 'AUTHORIZE':
    case 'REASSIGN_DISPATCH':
      fail(403, 'La brigada asume voluntariamente la carga preparada.');
  }
  return transportCommand(db, actor, type, payload);
}

const transport = new Set([
  'VERIFY_ROUTE',
  'WITHDRAW',
  'ARRIVE',
  'DISPATCH_INCIDENT',
  'RESUME_DISPATCH',
  'OFFER_HANDOFF',
  'ACCEPT_HANDOFF',
  'REQUEST_RETURN',
  'ACCEPT_RETURN',
  'RESOLVE_LOSS',
]);

async function transportCommand(db: PoolClient, actor: Actor, type: string, payload: Payload) {
  if (!transport.has(type)) fail(404, 'Operación desconocida.');
  const id = identifier(payload.id);
  const version = browserInput(z.int().min(1), payload.version);
  const { reason, location, kind, brigadeId, available, source } = payload;
  switch (type) {
    case 'VERIFY_ROUTE':
      return result(
        await dispatch.verifyDispatchRoute(
          db,
          actor,
          id,
          browserInput(c.verifyRoute, { version, available, source, location }),
        ),
        'Verificación guardada.',
      );
    case 'WITHDRAW':
      return result(
        await dispatch.withdrawDispatch(
          db,
          actor,
          id,
          browserInput(c.withdraw, {
            version,
            complete: payload.complete === true,
            lines: payload.lines === undefined ? undefined : lines(payload.lines),
            reason,
          }),
        ),
        'Retiro registrado.',
      );
    case 'ARRIVE':
      return result(
        await dispatch.registerArrival(
          db,
          actor,
          id,
          browserInput(c.arrive, { version, location }),
        ),
        'Llegada registrada.',
      );
    case 'DISPATCH_INCIDENT':
      return result(
        await dispatch.reportIncident(
          db,
          actor,
          id,
          browserInput(c.incident, { version, kind, reason, location }),
        ),
        'Incidencia registrada.',
      );
    case 'RESUME_DISPATCH':
      return result(
        await dispatch.resumeDispatch(
          db,
          actor,
          id,
          browserInput(c.resume, { version, reason, location }),
        ),
        'Traslado reanudado.',
      );
    case 'OFFER_HANDOFF':
      return result(
        await dispatch.offerTransfer(
          db,
          actor,
          id,
          browserInput(c.offerHandoff, { version, reason, location, brigadeId }),
        ),
        'Transferencia ofrecida.',
      );
    case 'ACCEPT_HANDOFF':
      return result(
        await dispatch.acceptTransfer(
          db,
          actor,
          id,
          browserInput(c.resume, { version, reason, location }),
        ),
        'Custodia transferida.',
      );
    case 'REQUEST_RETURN':
      return result(
        await dispatch.askReturn(
          db,
          actor,
          id,
          browserInput(c.requestReturn, { version, reason, location, lines: lines(payload.lines) }),
        ),
        'Devolución solicitada.',
      );
    case 'ACCEPT_RETURN': {
      need(actor, 'ONG', 'deliveries');
      const pending = await required<{ id: string }>(
        db,
        'SELECT id FROM logistics.returns WHERE dispatch_id=$1 AND accepted_by IS NULL',
        [id],
      );
      return result(
        await dispatch.acceptReturn(
          db,
          actor,
          id,
          browserInput(c.finalizeReturn, { version, reason, returnId: pending.id }),
        ),
        'Devolución confirmada.',
      );
    }
    case 'RESOLVE_LOSS':
      return result(
        await dispatch.recordLoss(
          db,
          actor,
          id,
          browserInput(c.requestReturn, { version, reason, location, lines: lines(payload.lines) }),
        ),
        'Diferencias conciliadas.',
      );
    default:
      fail(404, 'Operación desconocida.');
  }
}
