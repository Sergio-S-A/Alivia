import { useEffect, useRef, useState } from 'react';
import type { AdministrativeArea } from './types';
import { administrativeList, type AdministrativeMetadata, type AdministrativeOption } from './administrative-cache';
import { ErrorBox, FieldError } from './ui';

export default function TerritorySelector({ value, change, error: fieldError, depth = 3, legend = 'Ubicación territorial', referenceText }: { value: AdministrativeArea; change: (area: AdministrativeArea) => void; error?: unknown; depth?: number; legend?: string; referenceText?: string }) {
  const [departments, setDepartments] = useState<AdministrativeOption[]>([]), [provinces, setProvinces] = useState<AdministrativeOption[]>([]), [districts, setDistricts] = useState<AdministrativeOption[]>([]);
  const [metadata, setMetadata] = useState<AdministrativeMetadata>(), [error, setError] = useState<unknown>(), [retry, setRetry] = useState(0);
  const current = useRef({ value, change }); current.current = { value, change };
  useEffect(() => {
    let active = true; setError(null);
    administrativeList('departments').then(result => { if (!active) return; setDepartments(result.items); setMetadata(result.metadata); if (result.metadata && current.current.value.catalogVersion !== result.metadata.version) current.current.change({ ...current.current.value, catalogVersion: result.metadata.version }); }).catch(error => { if (active) setError(error); });
    return () => { active = false; };
  }, [retry]);
  useEffect(() => {
    let active = true; setProvinces([]);
    if (value.departmentCode) administrativeList('provinces', value.departmentCode).then(result => { if (active) setProvinces(result.items); }).catch(error => { if (active) setError(error); });
    return () => { active = false; };
  }, [value.departmentCode, retry]);
  useEffect(() => {
    let active = true; setDistricts([]);
    if (value.provinceCode) administrativeList('districts', value.provinceCode).then(result => { if (active) setDistricts(result.items); }).catch(error => { if (active) setError(error); });
    return () => { active = false; };
  }, [value.provinceCode, retry]);
  return <fieldset className="territory-fields"><legend>{legend}</legend><p className="territory-country">País: Perú</p><ErrorBox error={error}/>{Boolean(error) && <button type="button" className="btn secondary" onClick={() => setRetry(retry + 1)}>Reintentar catálogo</button>}<div className="form-grid">
    <label>Departamento<select required value={value.departmentCode} disabled={!departments.length} onChange={event => change({ countryCode: 'PE', catalogVersion: metadata?.version ?? value.catalogVersion, departmentCode: event.target.value, provinceCode: '', districtCode: '' })}><option value="">Selecciona departamento</option>{departments.map(row => <option value={row.code} key={row.code}>{row.name}</option>)}</select></label>
    {depth >= 2 && <label>Provincia<select required value={value.provinceCode} disabled={!value.departmentCode || !provinces.length} onChange={event => change({ ...value, provinceCode: event.target.value, districtCode: '', bounds: undefined })}><option value="">Selecciona provincia</option>{provinces.filter(row => row.departmentCode === value.departmentCode).map(row => <option value={row.code} key={row.code}>{row.name}</option>)}</select></label>}
    {depth >= 3 && <label className="full">Distrito<select required value={value.districtCode} disabled={!value.provinceCode || !districts.length} onChange={event => { const district = districts.find(row => row.code === event.target.value); change({ ...value, districtCode: event.target.value, districtName: district?.name, bounds: district?.bounds }); }}><option value="">Selecciona distrito</option>{districts.filter(row => row.provinceCode === value.provinceCode).map(row => <option value={row.code} key={row.code}>{row.name}</option>)}</select></label>}
  </div><FieldError error={fieldError} field="administrativeArea"/><details className="coordinate-details"><summary>Fuente y cobertura</summary><p>{referenceText ?? `Catálogo y límites de referencia del INEI, edición ${metadata?.edition ?? '2023'}. El punto de la comunidad se confirma en el mapa.`}</p><a href={metadata?.portal ?? 'https://ide.inei.gob.pe/'} target="_blank" rel="noreferrer">Consultar fuente</a></details></fieldset>;
}
