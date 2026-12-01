// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emergencyLink } from '../src/emergency-context';
import { clearPending, prepareCommand, readPending } from '../src/command-recovery';
import { OngNeedsMap } from '../src/OperationalMaps';
import type { Data } from '../src/types';

vi.mock('../src/RouteScenarioMap', () => ({
  default: () => <div data-testid="mock-map" />,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('estabilización web y resiliencia offline', () => {
  it('emergencyLink no añade ?emergency=all y limpia parámetros heredados', () => {
    window.history.replaceState({}, '', '/comuna/solicitudes');
    expect(emergencyLink('/comuna/recepciones')).toBe('/comuna/recepciones');
    expect(emergencyLink('/comuna/solicitudes?emergency=open')).toBe('/comuna/solicitudes');
    expect(emergencyLink('/ong/asignaciones?page=2&emergency=all')).toBe(
      '/ong/asignaciones?page=2',
    );
  });

  it('clearPending desbloquea nuevos envíos tras descartar un comando sin payload (404)', async () => {
    const bag = new Map<string, string>();
    const storage = {
      getItem: (k: string) => bag.get(k) ?? null,
      setItem: (k: string, v: string) => {
        bag.set(k, v);
      },
      removeItem: (k: string) => {
        bag.delete(k);
      },
    };
    const first = await prepareCommand(
      storage,
      'user-1',
      'RECEIVE',
      { id: 'd-1', version: 0 },
      ['alivia:draft:user-1:receipt:d-1:0'],
      'op-1',
      { workspace: 'COM:c-1', screen: '/comuna/recepciones/d-1' },
      null,
      false,
    );
    expect(readPending(storage, 'user-1', 'op-1')?.key).toBe(first.key);
    await expect(
      prepareCommand(storage, 'user-1', 'CREATE_REQUEST', { situation: 'Nueva' }, [], 'op-1'),
    ).rejects.toThrow('Comprueba el envío pendiente');

    clearPending(storage, 'user-1', 'op-1', first.key);
    expect(readPending(storage, 'user-1', 'op-1')).toBeNull();

    const next = await prepareCommand(
      storage,
      'user-1',
      'CREATE_REQUEST',
      { situation: 'Nueva' },
      [],
      'op-1',
    );
    expect(next.type).toBe('CREATE_REQUEST');
  });

  it('OngNeedsMap lista solicitudes pendientes sin proposals y enlaza a /ong/solicitudes/:id', () => {
    const data = {
      user: {
        id: 'u-1',
        name: 'Gestor',
        role: 'ONG',
        entityId: 'ngo-1',
        active: true,
        ngoRole: 'RESPONSIBLE',
        ngoPermissions: ['contributions', 'inventory', 'deliveries', 'members'],
      },
      ngoAccessVersion: 1,
      products: [{ id: 'agua', name: 'Agua', unit: 'litros', category: 'Agua', expires: false }],
      communes: [
        {
          id: 'com-1',
          name: 'Catacaos',
          zone: 'Catacaos',
          position: [-5.27, -80.68],
          risk: 'ALTO',
          priority: 'ALTA',
          population: 200,
        },
      ],
      ngos: [{ id: 'ngo-1', name: 'ONG Piura', short: 'ONG' }],
      brigades: [],
      warehouses: [],
      requests: [
        {
          id: 'req-1',
          code: 'ALV-REQ1',
          communeId: 'com-1',
          emergencyId: null,
          population: 200,
          situation: 'Falta agua potable',
          justification: 'Corte de servicio',
          priority: 'ALTA',
          prioritySimulated: false,
          createdAt: '2026-12-01T10:00:00Z',
          lines: [{ productId: 'agua', quantity: 20 }],
          balance: [
            {
              productId: 'agua',
              quantity: 20,
              requested: 20,
              approved: 0,
              withdrawn: 0,
              received: 0,
              approvedNotReceived: 0,
              unassigned: 20,
              unsatisfied: 20,
            },
          ],
          state: 'ABIERTA',
        },
      ],
      proposals: [],
      assignments: [],
      dispatches: [],
      receipts: [],
      lots: [],
      stock: [],
      warehouseStock: [],
      movements: [],
      reports: [],
      emergencies: [],
      activeEmergencyId: null,
      geographicScenarios: [],
      graph: null,
      map: { tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '' },
      demoMode: false,
      simulatedOperations: false,
      assessmentMethod: {
        riskSource: '',
        prioritySource: '',
        riskRule: '',
        priorityRule: '',
        limitation: '',
      },
      workspace: {
        screen: '/ong/dashboard?map=1',
        revision: '1',
        generatedAt: '2026-12-01T10:00:00Z',
        totals: {},
        territories: [],
        pagination: {},
        lotOptions: [],
        summary: {
          requests: 1,
          fulfilled: 0,
          unassigned: 1,
          pendingProposals: 0,
          pendingAuthorization: 0,
          pendingReceipts: 0,
          receipts: 0,
          pendingWithdrawal: 0,
          inTransit: 0,
          interrupted: 0,
          incidents: 0,
          affectedReservations: 0,
          highRisk: 1,
          communities: 1,
          arrived: 0,
          lots: 0,
          totals: [],
        },
      },
    } as unknown as Data;

    render(<OngNeedsMap data={data} />);
    const link = screen.getByRole('link', { name: 'Responder solicitud' });
    expect(link.getAttribute('href')).toBe('/ong/solicitudes/req-1');
  });
});
