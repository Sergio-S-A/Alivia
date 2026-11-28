import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createSeed } from '../server/seed.mjs';
import { validateState, view } from '../server/model.mjs';
import { deliveryAct } from '../server/documents.mjs';
import { receiptReport } from '../server/report-documents.mjs';

test('acta y reporte explican cantidades retiradas que se devolvieron antes de cerrar recepción', async () => {
  const state = createSeed(), receipt = state.receipts[0], dispatch = state.dispatches.find(x => x.id === receipt.dispatchId);
  const line = receipt.lines[0]; line.conforming--; line.excludedBeforeReceipt = 1;
  dispatch.returns = [{ id: 'devolucion-de-prueba', lines: [{ productId: line.productId, quantity: 1 }] }];
  validateState(state);
  const supervisor = view(state, state.users.find(u => u.role === 'DC'));
  for (const pdf of [await deliveryAct(state, dispatch, receipt), await receiptReport(supervisor, supervisor.receipts.find(r => r.id === receipt.id))]) {
    const result = spawnSync('pdftotext', ['-', '-'], { input: pdf });
    assert.equal(result.status, 0);
    assert.match(result.stdout.toString(), /devolución o pérdida conciliada previamente/);
  }
});
