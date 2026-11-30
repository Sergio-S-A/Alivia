import { useEffect, useRef, useState } from 'react';
import { PIURA_DEPARTMENT_CODE } from '@alivia/contracts/territory-scope.mjs';
import type { AdministrativeArea } from './types';
import {
  administrativeList,
  type AdministrativeMetadata,
  type AdministrativeOption,
} from './administrative-cache';
import { ErrorBox, FieldError } from './ui';

export default function TerritorySelector({
  value,
  change,
  error: fieldError,
  depth = 3,
  legend = 'Ubicación territorial',
  piuraOnly = false,
}: {
  value: AdministrativeArea;
  change: (area: AdministrativeArea) => void;
  error?: unknown;
  depth?: number;
  legend?: string;
  piuraOnly?: boolean;
  referenceText?: string;
}) {
  const [departments, setDepartments] = useState<AdministrativeOption[]>([]);
  const [provinces, setProvinces] = useState<AdministrativeOption[]>([]);
  const [districts, setDistricts] = useState<AdministrativeOption[]>([]);
  const [metadata, setMetadata] = useState<AdministrativeMetadata>();
  const [error, setError] = useState<unknown>();
  const [retry, setRetry] = useState(0);
  const current = useRef({ value, change });
  current.current = { value, change };

  useEffect(() => {
    let active = true;
    setError(null);
    administrativeList('departments')
      .then(result => {
        if (!active) return;
        const options = piuraOnly ? result.items.filter(row => row.code === PIURA_DEPARTMENT_CODE) : result.items;
        setDepartments(options);
        setMetadata(result.metadata);
        if (!result.metadata) return;
        const previous = current.current.value;
        const fixedDepartment = piuraOnly ? options[0] : undefined;
        if (fixedDepartment && previous.departmentCode !== fixedDepartment.code) {
          current.current.change({
            countryCode: 'PE',
            departmentCode: fixedDepartment.code,
            departmentName: fixedDepartment.name,
            provinceCode: '',
            districtCode: '',
            catalogVersion: result.metadata.version,
            bounds: fixedDepartment.bounds,
          });
        } else if (previous.catalogVersion !== result.metadata.version) {
          current.current.change({ ...previous, catalogVersion: result.metadata.version });
        }
      })
      .catch(err => {
        if (active) setError(err);
      });
    return () => {
      active = false;
    };
  }, [piuraOnly, retry]);

  useEffect(() => {
    let active = true;
    setProvinces([]);
    if (value.departmentCode) {
      administrativeList('provinces', value.departmentCode)
        .then(result => {
          if (active) setProvinces(result.items);
        })
        .catch(err => {
          if (active) setError(err);
        });
    }
    return () => {
      active = false;
    };
  }, [value.departmentCode, retry]);

  useEffect(() => {
    let active = true;
    setDistricts([]);
    if (value.provinceCode) {
      administrativeList('districts', value.provinceCode)
        .then(result => {
          if (active) setDistricts(result.items);
        })
        .catch(err => {
          if (active) setError(err);
        });
    }
    return () => {
      active = false;
    };
  }, [value.provinceCode, retry]);

  return (
    <fieldset className="territory-fields">
      <legend>{legend}</legend>
      <ErrorBox error={error} />
      {Boolean(error) && (
        <button type="button" className="btn secondary" onClick={() => setRetry(retry + 1)}>
          Reintentar catálogo
        </button>
      )}
      <div className="territory-select-grid">
        <label>
          Departamento
          <select
            required
            value={value.departmentCode}
            disabled={piuraOnly || !departments.length}
            onChange={event => {
              const department = departments.find(row => row.code === event.target.value);
              change({
                countryCode: 'PE',
                catalogVersion: metadata?.version ?? value.catalogVersion,
                departmentCode: event.target.value,
                departmentName: department?.name,
                provinceCode: '',
                provinceName: undefined,
                districtCode: '',
                districtName: undefined,
                bounds: department?.bounds,
              });
            }}
          >
            <option value="">Elegir</option>
            {departments.map(row => (
              <option value={row.code} key={row.code}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        {depth >= 2 && (
          <label>
            Provincia
            <select
              required
              value={value.provinceCode}
              disabled={!value.departmentCode || !provinces.length}
              onChange={event => {
                const department = departments.find(row => row.code === value.departmentCode);
                const province = provinces.find(row => row.code === event.target.value);
                change({
                  ...value,
                  departmentName: value.departmentName ?? department?.name,
                  provinceCode: event.target.value,
                  provinceName: province?.name,
                  districtCode: '',
                  districtName: undefined,
                  bounds: province?.bounds ?? department?.bounds,
                });
              }}
            >
              <option value="">Elegir</option>
              {provinces
                .filter(row => row.departmentCode === value.departmentCode)
                .map(row => (
                  <option value={row.code} key={row.code}>
                    {row.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {depth >= 3 && (
          <label>
            Distrito
            <select
              required
              value={value.districtCode}
              disabled={!value.provinceCode || !districts.length}
              onChange={event => {
                const department = departments.find(row => row.code === value.departmentCode);
                const province = provinces.find(row => row.code === value.provinceCode);
                const district = districts.find(row => row.code === event.target.value);
                change({
                  ...value,
                  departmentName: value.departmentName ?? department?.name,
                  provinceName: value.provinceName ?? province?.name,
                  districtCode: event.target.value,
                  districtName: district?.name,
                  bounds: district?.bounds ?? province?.bounds ?? department?.bounds,
                });
              }}
            >
              <option value="">Elegir</option>
              {districts
                .filter(row => row.provinceCode === value.provinceCode)
                .map(row => (
                  <option value={row.code} key={row.code}>
                    {row.name}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>
      <FieldError error={fieldError} field="administrativeArea" />
    </fieldset>
  );
}
