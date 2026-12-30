import type { Queryable } from '../../infra/database.ts';
import type { AdminLevel, Role } from '../identity/permissions.ts';

export type ActivityScope = 'access' | 'operation';
export type ActivityTone = 'green' | 'amber' | 'red' | 'teal' | 'neutral';

export interface AdminActivityItem {
  id: string;
  occurredAt: string;
  scope: ActivityScope;
  tone: ActivityTone;
  actionLabel: string;
  summary: string;
  detail?: string;
  actorName: string;
  actorRoleLabel: string;
  organizationName?: string;
}

export interface AdminActorSummary {
  id: string;
  name: string;
  username: string;
  adminLevel: AdminLevel;
  state: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  approvals: number;
  rejections: number;
  invitations: number;
  otherActions: number;
  total: number;
  lastActivityAt: string | null;
}

export interface AdminActivityPage {
  scope: ActivityScope;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  items: AdminActivityItem[];
  actorSummaries: AdminActorSummary[];
}

const ACCESS_EVENTS = [
  'INVITACION_CREADA',
  'INVITACION_REVOCADA',
  'INVITACION_GESTOR_CREADA',
  'GESTOR_REGISTRADO',
  'ALTA_APROBADA',
  'ALTA_RECHAZADA',
  'ALTA_POR_INVITACION',
  'ESTADO_CUENTA_ACTUALIZADO',
  'ORGANIZACION_ESTADO_ACTUALIZADO',
  'RESPONSABLE_CAMBIADO',
  'ADMIN_PROVISIONADO',
  'CONTRASENA_ACTUALIZADA',
] as const;

const OPERATION_EVENTS = [
  'SOLICITUD_PRESENTADA',
  'SOLICITUD_CORREGIDA',
  'APORTE_RESERVADO',
  'APORTE_PREPARADO',
  'RESERVA_LIBERADA',
  'RESERVA_SUSTITUIDA',
  'TRASLADO_ASUMIDO',
  'RETIRO_REGISTRADO',
  'RETIRO_IMPOSIBLE',
  'LLEGADA_REGISTRADA',
  'INCIDENCIA_REGISTRADA',
  'TRASLADO_REANUDADO',
  'TRANSFERENCIA_OFRECIDA',
  'CUSTODIA_TRANSFERIDA',
  'DEVOLUCION_SOLICITADA',
  'DEVOLUCION_CONFIRMADA',
  'RECEPCION_CONFORME',
  'RECEPCION_PARCIAL',
  'RECEPCION_CON_OBSERVACIONES',
  'REPOSICION_AUTORIZADA',
  'INGRESO_INVENTARIO',
] as const;

const OPERATION_CATEGORY_EVENTS: Record<string, readonly string[]> = {
  solicitudes: ['SOLICITUD_PRESENTADA', 'SOLICITUD_CORREGIDA'],
  aportes: ['APORTE_RESERVADO', 'APORTE_PREPARADO', 'RESERVA_LIBERADA', 'RESERVA_SUSTITUIDA'],
  traslados: [
    'TRASLADO_ASUMIDO',
    'RETIRO_REGISTRADO',
    'LLEGADA_REGISTRADA',
    'TRASLADO_REANUDADO',
    'TRANSFERENCIA_OFRECIDA',
    'CUSTODIA_TRANSFERIDA',
  ],
  entregas: [
    'RECEPCION_CONFORME',
    'RECEPCION_PARCIAL',
    'RECEPCION_CON_OBSERVACIONES',
    'REPOSICION_AUTORIZADA',
  ],
  incidencias: [
    'INCIDENCIA_REGISTRADA',
    'RETIRO_IMPOSIBLE',
    'DEVOLUCION_SOLICITADA',
    'DEVOLUCION_CONFIRMADA',
  ],
  inventario: ['INGRESO_INVENTARIO'],
};

interface RawEventRow {
  seq: string;
  occurred_at: Date;
  actor_id: string | null;
  actor_role: string;
  event_type: string;
  data: Record<string, unknown> | null;
  actor_name: string | null;
  actor_username: string | null;
  actor_admin: boolean | null;
  actor_admin_level: AdminLevel | null;
  org_name: string | null;
  org_kind: Role | null;
  admission_name: string | null;
  admission_kind: Role | null;
  admission_reason: string | null;
  invite_username: string | null;
  invite_kind: Role | null;
  invite_admin_level: 'OPERATOR' | null;
  invite_succession: boolean | null;
  target_user_name: string | null;
  target_user_username: string | null;
  target_user_admin_level: AdminLevel | null;
  target_org_name: string | null;
  target_org_kind: Role | null;
  request_community_name: string | null;
  request_district_name: string | null;
  request_department_name: string | null;
  issuer_name: string | null;
  issuer_admin_level: AdminLevel | null;
}

const orgKindLabel = (kind?: string | null) =>
  kind === 'COM'
    ? 'comunidad'
    : kind === 'ONG'
      ? 'ONG'
      : kind === 'BRI'
        ? 'brigada'
        : 'organización';

const orgKindArticle = (kind?: string | null) =>
  kind === 'COM'
    ? 'la comunidad'
    : kind === 'ONG'
      ? 'la ONG'
      : kind === 'BRI'
        ? 'la brigada'
        : 'la organización';

function roleLabel(row: RawEventRow): string {
  if (row.actor_role === 'ADMIN' || row.actor_admin) {
    return row.actor_admin_level === 'OPERATOR' ? 'Gestor de accesos' : 'Superadmin';
  }
  if (row.actor_role === 'COM') return 'Comunidad';
  if (row.actor_role === 'ONG') return 'ONG';
  if (row.actor_role === 'BRI') return 'Brigada';
  if (row.actor_role === 'PENDING') return 'Solicitante';
  return 'Sistema';
}

function asText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

const minorWords = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'en', 'el']);
function formatDistrict(value?: string | null): string | undefined {
  const cleaned = asText(value);
  if (!cleaned) return undefined;
  return cleaned
    .toLocaleLowerCase('es')
    .split(/\s+/)
    .map((word, index) =>
      index > 0 && minorWords.has(word)
        ? word
        : word.charAt(0).toLocaleUpperCase('es') + word.slice(1),
    )
    .join(' ');
}

function describeAccessEvent(
  row: RawEventRow,
): Omit<
  AdminActivityItem,
  'id' | 'occurredAt' | 'scope' | 'actorName' | 'actorRoleLabel' | 'organizationName'
> {
  const data = row.data ?? {};
  switch (row.event_type) {
    case 'ALTA_APROBADA': {
      const kind = asText(data.kind) ?? row.admission_kind ?? row.org_kind;
      const name = asText(data.name) ?? row.admission_name ?? row.org_name;
      return {
        tone: 'green',
        actionLabel: 'Alta aprobada',
        summary: name
          ? `Aprobó el registro de ${orgKindArticle(kind)} ${name}.`
          : `Aprobó el registro de una ${orgKindLabel(kind)}.`,
      };
    }
    case 'ALTA_RECHAZADA': {
      const kind = asText(data.kind) ?? row.admission_kind;
      const name = asText(data.name) ?? row.admission_name;
      const reason = asText(data.reason) ?? row.admission_reason ?? undefined;
      return {
        tone: 'red',
        actionLabel: 'Alta rechazada',
        summary: name
          ? `Rechazó el registro de ${orgKindArticle(kind)} ${name}.`
          : `Rechazó el registro de una ${orgKindLabel(kind)}.`,
        detail: reason ? `Motivo: ${reason}` : undefined,
      };
    }
    case 'ALTA_POR_INVITACION': {
      const kind = asText(data.kind) ?? row.admission_kind ?? row.org_kind;
      const name = asText(data.name) ?? row.admission_name ?? row.org_name;
      const issuer = row.issuer_name
        ? `${row.issuer_name} (${row.issuer_admin_level === 'OPERATOR' ? 'Gestor de accesos' : 'Superadmin'})`
        : undefined;
      return {
        tone: 'green',
        actionLabel: 'Alta por invitación',
        summary: name
          ? `Se completó el registro de ${orgKindArticle(kind)} ${name}.`
          : `Se completó un registro de ${orgKindLabel(kind)} por invitación.`,
        detail: issuer ? `Invitado por ${issuer}` : undefined,
      };
    }
    case 'INVITACION_GESTOR_CREADA': {
      const username = asText(data.username) ?? row.invite_username;
      return {
        tone: 'teal',
        actionLabel: 'Gestor invitado',
        summary: username
          ? `Invitó a @${username} como gestor de accesos.`
          : 'Creó una invitación para un gestor de accesos.',
      };
    }
    case 'GESTOR_REGISTRADO': {
      const username = asText(data.username) ?? row.actor_username;
      return {
        tone: 'green',
        actionLabel: 'Gestor activado',
        summary: username
          ? `Activó su cuenta de gestor de accesos (@${username}).`
          : 'Activó su cuenta de gestor de accesos.',
        detail: row.issuer_name ? `Invitado por ${row.issuer_name}` : undefined,
      };
    }
    case 'INVITACION_CREADA': {
      const username = asText(data.username) ?? row.invite_username;
      const kind = asText(data.role) ?? row.invite_kind;
      const succession = Boolean(data.succession) || Boolean(row.invite_succession);
      if (succession) {
        return {
          tone: 'amber',
          actionLabel: 'Relevo invitado',
          summary: row.org_name
            ? `Envió invitación de relevo para ${row.org_name}${username ? ` (@${username})` : ''}.`
            : `Envió una invitación de relevo${username ? ` para @${username}` : ''}.`,
        };
      }
      return {
        tone: 'teal',
        actionLabel: 'Invitación enviada',
        summary: `Invitó a ${username ? `@${username}` : 'un usuario'} a registrar una ${orgKindLabel(kind)}.`,
      };
    }
    case 'INVITACION_REVOCADA': {
      const username = asText(data.username) ?? row.invite_username;
      const isOperator =
        asText(data.inviteAdminLevel) === 'OPERATOR' || row.invite_admin_level === 'OPERATOR';
      return {
        tone: 'amber',
        actionLabel: 'Invitación cancelada',
        summary: isOperator
          ? `Canceló la invitación de gestor${username ? ` para @${username}` : ''}.`
          : `Canceló la invitación${username ? ` para @${username}` : ''}.`,
      };
    }
    case 'ESTADO_CUENTA_ACTUALIZADO': {
      const nextState = asText(data.state);
      const target = row.target_user_name
        ? `${row.target_user_name}${row.target_user_username ? ` (@${row.target_user_username})` : ''}`
        : 'una cuenta';
      const targetKind = row.target_user_admin_level === 'OPERATOR' ? ' del gestor de accesos' : '';
      const reason = asText(data.reason);
      if (nextState === 'SUSPENDED') {
        return {
          tone: 'amber',
          actionLabel: 'Cuenta suspendida',
          summary: `Suspendió la cuenta${targetKind} ${target}.`,
          detail: reason ? `Motivo: ${reason}` : undefined,
        };
      }
      if (nextState === 'DELETED') {
        return {
          tone: 'red',
          actionLabel: 'Cuenta de baja',
          summary: `Dio de baja la cuenta${targetKind} ${target}.`,
          detail: reason ? `Motivo: ${reason}` : undefined,
        };
      }
      return {
        tone: 'green',
        actionLabel: 'Cuenta reactivada',
        summary: `Reactivó la cuenta${targetKind} ${target}.`,
        detail: reason ? `Motivo: ${reason}` : undefined,
      };
    }
    case 'ORGANIZACION_ESTADO_ACTUALIZADO': {
      const active = Boolean(data.active);
      const kind = asText(data.kind) ?? row.target_org_kind ?? row.org_kind;
      const name = row.target_org_name ?? row.org_name;
      const reason = asText(data.reason);
      return {
        tone: active ? 'green' : 'amber',
        actionLabel: active ? 'Organización habilitada' : 'Organización desactivada',
        summary: `${active ? 'Habilitó' : 'Desactivó'} ${orgKindArticle(kind)}${name ? ` ${name}` : ''}.`,
        detail: reason ? `Motivo: ${reason}` : undefined,
      };
    }
    case 'RESPONSABLE_CAMBIADO': {
      const reason = asText(data.reason);
      return {
        tone: 'amber',
        actionLabel: 'Responsable cambiado',
        summary: row.org_name
          ? `Transfirió la responsabilidad de ${row.org_name}.`
          : 'Transfirió la responsabilidad de una organización.',
        detail: reason ? `Motivo: ${reason}` : undefined,
      };
    }
    case 'ADMIN_PROVISIONADO':
      return {
        tone: 'teal',
        actionLabel: 'Inicio de plataforma',
        summary: 'Se activó la cuenta titular de Superadministrador.',
      };
    case 'CONTRASENA_ACTUALIZADA': {
      const closed = typeof data.revokedOtherSessions === 'number' ? data.revokedOtherSessions : 0;
      return {
        tone: 'teal',
        actionLabel: 'Contraseña actualizada',
        summary: 'Actualizó su contraseña de acceso.',
        detail:
          closed > 0
            ? closed === 1
              ? 'Se cerró 1 otra sesión activa.'
              : `Se cerraron ${closed} otras sesiones activas.`
            : undefined,
      };
    }
    default:
      return {
        tone: 'neutral',
        actionLabel: 'Movimiento registrado',
        summary: 'Se registró un movimiento administrativo.',
      };
  }
}

function formatOperationPlace(districtRaw?: string | null, departmentRaw?: string | null) {
  const district = formatDistrict(districtRaw);
  const department = formatDistrict(departmentRaw);
  if (!district && !department) return undefined;
  if (!department) return district;
  if (!district) return department;
  const norm = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  if (norm(district) === norm(department)) return `Distrito de ${district}, Dpto. ${department}`;
  return `${district}, ${department}`;
}

function describeOperationEvent(
  row: RawEventRow,
): Omit<
  AdminActivityItem,
  'id' | 'occurredAt' | 'scope' | 'actorName' | 'actorRoleLabel' | 'organizationName'
> {
  const data = row.data ?? {};
  const community = row.request_community_name;
  const place = formatOperationPlace(row.request_district_name, row.request_department_name);
  const placeSuffix = community
    ? ` para ${community}${place ? ` (${place})` : ''}`
    : place
      ? ` en ${place}`
      : '';
  const org = row.org_name;

  switch (row.event_type) {
    case 'SOLICITUD_PRESENTADA':
      return {
        tone: 'teal',
        actionLabel: 'Solicitud registrada',
        summary: `${org ?? community ?? 'Una comunidad'} registró una solicitud de ayuda${place ? ` en ${place}` : ''}.`,
      };
    case 'SOLICITUD_CORREGIDA':
      return {
        tone: 'neutral',
        actionLabel: 'Solicitud actualizada',
        summary: `${org ?? community ?? 'Una comunidad'} actualizó su solicitud de ayuda.`,
        detail: asText(data.reason) ? `Motivo: ${asText(data.reason)}` : undefined,
      };
    case 'APORTE_RESERVADO':
      return {
        tone: 'teal',
        actionLabel: 'Aporte comprometido',
        summary: `${org ?? 'Una ONG'} comprometió un aporte${placeSuffix}.`,
      };
    case 'APORTE_PREPARADO':
      return {
        tone: 'green',
        actionLabel: 'Aporte preparado',
        summary: `${org ?? 'Una ONG'} dejó un aporte listo para retiro${placeSuffix}.`,
      };
    case 'RESERVA_LIBERADA':
      return {
        tone: 'amber',
        actionLabel: 'Reserva liberada',
        summary: `${org ?? 'Una ONG'} liberó una reserva de aporte${placeSuffix}.`,
        detail: asText(data.reason) ? `Motivo: ${asText(data.reason)}` : undefined,
      };
    case 'RESERVA_SUSTITUIDA':
      return {
        tone: 'neutral',
        actionLabel: 'Lote sustituido',
        summary: `${org ?? 'Una ONG'} sustituyó un lote de su aporte${placeSuffix}.`,
      };
    case 'TRASLADO_ASUMIDO':
      return {
        tone: 'teal',
        actionLabel: 'Traslado asumido',
        summary: `${org ?? 'Una brigada'} asumió un traslado${placeSuffix}.`,
      };
    case 'RETIRO_REGISTRADO':
      return {
        tone: 'teal',
        actionLabel: 'Carga retirada',
        summary: `${org ?? 'Una brigada'} retiró la carga y salió hacia destino${placeSuffix}.`,
      };
    case 'RETIRO_IMPOSIBLE':
      return {
        tone: 'red',
        actionLabel: 'Retiro fallido',
        summary: `${org ?? 'Una brigada'} reportó que no pudo retirar la carga${placeSuffix}.`,
        detail: asText(data.reason) ? `Motivo: ${asText(data.reason)}` : undefined,
      };
    case 'LLEGADA_REGISTRADA':
      return {
        tone: 'green',
        actionLabel: 'Llegada registrada',
        summary: `${org ?? 'Una brigada'} registró su llegada${placeSuffix}.`,
      };
    case 'INCIDENCIA_REGISTRADA':
      return {
        tone: 'red',
        actionLabel: 'Incidencia en ruta',
        summary: `${org ?? 'Una brigada'} reportó una incidencia durante el traslado${placeSuffix}.`,
        detail: asText(data.reason) ? `Detalle: ${asText(data.reason)}` : undefined,
      };
    case 'TRASLADO_REANUDADO':
      return {
        tone: 'teal',
        actionLabel: 'Traslado reanudado',
        summary: `${org ?? 'Una brigada'} reanudó el traslado${placeSuffix}.`,
      };
    case 'TRANSFERENCIA_OFRECIDA':
      return {
        tone: 'amber',
        actionLabel: 'Relevo ofrecido',
        summary: `${org ?? 'Una brigada'} ofreció transferir la custodia de una carga${placeSuffix}.`,
      };
    case 'CUSTODIA_TRANSFERIDA':
      return {
        tone: 'teal',
        actionLabel: 'Custodia transferida',
        summary: `${org ?? 'Una brigada'} asumió la custodia transferida${placeSuffix}.`,
      };
    case 'DEVOLUCION_SOLICITADA':
      return {
        tone: 'amber',
        actionLabel: 'Devolución solicitada',
        summary: `${org ?? 'Una brigada'} solicitó devolver carga al almacén${placeSuffix}.`,
      };
    case 'DEVOLUCION_CONFIRMADA':
      return {
        tone: 'amber',
        actionLabel: 'Devolución confirmada',
        summary: `${org ?? 'Una ONG'} confirmó la devolución de carga${placeSuffix}.`,
      };
    case 'RECEPCION_CONFORME':
      return {
        tone: 'green',
        actionLabel: 'Entrega conforme',
        summary: `${org ?? community ?? 'Una comunidad'} confirmó la recepción conforme de la ayuda.`,
      };
    case 'RECEPCION_PARCIAL':
      return {
        tone: 'amber',
        actionLabel: 'Recepción parcial',
        summary: `${org ?? community ?? 'Una comunidad'} registró una recepción parcial.`,
      };
    case 'RECEPCION_CON_OBSERVACIONES':
      return {
        tone: 'amber',
        actionLabel: 'Entrega con observaciones',
        summary: `${org ?? community ?? 'Una comunidad'} confirmó la entrega con observaciones.`,
      };
    case 'REPOSICION_AUTORIZADA':
      return {
        tone: 'teal',
        actionLabel: 'Reposición autorizada',
        summary: `${org ?? community ?? 'Una comunidad'} autorizó la reposición de insumos faltantes.`,
      };
    case 'INGRESO_INVENTARIO':
      return {
        tone: 'neutral',
        actionLabel: 'Ingreso de stock',
        summary: `${org ?? 'Una ONG'} registró un ingreso en su inventario.`,
      };
    default:
      return {
        tone: 'neutral',
        actionLabel: 'Movimiento operativo',
        summary: 'Se registró un movimiento operativo.',
      };
  }
}

export async function queryAdminActivity(
  db: Queryable,
  options: {
    scope: ActivityScope;
    actorId?: string;
    category?: string;
    page: number;
    pageSize: number;
  },
): Promise<AdminActivityPage> {
  const { scope, actorId, category, page, pageSize } = options;

  const actorSummariesResult = await db.query<{
    id: string;
    name: string;
    username: string;
    admin_level: AdminLevel | null;
    state: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
    approvals: string;
    rejections: string;
    invitations: string;
    other_actions: string;
    total: string;
    last_activity_at: Date | null;
  }>(
    `SELECT
       u.id,
       u.name,
       u.username,
       u.admin_level,
       u.state,
       count(*) FILTER (WHERE e.event_type = 'ALTA_APROBADA')::text AS approvals,
       count(*) FILTER (WHERE e.event_type = 'ALTA_RECHAZADA')::text AS rejections,
       count(*) FILTER (WHERE e.event_type IN ('INVITACION_CREADA', 'INVITACION_GESTOR_CREADA'))::text AS invitations,
       count(*) FILTER (
         WHERE e.event_type IN (
           'INVITACION_REVOCADA',
           'ESTADO_CUENTA_ACTUALIZADO',
           'ORGANIZACION_ESTADO_ACTUALIZADO',
           'RESPONSABLE_CAMBIADO'
         )
       )::text AS other_actions,
       count(e.seq)::text AS total,
       max(e.occurred_at) AS last_activity_at
     FROM identity.users u
     LEFT JOIN audit.events e
       ON e.actor_id = u.id
      AND e.actor_role = 'ADMIN'
      AND e.event_type = ANY($1::text[])
     WHERE u.admin = true
     GROUP BY u.id, u.name, u.username, u.admin_level, u.state
     ORDER BY (u.admin_level = 'ROOT') DESC, max(e.occurred_at) DESC NULLS LAST, u.name ASC`,
    [ACCESS_EVENTS],
  );

  const actorSummaries: AdminActorSummary[] = actorSummariesResult.rows.map((row) => ({
    id: row.id,
    name: row.name,
    username: row.username,
    adminLevel: row.admin_level ?? 'ROOT',
    state: row.state,
    approvals: Number(row.approvals),
    rejections: Number(row.rejections),
    invitations: Number(row.invitations),
    otherActions: Number(row.other_actions),
    total: Number(row.total),
    lastActivityAt: row.last_activity_at ? row.last_activity_at.toISOString() : null,
  }));

  const whereParts: string[] = [];
  const params: unknown[] = [];

  if (scope === 'access') {
    params.push(ACCESS_EVENTS);
    whereParts.push(`e.event_type = ANY($${params.length}::text[])`);
    whereParts.push(
      `(e.actor_role = 'ADMIN' OR e.event_type IN ('ALTA_POR_INVITACION', 'GESTOR_REGISTRADO', 'ADMIN_PROVISIONADO'))`,
    );
    if (actorId) {
      params.push(actorId);
      whereParts.push(
        `(e.actor_id = $${params.length}::uuid OR (e.event_type IN ('ALTA_POR_INVITACION', 'GESTOR_REGISTRADO') AND e.data->>'issuer' = $${params.length}::text))`,
      );
    }
  } else {
    const allowedEvents =
      category && Object.hasOwn(OPERATION_CATEGORY_EVENTS, category)
        ? OPERATION_CATEGORY_EVENTS[category]
        : OPERATION_EVENTS;
    params.push(allowedEvents);
    whereParts.push(`e.event_type = ANY($${params.length}::text[])`);
  }

  const whereSql = whereParts.join(' AND ');
  const countResult = await db.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM audit.events e WHERE ${whereSql}`,
    params,
  );
  const total = Number(countResult.rows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;

  const listParams = [...params, pageSize, offset];
  const eventsResult = await db.query<RawEventRow>(
    `SELECT
       e.seq::text AS seq,
       e.occurred_at,
       e.actor_id,
       e.actor_role,
       e.event_type,
       e.data,
       u.name AS actor_name,
       u.username AS actor_username,
       u.admin AS actor_admin,
       u.admin_level AS actor_admin_level,
       o.name AS org_name,
       o.kind AS org_kind,
       adm.name AS admission_name,
       adm.kind AS admission_kind,
       adm.reason AS admission_reason,
       inv.username AS invite_username,
       inv.kind AS invite_kind,
       inv.invite_admin_level AS invite_admin_level,
       inv.succession AS invite_succession,
       target_u.name AS target_user_name,
       target_u.username AS target_user_username,
       target_u.admin_level AS target_user_admin_level,
       target_o.name AS target_org_name,
       target_o.kind AS target_org_kind,
       req_com.name AS request_community_name,
       req_dist.name AS request_district_name,
       req_dep.name AS request_department_name,
       issuer_u.name AS issuer_name,
       issuer_u.admin_level AS issuer_admin_level
     FROM audit.events e
     LEFT JOIN identity.users u ON u.id = e.actor_id
     LEFT JOIN org.organizations o ON o.id = e.organization_id
     LEFT JOIN org.admissions adm
       ON e.event_type IN ('ALTA_APROBADA', 'ALTA_RECHAZADA', 'ALTA_POR_INVITACION')
      AND adm.id = e.entity_id
     LEFT JOIN identity.invitations inv
       ON e.event_type IN ('INVITACION_CREADA', 'INVITACION_REVOCADA', 'INVITACION_GESTOR_CREADA')
      AND inv.id = e.entity_id
     LEFT JOIN identity.users target_u
       ON e.event_type = 'ESTADO_CUENTA_ACTUALIZADO'
      AND target_u.id = e.entity_id
     LEFT JOIN org.organizations target_o
       ON e.event_type = 'ORGANIZACION_ESTADO_ACTUALIZADO'
      AND target_o.id = e.entity_id
     LEFT JOIN logistics.requests req ON req.id = e.request_id
     LEFT JOIN org.organizations req_com ON req_com.id = req.community_id
     LEFT JOIN territory.districts req_dist ON req_dist.code = req_com.district_code
     LEFT JOIN territory.provinces req_prov ON req_prov.code = req_dist.province_code
     LEFT JOIN territory.departments req_dep ON req_dep.code = req_prov.department_code
     LEFT JOIN identity.users issuer_u
       ON e.event_type IN ('ALTA_POR_INVITACION', 'GESTOR_REGISTRADO')
      AND (e.data->>'issuer') ~ '^[0-9a-fA-F-]{36}$'
      AND issuer_u.id = (e.data->>'issuer')::uuid
     WHERE ${whereSql}
     ORDER BY e.seq DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams,
  );

  const items: AdminActivityItem[] = eventsResult.rows.map((row) => {
    const described = scope === 'access' ? describeAccessEvent(row) : describeOperationEvent(row);
    return {
      id: row.seq,
      occurredAt: row.occurred_at.toISOString(),
      scope,
      ...described,
      actorName: row.actor_name ?? 'Sistema',
      actorRoleLabel: roleLabel(row),
      ...(row.org_name ? { organizationName: row.org_name } : {}),
    };
  });

  return {
    scope,
    page: safePage,
    pageSize,
    total,
    totalPages,
    items,
    actorSummaries,
  };
}
