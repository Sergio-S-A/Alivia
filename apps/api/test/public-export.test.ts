import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {
  buildPublicMovementsExcel,
  buildPublicMovementsPdf,
  buildPublicMovementsUrl,
  buildPublicTrackExcel,
  buildPublicTrackPdf,
  buildPublicTrackUrl,
  formatLedgerActionSummary,
  publicMovementsExportFilename,
  publicTrackExportFilename,
  safeCell,
  type PublicLedgerRow,
  type PublicTrackingExportData,
} from '../src/modules/transparency/public-export.mjs';

const sampleOrigin = 'https://alivia.pe';
const fixedExportDate = new Date('2026-12-21T06:25:00.000Z'); // 21/12/2026 01:25 Lima

const sampleTracking: PublicTrackingExportData = {
  code: 'ALV-00000001',
  focusedDispatchCode: null,
  communityName: '=Comunidad San José',
  communeName: 'CHULUCANAS',
  provinceName: 'MORROPON',
  departmentName: 'PIURA',
  zone: 'PIURA',
  stageLabel: 'Entregada con observaciones',
  progressPercent: 60,
  createdAt: '2026-12-14T18:10:00.000Z',
  updatedAt: '2026-12-15T02:07:12.000Z',
  unitsRequested: 50,
  unitsDelivered: 30,
  items: [
    {
      productId: 'agua',
      name: 'Agua potable',
      unit: 'bidón de 20 L',
      requested: 50,
      committed: 50,
      withdrawn: 50,
      confirmed: 30,
      differences: 5,
    },
  ],
  commitments: [
    {
      id: 'res12345',
      state: 'PREPARADA',
      committedAt: '2026-12-14T19:00:00.000Z',
      preparedAt: '2026-12-14T20:00:00.000Z',
      lines: [{ productId: 'agua', name: 'Agua potable', unit: 'bidón de 20 L', quantity: 15 }],
    },
  ],
  dispatches: [
    {
      code: 'ENV-00000001',
      state: 'ENTREGADO',
      stateLabel: 'Recibido con observaciones',
      committedAt: '2026-12-14T19:00:00.000Z',
      preparedAt: '2026-12-14T20:00:00.000Z',
      acceptedAt: '2026-12-14T20:30:00.000Z',
      withdrawnAt: '2026-12-14T21:00:00.000Z',
      arrivedAt: '2026-12-15T01:45:00.000Z',
      confirmedAt: '2026-12-15T02:07:12.000Z',
      receiptState: 'CON_OBSERVACIONES',
      incidentKind: null,
      lines: [
        {
          productId: 'agua',
          name: 'Agua potable',
          unit: 'bidón de 20 L',
          quantity: 35,
          confirmed: 30,
          differences: 5,
        },
      ],
    },
  ],
};

const sampleMovements: PublicLedgerRow[] = [
  {
    id: '10:agua',
    at: '2026-12-14T18:10:00.000Z',
    category: 'solicitudes',
    categoryLabel: 'Solicitud',
    type: 'SOLICITUD_PRESENTADA',
    actionLabel: 'Pedido registrado',
    code: 'ALV-00000001',
    trackCode: 'ALV-00000001',
    communityName: '=Comunidad San José',
    communeName: 'CHULUCANAS',
    provinceName: 'MORROPON',
    departmentName: 'PIURA',
    productName: 'Agua potable',
    productUnit: 'bidón de 20 L',
    quantity: 50,
    expectedQuantity: null,
    observations: 0,
    summary: '50 Agua potable',
    units: 50,
    hasDifference: false,
  },
  {
    id: '20:agua',
    at: '2026-12-15T02:07:12.000Z',
    category: 'entregas',
    categoryLabel: 'Entrega',
    type: 'RECEPCION_CON_OBSERVACIONES',
    actionLabel: 'Con observaciones',
    code: 'ENV-00000001',
    trackCode: 'ALV-00000001',
    communityName: '=Comunidad San José',
    communeName: 'CHULUCANAS',
    provinceName: 'MORROPON',
    departmentName: 'PIURA',
    productName: 'Agua potable',
    productUnit: 'bidón de 20 L',
    quantity: 30,
    expectedQuantity: 35,
    observations: 5,
    summary: '30 Agua potable recibidos · 5 con observaciones',
    units: 30,
    hasDifference: true,
  },
];

test('builds unambiguous filenames, public URLs, verb summaries, and safe cells', () => {
  assert.equal(
    publicTrackExportFilename('ALV-00000001', 'pdf', fixedExportDate),
    'alivia-ALV-00000001-2026-12-21.pdf',
  );
  assert.equal(
    publicTrackExportFilename('env-00000013', 'xlsx', fixedExportDate),
    'alivia-ENV-00000013-2026-12-21.xlsx',
  );
  assert.equal(
    publicMovementsExportFilename({}, 'xlsx', fixedExportDate),
    'alivia-movimientos-al-2026-12-21.xlsx',
  );
  assert.equal(
    publicMovementsExportFilename(
      { category: 'entregas', q: 'Piura / Agua!', from: '2026-12-01', to: '2026-12-21' },
      'pdf',
      fixedExportDate,
    ),
    'alivia-movimientos-entregas-piura-agua-del-2026-12-01-al-2026-12-21.pdf',
  );
  assert.equal(
    publicMovementsExportFilename(
      { category: 'aportes', from: '2026-12-10' },
      'csv',
      fixedExportDate,
    ),
    'alivia-movimientos-reservas-desde-2026-12-10-al-2026-12-21.csv',
  );
  assert.equal(
    publicMovementsExportFilename({ to: '2026-12-15' }, 'pdf', fixedExportDate),
    'alivia-movimientos-al-2026-12-15.pdf',
  );

  assert.equal(
    buildPublicTrackUrl('https://alivia.pe/', 'alv-00000001'),
    'https://alivia.pe/rastrear/ALV-00000001',
  );
  assert.equal(
    buildPublicMovementsUrl('https://alivia.pe/', {
      category: 'aportes',
      q: 'agua',
      sort: 'oldest',
      from: '2026-12-01',
      to: '2026-12-21',
    }),
    'https://alivia.pe/movimientos?category=reservas&q=agua&sort=oldest&from=2026-12-01&to=2026-12-21',
  );

  assert.equal(formatLedgerActionSummary(sampleMovements[0]), '50 solicitados');
  assert.equal(formatLedgerActionSummary(sampleMovements[1]), '30 recibidos · 5 con observaciones');
  assert.equal(
    formatLedgerActionSummary({
      type: 'RECEPCION_PARCIAL',
      productName: 'Kit alimentario',
      productUnit: 'kit',
      quantity: 8,
      expectedQuantity: 15,
      observations: 0,
    }),
    '8 de 15 verificados',
  );

  assert.equal(safeCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(safeCell('+cmd'), "'+cmd");
  assert.equal(safeCell('Agua potable'), 'Agua potable');
});

test('generates coherent Excel and PDF with QR, sortable Excel dates, totals, and zero UI jargon', async () => {
  // 1. Request Excel (3 sheets + QR + safeCell + SUM total row + HISTORIAL CRONOLÓGICO)
  const reqXlsx = await buildPublicTrackExcel(
    sampleTracking,
    { items: sampleMovements, total: sampleMovements.length },
    { origin: sampleOrigin, exportedAt: fixedExportDate },
  );
  const reqWb = new ExcelJS.Workbook();
  await reqWb.xlsx.load(reqXlsx as unknown as ArrayBuffer);
  assert.deepEqual(
    reqWb.worksheets.map((ws) => ws.name),
    ['Resumen', 'Ayudas', 'Historial'],
  );
  assert.equal(reqWb.model.media.length, 1);
  assert.equal(reqWb.model.media[0].extension, 'png');
  const summarySheet = reqWb.getWorksheet('Resumen')!;
  assert.equal(
    summarySheet.getCell('A2').value,
    "'=Comunidad San José · Chulucanas, Morropon · Piura",
  );
  const linkCell = summarySheet.getCell('B9').value as { hyperlink?: string };
  assert.equal(linkCell.hyperlink, 'https://alivia.pe/rastrear/ALV-00000001');
  assert.match(String(summarySheet.getCell('B8').value), /21\/12\/2026.*hora de Perú/);
  // Row 12 = data row (50 requested = 30 received + 15 inProgress + 5 observations + 0 uncovered)
  assert.equal(summarySheet.getCell('C12').value, 50);
  assert.equal(summarySheet.getCell('D12').value, 30);
  assert.equal(summarySheet.getCell('E12').value, 15);
  assert.equal(summarySheet.getCell('F12').value, 5);
  assert.equal(summarySheet.getCell('G12').value, 0);
  assert.equal(summarySheet.getCell('H12').value, 0.6);
  // Row 13 = Total row with real SUM formulas
  assert.equal(summarySheet.getCell('A13').value, 'Total');
  assert.deepEqual(summarySheet.getCell('C13').value, { formula: 'SUM(C12:C12)', result: 50 });

  const historySheet = reqWb.getWorksheet('Historial')!;
  assert.equal(historySheet.getCell('A1').value, 'HISTORIAL CRONOLÓGICO · ALV-00000001');
  assert.ok(historySheet.getCell('A5').value instanceof Date);
  // Non-receipt row leaves Con observaciones empty; receipt row keeps numeric 5
  assert.equal(historySheet.getCell('I5').value, null);
  assert.equal(historySheet.getCell('I6').value, 5);
  assert.equal(historySheet.getCell('J5').value, '50 solicitados');

  // 2. Request PDF
  const reqPdf = await buildPublicTrackPdf(
    sampleTracking,
    { items: sampleMovements, total: sampleMovements.length },
    { origin: sampleOrigin, exportedAt: fixedExportDate },
  );
  assert.equal(reqPdf.subarray(0, 5).toString('utf8'), '%PDF-');
  assert.ok(reqPdf.length > 2000);

  // 3. Partial receipt must NOT inflate Recibido or Confirmado
  const partialTracking: PublicTrackingExportData = {
    ...sampleTracking,
    code: 'ALV-00000008',
    stageLabel: 'Recepción parcial · falta confirmación final',
    progressPercent: 50,
    unitsRequested: 60,
    unitsDelivered: 30,
    commitments: [],
    items: [
      {
        productId: 'frazada',
        name: 'Frazada',
        unit: 'unidad',
        requested: 60,
        committed: 60,
        withdrawn: 60,
        confirmed: 45, // 30 final + 15 partial from SQL
        differences: 0,
      },
    ],
    dispatches: [
      {
        code: 'ENV-0000001C',
        state: 'LLEGADA_REGISTRADA',
        stateLabel: 'Recibido conforme',
        committedAt: '2026-12-14T18:00:00.000Z',
        preparedAt: '2026-12-14T18:10:00.000Z',
        acceptedAt: '2026-12-14T18:20:00.000Z',
        withdrawnAt: '2026-12-14T18:30:00.000Z',
        arrivedAt: '2026-12-14T19:00:00.000Z',
        confirmedAt: '2026-12-14T19:30:00.000Z',
        receiptState: 'CONFORME',
        lines: [
          {
            productId: 'frazada',
            name: 'Frazada',
            unit: 'unidad',
            quantity: 30,
            confirmed: 30,
            differences: 0,
          },
        ],
      },
      {
        code: 'ENV-0000000W',
        state: 'LLEGADA_REGISTRADA',
        stateLabel: 'Conteo parcial registrado',
        committedAt: '2026-12-14T18:00:00.000Z',
        preparedAt: '2026-12-14T18:10:00.000Z',
        acceptedAt: '2026-12-14T18:20:00.000Z',
        withdrawnAt: '2026-12-14T18:30:00.000Z',
        arrivedAt: '2026-12-14T19:00:00.000Z',
        confirmedAt: null,
        receiptState: 'PARCIAL',
        lines: [
          {
            productId: 'frazada',
            name: 'Frazada',
            unit: 'unidad',
            quantity: 30,
            confirmed: 15,
            differences: 0,
          },
        ],
      },
    ],
  };
  const partialXlsx = await buildPublicTrackExcel(
    partialTracking,
    { items: [], total: 0 },
    { origin: sampleOrigin, exportedAt: fixedExportDate },
  );
  const partialWb = new ExcelJS.Workbook();
  await partialWb.xlsx.load(partialXlsx as unknown as ArrayBuffer);
  const partialSum = partialWb.getWorksheet('Resumen')!;
  assert.equal(partialSum.getCell('C12').value, 60);
  assert.equal(partialSum.getCell('D12').value, 30); // Final only, matches 50% header!
  assert.equal(partialSum.getCell('E12').value, 30);
  assert.equal(partialSum.getCell('G12').value, 0);
  assert.equal(partialSum.getCell('H12').value, 0.5);
  assert.equal(partialSum.getCell('I12').value, 'En verificación: 15 de 30');

  // Partial ENV export titles column as "Verificados (parcial)" instead of "Confirmado"
  const partialEnvXlsx = await buildPublicTrackExcel(
    { ...partialTracking, focusedDispatchCode: 'ENV-0000000W' },
    { items: [], total: 0 },
    { origin: sampleOrigin, exportedAt: fixedExportDate },
  );
  const partialEnvWb = new ExcelJS.Workbook();
  await partialEnvWb.xlsx.load(partialEnvXlsx as unknown as ArrayBuffer);
  assert.equal(partialEnvWb.getWorksheet('Envío')!.getCell('D19').value, 'Verificados (parcial)');

  // Closed without delivery ENV sets steps 4 & 5 to "No aplica" (not "Pendiente")
  const returnedEnvXlsx = await buildPublicTrackExcel(
    {
      ...sampleTracking,
      focusedDispatchCode: 'ENV-0000001M',
      dispatches: [
        {
          code: 'ENV-0000001M',
          state: 'DEVUELTO',
          stateLabel: 'Carga devuelta a acopio',
          committedAt: '2026-12-14T18:00:00.000Z',
          preparedAt: '2026-12-14T18:10:00.000Z',
          acceptedAt: '2026-12-14T18:20:00.000Z',
          withdrawnAt: '2026-12-14T18:30:00.000Z',
          arrivedAt: null,
          confirmedAt: null,
          receiptState: null,
          lines: [{ productId: 'agua', name: 'Agua potable', unit: 'bidón de 20 L', quantity: 20 }],
        },
      ],
    },
    { items: [], total: 0 },
    { origin: sampleOrigin, exportedAt: fixedExportDate },
  );
  const returnedEnvWb = new ExcelJS.Workbook();
  await returnedEnvWb.xlsx.load(returnedEnvXlsx as unknown as ArrayBuffer);
  const retSheet = returnedEnvWb.getWorksheet('Envío')!;
  assert.equal(retSheet.getCell('B14').value, 'Devuelto al almacén');
  assert.equal(retSheet.getCell('B15').value, 'No aplica');
  assert.equal(retSheet.getCell('B16').value, 'No aplica');

  // 4. Movements Excel & PDF (no "Cualquier fecha" / "Todos los tipos" / "Orden:")
  const movXlsx = await buildPublicMovementsExcel(sampleMovements, {
    origin: sampleOrigin,
    filters: {},
    exportedAt: fixedExportDate,
  });
  const movWb = new ExcelJS.Workbook();
  await movWb.xlsx.load(movXlsx as unknown as ArrayBuffer);
  assert.equal(movWb.model.media.length, 1);
  const movSheet = movWb.getWorksheet('Movimientos')!;
  // Period uses real earliest date (14/12/2026) to cutoff (21/12/2026), never "Cualquier fecha"
  assert.equal(movSheet.getCell('B2').value, '14/12/2026 – 21/12/2026');
  assert.equal(movSheet.getCell('B3').value, 2); // real number, not string!
  const movLink = movSheet.getCell('B5').value as { hyperlink?: string };
  assert.equal(movLink.hyperlink, 'https://alivia.pe/movimientos');
  // Data row 11: real Date object, safeCell on community, empty Con observaciones on Solicitud
  assert.ok(movSheet.getCell('A11').value instanceof Date);
  assert.equal(movSheet.getCell('D11').value, "'=Comunidad San José");
  assert.equal(movSheet.getCell('L11').value, null);
  assert.equal(movSheet.getCell('L12').value, 5);
  assert.equal(movSheet.getCell('M11').value, 'Solicitud');
  assert.equal(movSheet.getCell('M12').value, 'Envío');
  assert.equal(movSheet.getCell('P11').value, '50 solicitados');

  const allText = JSON.stringify(movSheet.getSheetValues());
  assert.ok(!allText.includes('Cualquier fecha'));
  assert.ok(!allText.includes('Todos los tipos'));
  assert.ok(!allText.includes('Orden:'));

  const movPdf = await buildPublicMovementsPdf(sampleMovements, {
    origin: sampleOrigin,
    filters: { category: 'entregas', from: '2026-12-14', to: '2026-12-15' },
    exportedAt: fixedExportDate,
  });
  assert.equal(movPdf.subarray(0, 5).toString('utf8'), '%PDF-');
  assert.ok(movPdf.length > 2000);
});
