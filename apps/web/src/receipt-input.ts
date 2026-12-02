import type { Line, ReceiptLine } from './types';

export type ReceiptQuantity = 'conforming' | 'damaged' | 'missing' | 'wrong';

type ReceiptDraftLine = Omit<ReceiptLine, 'conforming'> & {
  conforming: number | '';
  previousConforming?: number;
};
export type ReceiptDraft = {
  lines: ReceiptDraftLine[];
  observation: string;
  final: boolean;
  manualCount?: true;
};

export function reviewPriorReceiptCounts(draft: ReceiptDraft, sent: Line[]): ReceiptDraft {
  if (draft.manualCount) return draft;
  return {
    ...draft,
    manualCount: true,
    lines: draft.lines.map((line) => ({
      ...line,
      previousConforming: typeof line.conforming === 'number' ? line.conforming : undefined,
      conforming: sent.find((item) => item.productId === line.productId)?.quantity === 0 ? 0 : '',
    })),
  };
}

export function receiptNeedsCount(
  line: ReceiptDraftLine,
  expected: number,
  final: boolean,
): boolean {
  return expected > 0 && (final || (line.previousConforming ?? 0) > 0);
}

export function receiptPayloadLines(lines: ReceiptDraftLine[]): ReceiptLine[] {
  return lines.map(({ productId, conforming, damaged, wrong, missing, reason }) => ({
    productId,
    conforming: conforming === '' ? 0 : conforming,
    damaged,
    wrong,
    missing,
    reason,
  }));
}

export function updateReceiptQuantity(
  line: ReceiptLine,
  field: ReceiptQuantity,
  value: number,
  expected: number,
): ReceiptLine {
  const updated = { ...line, [field]: value };
  if (field === 'conforming')
    updated.missing = Math.max(0, expected - updated.conforming - updated.damaged - updated.wrong);
  else
    updated.conforming = Math.max(0, expected - updated.damaged - updated.missing - updated.wrong);
  return updated;
}

export function receiptInputErrors(
  lines: ReceiptDraftLine[],
  sent: Line[],
  final = true,
): Record<string, string> {
  const fields: Record<string, string> = {};
  lines.forEach((line, i) => {
    const expected = sent.find((item) => item.productId === line.productId)?.quantity;
    const quantities = [
      line.conforming === '' ? 0 : line.conforming,
      line.damaged,
      line.missing,
      line.wrong,
    ];
    const counted = quantities.reduce((total, value) => total + value, 0);
    if (
      expected === undefined ||
      !quantities.every((value) => Number.isSafeInteger(value) && value >= 0) ||
      counted > expected ||
      (final && counted !== expected)
    ) {
      fields[`lines.${i}.conforming`] = final
        ? `Conformes + dañados + faltantes + equivocados debe sumar ${expected ?? 'la cantidad enviada'}.`
        : `El conteo no puede superar los ${expected ?? 'productos'} pendientes.`;
    }
    if (
      line.conforming === '' &&
      expected !== undefined &&
      receiptNeedsCount(line, expected, final)
    ) {
      fields[`lines.${i}.conforming`] =
        'Escribe la cantidad comprobada. Si no hubo unidades conformes, escribe 0.';
    }
    if (!final && line.missing !== 0)
      fields[`lines.${i}.missing`] =
        'Los faltantes definitivos se registran al finalizar la recepción.';
    if (line.damaged + line.missing + line.wrong > 0 && !line.reason.trim())
      fields[`lines.${i}.reason`] = 'Explica la diferencia de este producto.';
  });
  if (!final && !lines.some((line) => Number(line.conforming) + line.damaged + line.wrong > 0))
    fields.lines = 'Registra al menos un producto recibido para guardar una entrega parcial.';
  return fields;
}
