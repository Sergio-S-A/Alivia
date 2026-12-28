import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import type { z } from 'zod';
import {
  adminPassword,
  password as memberPassword,
  type accountState,
  type changePassword,
  type invitation,
  type login,
  type register,
  type selectContext,
  type selectPrimaryRole,
} from '@alivia/contracts/api';
import { audit } from '../audit/repository.ts';
import { ensureOrganizationCanDeactivate } from '../organizations/repository.ts';
import {
  ApiError,
  fail,
  required,
  transaction,
  type Pool,
  type Queryable,
  type PoolClient,
} from '../../infra/database.ts';
import {
  isRootAdmin,
  mayDelegate,
  rolePermissions,
  requireAdmin,
  requireRootAdmin,
  type Actor,
  type AdminLevel,
  type Role,
  type Permission,
} from './permissions.ts';

const derive = promisify(scrypt);
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const sessionMaxAge = 8 * 60 * 60;
export const sessionCookie = 'alivia_session';

interface UserRow {
  id: string;
  name: string;
  username: string;
  admin: boolean;
  admin_level: AdminLevel | null;
  primary_role: Role | null;
}
interface Context {
  membershipId: string;
  organizationId: string;
  name: string;
  role: Role;
  responsible: boolean;
  permissions: Permission[];
}
interface InviteRow {
  id: string;
  username: string;
  kind: Role | null;
  invite_admin_level: 'OPERATOR' | null;
  organization_id: string | null;
  permissions: Permission[];
  issuer: string;
  accepted_by: string | null;
  revoked_at: Date | null;
  expires_at: Date;
  succession: boolean;
  succession_version: number | null;
  succession_reason: string | null;
}

async function contexts(db: Queryable, userId: string) {
  return (
    await db.query<Context>(
      `SELECT m.id AS "membershipId", o.id AS "organizationId", o.name, o.kind AS role,
    m.responsible, m.permissions
    FROM org.memberships m JOIN org.organizations o ON o.id=m.organization_id
    WHERE m.user_id=$1 AND m.active AND o.active ORDER BY m.created_at,m.id`,
      [userId],
    )
  ).rows;
}

function sessionView(user: UserRow, options: Context[], current?: Context): Actor {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    role: user.admin ? 'ADMIN' : (current?.role ?? 'PENDING'),
    adminLevel: user.admin ? (user.admin_level ?? 'ROOT') : null,
    primaryRole: user.primary_role,
    membershipId: current?.membershipId ?? null,
    organizationId: current?.organizationId ?? null,
    permissions: current
      ? current.responsible
        ? rolePermissions[current.role]
        : current.permissions
      : [],
    contexts: options.map(({ membershipId, organizationId, name, role }) => ({
      membershipId,
      organizationId,
      name,
      role,
    })),
  };
}

export async function readSession(db: Queryable, token?: string, lock = false) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token))
    fail(401, 'Inicia sesión con una cuenta activa.');
  const {
    rows: [row],
  } = await db.query<UserRow & { membership_id: string | null }>(
    `
    SELECT u.id,u.name,u.username,u.admin,u.admin_level,u.primary_role,s.membership_id
    FROM identity.sessions s JOIN identity.users u ON u.id=s.user_id
    WHERE s.token_hash=$1 AND s.expires_at>now() AND u.state='ACTIVE'
    ${lock ? 'FOR UPDATE OF s' : ''}`,
    [hash(token)],
  );
  if (!row) fail(401, 'La sesión venció. Inicia sesión nuevamente.');
  if (lock && row.membership_id) {
    await db.query('SELECT id FROM org.memberships WHERE id=$1 FOR SHARE', [row.membership_id]);
  }
  const options = await contexts(db, row.id);
  const current = row.admin
    ? undefined
    : (options.find((c) => c.membershipId === row.membership_id) ??
      (!row.membership_id
        ? (options.find((c) => c.role === row.primary_role) ?? options[0])
        : undefined));
  return sessionView(row, options, current);
}

const MAX_SESSIONS_PER_USER = 5;

async function newSession(db: PoolClient, user: UserRow, previous?: string) {
  const options = await contexts(db, user.id);
  const current = user.admin
    ? undefined
    : (options.find((c) => c.role === user.primary_role) ?? options[0]);
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hash(token);
  if (previous)
    await db.query('DELETE FROM identity.sessions WHERE token_hash=$1', [hash(previous)]);
  await db.query('DELETE FROM identity.sessions WHERE user_id=$1 AND expires_at<=now()', [user.id]);
  await db.query(
    `INSERT INTO identity.sessions (token_hash,user_id,membership_id,expires_at)
    VALUES ($1,$2,$3,now()+$4*interval '1 second')`,
    [tokenHash, user.id, current?.membershipId ?? null, sessionMaxAge],
  );
  await db.query(
    `DELETE FROM identity.sessions
     WHERE user_id=$1
       AND token_hash NOT IN (
         SELECT token_hash FROM identity.sessions
         WHERE user_id=$1 AND expires_at>now()
         ORDER BY expires_at DESC, token_hash DESC
         LIMIT $2
       )`,
    [user.id, MAX_SESSIONS_PER_USER],
  );
  return { token, actor: sessionView(user, options, current) };
}

export interface PasswordCredentials {
  salt: string;
  passwordHash: string;
}

export async function hashPassword(password: string): Promise<PasswordCredentials> {
  const salt = randomBytes(16).toString('hex');
  const passwordHash = ((await derive(password, salt, 64)) as Buffer).toString('hex');
  return { salt, passwordHash };
}

async function createUser(
  db: PoolClient,
  user: {
    name: string;
    username: string;
    password: string;
    role?: Role;
    adminLevel?: AdminLevel;
  },
  precomputed?: PasswordCredentials,
) {
  const isAdmin = !user.role;
  const adminLevel = isAdmin ? (user.adminLevel ?? 'ROOT') : null;
  if (isAdmin && user.password.length < 12)
    fail(
      422,
      adminLevel === 'OPERATOR'
        ? 'La contraseña de gestor administrativo requiere al menos 12 caracteres.'
        : 'La contraseña de Superadministrador requiere al menos 12 caracteres.',
    );
  if (user.password.trim().toLowerCase() === user.username.trim().toLowerCase())
    fail(422, 'La contraseña no puede ser igual a tu usuario.');
  await lockUsername(db, user.username);
  const existing = await db.query<{ state: string }>(
    `SELECT state FROM identity.users WHERE lower(username)=lower($1)
     UNION ALL
     SELECT u.state FROM identity.login_aliases a JOIN identity.users u ON u.id=a.user_id
       WHERE lower(a.username)=lower($1)
     LIMIT 1`,
    [user.username],
  );
  if (existing.rows[0]) {
    if (existing.rows[0].state === 'DELETED')
      fail(
        409,
        'Ese usuario pertenece a una cuenta dada de baja. El Superadministrador puede reactivarla desde Usuarios.',
      );
    if (existing.rows[0].state === 'SUSPENDED')
      fail(
        409,
        'Ese usuario pertenece a una cuenta suspendida. El Superadministrador puede reactivarla desde Usuarios.',
      );
    fail(409, 'Ese usuario ya pertenece a una cuenta.');
  }
  const { salt, passwordHash } = precomputed ?? (await hashPassword(user.password));
  const row = await required<UserRow>(
    db,
    `INSERT INTO identity.users(name,username,admin,admin_level,primary_role) VALUES ($1,$2,$3,$4,$5)
    RETURNING id,name,username,admin,admin_level,primary_role`,
    [user.name, user.username, isAdmin, adminLevel, user.role ?? null],
  );
  await db.query('INSERT INTO identity.credentials(user_id,salt,password_hash) VALUES ($1,$2,$3)', [
    row.id,
    salt,
    passwordHash,
  ]);
  return row;
}

export async function bootstrapAdministrator(
  db: PoolClient,
  user: { name: string; username: string; password: string },
  precomputed?: PasswordCredentials,
) {
  await db.query('SELECT pg_advisory_xact_lock(16223302)');
  const { rows } = await db.query('SELECT 1 FROM identity.users WHERE admin LIMIT 1');
  if (rows.length) fail(409, 'La administración ya está provisionada.');
  const account = await createUser(db, { ...user, adminLevel: 'ROOT' }, precomputed);
  await audit(db, null, 'ADMIN_PROVISIONADO', account.id);
  return account.id;
}

export async function authenticate(pool: Pool, input: z.infer<typeof login>, previous?: string) {
  const {
    rows: [row],
  } = await pool.query<UserRow & { salt: string; password_hash: string; state: string }>(
    `SELECT u.id,u.name,u.username,u.admin,u.admin_level,u.primary_role,u.state,c.salt,c.password_hash
       FROM identity.users u JOIN identity.credentials c ON c.user_id=u.id
       WHERE u.username=$1 OR u.id=(SELECT user_id FROM identity.login_aliases WHERE username=$1)`,
    [input.username],
  );
  const candidate = (await derive(
    input.password,
    row?.salt ?? '00000000000000000000000000000000',
    64,
  )) as Buffer;
  const stored = Buffer.from(row?.password_hash ?? '0'.repeat(128), 'hex');
  if (!timingSafeEqual(candidate, stored) || !row || row.state !== 'ACTIVE')
    fail(401, 'Usuario o contraseña incorrectos.');
  return transaction(pool, async (db) => {
    const {
      rows: [live],
    } = await db.query<UserRow & { state: string }>(
      'SELECT id,name,username,admin,admin_level,primary_role,state FROM identity.users WHERE id=$1 FOR SHARE',
      [row.id],
    );
    if (!live || live.state !== 'ACTIVE') fail(401, 'Usuario o contraseña incorrectos.');
    return newSession(db, live, previous);
  });
}

export async function logIn(db: PoolClient, input: z.infer<typeof login>, previous?: string) {
  const {
    rows: [row],
  } = await db.query<UserRow & { salt: string; password_hash: string; state: string }>(
    `SELECT u.id,u.name,u.username,u.admin,u.admin_level,u.primary_role,u.state,c.salt,c.password_hash
       FROM identity.users u JOIN identity.credentials c ON c.user_id=u.id
       WHERE u.username=$1 OR u.id=(SELECT user_id FROM identity.login_aliases WHERE username=$1)
       FOR SHARE OF u`,
    [input.username],
  );
  const candidate = (await derive(
    input.password,
    row?.salt ?? '00000000000000000000000000000000',
    64,
  )) as Buffer;
  const stored = Buffer.from(row?.password_hash ?? '0'.repeat(128), 'hex');
  if (!timingSafeEqual(candidate, stored) || !row || row.state !== 'ACTIVE')
    fail(401, 'Usuario o contraseña incorrectos.');
  return newSession(db, row, previous);
}

export async function logOut(db: PoolClient, token: string) {
  await db.query('DELETE FROM identity.sessions WHERE token_hash=$1', [hash(token)]);
  return { ok: true };
}
export async function revokeSessions(db: PoolClient, actor: Actor) {
  await db.query('DELETE FROM identity.sessions WHERE user_id=$1', [actor.id]);
  return { ok: true };
}

function fieldFail(status: number, message: string, field: string): never {
  throw Object.assign(new ApiError(status, message), { fields: { [field]: message } });
}

export async function changeOwnPassword(
  pool: Pool,
  currentToken: string | undefined,
  input: z.infer<typeof changePassword>,
) {
  if (!currentToken || !/^[A-Za-z0-9_-]{43}$/.test(currentToken))
    fail(401, 'Inicia sesión con una cuenta activa.');
  const tokenHash = hash(currentToken);
  const {
    rows: [row],
  } = await pool.query<UserRow & { salt: string; password_hash: string }>(
    `SELECT u.id,u.name,u.username,u.admin,u.admin_level,u.primary_role,c.salt,c.password_hash
     FROM identity.sessions s
     JOIN identity.users u ON u.id=s.user_id
     JOIN identity.credentials c ON c.user_id=u.id
     WHERE s.token_hash=$1 AND s.expires_at>now() AND u.state='ACTIVE'`,
    [tokenHash],
  );
  if (!row) fail(401, 'La sesión venció. Inicia sesión nuevamente.');
  const candidate = (await derive(input.currentPassword, row.salt, 64)) as Buffer;
  const stored = Buffer.from(row.password_hash, 'hex');
  if (!timingSafeEqual(candidate, stored))
    fieldFail(422, 'La contraseña actual no es correcta.', 'currentPassword');
  if (input.newPassword === input.currentPassword)
    fieldFail(422, 'La nueva contraseña debe ser distinta a la actual.', 'newPassword');
  const minLength = row.admin ? 12 : 8;
  if (input.newPassword.length < minLength)
    fieldFail(
      422,
      row.admin
        ? 'La contraseña de administración requiere al menos 12 caracteres.'
        : 'La contraseña debe tener al menos 8 caracteres.',
      'newPassword',
    );
  const policy = (row.admin ? adminPassword : memberPassword).safeParse(input.newPassword);
  if (!policy.success) fieldFail(422, 'Elige una contraseña menos predecible.', 'newPassword');
  const normalizedNew = input.newPassword.trim().toLowerCase();
  const { rows: aliases } = await pool.query<{ username: string }>(
    'SELECT username FROM identity.login_aliases WHERE user_id=$1',
    [row.id],
  );
  const ownUsernames = [row.username, ...aliases.map((alias) => alias.username)];
  if (ownUsernames.some((name) => name.trim().toLowerCase() === normalizedNew))
    fieldFail(422, 'La contraseña no puede ser igual a tu usuario.', 'newPassword');
  const nextCredentials = await hashPassword(input.newPassword);
  return transaction(pool, async (db) => {
    const {
      rows: [live],
    } = await db.query<UserRow & { state: string }>(
      'SELECT id,name,username,admin,admin_level,primary_role,state FROM identity.users WHERE id=$1 FOR UPDATE',
      [row.id],
    );
    if (!live || live.state !== 'ACTIVE') fail(401, 'La sesión venció. Inicia sesión nuevamente.');
    const {
      rows: [liveSession],
    } = await db.query<{ membership_id: string | null }>(
      'SELECT membership_id FROM identity.sessions WHERE token_hash=$1 AND user_id=$2 AND expires_at>now() FOR UPDATE',
      [tokenHash, live.id],
    );
    if (!liveSession) fail(401, 'La sesión venció. Inicia sesión nuevamente.');
    await db.query('UPDATE identity.credentials SET salt=$2,password_hash=$3 WHERE user_id=$1', [
      live.id,
      nextCredentials.salt,
      nextCredentials.passwordHash,
    ]);
    const deleted = await db.query('DELETE FROM identity.sessions WHERE user_id=$1', [live.id]);
    const revokedOtherSessions = Math.max(0, (deleted.rowCount ?? 1) - 1);
    const nextToken = randomBytes(32).toString('base64url');
    await db.query(
      `INSERT INTO identity.sessions (token_hash,user_id,membership_id,expires_at)
       VALUES ($1,$2,$3,now()+$4*interval '1 second')`,
      [hash(nextToken), live.id, liveSession.membership_id, sessionMaxAge],
    );
    const options = await contexts(db, live.id);
    const current = live.admin
      ? undefined
      : (options.find((c) => c.membershipId === liveSession.membership_id) ??
        (!liveSession.membership_id
          ? (options.find((c) => c.role === live.primary_role) ?? options[0])
          : undefined));
    const actor = sessionView(live, options, current);
    await audit(db, actor, 'CONTRASENA_ACTUALIZADA', live.id, {
      data: { revokedOtherSessions },
    });
    return { token: nextToken, actor, revokedOtherSessions };
  });
}

export async function changeContext(
  db: PoolClient,
  actor: Actor,
  token: string,
  input: z.infer<typeof selectContext>,
) {
  const options = await contexts(db, actor.id);
  const current = options.find((c) => c.membershipId === input.membershipId);
  if (input.membershipId && !current) fail(403, 'Ese espacio de trabajo no está autorizado.');
  await db.query('UPDATE identity.sessions SET membership_id=$2 WHERE token_hash=$1', [
    hash(token),
    current?.membershipId ?? null,
  ]);
  return sessionView(
    {
      ...actor,
      admin: actor.role === 'ADMIN',
      admin_level: actor.role === 'ADMIN' ? (actor.adminLevel ?? 'ROOT') : null,
      primary_role: actor.primaryRole,
    },
    options,
    current,
  );
}

export async function changePrimary(
  db: PoolClient,
  actor: Actor,
  input: z.infer<typeof selectPrimaryRole>,
) {
  if (actor.role === 'ADMIN' || !actor.contexts.some((c) => c.role === input.role))
    fail(403, 'El rol principal debe estar habilitado.');
  const user = await required<{ version: number }>(
    db,
    'UPDATE identity.users SET primary_role=$2,version=version+1 WHERE id=$1 RETURNING version',
    [actor.id, input.role],
  );
  await audit(db, actor, 'ROL_PRINCIPAL_ACTUALIZADO', actor.id, { data: { role: input.role } });
  return { id: actor.id, version: user.version };
}

export async function changeAccount(
  db: PoolClient,
  actor: Actor,
  userId: string,
  input: z.infer<typeof accountState>,
) {
  requireRootAdmin(actor);
  const account = await required<{
    admin: boolean;
    admin_level: AdminLevel | null;
    version: number;
    state: string;
  }>(db, 'SELECT admin,admin_level,version,state FROM identity.users WHERE id=$1 FOR UPDATE', [
    userId,
  ]);
  if (userId === actor.id || (account.admin && account.admin_level !== 'OPERATOR'))
    fail(403, 'Esta cuenta no admite ese cambio.');
  if (account.version !== input.version) fail(409, 'La cuenta cambió. Actualiza su versión.');
  if (account.state === input.state) fail(409, 'La cuenta ya tiene ese estado.');
  if (account.state === 'DELETED' && input.state !== 'ACTIVE')
    fail(409, 'Una cuenta dada de baja solo puede reactivarse.');
  if (input.state !== 'ACTIVE') {
    const owned = await db.query<{ id: string; kind: Role }>(
      `SELECT o.id, o.kind FROM org.memberships m JOIN org.organizations o ON o.id=m.organization_id
      WHERE m.user_id=$1 AND m.active AND m.responsible AND o.active FOR UPDATE OF o`,
      [userId],
    );
    if (owned.rows.length) {
      if (!input.deactivateOwnedOrganizations)
        fail(409, 'Transfiere antes las responsabilidades activas.');
      for (const org of owned.rows) {
        await ensureOrganizationCanDeactivate(db, org.id);
      }
      for (const org of owned.rows) {
        await db.query(
          `UPDATE identity.sessions SET membership_id=NULL
           WHERE membership_id IN (SELECT id FROM org.memberships WHERE organization_id=$1)`,
          [org.id],
        );
        await db.query('UPDATE org.organizations SET active=false,version=version+1 WHERE id=$1', [
          org.id,
        ]);
        await audit(db, actor, 'ORGANIZACION_ESTADO_ACTUALIZADO', org.id, {
          organizationId: org.id,
          data: { kind: org.kind, active: false, reason: input.reason },
        });
      }
    }
    const soleOperator = await db.query(
      `SELECT 1 FROM org.memberships m
      JOIN org.organizations o ON o.id=m.organization_id
      JOIN logistics.dispatches d ON d.brigade_id=m.organization_id
      WHERE m.user_id=$1 AND m.active AND o.active AND 'transfers'=ANY(m.permissions)
        AND d.state IN ('AUTORIZADO','EN_TRANSITO','INTERRUMPIDO','LLEGADA_REGISTRADA')
        AND NOT EXISTS (SELECT 1 FROM org.memberships n JOIN identity.users u ON u.id=n.user_id
          WHERE n.organization_id=m.organization_id AND n.user_id<>m.user_id AND n.active AND u.state='ACTIVE'
            AND (n.responsible OR 'transfers'=ANY(n.permissions))) LIMIT 1`,
      [userId],
    );
    if (soleOperator.rows.length)
      fail(409, 'La brigada necesita otro operador para completar el traslado.');
    await db.query('DELETE FROM identity.sessions WHERE user_id=$1', [userId]);
  }
  await db.query('UPDATE identity.users SET state=$2,version=version+1 WHERE id=$1', [
    userId,
    input.state,
  ]);
  await audit(db, actor, 'ESTADO_CUENTA_ACTUALIZADO', userId, {
    data: {
      state: input.state,
      reason: input.reason,
      ...(input.deactivateOwnedOrganizations ? { deactivatedOwnedOrganizations: true } : {}),
    },
  });
  return { id: userId, version: account.version + 1 };
}

export const signInvite = (secret: string, id: string) =>
  createHmac('sha256', secret)
    .update('alivia:invitation:' + id)
    .digest('base64url');
async function inviteAuthorized(db: Queryable, invite: InviteRow) {
  const issuer = await required<{ admin: boolean; admin_level: AdminLevel | null; state: string }>(
    db,
    'SELECT admin,admin_level,state FROM identity.users WHERE id=$1',
    [invite.issuer],
    'Invitación no disponible.',
  );
  if (issuer.state !== 'ACTIVE') fail(410, 'La autorización de la invitación venció.');
  if (invite.invite_admin_level === 'OPERATOR') {
    if (!issuer.admin || issuer.admin_level !== 'ROOT')
      fail(410, 'La autorización de la invitación venció.');
    return;
  }
  if (invite.succession && (!issuer.admin || issuer.admin_level !== 'ROOT'))
    fail(410, 'La autorización de la invitación venció.');
  if (!invite.organization_id) {
    if (!issuer.admin) fail(410, 'La autorización de la invitación venció.');
    return;
  }
  const active = (
    await db.query('SELECT 1 FROM org.organizations WHERE id=$1 AND active', [
      invite.organization_id,
    ])
  ).rowCount;
  if (!active) fail(410, 'La organización ya no está habilitada.');
  if (issuer.admin) return;
  const {
    rows: [member],
  } = await db.query<{ responsible: boolean; permissions: Permission[] }>(
    'SELECT responsible,permissions FROM org.memberships WHERE organization_id=$1 AND user_id=$2 AND active',
    [invite.organization_id, invite.issuer],
  );
  if (
    !member ||
    (!member.responsible &&
      (!member.permissions.includes('members') ||
        invite.permissions.some((p) => !member.permissions.includes(p))))
  )
    fail(410, 'La autorización de la invitación venció.');
}

async function liveInvitation(db: Queryable, token: string, lock: boolean) {
  const invite = await required<InviteRow>(
    db,
    'SELECT * FROM identity.invitations WHERE token_hash=$1' + (lock ? ' FOR UPDATE' : ''),
    [hash(token)],
    'Invitación no disponible.',
  );
  if (invite.accepted_by || invite.revoked_at || invite.expires_at.getTime() <= Date.now())
    fail(410, 'Solicita una invitación vigente.');
  await inviteAuthorized(db, invite);
  return invite;
}
export async function browserInvitation(db: Queryable, value: string) {
  const invite = await liveInvitation(db, value, false);
  const {
    rows: [recipient],
  } = await db.query<{ id: string }>(
    `SELECT id FROM identity.users WHERE username=$1
    UNION SELECT user_id FROM identity.login_aliases WHERE username=$1`,
    [invite.username],
  );
  return {
    role: invite.kind,
    adminLevel: invite.invite_admin_level,
    username: invite.username,
    organizationId: invite.organization_id,
    targetUserId: recipient?.id ?? null,
    succession: invite.succession,
    expiresAt: invite.expires_at.toISOString(),
  };
}

export async function makeAdminOperatorInvitation(
  db: PoolClient,
  actor: Actor,
  username: string,
  secret: string,
) {
  requireRootAdmin(actor);
  await lockUsername(db, username);
  const { rows: existing } = await db.query<{ state: string }>(
    `SELECT state FROM identity.users WHERE lower(username)=lower($1)
     UNION ALL
     SELECT u.state FROM identity.login_aliases a JOIN identity.users u ON u.id=a.user_id
       WHERE lower(a.username)=lower($1)
     LIMIT 1`,
    [username],
  );
  if (existing.length) {
    if (existing[0].state === 'DELETED')
      fail(
        409,
        'Ese usuario pertenece a una cuenta dada de baja. Si corresponde a la misma persona, puedes reactivarla desde Usuarios.',
      );
    fail(409, 'Ese usuario ya pertenece a una cuenta. Elige un usuario exclusivo para el gestor.');
  }
  const { rows: pending } = await db.query(
    `SELECT 1 FROM identity.invitations
     WHERE lower(username)=lower($1) AND accepted_by IS NULL AND revoked_at IS NULL AND expires_at>now()
     LIMIT 1`,
    [username],
  );
  if (pending.length) fail(409, 'Ya hay una invitación vigente para ese usuario.');
  const id = randomUUID(),
    token = signInvite(secret, id);
  await db.query(
    `INSERT INTO identity.invitations
      (id,token_hash,username,kind,invite_admin_level,organization_id,permissions,issuer,expires_at,succession)
     VALUES ($1,$2,$3,NULL,'OPERATOR',NULL,'{}',$4,now()+interval '72 hours',false)`,
    [id, hash(token), username, actor.id],
  );
  await audit(db, actor, 'INVITACION_GESTOR_CREADA', id, { data: { username } });
  return { id };
}

export async function makeInvitation(
  db: PoolClient,
  actor: Actor,
  input: z.infer<typeof invitation>,
  secret: string,
) {
  let successionVersion: number | null = null;
  if (input.succession) {
    requireRootAdmin(actor);
    if (!input.organizationId || input.permissions.length)
      fail(422, 'El relevo requiere una organización y un motivo.');
  }
  if (!input.organizationId) {
    requireAdmin(actor);
    if (input.permissions.length)
      fail(422, 'El alta de una organización no usa permisos de equipo.');
  } else {
    if (actor.role === 'ADMIN' && !isRootAdmin(actor))
      fail(403, 'Acción reservada al Superadministrador titular.');
    if (
      actor.role !== 'ADMIN' &&
      (actor.organizationId !== input.organizationId || !actor.permissions.includes('members'))
    )
      fail(403, 'Invitación fuera de tu equipo.');
    const organization = await required<{ kind: Role; active: boolean; version: number }>(
      db,
      'SELECT kind,active,version FROM org.organizations WHERE id=$1',
      [input.organizationId],
    );
    if (!organization.active || organization.kind !== input.role)
      fail(422, 'Selecciona una organización activa del mismo tipo.');
    if (input.succession) successionVersion = organization.version;
    mayDelegate(
      input.role,
      input.permissions,
      actor.role === 'ADMIN' ? undefined : actor.permissions,
    );
  }
  await lockUsername(db, input.username);
  const { rows: existingRecipient } = await db.query<{ state: string }>(
    `SELECT state FROM identity.users WHERE lower(username)=lower($1)
     UNION ALL
     SELECT u.state FROM identity.login_aliases a JOIN identity.users u ON u.id=a.user_id
       WHERE lower(a.username)=lower($1)
     LIMIT 1`,
    [input.username],
  );
  if (existingRecipient[0] && existingRecipient[0].state !== 'ACTIVE')
    fail(
      409,
      'Ese usuario pertenece a una cuenta dada de baja o suspendida. El Superadministrador debe reactivarla primero desde Usuarios.',
    );
  const { rows: pending } = await db.query(
    `SELECT 1 FROM identity.invitations
    WHERE username=$1
      AND ((kind=$2 AND organization_id IS NOT DISTINCT FROM $3) OR invite_admin_level IS NOT NULL)
      AND accepted_by IS NULL AND revoked_at IS NULL AND expires_at>now() LIMIT 1`,
    [input.username, input.role, input.organizationId ?? null],
  );
  if (pending.length) fail(409, 'Ya hay una invitación vigente para ese acceso.');
  const id = randomUUID(),
    token = signInvite(secret, id);
  await db.query(
    `INSERT INTO identity.invitations
      (id,token_hash,username,kind,organization_id,permissions,issuer,expires_at,succession,succession_version,succession_reason)
    VALUES ($1,$2,$3,$4,$5,$6,$7,now()+interval '72 hours',$8,$9,$10)`,
    [
      id,
      hash(token),
      input.username,
      input.role,
      input.organizationId ?? null,
      input.permissions,
      actor.id,
      Boolean(input.succession),
      successionVersion,
      input.succession ?? null,
    ],
  );
  await audit(db, actor, 'INVITACION_CREADA', id, {
    organizationId: input.organizationId,
    data: { username: input.username, role: input.role, succession: Boolean(input.succession) },
  });
  return { id };
}

function managesInvite(actor: Actor, invite: InviteRow) {
  if (isRootAdmin(actor)) return;
  if (actor.role === 'ADMIN') {
    if (
      invite.invite_admin_level ||
      invite.succession ||
      invite.organization_id ||
      invite.issuer !== actor.id
    )
      fail(403, 'Solo puedes gestionar las invitaciones que emitiste.');
    return;
  }
  if (
    !invite.organization_id ||
    invite.organization_id !== actor.organizationId ||
    invite.issuer !== actor.id ||
    !actor.permissions.includes('members')
  )
    fail(404, 'Invitación no disponible.');
}

export async function reopenInvitation(db: Queryable, actor: Actor, id: string, secret: string) {
  const invite = await required<InviteRow>(db, 'SELECT * FROM identity.invitations WHERE id=$1', [
    id,
  ]);
  managesInvite(actor, invite);
  const token = signInvite(secret, id);
  await liveInvitation(db, token, false);
  return { id, token };
}

export async function revokeInvitation(db: PoolClient, actor: Actor, id: string) {
  const invite = await required<InviteRow>(
    db,
    'SELECT * FROM identity.invitations WHERE id=$1 FOR UPDATE',
    [id],
  );
  managesInvite(actor, invite);
  if (invite.accepted_by || invite.revoked_at) fail(409, 'La invitación ya no está pendiente.');
  await db.query('UPDATE identity.invitations SET revoked_at=now() WHERE id=$1', [id]);
  await audit(db, actor, 'INVITACION_REVOCADA', id, {
    organizationId: invite.organization_id ?? undefined,
    data: {
      username: invite.username,
      role: invite.kind,
      inviteAdminLevel: invite.invite_admin_level,
    },
  });
  return { id };
}

async function applyInvite(db: PoolClient, user: UserRow, invite: InviteRow) {
  const alias =
    user.username === invite.username ||
    (
      await db.query('SELECT 1 FROM identity.login_aliases WHERE user_id=$1 AND username=$2', [
        user.id,
        invite.username,
      ])
    ).rowCount;
  if (user.admin || !alias) fail(403, 'La invitación corresponde a otra cuenta.');
  if (invite.succession) {
    const current = await required<{ version: number }>(
      db,
      'SELECT version FROM org.organizations WHERE id=$1 AND active FOR UPDATE',
      [invite.organization_id],
    );
    if (current.version !== invite.succession_version)
      fail(409, 'La organización cambió. Solicita una invitación de relevo vigente.');
  }
  if (invite.organization_id)
    await db.query(
      `INSERT INTO org.memberships (organization_id,user_id,permissions)
    VALUES ($1,$2,$3) ON CONFLICT (organization_id,user_id) WHERE active DO NOTHING`,
      [invite.organization_id, user.id, invite.permissions],
    );
  if (invite.succession) {
    await db.query(
      "UPDATE org.memberships SET responsible=false,permissions='{}',version=version+1 WHERE organization_id=$1 AND active AND responsible AND user_id<>$2",
      [invite.organization_id, user.id],
    );
    await db.query(
      'UPDATE org.memberships SET responsible=true,version=version+1 WHERE organization_id=$1 AND active AND user_id=$2',
      [invite.organization_id, user.id],
    );
    await db.query('UPDATE org.organizations SET version=version+1 WHERE id=$1', [
      invite.organization_id,
    ]);
    await audit(db, sessionView(user, []), 'RESPONSABLE_CAMBIADO', user.id, {
      organizationId: invite.organization_id ?? undefined,
      data: { reason: invite.succession_reason },
    });
  }
  await db.query('UPDATE identity.invitations SET accepted_by=$2 WHERE id=$1', [
    invite.id,
    user.id,
  ]);
  await audit(db, sessionView(user, []), 'INVITACION_ACEPTADA', invite.id, {
    organizationId: invite.organization_id ?? undefined,
  });
}

async function lockUsername(db: PoolClient, value: string) {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,16223305))', [value]);
}

export async function addBrowserAccess(db: PoolClient, actor: Actor, role: Role, username: string) {
  if (actor.role === 'ADMIN') fail(403, 'Este acceso corresponde a una cuenta personal.');
  await lockUsername(db, username);
  const {
    rows: [owner],
  } = await db.query<{ id: string }>(
    `SELECT id FROM identity.users WHERE username=$1
      UNION SELECT user_id FROM identity.login_aliases WHERE username=$1`,
    [username],
  );
  if (owner && owner.id !== actor.id) fail(409, 'Ese usuario pertenece a otra cuenta.');
  if (username !== actor.username && !owner) {
    const { rows: invited } = await db.query(
      `SELECT 1 FROM identity.invitations
        WHERE lower(username)=lower($1) AND accepted_by IS NULL AND revoked_at IS NULL AND expires_at>now()
        LIMIT 1`,
      [username],
    );
    if (invited.length) fail(409, 'Ese usuario tiene una invitación pendiente.');
  }
  if (username !== actor.username) {
    const {
      rows: [existingForRole],
    } = await db.query<{ username: string }>(
      `SELECT username FROM identity.login_aliases
        WHERE user_id=$1 AND access_type=$2 AND username<>$3 LIMIT 1`,
      [actor.id, role, username],
    );
    if (existingForRole) fail(409, 'Ya registraste un usuario de acceso para este tipo de perfil.');
    await db.query(
      `INSERT INTO identity.login_aliases(user_id,username,access_type) VALUES ($1,$2,$3)
        ON CONFLICT(username) DO UPDATE SET access_type=excluded.access_type`,
      [actor.id, username, role],
    );
  }
  await db.query(
    `UPDATE identity.users SET extra_roles=array_append(extra_roles,$2::org.kind),version=version+1
      WHERE id=$1 AND $2::org.kind<>ALL(extra_roles)`,
    [actor.id, role],
  );
  await audit(db, actor, 'USUARIO_DE_ACCESO_REGISTRADO', actor.id, { data: { role } });
  return { id: actor.id };
}

export async function registerAdminOperator(
  db: PoolClient,
  input: { name: string; username: string; password: string; invitationToken: string },
  precomputed?: PasswordCredentials,
) {
  await lockUsername(db, input.username);
  const invite = await liveInvitation(db, input.invitationToken, true);
  if (invite.invite_admin_level !== 'OPERATOR')
    fail(403, 'La invitación no corresponde a un acceso de gestor administrativo.');
  if (invite.username !== input.username) fail(403, 'La invitación corresponde a otro usuario.');
  const user = await createUser(
    db,
    {
      name: input.name,
      username: input.username,
      password: input.password,
      adminLevel: 'OPERATOR',
    },
    precomputed,
  );
  await db.query('UPDATE identity.invitations SET accepted_by=$2 WHERE id=$1', [
    invite.id,
    user.id,
  ]);
  await audit(db, sessionView(user, []), 'GESTOR_REGISTRADO', user.id, {
    data: { username: user.username, name: user.name, issuer: invite.issuer },
  });
  return newSession(db, user);
}

export async function signUp(
  db: PoolClient,
  input: z.infer<typeof register>,
  precomputed?: PasswordCredentials,
) {
  await lockUsername(db, input.username);
  if (!input.invitationToken) {
    const { rows } = await db.query(
      `SELECT 1 FROM identity.invitations WHERE username=$1
      AND accepted_by IS NULL AND revoked_at IS NULL AND expires_at>now() LIMIT 1`,
      [input.username],
    );
    if (rows.length) fail(409, 'Usa el enlace de invitación para registrar este usuario.');
  }
  const invite = input.invitationToken
    ? await liveInvitation(db, input.invitationToken, true)
    : undefined;
  if (invite?.invite_admin_level)
    fail(403, 'Usa el enlace de activación de gestor para esta invitación.');
  if (invite && invite.kind !== input.role)
    fail(403, 'La invitación corresponde a otro tipo de acceso.');
  const user = await createUser(db, input, precomputed);
  if (invite) await applyInvite(db, user, invite);
  await audit(db, sessionView(user, []), 'CUENTA_REGISTRADA', user.id);
  return newSession(db, user);
}

export async function acceptInvitation(db: PoolClient, actor: Actor, token: string) {
  const invite = await liveInvitation(db, token, true);
  if (invite.invite_admin_level)
    fail(403, 'Las cuentas de gestor administrativo deben crearse con su propio usuario.');
  await applyInvite(
    db,
    {
      ...actor,
      admin: actor.role === 'ADMIN',
      admin_level: actor.role === 'ADMIN' ? (actor.adminLevel ?? 'ROOT') : null,
      primary_role: actor.primaryRole,
    },
    invite,
  );
  return { id: invite.id };
}

export async function enrollmentInvitation(db: Queryable, actor: Actor, role: Role) {
  const {
    rows: [row],
  } = await db.query<{ id: string; issuer: string; created_at: Date }>(
    `SELECT i.id,i.issuer,i.created_at FROM identity.invitations i
    JOIN identity.users u ON u.id=i.issuer AND u.admin AND u.state='ACTIVE'
    WHERE i.organization_id IS NULL AND i.accepted_by=$1 AND i.kind=$2 AND i.revoked_at IS NULL AND i.expires_at>now()
    AND NOT EXISTS (SELECT 1 FROM org.admissions WHERE applicant_id=$1 AND kind=$2 AND state='APPROVED')
    ORDER BY i.created_at DESC LIMIT 1`,
    [actor.id, role],
  );
  return row;
}
