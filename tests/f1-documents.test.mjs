import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import ExcelJS from 'exceljs';
import { emergencyFixture } from './helpers/emergency-fixture.mjs';
import { deliveryAct, manifest } from '../server/documents.mjs';
import { finalReport } from '../server/report-documents.mjs';

test('los documentos del simulacro se identifican como ensayo y conservan cantidades y autoría', async () => {
  const f = emergencyFixture();
  try {
    const event = f.create(), request = f.request(event, 8), dispatchId = f.authorize(f.accept(request)); f.deliver(dispatchId);
    f.run(f.admin, 'CLOSE_EMERGENCY_ASSIGNMENTS', { id: event, version: 1, reason: 'Cierre de ensayo.' });
    f.run(f.admin, 'FINALIZE_EMERGENCY', { id: event, version: 2, reason: 'Cantidades verificadas en ensayo.' });
    const d = f.store.read(), dispatch = d.dispatches.find(x => x.id === dispatchId), receipt = d.receipts.find(r => r.dispatchId === dispatchId);
    const text = buffer => { const file = join(f.directory, 'documento-verificacion.pdf'); writeFileSync(file, buffer); return execFileSync('pdftotext', [file, '-'], { encoding: 'utf8', timeout: 10000 }); };
    assert.match(text(await deliveryAct(d, dispatch, receipt)), /SIMULACRO\s*-\s*datos de ensayo/);
    const final = text(await finalReport(d, d.reports[0]));
    assert.match(final, /Informe final de simulacro/); assert.match(final, /SIMULACRO\s*-\s*datos de ensayo/);
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(await manifest(d, dispatch, receipt));
    assert.match(workbook.worksheets[0].getCell('A2').text, /SIMULACRO/);
    assert.equal(receipt.lines[0].conforming, 8); assert.ok(receipt.confirmedBy);
  } finally { f.store.close(); }
});
