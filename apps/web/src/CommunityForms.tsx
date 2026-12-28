import { lazy, Suspense, useRef, useState } from 'react';
import { CheckCircle2, LocateFixed } from 'lucide-react';
import { useDraft } from './useDraft';
import type { AdministrativeArea, Commune, MapConfig, Point, MapContext } from './types';
import { Alert, ErrorBox, FieldError } from './ui';
import IntegerInput from './IntegerInput';
import TerritorySelector from './TerritorySelector';
import {
  administrativePayload,
  emptyAdministrativeArea,
  locateTerritoryPoint,
} from './administrative-cache';
import { useTerritoryCheck } from './useTerritoryCheck';
import { CommunityDialog } from './CommunityFeedback';
import { useConstrainedNetwork } from './network-profile';

const LocationPicker = lazy(() => import('./LocationPicker'));

export interface PlaceDraft {
  latitude: string;
  longitude: string;
  reference: string;
  locationConfirmed: boolean;
}

export const placeValues = (place?: {
  position: Point;
  geography?: { reference: string };
}): PlaceDraft => ({
  latitude: place?.position[0]?.toString() ?? '',
  longitude: place?.position[1]?.toString() ?? '',
  reference: place?.geography?.reference ?? '',
  locationConfirmed: Boolean(place?.position),
});

export const placePayload = (place: PlaceDraft) => ({
  position: [Number(place.latitude), Number(place.longitude)],
  reference: place.reference,
  locationConfirmed: place.locationConfirmed,
});

function draftPoint(place: PlaceDraft): Point | null {
  const lat = Number(place.latitude);
  const lng = Number(place.longitude);
  return place.latitude.trim() &&
    place.longitude.trim() &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
    ? [lat, lng]
    : null;
}

export function PlaceFields({
  value,
  onChange,
  map,
  error,
  context,
  administrativeArea,
  onAutoArea,
  alwaysVisible = true,
  hideReference = false,
}: {
  value: PlaceDraft;
  onChange: (next: PlaceDraft) => void;
  map: MapConfig;
  error?: unknown;
  context?: MapContext;
  administrativeArea?: AdministrativeArea;
  onAutoArea?: (area: AdministrativeArea) => void;
  alwaysVisible?: boolean;
  hideReference?: boolean;
}) {
  const constrainedNetwork = useConstrainedNetwork();
  const effectiveAlwaysVisible = alwaysVisible && !constrainedNetwork;
  const [requested, setRequested] = useState(effectiveAlwaysVisible);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [detectedLabel, setDetectedLabel] = useState('');
  const mapRegion = useRef<HTMLDivElement>(null);
  const point = draftPoint(value);
  const showMap = effectiveAlwaysVisible || requested;
  const territoryCheck = useTerritoryCheck(administrativeArea, point);

  function pickCoordinates(position: Point, fromGps = false) {
    setGeoError('');
    onChange({
      ...value,
      latitude: position[0].toFixed(6),
      longitude: position[1].toFixed(6),
      locationConfirmed: true,
    });
    if (onAutoArea && (fromGps || !administrativeArea?.districtCode)) {
      locateTerritoryPoint(position[0], position[1])
        .then((result) => {
          if (!result.area) return;
          onAutoArea(result.area);
          setDetectedLabel(
            [result.area.districtName, result.area.provinceName].filter(Boolean).join(', '),
          );
        })
        .catch(() => {});
    }
  }

  function useCurrentLocation() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError(
        'Tu navegador no permite obtener la ubicación automáticamente. Toca el mapa para marcar el punto.',
      );
      return;
    }
    setLocating(true);
    setGeoError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        pickCoordinates([pos.coords.latitude, pos.coords.longitude], true);
      },
      () => {
        setLocating(false);
        setGeoError(
          'No pudimos leer tu ubicación actual. Toca el mapa directamente para marcar el punto.',
        );
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <fieldset className="place-fields">
      <legend>Punto donde llegará la ayuda</legend>
      {!hideReference && (
        <label>
          Dirección o referencia cercana
          <input
            required
            pattern=".*\S.*"
            maxLength={600}
            placeholder="Ej. Local comunal o frente a la losa deportiva"
            value={value.reference}
            onChange={(e) => onChange({ ...value, reference: e.target.value })}
          />
          <FieldError error={error} field="reference" />
        </label>
      )}

      {!effectiveAlwaysVisible && (
        <div className="place-map-bar">
          <p className="field-hint">
            {constrainedNetwork
              ? 'Conexión lenta detectada: puedes usar tu ubicación sin cargar el mapa o abrirlo cuando lo necesites.'
              : 'Marca el punto de entrega o usa tu ubicación actual.'}
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn secondary place-locate-btn"
              disabled={locating}
              onClick={useCurrentLocation}
            >
              <LocateFixed size={15} aria-hidden="true" />
              {locating ? 'Ubicando…' : 'Usar mi ubicación'}
            </button>
            <button
              type="button"
              className="btn secondary"
              aria-expanded={showMap}
              onClick={() => setRequested(!requested)}
            >
              {showMap ? 'Ocultar mapa' : 'Seleccionar en el mapa'}
            </button>
          </div>
          {geoError && <p className="field-error">{geoError}</p>}
        </div>
      )}

      {showMap && (
        <div className="place-map" ref={mapRegion}>
          {effectiveAlwaysVisible && (
            <>
              <div className="place-map-bar">
                <p className="field-hint">
                  Marca el punto de entrega. Si usas tu ubicación, se guardará como destino al
                  enviar el formulario.
                </p>
                <button
                  type="button"
                  className="btn secondary place-locate-btn"
                  disabled={locating}
                  onClick={useCurrentLocation}
                >
                  <LocateFixed size={15} aria-hidden="true" />
                  {locating ? 'Ubicando…' : 'Usar mi ubicación'}
                </button>
              </div>
              {geoError && <p className="field-error">{geoError}</p>}
            </>
          )}
          <Suspense fallback={<p role="status">Cargando mapa…</p>}>
            <LocationPicker
              onReady={
                effectiveAlwaysVisible
                  ? undefined
                  : () =>
                      mapRegion.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
              }
              point={point}
              map={map}
              context={context}
              administrativeArea={administrativeArea}
              onPick={pickCoordinates}
            />
          </Suspense>
        </div>
      )}

      {territoryCheck.status === 'loading' && (
        <p className="field-hint" role="status">
          Comprobando el distrito del punto…
        </p>
      )}
      {territoryCheck.status === 'outside' && (
        <Alert tone="warning">
          El punto está fuera del límite referencial de{' '}
          {administrativeArea?.districtName ?? 'este distrito'}. Si es el lugar correcto, igual
          puedes guardar.
        </Alert>
      )}

      <div className={`place-confirm-status${point && value.locationConfirmed ? ' is-ready' : ''}`}>
        {point && value.locationConfirmed ? (
          <>
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>Ubicación marcada en el mapa{detectedLabel ? ` · ${detectedLabel}` : ''}</span>
          </>
        ) : (
          <span>Falta marcar el punto en el mapa.</span>
        )}
      </div>
      <FieldError error={error} field="position" />
    </fieldset>
  );
}

export function DeclaredPoint({
  place,
  map,
  inline = false,
}: {
  place: {
    id?: string;
    name?: string;
    position: Point;
    geography?: { reference: string };
    administrativeArea?: AdministrativeArea;
  };
  map: MapConfig;
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const reference = place.geography?.reference?.trim();
  if (inline) {
    return (
      <div className="community-location">
        {reference &&
          reference.localeCompare(place.name ?? '', 'es', { sensitivity: 'base' }) !== 0 && (
            <p className="location-reference">{reference}</p>
          )}
        <Suspense fallback={<p role="status">Cargando mapa…</p>}>
          <LocationPicker
            caption={
              <>
                <strong>{place.name}</strong>
                <span>{place.geography?.reference}</span>
              </>
            }
            focusKey={place.id}
            point={place.position}
            map={map}
            administrativeArea={place.administrativeArea}
          />
        </Suspense>
      </div>
    );
  }
  return (
    <div className="declared-point">
      <p>{place.geography?.reference}</p>
      <button
        type="button"
        className="btn text"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Ver ubicación
      </button>
      {open && (
        <CommunityDialog title={place.name ?? 'Ubicación'} close={() => setOpen(false)} map>
          <p className="location-reference">{place.geography?.reference}</p>
          <Suspense fallback={<p role="status">Cargando mapa…</p>}>
            <LocationPicker
              point={place.position}
              map={map}
              administrativeArea={place.administrativeArea}
            />
          </Suspense>
        </CommunityDialog>
      )}
    </div>
  );
}

export function CommunityForm({
  initial,
  draftKey,
  map,
  submit,
  busy,
  label,
  territoryRequired = false,
  piuraOnly = false,
  cancel,
}: {
  initial?: Commune;
  territoryRequired?: boolean;
  piuraOnly?: boolean;
  draftKey: string;
  map: MapConfig;
  submit: (payload: unknown) => Promise<unknown>;
  busy: boolean;
  label: string;
  cancel?: () => void;
}) {
  const [draft, setDraft, clear, warning, draftState] = useDraft(draftKey, {
    name: initial?.name ?? '',
    zone: initial?.locality ?? (initial?.administrativeArea ? '' : (initial?.zone ?? '')),
    administrativeArea: initial?.administrativeArea ?? emptyAdministrativeArea,
    population: initial?.population?.toString() ?? '',
    ...placeValues(initial),
    locationConfirmed: Boolean(initial),
  });
  const [error, setError] = useState<unknown>();
  const point = draftPoint(draft);

  const hasUserChanges = Boolean(
    draft.name.trim() ||
    draft.reference.trim() ||
    draft.zone.trim() ||
    draft.population.trim() ||
    draft.latitude.trim() ||
    draft.administrativeArea.departmentCode,
  );

  return (
    <form
      className="community-form community-form-streamlined"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!point) {
          setError(
            new Error(
              'Toca el mapa o pulsa «Usar mi ubicación» para indicar dónde llegará la ayuda.',
            ),
          );
          return;
        }
        setError(null);
        try {
          await submit({
            name: draft.name,
            zone: draft.zone,
            population: draft.population === '' ? null : Number(draft.population),
            ...placePayload({ ...draft, locationConfirmed: true }),
            ...(territoryRequired
              ? { administrativeArea: administrativePayload(draft.administrativeArea) }
              : {}),
            ...(initial ? { version: initial.version } : {}),
          });
          clear();
        } catch (err) {
          setError(err);
        }
      }}
    >
      <ErrorBox error={error} />
      {warning && <p role="status">{warning}</p>}
      {(initial ? draftState.dirty : draftState.restored) && hasUserChanges && (
        <div className="draft-state" role="status">
          <span>
            {draftState.restored ? 'Borrador recuperado · sin guardar' : 'Cambios sin guardar'}
          </span>
          <button type="button" className="btn text" onClick={draftState.discard}>
            Descartar cambios
          </button>
        </div>
      )}

      <div className="community-form-split">
        <div className="cf-name">
          <label>
            Nombre de la comunidad
            <input
              required
              autoFocus={!initial}
              pattern=".*\S.*"
              maxLength={180}
              placeholder="Ej. A.H. Campo Verde o Sector El Arenal"
              value={draft.name}
              onChange={(e) => {
                const name = e.target.value;
                setDraft((current) => ({ ...current, name }));
              }}
            />
            <FieldError error={error} field="name" />
          </label>
        </div>

        <div className="cf-territory">
          {territoryRequired ? (
            <TerritorySelector
              value={draft.administrativeArea}
              change={(administrativeArea) => {
                setDraft((current) => ({ ...current, administrativeArea }));
              }}
              error={error}
              legend="¿Dónde está ubicada?"
              piuraOnly={piuraOnly}
            />
          ) : (
            <label>
              Localidad o distrito
              <input
                required
                pattern=".*\S.*"
                maxLength={200}
                placeholder="Ej. Castilla, Piura"
                value={draft.zone}
                onChange={(e) => setDraft({ ...draft, zone: e.target.value })}
              />
              <FieldError error={error} field="zone" />
            </label>
          )}
        </div>

        <div className="cf-map">
          <PlaceFields
            alwaysVisible
            hideReference
            value={draft}
            onChange={({ latitude, longitude, locationConfirmed }) =>
              setDraft((current) => ({ ...current, latitude, longitude, locationConfirmed }))
            }
            onAutoArea={
              territoryRequired
                ? (area) => setDraft((current) => ({ ...current, administrativeArea: area }))
                : undefined
            }
            map={map}
            error={error}
            administrativeArea={territoryRequired ? draft.administrativeArea : undefined}
          />
        </div>

        <div className="cf-details">
          <label>
            Dirección o referencia cercana
            <input
              required
              pattern=".*\S.*"
              maxLength={600}
              placeholder="Ej. Local comunal o frente a la losa deportiva"
              value={draft.reference}
              onChange={(e) => {
                const reference = e.target.value;
                setDraft((current) => ({ ...current, reference }));
              }}
            />
            <FieldError error={error} field="reference" />
          </label>

          <div className="community-optional-inline">
            {territoryRequired && (
              <label>
                Sector o barrio (opcional)
                <input
                  maxLength={200}
                  placeholder="Ej. Etapa II, Barrio Norte"
                  value={draft.zone}
                  onChange={(e) => {
                    const zone = e.target.value;
                    setDraft((current) => ({ ...current, zone }));
                  }}
                />
                <FieldError error={error} field="zone" />
              </label>
            )}
            <label>
              Población aprox. (opcional)
              <IntegerInput
                aria-label="Población estimada"
                min={1}
                max={Number.MAX_SAFE_INTEGER}
                placeholder="Ej. 150"
                value={draft.population}
                onValueChange={(population) => setDraft((current) => ({ ...current, population }))}
              />
              <FieldError error={error} field="population" />
            </label>
          </div>
        </div>
      </div>

      <div className="form-actions">
        {cancel && (
          <button type="button" className="btn secondary" disabled={busy} onClick={cancel}>
            Cancelar
          </button>
        )}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Guardando…' : label}
        </button>
      </div>
    </form>
  );
}
