import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createSeed } from '../apps/api/src/seed.mjs';
import { validateState } from '../apps/api/src/model.mjs';
import { deliveryAct } from '../apps/api/src/documents.mjs';
import { receiptReport } from '../apps/api/src/report-documents.mjs';

test('acta y reporte explican cantidades retiradas que se devolvieron antes de cerrar recepción', async () => {
  const state = createSeed(),
    receipt = state.receipts[0],
    dispatch = state.dispatches.find((x) => x.id === receipt.dispatchId);
  const line = receipt.lines[0];
  line.conforming--;
  line.excludedBeforeReceipt = 1;
  dispatch.returns = [
    { id: 'devolucion-de-prueba', lines: [{ productId: line.productId, quantity: 1 }] },
  ];
  validateState(state);
  for (const pdf of [
    await deliveryAct(state, dispatch, receipt),
    await receiptReport(state, receipt),
  ]) {
    const result = spawnSync('pdftotext', ['-', '-'], { input: pdf });
    assert.equal(result.status, 0);
    assert.match(result.stdout.toString(), /devolución o pérdida conciliada previamente/);
  }
});
