import './request-form.css';
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, MapPin } from 'lucide-react';
import type { PageProps } from './types';
import { ApiError } from './api';
import { useDraft } from './useDraft';
import IntegerInput from './IntegerInput';
import RequestPopulation from './RequestPopulation';
import { CommunityDialog, revealInvalidControl } from './CommunityFeedback';
import { Alert, ConfirmDialog, ErrorBox, FieldError, Header, LineItems, Link, navigate } from './ui';
import { prepareRequestReview, relatedPendingRequests, requestDestination, requestReviewChanged, type RequestDraft, type RequestReview } from './request-draft';
import { QuickChips } from './QuickChips';

const situationPresets = ['Lluvias / inundación', 'Sismo', 'Incendio', 'Sin agua o luz', 'Vía bloqueada', 'Familias albergadas'] as const;
const extraNeedPresets = ['Medicinas', 'Colchones', 'Pañales', 'Lonas', 'Linternas'] as const;

const PointMap = lazy(() => import('./LocationPicker'));

export default function NewRequest(p: PageProps) {
  const { data } = p;
  const selectedEvent = new URLSearchParams(location.search).get('emergency');
  const routeEvent = data.emergencyAccessVersion
    ? selectedEvent && !['all', 'active', 'open', 'none'].includes(selectedEvent) ? selectedEvent : ''
    : data.activeEmergencyId ?? '';
  const draftKey = `${data.user.id}:request:${data.user.entityId}:${data.operationId ?? 'original'}:${routeEvent || 'none'}`;
  return <RequestForm key={draftKey} {...p} draftKey={draftKey} routeEvent={routeEvent}/>;
}

function RequestForm({ data, command, busy, draftKey, routeEvent }: PageProps & { draftKey: string; routeEvent: string }) {
  const initialEvent = data.emergencyAccessVersion
    ? data.emergencies.find(e => e.id === routeEvent && e.state === 'ACTIVA')?.id ?? ''
    : routeEvent;
  const legacyKey = data.communityAccessVersion ? `${data.user.id}:request:${data.user.entityId}` : `${data.user.id}:request:${data.activeEmergencyId}`;
  const community = data.communes.find(c => c.id === data.user.entityId);
  const [draft, setDraft, clearDraft, draftWarning, draftState] = useDraft<RequestDraft>(draftKey, {
    population: '', populationUnknown: true, situation: '', justification: '', duplicateReason: '', centerId: '', destinationVersion: community?.version, lines: [],
    emergencyId: initialEvent,
  }, { legacyKey, accepts: previous => {
    const destination = requestDestination(data, previous.centerId);
    return (previous.emergencyId || '') === routeEvent && Boolean(destination) &&
      (previous.destinationVersion === undefined || destination?.version === previous.destinationVersion);
  } });
  const [review, setReview] = useState<RequestReview>(), [error, setError] = useState<unknown>(), [reviewError, setReviewError] = useState<unknown>();
  const [dialog, setDialog] = useState<'destination' | 'event'>();
  const [mapRequested, requestMap] = useState(false);
  const [extraOpen, setExtraOpen] = useState(Boolean(draft.justification));
  const [step, setStep] = useState<1 | 2>(1);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const form = useRef<HTMLFormElement>(null), duplicateField = useRef<HTMLTextAreaElement>(null), sending = useRef(false);
  const destination = requestDestination(data, draft.centerId);
  const event = data.emergencies.find(e => e.id === draft.emergencyId);
  const related = relatedPendingRequests(data, draft);
  const duplicateError = reviewError instanceof ApiError && Boolean(reviewError.fields.duplicateReason);
  const staleReview = Boolean(review && requestReviewChanged(data, review));
  const selectedCount = draft.lines.filter(l => l.quantity > 0).length;

  useEffect(() => {
    if (!duplicateError) return;
    const frame = requestAnimationFrame(() => { duplicateField.current?.focus({ preventScroll: true }); duplicateField.current?.scrollIntoView({ block: 'nearest' }); });
    return () => cancelAnimationFrame(frame);
  }, [duplicateError]);

  function setQuantity(productId: string, nextQty: number) {
    const qty = Math.max(0, Math.min(1_000_000_000, Math.trunc(nextQty)));
    setDraft(previous => {
      const exists = previous.lines.some(line => line.productId === productId);
      if (qty === 0) return { ...previous, lines: previous.lines.filter(line => line.productId !== productId) };
      if (exists) return { ...previous, lines: previous.lines.map(item => item.productId === productId ? { ...item, quantity: qty } : item) };
      return { ...previous, lines: [...previous.lines, { productId, quantity: qty }] };
    });
  }
  function chooseDestination(centerId: string) { setDraft(previous => ({ ...previous, centerId, destinationVersion: requestDestination(data, centerId)?.version })); setDialog(undefined); }
  function goToStep2() {
    if (!draft.lines.some(line => line.quantity > 0)) {
      setError(new ApiError('Selecciona al menos un producto.', 422, { lines: 'Selecciona al menos un producto.' }));
      return;
    }
    setError(undefined);
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function check(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    if (step === 1) { goToStep2(); return; }
    const result = prepareRequestReview(data, draft);
    if (result.review) { setError(undefined); setReviewError(undefined); setReview(result.review); return; }
    const firstField = Object.keys(result.fields)[0];
    if (firstField === 'lines' || firstField?.startsWith('lines.')) setStep(1);
    else if (['population', 'centerId', 'emergencyId'].includes(firstField)) setDetailsOpen(true);
    setError(new ApiError('Revisa los campos señalados.', 422, result.fields));
    requestAnimationFrame(() => {
      const field = form.current?.elements.namedItem(firstField) as HTMLElement | null;
      const target = field?.focus ? field : document.getElementById(
        firstField === 'centerId' ? 'request-destination' : firstField === 'emergencyId' ? 'request-event' : 'request-products',
      );
      target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: 'nearest' });
    });
  }
  async function send() {
    if (!review || busy || sending.current) return;
    if (requestReviewChanged(data, review)) { setReviewError(new ApiError('El destino o el evento cambió. Vuelve a revisar la solicitud.', 409)); return; }
    sending.current = true; setReviewError(undefined);
    try {
      const result = await command('CREATE_REQUEST', { ...review.payload, ...(draft.duplicateReason.trim() ? { duplicateReason: draft.duplicateReason.trim() } : {}) }, { draftKeys: draftState.storageKeys, emergencyContext: review.payload.emergencyId ?? 'none' });
      clearDraft(); navigate(`/comuna/solicitudes/${result.id}`);
    } catch (error) { setReviewError(error); }
    finally { sending.current = false; }
  }

  const allowed = data.communityAccessVersion ? data.user.permissions?.includes('requests') : data.emergencies.some(e => e.id === data.activeEmergencyId && e.state === 'ACTIVA');
  return <><Header title="Solicitar ayuda" back="/comuna/solicitudes"/>
    {!allowed ? <Alert>Tu cuenta no puede registrar solicitudes en este momento.</Alert> : <form ref={form} className="request-entry" onSubmit={check} onInvalidCapture={revealInvalidControl}>
      <fieldset className="request-body" disabled={busy} aria-label="Datos de la solicitud">
        <div className="request-step-bar" aria-label="Paso actual">
          <button type="button" className={step === 1 ? 'active' : ''} onClick={() => setStep(1)}>1. Productos{selectedCount > 0 ? ` (${selectedCount})` : ''}</button>
          <button type="button" className={step === 2 ? 'active' : ''} onClick={goToStep2}>2. Situación</button>
        </div>
        {step === 1 && <fieldset className="request-catalog" id="request-products" tabIndex={-1}><legend>¿Qué necesitas?</legend>
          {data.products.map(product => {
            const index = draft.lines.findIndex(line => line.productId === product.id), line = draft.lines[index], qty = line?.quantity ?? 0;
            return <div className={`request-product${qty > 0 ? ' selected' : ''}`} key={product.id}>
              <div className="request-product-label"><strong>{product.name}</strong><small>{product.unit}</small></div>
              {qty === 0
                ? <button type="button" className="quick-chip" onClick={() => setQuantity(product.id, 1)}>+ Agregar</button>
                : <div className="qty-stepper">
                    <button type="button" aria-label={`Quitar ${product.name}`} onClick={() => setQuantity(product.id, qty - 1)}>−</button>
                    <IntegerInput id={`request-quantity-${product.id}`} name={`lines.${index}.quantity`} min={0} value={qty} onValueChange={value => setQuantity(product.id, Number(value || 0))} aria-label={`Cantidad de ${product.name}`} aria-describedby={`error-lines.${index}.quantity`}/>
                    <button type="button" aria-label={`Sumar ${product.name}`} onClick={() => setQuantity(product.id, qty + 1)}>+</button>
                    <button type="button" className="qty-boost" aria-label={`Sumar 5 ${product.name}`} onClick={() => setQuantity(product.id, qty + 5)}>+5</button>
                  </div>}
              {index >= 0 && <><FieldError error={error} field={`lines.${index}.quantity`}/><FieldError error={error} field={`lines.${index}.productId`}/></>}
            </div>;
          })}
          {draft.lines.filter(line => !data.products.some(product => product.id === line.productId)).map(line => <div className="request-missing-product" key={line.productId}><span>No disponible: {line.productId}</span><button type="button" className="btn text" onClick={() => setQuantity(line.productId, 0)}>Quitar</button></div>)}
          <FieldError error={error} field="lines"/>
          <details className="request-extra" open={extraOpen} onToggle={event => setExtraOpen(event.currentTarget.open)}>
            <summary>¿Necesitas otro artículo o nota?</summary>
            <QuickChips label="Otros artículos frecuentes" options={extraNeedPresets} value={draft.justification} multi onSelect={justification => setDraft({ ...draft, justification })}/>
            <label>Otro artículo o detalle<input maxLength={4000} placeholder="Ej. 20 pañales talla M, medicinas…" value={draft.justification} onChange={event => setDraft({ ...draft, justification: event.target.value })}/><FieldError error={error} field="justification"/></label>
          </details>
        </fieldset>}
        {step === 2 && <div className="request-essentials">
          <div className="request-situation-block">
            <label htmlFor="request-situation">¿Qué está pasando?</label>
            <QuickChips label="Situación rápida" options={situationPresets} value={draft.situation} multi onSelect={situation => setDraft({ ...draft, situation })}/>
            <input id="request-situation" name="situation" required maxLength={4000} placeholder="Toca arriba o escribe en una línea…" value={draft.situation} onChange={event => setDraft({ ...draft, situation: event.target.value })} aria-describedby="error-situation"/>
            <FieldError error={error} field="situation"/>
          </div>
          <div className="request-summary-line">
            <div><MapPin size={16} aria-hidden="true"/><span><strong>{destination?.name ?? 'Sin destino'}</strong> · Personas: {draft.populationUnknown ? 'Por confirmar' : draft.population || 'Por confirmar'}</span></div>
            <button type="button" className="btn text" onClick={() => setDetailsOpen(o => !o)}>{detailsOpen ? 'Listo' : 'Editar'}</button>
          </div>
          {detailsOpen && <div className="request-details-drawer">
            <RequestPopulation value={draft.population} unknown={draft.populationUnknown === true} change={population => setDraft({ ...draft, population })} setUnknown={populationUnknown => setDraft({ ...draft, populationUnknown })} error={error}/>
            <section className="request-destination" id="request-destination" tabIndex={-1} aria-label="Lugar de entrega"><div><MapPin size={18}/><div><span>Entrega</span><strong>{destination?.name ?? 'Selecciona un lugar'}</strong></div><button type="button" className="btn text" aria-label="Cambiar lugar de entrega" onClick={() => { requestMap(false); setDialog('destination'); }}>Cambiar</button></div><FieldError error={error} field="centerId"/></section>
            {data.emergencyAccessVersion && (draft.emergencyId || data.emergencies.some(e => e.state === 'ACTIVA')) && <div className="request-event" id="request-event" tabIndex={-1}><div><span>{event?.name ?? (draft.emergencyId ? 'Evento no disponible' : 'Sin evento')}</span><button type="button" className="btn text" aria-label={draft.emergencyId ? 'Cambiar evento relacionado' : undefined} onClick={() => setDialog('event')}>{draft.emergencyId ? 'Cambiar' : 'Vincular evento'}</button></div><FieldError error={error} field="emergencyId"/></div>}
          </div>}
          {related.length > 0 && <aside className="request-duplicates"><strong>Ya solicitaste estos productos</strong><div>{related.slice(0, 3).map(request => <Link key={request.id} to={`/comuna/solicitudes/${request.id}?emergency=${request.emergencyId ?? 'none'}`}>Ver {request.code}</Link>)}</div><label>Motivo adicional<textarea rows={2} maxLength={2000} value={draft.duplicateReason} onChange={event => setDraft({ ...draft, duplicateReason: event.target.value })}/></label></aside>}
        </div>}
      </fieldset>
      {draftWarning && <Alert tone="warning">{draftWarning}</Alert>}<ErrorBox error={error} reveal={false}/>
      <div className="request-entry-actions">
        {draftState.dirty && !draftWarning && <small role="status">{draftState.restored ? 'Borrador recuperado' : 'Borrador guardado'}</small>}
        {step === 1
          ? <button type="button" className="btn primary" disabled={busy} onClick={goToStep2}>Continuar{selectedCount > 0 ? ` (${selectedCount})` : ''}</button>
          : <button type="submit" className="btn primary" disabled={busy}>Enviar solicitud</button>}
      </div>
    </form>}
    {allowed && dialog && <CommunityDialog title={dialog === 'destination' ? 'Lugar de entrega' : 'Evento relacionado'} busy={busy} close={() => setDialog(undefined)}>
      {dialog === 'event' ? <>{draftState.dirty && <p className="field-hint">El borrador de este evento queda guardado al cambiar.</p>}
      <div className="request-place-options">{[{ id: '', name: 'Sin evento asociado' }, ...data.emergencies.filter(e => e.state === 'ACTIVA')].map(item => <button type="button" key={item.id} className="request-place-option" onClick={() => {
        setDialog(undefined);
        if (item.id === routeEvent) return;
        const params = new URLSearchParams(location.search);
        params.set('emergency', item.id || 'none');
        navigate(`${location.pathname}?${params}`);
      }}><span>{item.name}</span>{draft.emergencyId === item.id && <Check size={18}/>}</button>)}</div></> : <>
        <div className="request-place-options">{[...data.communes.filter(c => c.id === data.user.entityId).map(c => ({ ...c, centerId: '' })), ...(data.centers?.filter(c => c.active).map(c => ({ ...c, centerId: c.id })) ?? [])].map(place => <button type="button" className="request-place-option" key={place.id} onClick={() => chooseDestination(place.centerId)}><span><strong>{place.name}</strong>{place.geography?.reference && place.geography.reference !== place.name && <small>{place.geography.reference}</small>}</span>{draft.centerId === place.centerId && <Check size={18}/>}</button>)}</div>
        <details className="details request-destination-map" onToggle={event => { if (event.currentTarget.open) requestMap(true); }}>
          <summary>Ver mapa de lugares</summary>
          {mapRequested && <Suspense fallback={<p role="status">Cargando mapa…</p>}><PointMap caption={<strong>{destination?.name}</strong>} exitFullscreenOnSiteSelect map={data.map} point={destination?.position ?? null} focusKey={destination?.id} sites={data.centers?.filter(c => c.active) ?? []} selectedSiteId={draft.centerId} onSiteSelect={chooseDestination} context={community} administrativeArea={destination?.administrativeArea}/></Suspense>}
        </details>
      </>}
    </CommunityDialog>}
    {allowed && review && <ConfirmDialog title="Confirmar solicitud" label="Confirmar y enviar" busy={busy} confirmDisabled={staleReview} resultFocus="local" onClose={() => { setReview(undefined); setReviewError(undefined); }} onConfirm={send}>
      <div className="request-send-summary"><LineItems data={data} lines={review.payload.lines}/><p><MapPin size={18}/><strong>{review.destination.name}</strong></p>{review.destination.geography?.reference && review.destination.geography.reference !== review.destination.name && <small>{review.destination.geography.reference}</small>}{review.emergencyName && <small>{review.emergencyName}</small>}</div>
      {staleReview && <Alert tone="warning">El destino o el evento cambió. Vuelve a revisar antes de enviar.</Alert>}
      <ErrorBox error={reviewError} reveal={!duplicateError}/>{duplicateError && <label className="request-duplicate-reason">¿Por qué necesitas ayuda adicional?<textarea ref={duplicateField} rows={2} maxLength={2000} value={draft.duplicateReason} onChange={event => setDraft({ ...draft, duplicateReason: event.target.value })}/><FieldError error={reviewError} field="duplicateReason"/></label>}
    </ConfirmDialog>}
  </>;
}
