import type { Line, Stock } from './types';

export function donationStockImpact(stock: Stock[], lines: Line[]) {
  return lines
    .filter((line) => line.quantity > 0)
    .map((line) => {
      const available = stock.find((item) => item.productId === line.productId)?.available ?? 0;
      const remaining = available - line.quantity;
      return { ...line, available, remaining, low: remaining >= 0 && remaining <= available * 0.1 };
    });
}

export function donationInputErrors(stock: Stock[], lines: Line[], proposed: Line[]) {
  const errors: Record<string, string> = {};
  lines.forEach((line, i) => {
    const maximum = Math.min(
      proposed.find((item) => item.productId === line.productId)?.quantity ?? 0,
      stock.find((item) => item.productId === line.productId)?.available ?? 0,
    );
    if (!Number.isInteger(line.quantity) || line.quantity < 0 || line.quantity > maximum)
      errors[`lines.${i}.quantity`] = `Indica una cantidad entera entre 0 y ${maximum}.`;
  });
  if (!lines.some((line) => line.quantity > 0))
    errors.lines = 'Acepta al menos un producto o rechaza la propuesta indicando el motivo.';
  return errors;
}
