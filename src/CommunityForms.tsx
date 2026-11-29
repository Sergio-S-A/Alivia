import { lazy, Suspense, useRef, useState } from 'react';
import { useDraft } from './useDraft';
import type { AdministrativeArea, Commune, MapConfig, Point, MapContext } from './types';
import { Alert, ErrorBox, FieldError } from './ui';
import IntegerInput from './IntegerInput';
import { sanitizeCoordinate } from './numeric-input';
import TerritorySelector from './TerritorySelector';
import { administrativePayload, emptyAdministrativeArea } from './administrative-cache';
import { useTerritoryCheck } from './useTerritoryCheck';
import { CommunityDialog } from './CommunityFeedback';

const LocationPicker = lazy(() => import('./LocationPicker'));
export interface PlaceDraft { latitude: string; longitude: string; reference: string; locationConfirmed: boolean }
export const placeValues = (place?: { position: Point; geography?: { reference: string } }): PlaceDraft => ({ latitude: place?.position[0]?.toString() ?? '', longitude: place?.position[1]?.toString() ?? '', reference: place?.geography?.reference ?? '', locationConfirmed: false });
export const placePayload = (place: PlaceDraft) => ({ position: [Number(place.latitude), Number(place.longitude)], reference: place.reference, locationConfirmed: place.locationConfirmed });
function draftPoint(place: PlaceDraft): Point | null {
  const lat = Number(place.latitude), lng = Number(place.longitude);
  return place.latitude.trim() && place.longitude.trim() && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}
export function PlaceFields({ value, onChange, map, error, context, administrativeArea, alwaysVisible = false }: { value: PlaceDraft; onChange: (next: PlaceDraft) => void; map: MapConfig; error?: unknown; context?: MapContext; administrativeArea?: AdministrativeArea; alwaysVisible?: boolean }) {
  const [requested, setRequested] = useState(false), mapRegion = useRef<HTMLDivElement>(null);
  const point = draftPoint(value), available = !administrativeArea || Boolean(administrativeArea.districtCode), showMap = available && (alwaysVisible || requested);
  const territoryCheck = useTerritoryCheck(administrativeArea, point);
  const edit = (next: Partial<PlaceDraft>) => onChange({ ...value, ...next, locationConfirmed: false });
  return <fieldset className="place-fields"><legend>Punto donde llegará la ayuda</legend><label>Dirección o referencia cercana<input required pattern=".*\S.*" maxLength={600} placeholder="Ej. Local comunal o frente a la losa deportiva" value={value.reference} onChange={e => edit({ reference: e.target.value })}/><FieldError error={error} field="reference"/></label>
    {!alwaysVisible && <button type="button" className="btn secondary" disabled={!available} aria-expanded={showMap} onClick={() => setRequested(!requested)}>{showMap ? 'Ocultar mapa' : 'Seleccionar en el mapa'}</button>}
    {administrativeArea && !administrativeArea.districtCode && <p className="field-hint">Primero elige el distrito arriba para abrir el mapa.</p>}
    {showMap && <div className="place-map" ref={mapRegion}><p className="field-hint">Toca el mapa en el punto exacto donde recibirán la ayuda.</p><Suspense fallback={<p role="status">Cargando mapa…</p>}><LocationPicker onReady={alwaysVisible ? undefined : () => mapRegion.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })} point={point} map={map} context={context} administrativeArea={administrativeArea} onPick={position => edit({ latitude: position[0].toString(), longitude: position[1].toString() })}/></Suspense></div>}
    <details className="coordinate-details"><summary>Ingresar coordenadas manualmente (opcional)</summary><div className="form-grid"><label>Latitud<input type="text" inputMode="decimal" autoComplete="off" placeholder="Ej. -5.1945" value={value.latitude} onChange={e => edit({ latitude: sanitizeCoordinate(e.target.value) })}/></label><label>Longitud<input type="text" inputMode="decimal" autoComplete="off" placeholder="Ej. -80.6328" value={value.longitude} onChange={e => edit({ longitude: sanitizeCoordinate(e.target.value) })}/></label></div></details>
    {territoryCheck.status === 'loading' && <p className="field-hint" role="status">Comprobando el distrito del punto…</p>}
    {territoryCheck.status === 'outside' && <Alert tone="warning">El punto está fuera del límite de referencia de {administrativeArea?.districtName ?? 'este distrito'}. Revisa el punto o el distrito elegido. Si son correctos, puedes continuar.</Alert>}
    {territoryCheck.status === 'unavailable' && <Alert tone="warning">No se pudo comprobar el límite del distrito. Revisa la ubicación antes de confirmarla.<button type="button" className="btn text" onClick={territoryCheck.retry}>Volver a comprobar</button></Alert>}
    <label className="check"><input type="checkbox" required checked={value.locationConfirmed} onChange={e => { if (point && value.reference.trim()) onChange({ ...value, locationConfirmed: e.target.checked }); }}/>{point ? 'Confirmo que esta ubicación es correcta' : 'Marca el punto en el mapa para confirmar'}</label><FieldError error={error} field="position"/>
  </fieldset>;
}
export function DeclaredPoint({ place, map, inline = false }: { place: { id?: string; name?: string; position: Point; geography?: { reference: string }; administrativeArea?: AdministrativeArea }; map: MapConfig; inline?: boolean }) {
  const [open, setOpen] = useState(false);
  const reference = place.geography?.reference?.trim();
  if (inline) return <div className="community-location">{reference && reference.localeCompare(place.name ?? '', 'es', { sensitivity: 'base' }) !== 0 && <p className="location-reference">{reference}</p>}<Suspense fallback={<p role="status">Cargando mapa…</p>}><LocationPicker caption={<><strong>{place.name}</strong><span>{place.geography?.reference}</span></>} focusKey={place.id} point={place.position} map={map} administrativeArea={place.administrativeArea}/></Suspense><details className="coordinate-details"><summary>Coordenadas</summary><small>{place.position.join(', ')}</small></details></div>;
  return <div className="declared-point"><p>{place.geography?.reference}</p><button type="button" className="btn text" aria-haspopup="dialog" onClick={() => setOpen(true)}>Ver ubicación</button>{open && <CommunityDialog title={place.name ?? 'Ubicación'} close={() => setOpen(false)} map><p className="location-reference">{place.geography?.reference}</p><Suspense fallback={<p role="status">Cargando mapa…</p>}><LocationPicker point={place.position} map={map} administrativeArea={place.administrativeArea}/></Suspense><details className="coordinate-details"><summary>Coordenadas</summary><small>{place.position.join(', ')}</small></details></CommunityDialog>}</div>;
}
export function CommunityForm({ initial, draftKey, map, submit, busy, label, territoryRequired = false, cancel }: { initial?: Commune; territoryRequired?: boolean; draftKey: string; map: MapConfig; submit: (payload: unknown) => Promise<unknown>; busy: boolean; label: string; cancel?: () => void }) {
  const [draft, setDraft, clear, warning, draftState] = useDraft(draftKey, { name: initial?.name ?? '', zone: initial?.locality ?? (initial?.administrativeArea ? '' : initial?.zone ?? ''), administrativeArea: initial?.administrativeArea ?? emptyAdministrativeArea, population: initial?.population?.toString() ?? '', ...placeValues(initial), locationConfirmed: Boolean(initial) });
  const [error, setError] = useState<unknown>();
  const hasOptionalData = Boolean(initial && (draft.zone || draft.population));
  return <form className="community-form" onSubmit={async e => { e.preventDefault(); if (busy) return; setError(null); try { await submit({ name: draft.name, zone: draft.zone, population: draft.population === '' ? null : Number(draft.population), ...placePayload(draft), ...(territoryRequired ? { administrativeArea: administrativePayload(draft.administrativeArea) } : {}), ...(initial ? { version: initial.version } : {}) }); clear(); } catch (e) { setError(e); } }}>
    <ErrorBox error={error}/>{warning && <p role="status">{warning}</p>}{draftState.dirty && <div className="draft-state" role="status"><span>{draftState.restored ? 'Borrador recuperado · sin guardar' : 'Cambios sin guardar'}</span><button type="button" className="btn text" onClick={draftState.discard}>Descartar cambios</button></div>}
    <label>Nombre de la comunidad<input required pattern=".*\S.*" maxLength={180} placeholder="Ej. A.H. Campo Verde o Sector El Arenal" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })}/><FieldError error={error} field="name"/></label>
    {territoryRequired && <TerritorySelector value={draft.administrativeArea} change={administrativeArea => { const changed = administrativeArea.districtCode !== draft.administrativeArea.districtCode; setDraft({ ...draft, administrativeArea, ...(changed ? { locationConfirmed: false, latitude: '', longitude: '' } : {}) }); }} error={error} legend="¿Dónde está ubicada?"/>}
    {!territoryRequired && <label>Localidad o distrito<input required pattern=".*\S.*" maxLength={200} placeholder="Ej. Castilla, Piura" value={draft.zone} onChange={e => setDraft({ ...draft, zone: e.target.value })}/><FieldError error={error} field="zone"/></label>}
    <PlaceFields alwaysVisible value={draft} onChange={place => setDraft({ ...draft, ...place })} map={map} error={error} administrativeArea={territoryRequired ? draft.administrativeArea : undefined}/>
    <details className="coordinate-details community-optional" open={hasOptionalData || undefined}>
      <summary>Datos opcionales (sector y población estimada)</summary>
      <div className="form-grid">
        {territoryRequired && <label>Localidad o sector (opcional)<input maxLength={200} placeholder="Ej. Etapa II, Barrio Norte" value={draft.zone} onChange={e => setDraft({ ...draft, zone: e.target.value })}/><FieldError error={error} field="zone"/></label>}
        <label>Población estimada (opcional)<IntegerInput aria-label="Población estimada" aria-describedby="population-hint" min={1} max={Number.MAX_SAFE_INTEGER} value={draft.population} onValueChange={population => setDraft({ ...draft, population })}/><small id="population-hint" className="field-hint">Si no la conoces, déjalo vacío.</small><FieldError error={error} field="population"/></label>
      </div>
    </details>
    <div className="form-actions">{cancel && <button type="button" className="btn secondary" disabled={busy} onClick={cancel}>Cancelar</button>}<button className="btn primary" disabled={busy}>{busy ? 'Guardando…' : label}</button></div>
  </form>;
}
