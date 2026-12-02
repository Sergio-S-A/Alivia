import { useEffect, useId, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { PIURA_DEPARTMENT_CODE } from '@alivia/contracts/territory-scope.mjs';
import type { AdministrativeArea } from './types';
import {
  administrativeList,
  searchTerritory,
  type AdministrativeMetadata,
  type AdministrativeOption,
  type TerritorySearchItem,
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
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<TerritorySearchItem[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const listboxId = useId();
  const current = useRef({ value, change });
  current.current = { value, change };

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSuggestions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      searchTerritory(trimmed)
        .then((result) => {
          if (active) setSuggestions(result.items);
        })
        .catch(() => {
          if (active) setSuggestions([]);
        });
    }, 140);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  function applySuggestion(item: TerritorySearchItem) {
    change({
      countryCode: 'PE',
      catalogVersion: metadata?.version ?? item.catalogVersion ?? value.catalogVersion,
      departmentCode: item.departmentCode,
      departmentName: item.departmentName,
      provinceCode: item.provinceCode,
      provinceName: item.provinceName,
      districtCode: item.districtCode,
      districtName: item.districtName,
      bounds: item.bounds,
    });
    setSearchQuery('');
    setSuggestions([]);
    setSuggestionsOpen(false);
  }

  useEffect(() => {
    let active = true;
    setError(null);
    administrativeList('departments')
      .then((result) => {
        if (!active) return;
        const options = piuraOnly
          ? result.items.filter((row) => row.code === PIURA_DEPARTMENT_CODE)
          : result.items;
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
      .catch((err) => {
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
        .then((result) => {
          if (active) setProvinces(result.items);
        })
        .catch((err) => {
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
        .then((result) => {
          if (active) setDistricts(result.items);
        })
        .catch((err) => {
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
      {depth >= 3 && (
        <div className="territory-autocomplete">
          <label className="territory-autocomplete-field">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              role="combobox"
              aria-expanded={suggestionsOpen && suggestions.length > 0}
              aria-controls={listboxId}
              aria-autocomplete="list"
              placeholder="Buscar distrito o provincia (ej. Catacaos, Sullana…)"
              value={searchQuery}
              onFocus={() => setSuggestionsOpen(true)}
              onBlur={() => window.setTimeout(() => setSuggestionsOpen(false), 160)}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setSuggestionsOpen(true);
              }}
            />
            {searchQuery && (
              <button
                type="button"
                className="territory-autocomplete-clear"
                aria-label="Limpiar búsqueda de ubicación"
                onClick={() => {
                  setSearchQuery('');
                  setSuggestions([]);
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </label>
          {suggestionsOpen && suggestions.length > 0 && (
            <ul id={listboxId} role="listbox" className="territory-autocomplete-list">
              {suggestions.map((item) => (
                <li
                  key={item.districtCode}
                  role="option"
                  aria-selected={item.districtCode === value.districtCode}
                >
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applySuggestion(item)}
                  >
                    <strong>{item.districtName}</strong>
                    <small>
                      {item.provinceName} · {item.departmentName}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="territory-select-grid">
        <label>
          Departamento
          <select
            required
            value={value.departmentCode}
            disabled={piuraOnly || !departments.length}
            onChange={(event) => {
              const department = departments.find((row) => row.code === event.target.value);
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
            {departments.map((row) => (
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
              onChange={(event) => {
                const department = departments.find((row) => row.code === value.departmentCode);
                const province = provinces.find((row) => row.code === event.target.value);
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
                .filter((row) => row.departmentCode === value.departmentCode)
                .map((row) => (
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
              onChange={(event) => {
                const department = departments.find((row) => row.code === value.departmentCode);
                const province = provinces.find((row) => row.code === value.provinceCode);
                const district = districts.find((row) => row.code === event.target.value);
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
                .filter((row) => row.provinceCode === value.provinceCode)
                .map((row) => (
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
