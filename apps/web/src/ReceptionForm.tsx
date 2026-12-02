import { prepareEvidence } from '@alivia/contracts/evidence-browser.mjs';
import { useState } from 'react';
import type { Dispatch, Evidence, PageProps, Receipt } from './types';
import {
  Header,
  Panel,
  Alert,
  ErrorBox,
  FieldError,
  ConfirmDialog,
  Table,
  Cell,
  Badge,
  LineTable,
  productName,
  unit,
  date,
} from './ui';
import ReceiptExports from './ReceiptExports';
import { CommunityResult, revealInvalidControl } from './CommunityFeedback';
import { ReplacementAction } from './StabilizationActions';
import { useDraft } from './useDraft';
import IntegerInput from './IntegerInput';
import { ApiError } from './api';
import {
  receiptInputErrors,
  receiptNeedsCount,
  receiptPayloadLines,
  reviewPriorReceiptCounts,
  type ReceiptDraft,
} from './receipt-input';
import { QuickChips } from './QuickChips';

function remainingReceiptLines(dispatch: Dispatch, receipt?: Receipt) {
  return dispatch.lines.map((l) => {
    const previous = receipt?.lines.find((r) => r.productId === l.productId);
    const excluded = [...(dispatch.returns ?? []), ...(dispatch.losses ?? [])].reduce(
      (sum, e) => sum + (e.lines.find((x) => x.productId === l.productId)?.quantity ?? 0),
      0,
    );
    return {
      productId: l.productId,
      quantity:
        l.quantity -
        excluded -
        (previous ? previous.conforming + previous.damaged + previous.wrong + previous.missing : 0),
    };
  });
}
export function ReceiptDetail(p: PageProps & { id: string; embedded?: boolean }) {
  const [editCycle, setEditCycle] = useState(0),
    [message, setMessage] = useState('');
  const x = p.data.dispatches.find((x) => x.id === p.id),
    receipt = p.data.receipts.find((r) => r.dispatchId === p.id);
  const localCommand: PageProps['command'] = async (type, payload, options) => {
    setMessage('');
    const result = await p.command(type, payload, { ...options, feedback: 'local' });
    setMessage(result.message);
    return result;
  };
  if (!x) return <Alert>No se encontró un traslado accesible.</Alert>;
  const final = Boolean(receipt && receipt.final !== false);
  const ended = ['CANCELADO', 'RETIRO_IMPOSIBLE', 'DEVUELTO', 'CONCILIADO'].includes(x.state);
  const record = receipt && (
    <section className="receipt-record" aria-label={final ? 'Conteo final' : 'Conteo acumulado'}>
      <h2>{final ? 'Recepción finalizada' : 'Conteo registrado'}</h2>
      <p className="field-hint">
        {receipt.confirmedBy} · {date(receipt.confirmedAt)}
      </p>
      <ul className="cargo-lines">
        {receipt.lines.map((l) => (
          <li key={l.productId}>
            <span>
              {productName(p.data, l.productId)}
              <small>{unit(p.data, l.productId)}</small>
            </span>
            <div>
              <strong>{l.conforming}</strong>
              <small>
                {l.damaged + l.wrong + l.missing > 0
                  ? `${l.damaged + l.wrong + l.missing} con diferencias`
                  : 'Conformes'}
              </small>
            </div>
          </li>
        ))}
      </ul>
      <details className="details">
        <summary>Desglose del conteo</summary>
        <Table columns={['Producto', 'Conforme', 'Dañado', 'Equivocado', 'Faltante', 'Motivo']}>
          {receipt.lines.map((l) => (
            <tr key={l.productId}>
              <Cell label="Producto">
                {productName(p.data, l.productId)} · {unit(p.data, l.productId)}
              </Cell>
              <Cell label="Conforme">{l.conforming}</Cell>
              <Cell label="Dañado">{l.damaged}</Cell>
              <Cell label="Equivocado">{l.wrong}</Cell>
              <Cell label="Faltante">{l.missing}</Cell>
              <Cell label="Motivo">{l.reason || 'Sin diferencias'}</Cell>
            </tr>
          ))}
        </Table>
        {receipt.lines
          .filter((l) => l.excludedBeforeReceipt)
          .map((l) => (
            <p key={l.productId}>
              {productName(p.data, l.productId)}: {l.excludedBeforeReceipt}{' '}
              {unit(p.data, l.productId)} fuera del conteo por devolución o pérdida conciliada
              previamente.
            </p>
          ))}
      </details>
      {receipt.observation && <p>{receipt.observation}</p>}
      {(receipt.evidenceUrl || receipt.evidence) && (
        <a
          href={receipt.evidenceUrl ?? receipt.evidence?.data}
          download={receipt.evidenceName ?? receipt.evidence?.name}
        >
          Descargar evidencia: {receipt.evidenceName ?? receipt.evidence?.name}
        </a>
      )}
    </section>
  );
  return (
    <>
      {!p.embedded && (
        <Header
          title={`Recepción ${x.code}`}
          description={x.destination?.name}
          back="/comuna/recepciones"
          action={<Badge state={receipt?.state ?? x.state} />}
        />
      )}
      <CommunityResult message={message} />
      {final ? (
        <>
          {record}
          <ReplacementAction {...p} command={localCommand} receipt={receipt!} />
          {receipt!.lines.some((l) => l.replacement) && (
            <p className="receipt-replacement-status">Reposición vinculada autorizada.</p>
          )}
          <ReceiptExports dispatchId={x.id} />
        </>
      ) : !ended &&
        p.data.communityAccessVersion &&
        p.data.user.communityRole !== 'REPRESENTATIVE' &&
        !p.data.user.permissions?.includes('receipts') ? (
        <Alert>
          No tienes permiso de recepción para confirmar esta entrega. Pide al representante o a un
          recepcionista que la verifique.
        </Alert>
      ) : x.state === 'LLEGADA_REGISTRADA' ? (
        <ReceptionEntry
          key={`${x.id}:${editCycle}`}
          {...p}
          dispatch={x}
          receipt={receipt}
          restart={() => setEditCycle((c) => c + 1)}
          command={async (...args) => {
            const [type, payload, options] = args;
            const result = await localCommand(type, payload, options);
            setEditCycle((c) => c + 1);
            return result;
          }}
        />
      ) : (
        <>
          <Alert tone="warning">
            {ended
              ? 'El traslado finalizó sin una recepción registrada.'
              : x.withdrawnAt
                ? 'La brigada debe registrar la llegada antes de confirmar la recepción.'
                : 'La brigada asignada todavía debe retirar los productos.'}
          </Alert>
          <Panel title={ended ? 'Carga registrada' : 'Productos previstos'}>
            <LineTable
              data={p.data}
              lines={x.lines}
              label={x.withdrawnAt ? 'Retirado' : 'Autorizado'}
            />
          </Panel>
        </>
      )}
      {!final && record && (
        <details className="details">
          <summary>Ver conteo acumulado</summary>
          {record}
        </details>
      )}
    </>
  );
}
function ReceptionEntry(
  p: PageProps & { dispatch: Dispatch; receipt?: Receipt; restart: () => void },
) {
  const [originalReceipt] = useState(p.receipt);
  const stale = (originalReceipt?.version ?? 0) !== (p.receipt?.version ?? 0);
  const expected = remainingReceiptLines(p.dispatch, originalReceipt);
  const [savedDraft, setDraft, clearDraft, warning, draftState] = useDraft<ReceiptDraft>(
    `${p.data.user.id}:receipt:${p.dispatch.id}:${originalReceipt?.version ?? 0}`,
    {
      lines: expected.map((line) => ({
        productId: line.productId,
        conforming: line.quantity === 0 ? 0 : '',
        damaged: 0,
        wrong: 0,
        missing: 0,
        reason: '',
      })),
      observation: '',
      final: true,
      manualCount: true,
    },
  );
  const draft = reviewPriorReceiptCounts(savedDraft, expected);
  const [evidence, setEvidence] = useState<Evidence | undefined>(),
    [error, setError] = useState<unknown>(null),
    [review, setReview] = useState(false),
    [reviewError, setReviewError] = useState<unknown>(),
    [differences, setDifferences] = useState<string[]>([]);
  const change = (
    i: number,
    key: 'conforming' | 'damaged' | 'wrong' | 'missing' | 'reason',
    value: string | number,
  ) => {
    setDraft({
      ...draft,
      lines: draft.lines.map((line, index) => (index === i ? { ...line, [key]: value } : line)),
    });
  };
  async function upload(file?: File) {
    if (!file) {
      setEvidence(undefined);
      return;
    }
    try {
      const prepared = await prepareEvidence(file, 1048576);
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.readAsDataURL(prepared);
      });
      setError(null);
      setEvidence({ name: prepared.name, data });
    } catch (error) {
      setError(error);
    }
  }
  async function save() {
    try {
      await p.command(
        'RECEIVE',
        {
          id: p.dispatch.id,
          lines: receiptPayloadLines(draft.lines),
          final: draft.final,
          version: originalReceipt?.version ?? 0,
          observation: draft.observation,
          ...(evidence ? { evidence } : {}),
        },
        { draftKeys: draftState.storageKeys },
      );
      clearDraft();
      setReview(false);
    } catch (error) {
      setReviewError(error);
    }
  }
  return (
    <>
      {stale && (
        <Alert tone="warning">
          Otra persona actualizó el conteo. Tu borrador sigue intacto.{' '}
          <button type="button" className="btn secondary" onClick={p.restart}>
            Revisar el nuevo saldo
          </button>
        </Alert>
      )}
      <ErrorBox error={error} />
      {warning && <Alert tone="warning">{warning}</Alert>}
      <form
        className="community-receipt-form"
        onInvalidCapture={revealInvalidControl}
        onSubmit={(e) => {
          e.preventDefault();
          const fields = receiptInputErrors(draft.lines, expected, draft.final);
          if (Object.keys(fields).length) {
            setError(new ApiError('Revisa el conteo de la entrega.', 422, fields));
            return;
          }
          setError(null);
          setReviewError(undefined);
          setReview(true);
        }}
      >
        <Panel title="Registrar recepción">
          {draftState.dirty && !warning && (
            <p className="field-hint" role="status">
              {draftState.restored ? 'Borrador recuperado.' : 'Borrador guardado.'}
            </p>
          )}
          <label>
            Tipo de conteo
            <select
              value={draft.final ? 'final' : 'partial'}
              onChange={(e) => {
                setDraft({ ...draft, final: e.target.value === 'final' });
              }}
            >
              <option value="final">Conteo final</option>
              <option value="partial">Conteo parcial</option>
            </select>
          </label>
          {draft.lines.map((l, i) => {
            const pending = expected.find((line) => line.productId === l.productId)?.quantity;
            const countRequired =
              pending !== undefined && receiptNeedsCount(l, pending, draft.final);
            const priorCount = l.conforming === '' ? l.previousConforming : undefined;
            const hasDifferences = l.damaged + l.wrong + l.missing > 0;
            const fieldIssue =
              error instanceof ApiError &&
              Object.keys(error.fields).some(
                (key) => key.startsWith(`lines.${i}.`) && key !== `lines.${i}.conforming`,
              );
            return (
              <div
                className="receipt-product"
                role="group"
                tabIndex={-1}
                aria-label={productName(p.data, l.productId)}
                key={l.productId}
              >
                <strong>
                  {productName(p.data, l.productId)} · {pending ?? 0} {unit(p.data, l.productId)}{' '}
                  por contar
                </strong>
                {pending !== 0 && (
                  <div className="receipt-count-row">
                    <label className="receipt-conforming">
                      Recibido conforme
                      <IntegerInput
                        aria-label={`Conformes: ${productName(p.data, l.productId)}`}
                        aria-describedby={[
                          `error-lines.${i}.conforming`,
                          priorCount !== undefined ? `prior-receipt-count-${i}` : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        max={pending}
                        required={countRequired}
                        value={l.conforming}
                        onValueChange={(value) =>
                          change(i, 'conforming', value === '' ? '' : Number(value))
                        }
                      />
                      {priorCount !== undefined && (
                        <small id={`prior-receipt-count-${i}`}>
                          Borrador anterior: {priorCount}.
                        </small>
                      )}
                      <FieldError error={error} field={`lines.${i}.conforming`} />
                    </label>
                    {pending && pending > 0 && (
                      <button
                        type="button"
                        className={`quick-chip${l.conforming === pending ? ' active' : ''}`}
                        onClick={() => change(i, 'conforming', pending)}
                      >
                        Conté los {pending}
                      </button>
                    )}
                  </div>
                )}
                <details
                  className="receipt-differences"
                  open={hasDifferences || fieldIssue || differences.includes(l.productId)}
                  onToggle={(event) => {
                    const open = event.currentTarget.open;
                    setDifferences((current) =>
                      open
                        ? current.includes(l.productId)
                          ? current
                          : [...current, l.productId]
                        : current.filter((id) => id !== l.productId),
                    );
                  }}
                >
                  <summary>
                    {hasDifferences ? 'Diferencias registradas' : 'Registrar diferencias'}
                  </summary>
                  <div className="receipt-fields">
                    {(['damaged', 'wrong', 'missing'] as const).map((key, index) => (
                      <label key={key}>
                        {['Dañados', 'Equivocados', 'Faltantes'][index]}
                        <IntegerInput
                          aria-label={`${['Dañados', 'Equivocados', 'Faltantes definitivos'][index]}: ${productName(p.data, l.productId)}`}
                          max={key === 'missing' && !draft.final ? 0 : pending}
                          validationMessage={
                            key === 'missing' && !draft.final
                              ? 'Los faltantes definitivos se registran al finalizar la recepción.'
                              : undefined
                          }
                          value={l[key]}
                          onValueChange={(value) => change(i, key, Number(value))}
                        />
                        <FieldError error={error} field={`lines.${i}.${key}`} />
                      </label>
                    ))}
                  </div>
                  {hasDifferences && (
                    <>
                      <QuickChips
                        label="Motivos de diferencia"
                        options={['Llegó dañado', 'Faltaron unidades', 'Producto equivocado']}
                        value={l.reason}
                        onSelect={(reason) => change(i, 'reason', reason)}
                      />
                      <label>
                        Motivo
                        <input
                          required
                          maxLength={2000}
                          value={l.reason}
                          onChange={(e) => change(i, 'reason', e.target.value)}
                        />
                        <FieldError error={error} field={`lines.${i}.reason`} />
                      </label>
                    </>
                  )}
                </details>
              </div>
            );
          })}
          <FieldError error={error} field="lines" />
          <section className="receipt-evidence-section" aria-label="Evidencia y observación">
            <div className="receipt-evidence-header">
              <h3>Foto de evidencia y observación (opcional)</h3>
              <p className="field-hint">
                Toma una foto al recibir el pedido o adjunta un comprobante para validar la entrega.
              </p>
            </div>
            <div className="receipt-evidence-inputs">
              <label>
                Tomar foto con cámara (se optimiza automáticamente)
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void upload(e.target.files?.[0])}
                />
              </label>
              <label>
                Adjuntar imagen o PDF (máx. 1 MB)
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={(e) => void upload(e.target.files?.[0])}
                />
              </label>
            </div>
            {evidence && (
              <div className="receipt-evidence-preview" role="status">
                {evidence.data.startsWith('data:image/') && (
                  <img src={evidence.data} alt={`Vista previa de ${evidence.name}`} />
                )}
                <div>
                  <strong>{evidence.name}</strong>
                  <small>Evidencia lista para enviar</small>
                </div>
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => setEvidence(undefined)}
                >
                  Quitar
                </button>
              </div>
            )}
            <label>
              Observación
              <textarea
                rows={2}
                maxLength={4000}
                placeholder="Ej. Llegó completo y en buen estado en el punto de recepción."
                value={draft.observation}
                onChange={(e) => setDraft({ ...draft, observation: e.target.value })}
              />
            </label>
          </section>
          <div className="receipt-submit-actions">
            <button id="operation-primary" className="btn primary" disabled={p.busy || stale}>
              Confirmar recepción
            </button>
          </div>
        </Panel>
      </form>
      {review && (
        <ConfirmDialog
          title={draft.final ? 'Finalizar recepción' : 'Guardar conteo parcial'}
          label="Confirmar"
          busy={p.busy}
          onClose={() => {
            setReview(false);
            if (reviewError) setError(reviewError);
          }}
          onConfirm={save}
          resultFocus="local"
          confirmDisabled={stale}
        >
          <ErrorBox error={reviewError} />
          {draft.lines.map((l) => (
            <p key={l.productId}>
              <strong>{productName(p.data, l.productId)}</strong>
              {!draft.final && l.conforming === '' && !l.damaged && !l.wrong
                ? ' · Sin conteo.'
                : ` · ${l.conforming || 0} conformes${l.damaged + l.wrong + l.missing > 0 ? `, ${l.damaged + l.wrong + l.missing} con diferencia` : ''}.`}
            </p>
          ))}
        </ConfirmDialog>
      )}
    </>
  );
}
