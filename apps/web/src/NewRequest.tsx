import './request-form.css';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, MapPin, Save, Search, X } from 'lucide-react';
import type { PageProps } from './types';
import { ApiError } from './api';
import { useDraft } from './useDraft';
import IntegerInput from './IntegerInput';
import RequestPopulation from './RequestPopulation';
import { CommunityDialog, revealInvalidControl } from './CommunityFeedback';
import { Alert, ConfirmDialog, ErrorBox, FieldError, Header, LineItems, navigate, num } from './ui';
import {
  prepareRequestReview,
  requestDestination,
  requestReviewChanged,
  type RequestDraft,
  type RequestReview,
} from './request-draft';
import { QuickChips } from './QuickChips';
import {
  composeSituationValue,
  OTHER_SITUATION_OPTION,
  parseSituationValue,
  situationPresets,
} from './situation-selection';
import { ListPagination } from './ListPagination';

const extraNeedPresets = ['Medicinas', 'Colchones', 'Pañales', 'Lonas', 'Linternas'] as const;
const CATALOG_PAGE_SIZE = 10;

const PointMap = lazy(() => import('./LocationPicker'));

function formatSavedTime(iso: string | null) {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export default function NewRequest(p: PageProps) {
  const { data } = p;
  const routeEvent = data.emergencyAccessVersion ? '' : (data.activeEmergencyId ?? '');
  const draftKey = `${data.user.id}:request:${data.user.entityId}:${data.operationId ?? 'original'}:${routeEvent || 'none'}`;
  return <RequestForm key={draftKey} {...p} draftKey={draftKey} routeEvent={routeEvent} />;
}

function RequestForm({
  data,
  command,
  busy,
  draftKey,
  routeEvent,
}: PageProps & { draftKey: string; routeEvent: string }) {
  const initialEvent = data.emergencyAccessVersion
    ? (data.emergencies.find((e) => e.id === routeEvent && e.state === 'ACTIVA')?.id ?? '')
    : routeEvent;
  const legacyKey = data.communityAccessVersion
    ? `${data.user.id}:request:${data.user.entityId}`
    : `${data.user.id}:request:${data.activeEmergencyId}`;
  const community = data.communes.find((c) => c.id === data.user.entityId);

  const [draft, setDraft, clearDraft, draftWarning, draftState] = useDraft<RequestDraft>(
    draftKey,
    {
      population: '',
      populationUnknown: true,
      situation: '',
      justification: '',
      duplicateReason: '',
      centerId: '',
      destinationVersion: community?.version,
      lines: [],
      emergencyId: initialEvent,
    },
    {
      legacyKey,
      accepts: (previous) => {
        const destination = requestDestination(data, previous.centerId);
        return (
          (previous.emergencyId || '') === routeEvent &&
          Boolean(destination) &&
          (previous.destinationVersion === undefined ||
            destination?.version === previous.destinationVersion)
        );
      },
    },
  );

  const [review, setReview] = useState<RequestReview>();
  const [error, setError] = useState<unknown>();
  const [reviewError, setReviewError] = useState<unknown>();
  const [dialog, setDialog] = useState<'destination'>();
  const [mapRequested, requestMap] = useState(false);
  const [extraOpen, setExtraOpen] = useState(Boolean(draft.justification));
  const [step, setStep] = useState<1 | 2>(1);
  const [editingQty, setEditingQty] = useState<Record<string, string>>({});
  const [manualSaved, setManualSaved] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogFilter, setCatalogFilter] = useState<string>('all');
  const [catalogPage, setCatalogPage] = useState(1);

  const initialSituation = parseSituationValue(draft.situation);
  const [otherSituationOpen, setOtherSituationOpen] = useState(initialSituation.hasOther);
  const [otherSituationText, setOtherSituationText] = useState(initialSituation.otherText);

  const form = useRef<HTMLFormElement>(null);
  const duplicateField = useRef<HTMLTextAreaElement>(null);
  const otherSituationInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);

  const destination = requestDestination(data, draft.centerId);
  const duplicateError =
    reviewError instanceof ApiError && Boolean(reviewError.fields.duplicateReason);
  const staleReview = Boolean(review && requestReviewChanged(data, review));
  const selectedLines = useMemo(
    () => draft.lines.filter((line) => line.quantity > 0),
    [draft.lines],
  );
  const selectedCount = selectedLines.length;
  const totalSelectedUnits = useMemo(
    () => selectedLines.reduce((sum, line) => sum + line.quantity, 0),
    [selectedLines],
  );
  const parsedSituation = parseSituationValue(draft.situation);

  const catalogCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of data.products) {
      const cat = product.category?.trim();
      if (!cat) continue;
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [data.products]);

  const selectedProductIds = useMemo(
    () => new Set(selectedLines.map((line) => line.productId)),
    [selectedLines],
  );

  const filteredProducts = useMemo(() => {
    const query = catalogQuery.trim().toLocaleLowerCase('es');
    return data.products.filter((product) => {
      if (catalogFilter === 'selected' && !selectedProductIds.has(product.id)) return false;
      if (
        catalogFilter !== 'all' &&
        catalogFilter !== 'selected' &&
        (product.category?.trim() ?? '') !== catalogFilter
      ) {
        return false;
      }
      if (!query) return true;
      return `${product.name} ${product.unit} ${product.category ?? ''}`
        .toLocaleLowerCase('es')
        .includes(query);
    });
  }, [catalogFilter, catalogQuery, data.products, selectedProductIds]);

  const totalCatalogPages = Math.max(1, Math.ceil(filteredProducts.length / CATALOG_PAGE_SIZE));
  const currentCatalogPage = Math.min(catalogPage, totalCatalogPages);
  const visibleProducts = useMemo(() => {
    const start = (currentCatalogPage - 1) * CATALOG_PAGE_SIZE;
    return filteredProducts.slice(start, start + CATALOG_PAGE_SIZE);
  }, [filteredProducts, currentCatalogPage]);

  function handleCatalogSearch(nextQuery: string) {
    setCatalogQuery(nextQuery);
    setCatalogPage(1);
  }

  function toggleSituationPreset(option: string) {
    setManualSaved(false);
    const exists = parsedSituation.selectedPresets.includes(option);
    const nextPresets = exists
      ? parsedSituation.selectedPresets.filter((item) => item !== option)
      : [...parsedSituation.selectedPresets, option];
    setDraft((previous) => ({
      ...previous,
      situation: composeSituationValue(nextPresets, otherSituationOpen, otherSituationText),
    }));
  }

  function toggleOtherSituation() {
    setManualSaved(false);
    const nextOpen = !otherSituationOpen;
    setOtherSituationOpen(nextOpen);
    if (!nextOpen) {
      setOtherSituationText('');
      setDraft((previous) => ({
        ...previous,
        situation: composeSituationValue(parsedSituation.selectedPresets, false, ''),
      }));
    } else {
      requestAnimationFrame(() => otherSituationInput.current?.focus({ preventScroll: true }));
    }
  }

  function updateOtherSituationText(nextText: string) {
    setManualSaved(false);
    setOtherSituationText(nextText);
    setDraft((previous) => ({
      ...previous,
      situation: composeSituationValue(parsedSituation.selectedPresets, true, nextText),
    }));
  }

  useEffect(() => {
    if (!duplicateError) return;
    const frame = requestAnimationFrame(() => {
      duplicateField.current?.focus({ preventScroll: true });
      duplicateField.current?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [duplicateError]);

  function clearEditing(productId: string) {
    setEditingQty((prev) => {
      if (!(productId in prev)) return prev;
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  }

  function setQuantity(productId: string, nextQty: number) {
    clearEditing(productId);
    setManualSaved(false);
    const qty = Math.max(0, Math.min(1_000_000_000, Math.trunc(nextQty)));
    setDraft((previous) => {
      const exists = previous.lines.some((line) => line.productId === productId);
      if (qty === 0) {
        return {
          ...previous,
          lines: previous.lines.filter((line) => line.productId !== productId),
        };
      }
      if (exists) {
        return {
          ...previous,
          lines: previous.lines.map((item) =>
            item.productId === productId ? { ...item, quantity: qty } : item,
          ),
        };
      }
      return { ...previous, lines: [...previous.lines, { productId, quantity: qty }] };
    });
  }

  function handleManualQuantity(productId: string, raw: string) {
    setManualSaved(false);
    if (raw === '' || raw === '0') {
      setEditingQty((prev) => ({ ...prev, [productId]: raw }));
      return;
    }
    setQuantity(productId, Number(raw));
  }

  function handleQuantityBlur(productId: string) {
    if (!(productId in editingQty)) return;
    const raw = editingQty[productId];
    clearEditing(productId);
    if (raw === '' || Number(raw) <= 0) setQuantity(productId, 0);
  }

  function saveDraftExplicitly() {
    draftState.saveNow();
    setManualSaved(true);
  }

  function chooseDestination(centerId: string) {
    setManualSaved(false);
    setDraft((previous) => ({
      ...previous,
      centerId,
      destinationVersion: requestDestination(data, centerId)?.version,
    }));
    setDialog(undefined);
  }

  function goToStep2(e?: { preventDefault?: () => void }) {
    e?.preventDefault?.();
    if (!draft.lines.some((line) => line.quantity > 0)) {
      setError(
        new ApiError('Selecciona al menos un producto.', 422, {
          lines: 'Selecciona al menos un producto.',
        }),
      );
      return;
    }
    // Persist the draft quietly in the background when moving to Step 2.
    draftState.saveNow();
    setError(undefined);
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function check(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step === 1) {
      goToStep2();
      return;
    }
    const result = prepareRequestReview(data, draft);
    if (result.review) {
      setError(undefined);
      setReviewError(undefined);
      setReview(result.review);
      return;
    }
    const firstField = Object.keys(result.fields)[0];
    if (firstField === 'lines' || firstField?.startsWith('lines.')) setStep(1);
    setError(new ApiError('Revisa los campos señalados.', 422, result.fields));
    requestAnimationFrame(() => {
      const field = form.current?.elements.namedItem(firstField) as HTMLElement | null;
      const target = field?.focus
        ? field
        : document.getElementById(
            firstField === 'centerId'
              ? 'request-destination'
              : firstField === 'emergencyId'
                ? 'request-event'
                : firstField === 'situation'
                  ? 'request-situation-group'
                  : 'request-products',
          );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
    });
  }

  async function send() {
    if (!review || busy || sending.current) return;
    if (requestReviewChanged(data, review)) {
      setReviewError(
        new ApiError('El destino o el evento cambió. Vuelve a revisar la solicitud.', 409),
      );
      return;
    }
    sending.current = true;
    setReviewError(undefined);
    const submitRequest = (extraReason?: string) =>
      command(
        'CREATE_REQUEST',
        { ...review.payload, ...(extraReason ? { duplicateReason: extraReason } : {}) },
        {
          draftKeys: draftState.storageKeys,
          emergencyContext: review.payload.emergencyId ?? 'none',
        },
      );
    try {
      await submitRequest(draft.duplicateReason.trim() || undefined);
      clearDraft();
      navigate('/comuna/dashboard');
    } catch (reason) {
      setReviewError(reason);
    } finally {
      sending.current = false;
    }
  }

  const allowed = data.communityAccessVersion ? data.user.permissions?.includes('requests') : true;
  const savedTime = formatSavedTime(draftState.savedAt);
  const draftStatusText = draftWarning
    ? ''
    : manualSaved
      ? `Borrador guardado${savedTime ? ` · ${savedTime}` : ''}`
      : draftState.dirty
        ? draftState.restored
          ? `Borrador recuperado${savedTime ? ` · ${savedTime}` : ''}`
          : `Borrador actualizado automáticamente${savedTime ? ` · ${savedTime}` : ''}`
        : 'Tus avances se guardan automáticamente en este dispositivo.';

  return (
    <div className="focused-form-shell request-form-shell">
      <Header title="Solicitar ayuda" back="/comuna/solicitudes" />
      {!allowed ? (
        <Alert>Tu cuenta no puede registrar solicitudes en este momento.</Alert>
      ) : (
        <form
          ref={form}
          className="request-workspace-grid"
          onSubmit={check}
          onInvalidCapture={revealInvalidControl}
        >
          <section className="request-entry">
            <fieldset className="request-body" disabled={busy} aria-label="Datos de la solicitud">
              <div className="request-step-bar" aria-label="Paso actual">
                <button
                  type="button"
                  className={step === 1 ? 'active' : ''}
                  onClick={() => setStep(1)}
                >
                  Paso 1 de 2 · Productos{selectedCount > 0 ? ` (${selectedCount})` : ''}
                </button>
                <button type="button" className={step === 2 ? 'active' : ''} onClick={goToStep2}>
                  Paso 2 de 2 · Situación
                </button>
              </div>

              {step === 1 && (
                <fieldset className="request-catalog" id="request-products" tabIndex={-1}>
                  <div className="request-catalog-header">
                    <legend>¿Qué necesitas?</legend>
                    <label className="request-catalog-search">
                      <Search size={15} aria-hidden="true" />
                      <input
                        type="search"
                        value={catalogQuery}
                        onChange={(event) => handleCatalogSearch(event.target.value)}
                        placeholder="Buscar producto…"
                        aria-label="Buscar producto en el catálogo"
                      />
                      {catalogQuery && (
                        <button
                          type="button"
                          className="request-catalog-clear"
                          aria-label="Limpiar búsqueda"
                          onClick={() => handleCatalogSearch('')}
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      )}
                    </label>
                  </div>

                  {(catalogCategories.length >= 2 || selectedCount > 0) && (
                    <div
                      className="request-catalog-filters"
                      role="group"
                      aria-label="Filtrar catálogo por categoría o selección"
                    >
                      <button
                        type="button"
                        className={`request-catalog-pill${catalogFilter === 'all' ? ' is-active' : ''}`}
                        aria-pressed={catalogFilter === 'all'}
                        onClick={() => {
                          setCatalogFilter('all');
                          setCatalogPage(1);
                        }}
                      >
                        Todos ({data.products.length})
                      </button>
                      {selectedCount > 0 && (
                        <button
                          type="button"
                          className={`request-catalog-pill${catalogFilter === 'selected' ? ' is-active' : ''}`}
                          aria-pressed={catalogFilter === 'selected'}
                          onClick={() => {
                            setCatalogFilter('selected');
                            setCatalogPage(1);
                          }}
                        >
                          Elegidos ({selectedCount})
                        </button>
                      )}
                      {catalogCategories.map(([cat, count]) => (
                        <button
                          key={cat}
                          type="button"
                          className={`request-catalog-pill${catalogFilter === cat ? ' is-active' : ''}`}
                          aria-pressed={catalogFilter === cat}
                          onClick={() => {
                            setCatalogFilter(cat);
                            setCatalogPage(1);
                          }}
                        >
                          {cat} ({count})
                        </button>
                      ))}
                    </div>
                  )}

                  {visibleProducts.length === 0 ? (
                    <div className="request-catalog-empty-box">
                      <p className="request-catalog-empty">
                        No hay productos que coincidan con este filtro.
                      </p>
                      {(catalogQuery || catalogFilter !== 'all') && (
                        <button
                          type="button"
                          className="btn text"
                          onClick={() => {
                            setCatalogQuery('');
                            setCatalogFilter('all');
                            setCatalogPage(1);
                          }}
                        >
                          Ver todo el catálogo
                        </button>
                      )}
                    </div>
                  ) : (
                    visibleProducts.map((product) => {
                      const index = draft.lines.findIndex((line) => line.productId === product.id);
                      const line = draft.lines[index];
                      const qty = line?.quantity ?? 0;
                      const isEditing = product.id in editingQty;
                      const showStepper = qty > 0 || isEditing;
                      const inputVal = isEditing ? editingQty[product.id] : qty;
                      return (
                        <div
                          className={`request-product${qty > 0 ? ' selected' : ''}`}
                          key={product.id}
                        >
                          <div className="request-product-label">
                            <strong>{product.name}</strong>
                            <small>
                              {product.unit}
                              {product.category ? ` · ${product.category}` : ''}
                            </small>
                          </div>
                          {!showStepper ? (
                            <button
                              type="button"
                              className="quick-chip"
                              onClick={() => setQuantity(product.id, 1)}
                            >
                              + Agregar
                            </button>
                          ) : (
                            <div className="qty-stepper">
                              <button
                                type="button"
                                aria-label={`Quitar ${product.name}`}
                                onClick={() => setQuantity(product.id, Math.max(0, qty - 1))}
                              >
                                −
                              </button>
                              <IntegerInput
                                id={`request-quantity-${product.id}`}
                                name={`lines.${index >= 0 ? index : 0}.quantity`}
                                min={0}
                                value={inputVal}
                                onValueChange={(value) => handleManualQuantity(product.id, value)}
                                onBlur={() => handleQuantityBlur(product.id)}
                                aria-label={`Cantidad de ${product.name}`}
                                aria-describedby={`error-lines.${index}.quantity`}
                              />
                              <button
                                type="button"
                                aria-label={`Sumar ${product.name}`}
                                onClick={() => setQuantity(product.id, qty + 1)}
                              >
                                +
                              </button>
                            </div>
                          )}
                          {index >= 0 && (
                            <>
                              <FieldError error={error} field={`lines.${index}.quantity`} />
                              <FieldError error={error} field={`lines.${index}.productId`} />
                            </>
                          )}
                        </div>
                      );
                    })
                  )}

                  <ListPagination
                    page={currentCatalogPage}
                    totalItems={filteredProducts.length}
                    pageSize={CATALOG_PAGE_SIZE}
                    onPageChange={setCatalogPage}
                    itemLabel="productos"
                  />

                  {draft.lines
                    .filter(
                      (line) => !data.products.some((product) => product.id === line.productId),
                    )
                    .map((line) => (
                      <div className="request-missing-product" key={line.productId}>
                        <span>No disponible: {line.productId}</span>
                        <button
                          type="button"
                          className="btn text"
                          onClick={() => setQuantity(line.productId, 0)}
                        >
                          Quitar
                        </button>
                      </div>
                    ))}

                  <FieldError error={error} field="lines" />

                  <details
                    className="request-extra"
                    open={extraOpen}
                    onToggle={(event) => setExtraOpen(event.currentTarget.open)}
                  >
                    <summary>¿Necesitas otro artículo o nota?</summary>
                    <QuickChips
                      label="Otros artículos frecuentes"
                      options={extraNeedPresets}
                      value={draft.justification}
                      multi
                      onSelect={(justification) => {
                        setManualSaved(false);
                        setDraft((previous) => ({ ...previous, justification }));
                      }}
                    />
                    <label>
                      Otro artículo o detalle
                      <input
                        maxLength={4000}
                        placeholder="Ej. 20 pañales talla M, medicinas…"
                        value={draft.justification}
                        onChange={(event) => {
                          setManualSaved(false);
                          setDraft((previous) => ({
                            ...previous,
                            justification: event.target.value,
                          }));
                        }}
                      />
                      <FieldError error={error} field="justification" />
                    </label>
                  </details>
                </fieldset>
              )}

              {step === 2 && (
                <div className="request-essentials">
                  <div
                    className="request-situation-block"
                    id="request-situation-group"
                    tabIndex={-1}
                  >
                    <span className="request-situation-label" id="request-situation-heading">
                      ¿Qué está pasando?
                    </span>
                    <div
                      className="quick-chips"
                      role="group"
                      aria-labelledby="request-situation-heading"
                    >
                      {situationPresets.map((option) => {
                        const active = parsedSituation.selectedPresets.includes(option);
                        return (
                          <button
                            key={option}
                            type="button"
                            className={`quick-chip${active ? ' active' : ''}`}
                            aria-pressed={active}
                            disabled={busy}
                            onClick={() => toggleSituationPreset(option)}
                          >
                            {option}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        className={`quick-chip${otherSituationOpen ? ' active' : ''}`}
                        aria-pressed={otherSituationOpen}
                        aria-expanded={otherSituationOpen}
                        disabled={busy}
                        onClick={toggleOtherSituation}
                      >
                        {OTHER_SITUATION_OPTION}
                      </button>
                    </div>
                    {otherSituationOpen && (
                      <label htmlFor="request-situation" className="request-situation-other">
                        <span>Describe brevemente otra situación</span>
                        <input
                          ref={otherSituationInput}
                          id="request-situation"
                          name="situation"
                          required={parsedSituation.selectedPresets.length === 0}
                          maxLength={4000}
                          placeholder="Ej. Techo colapsado o acceso cortado"
                          value={otherSituationText}
                          onChange={(event) => updateOtherSituationText(event.target.value)}
                          aria-describedby="error-situation"
                        />
                      </label>
                    )}
                    <FieldError error={error} field="situation" />
                  </div>

                  <RequestPopulation
                    value={draft.population}
                    unknown={draft.populationUnknown === true}
                    change={(population) => {
                      setManualSaved(false);
                      setDraft((previous) => ({ ...previous, population }));
                    }}
                    setUnknown={(populationUnknown) => {
                      setManualSaved(false);
                      setDraft((previous) => ({ ...previous, populationUnknown }));
                    }}
                    onUpdate={({ population, populationUnknown }) => {
                      setManualSaved(false);
                      setDraft((previous) => ({ ...previous, population, populationUnknown }));
                    }}
                    error={error}
                  />

                  <section
                    className="request-destination"
                    id="request-destination"
                    tabIndex={-1}
                    aria-label="Lugar de entrega"
                  >
                    <div>
                      <MapPin size={18} aria-hidden="true" />
                      <div>
                        <span>Lugar de entrega</span>
                        <strong>{destination?.name ?? 'Selecciona un lugar'}</strong>
                      </div>
                      <button
                        type="button"
                        className="btn text"
                        aria-label="Cambiar lugar de entrega"
                        onClick={() => {
                          requestMap(false);
                          setDialog('destination');
                        }}
                      >
                        Cambiar
                      </button>
                    </div>
                    <FieldError error={error} field="centerId" />
                  </section>
                </div>
              )}
            </fieldset>

            {draftWarning && <Alert tone="warning">{draftWarning}</Alert>}
            <ErrorBox error={error} reveal={false} />
          </section>

          <aside className="request-side-summary" aria-label="Productos seleccionados y acciones">
            <div className="request-side-header">
              <h2>Seleccionados</h2>
              <span className="request-side-count">
                {selectedCount > 0
                  ? `${selectedCount} ${selectedCount === 1 ? 'producto' : 'productos'} · ${num(totalSelectedUnits)} u.`
                  : 'Sin productos'}
              </span>
            </div>

            {selectedLines.length === 0 ? (
              <p className="request-side-empty">
                Agrega los productos que necesita tu comunidad desde el catálogo.
              </p>
            ) : (
              <ul className="request-selected-list">
                {selectedLines.map((line) => {
                  const product = data.products.find((p) => p.id === line.productId);
                  return (
                    <li key={line.productId}>
                      <span className="request-selected-qty">{num(line.quantity)}</span>
                      <div className="request-selected-name">
                        <strong>{product?.name ?? line.productId}</strong>
                        {product?.unit && <small>{product.unit}</small>}
                      </div>
                      {step === 1 && (
                        <button
                          type="button"
                          className="icon-btn request-selected-remove"
                          disabled={busy}
                          aria-label={`Quitar ${product?.name ?? line.productId}`}
                          onClick={() => setQuantity(line.productId, 0)}
                        >
                          <X size={15} aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {draft.justification.trim() && (
              <p className="request-side-note">
                <strong>Nota:</strong> {draft.justification.trim()}
              </p>
            )}

            <div className="request-side-actions">
              {step === 1 ? (
                <button
                  key="step-next"
                  type="button"
                  className="btn primary request-side-primary"
                  disabled={busy}
                  onClick={goToStep2}
                >
                  Continuar{selectedCount > 0 ? ` (${selectedCount})` : ''}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              ) : (
                <>
                  <button
                    key="step-submit"
                    type="submit"
                    className="btn primary request-side-primary"
                    disabled={busy}
                  >
                    Enviar solicitud
                  </button>
                  <button
                    type="button"
                    className="btn secondary request-side-secondary"
                    disabled={busy}
                    onClick={saveDraftExplicitly}
                  >
                    <Save size={15} aria-hidden="true" />
                    Guardar borrador
                  </button>
                  <button
                    type="button"
                    className="btn text request-side-back"
                    disabled={busy}
                    onClick={() => setStep(1)}
                  >
                    <ArrowLeft size={15} aria-hidden="true" />
                    Editar productos
                  </button>
                </>
              )}
              {draftStatusText && (
                <small className="request-draft-indicator" role="status">
                  {draftStatusText}
                </small>
              )}
            </div>
          </aside>

          {step === 1 && selectedCount > 0 && (
            <div
              className="request-mobile-bar"
              role="region"
              aria-label="Resumen rápido de selección"
            >
              <div className="request-mobile-bar-info">
                <strong>
                  {selectedCount} {selectedCount === 1 ? 'producto' : 'productos'}
                </strong>
                <span>{num(totalSelectedUnits)} unidades</span>
              </div>
              <button type="button" className="btn primary" disabled={busy} onClick={goToStep2}>
                Continuar
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
        </form>
      )}

      {allowed && dialog && (
        <CommunityDialog title="Lugar de entrega" busy={busy} close={() => setDialog(undefined)}>
          <>
            <div className="request-place-options">
              {[
                ...data.communes
                  .filter((c) => c.id === data.user.entityId)
                  .map((c) => ({ ...c, centerId: '' })),
                ...(data.centers?.filter((c) => c.active).map((c) => ({ ...c, centerId: c.id })) ??
                  []),
              ].map((place) => (
                <button
                  type="button"
                  className="request-place-option"
                  key={place.id}
                  onClick={() => chooseDestination(place.centerId)}
                >
                  <span>
                    <strong>{place.name}</strong>
                    {place.geography?.reference && place.geography.reference !== place.name && (
                      <small>{place.geography.reference}</small>
                    )}
                  </span>
                  {draft.centerId === place.centerId && <Check size={18} />}
                </button>
              ))}
            </div>
            <details
              className="details request-destination-map"
              onToggle={(event) => {
                if (event.currentTarget.open) requestMap(true);
              }}
            >
              <summary>Ver mapa de lugares</summary>
              {mapRequested && (
                <Suspense fallback={<p role="status">Cargando mapa…</p>}>
                  <PointMap
                    caption={<strong>{destination?.name}</strong>}
                    exitFullscreenOnSiteSelect
                    map={data.map}
                    point={destination?.position ?? null}
                    focusKey={destination?.id}
                    sites={data.centers?.filter((c) => c.active) ?? []}
                    selectedSiteId={draft.centerId}
                    onSiteSelect={chooseDestination}
                    context={community}
                    administrativeArea={destination?.administrativeArea}
                  />
                </Suspense>
              )}
            </details>
          </>
        </CommunityDialog>
      )}

      {allowed && review && (
        <ConfirmDialog
          title="Confirmar solicitud"
          label="Confirmar y enviar"
          busy={busy}
          confirmDisabled={staleReview}
          resultFocus="local"
          onClose={() => {
            setReview(undefined);
            setReviewError(undefined);
          }}
          onConfirm={send}
        >
          <div className="request-send-summary">
            <LineItems data={data} lines={review.payload.lines} />
            <p>
              <MapPin size={18} />
              <strong>{review.destination.name}</strong>
            </p>
            {review.destination.geography?.reference &&
              review.destination.geography.reference !== review.destination.name && (
                <small>{review.destination.geography.reference}</small>
              )}
          </div>
          {staleReview && (
            <Alert tone="warning">El destino cambió. Vuelve a revisar antes de enviar.</Alert>
          )}
          <ErrorBox error={reviewError} reveal={!duplicateError} />
          {duplicateError && (
            <label className="request-duplicate-reason">
              ¿Por qué necesitas ayuda adicional?
              <textarea
                ref={duplicateField}
                rows={2}
                maxLength={2000}
                value={draft.duplicateReason}
                onChange={(event) =>
                  setDraft((previous) => ({ ...previous, duplicateReason: event.target.value }))
                }
              />
              <FieldError error={reviewError} field="duplicateReason" />
            </label>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
