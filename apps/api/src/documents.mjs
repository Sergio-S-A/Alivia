import { formatDocumentDate as date } from './document-date.mjs';
import { deliveryPlace } from './delivery-place.mjs';

const context = (d) =>
  d.trainingWorkspace
    ? 'SIMULACRO - datos de ensayo'
    : d.presentationYear
      ? 'Emergencia Piura 2017'
      : 'Registro de despacho';
const safeCell = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  (value.charCodeAt(0) < 0x20 || /^\s*[=+\-@|]/.test(value))
    ? `'${value}`
    : value;
export async function manifest(d, dispatch, receipt) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Alivía · Logística humanitaria';
  workbook.created = new Date(receipt.confirmedAt);
  workbook.subject = `Manifiesto ${dispatch.code}`;
  const sheet = workbook.addWorksheet('Manifiesto', {
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  sheet.columns = [{ width: 28 }, { width: 30 }, { width: 21 }, { width: 20 }];
  sheet.addRow(['MANIFIESTO DE DESPACHO']);
  sheet.mergeCells('A1:D1');
  sheet.addRow([context(d)]);
  sheet.mergeCells('A2:D2');
  sheet.addRow(['Despacho', safeCell(dispatch.code)]);
  sheet.addRow(['ONG de origen', safeCell(d.ngos.find((n) => n.id === dispatch.ngoId).name)]);
  sheet.addRow(['Acopio', safeCell(d.warehouses.find((w) => w.id === dispatch.warehouseId).name)]);
  const destination = deliveryPlace(d, dispatch);
  const destinationRow = sheet.addRow([
    'Destino',
    safeCell(`${destination.name}\n${destination.reference} · ${destination.position.join(', ')}`),
  ]);
  sheet.mergeCells(`B${destinationRow.number}:D${destinationRow.number}`);
  destinationRow.height = 55;
  destinationRow.alignment = { wrapText: true, vertical: 'middle' };
  sheet.addRow(['Retiro confirmado', date(dispatch.withdrawnAt)]);
  sheet.addRow([
    'Responsable de traslado',
    safeCell(d.brigades.find((b) => b.id === dispatch.brigadeId).name),
  ]);
  sheet.addRow([]);
  const header = sheet.addRow(['Producto', 'Unidad', 'Cantidad enviada', 'Despacho']);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.height = 26;
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF087F9C' } };
  });
  for (const line of dispatch.lines) {
    const product = d.products.find((p) => p.id === line.productId);
    const row = sheet.addRow([
      safeCell(product.name),
      safeCell(product.unit),
      line.quantity,
      safeCell(dispatch.code),
    ]);
    row.height = 26;
    row.getCell(3).numFmt = '0';
    row.eachCell((cell) => {
      cell.alignment = { vertical: 'middle', wrapText: true };
      if (row.number % 2)
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F7F9' } };
    });
  }
  sheet.autoFilter = { from: 'A10', to: `D${10 + dispatch.lines.length}` };
  sheet.addRow([]);
  const note = sheet.addRow([
    'Detalle de lo enviado. El acta de esta recepción contiene las cantidades conformes y diferencias.',
  ]);
  sheet.mergeCells(`A${note.number}:D${note.number}`);
  note.height = 34;
  note.alignment = { wrapText: true, vertical: 'middle' };
  sheet.getRow(1).font = { bold: true, size: 16, color: { argb: 'FF087F9C' } };
  sheet.getRow(1).height = 30;
  sheet.getRow(2).font = { size: 10, color: { argb: 'FF526772' } };
  sheet.views = [{ state: 'frozen', ySplit: 10 }];
  sheet.pageSetup.printArea = `A1:D${note.number}`;
  sheet.pageSetup.printTitlesRow = '10:10';
  sheet.headerFooter.oddFooter = `Alivía | ${d.trainingWorkspace ? 'SIMULACRO | ' : ''}${dispatch.code} | Página &P de &N`;
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
export async function deliveryAct(d, dispatch, receipt) {
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({
    size: 'A4',
    margin: 46,
    bufferPages: true,
    info: { Title: `Acta de entrega ${dispatch.code}`, Author: 'Alivía · Logística humanitaria' },
  });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const result = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.fillColor('#087F9C').fontSize(22).font('Helvetica-Bold').text('Acta de entrega humanitaria');
  doc
    .fontSize(10)
    .font('Helvetica')
    .fillColor('#526772')
    .text(`Alivía | ${context(d)}`);
  doc.moveDown(1.5);
  const metadata = [
    ['Despacho', dispatch.code],
    ['Solicitud', d.requests.find((r) => r.id === dispatch.requestId).code],
    ['Origen', d.ngos.find((n) => n.id === dispatch.ngoId).name],
    ['Destino', deliveryPlace(d, dispatch).name],
    ['Referencia del destino', deliveryPlace(d, dispatch).reference],
    ['Coordenadas del destino', deliveryPlace(d, dispatch).position.join(', ')],
    ['Recepción', date(receipt.confirmedAt)],
    ['Confirmada por', receipt.confirmedBy],
    ['Resultado', receipt.state === 'CONFORME' ? 'Conforme' : 'Con observaciones'],
  ];
  doc.fontSize(10).fillColor('#183540');
  metadata.forEach(([key, value]) =>
    doc.font('Helvetica-Bold').text(`${key}: `, { continued: true }).font('Helvetica').text(value),
  );
  doc.moveDown(1.5);
  const widths = [199, 56, 62, 59, 57, 70],
    headers = ['Producto / unidad', 'Enviado', 'Conforme', 'Faltante', 'Dañado', 'Equivocado'];
  function tableHeader() {
    const y = doc.y;
    doc.rect(46, y, 503, 28).fill('#087F9C');
    let x = 46;
    headers.forEach((header, i) => {
      doc
        .fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text(header, x + 7, y + 10, { width: widths[i] - 14, lineBreak: false });
      x += widths[i];
    });
    doc.y = y + 34;
    doc.x = 46;
  }
  tableHeader();
  for (const line of receipt.lines) {
    if (doc.y > 670) {
      doc.addPage();
      tableHeader();
    }
    const product = d.products.find((p) => p.id === line.productId),
      sent = dispatch.lines.find((l) => l.productId === line.productId).quantity;
    const y = doc.y;
    doc.rect(46, y - 3, 503, 40).fill('#F0F7F9');
    let x = 46;
    const values = [
      `${product.name}\n${product.unit}`,
      sent,
      line.conforming,
      line.missing,
      line.damaged,
      line.wrong,
    ];
    values.forEach((value, i) => {
      doc
        .fillColor('#183540')
        .font(i === 0 ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9)
        .text(String(value), x + 7, y + 5, { width: widths[i] - 14, align: i ? 'right' : 'left' });
      x += widths[i];
    });
    doc.y = y + 45;
    doc.x = 46;
    if (line.excludedBeforeReceipt) {
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#526772')
        .text(
          `Fuera del conteo de recepción por devolución o pérdida conciliada previamente: ${line.excludedBeforeReceipt} ${product.unit}.`,
          { width: 503 },
        );
      doc.moveDown(0.7);
    }
    if (line.reason) {
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#526772')
        .text(`Motivo: ${line.reason}`, { width: 503 });
      doc.moveDown(0.7);
    }
  }
  doc.moveDown();
  if (receipt.observation)
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#183540')
      .text(`Observación: ${receipt.observation}`, { width: 503 });
  if (receipt.evidence)
    doc
      .font('Helvetica')
      .fontSize(10)
      .text(`Evidencia registrada: ${receipt.evidence.name}`, { width: 503 });
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(i);
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#526772')
      .text(`${dispatch.code} · Registro digital de recepción · ${i + 1}/${pages.count}`, 46, 775, {
        width: 503,
        lineBreak: false,
      });
  }
  doc.end();
  return result;
}
