import { lazy, Suspense, useState } from 'react';
import type { AdministrativeArea, Emergency, PageProps, Point } from './types';
import { Alert, ErrorBox, FieldError } from './ui';
import { useDraft } from './useDraft';
import TerritorySelector from './TerritorySelector';
import { emptyAdministrativeArea } from './administrative-cache';
import { communityInScope, scopePayload } from './emergency-context';
import { exerciseScope } from './exercise-input';
import { simulationText } from './simulation-profile';
import { sanitizeCoordinate } from './numeric-input';

const LocationPicker = lazy(() => import('./LocationPicker'));
export function EmergencyFields(p: PageProps & { initial?: Emergency; saved: (id: string) => void }) {
  const [legacy] = useState(Boolean(p.initial && (p.initial.registrationVersion ?? 2) < 3));
  return legacy ? <LegacyExerciseFields {...p} initial={p.initial!}/> : <LocalizedExerciseFields {...p}/>;
}

function LegacyExerciseFields(p: PageProps & { initial: Emergency; saved: (id: string) => void }) {
  const [original] = useState(p.initial), [name,setName]=useState(original.name), [description,setDescription]=useState(original.description), [error,setError]=useState<unknown>();
  return <form className="community-form" onSubmit={async event=>{
    event.preventDefault();if(p.busy)return;
    try{const result=await p.command('UPDATE_EMERGENCY',{id:original.id,version:original.version??1,name,description,hazardType:original.hazardType,scope:scopePayload(original.scope!),location:original.location,source:original.source,informationStatus:original.informationStatus,communityIds:original.communityIds??[],reason:'Corrección de nombre o situación del registro anterior.'},{emergencyContext:original.id});p.saved(result.id!);}catch(error){setError(error);}
  }}><ErrorBox error={error}/><label>Nombre<input required maxLength={180} value={name} onChange={e=>setName(e.target.value)}/></label><label>Situación<textarea required maxLength={4000} value={description} onChange={e=>setDescription(e.target.value)}/></label><p className="field-hint">Se conservan la ubicación y los participantes del registro anterior.</p><button className="btn primary" disabled={p.busy}>Guardar cambios</button></form>;
}

function LocalizedExerciseFields(p: PageProps & { initial?: Emergency; saved: (id: string) => void }) {
  const initial = p.initial;
  const [version] = useState(initial?.version ?? 1);
  const initialCommunities = initial ? p.data.communes.filter(c => initial.communityIds?.length ? initial.communityIds.includes(c.id) : communityInScope(initial.scope!, c.administrativeArea)) : [];
  const initialAreas = initial?.districts?.map(a => ({ ...emptyAdministrativeArea, ...a })) ?? [...new Map(initialCommunities.filter(c => c.administrativeArea).map(c => [c.administrativeArea!.districtCode, c.administrativeArea!])).values()];
  const [draft, setDraft, clear, warning] = useDraft(`${p.data.user.id}:localized-exercise:${initial?.id ?? 'new'}:${version}`, {
    name: initial?.name ?? '', hazardType: initial?.hazardType ?? '', description: initial?.description ?? '',
    areas: initialAreas.length ? initialAreas : [{ ...emptyAdministrativeArea }],
    communityIds: initialCommunities.map(c => c.id), reference: initial?.location?.reference ?? '',
    latitude: initial?.location?.position?.[0]?.toString() ?? '', longitude: initial?.location?.position?.[1]?.toString() ?? '',
  });
  const [error, setError] = useState<unknown>();
  const readyAreas = draft.areas.filter(a => a.districtCode);
  const communities = p.data.communes.filter(c => readyAreas.some(a => c.administrativeArea?.districtCode === a.districtCode));
  const point: Point | null = draft.latitude.trim() && draft.longitude.trim() && Number.isFinite(Number(draft.latitude)) && Number.isFinite(Number(draft.longitude)) ? [Number(draft.latitude), Number(draft.longitude)] : null;
  const bounds = readyAreas.map(a => a.bounds).filter(Boolean) as [number,number,number,number][];
  const mapBounds: [number,number,number,number] | undefined = bounds.length ? [Math.min(...bounds.map(b => b[0])), Math.min(...bounds.map(b => b[1])), Math.max(...bounds.map(b => b[2])), Math.max(...bounds.map(b => b[3]))] : undefined;
  function changeAreas(areas: AdministrativeArea[]) {
    setDraft({ ...draft, areas, latitude: '', longitude: '', communityIds: draft.communityIds.filter(id => areas.some(a => a.districtCode && p.data.communes.find(c => c.id === id)?.administrativeArea?.districtCode === a.districtCode)) });
  }
  return <form className="community-form localized-exercise" onSubmit={async event => {
    event.preventDefault(); if (p.busy) return; setError(undefined);
    try {
      const scope = exerciseScope(draft.areas);
      const result = await p.command(initial ? 'UPDATE_EMERGENCY' : 'CREATE_EMERGENCY', {
        ...(initial ? { id: initial.id, version, reason: 'Corrección del caso práctico.' } : {}),
        ...simulationText({ ...draft, scope, reference: draft.reference }, p.data.hazardTypes ?? {}), hazardType: draft.hazardType,
        scope: scopePayload(scope), districts: draft.areas.map(a => scopePayload({ ...a, level: 'DISTRICT' })), informationStatus: 'REPORTADA',
        location: { reference: draft.reference, position: point }, source: { reference: 'Caso práctico preparado en Alivía. No es un reporte de emergencia real.', observedAt: null }, communityIds: draft.communityIds,
      }, initial ? { emergencyContext: initial.id } : {});
      clear(); p.saved(result.id!);
    } catch (error) { setError(error); }
  }}><ErrorBox error={error}/>{warning && <Alert tone="warning">{warning}</Alert>}
    <label>Tipo de peligro<select required value={draft.hazardType} onChange={e => setDraft({ ...draft, hazardType: e.target.value })}><option value="">Selecciona un peligro</option>{Object.entries(p.data.hazardTypes ?? {}).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><FieldError error={error} field="hazardType"/></label>
    {draft.areas.map((area, index) => <div className="exercise-district" key={index}><TerritorySelector legend={index ? `Distrito ${index + 1}` : 'Dónde ocurre'} value={area} change={next => { const areas = [...draft.areas]; areas[index] = next; if (next.districtCode !== area.districtCode) changeAreas(areas); else setDraft({ ...draft, areas }); }} error={error} referenceText="Límites administrativos del INEI. El punto marca la referencia del escenario, no su área afectada."/>{index > 0 && <button type="button" className="btn text" onClick={() => changeAreas(draft.areas.filter((_, i) => i !== index))}>Quitar distrito {index + 1}</button>}</div>)}
    {draft.areas.length < 50 && <button type="button" className="btn secondary" disabled={draft.areas.some(a => !a.districtCode)} onClick={() => setDraft({ ...draft, areas: [...draft.areas, { ...emptyAdministrativeArea }] })}>Añadir otro distrito</button>}<FieldError error={error} field="districts"/>
    {readyAreas.length > 0 && <><label>Sector o lugar de referencia<input required maxLength={500} value={draft.reference} onChange={event => setDraft({ ...draft, reference: event.target.value })} placeholder="Lugar donde comienza el escenario"/><FieldError error={error} field="location.reference"/></label>
      <p className="field-hint">Marca el punto en el mapa. Los puntos azules son comunidades registradas.</p>
      <Suspense fallback={<p role="status">Cargando mapa…</p>}><LocationPicker map={p.data.map} point={point} bounds={mapBounds} administrativeArea={readyAreas[0]} territories={readyAreas} sites={communities} onPick={position => setDraft({ ...draft, latitude: String(position[0]), longitude: String(position[1]) })}/></Suspense>
      <details className="coordinate-details"><summary>Introducir coordenadas</summary><div className="form-grid"><label>Latitud<input type="text" inputMode="decimal" autoComplete="off" placeholder="Ej. -5.1945" value={draft.latitude} onChange={e => setDraft({ ...draft, latitude: sanitizeCoordinate(e.target.value) })}/></label><label>Longitud<input type="text" inputMode="decimal" autoComplete="off" placeholder="Ej. -80.6328" value={draft.longitude} onChange={e => setDraft({ ...draft, longitude: sanitizeCoordinate(e.target.value) })}/></label></div></details><FieldError error={error} field="location.position"/>
      <fieldset className="participant-options"><legend>Comunidades participantes</legend>{communities.length ? communities.map(c => <label className="checkbox-line" key={c.id}><input type="checkbox" checked={draft.communityIds.includes(c.id)} onChange={e => setDraft({ ...draft, communityIds: e.target.checked ? [...draft.communityIds, c.id] : draft.communityIds.filter(id => id !== c.id) })}/><span>{c.name}<small>{c.administrativeArea?.districtName}</small></span></label>) : <p className="field-hint">No hay comunidades registradas en estos distritos.</p>}<FieldError error={error} field="communityIds"/></fieldset>
    </>}
    <label>Situación<textarea required rows={2} maxLength={4000} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} placeholder="Qué ocurre y qué se necesita comprobar"/></label>
    <details className="details"><summary>Nombre del caso</summary><label>Nombre (opcional)<input maxLength={180} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })}/><FieldError error={error} field="name"/></label></details>
    <div className="form-actions"><span className="field-hint">{draft.communityIds.length} {draft.communityIds.length === 1 ? 'comunidad seleccionada' : 'comunidades seleccionadas'}</span><button className="btn primary" disabled={p.busy || draft.areas.some(a => !a.districtCode) || !point || !draft.communityIds.length}>{p.busy ? 'Guardando…' : initial ? 'Guardar cambios' : 'Iniciar ejercicio'}</button></div>
  </form>;
}
