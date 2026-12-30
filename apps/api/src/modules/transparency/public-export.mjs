const COLORS = {
  teal: '#087F9C',
  tealArgb: 'FF087F9C',
  ink: '#183540',
  inkArgb: 'FF183540',
  muted: '#526772',
  mutedArgb: 'FF526772',
  zebra: '#F0F7F9',
  zebraArgb: 'FFF0F7F9',
  totalBg: '#E6F2F6',
  totalBgArgb: 'FFE6F2F6',
  border: '#D7E5EB',
  borderArgb: 'FFD7E5EB',
  warn: '#B45309',
  warnArgb: 'FFB45309',
  ok: '#166534',
  white: '#FFFFFF',
  whiteArgb: 'FFFFFFFF',
};

const CATEGORY_FILTER_LABELS = {
  solicitudes: 'Solo solicitudes',
  aportes: 'Solo reservas',
  reservas: 'Solo reservas',
  traslados: 'Solo traslados',
  entregas: 'Solo entregas',
  incidencias: 'Solo incidencias',
};

const CATEGORY_SLUGS = {
  solicitudes: 'solicitudes',
  aportes: 'reservas',
  reservas: 'reservas',
  traslados: 'traslados',
  entregas: 'entregas',
  incidencias: 'incidencias',
};

const CLOSED_WITHOUT_RECEIPT = new Set(['DEVUELTO', 'RETIRO_IMPOSIBLE', 'CANCELADO', 'CONCILIADO']);

const CLOSED_LABELS = {
  DEVUELTO: 'Devuelto al almacén',
  RETIRO_IMPOSIBLE: 'No se pudo retirar',
  CANCELADO: 'Traslado cancelado',
  CONCILIADO: 'Cerrado sin entrega',
};

const RECEIPT_EVENT_TYPES = new Set([
  'RECEPCION_CONFORME',
  'RECEPCION_CON_OBSERVACIONES',
  'RECEPCION_PARCIAL',
]);

const PRIVACY_NOTE_TRACK =
  'Hora de Perú (UTC-5). Datos exclusivamente públicos de trazabilidad. Por privacidad, no se muestran organizaciones, brigadas, puntos exactos de acopio ni motivos detallados de observaciones.';

const PRIVACY_NOTE_MOVEMENTS =
  'Hora de Perú (UTC-5). Cada fila corresponde a un producto dentro de un evento; no sumar Cantidad entre categorías distintas. Por privacidad, no se muestran organizaciones, brigadas, puntos exactos de acopio ni motivos detallados de observaciones.';

export const PUBLIC_EXPORT_LIMIT = 5000;
export const PUBLIC_PDF_MOVEMENTS_LIMIT = 1000;
export const PUBLIC_PDF_TRACK_LOG_LIMIT = 500;

export function safeCell(value) {
  if (value == null) return '';
  if (typeof value !== 'string') return value;
  return value.length > 0 && (value.charCodeAt(0) < 0x20 || /^\s*[=+\-@|]/.test(value))
    ? `'${value}`
    : value;
}

const limaPartsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Lima',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function limaParts(value) {
  if (!value) return null;
  const parsed = value instanceof Date ? value.getTime() : Date.parse(String(value));
  if (!Number.isFinite(parsed)) return null;
  const parts = Object.fromEntries(
    limaPartsFmt.formatToParts(new Date(parsed)).map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    ymd: `${parts.year}-${parts.month}-${parts.day}`,
    dmy: `${parts.day}/${parts.month}/${parts.year}`,
    hm: `${parts.hour}:${parts.minute}`,
  };
}

export function formatLimaDateTime(value, emptyFallback = '—') {
  const p = limaParts(value);
  return p ? `${p.dmy}, ${p.hm}` : emptyFallback;
}

export function formatLimaYmd(date = new Date()) {
  return limaParts(date)?.ymd ?? '';
}

export function formatLimaIsoStamp(value) {
  const p = limaParts(value);
  return p ? `${p.ymd} ${p.hm}` : '';
}

// Excel dates have no timezone; store Lima wall-clock components in UTC so Excel renders exact
// Peru local time AND sorts chronologically with AutoFilter.
export function toExcelLimaDate(value) {
  const p = limaParts(value);
  if (!p) return '';
  return new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0));
}

function formatIsoYmdToPe(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

export function formatPlaceText(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (text !== text.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]/.test(text)) return text;
  const lower = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'en']);
  return text
    .toLocaleLowerCase('es')
    .split(/\s+/)
    .map((word, idx) =>
      idx > 0 && lower.has(word) ? word : word.charAt(0).toLocaleUpperCase('es') + word.slice(1),
    )
    .join(' ');
}

function normalizePlaceKey(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function samePlace(a, b) {
  return Boolean(a && b && normalizePlaceKey(a) === normalizePlaceKey(b));
}

function formatTerritory(districtRaw, provinceRaw, departmentRaw, hasCommunity) {
  const district = formatPlaceText(districtRaw);
  const province = formatPlaceText(provinceRaw);
  const department = formatPlaceText(departmentRaw);
  if (!hasCommunity) {
    if (province && department) {
      if (samePlace(province, department)) return `Provincia y Dpto. de ${department}`;
      return `Provincia de ${province} · ${department}`;
    }
    if (province) return `Provincia de ${province}`;
    if (department) return department;
    return district;
  }
  const unique = [];
  for (const part of [district, province, department]) {
    if (!part) continue;
    const idx = unique.findIndex((item) => samePlace(item, part));
    if (idx === -1) unique.push(part);
    else if (part !== unique[idx] && /[áéíóúñÁÉÍÓÚÑ]/.test(part)) unique[idx] = part;
  }
  if (unique.length === 0) return '';
  if (unique.length === 1) {
    if (district && department && samePlace(district, department)) {
      return `Distrito de ${unique[0]} · Dpto. ${unique[0]}`;
    }
    return district ? `Distrito de ${unique[0]}` : unique[0];
  }
  if (unique.length === 2) return `${unique[0]}, ${unique[1]}`;
  return `${unique[0]}, ${unique[1]} · ${unique[2]}`;
}

function slugifyToken(raw, maxLen = 24) {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/g, '');
}

export function publicTrackExportFilename(code, format, exportedAt = new Date()) {
  const cleanCode = String(code ?? 'caso')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  const base = `alivia-${cleanCode || 'seguimiento'}-${formatLimaYmd(exportedAt)}`.slice(0, 84);
  return `${base}.${format}`;
}

export function publicMovementsExportFilename(filters = {}, format, exportedAt = new Date()) {
  const parts = ['alivia', 'movimientos'];
  const catSlug = filters.category ? CATEGORY_SLUGS[filters.category] : '';
  if (catSlug) parts.push(catSlug);
  const deptSlug = filters.departmentName
    ? slugifyToken(filters.departmentName, 20)
    : filters.department
      ? slugifyToken(filters.department, 8)
      : '';
  if (deptSlug) parts.push(deptSlug);
  const qSlug = filters.q ? slugifyToken(filters.q, 24) : '';
  if (qSlug) parts.push(qSlug);
  const today = formatLimaYmd(exportedAt);
  if (filters.from && filters.to) {
    parts.push(`del-${filters.from}-al-${filters.to}`);
  } else if (filters.from) {
    parts.push(`desde-${filters.from}-al-${today}`);
  } else if (filters.to) {
    parts.push(`al-${filters.to}`);
  } else {
    parts.push(`al-${today}`);
  }
  const base = parts
    .join('-')
    .replace(/[^A-Za-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 84)
    .replace(/-+$/g, '');
  return `${base || 'alivia-movimientos'}.${format}`;
}

export function buildPublicTrackUrl(origin, code) {
  const cleanOrigin = String(origin).replace(/\/+$/, '');
  return `${cleanOrigin}/rastrear/${encodeURIComponent(String(code).trim().toUpperCase())}`;
}

export function buildPublicMovementsUrl(origin, filters = {}) {
  const cleanOrigin = String(origin).replace(/\/+$/, '');
  const params = new URLSearchParams();
  const publicCategory =
    filters.category === 'aportes' || filters.category === 'reservas'
      ? 'reservas'
      : filters.category && filters.category !== 'all'
        ? filters.category
        : '';
  if (publicCategory) params.set('category', publicCategory);
  if (filters.department) params.set('department', filters.department);
  if (filters.q) params.set('q', filters.q);
  if (filters.sort === 'oldest') params.set('sort', 'oldest');
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  return `${cleanOrigin}/movimientos${params.size ? `?${params}` : ''}`;
}

async function generateQrPng(url) {
  const { default: QRCode } = await import('qrcode');
  return QRCode.toBuffer(url, {
    type: 'png',
    errorCorrectionLevel: 'M',
    width: 220,
    margin: 1,
    color: { dark: COLORS.ink, light: COLORS.white },
  });
}

function cleanUnitLabel(name, unit) {
  const clean = String(unit ?? '').trim();
  if (!clean || clean.toLowerCase() === 'unidad') return null;
  if (
    String(name ?? '')
      .toLowerCase()
      .startsWith(clean.toLowerCase())
  )
    return null;
  return clean;
}

export function codeKindLabel(code) {
  if (!code) return '';
  if (String(code).startsWith('ENV-')) return 'Envío';
  if (String(code).startsWith('ALV-')) return 'Solicitud';
  return '';
}

export function isReceiptLedgerEvent(type) {
  return RECEIPT_EVENT_TYPES.has(String(type ?? ''));
}

export function formatLedgerActionSummary(row) {
  const qty = Number(row.quantity ?? row.units ?? 0);
  const obs = Number(row.observations ?? 0);
  const expected =
    row.expectedQuantity !== null && row.expectedQuantity !== undefined
      ? Number(row.expectedQuantity)
      : null;
  const qtyText = qty.toLocaleString('es-PE');

  switch (row.type) {
    case 'SOLICITUD_PRESENTADA':
      return `${qtyText} solicitados`;
    case 'SOLICITUD_CORREGIDA':
      return `${qtyText} solicitados (actualizado)`;
    case 'APORTE_RESERVADO':
    case 'APORTE_ELEGIDO_Y_RESERVADO':
    case 'PROPUESTA_APROBADA_Y_RESERVADA':
      return `${qtyText} reservados`;
    case 'APORTE_PREPARADO':
      return `${qtyText} listos para recojo`;
    case 'RESERVA_LIBERADA':
      return `${qtyText} liberados (vuelven a faltar)`;
    case 'TRASLADO_ASUMIDO':
    case 'ENTREGA_ASUMIDA':
    case 'ASIGNACION_ANTERIOR_ACEPTADA':
      return `${qtyText} asignados a traslado`;
    case 'RETIRO_COMPLETO_CONFIRMADO':
      return `${qtyText} enviados`;
    case 'RETIRO_PARCIAL_CONFIRMADO':
      return expected !== null && expected > qty
        ? `${qtyText} de ${expected.toLocaleString('es-PE')} enviados (parcial)`
        : `${qtyText} enviados (parcial)`;
    case 'LLEGADA_REGISTRADA':
      return `${qtyText} llegados a destino`;
    case 'ACCEPT_HANDOFF':
    case 'CUSTODIA_TRANSFERIDA':
      return `${qtyText} transferidos a otra brigada`;
    case 'RESUME_DISPATCH':
    case 'TRASLADO_REANUDADO':
      return `${qtyText} reanudados en ruta`;
    case 'RECEPCION_CONFORME':
      return `${qtyText} recibidos conforme`;
    case 'RECEPCION_CON_OBSERVACIONES':
      return obs > 0
        ? `${qtyText} recibidos · ${obs.toLocaleString('es-PE')} con observaciones`
        : `${qtyText} recibidos conforme`;
    case 'RECEPCION_PARCIAL': {
      const base =
        expected !== null && expected > 0
          ? `${qtyText} de ${expected.toLocaleString('es-PE')} verificados`
          : `${qtyText} verificados`;
      return obs > 0 ? `${base} · ${obs.toLocaleString('es-PE')} con observaciones` : base;
    }
    case 'DISPATCH_INCIDENT':
    case 'INCIDENCIA_REGISTRADA':
      return `${qtyText} afectados en traslado`;
    case 'REQUEST_RETURN':
    case 'DEVOLUCION_SOLICITADA':
      return `${qtyText} en devolución`;
    case 'DEVOLUCION_CONFIRMADA':
    case 'ACCEPT_RETURN':
      return `${qtyText} devueltos al almacén`;
    case 'RESOLVE_LOSS':
      return `${qtyText} conciliados por pérdida`;
    case 'RETIRO_IMPOSIBLE':
      return `${qtyText} sin poder retirar`;
    case 'REPOSICION_AUTORIZADA':
      return `${qtyText} autorizados para reposición`;
    default:
      return row.productName ? `${qtyText} registrados` : row.summary || row.actionLabel;
  }
}

function resolveMovementsPeriod(rows, filters = {}, exportedAt = new Date()) {
  const exportedYmd = formatLimaYmd(exportedAt);
  let minYmd = null;
  for (const row of rows) {
    const p = limaParts(row.at);
    if (p && (!minYmd || p.ymd < minYmd)) minYmd = p.ymd;
  }
  if (filters.from && filters.to) {
    return `${formatIsoYmdToPe(filters.from)} – ${formatIsoYmdToPe(filters.to)}`;
  }
  if (filters.from) {
    return `${formatIsoYmdToPe(filters.from)} – ${formatIsoYmdToPe(exportedYmd)}`;
  }
  if (filters.to) {
    return minYmd
      ? `${formatIsoYmdToPe(minYmd)} – ${formatIsoYmdToPe(filters.to)}`
      : `Hasta ${formatIsoYmdToPe(filters.to)}`;
  }
  if (minYmd) {
    return `${formatIsoYmdToPe(minYmd)} – ${formatIsoYmdToPe(exportedYmd)}`;
  }
  return `Al corte: ${formatIsoYmdToPe(exportedYmd)}`;
}

function describeActiveMovementsFilters(filters = {}) {
  const parts = [];
  if (filters.category && filters.category !== 'all') {
    parts.push(CATEGORY_FILTER_LABELS[filters.category] ?? `Categoría: ${filters.category}`);
  }
  if (filters.q) {
    parts.push(`Búsqueda: «${filters.q}»`);
  }
  return parts.join(' · ');
}

function groupLogEntries(rows) {
  const steps = [];
  for (const row of rows) {
    const seq = String(row.id ?? '').split(':')[0] || `${row.at}:${row.type}`;
    const prev = steps.at(-1);
    if (prev && prev.seq === seq) {
      prev.lines.push(row);
      if (row.hasDifference || Number(row.observations ?? 0) > 0) {
        prev.actionLabel = row.actionLabel;
      }
    } else {
      steps.push({
        seq,
        at: row.at,
        categoryLabel: row.categoryLabel,
        actionLabel: row.actionLabel,
        code: row.code,
        lines: [row],
      });
    }
  }
  return steps;
}

// Replicate exact frontend accounting (buildProductTracks) so every row sums cleanly to Solicitado
// and Recibido (final only) matches header unitsDelivered and progressPercent with zero contradiction.
function computeRequestProductRows(tracking) {
  const dispatches = tracking.dispatches ?? [];
  const commitments = tracking.commitments ?? [];

  return tracking.items.map((item) => {
    const productDispatches = dispatches.filter((d) =>
      d.lines.some((l) => l.productId === item.productId),
    );
    let partialVerified = 0;
    let partialDiff = 0;
    let partialTotal = 0;
    let interruptedUnits = 0;
    let activeCovered = 0;
    let hasClosed = false;
    let closedReason = null;

    for (const d of productDispatches) {
      const line = d.lines.find((l) => l.productId === item.productId);
      if (!line) continue;
      const isFinal = Boolean(d.confirmedAt && d.receiptState !== 'PARCIAL');
      const isClosedNoReceipt = !isFinal && CLOSED_WITHOUT_RECEIPT.has(d.state);
      if (isClosedNoReceipt) {
        hasClosed = true;
        closedReason = CLOSED_LABELS[d.state] ?? 'Cerrado sin entrega';
        continue;
      }
      if (!isFinal) {
        activeCovered += Number(line.quantity ?? 0);
      }
      if (d.state === 'INTERRUMPIDO') {
        interruptedUnits += Number(line.quantity ?? 0);
      }
      if (d.receiptState === 'PARCIAL') {
        partialTotal += Number(line.quantity ?? 0);
        partialVerified += Number(line.confirmed ?? 0);
        partialDiff += Number(line.differences ?? 0);
      }
    }

    for (const c of commitments) {
      const line = c.lines.find((l) => l.productId === item.productId);
      if (line && line.quantity > 0) activeCovered += Number(line.quantity);
    }

    const requested = Number(item.requested ?? 0);
    const received = Math.max(0, Number(item.confirmed ?? 0) - partialVerified);
    const observations = Math.max(0, Number(item.differences ?? 0) - partialDiff);
    const inProgress = Math.max(0, activeCovered);
    const uncovered = Math.max(0, requested - received - inProgress - observations);
    const pct = requested > 0 ? Math.min(100, Math.floor((received / requested) * 100)) : 0;

    const notes = [];
    if (partialTotal > 0) {
      let note = `En verificación: ${partialVerified.toLocaleString('es-PE')} de ${partialTotal.toLocaleString('es-PE')}`;
      if (partialDiff > 0) note += ` (${partialDiff.toLocaleString('es-PE')} con obs.)`;
      notes.push(note);
    }
    if (interruptedUnits > 0) {
      notes.push(`Traslado interrumpido: ${interruptedUnits.toLocaleString('es-PE')}`);
    }
    if (hasClosed && uncovered > 0) {
      notes.push(`Envío previo: ${closedReason.toLowerCase()}`);
    }

    return {
      productId: item.productId,
      name: item.name,
      unit: item.unit,
      requested,
      received,
      inProgress,
      observations,
      uncovered,
      pct,
      partialVerified,
      partialTotal,
      interruptedUnits,
      note: notes.join(' · '),
    };
  });
}

function formatRequestExportStatus(tracking, productRows) {
  const raw = String(tracking.stageLabel ?? '').trim();
  const base = raw
    .replace(/\bpor ONG\b/gi, 'por organización aliada')
    .replace(/^Entregada con observaciones$/i, 'Con observaciones')
    .replace(
      /^Recepción parcial · falta confirmación final$/i,
      'En verificación · falta confirmación final',
    );
  const pct = Number(tracking.progressPercent ?? 0);
  if (pct >= 100 && productRows.every((r) => r.observations === 0 && r.inProgress === 0)) {
    return `${base} (100%)`;
  }
  return `${base} (${pct}% confirmado)`;
}

function computeDeliveredAt(tracking, productRows) {
  const dispatches = tracking.dispatches ?? [];
  const openActive = dispatches.filter(
    (d) => !CLOSED_WITHOUT_RECEIPT.has(d.state) && !d.confirmedAt,
  );
  const allComplete =
    productRows.length > 0 &&
    productRows.every((r) => r.received >= r.requested && r.observations === 0 && r.pct === 100) &&
    openActive.length === 0 &&
    (tracking.commitments?.length ?? 0) === 0 &&
    dispatches.some((d) => Boolean(d.confirmedAt));
  if (!allComplete) return null;
  let latest = null;
  for (const d of dispatches) {
    if (!d.confirmedAt) continue;
    if (!latest || Date.parse(d.confirmedAt) > Date.parse(latest)) latest = d.confirmedAt;
  }
  return latest;
}

function buildDispatchStages(dispatch) {
  const isClosed = !dispatch.confirmedAt && CLOSED_WITHOUT_RECEIPT.has(dispatch.state);
  const closedText = CLOSED_LABELS[dispatch.state] ?? 'Cerrado sin entrega';
  const transitStatus = isClosed
    ? closedText
    : dispatch.state === 'INTERRUMPIDO'
      ? dispatch.incidentKind === 'RUTA_BLOQUEADA'
        ? 'Acceso bloqueado'
        : 'Incidencia en ruta'
      : dispatch.arrivedAt || dispatch.confirmedAt
        ? 'Completado'
        : dispatch.withdrawnAt
          ? 'En camino'
          : dispatch.acceptedAt
            ? 'Brigada asignada'
            : 'Pendiente';

  const arrivalStatus = isClosed
    ? 'No aplica'
    : dispatch.arrivedAt || dispatch.confirmedAt
      ? 'Completado'
      : 'Pendiente';

  const confirmStatus = isClosed
    ? 'No aplica'
    : dispatch.confirmedAt && dispatch.receiptState !== 'PARCIAL'
      ? dispatch.receiptState === 'CON_OBSERVACIONES'
        ? 'Con observaciones'
        : 'Recibido conforme'
      : dispatch.receiptState === 'PARCIAL'
        ? 'En verificación (parcial)'
        : 'Pendiente';

  return [
    {
      step: '1. Reservado',
      status: dispatch.committedAt ? 'Completado' : 'Pendiente',
      at: dispatch.committedAt ?? null,
    },
    {
      step: '2. Preparado',
      status: dispatch.preparedAt ? 'Completado' : isClosed ? 'No aplica' : 'Pendiente',
      at: dispatch.preparedAt ?? null,
    },
    {
      step: '3. Traslado',
      status: transitStatus,
      at: dispatch.withdrawnAt ?? dispatch.acceptedAt ?? null,
    },
    {
      step: '4. Llegada a destino',
      status: arrivalStatus,
      at: dispatch.arrivedAt ?? null,
    },
    {
      step: '5. Confirmación',
      status: confirmStatus,
      at: dispatch.confirmedAt ?? null,
    },
  ];
}

function summarizeDispatchLines(dispatch) {
  if (!dispatch.lines?.length) return 'Sin detalle de productos';
  const isFinal = Boolean(dispatch.confirmedAt && dispatch.receiptState !== 'PARCIAL');
  const isPartial = dispatch.receiptState === 'PARCIAL';
  return dispatch.lines
    .map((line) => {
      const qty = Number(line.quantity ?? 0);
      const conf = Number(line.confirmed ?? 0);
      const diff = Number(line.differences ?? 0);
      const unit = cleanUnitLabel(line.name, line.unit);
      const label = `${line.name}${unit ? ` (${unit})` : ''}`;
      if (isFinal && line.confirmed !== undefined) {
        if (diff > 0) {
          return `${label}: ${conf.toLocaleString('es-PE')}/${qty.toLocaleString('es-PE')} recibidos (${diff.toLocaleString('es-PE')} con obs.)`;
        }
        return `${label}: ${conf.toLocaleString('es-PE')}/${qty.toLocaleString('es-PE')} recibidos`;
      }
      if (isPartial && line.confirmed !== undefined) {
        let txt = `${label}: ${conf.toLocaleString('es-PE')}/${qty.toLocaleString('es-PE')} en verificación`;
        if (diff > 0) txt += ` (${diff.toLocaleString('es-PE')} con obs.)`;
        return txt;
      }
      return `${qty.toLocaleString('es-PE')} ${label}`;
    })
    .join('; ');
}

function summarizeCommitmentLines(lines) {
  if (!lines?.length) return 'Sin detalle de productos';
  return lines
    .map((line) => {
      const unit = cleanUnitLabel(line.name, line.unit);
      return `${Number(line.quantity ?? 0).toLocaleString('es-PE')} ${line.name}${unit ? ` (${unit})` : ''}`;
    })
    .join('; ');
}

function describeDispatchUnits(dispatch) {
  const totalSent = dispatch.lines.reduce((sum, l) => sum + Number(l.quantity ?? 0), 0);
  const totalConfirmed = dispatch.lines.reduce((sum, l) => sum + Number(l.confirmed ?? 0), 0);
  const totalDiff = dispatch.lines.reduce((sum, l) => sum + Number(l.differences ?? 0), 0);
  const parts = [`${totalSent.toLocaleString('es-PE')} enviadas`];
  if (dispatch.confirmedAt && dispatch.receiptState !== 'PARCIAL') {
    parts.push(`${totalConfirmed.toLocaleString('es-PE')} confirmadas`);
    if (totalDiff > 0) parts.push(`${totalDiff.toLocaleString('es-PE')} con observaciones`);
  } else if (dispatch.receiptState === 'PARCIAL') {
    parts.push(`${totalConfirmed.toLocaleString('es-PE')} en verificación`);
    if (totalDiff > 0) parts.push(`${totalDiff.toLocaleString('es-PE')} con observaciones`);
  }
  return parts.join(' · ');
}

// ============================================================================
// Excel helpers
// ============================================================================

function styleExcelHeaderRow(row) {
  row.font = { bold: true, size: 10, color: { argb: COLORS.whiteArgb } };
  row.height = 24;
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.tealArgb } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
}

function styleExcelDataRow(row, index) {
  row.eachCell((cell) => {
    cell.alignment = { vertical: 'top', wrapText: true };
    cell.border = {
      bottom: { style: 'thin', color: { argb: COLORS.borderArgb } },
    };
    if (index % 2 === 1) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.zebraArgb } };
    }
  });
}

function styleExcelTotalRow(row) {
  row.font = { bold: true, size: 10, color: { argb: COLORS.inkArgb } };
  row.height = 22;
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.totalBgArgb } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: COLORS.tealArgb } },
      bottom: { style: 'medium', color: { argb: COLORS.tealArgb } },
    };
  });
}

function addExcelQrHeader(sheet, workbook, qrPng, options) {
  const {
    title,
    subtitle,
    metaRows,
    publicUrl,
    totalCols,
    qrColIndex,
    qrColOffset = 0.1,
  } = options;
  const lastTextCol = Math.max(2, qrColIndex);
  const lastTextColLetter = sheet.getColumn(lastTextCol).letter;

  const titleRow = sheet.addRow([safeCell(title)]);
  sheet.mergeCells(`A${titleRow.number}:${lastTextColLetter}${titleRow.number}`);
  titleRow.font = { bold: true, size: 14, color: { argb: COLORS.tealArgb } };
  titleRow.height = 26;

  if (subtitle) {
    const subRow = sheet.addRow([safeCell(subtitle)]);
    sheet.mergeCells(`A${subRow.number}:${lastTextColLetter}${subRow.number}`);
    subRow.font = { size: 10, color: { argb: COLORS.mutedArgb } };
    subRow.height = 19;
  }

  for (const [label, value, numFmt] of metaRows) {
    const isNum = typeof value === 'number';
    const row = sheet.addRow([safeCell(label), isNum ? value : safeCell(value)]);
    if (lastTextCol > 2) sheet.mergeCells(`B${row.number}:${lastTextColLetter}${row.number}`);
    row.getCell(1).font = { bold: true, size: 9.5, color: { argb: COLORS.inkArgb } };
    row.getCell(2).font = { size: 9.5, color: { argb: COLORS.inkArgb } };
    row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' };
    if (numFmt) row.getCell(2).numFmt = numFmt;
    row.height = 18;
  }

  const linkRow = sheet.addRow(['Verificar en línea', { text: publicUrl, hyperlink: publicUrl }]);
  if (lastTextCol > 2) sheet.mergeCells(`B${linkRow.number}:${lastTextColLetter}${linkRow.number}`);
  linkRow.getCell(1).font = { bold: true, size: 9.5, color: { argb: COLORS.inkArgb } };
  linkRow.getCell(2).font = {
    size: 9,
    color: { argb: COLORS.tealArgb },
    underline: true,
  };
  linkRow.height = 18;

  // Ensure enough vertical room for the 120x120 px QR plus centered caption below it.
  while (sheet.rowCount < 8) {
    const pad = sheet.addRow([]);
    pad.height = 18;
  }

  const qrImageId = workbook.addImage({ buffer: qrPng, extension: 'png' });
  sheet.addImage(qrImageId, {
    tl: { col: qrColIndex + qrColOffset, row: 0.2 },
    ext: { width: 120, height: 120 },
  });

  const qrStartLetter = sheet.getColumn(qrColIndex + 1).letter;
  const qrEndLetter = sheet.getColumn(totalCols).letter;
  const captionRow = sheet.getRow(8);
  captionRow.getCell(qrColIndex + 1).value = 'Escanea para verificar en vivo';
  captionRow.getCell(qrColIndex + 1).font = {
    italic: true,
    size: 8.5,
    color: { argb: COLORS.mutedArgb },
  };
  captionRow.getCell(qrColIndex + 1).alignment = { horizontal: 'center', vertical: 'middle' };
  if (totalCols > qrColIndex + 1) {
    sheet.mergeCells(`${qrStartLetter}8:${qrEndLetter}8`);
  }

  sheet.addRow([]);
}

function addExcelPrivacyFooter(sheet, totalCols, noteText) {
  sheet.addRow([]);
  const lastCol = sheet.getColumn(totalCols).letter;
  const noteRow = sheet.addRow([noteText]);
  sheet.mergeCells(`A${noteRow.number}:${lastCol}${noteRow.number}`);
  noteRow.font = { italic: true, size: 8.5, color: { argb: COLORS.mutedArgb } };
  noteRow.alignment = { wrapText: true, vertical: 'middle' };
  noteRow.height = 30;
}

// ============================================================================
// PDF helpers
// ============================================================================

function drawPdfQrHeader(doc, options) {
  const { margin, contentWidth, kicker, title, subtitle, metaPairs, publicUrl, qrPng } = options;
  const qrCardWidth = 104;
  const qrImgSize = 84;
  const qrCardHeight = 114;
  const leftWidth = contentWidth - qrCardWidth - 14;
  const topY = doc.y;

  // Right QR verification box
  const qrX = margin + contentWidth - qrCardWidth;
  doc
    .save()
    .roundedRect(qrX, topY, qrCardWidth, qrCardHeight, 6)
    .fillAndStroke(COLORS.white, COLORS.border)
    .restore();
  doc.image(qrPng, qrX + (qrCardWidth - qrImgSize) / 2, topY + 7, {
    width: qrImgSize,
    height: qrImgSize,
  });
  doc
    .font('Helvetica')
    .fontSize(7)
    .fillColor(COLORS.muted)
    .text('Escanea para verificar\nen vivo en Alivía', qrX + 4, topY + qrImgSize + 10, {
      width: qrCardWidth - 8,
      align: 'center',
      lineGap: 1,
    });

  // Left title & metadata
  let cursorY = topY;
  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor(COLORS.teal)
    .text(kicker, margin, cursorY, { width: leftWidth });
  cursorY = doc.y + 2;

  doc
    .font('Helvetica-Bold')
    .fontSize(16)
    .fillColor(COLORS.ink)
    .text(title, margin, cursorY, { width: leftWidth });
  cursorY = doc.y + 2;

  if (subtitle) {
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor(COLORS.muted)
      .text(subtitle, margin, cursorY, { width: leftWidth });
    cursorY = doc.y + 6;
  } else {
    cursorY += 5;
  }

  const boxPadX = 8;
  const boxPadY = 6;
  const lineSpacing = 2;
  const innerWidth = leftWidth - boxPadX * 2;
  let metaHeight = boxPadY * 2;
  metaPairs.forEach(([label, value], idx) => {
    const lineText = `${label}: ${value}`;
    metaHeight += doc.font('Helvetica').fontSize(8.5).heightOfString(lineText, {
      width: innerWidth,
    });
    if (idx < metaPairs.length - 1) metaHeight += lineSpacing;
  });

  doc
    .save()
    .roundedRect(margin, cursorY, leftWidth, metaHeight, 5)
    .fillAndStroke(COLORS.zebra, COLORS.border)
    .restore();

  let metaY = cursorY + boxPadY;
  for (const [label, value] of metaPairs) {
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(COLORS.ink)
      .text(`${label}: `, margin + boxPadX, metaY, {
        width: innerWidth,
        continued: true,
      })
      .font('Helvetica')
      .fillColor(COLORS.ink)
      .text(String(value ?? ''));
    metaY = doc.y + lineSpacing;
  }

  const blockBottom = Math.max(cursorY + metaHeight, topY + qrCardHeight);
  const linkY = blockBottom + 6;
  doc
    .font('Helvetica-Bold')
    .fontSize(7.8)
    .fillColor(COLORS.muted)
    .text('Enlace público: ', margin, linkY, { width: contentWidth, continued: true })
    .font('Helvetica')
    .fillColor(COLORS.teal)
    .text(publicUrl, { link: publicUrl, underline: true });

  const dividerY = doc.y + 6;
  doc
    .moveTo(margin, dividerY)
    .lineTo(margin + contentWidth, dividerY)
    .strokeColor(COLORS.border)
    .lineWidth(0.8)
    .stroke();

  doc.y = dividerY + 10;
  doc.x = margin;
}

function drawPdfSectionHeading(doc, margin, text, maxY) {
  if (doc.y + 42 > maxY) doc.addPage();
  doc.font('Helvetica-Bold').fontSize(11).fillColor(COLORS.teal).text(text, margin, doc.y);
  doc.moveDown(0.35);
}

function measurePdfCellHeight(doc, cell, col, padX) {
  const width = col.width - padX * 2;
  const baseSize = col.fontSize ?? 8.3;
  if (typeof cell === 'object' && cell !== null && 'title' in cell) {
    let h = doc
      .font('Helvetica-Bold')
      .fontSize(baseSize)
      .heightOfString(String(cell.title ?? ''), {
        width,
      });
    if (cell.subtitle) {
      h +=
        1.5 +
        doc
          .font('Helvetica')
          .fontSize(Math.max(7.4, baseSize - 0.5))
          .heightOfString(String(cell.subtitle), { width });
    }
    return h;
  }
  const text =
    typeof cell === 'object' && cell !== null ? String(cell.text ?? '') : String(cell ?? '');
  const bold = typeof cell === 'object' && cell !== null && Boolean(cell.bold);
  return doc
    .font(bold ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(baseSize)
    .heightOfString(text, { width });
}

function drawPdfCell(doc, cell, col, x, y, padX, padY) {
  const width = col.width - padX * 2;
  const baseSize = col.fontSize ?? 8.3;
  if (typeof cell === 'object' && cell !== null && 'title' in cell) {
    doc
      .font('Helvetica-Bold')
      .fontSize(baseSize)
      .fillColor(cell.titleColor || COLORS.ink)
      .text(String(cell.title ?? ''), x + padX, y + padY, {
        width,
        align: col.align ?? 'left',
      });
    if (cell.subtitle) {
      doc
        .font('Helvetica')
        .fontSize(Math.max(7.4, baseSize - 0.5))
        .fillColor(cell.subtitleColor || COLORS.muted)
        .text(String(cell.subtitle), x + padX, doc.y + 1.5, {
          width,
          align: col.align ?? 'left',
        });
    }
    return;
  }
  const text =
    typeof cell === 'object' && cell !== null ? String(cell.text ?? '') : String(cell ?? '');
  const bold = typeof cell === 'object' && cell !== null && Boolean(cell.bold);
  const color = (typeof cell === 'object' && cell !== null && cell.color) || COLORS.ink;
  doc
    .font(bold ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(baseSize)
    .fillColor(color)
    .text(text, x + padX, y + padY, {
      width,
      align: col.align ?? 'left',
    });
}

function drawPdfTable(doc, options) {
  const { margin, contentWidth, maxY, columns, rows, totalRow, emptyText } = options;
  const padX = 5;
  const padY = 5;

  const drawHeader = () => {
    const y = doc.y;
    const headerHeight = 22;
    doc.rect(margin, y, contentWidth, headerHeight).fill(COLORS.teal);
    let x = margin;
    for (const col of columns) {
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(COLORS.white)
        .text(col.header, x + padX, y + 7, {
          width: col.width - padX * 2,
          align: col.align ?? 'left',
          lineBreak: false,
        });
      x += col.width;
    }
    doc.y = y + headerHeight;
    doc.x = margin;
  };

  if (doc.y + 46 > maxY) doc.addPage();
  drawHeader();

  if (!rows.length) {
    doc.moveDown(0.35);
    doc
      .font('Helvetica-Oblique')
      .fontSize(9)
      .fillColor(COLORS.muted)
      .text(emptyText ?? 'Sin registros.', margin, doc.y, { width: contentWidth });
    doc.moveDown(0.6);
    return;
  }

  rows.forEach((rowValues, idx) => {
    let rowHeight = 18;
    columns.forEach((col, i) => {
      const h = measurePdfCellHeight(doc, rowValues[i], col, padX);
      rowHeight = Math.max(rowHeight, Math.ceil(h) + padY * 2);
    });

    if (doc.y + rowHeight > maxY) {
      doc.addPage();
      drawHeader();
    }

    const y = doc.y;
    if (idx % 2 === 1) {
      doc.rect(margin, y, contentWidth, rowHeight).fill(COLORS.zebra);
    }

    let x = margin;
    columns.forEach((col, i) => {
      drawPdfCell(doc, rowValues[i], col, x, y, padX, padY);
      x += col.width;
    });

    doc
      .moveTo(margin, y + rowHeight)
      .lineTo(margin + contentWidth, y + rowHeight)
      .strokeColor(COLORS.border)
      .lineWidth(0.5)
      .stroke();

    doc.y = y + rowHeight;
    doc.x = margin;
  });

  if (totalRow) {
    let rowHeight = 20;
    columns.forEach((col, i) => {
      const h = measurePdfCellHeight(doc, totalRow[i], col, padX);
      rowHeight = Math.max(rowHeight, Math.ceil(h) + padY * 2);
    });
    if (doc.y + rowHeight > maxY) {
      doc.addPage();
      drawHeader();
    }
    const y = doc.y;
    doc.rect(margin, y, contentWidth, rowHeight).fill(COLORS.totalBg);
    let x = margin;
    columns.forEach((col, i) => {
      drawPdfCell(doc, totalRow[i], col, x, y, padX, padY);
      x += col.width;
    });
    doc
      .moveTo(margin, y)
      .lineTo(margin + contentWidth, y)
      .strokeColor(COLORS.teal)
      .lineWidth(0.75)
      .stroke();
    doc
      .moveTo(margin, y + rowHeight)
      .lineTo(margin + contentWidth, y + rowHeight)
      .strokeColor(COLORS.teal)
      .lineWidth(1)
      .stroke();
    doc.y = y + rowHeight;
    doc.x = margin;
  }

  doc.moveDown(0.7);
}

function drawPdfPrivacyAndFooters(doc, options) {
  const { margin, contentWidth, maxY, footerY, leftFooterText, noteText } = options;
  const noteHeight =
    doc
      .font('Helvetica-Oblique')
      .fontSize(7.9)
      .heightOfString(noteText, {
        width: contentWidth - 16,
      }) + 12;
  if (doc.y + noteHeight > maxY) doc.addPage();

  const noteY = doc.y + 4;
  doc
    .save()
    .roundedRect(margin, noteY, contentWidth, noteHeight, 4)
    .fillAndStroke(COLORS.zebra, COLORS.border)
    .restore();
  doc
    .font('Helvetica-Oblique')
    .fontSize(7.9)
    .fillColor(COLORS.muted)
    .text(noteText, margin + 8, noteY + 6, { width: contentWidth - 16 });

  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(i);
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .moveTo(margin, footerY - 6)
      .lineTo(margin + contentWidth, footerY - 6)
      .strokeColor(COLORS.border)
      .lineWidth(0.6)
      .stroke();
    doc
      .font('Helvetica')
      .fontSize(7.8)
      .fillColor(COLORS.muted)
      .text(leftFooterText, margin, footerY, {
        width: contentWidth - 95,
        lineBreak: false,
      });
    doc
      .font('Helvetica')
      .fontSize(7.8)
      .fillColor(COLORS.muted)
      .text(`Página ${i + 1} de ${pages.count}`, margin + contentWidth - 95, footerY, {
        width: 95,
        align: 'right',
        lineBreak: false,
      });
    doc.page.margins.bottom = savedBottom;
  }
}

function drawPdfLogTimeline(doc, options) {
  const { margin, contentWidth, maxY, rows, totalRows, showShipmentCode } = options;
  const truncated = totalRows > rows.length;
  const steps = groupLogEntries(rows);

  if (!steps.length) {
    doc
      .font('Helvetica-Oblique')
      .fontSize(9)
      .fillColor(COLORS.muted)
      .text('Sin movimientos públicos registrados aún.', margin, doc.y, { width: contentWidth });
    doc.moveDown(0.5);
    return;
  }

  if (truncated) {
    doc
      .font('Helvetica-Oblique')
      .fontSize(8.2)
      .fillColor(COLORS.muted)
      .text(
        `Se muestran los primeros ${rows.length.toLocaleString('es-PE')} registros de ${totalRows.toLocaleString('es-PE')} en este PDF. Escanea el QR o descarga el archivo Excel para consultar el historial completo.`,
        margin,
        doc.y,
        { width: contentWidth },
      );
    doc.moveDown(0.45);
  }

  for (const step of steps) {
    const lineTexts = step.lines.map((line) => {
      const unit = cleanUnitLabel(line.productName, line.productUnit);
      const prod = line.productName ? `${line.productName}${unit ? ` (${unit})` : ''}: ` : '';
      return `• ${prod}${formatLedgerActionSummary(line)}`;
    });

    let blockHeight = 20;
    for (const text of lineTexts) {
      blockHeight +=
        doc
          .font('Helvetica')
          .fontSize(8.4)
          .heightOfString(text, {
            width: contentWidth - 14,
          }) + 2;
    }
    blockHeight += 8;

    if (doc.y + blockHeight > maxY) doc.addPage();

    const startY = doc.y;
    doc
      .moveTo(margin, startY)
      .lineTo(margin + contentWidth, startY)
      .strokeColor(COLORS.border)
      .lineWidth(0.6)
      .stroke();

    const headerY = startY + 5;
    const codeTag =
      showShipmentCode && step.code && step.code.startsWith('ENV-') ? ` · ${step.code}` : '';
    doc
      .font('Helvetica-Bold')
      .fontSize(8.7)
      .fillColor(COLORS.ink)
      .text(`${step.categoryLabel} · ${step.actionLabel}${codeTag}`, margin, headerY, {
        width: contentWidth - 115,
      });
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(formatLimaDateTime(step.at), margin + contentWidth - 112, headerY, {
        width: 112,
        align: 'right',
      });

    let lineY = Math.max(doc.y, headerY + 12) + 2;
    for (const text of lineTexts) {
      doc
        .font('Helvetica')
        .fontSize(8.4)
        .fillColor(COLORS.ink)
        .text(text, margin + 10, lineY, { width: contentWidth - 14 });
      lineY = doc.y + 1.5;
    }
    doc.y = lineY + 4;
    doc.x = margin;
  }
}

// ============================================================================
// 1. Tracking Exports (ALV-... & ENV-...)
// ============================================================================

export async function buildPublicTrackPdf(tracking, movements, options) {
  const { default: PDFDocument } = await import('pdfkit');
  const exportedAt = options.exportedAt ?? new Date();
  const focusDispatch = tracking.focusedDispatchCode
    ? tracking.dispatches.find((d) => d.code === tracking.focusedDispatchCode)
    : null;
  const canonicalCode = focusDispatch ? focusDispatch.code : tracking.code;
  const publicUrl = buildPublicTrackUrl(options.origin, canonicalCode);
  const qrPng = await generateQrPng(publicUrl);

  const community = tracking.communityName?.trim() || '';
  const district = formatPlaceText(tracking.communeName);
  const territory = formatTerritory(
    tracking.communeName,
    tracking.provinceName,
    tracking.departmentName || tracking.zone,
    Boolean(community),
  );
  const placeTitle = community || `Distrito de ${district}`;
  const exportedStamp = formatLimaDateTime(exportedAt);

  const margin = 40;
  const contentWidth = 595.28 - margin * 2;
  const footerY = 812;
  const maxY = 786;

  const doc = new PDFDocument({
    size: 'A4',
    margin,
    bufferPages: true,
    info: {
      Title: focusDispatch
        ? `Alivía · Reporte público de envío ${canonicalCode}`
        : `Alivía · Reporte público de solicitud ${canonicalCode}`,
      Author: 'Alivía · Logística humanitaria',
      Subject: `Seguimiento público ${canonicalCode}`,
    },
  });

  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  if (focusDispatch) {
    drawPdfQrHeader(doc, {
      margin,
      contentWidth,
      kicker: 'ALIVÍA · REPORTE PÚBLICO DE ENVÍO',
      title: placeTitle,
      subtitle: territory ? `Envío de ayuda · ${territory}` : 'Envío de ayuda',
      metaPairs: [
        ['Envío', focusDispatch.code],
        ['Solicitud vinculada', tracking.code],
        ['Estado', focusDispatch.stateLabel],
        ['Unidades', describeDispatchUnits(focusDispatch)],
        ['Emitido', `${exportedStamp} (hora de Perú)`],
      ],
      publicUrl,
      qrPng,
    });

    drawPdfSectionHeading(doc, margin, 'Etapas del envío', maxY);
    const stages = buildDispatchStages(focusDispatch);
    drawPdfTable(doc, {
      margin,
      contentWidth,
      maxY,
      columns: [
        { header: 'Etapa', width: 175 },
        { header: 'Estado', width: 200 },
        { header: 'Fecha y hora', width: contentWidth - 375, align: 'right' },
      ],
      rows: stages.map((stage) => [
        { text: stage.step, bold: true },
        stage.status,
        formatLimaDateTime(stage.at, '—'),
      ]),
    });

    drawPdfSectionHeading(doc, margin, 'Productos enviados', maxY);
    const isPartial = focusDispatch.receiptState === 'PARCIAL';
    const hasReceiptCols = focusDispatch.lines.some(
      (l) => l.confirmed !== undefined || l.differences !== undefined,
    );
    const confirmColTitle = isPartial ? 'Verif. (parcial)' : 'Confirmado';
    drawPdfTable(doc, {
      margin,
      contentWidth,
      maxY,
      columns: hasReceiptCols
        ? [
            { header: 'Producto', width: 195 },
            { header: 'Unidad', width: 95 },
            { header: 'Enviado', width: 65, align: 'right' },
            { header: confirmColTitle, width: 85, align: 'right' },
            { header: 'Observaciones', width: contentWidth - 440, align: 'right' },
          ]
        : [
            { header: 'Producto', width: 290 },
            { header: 'Unidad', width: 135 },
            { header: 'Enviado', width: contentWidth - 425, align: 'right' },
          ],
      rows: focusDispatch.lines.map((line) =>
        hasReceiptCols
          ? [
              { text: line.name, bold: true },
              line.unit,
              Number(line.quantity).toLocaleString('es-PE'),
              Number(line.confirmed ?? 0).toLocaleString('es-PE'),
              {
                text: Number(line.differences ?? 0).toLocaleString('es-PE'),
                color: Number(line.differences ?? 0) > 0 ? COLORS.warn : COLORS.ink,
              },
            ]
          : [
              { text: line.name, bold: true },
              line.unit,
              Number(line.quantity).toLocaleString('es-PE'),
            ],
      ),
      emptyText: 'Sin productos detallados en este envío.',
    });

    drawPdfSectionHeading(doc, margin, 'Bitácora de este envío', maxY);
    drawPdfLogTimeline(doc, {
      margin,
      contentWidth,
      maxY,
      rows: movements.items.slice(0, PUBLIC_PDF_TRACK_LOG_LIMIT),
      totalRows: movements.total,
      showShipmentCode: false,
    });
  } else {
    const productRows = computeRequestProductRows(tracking);
    const deliveredAt = computeDeliveredAt(tracking, productRows);
    const totReq = productRows.reduce((s, r) => s + r.requested, 0);
    const totRec = productRows.reduce((s, r) => s + r.received, 0);
    const totInProg = productRows.reduce((s, r) => s + r.inProgress, 0);
    const totObs = productRows.reduce((s, r) => s + r.observations, 0);
    const totUncov = productRows.reduce((s, r) => s + r.uncovered, 0);
    const totPartialVerif = productRows.reduce((s, r) => s + r.partialVerified, 0);
    const totPct = totReq > 0 ? Math.min(100, Math.floor((totRec / totReq) * 100)) : 0;

    const unitParts = [
      `${totRec.toLocaleString('es-PE')} recibidas de ${totReq.toLocaleString('es-PE')} solicitadas`,
    ];
    if (totPartialVerif > 0) {
      unitParts.push(`${totPartialVerif.toLocaleString('es-PE')} en verificación`);
    }
    if (totObs > 0) {
      unitParts.push(`${totObs.toLocaleString('es-PE')} con observaciones`);
    }

    const metaPairs = [
      ['Solicitud', tracking.code],
      ['Estado', formatRequestExportStatus(tracking, productRows)],
      ['Solicitada', formatLimaDateTime(tracking.createdAt)],
      deliveredAt
        ? ['Entregada', formatLimaDateTime(deliveredAt)]
        : ['Última actividad', formatLimaDateTime(tracking.updatedAt)],
      ['Unidades', unitParts.join(' · ')],
      ['Emitido', `${exportedStamp} (hora de Perú)`],
    ];

    drawPdfQrHeader(doc, {
      margin,
      contentWidth,
      kicker: 'ALIVÍA · REPORTE PÚBLICO DE SOLICITUD',
      title: placeTitle,
      subtitle: territory || 'Seguimiento comunitario',
      metaPairs,
      publicUrl,
      qrPng,
    });

    drawPdfSectionHeading(doc, margin, 'Necesidades solicitadas', maxY);
    drawPdfTable(doc, {
      margin,
      contentWidth,
      maxY,
      columns: [
        { header: 'Producto', width: 197 },
        { header: 'Solicitado', width: 56, align: 'right' },
        { header: 'Recibido', width: 54, align: 'right' },
        { header: 'En curso', width: 52, align: 'right' },
        { header: 'Observ.', width: 50, align: 'right' },
        { header: 'Sin cubrir', width: 56, align: 'right' },
        { header: 'Avance', width: contentWidth - 465, align: 'right' },
      ],
      rows: productRows.map((row) => {
        const unit = cleanUnitLabel(row.name, row.unit);
        const title = unit ? `${row.name} (${unit})` : row.name;
        return [
          row.note
            ? {
                title,
                subtitle: row.note,
                subtitleColor:
                  row.interruptedUnits > 0 || row.observations > 0 ? COLORS.warn : COLORS.muted,
              }
            : { text: title, bold: true },
          row.requested.toLocaleString('es-PE'),
          row.received.toLocaleString('es-PE'),
          row.inProgress.toLocaleString('es-PE'),
          {
            text: row.observations.toLocaleString('es-PE'),
            color: row.observations > 0 ? COLORS.warn : COLORS.ink,
          },
          row.uncovered.toLocaleString('es-PE'),
          `${row.pct}%`,
        ];
      }),
      totalRow:
        productRows.length > 0
          ? [
              { text: 'Total', bold: true },
              { text: totReq.toLocaleString('es-PE'), bold: true },
              { text: totRec.toLocaleString('es-PE'), bold: true },
              { text: totInProg.toLocaleString('es-PE'), bold: true },
              {
                text: totObs.toLocaleString('es-PE'),
                bold: true,
                color: totObs > 0 ? COLORS.warn : COLORS.ink,
              },
              { text: totUncov.toLocaleString('es-PE'), bold: true },
              { text: `${totPct}%`, bold: true },
            ]
          : undefined,
      emptyText: 'Sin productos registrados.',
    });

    const aidRows = [
      ...tracking.dispatches.map((d) => [
        { text: d.code, bold: true },
        d.stateLabel,
        formatLimaDateTime(
          d.confirmedAt ?? d.arrivedAt ?? d.withdrawnAt ?? d.acceptedAt ?? d.committedAt,
          '—',
        ),
        summarizeDispatchLines(d),
      ]),
      ...(tracking.commitments ?? []).map((c) => [
        { text: 'Reserva comprometida', bold: true },
        c.state === 'PREPARADA' ? 'Listo para recoger' : 'Reservado',
        formatLimaDateTime(c.preparedAt ?? c.committedAt, '—'),
        summarizeCommitmentLines(c.lines),
      ]),
    ];

    drawPdfSectionHeading(doc, margin, 'Ayudas y envíos vinculados', maxY);
    drawPdfTable(doc, {
      margin,
      contentWidth,
      maxY,
      columns: [
        { header: 'Código / Tipo', width: 102 },
        { header: 'Estado', width: 112 },
        { header: 'Actualizado', width: 88 },
        { header: 'Productos y resultado', width: contentWidth - 302 },
      ],
      rows: aidRows,
      emptyText: 'Aún no hay ayudas comprometidas ni envíos registrados.',
    });

    drawPdfSectionHeading(doc, margin, 'Historial cronológico', maxY);
    drawPdfLogTimeline(doc, {
      margin,
      contentWidth,
      maxY,
      rows: movements.items.slice(0, PUBLIC_PDF_TRACK_LOG_LIMIT),
      totalRows: movements.total,
      showShipmentCode: true,
    });
  }

  drawPdfPrivacyAndFooters(doc, {
    margin,
    contentWidth,
    maxY,
    footerY,
    leftFooterText: `Alivía · ${canonicalCode} · Emitido ${exportedStamp}`,
    noteText: PRIVACY_NOTE_TRACK,
  });

  doc.end();
  return done;
}

export async function buildPublicTrackExcel(tracking, movements, options) {
  const { default: ExcelJS } = await import('exceljs');
  const exportedAt = options.exportedAt ?? new Date();
  const focusDispatch = tracking.focusedDispatchCode
    ? tracking.dispatches.find((d) => d.code === tracking.focusedDispatchCode)
    : null;
  const canonicalCode = focusDispatch ? focusDispatch.code : tracking.code;
  const publicUrl = buildPublicTrackUrl(options.origin, canonicalCode);
  const qrPng = await generateQrPng(publicUrl);

  const community = tracking.communityName?.trim() || '';
  const district = formatPlaceText(tracking.communeName);
  const territory = formatTerritory(
    tracking.communeName,
    tracking.provinceName,
    tracking.departmentName || tracking.zone,
    Boolean(community),
  );
  const placeTitle = community || `Distrito de ${district}`;
  const exportedStamp = formatLimaDateTime(exportedAt);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Alivía · Logística humanitaria';
  workbook.created = exportedAt;
  workbook.title = focusDispatch
    ? `Alivía · Envío ${canonicalCode}`
    : `Alivía · Solicitud ${canonicalCode}`;
  workbook.subject = `Reporte público de trazabilidad ${canonicalCode}`;

  if (focusDispatch) {
    const sheet = workbook.addWorksheet('Envío', {
      pageSetup: {
        paperSize: 9,
        orientation: 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });
    sheet.columns = [{ width: 28 }, { width: 20 }, { width: 15 }, { width: 17 }, { width: 21 }];
    addExcelQrHeader(sheet, workbook, qrPng, {
      title: `REPORTE PÚBLICO DE ENVÍO · ${canonicalCode}`,
      subtitle: `${placeTitle}${territory ? ` · ${territory}` : ''}`,
      metaRows: [
        ['Envío', focusDispatch.code],
        ['Solicitud vinculada', tracking.code],
        ['Estado', focusDispatch.stateLabel],
        ['Unidades', describeDispatchUnits(focusDispatch)],
        ['Emitido', `${exportedStamp} (hora de Perú)`],
      ],
      publicUrl,
      totalCols: 5,
      qrColIndex: 4,
      qrColOffset: 0.14,
    });

    const stageTitle = sheet.addRow(['ETAPAS DEL ENVÍO']);
    sheet.mergeCells(`A${stageTitle.number}:E${stageTitle.number}`);
    stageTitle.font = { bold: true, size: 11, color: { argb: COLORS.tealArgb } };
    const stageHeader = sheet.addRow(['Etapa', 'Estado', 'Fecha y hora (Perú)', '', '']);
    sheet.mergeCells(`C${stageHeader.number}:E${stageHeader.number}`);
    styleExcelHeaderRow(stageHeader);
    buildDispatchStages(focusDispatch).forEach((stage, idx) => {
      const dateVal = stage.at ? toExcelLimaDate(stage.at) : '—';
      const row = sheet.addRow([safeCell(stage.step), safeCell(stage.status), dateVal, '', '']);
      sheet.mergeCells(`C${row.number}:E${row.number}`);
      if (stage.at) row.getCell(3).numFmt = 'dd/mm/yyyy hh:mm';
      styleExcelDataRow(row, idx);
    });

    sheet.addRow([]);
    const prodTitle = sheet.addRow(['PRODUCTOS ENVIADOS']);
    sheet.mergeCells(`A${prodTitle.number}:E${prodTitle.number}`);
    prodTitle.font = { bold: true, size: 11, color: { argb: COLORS.tealArgb } };

    const isPartial = focusDispatch.receiptState === 'PARCIAL';
    const hasReceiptCols = focusDispatch.lines.some(
      (l) => l.confirmed !== undefined || l.differences !== undefined,
    );
    const headerRow = sheet.addRow([
      'Producto',
      'Unidad',
      'Enviado',
      isPartial ? 'Verificados (parcial)' : 'Confirmado',
      'Con observaciones',
    ]);
    styleExcelHeaderRow(headerRow);

    if (!focusDispatch.lines.length) {
      const empty = sheet.addRow(['Sin productos detallados en este envío.']);
      sheet.mergeCells(`A${empty.number}:E${empty.number}`);
      empty.font = { italic: true, color: { argb: COLORS.mutedArgb } };
    } else {
      focusDispatch.lines.forEach((line, idx) => {
        const row = sheet.addRow([
          safeCell(line.name),
          safeCell(line.unit),
          Number(line.quantity ?? 0),
          hasReceiptCols && line.confirmed !== undefined ? Number(line.confirmed) : '—',
          hasReceiptCols && line.differences !== undefined ? Number(line.differences) : '—',
        ]);
        row.getCell(3).numFmt = '0';
        if (hasReceiptCols && line.confirmed !== undefined) row.getCell(4).numFmt = '0';
        if (hasReceiptCols && line.differences !== undefined) row.getCell(5).numFmt = '0';
        styleExcelDataRow(row, idx);
      });
    }

    sheet.autoFilter = {
      from: `A${headerRow.number}`,
      to: `E${headerRow.number + Math.max(1, focusDispatch.lines.length)}`,
    };
    addExcelPrivacyFooter(sheet, 5, PRIVACY_NOTE_TRACK);
    sheet.headerFooter.oddFooter = `Alivía | ${canonicalCode} | Emitido ${exportedStamp} | Página &P de &N`;
  } else {
    const productRows = computeRequestProductRows(tracking);
    const deliveredAt = computeDeliveredAt(tracking, productRows);
    const totReq = productRows.reduce((s, r) => s + r.requested, 0);
    const totRec = productRows.reduce((s, r) => s + r.received, 0);
    const totObs = productRows.reduce((s, r) => s + r.observations, 0);
    const totPartialVerif = productRows.reduce((s, r) => s + r.partialVerified, 0);

    const unitParts = [
      `${totRec.toLocaleString('es-PE')} recibidas de ${totReq.toLocaleString('es-PE')} solicitadas`,
    ];
    if (totPartialVerif > 0) {
      unitParts.push(`${totPartialVerif.toLocaleString('es-PE')} en verificación`);
    }
    if (totObs > 0) {
      unitParts.push(`${totObs.toLocaleString('es-PE')} con observaciones`);
    }

    // Sheet 1: Resumen + Necesidades
    const summarySheet = workbook.addWorksheet('Resumen', {
      pageSetup: {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });
    summarySheet.columns = [
      { width: 26 },
      { width: 15 },
      { width: 12 },
      { width: 12 },
      { width: 12 },
      { width: 13 },
      { width: 12 },
      { width: 11 },
      { width: 24 },
    ];
    addExcelQrHeader(summarySheet, workbook, qrPng, {
      title: `REPORTE PÚBLICO DE SOLICITUD · ${canonicalCode}`,
      subtitle: `${placeTitle}${territory ? ` · ${territory}` : ''}`,
      metaRows: [
        ['Solicitud', tracking.code],
        ['Estado', formatRequestExportStatus(tracking, productRows)],
        ['Solicitada', formatLimaDateTime(tracking.createdAt)],
        deliveredAt
          ? ['Entregada', formatLimaDateTime(deliveredAt)]
          : ['Última actividad', formatLimaDateTime(tracking.updatedAt)],
        ['Unidades', unitParts.join(' · ')],
        ['Emitido', `${exportedStamp} (hora de Perú)`],
      ],
      publicUrl,
      totalCols: 9,
      qrColIndex: 8,
      qrColOffset: 0.16,
    });

    const headerRow = summarySheet.addRow([
      'Producto',
      'Unidad',
      'Solicitado',
      'Recibido',
      'En curso',
      'Observaciones',
      'Sin cubrir',
      'Avance',
      'Situación',
    ]);
    styleExcelHeaderRow(headerRow);

    const firstDataRow = headerRow.number + 1;
    productRows.forEach((item, idx) => {
      const ratio = item.requested > 0 ? Math.min(1, item.pct / 100) : 0;
      const row = summarySheet.addRow([
        safeCell(item.name),
        safeCell(item.unit),
        item.requested,
        item.received,
        item.inProgress,
        item.observations,
        item.uncovered,
        ratio,
        safeCell(item.note || '—'),
      ]);
      for (const col of [3, 4, 5, 6, 7]) row.getCell(col).numFmt = '0';
      row.getCell(8).numFmt = '0%';
      styleExcelDataRow(row, idx);
    });

    if (productRows.length > 0) {
      const lastDataRow = headerRow.number + productRows.length;
      const totRatio = totReq > 0 ? Math.min(1, Math.floor((totRec / totReq) * 100) / 100) : 0;
      const totalRow = summarySheet.addRow([
        'Total',
        '',
        { formula: `SUM(C${firstDataRow}:C${lastDataRow})`, result: totReq },
        { formula: `SUM(D${firstDataRow}:D${lastDataRow})`, result: totRec },
        {
          formula: `SUM(E${firstDataRow}:E${lastDataRow})`,
          result: productRows.reduce((s, r) => s + r.inProgress, 0),
        },
        { formula: `SUM(F${firstDataRow}:F${lastDataRow})`, result: totObs },
        {
          formula: `SUM(G${firstDataRow}:G${lastDataRow})`,
          result: productRows.reduce((s, r) => s + r.uncovered, 0),
        },
        totRatio,
        '',
      ]);
      for (const col of [3, 4, 5, 6, 7]) totalRow.getCell(col).numFmt = '0';
      totalRow.getCell(8).numFmt = '0%';
      styleExcelTotalRow(totalRow);
    }

    summarySheet.views = [{ state: 'frozen', ySplit: headerRow.number }];
    summarySheet.autoFilter = {
      from: `A${headerRow.number}`,
      to: `I${headerRow.number + Math.max(1, productRows.length)}`,
    };
    addExcelPrivacyFooter(summarySheet, 9, PRIVACY_NOTE_TRACK);
    summarySheet.headerFooter.oddFooter = `Alivía | ${canonicalCode} | Emitido ${exportedStamp} | Página &P de &N`;

    // Sheet 2: Ayudas y envíos
    const aidsSheet = workbook.addWorksheet('Ayudas', {
      pageSetup: {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });
    aidsSheet.columns = [
      { width: 20 },
      { width: 24 },
      { width: 18 },
      { width: 18 },
      { width: 18 },
      { width: 18 },
      { width: 48 },
    ];
    const aidsTitle = aidsSheet.addRow([`AYUDAS Y ENVÍOS · ${canonicalCode}`]);
    aidsSheet.mergeCells(`A${aidsTitle.number}:G${aidsTitle.number}`);
    aidsTitle.font = { bold: true, size: 13, color: { argb: COLORS.tealArgb } };
    aidsTitle.height = 24;
    const aidsSub = aidsSheet.addRow([`Emitido: ${exportedStamp} (hora de Perú)`]);
    aidsSheet.mergeCells(`A${aidsSub.number}:G${aidsSub.number}`);
    aidsSub.font = { size: 9.5, color: { argb: COLORS.mutedArgb } };
    aidsSheet.addRow([]);

    const aidsHeader = aidsSheet.addRow([
      'Código / Tipo',
      'Estado',
      'Comprometido',
      'Retiro',
      'Llegada',
      'Confirmado',
      'Productos y resultado',
    ]);
    styleExcelHeaderRow(aidsHeader);

    const aidsEntries = [
      ...tracking.dispatches.map((d) => {
        const isClosed = !d.confirmedAt && CLOSED_WITHOUT_RECEIPT.has(d.state);
        return [
          safeCell(d.code),
          safeCell(d.stateLabel),
          d.committedAt ? toExcelLimaDate(d.committedAt) : '—',
          d.withdrawnAt ? toExcelLimaDate(d.withdrawnAt) : isClosed ? 'No aplica' : '—',
          d.arrivedAt ? toExcelLimaDate(d.arrivedAt) : isClosed ? 'No aplica' : '—',
          d.confirmedAt ? toExcelLimaDate(d.confirmedAt) : isClosed ? 'No aplica' : '—',
          safeCell(summarizeDispatchLines(d)),
        ];
      }),
      ...(tracking.commitments ?? []).map((c) => [
        'Reserva comprometida',
        c.state === 'PREPARADA' ? 'Listo para recoger' : 'Reservado',
        c.committedAt ? toExcelLimaDate(c.committedAt) : '—',
        '—',
        '—',
        '—',
        safeCell(summarizeCommitmentLines(c.lines)),
      ]),
    ];

    if (!aidsEntries.length) {
      const empty = aidsSheet.addRow(['Aún no hay ayudas comprometidas ni envíos registrados.']);
      aidsSheet.mergeCells(`A${empty.number}:G${empty.number}`);
      empty.font = { italic: true, color: { argb: COLORS.mutedArgb } };
    } else {
      aidsEntries.forEach((entry, idx) => {
        const row = aidsSheet.addRow(entry);
        for (const col of [3, 4, 5, 6]) {
          if (entry[col - 1] instanceof Date) row.getCell(col).numFmt = 'dd/mm/yyyy hh:mm';
        }
        styleExcelDataRow(row, idx);
      });
    }
    aidsSheet.views = [{ state: 'frozen', ySplit: aidsHeader.number }];
    aidsSheet.autoFilter = {
      from: `A${aidsHeader.number}`,
      to: `G${aidsHeader.number + Math.max(1, aidsEntries.length)}`,
    };
    addExcelPrivacyFooter(aidsSheet, 7, PRIVACY_NOTE_TRACK);
    aidsSheet.headerFooter.oddFooter = `Alivía | ${canonicalCode} | Ayudas | Página &P de &N`;
  }

  // Final Sheet: Historial cronológico / Bitácora
  const logSheetName = focusDispatch ? 'Bitácora' : 'Historial';
  const logSheetHeading = focusDispatch
    ? `BITÁCORA DEL ENVÍO · ${canonicalCode}`
    : `HISTORIAL CRONOLÓGICO · ${canonicalCode}`;
  const logSheet = workbook.addWorksheet(logSheetName, {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  logSheet.columns = [
    { width: 19 },
    { width: 13 },
    { width: 22 },
    { width: 17 },
    { width: 26 },
    { width: 15 },
    { width: 11 },
    { width: 11 },
    { width: 15 },
    { width: 32 },
  ];
  const logTitle = logSheet.addRow([logSheetHeading]);
  logSheet.mergeCells(`A${logTitle.number}:J${logTitle.number}`);
  logTitle.font = { bold: true, size: 13, color: { argb: COLORS.tealArgb } };
  logTitle.height = 24;
  const logSub = logSheet.addRow([
    `Emitido: ${exportedStamp} (hora de Perú) · Registros: ${movements.total.toLocaleString('es-PE')}`,
  ]);
  logSheet.mergeCells(`A${logSub.number}:J${logSub.number}`);
  logSub.font = { size: 9.5, color: { argb: COLORS.mutedArgb } };
  logSheet.addRow([]);

  const logHeader = logSheet.addRow([
    'Fecha y hora (Perú)',
    'Categoría',
    'Movimiento',
    'Código',
    'Producto',
    'Unidad',
    'Cantidad',
    'Esperado',
    'Con observaciones',
    'Resumen',
  ]);
  styleExcelHeaderRow(logHeader);

  if (!movements.items.length) {
    const empty = logSheet.addRow(['Sin movimientos públicos registrados aún.']);
    logSheet.mergeCells(`A${empty.number}:J${empty.number}`);
    empty.font = { italic: true, color: { argb: COLORS.mutedArgb } };
  } else {
    movements.items.forEach((item, idx) => {
      const expected =
        item.expectedQuantity !== null && item.expectedQuantity !== undefined
          ? Number(item.expectedQuantity)
          : null;
      const obsVal = isReceiptLedgerEvent(item.type) ? Number(item.observations ?? 0) : null;
      const row = logSheet.addRow([
        toExcelLimaDate(item.at),
        safeCell(item.categoryLabel),
        safeCell(item.actionLabel),
        safeCell(item.code ?? ''),
        safeCell(item.productName ?? ''),
        safeCell(item.productUnit ?? ''),
        Number(item.quantity ?? item.units ?? 0),
        expected,
        obsVal,
        safeCell(formatLedgerActionSummary(item)),
      ]);
      row.getCell(1).numFmt = 'dd/mm/yyyy hh:mm';
      row.getCell(7).numFmt = '0';
      if (expected !== null) row.getCell(8).numFmt = '0';
      if (obsVal !== null) row.getCell(9).numFmt = '0';
      styleExcelDataRow(row, idx);
    });
  }

  logSheet.views = [{ state: 'frozen', ySplit: logHeader.number }];
  logSheet.autoFilter = {
    from: `A${logHeader.number}`,
    to: `J${logHeader.number + Math.max(1, movements.items.length)}`,
  };
  addExcelPrivacyFooter(logSheet, 10, PRIVACY_NOTE_MOVEMENTS);
  logSheet.headerFooter.oddFooter = `Alivía | ${canonicalCode} | ${logSheetName} | Página &P de &N`;

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

// ============================================================================
// 2. Public Movements Exports (/movimientos)
// ============================================================================

export async function buildPublicMovementsExcel(rows, options) {
  const { default: ExcelJS } = await import('exceljs');
  const exportedAt = options.exportedAt ?? new Date();
  const filters = options.filters ?? {};
  const publicUrl = buildPublicMovementsUrl(options.origin, filters);
  const qrPng = await generateQrPng(publicUrl);
  const exportedStamp = formatLimaDateTime(exportedAt);
  const periodLabel = resolveMovementsPeriod(rows, filters, exportedAt);
  const activeFiltersLabel = describeActiveMovementsFilters(filters);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Alivía · Logística humanitaria';
  workbook.created = exportedAt;
  workbook.title = `Alivía · Registro público de movimientos (${periodLabel})`;
  workbook.subject = activeFiltersLabel || `Periodo ${periodLabel}`;

  const sheet = workbook.addWorksheet('Movimientos', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  sheet.columns = [
    { width: 19 }, // 1. Fecha y hora (Perú)
    { width: 13 }, // 2. Categoría
    { width: 22 }, // 3. Movimiento
    { width: 24 }, // 4. Comunidad
    { width: 18 }, // 5. Distrito
    { width: 16 }, // 6. Provincia
    { width: 16 }, // 7. Departamento
    { width: 24 }, // 8. Producto
    { width: 15 }, // 9. Unidad
    { width: 11 }, // 10. Cantidad
    { width: 11 }, // 11. Esperado
    { width: 15 }, // 12. Con observaciones
    { width: 14 }, // 13. Tipo de código
    { width: 16 }, // 14. Código
    { width: 16 }, // 15. Solicitud
    { width: 28 }, // 16. Resumen
  ];

  addExcelQrHeader(sheet, workbook, qrPng, {
    title: 'REGISTRO PÚBLICO DE MOVIMIENTOS · ALIVÍA',
    subtitle: activeFiltersLabel || null,
    metaRows: [
      ['Periodo', periodLabel],
      ['Movimientos', rows.length, '#,##0'],
      ['Emitido', `${exportedStamp} (hora de Perú)`],
    ],
    publicUrl,
    totalCols: 16,
    qrColIndex: 15,
    qrColOffset: 0.18,
  });

  const headerRow = sheet.addRow([
    'Fecha y hora (Perú)',
    'Categoría',
    'Movimiento',
    'Comunidad',
    'Distrito',
    'Provincia',
    'Departamento',
    'Producto',
    'Unidad',
    'Cantidad',
    'Esperado',
    'Con observaciones',
    'Tipo de código',
    'Código',
    'Solicitud',
    'Resumen',
  ]);
  styleExcelHeaderRow(headerRow);

  if (!rows.length) {
    const empty = sheet.addRow(['Sin movimientos públicos registrados en este periodo o filtro.']);
    sheet.mergeCells(`A${empty.number}:P${empty.number}`);
    empty.font = { italic: true, color: { argb: COLORS.mutedArgb } };
  } else {
    rows.forEach((item, idx) => {
      const expected =
        item.expectedQuantity !== null && item.expectedQuantity !== undefined
          ? Number(item.expectedQuantity)
          : null;
      const obsVal = isReceiptLedgerEvent(item.type) ? Number(item.observations ?? 0) : null;
      const row = sheet.addRow([
        toExcelLimaDate(item.at),
        safeCell(item.categoryLabel),
        safeCell(item.actionLabel),
        safeCell(item.communityName ?? ''),
        safeCell(formatPlaceText(item.communeName)),
        safeCell(formatPlaceText(item.provinceName)),
        safeCell(formatPlaceText(item.departmentName)),
        safeCell(item.productName ?? ''),
        safeCell(item.productUnit ?? ''),
        Number(item.quantity ?? item.units ?? 0),
        expected,
        obsVal,
        codeKindLabel(item.code),
        safeCell(item.code ?? ''),
        safeCell(item.trackCode ?? ''),
        safeCell(formatLedgerActionSummary(item)),
      ]);
      row.getCell(1).numFmt = 'dd/mm/yyyy hh:mm';
      row.getCell(10).numFmt = '0';
      if (expected !== null) row.getCell(11).numFmt = '0';
      if (obsVal !== null) row.getCell(12).numFmt = '0';
      styleExcelDataRow(row, idx);
    });
  }

  sheet.views = [{ state: 'frozen', ySplit: headerRow.number }];
  sheet.autoFilter = {
    from: `A${headerRow.number}`,
    to: `P${headerRow.number + Math.max(1, rows.length)}`,
  };
  sheet.pageSetup.printTitlesRow = `${headerRow.number}:${headerRow.number}`;
  addExcelPrivacyFooter(sheet, 16, PRIVACY_NOTE_MOVEMENTS);
  sheet.headerFooter.oddFooter = `Alivía | Movimientos públicos | Emitido ${exportedStamp} | Página &P de &N`;

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export async function buildPublicMovementsPdf(rows, options) {
  const { default: PDFDocument } = await import('pdfkit');
  const exportedAt = options.exportedAt ?? new Date();
  const filters = options.filters ?? {};
  const publicUrl = buildPublicMovementsUrl(options.origin, filters);
  const qrPng = await generateQrPng(publicUrl);
  const exportedStamp = formatLimaDateTime(exportedAt);
  const periodLabel = resolveMovementsPeriod(rows, filters, exportedAt);
  const activeFiltersLabel = describeActiveMovementsFilters(filters);

  const margin = 36;
  const pageWidth = 841.89;
  const contentWidth = pageWidth - margin * 2;
  const footerY = 568;
  const maxY = 544;

  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin,
    bufferPages: true,
    info: {
      Title: `Alivía · Registro público de movimientos (${periodLabel})`,
      Author: 'Alivía · Logística humanitaria',
      Subject: activeFiltersLabel || `Periodo ${periodLabel}`,
    },
  });

  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  drawPdfQrHeader(doc, {
    margin,
    contentWidth,
    kicker: 'ALIVÍA · REGISTRO PÚBLICO DE MOVIMIENTOS',
    title: 'Registro público de movimientos',
    subtitle: activeFiltersLabel || null,
    metaPairs: [
      ['Periodo', periodLabel],
      ['Movimientos', rows.length.toLocaleString('es-PE')],
      ['Emitido', `${exportedStamp} (hora de Perú)`],
    ],
    publicUrl,
    qrPng,
  });

  drawPdfTable(doc, {
    margin,
    contentWidth,
    maxY,
    columns: [
      { header: 'Fecha y hora', width: 88, fontSize: 7.9 },
      { header: 'Movimiento', width: 132, fontSize: 8.1 },
      { header: 'Comunidad y zona', width: 184, fontSize: 8.1 },
      { header: 'Producto y resumen', width: 256, fontSize: 8.1 },
      { header: 'Código', width: contentWidth - 660, fontSize: 7.9 },
    ],
    rows: rows.map((item) => {
      const community = item.communityName?.trim() || '';
      const area = formatTerritory(
        item.communeName,
        item.provinceName,
        item.departmentName,
        Boolean(community),
      );
      const placeCell = community
        ? { title: community, subtitle: area || null }
        : { title: `Distrito de ${formatPlaceText(item.communeName)}`, subtitle: area || null };
      const cleanUnit = cleanUnitLabel(item.productName, item.productUnit);
      const productTitle = item.productName
        ? `${item.productName}${cleanUnit ? ` (${cleanUnit})` : ''}`
        : item.actionLabel;
      const summary = formatLedgerActionSummary(item);
      const isAlertDetail = Number(item.observations ?? 0) > 0 || item.category === 'incidencias';
      const codeKind = codeKindLabel(item.code);
      const codeTitle = item.code ? `${codeKind ? `${codeKind} ` : ''}${item.code}` : '—';
      const codeSubtitle =
        item.code && item.trackCode && item.code !== item.trackCode
          ? `Sol. ${item.trackCode}`
          : null;

      return [
        formatLimaDateTime(item.at),
        {
          title: item.actionLabel,
          subtitle: item.categoryLabel,
          titleColor: item.category === 'incidencias' ? COLORS.warn : COLORS.ink,
        },
        placeCell,
        item.productName
          ? {
              title: productTitle,
              subtitle: summary,
              subtitleColor: isAlertDetail ? COLORS.warn : COLORS.muted,
            }
          : { text: summary, color: isAlertDetail ? COLORS.warn : COLORS.ink },
        codeSubtitle ? { title: codeTitle, subtitle: codeSubtitle } : codeTitle,
      ];
    }),
    emptyText: 'Sin movimientos públicos registrados en este periodo o filtro.',
  });

  drawPdfPrivacyAndFooters(doc, {
    margin,
    contentWidth,
    maxY,
    footerY,
    leftFooterText: `Alivía · Registro público de movimientos · Emitido ${exportedStamp}`,
    noteText: PRIVACY_NOTE_MOVEMENTS,
  });

  doc.end();
  return done;
}
