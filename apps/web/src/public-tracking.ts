import { useEffect, useState } from 'react';
import type { PaginationInfo } from './PublicPagination';

export interface PublicCase {
  code: string;
  communityName?: string | null;
  communeName: string;
  zone: string;
  state: string;
  stageLabel: string;
  stageBucket?: string;
  provinceName?: string | null;
  departmentName?: string | null;
  createdAt?: string | null;
  receiptConfirmedAt?: string | null;
  updatedAt: string | null;
  itemsSummary: string;
  unitsRequested?: number;
  unitsCommitted?: number;
  unitsDelivered?: number;
  unitsConfirmed?: number;
  unitsPartialVerified?: number;
  unitsPartialPending?: number;
  unitsInAttention?: number;
  unitsDifferences?: number;
  unitsInterrupted?: number;
  unitsWaiting?: number;
  hasPartialReceipt?: boolean;
  hasClosedWithoutReceipt?: boolean;
  hasObservations?: boolean;
}

export interface Directory {
  items: PublicCase[];
  pagination: PaginationInfo;
}

export interface MovementRow {
  id: string;
  at: string | null;
  category: string;
  categoryLabel: string;
  type: string;
  actionLabel: string;
  code: string | null;
  trackCode: string | null;
  communityName?: string | null;
  communeName?: string | null;
  provinceName?: string | null;
  departmentName?: string | null;
  productName?: string | null;
  productUnit?: string | null;
  quantity?: number;
  expectedQuantity?: number | null;
  observations?: number;
  releasedQuantity?: number;
  origin?: string | null;
  destination?: string | null;
  summary: string;
  units: number;
  status: string;
  hasDifference: boolean;
}

export interface MovementsDirectory {
  items: MovementRow[];
  filteredTotal?: number;
  pagination: PaginationInfo;
  facets?: {
    countsByCategory?: Record<string, number>;
  };
}

export interface Product {
  productId: string;
  name: string;
  unit: string;
  requested: number;
  committed: number;
  withdrawn: number;
  confirmed: number;
  differences: number;
}

export interface ShipmentLine {
  productId: string;
  name: string;
  unit: string;
  quantity: number;
  confirmed?: number;
  differences?: number;
}

export interface Shipment {
  code: string;
  state: string;
  stateLabel: string;
  committedAt?: string | null;
  preparedAt?: string | null;
  acceptedAt: string | null;
  withdrawnAt: string | null;
  arrivedAt: string | null;
  confirmedAt: string | null;
  receiptState: string | null;
  incidentKind?: string | null;
  lines: ShipmentLine[];
}

export interface Commitment {
  id: string;
  state: 'RESERVADA' | 'PREPARADA';
  committedAt: string | null;
  preparedAt: string | null;
  lines: { productId: string; name: string; unit: string; quantity: number }[];
}

export interface TrackingStep {
  key: string;
  title?: string;
  detail?: string;
  at: string | null;
  status: 'done' | 'current' | 'pending' | 'alert';
}

export interface Tracking extends Omit<PublicCase, 'itemsSummary'> {
  queriedCode: string;
  focusedDispatchCode: string | null;
  items: Product[];
  commitments?: Commitment[];
  timeline?: { type: string; code: string | null; at: string | null }[];
  steps: TrackingStep[];
  dispatches: Shipment[];
}

export type LevelKey = 'reserved' | 'prepared' | 'transit' | 'arrived' | 'confirmed';
export type LevelStatus = 'done' | 'current' | 'alert' | 'pending';
export type TrackTone = 'confirmed' | 'attention' | 'active' | 'empty';

export interface FiveLevel {
  key: LevelKey;
  label: string;
  at: string | null;
  status: LevelStatus;
}

export interface TrackEntry {
  id: string;
  kind: 'dispatch' | 'commitment';
  code?: string;
  quantity: number;
  statusText: string;
  detailText: string | null;
  stepHint: string;
  tone: TrackTone;
  levels: FiveLevel[];
  priority: number;
  isClosed?: boolean;
  differences?: number;
}

export interface ProductSummaryPart {
  text: string;
  tone: TrackTone;
}

export interface ProgressSegment {
  tone: 'confirmed' | 'active';
  units: number;
  percent: number;
}

export interface ProductTrack {
  item: Product;
  receivedCount: number;
  ratioTone: 'confirmed' | 'empty';
  summaryParts: ProductSummaryPart[];
  progressSegments: ProgressSegment[];
  progressPercent: number;
  progressTone: 'confirmed' | 'empty';
  progressAria: string;
  entries: TrackEntry[];
  waiting: number;
  counting: boolean;
  counted: boolean;
  awaiting: boolean;
  priority: number;
}

export interface AidSummary {
  id: string;
  kind: 'dispatch' | 'commitment';
  code?: string;
  lines: ShipmentLine[];
  statusText: string;
  note: string | null;
  detailText: string | null;
  stepHint: string;
  tone: TrackTone;
  levels: FiveLevel[];
  updatedAt: string | null;
  priority: number;
  isClosed?: boolean;
  shipment?: Shipment;
  commitment?: Commitment;
}

export const closedWithoutReceipt = (s: Shipment) =>
  !s.confirmedAt && ['DEVUELTO', 'CANCELADO', 'RETIRO_IMPOSIBLE', 'CONCILIADO'].includes(s.state);

const INCIDENT_LABELS: Record<string, string> = {
  RUTA_BLOQUEADA: 'Acceso bloqueado',
  INTERRUPCION: 'Interrupción temporal',
  ENTREGA_FALLIDA: 'Entrega no realizada',
  RETIRO_IMPOSIBLE: 'Retiro no realizado',
};

function incidentLabel(kind?: string | null): string {
  return (kind && INCIDENT_LABELS[kind]) || 'Traslado detenido';
}

function closedAlertLabel(state: string): string {
  switch (state) {
    case 'DEVUELTO':
      return 'Devuelto al almacén';
    case 'CANCELADO':
      return 'Traslado cancelado';
    case 'RETIRO_IMPOSIBLE':
      return 'No se pudo retirar';
    default:
      return 'Cerrado sin entrega';
  }
}

const ISO_WITH_TZ = /T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/i;
const cleanIso = (at?: string | null) =>
  at && ISO_WITH_TZ.test(at) && Number.isFinite(Date.parse(at)) ? at : null;

function makeLevels(
  statuses: [LevelStatus, LevelStatus, LevelStatus, LevelStatus, LevelStatus],
  dates: [string | null, string | null, string | null, string | null, string | null],
  overrides?: { transit?: string; confirmed?: string },
): FiveLevel[] {
  return [
    { key: 'reserved', label: 'Reservado', at: cleanIso(dates[0]), status: statuses[0] },
    { key: 'prepared', label: 'Preparado', at: cleanIso(dates[1]), status: statuses[1] },
    {
      key: 'transit',
      label: overrides?.transit ?? 'En camino',
      at: cleanIso(dates[2]),
      status: statuses[2],
    },
    { key: 'arrived', label: 'En destino', at: cleanIso(dates[3]), status: statuses[3] },
    {
      key: 'confirmed',
      label: overrides?.confirmed ?? 'Confirmado',
      at: cleanIso(dates[4]),
      status: statuses[4],
    },
  ];
}

export function latestIso(times: Array<string | null | undefined>): string | null {
  return times.reduce<string | null>(
    (latest, time) =>
      typeof time === 'string' &&
      ISO_WITH_TZ.test(time) &&
      Date.parse(time) > (latest ? Date.parse(latest) : -Infinity)
        ? time
        : latest,
    null,
  );
}

export function buildCommitmentLevels(commitment: Commitment): {
  levels: FiveLevel[];
  statusText: string;
  note: string;
  stepHint: string;
  tone: TrackTone;
  priority: number;
} {
  if (commitment.state === 'PREPARADA') {
    return {
      levels: makeLevels(
        ['done', 'current', 'pending', 'pending', 'pending'],
        [commitment.committedAt, commitment.preparedAt, null, null, null],
      ),
      statusText: 'Listo para recoger',
      note: 'La organización preparó esta ayuda; falta que una brigada la recoja.',
      stepHint: 'Paso 2 de 5',
      tone: 'active',
      priority: 3,
    };
  }
  return {
    levels: makeLevels(
      ['current', 'pending', 'pending', 'pending', 'pending'],
      [commitment.committedAt, null, null, null, null],
    ),
    statusText: 'Reservado',
    note: 'Una organización reservó esta ayuda y pronto iniciará su preparación.',
    stepHint: 'Paso 1 de 5',
    tone: 'active',
    priority: 4,
  };
}

export function buildDispatchLevels(
  s: Shipment,
  lineScope?: {
    line: ShipmentLine;
    fallbackConfirmed?: number;
    fallbackDifferences?: number;
  },
): {
  levels: FiveLevel[];
  statusText: string;
  detailText: string | null;
  stepHint: string;
  tone: TrackTone;
  priority: number;
  differences: number;
} {
  const dates: [string | null, string | null, string | null, string | null, string | null] = [
    s.committedAt ?? null,
    s.preparedAt ?? s.acceptedAt ?? null,
    s.withdrawnAt,
    s.arrivedAt,
    s.confirmedAt,
  ];

  if (s.confirmedAt && s.receiptState !== 'PARCIAL') {
    if (lineScope) {
      const { line, fallbackConfirmed, fallbackDifferences } = lineScope;
      const confirmed = line.confirmed ?? fallbackConfirmed;
      const differences = line.differences ?? fallbackDifferences;
      const hasDiff =
        differences !== undefined ? differences > 0 : s.receiptState === 'CON_OBSERVACIONES';
      if (hasDiff) {
        const diffCount = differences ?? 0;
        const parts: string[] = [];
        if (confirmed !== undefined) {
          parts.push(`${confirmed} ${confirmed === 1 ? 'recibido' : 'recibidos'}`);
        }
        if (diffCount > 0) parts.push(`${diffCount} con observaciones`);
        return {
          levels: makeLevels(['done', 'done', 'done', 'done', 'alert'], dates, {
            confirmed: 'Con observaciones',
          }),
          statusText: 'Recibido con observaciones',
          detailText: parts.length ? parts.join(' · ') : 'Con observaciones',
          stepHint: 'Paso 5 de 5',
          tone: 'attention',
          priority: 0,
          differences: diffCount,
        };
      }
      return {
        levels: makeLevels(['done', 'done', 'done', 'done', 'done'], dates),
        statusText: 'Recibido',
        detailText:
          confirmed !== undefined && confirmed !== line.quantity
            ? `${confirmed} de ${line.quantity} recibidos`
            : null,
        stepHint: 'Completado',
        tone: 'confirmed',
        priority: 5,
        differences: 0,
      };
    }

    const diffLines = s.lines.filter((l) => (l.differences ?? 0) > 0);
    const totalDiff = diffLines.reduce((sum, l) => sum + (l.differences ?? 0), 0);
    if (s.receiptState === 'CON_OBSERVACIONES' || totalDiff > 0) {
      const detail = diffLines.length
        ? diffLines.map((l) => `${l.differences} ${l.name} con observaciones`).join(' · ')
        : 'Con observaciones';
      return {
        levels: makeLevels(['done', 'done', 'done', 'done', 'alert'], dates, {
          confirmed: 'Con observaciones',
        }),
        statusText: 'Recibido con observaciones',
        detailText: detail,
        stepHint: 'Paso 5 de 5',
        tone: 'attention',
        priority: 0,
        differences: totalDiff,
      };
    }
    return {
      levels: makeLevels(['done', 'done', 'done', 'done', 'done'], dates),
      statusText: 'Recibido',
      detailText: null,
      stepHint: 'Completado',
      tone: 'confirmed',
      priority: 5,
      differences: 0,
    };
  }

  if (s.receiptState === 'PARCIAL') {
    let detail: string | null = 'Verificación en curso';
    let diffCount = 0;
    if (lineScope) {
      const { line, fallbackConfirmed, fallbackDifferences } = lineScope;
      const counted = line.confirmed ?? fallbackConfirmed;
      diffCount = line.differences ?? fallbackDifferences ?? 0;
      if (counted !== undefined) {
        detail = `${counted} de ${line.quantity} verificados`;
        if (diffCount > 0) detail += ` · ${diffCount} con observaciones`;
      }
    } else {
      const countedLines = s.lines.filter((l) => l.confirmed !== undefined);
      if (countedLines.length) {
        detail = countedLines.map((l) => `${l.confirmed}/${l.quantity} ${l.name}`).join(' · ');
      }
    }
    return {
      levels: makeLevels(['done', 'done', 'done', 'done', 'alert'], dates, {
        confirmed: 'En verificación',
      }),
      statusText: 'Verificando entrega',
      detailText: detail,
      stepHint: 'Paso 5 de 5',
      tone: 'attention',
      priority: 1,
      differences: diffCount,
    };
  }

  if (closedWithoutReceipt(s)) {
    const label = closedAlertLabel(s.state);
    return {
      levels: makeLevels(['done', 'done', 'alert', 'pending', 'pending'], dates, {
        transit: label,
      }),
      statusText: label,
      detailText: null,
      stepHint: 'Paso 3 de 5',
      tone: 'attention',
      priority: 1,
      differences: 0,
    };
  }

  if (s.state === 'INTERRUMPIDO') {
    const label = incidentLabel(s.incidentKind);
    return {
      levels: makeLevels(['done', 'done', 'alert', 'pending', 'pending'], dates, {
        transit: label,
      }),
      statusText: label,
      detailText: null,
      stepHint: 'Paso 3 de 5',
      tone: 'attention',
      priority: 1,
      differences: 0,
    };
  }

  if (s.arrivedAt) {
    return {
      levels: makeLevels(['done', 'done', 'done', 'current', 'pending'], dates),
      statusText: 'Llegó · por confirmar',
      detailText: null,
      stepHint: 'Paso 4 de 5',
      tone: 'active',
      priority: 2,
      differences: 0,
    };
  }

  if (s.withdrawnAt) {
    return {
      levels: makeLevels(['done', 'done', 'current', 'pending', 'pending'], dates),
      statusText: 'En camino',
      detailText: null,
      stepHint: 'Paso 3 de 5',
      tone: 'active',
      priority: 2,
      differences: 0,
    };
  }

  return {
    levels: makeLevels(['done', 'current', 'pending', 'pending', 'pending'], dates),
    statusText: 'Listo para recoger',
    detailText: null,
    stepHint: 'Paso 2 de 5',
    tone: 'active',
    priority: 3,
    differences: 0,
  };
}

function resolveCommitments(data: Tracking): Commitment[] {
  if (Array.isArray(data.commitments)) return data.commitments;
  const lines: Commitment['lines'] = [];
  for (const item of data.items) {
    const pendingReserved = Math.max(0, item.committed - item.withdrawn);
    if (pendingReserved > 0) {
      lines.push({
        productId: item.productId,
        name: item.name,
        unit: item.unit,
        quantity: pendingReserved,
      });
    }
  }
  if (!lines.length) return [];
  return [
    {
      id: 'pending-reserve',
      state: data.state === 'PREPARADA' ? 'PREPARADA' : 'RESERVADA',
      committedAt: data.steps[1]?.at ?? null,
      preparedAt: data.state === 'PREPARADA' ? (data.steps[2]?.at ?? null) : null,
      lines,
    },
  ];
}

interface CoverageBuckets {
  finalConfirmed: number;
  partialVerified: number;
  partialPending: number;
  differences: number;
  interruptedUnits: number;
  inAttention: number;
  waiting: number;
  counting: boolean;
  hasClosedWithoutReceipt: boolean;
}

export interface CoverageSummary {
  requested: number;
  receivedCount: number;
  ratioTone: 'confirmed' | 'empty';
  summaryParts: ProductSummaryPart[];
  progressSegments: ProgressSegment[];
  progressPercent: number;
  progressTone: 'confirmed' | 'empty';
  progressAria: string;
}

function buildSegments(
  requested: number,
  raw: Array<{ tone: 'confirmed' | 'active'; units: number }>,
): ProgressSegment[] {
  const positive = raw.filter((s) => s.units > 0);
  if (!positive.length) return [];
  const sumActive = positive.reduce((acc, s) => acc + s.units, 0);
  const scale = Math.max(requested, sumActive);
  if (scale <= 0) return [];
  return positive.map((s) => ({
    tone: s.tone,
    units: s.units,
    percent: Math.round((s.units / scale) * 1000) / 10,
  }));
}

const fmtQty = (n: number) => n.toLocaleString('es-PE');

export function buildCoverageSummary(
  label: string,
  requested: number,
  b: CoverageBuckets,
  completeLabel = 'Recibido completo',
): CoverageSummary {
  const pctOf = (n: number) =>
    requested > 0 ? Math.min(100, Math.floor((n * 100) / requested)) : 0;
  const missingLabel = (n: number) => (n === 1 ? 'falta 1' : `faltan ${fmtQty(n)}`);

  const received = Math.max(0, b.finalConfirmed);
  const inCourse = Math.max(
    0,
    b.inAttention + b.partialVerified + b.partialPending + b.interruptedUnits,
  );
  const missing = Math.max(0, requested - received - inCourse);

  if (!b.counting && requested > 0 && received >= requested && missing === 0 && inCourse === 0) {
    return {
      requested,
      receivedCount: received,
      ratioTone: 'confirmed',
      summaryParts: [{ text: completeLabel, tone: 'confirmed' }],
      progressSegments: [{ tone: 'confirmed', units: received, percent: 100 }],
      progressPercent: 100,
      progressTone: 'confirmed',
      progressAria: `${label}: ${fmtQty(received)} de ${fmtQty(requested)} recibidos`,
    };
  }

  if (
    received === 0 &&
    inCourse === 0 &&
    !b.differences &&
    !b.hasClosedWithoutReceipt &&
    !b.counting
  ) {
    return {
      requested,
      receivedCount: 0,
      ratioTone: 'empty',
      summaryParts: [{ text: 'Sin ayuda aún', tone: 'empty' }],
      progressSegments: [],
      progressPercent: 0,
      progressTone: 'empty',
      progressAria: `${label}: 0 de ${fmtQty(requested)} recibidos, sin ayuda aún`,
    };
  }

  const parts: ProductSummaryPart[] = [];
  if (inCourse > 0) {
    parts.push({ text: `${fmtQty(inCourse)} en curso`, tone: 'active' });
  }
  if (missing > 0) {
    parts.push({ text: missingLabel(missing), tone: 'empty' });
    if (b.differences > 0 && inCourse === 0)
      parts.push({ text: 'Con observaciones', tone: 'attention' });
    else if (b.hasClosedWithoutReceipt && !received && !inCourse)
      parts.push({ text: 'Envío cerrado sin entrega', tone: 'attention' });
  }

  return {
    requested,
    receivedCount: received,
    ratioTone: received > 0 ? 'confirmed' : 'empty',
    summaryParts: parts,
    progressSegments: buildSegments(requested, [
      { tone: 'confirmed', units: received },
      { tone: 'active', units: inCourse },
    ]),
    progressPercent: pctOf(received),
    progressTone: received > 0 ? 'confirmed' : 'empty',
    progressAria: `${label}: ${fmtQty(received)} de ${fmtQty(requested)} recibidos${parts.length ? `, ${parts.map((p) => p.text).join(', ')}` : ''}`,
  };
}

export function buildCaseCoverage(item: PublicCase, label: string): CoverageSummary | null {
  if (typeof item.unitsRequested !== 'number' || item.unitsRequested <= 0) return null;
  const requested = item.unitsRequested;
  const hasBuckets = item.unitsConfirmed !== undefined;
  const finalConfirmed = hasBuckets
    ? (item.unitsConfirmed ?? 0)
    : item.state === 'PARCIAL' && item.stageBucket === 'transit'
      ? 0
      : (item.unitsDelivered ?? 0);
  const counting = Boolean(
    item.hasPartialReceipt || (item.state === 'PARCIAL' && item.stageBucket === 'transit'),
  );
  const partialVerified = hasBuckets
    ? (item.unitsPartialVerified ?? 0)
    : counting
      ? (item.unitsDelivered ?? 0)
      : 0;
  const differences = item.unitsDifferences ?? 0;
  const interruptedUnits = hasBuckets
    ? (item.unitsInterrupted ?? 0)
    : item.state === 'INTERRUMPIDO'
      ? Math.max(0, (item.unitsCommitted ?? requested) - finalConfirmed)
      : 0;
  const partialPending = hasBuckets
    ? (item.unitsPartialPending ?? 0)
    : counting
      ? Math.max(0, (item.unitsCommitted ?? requested) - partialVerified - differences)
      : 0;
  const inAttention = hasBuckets
    ? (item.unitsInAttention ?? 0)
    : Math.max(
        0,
        (item.unitsCommitted ?? 0) -
          finalConfirmed -
          partialVerified -
          partialPending -
          differences -
          interruptedUnits,
      );
  const waiting = hasBuckets
    ? (item.unitsWaiting ?? 0)
    : Math.max(
        0,
        requested -
          (finalConfirmed +
            partialVerified +
            partialPending +
            inAttention +
            differences +
            interruptedUnits),
      );

  return buildCoverageSummary(
    label,
    requested,
    {
      finalConfirmed,
      partialVerified,
      partialPending,
      differences,
      interruptedUnits,
      inAttention,
      waiting,
      counting,
      hasClosedWithoutReceipt: Boolean(
        item.hasClosedWithoutReceipt || item.state === 'SIN_CONFIRMACION',
      ),
    },
    'Ayuda completada',
  );
}

export function buildProductTracks(data: Tracking): ProductTrack[] {
  const commitments = resolveCommitments(data);

  return data.items
    .map((item) => {
      const productDispatches = data.dispatches.filter((d) =>
        d.lines.some((line) => line.productId === item.productId),
      );
      const soleDispatch = productDispatches.length === 1;
      const entries: TrackEntry[] = [];
      let activeCovered = 0;
      let interruptedUnits = 0;
      let partialLineTotal = 0;
      let partialLineVerified = 0;
      let partialLineDiff = 0;
      let hasPartialLineCounts = false;
      let hasFinalReceipt = false;

      for (const dispatch of productDispatches) {
        const line = dispatch.lines.find((l) => l.productId === item.productId);
        if (!line || line.quantity <= 0) continue;
        const closed = closedWithoutReceipt(dispatch);
        const isFinal = Boolean(dispatch.confirmedAt && dispatch.receiptState !== 'PARCIAL');
        if (!closed && !isFinal) activeCovered += line.quantity;
        if (dispatch.state === 'INTERRUMPIDO' && !closed && !isFinal) {
          interruptedUnits += line.quantity;
        }
        if (isFinal) hasFinalReceipt = true;
        if (dispatch.receiptState === 'PARCIAL' && !closed) {
          partialLineTotal += line.quantity;
          if (line.confirmed !== undefined) {
            hasPartialLineCounts = true;
            partialLineVerified += line.confirmed;
            partialLineDiff += line.differences ?? 0;
          }
        }
        const stepInfo = buildDispatchLevels(dispatch, {
          line,
          ...(soleDispatch
            ? { fallbackConfirmed: item.confirmed, fallbackDifferences: item.differences }
            : {}),
        });
        entries.push({
          id: `${dispatch.code}-${item.productId}`,
          kind: 'dispatch',
          code: dispatch.code,
          quantity: line.quantity,
          statusText: stepInfo.statusText,
          detailText: stepInfo.detailText,
          stepHint: stepInfo.stepHint,
          tone: stepInfo.tone,
          levels: stepInfo.levels,
          priority: stepInfo.priority,
          isClosed: closed,
          differences: stepInfo.differences,
        });
      }

      for (const commitment of commitments) {
        const line = commitment.lines.find((l) => l.productId === item.productId);
        if (!line || line.quantity <= 0) continue;
        activeCovered += line.quantity;
        const stepInfo = buildCommitmentLevels(commitment);
        entries.push({
          id: `${commitment.id}-${item.productId}`,
          kind: 'commitment',
          quantity: line.quantity,
          statusText: stepInfo.statusText,
          detailText:
            commitment.state === 'PREPARADA'
              ? 'Listo en almacén, esperando brigada para recojo'
              : 'Organización comprometió esta ayuda',
          stepHint: stepInfo.stepHint,
          tone: stepInfo.tone,
          levels: stepInfo.levels,
          priority: stepInfo.priority,
        });
      }

      entries.sort((a, b) => a.priority - b.priority);

      const counting = productDispatches.some((s) => s.receiptState === 'PARCIAL');
      const awaiting = productDispatches.some(
        (s) => s.withdrawnAt && !s.confirmedAt && !closedWithoutReceipt(s),
      );
      const counted =
        item.confirmed > 0 ||
        item.differences > 0 ||
        productDispatches.some((s) => Boolean(s.confirmedAt));
      const hasAlert = entries.some((e) => e.tone === 'attention');

      const partialVerified = counting
        ? hasPartialLineCounts
          ? partialLineVerified
          : hasFinalReceipt
            ? 0
            : item.confirmed
        : 0;
      const finalConfirmed = Math.max(0, item.confirmed - partialVerified);
      const finalDiff = hasFinalReceipt ? Math.max(0, item.differences - partialLineDiff) : 0;
      const partialPending = counting
        ? Math.max(0, partialLineTotal - partialVerified - partialLineDiff)
        : 0;
      const totalCovered = Math.max(
        finalConfirmed + finalDiff + Math.max(activeCovered, partialVerified + partialLineDiff),
        item.confirmed + item.differences,
      );
      const waiting = Math.max(0, item.requested - totalCovered);
      const inAttention = Math.max(
        0,
        totalCovered -
          finalConfirmed -
          partialVerified -
          partialPending -
          item.differences -
          interruptedUnits,
      );

      const hasClosed = entries.some((e) => Boolean(e.isClosed));
      const {
        receivedCount,
        ratioTone,
        summaryParts,
        progressSegments,
        progressPercent,
        progressTone,
        progressAria,
      } = buildCoverageSummary(item.name, item.requested, {
        finalConfirmed,
        partialVerified,
        partialPending,
        differences: item.differences,
        interruptedUnits,
        inAttention,
        waiting,
        counting,
        hasClosedWithoutReceipt: hasClosed,
      });

      let priority: number;
      if (item.differences > 0) priority = 0;
      else if (counting) priority = 1;
      else if (hasAlert) priority = 2;
      else if (inAttention > 0 || (finalConfirmed > 0 && finalConfirmed < item.requested))
        priority = 3;
      else if (waiting > 0) priority = 4;
      else priority = 5;

      return {
        item,
        receivedCount,
        ratioTone,
        summaryParts,
        progressSegments,
        progressPercent,
        progressTone,
        progressAria,
        entries,
        waiting,
        counting,
        counted,
        awaiting,
        priority,
      };
    })
    .sort((a, b) => a.priority - b.priority);
}

function dispatchNote(data: Tracking, s: Shipment): string | null {
  if (s.receiptState === 'PARCIAL') {
    return 'Falta que la comunidad termine de contar los productos de este envío.';
  }
  if (s.confirmedAt) {
    if (s.receiptState === 'CON_OBSERVACIONES' && data.dispatches.length > 1) {
      return 'La comunidad registró diferencias al confirmar la recepción de esta carga.';
    }
    return s.receiptState === 'CON_OBSERVACIONES'
      ? 'La comunidad reportó diferencias al confirmar lo recibido.'
      : 'La comunidad confirmó la recepción conforme de esta ayuda.';
  }
  if (closedWithoutReceipt(s)) {
    switch (s.state) {
      case 'DEVUELTO':
        return 'La carga volvió al centro de acopio sin confirmación de entrega.';
      case 'CANCELADO':
        return 'Este traslado fue cancelado antes de completarse.';
      case 'RETIRO_IMPOSIBLE':
        return 'La brigada no pudo retirar la ayuda para este envío.';
      default:
        return 'El envío se cerró sin confirmación de recepción de la comunidad.';
    }
  }
  if (s.state === 'INTERRUMPIDO') {
    return 'Se registró una incidencia durante el traslado de esta carga.';
  }
  if (s.arrivedAt) {
    return 'La brigada registró la llegada; falta que la comunidad confirme lo recibido.';
  }
  if (s.withdrawnAt) {
    return 'La brigada retiró la carga y sigue rumbo a la comunidad.';
  }
  return 'La organización dejó la ayuda preparada; la brigada aún no registra el retiro.';
}

export function buildAidSummaries(data: Tracking): AidSummary[] {
  const aids: AidSummary[] = [];

  for (const dispatch of data.dispatches) {
    const stepInfo = buildDispatchLevels(dispatch);
    const times: Array<string | null | undefined> = [
      dispatch.committedAt,
      dispatch.preparedAt,
      dispatch.acceptedAt,
      dispatch.withdrawnAt,
      dispatch.arrivedAt,
      dispatch.confirmedAt,
    ];
    if (Array.isArray(data.timeline)) {
      for (const ev of data.timeline) {
        if (ev?.code === dispatch.code) times.push(ev.at);
      }
    }
    aids.push({
      id: dispatch.code,
      kind: 'dispatch',
      code: dispatch.code,
      lines: dispatch.lines,
      statusText: stepInfo.statusText,
      note: dispatchNote(data, dispatch),
      detailText: stepInfo.detailText,
      stepHint: stepInfo.stepHint,
      tone: stepInfo.tone,
      levels: stepInfo.levels,
      updatedAt: latestIso(times),
      priority: stepInfo.priority,
      isClosed: closedWithoutReceipt(dispatch),
      shipment: dispatch,
    });
  }

  for (const commitment of resolveCommitments(data)) {
    if (!commitment.lines.length) continue;
    const stepInfo = buildCommitmentLevels(commitment);
    aids.push({
      id: commitment.id,
      kind: 'commitment',
      lines: commitment.lines,
      statusText: stepInfo.statusText,
      note: stepInfo.note,
      detailText: null,
      stepHint: stepInfo.stepHint,
      tone: stepInfo.tone,
      levels: stepInfo.levels,
      updatedAt: latestIso([commitment.committedAt, commitment.preparedAt]),
      priority: stepInfo.priority,
      commitment,
    });
  }

  return aids.sort((a, b) => a.priority - b.priority);
}

export const stages = {
  all: 'Todas',
  open: 'Pendientes',
  transit: 'En curso',
  delivered: 'Completadas',
};

export const movementCategories = {
  all: 'Todos',
  solicitudes: 'Solicitudes',
  aportes: 'Reservas',
  traslados: 'Traslados',
  entregas: 'Entregas',
  incidencias: 'Incidencias',
} as const;

export type MovementCategory = keyof typeof movementCategories;

export const movementSorts = {
  recent: 'Más recientes',
  oldest: 'Más antiguos',
} as const;

export type MovementSort = keyof typeof movementSorts;

export const caseSorts = {
  recent: 'Más recientes',
  oldest: 'Más antiguas',
  updated: 'Última actividad',
} as const;

export type CaseSort = keyof typeof caseSorts;

export const datePresets = {
  all: 'Cualquier fecha',
  '7d': 'Últimos 7 días',
  '30d': 'Últimos 30 días',
  '90d': 'Últimos 90 días',
  custom: 'Elegir rango…',
} as const;

export const quickDatePresets = ['all', '7d', '30d', '90d'] as const;
export type QuickDatePreset = (typeof quickDatePresets)[number];

export type DatePreset = keyof typeof datePresets;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function cleanDateParam(value: string | null): string {
  if (!value || !ISO_DATE.test(value)) return '';
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
    ? value
    : '';
}

const peruIsoDate = (date: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(date);

export function presetFromDate(preset: Exclude<DatePreset, 'all' | 'custom'>): string {
  const days = preset === '7d' ? 6 : preset === '30d' ? 29 : 89;
  const nowPeru = peruIsoDate(new Date());
  const [y, m, d] = nowPeru.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, d - days));
  return start.toISOString().slice(0, 10);
}

export function detectDatePreset(from: string, to: string): DatePreset {
  if (!from && !to) return 'all';
  if (from && !to) {
    if (from === presetFromDate('7d')) return '7d';
    if (from === presetFromDate('30d')) return '30d';
    if (from === presetFromDate('90d')) return '90d';
  }
  return 'custom';
}

const shortIsoDay = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('es-PE', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
};

export function formatDateRangeChip(from: string, to: string): string | null {
  if (!from && !to) return null;
  const preset = detectDatePreset(from, to);
  if (preset !== 'all' && preset !== 'custom') return datePresets[preset];
  if (from && to) return `${shortIsoDay(from)} – ${shortIsoDay(to)}`;
  if (from) return `Desde ${shortIsoDay(from)}`;
  return `Hasta ${shortIsoDay(to)}`;
}

// Accept both public short codes and the longer ALV codes still in circulation.
export const validCode = (value: string) =>
  /^(?:(?:ALV|ENV)-[0-9A-HJKMNP-TV-Z]{8,10}|ALV-[A-F0-9]{32}|(?:ALV|ENV)-[A-HJ-NP-Z2-9]{6})$/.test(
    value,
  );

const cleanDepartmentParam = (raw: string | null) => {
  const value = (raw ?? '').trim();
  return /^(?:0[1-9]|1[0-9]|2[0-5])$/.test(value) ? value : '';
};

export function directoryFilters(search: string) {
  const params = new URLSearchParams(search);
  const stage = params.get('stage') ?? '';
  const sort = params.get('sort') ?? '';
  const size = Number(params.get('pageSize'));
  return {
    stage: Object.hasOwn(stages, stage) ? stage : 'all',
    department: cleanDepartmentParam(params.get('department')),
    q: (params.get('q') ?? '').trim().slice(0, 60),
    sort: (Object.hasOwn(caseSorts, sort) ? sort : 'recent') as CaseSort,
    from: cleanDateParam(params.get('from')),
    to: cleanDateParam(params.get('to')),
    page: Math.max(1, parseInt(params.get('page') || '1', 10) || 1),
    pageSize: [12, 24, 48].includes(size) ? size : 12,
  };
}

export function suffix({
  stage,
  department,
  q,
  sort,
  from,
  to,
  page,
  pageSize,
}: ReturnType<typeof directoryFilters>) {
  const params = new URLSearchParams();
  if (stage !== 'all') params.set('stage', stage);
  if (department) params.set('department', department);
  if (q) params.set('q', q);
  if (sort !== 'recent') params.set('sort', sort);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (page > 1) params.set('page', String(page));
  if (pageSize !== 12) params.set('pageSize', String(pageSize));
  return params.size ? '?' + params : '';
}

export function movementFilters(search: string) {
  const params = new URLSearchParams(search);
  const rawCategory = params.get('category') ?? '';
  const category = rawCategory === 'reservas' ? 'aportes' : rawCategory;
  const sort = params.get('sort') ?? '';
  const size = Number(params.get('pageSize'));
  return {
    category: (Object.hasOwn(movementCategories, category) ? category : 'all') as MovementCategory,
    department: cleanDepartmentParam(params.get('department')),
    q: (params.get('q') ?? '').trim().slice(0, 60),
    sort: (Object.hasOwn(movementSorts, sort) ? sort : 'recent') as MovementSort,
    from: cleanDateParam(params.get('from')),
    to: cleanDateParam(params.get('to')),
    page: Math.max(1, parseInt(params.get('page') || '1', 10) || 1),
    pageSize: [12, 24, 48].includes(size) ? size : 12,
  };
}

export function movementSuffix({
  category,
  department,
  q,
  sort,
  from,
  to,
  page,
  pageSize,
}: ReturnType<typeof movementFilters>) {
  const params = new URLSearchParams();
  if (category !== 'all') params.set('category', category);
  if (department) params.set('department', department);
  if (q) params.set('q', q);
  if (sort !== 'recent') params.set('sort', sort);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (page > 1) params.set('page', String(page));
  if (pageSize !== 12) params.set('pageSize', String(pageSize));
  return params.size ? '?' + params : '';
}

export function validMovements(value: MovementsDirectory) {
  return (
    validPaging(value?.pagination) &&
    Array.isArray(value.items) &&
    value.items.every(
      (item) =>
        item &&
        text(item.id) &&
        stamp(item.at) &&
        text(item.category) &&
        text(item.categoryLabel) &&
        text(item.actionLabel) &&
        typeof item.summary === 'string' &&
        count(item.units),
    )
  );
}

const text = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const count = (v: number) => Number.isSafeInteger(v) && v >= 0;
const stamp = (v: string | null) => v === null || (text(v) && Number.isFinite(Date.parse(v)));
const validPaging = (paging?: PaginationInfo) =>
  Boolean(
    paging &&
    [paging.total, paging.totalPages, paging.from, paging.to, paging.page, paging.pageSize].every(
      count,
    ) &&
    paging.page > 0 &&
    paging.pageSize > 0 &&
    paging.totalPages > 0,
  );
const hasCase = (value: Omit<PublicCase, 'itemsSummary'>) =>
  value &&
  validCode(value.code) &&
  text(value.communeName) &&
  text(value.zone) &&
  text(value.state) &&
  text(value.stageLabel) &&
  stamp(value.updatedAt);

export function validDirectory(value: Directory) {
  return (
    validPaging(value?.pagination) &&
    Array.isArray(value.items) &&
    value.items.every(
      (item) =>
        hasCase(item) &&
        typeof item.itemsSummary === 'string' &&
        (item.communityName == null || text(item.communityName)) &&
        (item.createdAt === undefined || stamp(item.createdAt)) &&
        (item.provinceName == null || text(item.provinceName)) &&
        (item.departmentName == null || text(item.departmentName)) &&
        (item.receiptConfirmedAt === undefined || stamp(item.receiptConfirmedAt)) &&
        [
          item.unitsRequested,
          item.unitsCommitted,
          item.unitsDelivered,
          item.unitsConfirmed,
          item.unitsPartialVerified,
          item.unitsPartialPending,
          item.unitsInAttention,
          item.unitsDifferences,
          item.unitsInterrupted,
          item.unitsWaiting,
        ].every((n) => n === undefined || count(n)),
    )
  );
}

const steps = ['requested', 'committed', 'prepared', 'transit', 'confirmed'];

export function validTracking(data: Tracking, endpoint: string) {
  return (
    hasCase(data) &&
    validCode(data.queriedCode) &&
    endpoint.endsWith('/' + data.queriedCode) &&
    Array.isArray(data.steps) &&
    data.steps.length === 5 &&
    data.steps.every(
      (step, index) =>
        step &&
        step.key === steps[index] &&
        stamp(step.at) &&
        ['done', 'current', 'pending', 'alert'].includes(step.status),
    ) &&
    Array.isArray(data.items) &&
    data.items.length > 0 &&
    data.items.every(
      (item) =>
        item &&
        text(item.productId) &&
        text(item.name) &&
        text(item.unit) &&
        [item.requested, item.committed, item.withdrawn, item.confirmed, item.differences].every(
          count,
        ),
    ) &&
    Array.isArray(data.dispatches) &&
    data.dispatches.every(
      (d) =>
        d &&
        validCode(d.code) &&
        text(d.stateLabel) &&
        text(d.state) &&
        [d.acceptedAt, d.withdrawnAt, d.arrivedAt, d.confirmedAt].every(stamp) &&
        Array.isArray(d.lines) &&
        d.lines.every(
          (line) =>
            line &&
            text(line.productId) &&
            text(line.name) &&
            text(line.unit) &&
            count(line.quantity) &&
            (line.confirmed === undefined || count(line.confirmed)) &&
            (line.differences === undefined || count(line.differences)),
        ),
    ) &&
    (data.commitments === undefined ||
      (Array.isArray(data.commitments) &&
        data.commitments.every(
          (c) =>
            c &&
            text(c.id) &&
            (c.state === 'RESERVADA' || c.state === 'PREPARADA') &&
            stamp(c.committedAt) &&
            stamp(c.preparedAt) &&
            Array.isArray(c.lines) &&
            c.lines.every(
              (line) =>
                line &&
                text(line.productId) &&
                text(line.name) &&
                text(line.unit) &&
                count(line.quantity),
            ),
        ))) &&
    (data.queriedCode.startsWith('ENV-')
      ? (data.focusedDispatchCode === data.queriedCode ||
          (data.queriedCode.length === 10 &&
            data.focusedDispatchCode?.startsWith('ENV-') === true &&
            data.focusedDispatchCode.length >= 12)) &&
        data.dispatches.some((d) => d.code === data.focusedDispatchCode)
      : data.code.startsWith('ALV-') && data.focusedDispatchCode === null)
  );
}

type Issue = 'invalid' | 'missing' | 'offline' | 'unavailable' | 'busy';
interface Snapshot<T> {
  data?: T;
  dataUrl?: string | null;
  checked?: string;
  issue?: Issue;
  pending: boolean;
}

// The view is keyed by its public URL for detail pages; directory queries keep previous data while
// switching filters online, and clear stale rows if a new query fails or goes offline.
export function usePublicQuery<T>(
  url: string | null,
  validate: (data: T, endpoint: string) => boolean,
  interval = 0,
  keepPrevious = false,
) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>(
    url ? { pending: true } : { pending: false, issue: 'invalid' },
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) {
      setSnapshot({ pending: false, issue: 'invalid' });
      return;
    }
    const endpoint = url;
    let active: AbortController | undefined;
    let scheduled: number | undefined;
    let delay = interval;
    function schedule(ms: number) {
      clearTimeout(scheduled);
      if (ms > 0 && document.visibilityState === 'visible' && navigator.onLine) {
        scheduled = window.setTimeout(refresh, ms);
      }
    }
    const fail = (issue: Issue) => {
      setSnapshot((previous) => {
        const sameUrl = previous.dataUrl === endpoint;
        return {
          ...(issue === 'invalid' || issue === 'missing' || !sameUrl ? {} : previous),
          pending: false,
          issue,
        };
      });
      if (issue === 'busy' || issue === 'unavailable') {
        schedule(delay);
        delay = Math.min(300_000, 2 * delay);
      }
    };
    const offline = () => {
      clearTimeout(scheduled);
      active?.abort();
      active = undefined;
      fail('offline');
    };
    async function refresh() {
      if (active || document.visibilityState !== 'visible') return;
      if (!navigator.onLine) return offline();
      const controller = new AbortController();
      active = controller;
      setSnapshot((previous) =>
        keepPrevious
          ? { ...previous, pending: true, issue: undefined }
          : previous.dataUrl === endpoint
            ? { ...previous, pending: true }
            : { pending: true },
      );
      const timer = window.setTimeout(() => {
        if (!controller.signal.aborted) {
          controller.abort();
          active = undefined;
          fail('unavailable');
        }
      }, 15000);
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: 'no-cache' });
        if (controller.signal.aborted) return;
        if (response.status === 429) return fail('busy');
        if (response.status === 404 && endpoint.includes('/track/')) return fail('missing');
        if (!response.ok) return fail('unavailable');
        const data: T = await response.json();
        if (controller.signal.aborted) return;
        if (!validate(data, endpoint)) return fail('unavailable');
        setSnapshot({
          data,
          dataUrl: endpoint,
          checked: new Date().toISOString(),
          pending: false,
        });
        delay = interval;
        schedule(interval);
      } catch {
        if (!controller.signal.aborted) fail(navigator.onLine ? 'unavailable' : 'offline');
      } finally {
        clearTimeout(timer);
        if (active === controller) active = undefined;
      }
    }
    // Visibility and reconnection often fire together. Resume with a single request.
    const resume = () => schedule(250);
    void refresh();
    window.addEventListener('offline', offline);
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      clearTimeout(scheduled);
      active?.abort();
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [url, attempt, validate, interval, keepPrevious]);
  return { ...snapshot, retry: () => setAttempt((v) => v + 1) };
}
