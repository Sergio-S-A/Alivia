import { finalizeEmergency } from '../apps/api/src/model.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import ExcelJS from 'exceljs';
import { operationalFixture } from './helpers/operational-fixture.mjs';
import { deliveryAct, manifest } from '../apps/api/src/documents.mjs';
import { finalReport } from '../apps/api/src/report-documents.mjs';

test('los documentos del simulacro se identifican como ensayo y conservan cantidades y autoría', async () => {
  const f = operationalFixture();
  try {
    const event = f.create({ simulation: true }),
      request = f.request(event, 8),
      dispatchId = f.authorize(f.accept(request));
    f.deliver(dispatchId);
    f.store.update((d) =>
      finalizeEmergency(d, {
        id: 'archivo-sintetico',
        type: 'EMERGENCIA_FINALIZADA',
        emergencyId: event,
      }),
    );
    const d = f.store.read(),
      dispatch = d.dispatches.find((x) => x.id === dispatchId),
      receipt = d.receipts.find((r) => r.dispatchId === dispatchId);
    const text = (buffer) => {
      const file = join(f.directory, 'documento-verificacion.pdf');
      writeFileSync(file, buffer);
      return execFileSync('pdftotext', [file, '-'], { encoding: 'utf8', timeout: 10000 });
    };
    assert.match(text(await deliveryAct(d, dispatch, receipt)), /SIMULACRO\s*-\s*datos de ensayo/);
    const final = text(await finalReport(d, d.reports[0]));
    assert.match(final, /Informe final de simulacro/);
    assert.match(final, /SIMULACRO\s*-\s*datos de ensayo/);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await manifest(d, dispatch, receipt));
    assert.match(workbook.worksheets[0].getCell('A2').text, /SIMULACRO/);
    assert.equal(receipt.lines[0].conforming, 8);
    assert.ok(receipt.confirmedBy);
  } finally {
    f.store.close();
  }
});
