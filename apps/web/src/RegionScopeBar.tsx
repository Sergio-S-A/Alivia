import { Globe2, MapPin } from 'lucide-react';
import { PERU_DEPARTMENTS, departmentLabel } from './peru-departments';
import type { RegionSummary } from './types';
import { setWorkspaceFilters } from './WorkspaceControls';

export function RegionScopeBar({
  summary,
  label = 'Ámbito territorial',
}: {
  summary?: RegionSummary;
  label?: string;
}) {
  if (!summary) return null;
  const ownCode = summary.ownDepartmentCode ?? '';
  const ownName = departmentLabel(ownCode, summary.ownDepartmentName);
  const isAll = summary.activeDepartment === 'all';
  const isOwn = Boolean(ownCode) && summary.activeDepartment === ownCode;
  const selectedDept = isAll ? '' : summary.activeDepartment;

  return (
    <div className="region-scope-bar" role="region" aria-label={label}>
      <div className="region-scope-toggles" role="group" aria-label="Alcance rápido">
        {ownCode && (
          <button
            type="button"
            className={`region-scope-pill${isOwn ? ' active' : ''}`}
            aria-pressed={isOwn}
            onClick={() => setWorkspaceFilters({ department: '' })}
          >
            <MapPin size={15} aria-hidden="true" />
            <span>Mi región: {ownName}</span>
            <b aria-label={`${summary.localCount} en ${ownName}`}>{summary.localCount}</b>
          </button>
        )}
        <button
          type="button"
          className={`region-scope-pill${isAll ? ' active' : ''}`}
          aria-pressed={isAll}
          onClick={() => setWorkspaceFilters({ department: 'all' })}
        >
          <Globe2 size={15} aria-hidden="true" />
          <span>Todo el Perú</span>
          <b aria-label={`${summary.nationalCount} en todo el Perú`}>{summary.nationalCount}</b>
        </button>
      </div>

      <label className="region-scope-select">
        <span>Departamento</span>
        <select
          aria-label="Filtrar por departamento"
          value={selectedDept}
          onChange={(event) => {
            const next = event.target.value;
            setWorkspaceFilters({
              department: !next ? 'all' : next === ownCode ? '' : next,
            });
          }}
        >
          <option value="">Todo el Perú</option>
          {PERU_DEPARTMENTS.map((dept) => (
            <option key={dept.code} value={dept.code}>
              {dept.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function AdminDepartmentFilter({
  value,
  onChange,
  total,
}: {
  value: string;
  onChange: (next: string) => void;
  total?: number;
}) {
  return (
    <div className="admin-region-filter">
      <label>
        Departamento
        <select
          aria-label="Filtrar por departamento"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Todo el Perú</option>
          {PERU_DEPARTMENTS.map((dept) => (
            <option key={dept.code} value={dept.code}>
              {dept.name}
            </option>
          ))}
        </select>
      </label>
      {value && (
        <button type="button" className="btn text" onClick={() => onChange('')}>
          Ver todo el Perú
        </button>
      )}
      {typeof total === 'number' && value && (
        <span className="admin-region-count" role="status">
          {total} {total === 1 ? 'registro' : 'registros'} en {departmentLabel(value)}
        </span>
      )}
    </div>
  );
}
