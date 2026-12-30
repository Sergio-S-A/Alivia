import { z } from 'zod';
import { fail, type Pool, type Queryable } from '../../infra/database.ts';
import type { Actor } from '../identity/permissions.ts';

export const NOTIFICATION_CATEGORIES = [
  'newRequests',
  'supportUpdates',
  'deliveryUpdates',
  'incidents',
  'availablePickups',
  'handoffs',
  'admissions',
  'accountUpdates',
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export type NotificationTone = 'info' | 'success' | 'warning' | 'urgent';
export type NotificationEmailMode = 'smart' | 'daily' | 'direct_only' | 'off';

export const DEFAULT_NOTIFICATION_CATEGORIES: Record<NotificationCategory, boolean> = {
  newRequests: true,
  supportUpdates: true,
  deliveryUpdates: true,
  incidents: true,
  availablePickups: true,
  handoffs: true,
  admissions: true,
  accountUpdates: true,
};

const DEPARTMENT_TOKEN_RE = /^(?:ALL|0[1-9]|1[0-9]|2[0-5])$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAIL_CHANNEL_AVAILABLE = false;
const PUSH_CHANNEL_AVAILABLE = false;
const RETENTION_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
let lastRetentionCleanupAt = 0;

export const updateNotificationPreferencesSchema = z.strictObject({
  categories: z
    .strictObject({
      newRequests: z.boolean().optional(),
      supportUpdates: z.boolean().optional(),
      deliveryUpdates: z.boolean().optional(),
      incidents: z.boolean().optional(),
      availablePickups: z.boolean().optional(),
      handoffs: z.boolean().optional(),
      admissions: z.boolean().optional(),
      accountUpdates: z.boolean().optional(),
    })
    .optional()
    .default({}),
  departments: z.array(z.string().regex(DEPARTMENT_TOKEN_RE)).max(25).optional().default([]),
  emailEnabled: z.boolean().optional().default(false),
  emailAddress: z
    .string()
    .trim()
    .max(180)
    .optional()
    .nullable()
    .transform((value) => (value ? value : null)),
  emailMode: z.enum(['smart', 'daily', 'direct_only', 'off']).optional().default('smart'),
});

export interface NotificationItem {
  id: string;
  roleScope: string;
  organizationId: string | null;
  category: NotificationCategory;
  tone: NotificationTone;
  title: string;
  body: string;
  href: string;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPreferencesView {
  categories: Record<NotificationCategory, boolean>;
  departments: string[];
  ownDepartmentCode: string | null;
  ownDepartmentName: string | null;
  emailEnabled: boolean;
  emailAddress: string | null;
  emailMode: NotificationEmailMode;
  mailChannelAvailable: boolean;
  pushChannelAvailable: boolean;
}

const PLACE_LOWER = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'en']);
function titleCase(raw?: string | null) {
  const clean = String(raw ?? '').trim();
  if (!clean) return '';
  if (clean !== clean.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]/.test(clean)) return clean;
  return clean
    .toLocaleLowerCase('es')
    .split(/\s+/)
    .map((word, index) =>
      index > 0 && PLACE_LOWER.has(word)
        ? word
        : word.charAt(0).toLocaleUpperCase('es') + word.slice(1),
    )
    .join(' ');
}

function formatTerritory(
  district?: string | null,
  province?: string | null,
  department?: string | null,
) {
  const d = titleCase(district);
  const p = titleCase(province);
  const dep = titleCase(department);
  const local = [d, p].filter(Boolean).join(', ');
  if (local && dep) return `${local} · ${dep}`;
  return local || dep;
}

function mergeCategories(raw: unknown): Record<NotificationCategory, boolean> {
  const merged = { ...DEFAULT_NOTIFICATION_CATEGORIES };
  if (raw && typeof raw === 'object') {
    for (const key of NOTIFICATION_CATEGORIES) {
      const value = (raw as Record<string, unknown>)[key];
      if (typeof value === 'boolean') merged[key] = value;
    }
  }
  return merged;
}

function categoryEnabled(rawPrefs: unknown, category: NotificationCategory): boolean {
  if (!rawPrefs || typeof rawPrefs !== 'object') return true;
  const value = (rawPrefs as Record<string, unknown>)[category];
  return typeof value === 'boolean' ? value : true;
}

function matchesRegionalPreference(
  prefDepartments: string[] | null | undefined,
  ownDepartmentCode: string,
  targetDepartments: string[],
): boolean {
  const targets = targetDepartments.filter(Boolean);
  if (!targets.length) return true;
  const configured = Array.isArray(prefDepartments) ? prefDepartments.filter(Boolean) : [];
  if (configured.includes('ALL')) return true;
  if (configured.length > 0) return targets.some((code) => configured.includes(code));
  if (!ownDepartmentCode) return true;
  return targets.includes(ownDepartmentCode);
}

const SCOPE_FILTER_SQL = `(
  (n.role_scope = $2 AND ($3::uuid IS NULL OR n.organization_id IS NULL OR n.organization_id = $3))
  OR n.category = 'accountUpdates'
)`;

export async function getNotificationSummary(db: Queryable, actor: Actor) {
  const {
    rows: [row],
  } = await db.query<{ unread_count: string; latest_id: string | null; latest_at: Date | null }>(
    `SELECT
       (
         SELECT count(*)::text
         FROM identity.notifications n
         WHERE n.user_id = $1 AND n.read_at IS NULL AND ${SCOPE_FILTER_SQL}
       ) AS unread_count,
       latest.id::text AS latest_id,
       latest.created_at AS latest_at
     FROM (SELECT 1) AS _one
     LEFT JOIN LATERAL (
       SELECT n.id, n.created_at
       FROM identity.notifications n
       WHERE n.user_id = $1 AND ${SCOPE_FILTER_SQL}
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 1
     ) latest ON true`,
    [actor.id, actor.role, actor.organizationId ?? null],
  );
  return {
    unreadCount: Number(row?.unread_count ?? 0),
    latestId: row?.latest_id ?? null,
    latestAt: row?.latest_at ? row.latest_at.toISOString() : null,
  };
}

export async function listNotifications(db: Queryable, actor: Actor, limit = 25) {
  const safeLimit = Math.min(50, Math.max(1, limit));
  const [summary, list] = await Promise.all([
    getNotificationSummary(db, actor),
    db.query<{
      id: string;
      role_scope: string;
      organization_id: string | null;
      category: NotificationCategory;
      tone: NotificationTone;
      title: string;
      body: string;
      href: string;
      read_at: Date | null;
      created_at: Date;
    }>(
      `SELECT n.id, n.role_scope, n.organization_id, n.category, n.tone, n.title, n.body, n.href, n.read_at, n.created_at
       FROM identity.notifications n
       WHERE n.user_id = $1 AND ${SCOPE_FILTER_SQL}
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT $4`,
      [actor.id, actor.role, actor.organizationId ?? null, safeLimit],
    ),
  ]);
  const items: NotificationItem[] = list.rows.map((row) => ({
    id: row.id,
    roleScope: row.role_scope,
    organizationId: row.organization_id,
    category: row.category,
    tone: row.tone,
    title: row.title,
    body: row.body,
    href: row.href,
    readAt: row.read_at ? row.read_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  }));
  return { unreadCount: summary.unreadCount, items };
}

export async function markNotificationRead(db: Queryable, actor: Actor, id: string) {
  await db.query(
    `UPDATE identity.notifications
     SET read_at = coalesce(read_at, now())
     WHERE id = $1 AND user_id = $2`,
    [id, actor.id],
  );
  const summary = await getNotificationSummary(db, actor);
  return { ok: true, unreadCount: summary.unreadCount };
}

export async function markAllNotificationsRead(db: Queryable, actor: Actor) {
  await db.query(
    `UPDATE identity.notifications n
     SET read_at = now()
     WHERE n.user_id = $1 AND n.read_at IS NULL AND ${SCOPE_FILTER_SQL}`,
    [actor.id, actor.role, actor.organizationId ?? null],
  );
  return { ok: true, unreadCount: 0 };
}

export async function getNotificationPreferences(
  db: Queryable,
  actor: Actor,
): Promise<NotificationPreferencesView> {
  const [prefRes, orgRes] = await Promise.all([
    db.query<{
      categories: unknown;
      departments: string[];
      email_enabled: boolean;
      email_address: string | null;
      email_mode: NotificationEmailMode;
    }>(
      `SELECT categories, departments, email_enabled, email_address, email_mode
       FROM identity.notification_preferences
       WHERE user_id = $1`,
      [actor.id],
    ),
    actor.organizationId
      ? db.query<{ department_code: string; department_name: string }>(
          `SELECT left(o.district_code, 2) AS department_code, dep.name AS department_name
           FROM org.organizations o
           JOIN territory.departments dep ON dep.code = left(o.district_code, 2)
           WHERE o.id = $1`,
          [actor.organizationId],
        )
      : Promise.resolve({ rows: [] as { department_code: string; department_name: string }[] }),
  ]);
  const pref = prefRes.rows[0];
  const org = orgRes.rows[0];
  return {
    categories: mergeCategories(pref?.categories),
    departments: pref?.departments ?? [],
    ownDepartmentCode: org?.department_code ?? null,
    ownDepartmentName: org ? titleCase(org.department_name) : null,
    emailEnabled: pref?.email_enabled ?? false,
    emailAddress: pref?.email_address ?? null,
    emailMode: pref?.email_mode ?? 'smart',
    mailChannelAvailable: MAIL_CHANNEL_AVAILABLE,
    pushChannelAvailable: PUSH_CHANNEL_AVAILABLE,
  };
}

export async function saveNotificationPreferences(
  db: Queryable,
  actor: Actor,
  rawInput: z.infer<typeof updateNotificationPreferencesSchema>,
): Promise<NotificationPreferencesView> {
  const normalizedDepartments = rawInput.departments.includes('ALL')
    ? ['ALL']
    : [...new Set(rawInput.departments)].sort();
  if (rawInput.emailAddress && !EMAIL_RE.test(rawInput.emailAddress)) {
    fail(422, 'Indica un correo electrónico válido para los avisos.', {
      emailAddress: 'Ingresa un correo electrónico válido.',
    });
  }
  if (rawInput.emailEnabled && !MAIL_CHANNEL_AVAILABLE) {
    fail(422, 'El canal de avisos por correo aún no está habilitado.', {
      emailAddress: 'Los avisos por correo aún no están activos en esta versión.',
    });
  }
  if (rawInput.emailEnabled && !rawInput.emailAddress) {
    fail(422, 'Ingresa un correo electrónico para activar los avisos por correo.', {
      emailAddress: 'Indica tu correo electrónico antes de activar los avisos.',
    });
  }
  const persistedEmailEnabled = MAIL_CHANNEL_AVAILABLE ? rawInput.emailEnabled : false;
  const persistedEmailAddress = MAIL_CHANNEL_AVAILABLE ? rawInput.emailAddress : null;
  const existing = await db.query<{ categories: unknown }>(
    'SELECT categories FROM identity.notification_preferences WHERE user_id = $1',
    [actor.id],
  );
  const categories = mergeCategories(existing.rows[0]?.categories);
  for (const key of NOTIFICATION_CATEGORIES) {
    const nextValue = rawInput.categories[key];
    if (typeof nextValue === 'boolean') categories[key] = nextValue;
  }
  await db.query(
    `INSERT INTO identity.notification_preferences
      (user_id, categories, departments, email_enabled, email_address, email_mode, updated_at)
     VALUES ($1, $2::jsonb, $3::text[], $4, $5, $6, now())
     ON CONFLICT (user_id) DO UPDATE SET
       categories = EXCLUDED.categories,
       departments = EXCLUDED.departments,
       email_enabled = EXCLUDED.email_enabled,
       email_address = EXCLUDED.email_address,
       email_mode = EXCLUDED.email_mode,
       updated_at = now()`,
    [
      actor.id,
      JSON.stringify(categories),
      normalizedDepartments,
      persistedEmailEnabled,
      persistedEmailAddress,
      rawInput.emailMode,
    ],
  );
  return getNotificationPreferences(db, actor);
}

interface PendingNotification {
  userId: string;
  roleScope: 'COM' | 'ONG' | 'BRI' | 'ADMIN' | 'PENDING';
  organizationId: string | null;
  category: NotificationCategory;
  tone: NotificationTone;
  title: string;
  body: string;
  href: string;
  dedupeKey?: string;
}

async function insertNotifications(db: Queryable, entries: PendingNotification[]) {
  if (!entries.length) return;
  // Deduplicate within the same batch so PostgreSQL ON CONFLICT never touches the same target row twice.
  const deduped: PendingNotification[] = [];
  const seenKeys = new Set<string>();
  for (const item of entries) {
    if (item.dedupeKey) {
      const composite = `${item.userId}:${item.dedupeKey}`;
      if (seenKeys.has(composite)) continue;
      seenKeys.add(composite);
    }
    deduped.push(item);
  }
  await db.query(
    `INSERT INTO identity.notifications
      (user_id, role_scope, organization_id, category, tone, title, body, href, dedupe_key)
     SELECT *
     FROM unnest(
       $1::uuid[],
       $2::text[],
       $3::uuid[],
       $4::text[],
       $5::text[],
       $6::text[],
       $7::text[],
       $8::text[],
       $9::text[]
     )
     ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL AND read_at IS NULL
     DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body, tone = EXCLUDED.tone, created_at = now()`,
    [
      deduped.map((item) => item.userId),
      deduped.map((item) => item.roleScope),
      deduped.map((item) => item.organizationId),
      deduped.map((item) => item.category),
      deduped.map((item) => item.tone),
      deduped.map((item) => item.title.slice(0, 180)),
      deduped.map((item) => item.body.slice(0, 400)),
      deduped.map((item) => item.href),
      deduped.map((item) => item.dedupeKey ?? null),
    ],
  );
  // Bounded, throttled retention cleanup of old read notifications (> 60 days), at most once every 6 hours.
  const nowMs = Date.now();
  if (nowMs - lastRetentionCleanupAt >= RETENTION_CLEANUP_INTERVAL_MS) {
    lastRetentionCleanupAt = nowMs;
    await db
      .query(
        `DELETE FROM identity.notifications
         WHERE ctid IN (
           SELECT ctid FROM identity.notifications
           WHERE read_at IS NOT NULL AND read_at < now() - interval '60 days'
           LIMIT 500
         )`,
      )
      .catch(() => {});
  }
}

async function orgRecipients(
  db: Queryable,
  organizationId: string,
  requiredPermissions: string[],
  category: NotificationCategory,
  excludeUserId: string,
) {
  const { rows } = await db.query<{
    user_id: string;
    categories: unknown;
  }>(
    `SELECT m.user_id, p.categories
     FROM org.memberships m
     JOIN identity.users u ON u.id = m.user_id
     LEFT JOIN identity.notification_preferences p ON p.user_id = m.user_id
     WHERE m.organization_id = $1
       AND m.active
       AND u.state = 'ACTIVE'
       AND m.user_id <> $2
       AND (m.responsible OR m.permissions && $3::text[])`,
    [organizationId, excludeUserId, requiredPermissions],
  );
  return rows.filter((row) => categoryEnabled(row.categories, category)).map((row) => row.user_id);
}

const ROLE_PREFIX: Record<string, string> = {
  COM: 'comuna',
  ONG: 'ong',
  BRI: 'brigada',
  ADMIN: 'admin',
  PENDING: 'cuenta',
};

const KIND_LABELS: Record<string, { singular: string; adminHref: string }> = {
  COM: { singular: 'comunidad', adminHref: '/admin/comunidades' },
  ONG: { singular: 'ONG', adminHref: '/admin/ong' },
  BRI: { singular: 'brigada', adminHref: '/admin/brigadas' },
};

export async function dispatchActionNotifications(
  pool: Pool,
  actor: Actor,
  type: string,
  payload: Record<string, unknown>,
  saved: Record<string, unknown>,
) {
  const entries: PendingNotification[] = [];

  if (
    type === 'SUBMIT_COMMUNITY' ||
    type === 'SUBMIT_NGO' ||
    type === 'SUBMIT_BRIGADE' ||
    type === 'ENROLL_COMMUNITY' ||
    type === 'ENROLL_NGO' ||
    type === 'ENROLL_BRIGADE'
  ) {
    // Only notify admins when admission is pending manual review (not auto-approved via invitation)
    if (saved.organizationId) return;
    const admissionId = typeof saved.id === 'string' ? saved.id : null;
    if (!admissionId) return;
    const {
      rows: [adm],
    } = await pool.query<{
      kind: 'COM' | 'ONG' | 'BRI';
      name: string;
      district_name: string;
      province_name: string;
      department_name: string;
    }>(
      `SELECT a.kind, a.name, d.name AS district_name, p.name AS province_name, dep.name AS department_name
       FROM org.admissions a
       JOIN territory.districts d ON d.code = a.district_code
       JOIN territory.provinces p ON p.code = d.province_code
       JOIN territory.departments dep ON dep.code = p.department_code
       WHERE a.id = $1 AND a.state = 'PENDING'`,
      [admissionId],
    );
    if (!adm) return;
    const meta = KIND_LABELS[adm.kind] ?? KIND_LABELS.COM;
    const place = formatTerritory(adm.district_name, adm.province_name, adm.department_name);
    const { rows: admins } = await pool.query<{ id: string; categories: unknown }>(
      `SELECT u.id, p.categories
       FROM identity.users u
       LEFT JOIN identity.notification_preferences p ON p.user_id = u.id
       WHERE u.admin = true AND u.state = 'ACTIVE' AND u.id <> $1`,
      [actor.id],
    );
    for (const admin of admins) {
      if (!categoryEnabled(admin.categories, 'admissions')) continue;
      entries.push({
        userId: admin.id,
        roleScope: 'ADMIN',
        organizationId: null,
        category: 'admissions',
        tone: 'info',
        title: `Nueva ${meta.singular} por revisar`,
        body: place ? `${adm.name} (${place})` : adm.name,
        href: meta.adminHref,
        dedupeKey: `adm:${admissionId}`,
      });
    }
    await insertNotifications(pool, entries);
    return;
  }

  if (type === 'REVIEW_ADMISSION' || type === 'REVIEW_NGO' || type === 'REVIEW_BRIGADE') {
    const admissionId = typeof payload.id === 'string' ? payload.id : null;
    if (!admissionId) return;
    const {
      rows: [adm],
    } = await pool.query<{
      applicant_id: string;
      kind: 'COM' | 'ONG' | 'BRI';
      name: string;
      state: string;
      organization_id: string | null;
      reason: string | null;
    }>(
      `SELECT applicant_id, kind, name, state, organization_id, reason
       FROM org.admissions WHERE id = $1`,
      [admissionId],
    );
    if (!adm || adm.applicant_id === actor.id) return;
    const approved = adm.state === 'APPROVED';
    const meta = KIND_LABELS[adm.kind] ?? KIND_LABELS.COM;
    entries.push({
      userId: adm.applicant_id,
      roleScope: approved ? adm.kind : 'PENDING',
      organizationId: approved ? adm.organization_id : null,
      category: 'accountUpdates',
      tone: approved ? 'success' : 'warning',
      title: approved
        ? `Registro de ${meta.singular} aprobado`
        : `Registro de ${meta.singular} observado`,
      body: approved
        ? `${adm.name} ya está activa en Alivía. Ya puedes ingresar y operar.`
        : `${adm.name}: ${adm.reason?.trim() || 'revisa el motivo registrado en tu cuenta.'}`,
      href: approved ? `/${ROLE_PREFIX[adm.kind]}/dashboard` : '/cuenta/dashboard',
      dedupeKey: `adm-rev:${admissionId}`,
    });
    await insertNotifications(pool, entries);
    return;
  }

  if (type === 'CREATE_REQUEST') {
    const requestId = typeof saved.id === 'string' ? saved.id : null;
    if (!requestId) return;
    const {
      rows: [req],
    } = await pool.query<{
      id: string;
      public_code: string;
      community_name: string;
      department_code: string;
      district_name: string;
      province_name: string;
      department_name: string;
      line_count: string;
    }>(
      `SELECT r.id, r.public_code, o.name AS community_name,
        left(o.district_code, 2) AS department_code,
        d.name AS district_name, p.name AS province_name, dep.name AS department_name,
        (SELECT count(*)::text FROM logistics.request_lines rl WHERE rl.request_id = r.id AND rl.quantity > 0) AS line_count
       FROM logistics.requests r
       JOIN org.organizations o ON o.id = r.community_id
       JOIN territory.districts d ON d.code = o.district_code
       JOIN territory.provinces p ON p.code = d.province_code
       JOIN territory.departments dep ON dep.code = p.department_code
       WHERE r.id = $1`,
      [requestId],
    );
    if (!req) return;
    const place = formatTerritory(req.district_name, req.province_name, req.department_name);
    const deptLabel = titleCase(req.department_name);
    const lines = Number(req.line_count || 0);
    const productsText = lines === 1 ? '1 producto' : `${lines} productos`;
    const { rows: ngoMembers } = await pool.query<{
      user_id: string;
      organization_id: string;
      own_department_code: string;
      categories: unknown;
      departments: string[] | null;
    }>(
      `SELECT m.user_id, m.organization_id, left(o.district_code, 2) AS own_department_code,
        pref.categories, pref.departments
       FROM org.memberships m
       JOIN org.organizations o ON o.id = m.organization_id
       JOIN identity.users u ON u.id = m.user_id
       LEFT JOIN identity.notification_preferences pref ON pref.user_id = m.user_id
       WHERE o.kind = 'ONG'
         AND o.active
         AND m.active
         AND u.state = 'ACTIVE'
         AND m.user_id <> $1
         AND (m.responsible OR 'contributions' = ANY(m.permissions))`,
      [actor.id],
    );
    for (const member of ngoMembers) {
      if (!categoryEnabled(member.categories, 'newRequests')) continue;
      if (
        !matchesRegionalPreference(member.departments, member.own_department_code, [
          req.department_code,
        ])
      ) {
        continue;
      }
      entries.push({
        userId: member.user_id,
        roleScope: 'ONG',
        organizationId: member.organization_id,
        category: 'newRequests',
        tone: 'info',
        title: `Nueva solicitud en ${deptLabel}`,
        body: `${req.community_name} (${place}) · ${productsText} · ${req.public_code}`,
        href: `/ong/solicitudes/${req.id}`,
        dedupeKey: `req:${req.id}:${member.organization_id}`,
      });
    }
    await insertNotifications(pool, entries);
    return;
  }

  if (type === 'COMMIT_SUPPORT' || type === 'PREPARE_DELIVERY') {
    const assignmentId =
      typeof saved.id === 'string' ? saved.id : typeof payload.id === 'string' ? payload.id : null;
    if (!assignmentId) return;
    const {
      rows: [row],
    } = await pool.query<{
      assignment_id: string;
      request_id: string;
      request_code: string;
      community_id: string;
      community_name: string;
      community_dept: string;
      community_district: string;
      community_province: string;
      community_dept_name: string;
      ngo_name: string;
      ngo_dept: string;
      warehouse_name: string;
    }>(
      `SELECT a.id AS assignment_id, r.id AS request_id, r.public_code AS request_code,
        r.community_id, com.name AS community_name, left(com.district_code, 2) AS community_dept,
        cd.name AS community_district, cp.name AS community_province, cdep.name AS community_dept_name,
        ngo.name AS ngo_name, left(ngo.district_code, 2) AS ngo_dept, w.name AS warehouse_name
       FROM logistics.assignments a
       JOIN logistics.requests r ON r.id = a.request_id
       JOIN org.organizations com ON com.id = r.community_id
       JOIN territory.districts cd ON cd.code = com.district_code
       JOIN territory.provinces cp ON cp.code = cd.province_code
       JOIN territory.departments cdep ON cdep.code = cp.department_code
       JOIN org.organizations ngo ON ngo.id = a.ngo_id
       JOIN org.places w ON w.id = a.warehouse_id
       WHERE a.id = $1`,
      [assignmentId],
    );
    if (!row) return;
    const comUsers = await orgRecipients(
      pool,
      row.community_id,
      ['requests', 'receipts'],
      'supportUpdates',
      actor.id,
    );
    for (const userId of comUsers) {
      entries.push({
        userId,
        roleScope: 'COM',
        organizationId: row.community_id,
        category: 'supportUpdates',
        tone: type === 'PREPARE_DELIVERY' ? 'success' : 'info',
        title:
          type === 'PREPARE_DELIVERY'
            ? `Ayuda lista para recojo (${row.request_code})`
            : `Apoyo comprometido (${row.request_code})`,
        body:
          type === 'PREPARE_DELIVERY'
            ? `${row.ngo_name} preparó la carga y ya está disponible para traslado.`
            : `${row.ngo_name} comprometió ayuda para tu solicitud.`,
        href: `/comuna/solicitudes/${row.request_id}`,
        dedupeKey: `${type === 'PREPARE_DELIVERY' ? 'prep' : 'commit'}:${row.assignment_id}`,
      });
    }
    if (type === 'PREPARE_DELIVERY') {
      const destPlace = formatTerritory(
        row.community_district,
        row.community_province,
        row.community_dept_name,
      );
      const { rows: brigadeMembers } = await pool.query<{
        user_id: string;
        organization_id: string;
        own_department_code: string;
        categories: unknown;
        departments: string[] | null;
      }>(
        `SELECT m.user_id, m.organization_id, left(o.district_code, 2) AS own_department_code,
          pref.categories, pref.departments
         FROM org.memberships m
         JOIN org.organizations o ON o.id = m.organization_id
         JOIN identity.users u ON u.id = m.user_id
         LEFT JOIN identity.notification_preferences pref ON pref.user_id = m.user_id
         WHERE o.kind = 'BRI'
           AND o.active
           AND m.active
           AND u.state = 'ACTIVE'
           AND m.user_id <> $1
           AND (m.responsible OR 'transfers' = ANY(m.permissions))`,
        [actor.id],
      );
      for (const member of brigadeMembers) {
        if (!categoryEnabled(member.categories, 'availablePickups')) continue;
        if (
          !matchesRegionalPreference(member.departments, member.own_department_code, [
            row.community_dept,
            row.ngo_dept,
          ])
        ) {
          continue;
        }
        entries.push({
          userId: member.user_id,
          roleScope: 'BRI',
          organizationId: member.organization_id,
          category: 'availablePickups',
          tone: 'info',
          title: `Carga lista para recoger (${titleCase(row.community_dept_name)})`,
          body: `${row.warehouse_name} (${row.ngo_name}) → ${row.community_name} (${destPlace})`,
          href: '/brigada/disponibles',
          dedupeKey: `pickup:${row.assignment_id}:${member.organization_id}`,
        });
      }
    }
    await insertNotifications(pool, entries);
    return;
  }

  if (
    type === 'CLAIM_DELIVERY' ||
    type === 'WITHDRAW' ||
    type === 'ARRIVE' ||
    type === 'DISPATCH_INCIDENT' ||
    type === 'RESUME_DISPATCH' ||
    type === 'OFFER_HANDOFF' ||
    type === 'REQUEST_RETURN' ||
    type === 'ACCEPT_RETURN' ||
    type === 'RECEIVE' ||
    type === 'AUTHORIZE_REPLACEMENT'
  ) {
    let dispatchId =
      type === 'CLAIM_DELIVERY'
        ? typeof saved.id === 'string'
          ? saved.id
          : null
        : typeof payload.dispatchId === 'string'
          ? payload.dispatchId
          : typeof payload.id === 'string'
            ? payload.id
            : null;
    if (type === 'AUTHORIZE_REPLACEMENT' && dispatchId) {
      const rxRow = await pool.query<{ dispatch_id: string }>(
        'SELECT dispatch_id FROM logistics.receipts WHERE id = $1',
        [dispatchId],
      );
      dispatchId = rxRow.rows[0]?.dispatch_id ?? null;
    }
    if (!dispatchId) return;
    const {
      rows: [d],
    } = await pool.query<{
      id: string;
      public_code: string;
      state: string;
      request_id: string;
      request_code: string;
      community_id: string;
      community_name: string;
      ngo_id: string;
      ngo_name: string;
      brigade_id: string;
      brigade_name: string;
    }>(
      `SELECT d.id, d.public_code, d.state, r.id AS request_id, r.public_code AS request_code,
        r.community_id, com.name AS community_name, a.ngo_id, ngo.name AS ngo_name,
        d.brigade_id, bri.name AS brigade_name
       FROM logistics.dispatches d
       JOIN logistics.assignments a ON a.id = d.assignment_id
       JOIN logistics.requests r ON r.id = a.request_id
       JOIN org.organizations com ON com.id = r.community_id
       JOIN org.organizations ngo ON ngo.id = a.ngo_id
       JOIN org.organizations bri ON bri.id = d.brigade_id
       WHERE d.id = $1`,
      [dispatchId],
    );
    if (!d) return;

    if (type === 'OFFER_HANDOFF') {
      const targetBrigadeId = typeof payload.brigadeId === 'string' ? payload.brigadeId : null;
      if (!targetBrigadeId) return;
      const briUsers = await orgRecipients(
        pool,
        targetBrigadeId,
        ['transfers'],
        'handoffs',
        actor.id,
      );
      for (const userId of briUsers) {
        entries.push({
          userId,
          roleScope: 'BRI',
          organizationId: targetBrigadeId,
          category: 'handoffs',
          tone: 'urgent',
          title: `Relevo de custodia ofrecido (${d.public_code})`,
          body: `${d.brigade_name} te ofreció continuar el traslado hacia ${d.community_name}.`,
          href: `/brigada/despachos/${d.id}`,
          dedupeKey: `handoff:${d.id}:${targetBrigadeId}`,
        });
      }
      await insertNotifications(pool, entries);
      return;
    }

    if (type === 'REQUEST_RETURN') {
      const ngoUsers = await orgRecipients(
        pool,
        d.ngo_id,
        ['deliveries', 'inventory'],
        'incidents',
        actor.id,
      );
      for (const userId of ngoUsers) {
        entries.push({
          userId,
          roleScope: 'ONG',
          organizationId: d.ngo_id,
          category: 'incidents',
          tone: 'warning',
          title: `Devolución solicitada (${d.public_code})`,
          body: `${d.brigade_name} solicitó devolver carga del envío hacia ${d.community_name}.`,
          href: `/ong/despachos/${d.id}`,
          dedupeKey: `ret-req:${d.id}`,
        });
      }
      await insertNotifications(pool, entries);
      return;
    }

    if (type === 'ACCEPT_RETURN') {
      const briUsers = await orgRecipients(
        pool,
        d.brigade_id,
        ['transfers'],
        'deliveryUpdates',
        actor.id,
      );
      for (const userId of briUsers) {
        entries.push({
          userId,
          roleScope: 'BRI',
          organizationId: d.brigade_id,
          category: 'deliveryUpdates',
          tone: 'success',
          title: `Devolución confirmada (${d.public_code})`,
          body: `${d.ngo_name} confirmó la devolución de la carga.`,
          href: `/brigada/despachos/${d.id}`,
          dedupeKey: `ret-ok:${d.id}`,
        });
      }
      await insertNotifications(pool, entries);
      return;
    }

    if (type === 'RECEIVE' || type === 'AUTHORIZE_REPLACEMENT') {
      const {
        rows: [rx],
      } = await pool.query<{ final: boolean; has_diff: boolean }>(
        `SELECT x.final,
          EXISTS (SELECT 1 FROM logistics.receipt_lines l WHERE l.receipt_id = x.id AND (l.damaged + l.wrong + l.missing) > 0) AS has_diff
         FROM logistics.receipts x
         WHERE x.dispatch_id = $1
         ORDER BY x.confirmed_at DESC LIMIT 1`,
        [d.id],
      );
      const tone: NotificationTone =
        type === 'AUTHORIZE_REPLACEMENT'
          ? 'info'
          : rx?.has_diff || rx?.final === false
            ? 'warning'
            : 'success';
      const title =
        type === 'AUTHORIZE_REPLACEMENT'
          ? `Reposición autorizada (${d.public_code})`
          : rx?.final === false
            ? `Recepción parcial registrada (${d.public_code})`
            : rx?.has_diff
              ? `Entrega con observaciones (${d.public_code})`
              : `Entrega confirmada (${d.public_code})`;
      const body =
        type === 'AUTHORIZE_REPLACEMENT'
          ? `${d.community_name} autorizó reponer insumos faltantes de ${d.request_code}.`
          : `${d.community_name} registró la recepción del envío ${d.public_code}.`;
      const [ngoUsers, briUsers] = await Promise.all([
        orgRecipients(pool, d.ngo_id, ['deliveries', 'contributions'], 'deliveryUpdates', actor.id),
        orgRecipients(pool, d.brigade_id, ['transfers'], 'deliveryUpdates', actor.id),
      ]);
      for (const userId of ngoUsers) {
        entries.push({
          userId,
          roleScope: 'ONG',
          organizationId: d.ngo_id,
          category: 'deliveryUpdates',
          tone,
          title,
          body,
          href: `/ong/despachos/${d.id}`,
          dedupeKey: `rx:${type}:${d.id}`,
        });
      }
      for (const userId of briUsers) {
        entries.push({
          userId,
          roleScope: 'BRI',
          organizationId: d.brigade_id,
          category: 'deliveryUpdates',
          tone,
          title,
          body,
          href: `/brigada/despachos/${d.id}`,
          dedupeKey: `rx:${type}:${d.id}`,
        });
      }
      await insertNotifications(pool, entries);
      return;
    }

    const failedWithdraw = type === 'WITHDRAW' && d.state === 'RETIRO_IMPOSIBLE';
    const isIncident = type === 'DISPATCH_INCIDENT' || failedWithdraw;
    const category: NotificationCategory =
      isIncident || type === 'RESUME_DISPATCH' ? 'incidents' : 'deliveryUpdates';
    const tone: NotificationTone = isIncident || type === 'ARRIVE' ? 'urgent' : 'info';

    const copy =
      type === 'CLAIM_DELIVERY'
        ? {
            comTitle: `Brigada asignada a tu envío (${d.public_code})`,
            comBody: `${d.brigade_name} asumió el traslado desde ${d.ngo_name}.`,
            ongTitle: `Traslado asumido (${d.public_code})`,
            ongBody: `${d.brigade_name} asumió el recojo hacia ${d.community_name}.`,
          }
        : failedWithdraw
          ? {
              comTitle: `Retiro fallido en almacén (${d.public_code})`,
              comBody: `${d.brigade_name} reportó que no pudo retirar la carga de ${d.ngo_name}.`,
              ongTitle: `Retiro imposible (${d.public_code})`,
              ongBody: `${d.brigade_name} no pudo retirar la carga para ${d.community_name}.`,
            }
          : type === 'WITHDRAW'
            ? {
                comTitle: `Ayuda en camino (${d.public_code})`,
                comBody: `${d.brigade_name} retiró tu carga y salió hacia destino.`,
                ongTitle: `Carga retirada (${d.public_code})`,
                ongBody: `${d.brigade_name} salió en ruta hacia ${d.community_name}.`,
              }
            : type === 'ARRIVE'
              ? {
                  comTitle: `La brigada llegó al punto (${d.public_code})`,
                  comBody: `${d.brigade_name} espera confirmación de recepción.`,
                  ongTitle: `Llegada registrada (${d.public_code})`,
                  ongBody: `${d.brigade_name} llegó a ${d.community_name}.`,
                }
              : type === 'DISPATCH_INCIDENT'
                ? {
                    comTitle: `Incidencia en el traslado (${d.public_code})`,
                    comBody: `${d.brigade_name} reportó un contratiempo en ruta.`,
                    ongTitle: `Incidencia en ruta (${d.public_code})`,
                    ongBody: `${d.brigade_name} reportó una incidencia hacia ${d.community_name}.`,
                  }
                : {
                    comTitle: `Traslado reanudado (${d.public_code})`,
                    comBody: `${d.brigade_name} volvió a avanzar hacia tu comunidad.`,
                    ongTitle: `Traslado reanudado (${d.public_code})`,
                    ongBody: `${d.brigade_name} reanudó la ruta hacia ${d.community_name}.`,
                  };

    const [comUsers, ngoUsers] = await Promise.all([
      orgRecipients(pool, d.community_id, ['requests', 'receipts'], category, actor.id),
      orgRecipients(pool, d.ngo_id, ['deliveries', 'contributions'], category, actor.id),
    ]);
    for (const userId of comUsers) {
      entries.push({
        userId,
        roleScope: 'COM',
        organizationId: d.community_id,
        category,
        tone,
        title: copy.comTitle,
        body: copy.comBody,
        href: `/comuna/recepciones/${d.id}`,
        dedupeKey: `disp:${type}:${d.id}`,
      });
    }
    for (const userId of ngoUsers) {
      entries.push({
        userId,
        roleScope: 'ONG',
        organizationId: d.ngo_id,
        category,
        tone,
        title: copy.ongTitle,
        body: copy.ongBody,
        href: `/ong/despachos/${d.id}`,
        dedupeKey: `disp:${type}:${d.id}`,
      });
    }
    await insertNotifications(pool, entries);
  }
}
