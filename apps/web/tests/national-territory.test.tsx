// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Data, PageProps } from '../src/types';

const navigateMock = vi.hoisted(() => vi.fn());

vi.mock('../src/navigation', () => ({
  configureNavigation: vi.fn(),
  navigate: navigateMock,
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

import { NgoRequestsPage } from '../src/OngPages';
import { OngNeedsMap } from '../src/OperationalMaps';
import AvailablePickups from '../src/AvailablePickups';
import { RegionScopeBar } from '../src/RegionScopeBar';
import {
  PERU_DEPARTMENTS,
  departmentLabel,
  formatAreaLabel,
  formatPeruTerritory,
} from '../src/peru-departments';
import { directoryFilters, movementFilters, movementSuffix, suffix } from '../src/public-tracking';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState({}, '', '/');
});

describe('cobertura nacional Perú y filtros regionales', () => {
  it('incluye los 25 departamentos oficiales del Perú con nombres legibles', () => {
    expect(PERU_DEPARTMENTS).toHaveLength(25);
    expect(departmentLabel('08')).toBe('Cusco');
    expect(departmentLabel('15')).toBe('Lima');
    expect(departmentLabel('20')).toBe('Piura');
    expect(departmentLabel('16')).toBe('Loreto');
    expect(formatPeruTerritory('Cusco', 'Cusco', 'Cusco', true)).toBe('Cusco, Cusco · Cusco');
    expect(formatPeruTerritory('Cusco', 'Cusco', 'Cusco', false)).toBe(
      'Provincia de Cusco · Cusco',
    );
    expect(formatPeruTerritory('Catacaos', 'Piura', 'Piura', true)).toBe('Catacaos, Piura · Piura');
    expect(formatPeruTerritory('Paita', 'Paita', 'Piura', true)).toBe('Paita, Paita · Piura');
    expect(formatPeruTerritory('Chulucanas', 'Morropón', 'Piura', true)).toBe(
      'Chulucanas, Morropón · Piura',
    );
    expect(
      formatAreaLabel({
        districtName: 'HUANUCO',
        provinceName: 'HUANUCO',
        departmentCode: '10',
        departmentName: 'HUANUCO',
      }),
    ).toBe('Huánuco, Huánuco · Huánuco');
  });

  it('RegionScopeBar inicia en departamento propio y ofrece botón Todo el Perú a 1 clic', () => {
    window.history.replaceState({}, '', '/ong/solicitudes');
    render(
      <RegionScopeBar
        summary={{
          ownDepartmentCode: '20',
          ownDepartmentName: 'PIURA',
          activeDepartment: '20',
          localCount: 2,
          nationalCount: 7,
        }}
      />,
    );

    const ownBtn = screen.getByRole('button', { name: /Mi región: Piura/i });
    const allBtn = screen.getByRole('button', { name: /Todo el Perú/i });
    expect(ownBtn.getAttribute('aria-pressed')).toBe('true');
    expect(allBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(allBtn);
    expect(navigateMock).toHaveBeenCalledWith('/ong/solicitudes?department=all');

    const deptSelect = screen.getByRole('combobox', { name: 'Filtrar por departamento' });
    fireEvent.change(deptSelect, { target: { value: '08' } });
    expect(navigateMock).toHaveBeenCalledWith('/ong/solicitudes?department=08');
  });

  it('ONG Atender ofrece acceso rápido a todo el Perú cuando su región no tiene solicitudes', () => {
    window.history.replaceState({}, '', '/ong/solicitudes');
    const props = {
      busy: false,
      command: vi.fn(),
      data: {
        user: {
          id: 'u1',
          name: 'ONG Lima',
          role: 'ONG',
          entityId: 'ngo-1',
          ngoPermissions: ['contributions'],
        },
        communes: [],
        ngos: [{ id: 'ngo-1', name: 'ONG Lima' }],
        brigades: [],
        products: [],
        requests: [],
        workspace: {
          screen: '/ong/solicitudes',
          pagination: {},
          totals: {},
          summary: { requests: 0 },
          regionSummary: {
            ownDepartmentCode: '15',
            ownDepartmentName: 'LIMA',
            activeDepartment: '15',
            localCount: 0,
            nationalCount: 4,
          },
        },
      } as unknown as Data,
    } as PageProps;

    render(
      <MemoryRouter>
        <NgoRequestsPage {...props} />
      </MemoryRouter>,
    );

    expect(screen.getByText(/No hay necesidades pendientes en Lima/i)).toBeTruthy();
    const nationalBtn = screen.getByRole('button', {
      name: /Ver solicitudes de todo el Perú \(4\)/i,
    });
    fireEvent.click(nationalBtn);
    expect(navigateMock).toHaveBeenCalledWith('/ong/solicitudes?department=all');
  });

  it('Brigada Ayuda disponible muestra departamento destino y filtro regional', async () => {
    window.history.replaceState({}, '', '/brigada/disponibles?department=all');
    const props = {
      busy: false,
      command: vi.fn(),
      data: {
        user: {
          id: 'u2',
          name: 'Brigada',
          role: 'BRI',
          entityId: 'bri-1',
          brigadePermissions: ['transfers'],
        },
        communes: [
          {
            id: 'com-cusco',
            name: 'Comunidad San Blas',
            zone: 'Cusco',
            administrativeArea: {
              countryCode: 'PE',
              departmentCode: '08',
              departmentName: 'CUSCO',
              provinceCode: '0801',
              provinceName: 'CUSCO',
              districtCode: '080101',
              districtName: 'CUSCO',
              catalogVersion: 'v1',
            },
          },
        ],
        ngos: [
          {
            id: 'ngo-1',
            name: 'ONG Andina',
            administrativeArea: {
              countryCode: 'PE',
              departmentCode: '08',
              departmentName: 'CUSCO',
              provinceCode: '0801',
              provinceName: 'CUSCO',
              districtCode: '080101',
              districtName: 'CUSCO',
              catalogVersion: 'v1',
            },
          },
        ],
        warehouses: [{ id: 'w-1', name: 'Almacén Cusco', ngoId: 'ngo-1' }],
        brigades: [{ id: 'bri-1', name: 'Brigada Lima' }],
        products: [{ id: 'agua', name: 'Agua potable', unit: 'bidón' }],
        availablePickups: [
          {
            id: 'a-1',
            version: 1,
            communeId: 'com-cusco',
            ngoId: 'ngo-1',
            warehouseId: 'w-1',
            usable: true,
            lines: [{ productId: 'agua', quantity: 10 }],
          },
        ],
        workspace: {
          screen: '/brigada/disponibles?department=all',
          pagination: {},
          totals: {},
          summary: { requests: 0 },
          regionSummary: {
            ownDepartmentCode: '15',
            ownDepartmentName: 'LIMA',
            activeDepartment: 'all',
            localCount: 0,
            nationalCount: 1,
          },
        },
      } as unknown as Data,
    } as PageProps;

    render(
      <MemoryRouter>
        <AvailablePickups {...props} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Comunidad San Blas')).toBeTruthy();
    });
    expect(screen.getByText('Cusco, Cusco · Cusco')).toBeTruthy();
    expect(screen.getByText('Recogida: Almacén Cusco · ONG Andina (Cusco)')).toBeTruthy();
  });

  it('filtros públicos /rastrear y /movimientos validan y serializan ?department=01..25', () => {
    const validCases = directoryFilters('?department=08&stage=open');
    expect(validCases.department).toBe('08');
    expect(suffix(validCases)).toBe('?stage=open&department=08');

    const invalidCases = directoryFilters('?department=99');
    expect(invalidCases.department).toBe('');
    expect(suffix(invalidCases)).toBe('');

    const validMov = movementFilters('?department=15&category=entregas');
    expect(validMov.department).toBe('15');
    expect(movementSuffix(validMov)).toBe('?category=entregas&department=15');
  });

  it('OngNeedsMap muestra barra regional y botón Todo el Perú cuando no hay solicitudes locales', () => {
    window.history.replaceState({}, '', '/ong/dashboard?map=1');
    const data = {
      user: {
        id: 'u1',
        name: 'ONG Lima',
        role: 'ONG',
        entityId: 'ngo-1',
        ngoPermissions: ['contributions'],
      },
      communes: [],
      ngos: [{ id: 'ngo-1', name: 'ONG Lima' }],
      warehouses: [],
      requests: [],
      assignments: [],
      emergencies: [],
      geographicScenarios: [],
      products: [],
      map: { bounds: [-81.3, -18.3, -68.6, 0], tileUrl: '', attribution: '' },
      workspace: {
        screen: '/ong/dashboard?map=1',
        pagination: {},
        totals: {},
        summary: { requests: 0 },
        regionSummary: {
          ownDepartmentCode: '15',
          ownDepartmentName: 'LIMA',
          activeDepartment: '15',
          localCount: 0,
          nationalCount: 3,
        },
      },
    } as unknown as Data;

    render(
      <MemoryRouter>
        <OngNeedsMap data={data} />
      </MemoryRouter>,
    );

    expect(screen.getByText(/No hay solicitudes en Lima/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ver solicitudes de todo el Perú \(3\)/i }));
    expect(navigateMock).toHaveBeenCalledWith('/ong/dashboard?map=1&department=all');
  });
});
