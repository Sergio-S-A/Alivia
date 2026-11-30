import { useId, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { BrigadePermission, CommunityPermission, NgoPermission } from './types';

export interface RolePreset<P extends string> {
  id: string;
  name: string;
  description: string;
  permissions: P[];
}

export const communityPermissionLabels: Record<CommunityPermission, string> = {
  requests: 'Crear y corregir solicitudes',
  receipts: 'Confirmar entregas y subir foto de evidencia',
  centers: 'Gestionar puntos de ayuda',
  members: 'Gestionar equipo',
};

export const communityRolePresets: RolePreset<CommunityPermission>[] = [
  {
    id: 'gestor',
    name: 'Gestor',
    description: 'Crea y corrige solicitudes, gestiona puntos de ayuda y administra el equipo.',
    permissions: ['requests', 'centers', 'members'],
  },
  {
    id: 'recepcionista',
    name: 'Recepcionista',
    description: 'Confirma la llegada de entregas, registra el conteo y toma foto de evidencia.',
    permissions: ['receipts'],
  },
  {
    id: 'coordinador',
    name: 'Coordinador operativo',
    description: 'Pide ayuda, gestiona puntos y confirma recepciones con evidencia.',
    permissions: ['requests', 'receipts', 'centers'],
  },
  {
    id: 'consulta',
    name: 'Solo consulta',
    description: 'Consulta solicitudes y seguimiento sin modificar registros.',
    permissions: [],
  },
];

export const ngoRolePresets: RolePreset<NgoPermission>[] = [
  {
    id: 'gestor-ong',
    name: 'Gestor de ONG',
    description: 'Administra inventario, aportes, despachos y equipo de la organización.',
    permissions: ['inventory', 'contributions', 'deliveries', 'members'],
  },
  {
    id: 'almacen',
    name: 'Encargado de almacén y entregas',
    description: 'Registra ingresos de inventario y prepara despachos para brigadas.',
    permissions: ['inventory', 'deliveries'],
  },
  {
    id: 'aportes',
    name: 'Gestor de aportes',
    description: 'Confirma aportes a comunidades y coordina la salida de entregas.',
    permissions: ['contributions', 'deliveries'],
  },
  {
    id: 'consulta-ong',
    name: 'Solo consulta',
    description: 'Consulta inventario, solicitudes y seguimiento sin modificar registros.',
    permissions: [],
  },
];

export const brigadeRolePresets: RolePreset<BrigadePermission>[] = [
  {
    id: 'coordinador-brigada',
    name: 'Coordinador de brigada',
    description: 'Asume traslados, registra entregas y gestiona integrantes de la brigada.',
    permissions: ['transfers', 'members'],
  },
  {
    id: 'transportista',
    name: 'Transportista',
    description: 'Asume cargas disponibles y registra retiro y llegada en destino.',
    permissions: ['transfers'],
  },
  {
    id: 'consulta-brigada',
    name: 'Solo consulta',
    description: 'Consulta los traslados de la brigada sin modificar registros.',
    permissions: [],
  },
];

function samePermissionSet<P extends string>(a: readonly P[], b: readonly P[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every(item => setA.has(item));
}

export function matchRolePreset<P extends string>(
  permissions: readonly P[],
  presets: readonly RolePreset<P>[],
): RolePreset<P> | undefined {
  return presets.find(preset => samePermissionSet(preset.permissions, permissions));
}

export function describeMemberRole<P extends string>(
  permissions: readonly P[],
  presets: readonly RolePreset<P>[],
  labels: Record<P, string>,
): { title: string; summary: string } {
  const matched = matchRolePreset(permissions, presets);
  if (matched) {
    return { title: matched.name, summary: matched.description };
  }
  return {
    title: 'Rol personalizado',
    summary: permissions.map(key => labels[key]).join(' · '),
  };
}

export function RolePresetSelector<P extends string>({
  value,
  onChange,
  allowed,
  presets,
  labels,
  legend = 'Rol y funciones',
}: {
  value: P[];
  onChange: (next: P[]) => void;
  allowed: P[];
  presets: readonly RolePreset<P>[];
  labels: Record<P, string>;
  legend?: string;
}) {
  const availablePresets = presets.filter(preset =>
    preset.permissions.every(permission => allowed.includes(permission)),
  );
  const matched = matchRolePreset(value, availablePresets);
  const [customOpen, setCustomOpen] = useState(!matched && value.length > 0);
  const groupName = useId();

  return (
    <fieldset className="permission-fields role-preset-fields">
      <legend>{legend}</legend>
      <div className="role-preset-grid" role="radiogroup" aria-label={legend}>
        {availablePresets.map(preset => {
          const active = matched?.id === preset.id;
          return (
            <label
              key={preset.id}
              className={`role-preset-card${active ? ' is-selected' : ''}`}
            >
              <input
                type="radio"
                name={groupName}
                checked={active}
                onChange={() => onChange([...preset.permissions])}
              />
              <div>
                <strong>{preset.name}</strong>
                <small>{preset.description}</small>
              </div>
            </label>
          );
        })}
      </div>

      {allowed.length > 0 && (
        <div className="role-custom-block">
          <button
            type="button"
            className="btn text role-custom-toggle"
            aria-expanded={customOpen}
            onClick={() => setCustomOpen(open => !open)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            {customOpen ? 'Ocultar permisos puntuales' : 'Ajustar permisos puntuales'}
          </button>
          {customOpen && (
            <div className="role-custom-checks">
              {allowed.map(permission => (
                <label key={permission} className="check">
                  <input
                    type="checkbox"
                    checked={value.includes(permission)}
                    onChange={event =>
                      onChange(
                        event.target.checked
                          ? [...value, permission]
                          : value.filter(item => item !== permission),
                      )
                    }
                  />
                  {labels[permission]}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}
