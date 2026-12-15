import { z } from 'zod';

export const uuid = z.uuid();
export const role = z.enum(['COM', 'ONG', 'BRI']);
export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,31}$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const commonWeakPasswords = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '87654321',
  '00000000',
  '11111111',
  'password',
  'password1',
  'password123',
  'qwertyui',
  'qwerty123',
  'abc12345',
  'alivia123',
  'alivia2025',
  'alivia2026',
  'piura123',
  'admin123',
  'admin1234',
  'contrasena',
  'contraseña',
]);
export function isWeakPassword(value: string) {
  const normalized = value.trim().toLowerCase();
  return /^(.)\1+$/.test(normalized) || commonWeakPasswords.has(normalized);
}
export const password = z
  .string()
  .min(8)
  .max(128)
  .refine((value) => !isWeakPassword(value), 'Elige una contraseña menos predecible.');
export const adminPassword = z
  .string()
  .min(12)
  .max(128)
  .refine((value) => !isWeakPassword(value), 'Elige una contraseña menos predecible.');
export const invitationToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const reason = text(2000);
export const version = z.int().min(1).max(2_147_483_647);
export const qty = z.int().min(0).max(1_000_000_000);
export const positive = qty.min(1);
export const productId = z.string().regex(/^[a-z0-9-]{1,100}$/);
export const permission = z.enum([
  'requests',
  'receipts',
  'centers',
  'inventory',
  'contributions',
  'deliveries',
  'transfers',
  'members',
]);
export const permissions = z
  .array(permission)
  .max(8)
  .refine((xs) => new Set(xs).size === xs.length, 'Permisos duplicados');
export const id = z.strictObject({ id: uuid });
export const idempotencyKey = z.string().regex(/^[A-Za-z0-9-]{8,100}$/);
export const pagination = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});
export type Pagination = z.output<typeof pagination>;
export const errorBody = z.object({ error: z.string(), code: z.string() });
export const result = z.object({
  id: uuid,
  version: version.optional(),
  message: z.string().optional(),
});
export const status = z.object({ ok: z.boolean() });
export const coordinates = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  reference: text(600),
});
const area = z.strictObject({
  countryCode: z.literal('PE'),
  departmentCode: z.literal('20'),
  provinceCode: z.string().regex(/^20[0-9]{2}$/),
  districtCode: z.string().regex(/^20[0-9]{4}$/),
  catalogVersion: text(100),
});
export const login = z.strictObject({ username, password: z.string().min(1).max(128) });
export const register = z.strictObject({
  name: text(180),
  username,
  password,
  role,
  invitationToken: invitationToken.optional(),
});
export const selectContext = z.strictObject({ membershipId: uuid.nullable() });
export const selectPrimaryRole = z.strictObject({ role });
export const accountState = z.strictObject({
  version,
  state: z.enum(['ACTIVE', 'SUSPENDED', 'DELETED']),
  reason,
  deactivateOwnedOrganizations: z.boolean().optional(),
});
export const tokenBody = z.strictObject({ token: invitationToken });
export const invitation = z.strictObject({
  username,
  role,
  organizationId: uuid.optional(),
  permissions: permissions.default([]),
  succession: reason.optional(),
});
export const admission = z.strictObject({
  kind: role,
  name: text(180),
  area,
  contact: text(254).optional(),
  location: coordinates.optional(),
  population: positive.nullable().optional(),
  locality: z.string().trim().max(200).optional(),
});
export const reviewAdmission = z.strictObject({ approved: z.boolean(), reason: reason.optional() });
export const editMembership = z.strictObject({ version, permissions, active: z.boolean() });
export const transferResponsible = z.strictObject({ membershipId: uuid, version, reason });
export const editOrganization = z.strictObject({
  version,
  name: text(180),
  area,
  contact: text(254).optional(),
  location: coordinates.optional(),
  population: positive.nullable().optional(),
  locality: z.string().trim().max(200).optional(),
});
export const activeOrganization = z.strictObject({ version, active: z.boolean(), reason });
export const place = z.strictObject({
  name: text(180),
  location: coordinates,
  function: z.enum(['Recepción', 'Distribución']).optional(),
});
export const editPlace = place.extend({ version, active: z.boolean() });

function distinctProducts<T extends z.ZodType<{ productId: string }>>(item: T, min = 1) {
  return z
    .array(item)
    .min(min)
    .max(100)
    .refine(
      (rows) => new Set(rows.map((row) => row.productId)).size === rows.length,
      'Hay productos repetidos.',
    );
}
export const lines = distinctProducts(z.strictObject({ productId, quantity: positive }));
const requestFields = {
  situation: text(4000),
  population: positive.nullable(),
  justification: z.string().trim().max(4000).default(''),
  lines,
};
export const createRequest = z.strictObject({
  ...requestFields,
  centerId: uuid.optional(),
  destinationVersion: version,
  destinationConfirmed: z.literal(true),
  duplicateReason: reason.optional(),
});
export const amendRequest = z.strictObject({ ...requestFields, version, reason });
export const MAX_LINE_CONTRIBUTION = 5_000;
export function maxAllowedContribution(requested: number, pending: number) {
  if (pending <= 0) return 0;
  const margin = Math.max(5, Math.ceil(requested * 0.25));
  return Math.min(MAX_LINE_CONTRIBUTION, pending + margin);
}
export const addStock = z.strictObject({
  warehouseId: uuid,
  productId,
  quantity: positive,
  batch: text(200).default('Sin lote'),
  expiry: z.iso.date().nullable().default(null),
});
export const addStockBatch = z.strictObject({
  warehouseId: uuid,
  items: distinctProducts(
    z.strictObject({
      productId,
      quantity: positive,
      expiry: z.iso.date().nullable().default(null),
    }),
    1,
  ),
});
export const lotCondition = z.enum(['APTO', 'CUARENTENA', 'DANADO', 'VENCIDO']);
export const editStock = z.strictObject({
  version,
  expiry: z.iso.date().nullable().optional(),
  physical: qty.optional(),
  condition: lotCondition.optional(),
  reason,
});
export const stockCap = z.strictObject({ productId, maxQuantity: positive.nullable(), reason });
export const commitSupport = z.strictObject({
  version,
  warehouseId: uuid,
  lines,
  allowDirect: z.boolean().default(false),
});
export const prepare = z.strictObject({ version, confirmed: z.literal(true) });
export const reservation = z.strictObject({
  version,
  mode: z.enum(['RELEASE', 'SUBSTITUTE']),
  reason,
});
export const claim = z.strictObject({ version, capacityConfirmed: z.literal(true) });
export const verifyRoute = z.strictObject({
  version,
  available: z.boolean(),
  source: reason,
  location: text(300),
});
export const withdraw = z.strictObject({
  version,
  complete: z.boolean(),
  lines: distinctProducts(z.strictObject({ productId, quantity: qty })).optional(),
  reason: reason.optional(),
});
export const arrive = z.strictObject({ version, location: text(300).optional() });
export const incident = z.strictObject({
  version,
  kind: z.enum(['RUTA_BLOQUEADA', 'INTERRUPCION', 'ENTREGA_FALLIDA', 'RETIRO_IMPOSIBLE']),
  reason,
  location: text(300),
});
export const resume = z.strictObject({ version, reason, location: text(300) });
export const offerHandoff = resume.extend({ brigadeId: uuid });
export const requestReturn = resume.extend({ lines });
export const finalizeReturn = z.strictObject({ version, returnId: uuid, reason });
export const receiptLine = z.strictObject({
  productId,
  conforming: qty,
  damaged: qty,
  wrong: qty,
  missing: qty,
  reason: reason.optional(),
});
export const receive = z.strictObject({
  version: qty,
  final: z.boolean(),
  lines: distinctProducts(receiptLine, 0),
  observation: z.string().trim().max(4000).optional(),
  evidenceIds: z.array(uuid).max(8).default([]),
});
export const replacement = z.strictObject({ version, reason });
export const mimeType = z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
export const evidenceUpload = z.strictObject({
  name: text(200),
  mimeType,
  size: z.int().min(1).max(1_500_000),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export const signedUpload = z.object({
  id: uuid,
  url: z.url(),
  headers: z.record(z.string(), z.string()),
  expiresIn: z.int().positive(),
});
export const signedDownload = z.object({ url: z.url(), expiresIn: z.int().positive() });

export const publicEvent = z.object({
  at: z.iso.datetime(),
  category: z.enum(['solicitudes', 'aportes', 'traslados', 'entregas', 'incidencias']),
  type: z.string(),
  trackingCode: z.string(),
});
export const publicCaseStage = z.enum(['open', 'transit', 'delivered', 'closed']);
export const publicCase = z.object({
  code: z.string(),
  district: z.string(),
  createdAt: z.iso.datetime(),
  stage: publicCaseStage,
  lines: z.array(
    z.object({ productId, name: z.string(), requested: qty, committed: qty, received: qty }),
  ),
});
export const publicTrack = publicCase.extend({ events: z.array(publicEvent) });
export const publicCode = z.object({
  code: z
    .string()
    .regex(
      /^(?:(?:ALV|ENV)-[0-9A-HJKMNP-TV-Z]{8,10}|ALV-[A-F0-9]{32}|(?:ALV|ENV)-[A-HJ-NP-Z2-9]{6})$/i,
    ),
});
export const adminLevel = z.enum(['ROOT', 'OPERATOR']);
export const session = z.object({
  id: uuid,
  name: z.string(),
  username,
  role: z.enum(['ADMIN', 'PENDING', 'COM', 'ONG', 'BRI']),
  adminLevel: adminLevel.nullable().optional(),
  primaryRole: role.nullable(),
  membershipId: uuid.nullable(),
  organizationId: uuid.nullable(),
  permissions: z.array(permission),
  contexts: z.array(z.object({ membershipId: uuid, organizationId: uuid, name: z.string(), role })),
});
export const pageOf = <T extends z.ZodType>(row: T) =>
  z.object({ page: z.number(), pageSize: z.number(), total: z.number(), items: z.array(row) });
export const row = z.record(z.string(), z.unknown());
