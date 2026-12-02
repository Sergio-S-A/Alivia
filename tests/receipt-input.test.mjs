import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';

const source = readFileSync(new URL('../apps/web/src/receipt-input.ts', import.meta.url), 'utf8');
const compiled = transpileModule(source, {
  compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 },
}).outputText;
const { updateReceiptQuantity, receiptInputErrors, reviewPriorReceiptCounts, receiptPayloadLines } =
  await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const sent = [{ productId: 'kit-alimentario', quantity: 10 }];
const initial = {
  productId: 'kit-alimentario',
  conforming: 10,
  damaged: 0,
  missing: 0,
  wrong: 0,
  reason: '',
};

test('comuna puede indicar faltantes, daños y equivocaciones directamente sin exceder el total enviado', () => {
  let line = updateReceiptQuantity(initial, 'missing', 3, 10);
  assert.equal(line.conforming, 7);
  assert.equal(line.missing, 3);
  line = updateReceiptQuantity(line, 'damaged', 2, 10);
  line = updateReceiptQuantity(line, 'wrong', 1, 10);
  assert.deepEqual([line.conforming, line.damaged, line.missing, line.wrong], [4, 2, 3, 1]);
  assert.deepEqual(
    receiptInputErrors([{ ...line, reason: 'Diferencias verificadas al recibir.' }], sent),
    {},
  );
  assert.equal(initial.conforming, 10);
  assert.equal(initial.missing, 0);
});
test('editar conformes mantiene daños y equivocaciones y concilia el resto como faltante', () => {
  const line = updateReceiptQuantity({ ...initial, damaged: 2, wrong: 1 }, 'conforming', 6, 10);
  assert.deepEqual([line.conforming, line.damaged, line.missing, line.wrong], [6, 2, 1, 1]);
});
test('cantidad total ausente y corrección a recepción conforme conservan una conciliación válida', () => {
  const absent = updateReceiptQuantity(initial, 'missing', 10, 10);
  assert.equal(absent.conforming, 0);
  assert.deepEqual(receiptInputErrors([{ ...absent, reason: 'Ningún kit llegó.' }], sent), {});
  const corrected = updateReceiptQuantity(absent, 'missing', 0, 10);
  assert.deepEqual(receiptInputErrors([corrected], sent), {});
  assert.equal(corrected.conforming, 10);
});
test('revisión detecta totales incompatibles y exige motivo antes de confirmar diferencias', () => {
  const overflow = updateReceiptQuantity({ ...initial, damaged: 3 }, 'missing', 9, 10);
  assert.match(
    receiptInputErrors([{ ...overflow, reason: 'Recuento pendiente.' }], sent)[
      'lines.0.conforming'
    ],
    /sumar 10/,
  );
  const partial = updateReceiptQuantity(initial, 'missing', 2, 10);
  assert.match(
    receiptInputErrors([{ ...partial, reason: '  ' }], sent)['lines.0.reason'],
    /Explica/,
  );
});

test('conteo parcial admite menos pendientes sin convertirlos en faltantes definitivos', () => {
  const partial = { ...initial, conforming: 4 };
  assert.deepEqual(receiptInputErrors([partial], sent, false), {});
  assert.ok(receiptInputErrors([partial], sent, true)['lines.0.conforming']);
  assert.ok(
    receiptInputErrors([{ ...partial, missing: 6, reason: 'Pendientes' }], sent, false)[
      'lines.0.missing'
    ],
  );
  assert.ok(
    receiptInputErrors([{ ...partial, conforming: 11 }], sent, false)['lines.0.conforming'],
  );
  assert.ok(receiptInputErrors([{ ...partial, conforming: 0 }], sent, false).lines);
});

test('conteos negativos y fraccionarios se rechazan antes de revisar la recepción', () => {
  for (const value of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    for (const field of ['conforming', 'damaged', 'wrong', 'missing']) {
      assert.ok(receiptInputErrors([{ ...initial, [field]: value }], sent)['lines.0.conforming']);
    }
  }
});

test('cero explícito concilia una pérdida total, una casilla vacía no confirma recepción', () => {
  const absent = { ...initial, conforming: '', missing: 10, reason: 'Ningún kit llegó.' };
  assert.match(receiptInputErrors([absent], sent)['lines.0.conforming'], /escribe 0/);
  assert.deepEqual(receiptInputErrors([{ ...absent, conforming: 0 }], sent), {});
  assert.ok(receiptInputErrors([{ ...initial, conforming: '' }], sent, false).lines);
});

test('un conteo parcial omite productos pendientes sin tratarlos como faltantes', () => {
  const second = { productId: 'frazada', quantity: 5 };
  const lines = [
    { ...initial, conforming: 2 },
    { ...initial, productId: second.productId, conforming: '' },
  ];
  assert.deepEqual(receiptInputErrors(lines, [...sent, second], false), {});
  assert.equal(receiptPayloadLines(lines)[1].conforming, 0);
});

test('los borradores legados conservan cifras de referencia y exigen confirmarlas antes de enviarlas', () => {
  const original = { lines: [initial], observation: 'Conteo guardado', final: false };
  const draft = reviewPriorReceiptCounts(original, sent);
  assert.equal(draft.lines[0].conforming, '');
  assert.equal(draft.lines[0].previousConforming, 10);
  assert.equal(original.lines[0].conforming, 10);
  assert.ok(receiptInputErrors(draft.lines, sent, false)['lines.0.conforming']);
  const changed = [{ ...draft.lines[0], conforming: 6 }];
  assert.deepEqual(receiptInputErrors(changed, sent, false), {});
  assert.deepEqual(receiptPayloadLines(changed), [{ ...initial, conforming: 6 }]);
  assert.equal(reviewPriorReceiptCounts(draft, sent), draft);
});
