const CATEGORY_LABELS = {
  solicitudes: 'Solicitudes',
  aportes: 'Aportes',
  traslados: 'Traslados',
  entregas: 'Entregas',
  incidencias: 'Incidencias',
  inventario: 'Inventario',
};

const ACCOUNT_STATE_LABELS = {
  ACTIVE: 'Activa',
  SUSPENDED: 'Suspendida',
  DELETED: 'De baja',
};

export const ACTIVITY_EXPORT_LIMIT = 5000;

export function safeCell(value) {
  if (value == null) return '';
  if (typeof value !== 'string') return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function formatLimaDate(value) {
  if (!value) return 'Sin registros';
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value));
}

function formatLimaYmd(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function activityExportFilename(scope, format, date = new Date()) {
  const section = scope === 'access' ? 'accesos' : 'operacion';
  return `alivia-actividad-${section}-${formatLimaYmd(date)}.${format}`;
}

function describeFilters(data, options) {
  const scopeLabel = data.scope === 'access' ? 'Gestión de accesos' : 'Operación';
  let filterLabel = 'Todos los registros';
  if (data.scope === 'access' && options.actorId) {
    const actor = data.actorSummaries.find((s) => s.id === options.actorId);
    filterLabel = actor ? `${actor.name} (@${actor.username})` : 'Cuenta seleccionada';
  } else if (data.scope === 'operation' && options.category) {
    filterLabel = CATEGORY_LABELS[options.category] ?? options.category;
  }
  return { scopeLabel, filterLabel };
}

export async function buildAdminActivityExcel(data, options) {
  const { default: ExcelJS } = await import('exceljs');
  const exportedAt = options.exportedAt ?? new Date();
  const { scopeLabel, filterLabel } = describeFilters(data, options);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Alivía · Logística humanitaria';
  workbook.created = exportedAt;
  workbook.subject = `Reporte de actividad · ${scopeLabel}`;

  const sheetName = data.scope === 'access' ? 'Gestión de accesos' : 'Operación';
  const sheet = workbook.addWorksheet(sheetName, {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  sheet.columns = [
    { width: 20 },
    { width: 24 },
    { width: 46 },
    { width: 34 },
    { width: 24 },
    { width: 22 },
    { width: 24 },
  ];

  const titleRow = sheet.addRow(['REPORTE DE ACTIVIDAD · ALIVÍA']);
  sheet.mergeCells(`A${titleRow.number}:G${titleRow.number}`);
  titleRow.font = { bold: true, size: 15, color: { argb: 'FF087F9C' } };
  titleRow.height = 28;

  const subRow = sheet.addRow([safeCell(`${scopeLabel} · Filtro: ${filterLabel}`)]);
  sheet.mergeCells(`A${subRow.number}:G${subRow.number}`);
  subRow.font = { size: 10, color: { argb: 'FF526772' } };

  sheet.addRow([
    'Emitido por',
    safeCell(options.exportedBy),
    'Fecha de emisión (Perú)',
    formatLimaDate(exportedAt),
    'Total de movimientos',
    data.total,
    '',
  ]);

  if (data.total > data.items.length) {
    const noteRow = sheet.addRow([
      `Se exportan los ${data.items.length.toLocaleString('es-PE')} movimientos más recientes de un total de ${data.total.toLocaleString('es-PE')}.`,
    ]);
    sheet.mergeCells(`A${noteRow.number}:G${noteRow.number}`);
    noteRow.font = { italic: true, size: 9, color: { argb: 'FF526772' } };
  }

  sheet.addRow([]);

  const headerRow = sheet.addRow([
    'Fecha y hora (Perú)',
    'Acción',
    'Resumen',
    'Detalle / Motivo',
    'Responsable',
    'Rol',
    'Organización',
  ]);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.height = 25;
  headerRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF087F9C' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });

  if (!data.items.length) {
    const emptyRow = sheet.addRow(['Sin movimientos registrados con los filtros actuales.']);
    sheet.mergeCells(`A${emptyRow.number}:G${emptyRow.number}`);
    emptyRow.font = { italic: true, color: { argb: 'FF526772' } };
  } else {
    data.items.forEach((item, index) => {
      const row = sheet.addRow([
        formatLimaDate(item.occurredAt),
        safeCell(item.actionLabel),
        safeCell(item.summary),
        safeCell(item.detail ?? ''),
        safeCell(item.actorName),
        safeCell(item.actorRoleLabel),
        safeCell(item.organizationName ?? ''),
      ]);
      row.eachCell((cell) => {
        cell.alignment = { vertical: 'top', wrapText: true };
        if (index % 2 === 1)
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F7F9' } };
      });
    });
  }

  sheet.autoFilter = {
    from: `A${headerRow.number}`,
    to: `G${headerRow.number + Math.max(1, data.items.length)}`,
  };
  sheet.views = [{ state: 'frozen', ySplit: headerRow.number }];
  sheet.headerFooter.oddFooter = `Alivía | ${scopeLabel} | Página &P de &N`;

  if (data.scope === 'access') {
    const visibleSummaries = options.actorId
      ? data.actorSummaries.filter((s) => s.id === options.actorId)
      : data.actorSummaries;
    const summarySheet = workbook.addWorksheet('Resumen por cuenta', {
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
      { width: 20 },
      { width: 20 },
      { width: 14 },
      { width: 14 },
      { width: 12 },
      { width: 14 },
      { width: 12 },
      { width: 12 },
      { width: 20 },
    ];
    const sTitle = summarySheet.addRow(['RESUMEN DE ACTIVIDAD POR ADMINISTRADOR Y GESTOR']);
    summarySheet.mergeCells(`A${sTitle.number}:J${sTitle.number}`);
    sTitle.font = { bold: true, size: 14, color: { argb: 'FF087F9C' } };
    sTitle.height = 26;
    summarySheet.addRow([]);
    const sHeader = summarySheet.addRow([
      'Nombre',
      'Usuario',
      'Nivel',
      'Estado',
      'Aprobaciones',
      'Rechazos',
      'Invitaciones',
      'Otros',
      'Total',
      'Última actividad (Perú)',
    ]);
    sHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sHeader.height = 24;
    sHeader.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF087F9C' } };
      cell.alignment = { vertical: 'middle', wrapText: true };
    });
    visibleSummaries.forEach((person, index) => {
      const row = summarySheet.addRow([
        safeCell(person.name),
        safeCell(person.username),
        person.adminLevel === 'ROOT' ? 'Superadministrador' : 'Gestor de accesos',
        ACCOUNT_STATE_LABELS[person.state] ?? person.state,
        person.approvals,
        person.rejections,
        person.invitations,
        person.otherActions,
        person.total,
        formatLimaDate(person.lastActivityAt),
      ]);
      for (const col of [5, 6, 7, 8, 9]) row.getCell(col).numFmt = '0';
      row.eachCell((cell) => {
        cell.alignment = { vertical: 'middle', wrapText: true };
        if (index % 2 === 1)
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F7F9' } };
      });
    });
    summarySheet.views = [{ state: 'frozen', ySplit: sHeader.number }];
    summarySheet.autoFilter = {
      from: `A${sHeader.number}`,
      to: `J${sHeader.number + Math.max(1, visibleSummaries.length)}`,
    };
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export async function buildAdminActivityPdf(data, options) {
  const { default: PDFDocument } = await import('pdfkit');
  const exportedAt = options.exportedAt ?? new Date();
  const { scopeLabel, filterLabel } = describeFilters(data, options);

  const margin = 42;
  const contentWidth = 595.28 - margin * 2;
  const doc = new PDFDocument({
    size: 'A4',
    margin,
    bufferPages: true,
    info: {
      Title: `Alivía · Reporte de actividad (${scopeLabel})`,
      Author: 'Alivía · Logística humanitaria',
    },
  });

  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc
    .fillColor('#087F9C')
    .fontSize(18)
    .font('Helvetica-Bold')
    .text('Alivía · Reporte de actividad');
  doc.fontSize(10).font('Helvetica').fillColor('#526772').text(`${scopeLabel} · ${filterLabel}`);
  doc.moveDown(0.7);

  const metaLines = [
    ['Emitido por', options.exportedBy],
    ['Fecha de emisión (Perú)', formatLimaDate(exportedAt)],
    ['Total de movimientos', data.total.toLocaleString('es-PE')],
  ];
  doc.fontSize(9.5).fillColor('#183540');
  for (const [label, value] of metaLines) {
    doc
      .font('Helvetica-Bold')
      .text(`${label}: `, { continued: true })
      .font('Helvetica')
      .text(value);
  }
  if (data.total > data.items.length) {
    doc
      .moveDown(0.3)
      .font('Helvetica-Oblique')
      .fontSize(8.5)
      .fillColor('#526772')
      .text(
        `Incluye los ${data.items.length.toLocaleString('es-PE')} movimientos más recientes de un total de ${data.total.toLocaleString('es-PE')}.`,
      );
  }
  doc.moveDown(1);

  if (data.scope === 'access') {
    const visibleSummaries = options.actorId
      ? data.actorSummaries.filter((s) => s.id === options.actorId)
      : data.actorSummaries;
    if (visibleSummaries.length) {
      doc
        .font('Helvetica-Bold')
        .fontSize(11)
        .fillColor('#087F9C')
        .text('Resumen por administrador y gestor');
      doc.moveDown(0.4);

      const cols = [171, 92, 62, 46, 46, 46, 48];
      const headers = ['Cuenta', 'Nivel', 'Estado', 'Aprob.', 'Rech.', 'Invit.', 'Total'];
      const drawSummaryHeader = () => {
        const y = doc.y;
        doc.rect(margin, y, contentWidth, 22).fill('#087F9C');
        let x = margin;
        headers.forEach((h, i) => {
          doc
            .fillColor('#FFFFFF')
            .font('Helvetica-Bold')
            .fontSize(8)
            .text(h, x + 5, y + 7, {
              width: cols[i] - 10,
              align: i >= 3 ? 'right' : 'left',
              lineBreak: false,
            });
          x += cols[i];
        });
        doc.y = y + 25;
        doc.x = margin;
      };
      drawSummaryHeader();

      visibleSummaries.forEach((person, idx) => {
        if (doc.y > 730) {
          doc.addPage();
          drawSummaryHeader();
        }
        const y = doc.y;
        if (idx % 2 === 1) doc.rect(margin, y - 2, contentWidth, 22).fill('#F0F7F9');
        let x = margin;
        const rowValues = [
          `${person.name} (@${person.username})`,
          person.adminLevel === 'ROOT' ? 'Superadmin' : 'Gestor',
          ACCOUNT_STATE_LABELS[person.state] ?? person.state,
          String(person.approvals),
          String(person.rejections),
          String(person.invitations),
          String(person.total),
        ];
        rowValues.forEach((val, i) => {
          doc
            .fillColor('#183540')
            .font(i === 0 ? 'Helvetica-Bold' : 'Helvetica')
            .fontSize(8.2)
            .text(val, x + 5, y + 4, {
              width: cols[i] - 10,
              align: i >= 3 ? 'right' : 'left',
              ellipsis: true,
              lineBreak: false,
            });
          x += cols[i];
        });
        doc.y = y + 22;
        doc.x = margin;
      });
      doc.moveDown(0.9);
    }
  }

  if (doc.y > 710) doc.addPage();
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#087F9C').text('Movimientos registrados');
  doc.moveDown(0.4);

  if (!data.items.length) {
    doc
      .font('Helvetica-Oblique')
      .fontSize(9.5)
      .fillColor('#526772')
      .text('Sin movimientos registrados con los filtros actuales.');
  } else {
    for (const item of data.items) {
      const summaryHeight = doc
        .font('Helvetica')
        .fontSize(9.5)
        .heightOfString(item.summary, { width: contentWidth });
      const detailHeight = item.detail
        ? doc.font('Helvetica').fontSize(8.5).heightOfString(item.detail, { width: contentWidth }) +
          3
        : 0;
      const estimatedHeight = 16 + summaryHeight + detailHeight + 22;
      if (doc.y + estimatedHeight > 765) {
        doc.addPage();
      }

      const topY = doc.y;
      doc
        .moveTo(margin, topY)
        .lineTo(margin + contentWidth, topY)
        .strokeColor('#DCE7EC')
        .lineWidth(0.75)
        .stroke();

      const headerY = topY + 6;
      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor('#087F9C')
        .text(item.actionLabel, margin, headerY, { width: contentWidth - 115, continued: false });
      doc
        .font('Helvetica')
        .fontSize(8.2)
        .fillColor('#526772')
        .text(formatLimaDate(item.occurredAt), margin + contentWidth - 110, headerY, {
          width: 110,
          align: 'right',
        });

      doc.y = headerY + 14;
      doc.x = margin;
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor('#183540')
        .text(item.summary, { width: contentWidth });
      if (item.detail) {
        doc.moveDown(0.15);
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor('#526772')
          .text(item.detail, { width: contentWidth });
      }
      doc.moveDown(0.18);
      const actorLine = `Responsable: ${item.actorName} (${item.actorRoleLabel})${
        item.organizationName ? ` · ${item.organizationName}` : ''
      }`;
      doc
        .font('Helvetica')
        .fontSize(8.2)
        .fillColor('#526772')
        .text(actorLine, { width: contentWidth });
      doc.moveDown(0.55);
    }
  }

  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(i);
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#526772')
      .text(
        `Alivía · Reporte de actividad (${scopeLabel}) · Página ${i + 1} de ${pages.count}`,
        margin,
        795,
        { width: contentWidth, lineBreak: false },
      );
  }

  doc.end();
  return done;
}
