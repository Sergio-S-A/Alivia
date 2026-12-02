import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';

const source = readFileSync(new URL('../apps/web/src/donation-stock.ts', import.meta.url), 'utf8');
const compiled = transpileModule(source, {
  compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2022 },
}).outputText;
const { donationStockImpact, donationInputErrors } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
);
const stock = [{ productId: 'agua', physical: 800, reserved: 100, available: 700, cap: null }];
const offer = (quantity) => [{ productId: 'agua', quantity }];

test('agotamiento permite confirmar 700 de 700 y advierte que quedarán cero disponibles', () => {
  assert.deepEqual(donationInputErrors(stock, offer(700), offer(700)), {});
  const [impact] = donationStockImpact(stock, offer(700));
  assert.equal(impact.remaining, 0);
  assert.equal(impact.low, true);
  assert.equal(stock[0].available, 700);
  assert.equal(stock[0].reserved, 100);
});
test('stock bajo incluye exactamente el 10% restante y se recalcula al reducir el aporte', () => {
  assert.equal(donationStockImpact(stock, offer(630))[0].low, true);
  assert.equal(donationStockImpact(stock, offer(629))[0].low, false);
  assert.equal(donationStockImpact(stock, offer(600))[0].remaining, 100);
});
test('cada producto conserva su disponibilidad y se omiten aportes de cero', () => {
  const rows = [
    ...stock,
    { productId: 'carpa', physical: 50, reserved: 0, available: 50, cap: null },
  ];
  const impact = donationStockImpact(rows, [...offer(700), { productId: 'carpa', quantity: 0 }]);
  assert.equal(impact.length, 1);
  assert.equal(impact[0].productId, 'agua');
});
test('no se confirma una cantidad inválida, superior al aporte o al stock ni una propuesta vacía', () => {
  for (const quantity of [701, -1, 1.5, NaN])
    assert.ok(donationInputErrors(stock, offer(quantity), offer(700))['lines.0.quantity']);
  assert.ok(donationInputErrors(stock, offer(601), offer(600))['lines.0.quantity']);
  assert.ok(donationInputErrors(stock, offer(0), offer(700)).lines);
});
