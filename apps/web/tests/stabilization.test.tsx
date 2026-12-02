// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emergencyLink } from '../src/emergency-context';
import { clearPending, prepareCommand, readPending } from '../src/command-recovery';
import { OngNeedsMap } from '../src/OperationalMaps';
import { communityRequestStages } from '../src/request-progress';
import RequestPopulation from '../src/RequestPopulation';
import RequestOverview from '../src/RequestOverview';
import { isWeakPassword, maxAllowedContribution } from '@alivia/contracts/api';
import type { Data, Request } from '../src/types';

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

  it('communityRequestStages no marca una solicitud parcial como completamente atendida', () => {
    const partialRequest = {
      id: 'req-p',
      code: 'ALV-PARC',
      communeId: 'com-1',
      emergencyId: null,
      population: 50,
      situation: 'Faltan insumos',
      justification: '',
      priority: 'Alta',
      prioritySimulated: false,
      createdAt: '2026-12-01T10:00:00Z',
      lines: [{ productId: 'agua', quantity: 100 }],
      balance: [
        {
          productId: 'agua',
          quantity: 100,
          requested: 100,
          approved: 20,
          withdrawn: 20,
          received: 20,
          approvedNotReceived: 0,
          unassigned: 80,
          unsatisfied: 80,
        },
      ],
      state: 'PARCIAL',
    };
    const completedPartialDispatch = {
      id: 'disp-1',
      code: 'TR-1',
      assignmentId: 'a-1',
      requestId: 'req-p',
      communeId: 'com-1',
      ngoId: 'ngo-1',
      warehouseId: 'wh-1',
      brigadeId: 'bri-1',
      state: 'LLEGADA_REGISTRADA',
      createdAt: '2026-12-01T10:05:00Z',
      withdrawnAt: '2026-12-01T10:15:00Z',
      arrivedAt: '2026-12-01T10:30:00Z',
      lines: [{ productId: 'agua', quantity: 20 }],
    };
    const data = {
      assignments: [],
      dispatches: [completedPartialDispatch],
      receipts: [
        {
          id: 'rec-1',
          dispatchId: 'disp-1',
          requestId: 'req-p',
          communeId: 'com-1',
          state: 'CONFORME',
          final: true,
          confirmedAt: '2026-12-01T11:00:00Z',
          confirmedBy: 'u-1',
          observation: '',
          lines: [],
        },
      ],
    } as unknown as Data;

    const stages = communityRequestStages(data, partialRequest, completedPartialDispatch);
    expect(stages.find((s) => s.key === 'confirmed')?.status).not.toBe('done');
    expect(stages.find((s) => s.key === 'committed')?.status).toBe('current');
  });

  it('maxAllowedContribution e isWeakPassword aplican topes racionales y reglas de seguridad', () => {
    expect(maxAllowedContribution(4, 4)).toBe(9);
    expect(maxAllowedContribution(100, 100)).toBe(125);
    expect(maxAllowedContribution(100, 0)).toBe(0);
    expect(maxAllowedContribution(10_000, 10_000)).toBe(5_000);
    expect(isWeakPassword('12345678')).toBe(true);
    expect(isWeakPassword('aaaaaaaa')).toBe(true);
    expect(isWeakPassword('Piura#26')).toBe(false);
  });

  it('RequestPopulation permite elegir chips o escribir un número sin pisar el estado', () => {
    function Harness() {
      const [draft, setDraft] = useState({ population: '', populationUnknown: true });
      return (
        <>
          <RequestPopulation
            value={draft.population}
            unknown={draft.populationUnknown}
            change={(population) => setDraft((prev) => ({ ...prev, population }))}
            setUnknown={(populationUnknown) => setDraft((prev) => ({ ...prev, populationUnknown }))}
            onUpdate={({ population, populationUnknown }) =>
              setDraft((prev) => ({ ...prev, population, populationUnknown }))
            }
            error={null}
          />
          <output data-testid="pop-state">
            {draft.populationUnknown ? 'unknown' : draft.population}
          </output>
        </>
      );
    }

    render(<Harness />);
    expect(screen.getByTestId('pop-state').textContent).toBe('unknown');

    fireEvent.click(screen.getByRole('button', { name: '25' }));
    expect(screen.getByTestId('pop-state').textContent).toBe('25');
    expect(screen.getByRole('button', { name: '25' }).getAttribute('aria-pressed')).toBe('true');

    const input = screen.getByLabelText('Personas afectadas, estimación') as HTMLInputElement;
    expect(input.value).toBe('25');

    fireEvent.change(input, { target: { value: '145' } });
    expect(screen.getByTestId('pop-state').textContent).toBe('145');
    expect(screen.getByRole('button', { name: 'Por confirmar' }).getAttribute('aria-pressed')).toBe(
      'false',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Por confirmar' }));
    expect(screen.getByTestId('pop-state').textContent).toBe('unknown');
    expect(input.value).toBe('');
  });

  it('RequestOverview organiza pestañas y filtra solicitudes grandes por estado, categoría y desglose', () => {
    const categories = ['Alimentación', 'Agua y saneamiento', 'Refugio', 'Salud y dengue'];
    const products = Array.from({ length: 14 }, (_, i) => ({
      id: `prod-${i + 1}`,
      name: `Insumo ${i + 1}`,
      unit: 'unidad',
      category: categories[i % categories.length],
      expires: false,
    }));
    const balance = products.map((product, i) => {
      const complete = i < 4;
      return {
        productId: product.id,
        quantity: 20,
        requested: 20,
        approved: complete ? 20 : 5,
        withdrawn: complete ? 20 : 0,
        received: complete ? 20 : 0,
        approvedNotReceived: complete ? 0 : 5,
        unassigned: complete ? 0 : 15,
        unsatisfied: complete ? 0 : 20,
      };
    });
    const req = {
      id: 'req-many',
      code: 'ALV-MANY14',
      communeId: 'com-1',
      emergencyId: null,
      population: 80,
      situation: 'Inundación en 3 sectores',
      justification: '',
      priority: 'Alta',
      prioritySimulated: false,
      createdAt: '2026-12-01T10:00:00Z',
      lines: balance.map((b) => ({ productId: b.productId, quantity: b.requested })),
      balance,
      state: 'PARCIAL',
    } as unknown as Request;
    const data = {
      products,
      assignments: [],
      dispatches: [],
      receipts: [],
    } as unknown as Data;

    render(
      <RequestOverview
        data={data}
        request={req}
        deliveriesCount={0}
        deliveriesPanel={<p>Panel entregas</p>}
        detailsPanel={<p>Panel información</p>}
        contextSummary={{
          situation: req.situation,
          population: 80,
          createdAt: '01/12/2026',
          priority: 'Alta',
        }}
      />,
    );

    expect(screen.getByRole('tab', { name: /Productos/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Entregas/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Información/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Completos (4)' }));
    expect(screen.getByText('Insumo 1')).toBeTruthy();
    expect(screen.queryByText('Insumo 5')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Insumo 1/i }));
    expect(screen.getByText('Sin aporte')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /Información/i }));
    expect(screen.getByText('Panel información')).toBeTruthy();
  });
});
