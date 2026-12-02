import { useState } from 'react';
import type { Line, PageProps, Request } from './types';
import { CommunityDialog, CommunityResult, revealInvalidControl } from './CommunityFeedback';
import { Alert, ErrorBox, FieldError, LineTable } from './ui';
import IntegerInput from './IntegerInput';
import RequestPopulation from './RequestPopulation';
import { useDraft } from './useDraft';

export default function RequestCorrection(p: PageProps & { request: Request; compact?: boolean }) {
  const [original, setOriginal] = useState<Request | null>(null),
    [message, setMessage] = useState('');
  if (
    (p.data.communityAccessVersion && !p.data.user.permissions?.includes('requests')) ||
    (p.request.emergencyId != null &&
      p.data.emergencies.find((e) => e.id === p.request.emergencyId)?.state !== 'ACTIVA')
  )
    return null;
  return (
    <div className="request-correction">
      <button
        type="button"
        className="btn secondary"
        disabled={p.busy}
        onClick={() => {
          setMessage('');
          setOriginal(structuredClone(p.request));
        }}
      >
        Corregir solicitud
      </button>
      <CommunityResult message={message} />
      {original && (
        <CommunityDialog
          title={`Corregir ${original.code}`}
          busy={p.busy}
          close={() => setOriginal(null)}
        >
          <CorrectionEditor
            {...p}
            original={original}
            cancel={() => setOriginal(null)}
            saved={(text) => {
              setOriginal(null);
              setMessage(text);
            }}
          />
        </CommunityDialog>
      )}
    </div>
  );
}

function CorrectionEditor(
  p: PageProps & {
    request: Request;
    original: Request;
    cancel: () => void;
    saved: (message: string) => void;
  },
) {
  const version = p.original.version ?? 1;
  const draftId = `${p.data.user.id}:AMEND_REQUEST:${p.original.id}:${version}`;
  const [draft, setDraft, clear, warning] = useDraft(draftId, {
    populationUnknown: p.original.population === null,
    values: {
      population: p.original.population?.toString() ?? '',
      situation: p.original.situation,
      justification: p.original.justification,
    },
    lines: p.original.lines.map((l) => ({ ...l })),
    reason: '',
  });
  const [extraOpen, setExtraOpen] = useState(Boolean(draft.values.justification));
  const [review, setReview] = useState(false),
    [error, setError] = useState<unknown>();
  const stale = (p.request.version ?? 1) !== version;
  const edit = (key: keyof typeof draft.values, value: string) =>
    setDraft((previous) => ({ ...previous, values: { ...previous.values, [key]: value } }));
  const quantity = (index: number, value: number) =>
    setDraft((previous) => ({
      ...previous,
      lines: previous.lines.map((l, i) => (i === index ? { ...l, quantity: value } : l)),
    }));
  const available = p.data.products.filter(
    (product) => !draft.lines.some((l) => l.productId === product.id),
  );
  async function save() {
    setError(undefined);
    try {
      const result = await p.command(
        'AMEND_REQUEST',
        {
          id: p.original.id,
          version,
          population: draft.populationUnknown ? null : Number(draft.values.population),
          situation: draft.values.situation,
          justification: draft.values.justification,
          reason: draft.reason,
          lines: draft.lines.filter((l) => l.quantity > 0),
        },
        { draftKeys: [`alivia:draft:${draftId}`], feedback: 'local' },
      );
      clear();
      p.saved(result.message);
    } catch (error) {
      setError(error);
    }
  }
  return (
    <>
      <ErrorBox error={error} />
      {warning && <Alert tone="warning">{warning}</Alert>}
      {stale && (
        <Alert tone="warning">
          La solicitud cambió. Tu borrador se conserva; cierra y vuelve a abrir para revisar la
          versión actual.
        </Alert>
      )}
      {review ? (
        <div className="correction-review">
          <p>
            Personas afectadas:{' '}
            {draft.populationUnknown ? 'Por confirmar' : draft.values.population}
          </p>
          <p>{draft.values.situation}</p>
          {draft.values.justification && <p>{draft.values.justification}</p>}
          <LineTable
            data={p.data}
            lines={draft.lines.filter((l) => l.quantity > 0)}
            label="Cantidad solicitada"
          />
          <p>Motivo: {draft.reason}</p>
          <div className="form-actions">
            <button className="btn secondary" disabled={p.busy} onClick={() => setReview(false)}>
              Volver a editar
            </button>
            <button className="btn primary" disabled={p.busy || stale} onClick={() => void save()}>
              {p.busy ? 'Guardando…' : 'Confirmar cambios'}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="community-form"
          onInvalidCapture={revealInvalidControl}
          onSubmit={(event) => {
            event.preventDefault();
            setError(undefined);
            setReview(true);
          }}
        >
          <div className="form-grid">
            <RequestPopulation
              value={draft.values.population}
              unknown={Boolean(draft.populationUnknown)}
              change={(value) => edit('population', value)}
              setUnknown={(populationUnknown) =>
                setDraft((previous) => ({ ...previous, populationUnknown }))
              }
              onUpdate={({ population, populationUnknown }) =>
                setDraft((previous) => ({
                  ...previous,
                  populationUnknown,
                  values: { ...previous.values, population },
                }))
              }
              error={error}
            />
            <label className="full">
              ¿Qué está pasando?
              <textarea
                required
                maxLength={4000}
                value={draft.values.situation}
                onChange={(e) => edit('situation', e.target.value)}
              />
            </label>
          </div>
          <details open={extraOpen} onToggle={(event) => setExtraOpen(event.currentTarget.open)}>
            <summary>Detalle adicional (opcional)</summary>
            <label>
              Qué más necesitan saber las ONG
              <textarea
                maxLength={4000}
                value={draft.values.justification}
                onChange={(e) => edit('justification', e.target.value)}
              />
              <FieldError error={error} field="justification" />
            </label>
          </details>
          <div className="correction-products">
            {draft.lines.map((line: Line, index: number) => {
              const balance = p.request.balance.find((b) => b.productId === line.productId),
                minimum = Math.max(balance?.approved ?? 0, balance?.received ?? 0);
              const product = p.data.products.find((product) => product.id === line.productId);
              return (
                <label key={line.productId}>
                  {product?.name}
                  <small>
                    {product?.unit}
                    {minimum > 0 ? ` · mínimo comprometido: ${minimum}` : ''}
                  </small>
                  <IntegerInput
                    required
                    min={minimum}
                    value={line.quantity}
                    onValueChange={(value) => quantity(index, Number(value))}
                  />
                  <FieldError error={error} field={`lines.${index}.quantity`} />
                </label>
              );
            })}
          </div>
          {available.length > 0 && (
            <label>
              Añadir producto
              <select
                value=""
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    lines: [...draft.lines, { productId: e.target.value, quantity: 0 }],
                  })
                }
              >
                <option value="">Selecciona un producto</option>
                {available.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Motivo del cambio
            <textarea
              required
              maxLength={2000}
              value={draft.reason}
              onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
            />
            <FieldError error={error} field="reason" />
          </label>
          <div className="form-actions">
            <button type="button" className="btn secondary" disabled={p.busy} onClick={p.cancel}>
              Cancelar
            </button>
            <button className="btn primary" disabled={p.busy || stale}>
              Revisar cambios
            </button>
          </div>
        </form>
      )}
    </>
  );
}
