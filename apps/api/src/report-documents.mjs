import { deliveryPlace } from './delivery-place.mjs';
import { formatDocumentDate } from './document-date.mjs';

const date = (value) => (value ? formatDocumentDate(value) : 'Sin registro');
const name = (items, id) => items.find((item) => item.id === id)?.name ?? id;
const zone = (d, id) => d.communes.find((c) => c.id === id)?.zone ?? id;
const product = (d, id) => d.products.find((p) => p.id === id);
const labels = {
  AUTORIZADO: 'Por retirar',
  EN_TRANSITO: 'En traslado',
  LLEGADA_REGISTRADA: 'Llegada registrada',
  RECIBIDA: 'Recibida conforme',
  CON_INCIDENCIA: 'Con incidencia',
  CONFORME: 'Conforme',
  CON_OBSERVACIONES: 'Con observaciones',
  PRESENTADA: 'Presentada',
  PARCIAL: 'Atención parcial',
  ATENDIDA: 'Atendida',
  EN_ATENCION: 'En atención',
};
const state = (value) => labels[value] ?? value;
const dispatchState = (dispatch, receipts) =>
  state(receipts.find((r) => r.dispatchId === dispatch.id)?.state ?? dispatch.state);
const context = (d) =>
  d.trainingWorkspace
    ? 'SIMULACRO - datos de ensayo'
    : d.presentationYear
      ? 'Emergencia Piura 2017'
      : 'Registro operativo';

async function pdfReport(d, title, code, contents) {
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 46, left: 46, right: 46, bottom: 72 },
    bufferPages: true,
    info: { Title: `${title} ${code}`, Author: 'Alivía · Logística humanitaria' },
  });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const result = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const width = 503;
  function ensure(height) {
    if (doc.y + height > doc.page.height - 72) doc.addPage();
  }
  function text(value, muted = false) {
    doc.x = 46;
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor(muted ? '#526772' : '#183540')
      .text(String(value), { width });
    doc.moveDown(0.5);
  }
  function heading(value) {
    ensure(64);
    doc.x = 46;
    doc.moveDown(0.5);
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#087F9C').text(value, { width });
    doc.moveDown(0.5);
  }
  function meta(entries) {
    for (const [key, value] of entries) text(`${key}: ${value ?? 'Sin registro'}`);
  }
  function table(headers, rows, widths) {
    const sizes = widths ?? headers.map(() => width / headers.length);
    function header() {
      ensure(55);
      const y = doc.y;
      let x = 46;
      doc.font('Helvetica-Bold').fontSize(8);
      const height = Math.max(
        28,
        ...headers.map((h, i) => doc.heightOfString(h, { width: sizes[i] - 12 }) + 16),
      );
      doc.rect(46, y, width, height).fill('#087F9C');
      headers.forEach((h, i) => {
        doc.fillColor('#FFFFFF').text(h, x + 6, y + 8, { width: sizes[i] - 12 });
        x += sizes[i];
      });
      doc.x = 46;
      doc.y = y + height;
    }
    header();
    rows.forEach((values, rowIndex) => {
      doc.font('Helvetica').fontSize(9);
      const height = Math.max(
        27,
        ...values.map(
          (v, i) => doc.heightOfString(String(v ?? '—'), { width: sizes[i] - 12 }) + 16,
        ),
      );
      if (doc.y + height > doc.page.height - 72) {
        doc.addPage();
        header();
      }
      const y = doc.y;
      let x = 46;
      if (rowIndex % 2 === 0) doc.rect(46, y, width, height).fill('#F0F7F9');
      values.forEach((v, i) => {
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor('#183540')
          .text(String(v ?? '—'), x + 6, y + 8, { width: sizes[i] - 12 });
        x += sizes[i];
      });
      doc.x = 46;
      doc.y = y + height;
    });
    doc.moveDown();
  }
  doc.font('Helvetica-Bold').fontSize(21).fillColor('#087F9C').text(title);
  doc.moveDown(0.3);
  text(`Alivía · Logística humanitaria | ${context(d)}`, true);
  meta([
    ['Reporte', code],
    ['Exportado', date(d.presentationNow ?? new Date().toISOString())],
  ]);
  contents({ heading, text, meta, table });
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 30;
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#526772')
      .text(
        `${d.trainingWorkspace ? 'SIMULACRO · ' : ''}${code} · ${i + 1}/${pages.count}`,
        46,
        775,
        { width, lineBreak: false },
      );
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return result;
}

function requestContents(d, request, out) {
  out.meta([
    ['Comunidad', zone(d, request.communeId)],
    [
      'Emergencia',
      request.emergencyId == null
        ? 'Sin emergencia asociada'
        : name(d.emergencies, request.emergencyId),
    ],
    ['Registrada', date(request.createdAt)],
    ['Estado', state(request.state)],
    ['Población afectada declarada', request.population ?? 'Por confirmar'],
    ['Prioridad', request.priority],
  ]);
  out.text(`Situación: ${request.situation}`);
  if (request.justification) out.text(`Detalle adicional: ${request.justification}`);
  if (request.priorityAssessment)
    out.text(
      `Prioridad de atención estimada: ${request.priorityAssessment.reasons.join(' ')} Clasificación orientativa.`,
      true,
    );
  out.table(
    [
      'Producto / unidad',
      'Solicitado',
      'Aprobado',
      'Retirado',
      'Conforme',
      'Sin asignar',
      'No satisfecho',
    ],
    request.balance.map((b) => [
      `${product(d, b.productId).name}\n${product(d, b.productId).unit}`,
      b.requested,
      b.approved,
      b.withdrawn,
      b.received,
      b.unassigned,
      b.unsatisfied,
    ]),
    [143, 60, 60, 60, 60, 60, 60],
  );
}
function receiptContents(d, receipt, dispatch, out) {
  out.meta([
    ['Despacho', dispatch.code],
    ['Comunidad', zone(d, receipt.communeId)],
    ['Brigada', name(d.brigades, dispatch.brigadeId)],
    ['ONG', name(d.ngos, dispatch.ngoId)],
    ['Confirmada', date(receipt.confirmedAt)],
    ['Responsable', receipt.confirmedBy],
    ['Resultado', state(receipt.state)],
  ]);
  out.table(
    ['Producto / unidad', 'Enviado', 'Conforme', 'Faltante', 'Dañado', 'Equivocado'],
    receipt.lines.map((l) => [
      `${product(d, l.productId).name}\n${product(d, l.productId).unit}`,
      dispatch.lines.find((x) => x.productId === l.productId)?.quantity ?? 'Sin registro',
      l.conforming,
      l.missing,
      l.damaged,
      l.wrong,
    ]),
    [183, 64, 64, 64, 64, 64],
  );
  for (const l of receipt.lines)
    if (l.excludedBeforeReceipt)
      out.text(
        `${product(d, l.productId).name}: ${l.excludedBeforeReceipt} ${product(d, l.productId).unit} fuera del conteo de recepción por devolución o pérdida conciliada previamente.`,
      );
  for (const l of receipt.lines)
    if (l.reason) out.text(`${product(d, l.productId).name} · Motivo: ${l.reason}`);
  if (receipt.observation) out.text(`Observación: ${receipt.observation}`);
  if (receipt.evidenceName) out.text(`Evidencia registrada: ${receipt.evidenceName}`);
}
export function communityReport(d, request) {
  return pdfReport(d, 'Reporte de comunidad', request.code, (out) => {
    requestContents(d, request, out);
    const commune = d.communes.find((c) => c.id === request.communeId),
      destination = deliveryPlace(d, request);
    out.heading('Referencia territorial');
    out.text(
      `${destination.name} · ${destination.reference}: ${destination.position.join(', ')} (WGS84)`,
    );
    out.text(destination.source, true);
    out.text(
      commune.boundary
        ? `Límite distrital OSM: ${commune.boundary.source}. No acredita el perímetro de afectación.`
        : 'Sin límite propio verificable; se conserva únicamente la referencia puntual.',
    );
    out.text(
      'Perímetro de afectación no verificado. Consulta la evaluación territorial para determinar el riesgo.',
      true,
    );
    out.heading('Despachos relacionados');
    const dispatches = d.dispatches.filter((x) => x.requestId === request.id);
    if (!dispatches.length) out.text('Sin despachos autorizados.');
    else
      out.table(
        ['Despacho', 'Brigada', 'Estado', 'Recorrido actual'],
        dispatches.map((x) => [
          x.code,
          name(d.brigades, x.brigadeId),
          dispatchState(x, d.receipts),
          x.route?.available ? `${(x.route.distance / 1000).toFixed(1)} km` : 'No disponible',
        ]),
        [93, 160, 140, 110],
      );
    for (const r of d.receipts.filter((r) => r.requestId === request.id)) {
      out.heading(`Recepción de ${d.dispatches.find((x) => x.id === r.dispatchId).code}`);
      receiptContents(
        d,
        r,
        d.dispatches.find((x) => x.id === r.dispatchId),
        out,
      );
    }
  });
}
export function receiptReport(d, receipt) {
  const dispatch = d.dispatches.find((x) => x.id === receipt.dispatchId);
  return pdfReport(d, 'Reporte de recepción', dispatch.code, (out) =>
    receiptContents(d, receipt, dispatch, out),
  );
}
export function routeReport(d, dispatch) {
  const request = d.requests.find((r) => r.id === dispatch.requestId),
    destination = deliveryPlace(d, dispatch),
    route = dispatch.route;
  return pdfReport(d, 'Reporte de ruta de brigada', dispatch.code, (out) => {
    out.meta([
      ['Solicitud', request.code],
      [
        'Emergencia',
        request.emergencyId == null
          ? 'Sin emergencia asociada'
          : name(d.emergencies, request.emergencyId),
      ],
      ['Brigada', name(d.brigades, dispatch.brigadeId)],
      ['ONG', name(d.ngos, dispatch.ngoId)],
      ['Estado', dispatchState(dispatch, d.receipts)],
      ['Autorizada', date(dispatch.createdAt)],
      ['Retiro físico', date(dispatch.withdrawnAt)],
      ['Llegada registrada', date(dispatch.arrivedAt)],
    ]);
    out.heading('Recorrido terrestre');
    if (dispatch.routeVerification)
      out.meta([
        [
          'Verificación de brigada',
          dispatch.routeVerification.available ? 'Reportada transitable' : 'Reportada bloqueada',
        ],
        ['Fuente de comprobación', dispatch.routeVerification.source],
        ['Verificada', date(dispatch.routeVerification.at)],
      ]);
    out.meta([
      ['Origen de referencia', dispatch.routeOrigin?.reference],
      ['Coordenadas de origen (latitud, longitud)', dispatch.routeOrigin?.position.join(', ')],
      ['Destino', destination.name],
      ['Referencia de destino', destination.reference],
      ['Coordenadas de destino (latitud, longitud)', destination.position.join(', ')],
      [
        'Trazado de referencia',
        route?.available
          ? 'Disponible en catálogo; no certifica transitabilidad'
          : 'Sin trazado precalculado',
      ],
      [
        'Distancia del recorrido',
        route?.available ? `${(route.distance / 1000).toFixed(1)} km` : 'Sin recorrido',
      ],
      ['Fuente vial', route?.source],
      ['Captura cartográfica', date(route?.capturedAt)],
      ['Vértices del recorrido', route?.points.length ?? 0],
    ]);
    if (dispatch.routeOrigin?.source) out.text(`Origen: ${dispatch.routeOrigin.source}`, true);
    out.text(`Destino: ${destination.source}`, true);
    out.text(
      'Ruta de referencia para el traslado; confirma las condiciones viales antes de salir.',
      true,
    );
    if (route?.scenario) {
      out.meta([
        [
          'Recorrido seleccionado',
          route.available
            ? route.kind === 'alternative'
              ? 'Alternativa'
              : 'Normal de referencia'
            : 'Sin alternativa disponible',
        ],
        ['Normal de referencia', `${(route.scenario.normal.distance / 1000).toFixed(1)} km`],
        [
          'Alternativa de referencia',
          route.scenario.alternative
            ? `${(route.scenario.alternative.distance / 1000).toFixed(1)} km`
            : 'No disponible',
        ],
      ]);
      for (const closure of route.scenario.closures)
        out.text(`${closure.name}: ${closure.reason} ${closure.note}`, true);
      if (route.roadNames?.length) out.text(`Vías: ${route.roadNames.join(' > ')}`);
    }
    out.heading('Productos autorizados');
    out.table(
      ['Producto', 'Unidad', 'Cantidad'],
      dispatch.lines.map((l) => [
        product(d, l.productId).name,
        product(d, l.productId).unit,
        l.quantity,
      ]),
      [263, 120, 120],
    );
    const receipt = d.receipts.find((r) => r.dispatchId === dispatch.id);
    if (receipt) {
      out.heading('Recepción confirmada');
      receiptContents(d, receipt, dispatch, out);
    }
  });
}
export function finalReport(d, report) {
  d = { ...d, ...report.catalogs };
  return pdfReport(
    d,
    report.emergency.simulation ? 'Informe final de simulacro' : 'Informe final de emergencia',
    report.code,
    (out) => {
      out.meta([
        ['Emergencia', report.emergency.name],
        ['Estado', 'Finalizada'],
        ['Corte congelado', date(report.publishedAt)],
        ['Comunidades participantes', new Set(report.requests.map((r) => r.communeId)).size],
        ['Solicitudes', report.requests.length],
        ['Recepciones confirmadas', report.receipts.length],
      ]);
      out.text(
        'Este documento usa exclusivamente las operaciones y saldos archivados al publicar el informe. No incorpora operaciones posteriores.',
        true,
      );
      for (const r of report.requests) {
        out.heading(`Comunidad · ${r.code}`);
        requestContents(d, r, out);
      }
      out.heading('Rutas y despachos al corte');
      if (!report.dispatches.length) out.text('Sin despachos en este corte.');
      else
        out.table(
          ['Despacho / destino', 'Brigada', 'Estado al corte', 'Recorrido archivado'],
          report.dispatches.map((x) => [
            x.code + '\n' + zone(d, x.communeId),
            name(d.brigades, x.brigadeId),
            dispatchState(x, report.receipts),
            x.route
              ? x.route.available
                ? `${(x.route.distance / 1000).toFixed(1)} km`
                : 'No disponible'
              : 'Sin recorrido archivado',
          ]),
          [153, 140, 100, 110],
        );
      for (const r of report.receipts) {
        out.heading('Recepción');
        receiptContents(
          d,
          r,
          report.dispatches.find((x) => x.id === r.dispatchId),
          out,
        );
      }
      out.heading('Trazabilidad del corte');
      for (const event of report.audit) {
        out.text(`${date(event.at)} · ${event.type} · ${event.actor}`);
        if (typeof event.detail === 'object') {
          if (event.detail.reason) out.text(`Motivo: ${event.detail.reason}`);
          if (event.detail.lines)
            out.text(
              event.detail.lines
                .map(
                  (l) =>
                    `${product(d, l.productId)?.name ?? l.productId}: ${l.conforming ?? l.quantity} ${product(d, l.productId)?.unit ?? ''}`,
                )
                .join('; '),
            );
        } else if (event.detail) out.text(event.detail);
      }
    },
  );
}

export async function routesWorkbook(d, dispatches) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Alivía · Logística humanitaria';
  workbook.created = new Date();
  workbook.subject = 'Rutas consolidadas de brigadas';
  function sheet(name, headers, widths) {
    const ws = workbook.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 4 }],
      pageSetup: {
        paperSize: 9,
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });
    ws.columns = headers.map((_, i) => ({ width: widths?.[i] ?? 24 }));
    ws.addRow([`Alivía · ${name}`]);
    ws.addRow([context(d)]);
    ws.addRow([`Exportado: ${date(d.presentationNow ?? workbook.created.toISOString())}`]);
    ws.getRow(1).font = { size: 16, bold: true, color: { argb: 'FF087F9C' } };
    ws.getRow(1).height = 30;
    const h = ws.addRow(headers);
    h.height = 32;
    h.eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF087F9C' } };
      c.alignment = { wrapText: true, vertical: 'middle' };
    });
    ws.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: 4 + Math.max(1, dispatches.length), column: headers.length },
    };
    ws.pageSetup.printTitlesRow = '4:4';
    return ws;
  }
  const routes = sheet(
    'Rutas',
    [
      'Despacho',
      'Solicitud',
      'Emergencia',
      'Brigada',
      'ONG',
      'Origen de referencia',
      'Origen latitud',
      'Origen longitud',
      'Comunidad destino',
      'Destino latitud',
      'Destino longitud',
      'Estado del traslado',
      'Recorrido disponible',
      'Distancia km',
      'Autorizado (Lima)',
      'Retiro (Lima)',
      'Llegada (Lima)',
      'Recepción',
      'Recepción (Lima)',
      'Fuente vial',
      'Captura vial UTC',
      'Vértices',
      'Tramos',
      'Nodo inicial',
      'Nodo final',
    ],
    [
      18, 18, 36, 36, 36, 26, 20, 20, 26, 20, 20, 26, 24, 18, 30, 30, 30, 26, 30, 35, 30, 16, 16,
      24, 24,
    ],
  );
  const products = sheet('Productos', [
    'Despacho',
    'Producto',
    'Unidad',
    'Cantidad del despacho (retirada si hubo retiro)',
    'Recibido conforme',
    'Faltante',
    'Dañado',
    'Equivocado',
    'Motivo',
  ]);
  const vertices = sheet(
    'Vertices',
    ['Despacho', 'Secuencia', 'Latitud WGS84', 'Longitud WGS84'],
    [22, 20, 24, 24],
  );
  const segments = sheet(
    'Tramos',
    ['Despacho', 'Secuencia', 'Identificador del arco vial'],
    [22, 20, 38],
  );
  const sources = sheet('Fuentes', ['Despacho', 'Tipo', 'Referencia / fuente'], [22, 32, 100]);
  const scenarios = sheet(
    'Recorridos',
    [
      'Despacho',
      'Recorrido',
      'Distancia km',
      'Secuencia',
      'Latitud WGS84',
      'Longitud WGS84',
      'Condición / alcance',
    ],
    [20, 25, 18, 16, 22, 22, 70],
  );
  for (const x of dispatches) {
    const request = d.requests.find((r) => r.id === x.requestId),
      c = deliveryPlace(d, x),
      route = x.route,
      receipt = d.receipts.find((r) => r.dispatchId === x.id);
    routes.addRow([
      x.code,
      request.code,
      request.emergencyId == null
        ? 'Sin emergencia asociada'
        : name(d.emergencies, request.emergencyId),
      name(d.brigades, x.brigadeId),
      name(d.ngos, x.ngoId),
      x.routeOrigin?.reference ?? 'Sin referencia',
      ...(x.routeOrigin?.position ?? [null, null]),
      c.name,
      ...c.position,
      state(x.state),
      route?.available ? 'Sí' : 'No',
      route?.available ? route.distance / 1000 : null,
      date(x.createdAt),
      date(x.withdrawnAt),
      date(x.arrivedAt),
      receipt ? state(receipt.state) : 'Pendiente',
      receipt ? date(receipt.confirmedAt) : 'Sin registro',
      route?.source ?? '',
      route?.capturedAt ?? '',
      route?.points.length ?? 0,
      route?.edgeIds?.length ?? 0,
      route?.nodeIds[0] ?? '',
      route?.nodeIds.at(-1) ?? '',
    ]);
    for (const l of x.lines) {
      const r = receipt?.lines.find((r) => r.productId === l.productId);
      products.addRow([
        x.code,
        product(d, l.productId).name,
        product(d, l.productId).unit,
        l.quantity,
        r?.conforming ?? null,
        r?.missing ?? null,
        r?.damaged ?? null,
        r?.wrong ?? null,
        r?.reason ?? '',
      ]);
    }
    route?.points.forEach(([lat, lng], i) => vertices.addRow([x.code, i + 1, lat, lng]));
    route?.edgeIds?.forEach((id, i) => segments.addRow([x.code, i + 1, id]));
    sources.addRow([x.code, 'Origen geográfico OSM', x.routeOrigin?.source ?? 'Sin referencia']);
    sources.addRow([x.code, 'Destino / fuente declarada', c.source]);
    sources.addRow([
      x.code,
      'Límite territorial OSM',
      c.boundary?.source ?? 'Sin límite propio verificable',
    ]);
    if (x.routeOrigin?.operationalSource)
      sources.addRow([
        x.code,
        'Uso documentado de sede',
        `${x.routeOrigin.documentedAt} · ${x.routeOrigin.operationalSource}`,
      ]);
    for (const path of [route?.scenario?.normal, route?.scenario?.alternative].filter(Boolean)) {
      path.points.forEach(([lat, lon], i) =>
        scenarios.addRow([
          x.code,
          path.kind === 'alternative' ? 'Alternativa' : 'Normal sin bloqueo',
          path.distance / 1000,
          i + 1,
          lat,
          lon,
          'Recorrido de referencia; acceso pendiente de confirmación en campo.',
        ]),
      );
    }
    for (const closure of route?.scenario?.closures ?? []) {
      closure.points.forEach(([lat, lon], i) =>
        scenarios.addRow([
          x.code,
          'Tramo bloqueado',
          null,
          i + 1,
          lat,
          lon,
          `${closure.source ? 'Cierre documentado' : 'Verificación pendiente'}: ${closure.name}. ${closure.note}`,
        ]),
      );
    }
  }
  sources.addRow([
    'General',
    'Licencia geográfica',
    '© OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright',
  ]);
  sources.addRow([
    'General',
    'Recorridos',
    'Geometría vial OSM. Rutas de referencia; confirma el tránsito antes del traslado.',
  ]);
  sources.addRow([
    'General',
    'Delimitación',
    'Límites distritales OSM. Perímetros de afectación no verificados.',
  ]);
  for (const ws of workbook.worksheets) {
    ws.autoFilter.to.row = Math.max(4, ws.rowCount);
    ws.eachRow((row, n) => {
      if (n > 4)
        row.eachCell((c) => {
          c.alignment = { wrapText: true, vertical: 'middle' };
        });
    });
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
