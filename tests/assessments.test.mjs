import { supportPayload } from './helpers/operation-inputs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessRisk,
  assessPriority,
  compareAttention,
  communityScenarios,
  assessmentMethod,
} from '../apps/api/src/assessments.mjs';
import { createSeed } from '../apps/api/src/seed.mjs';
import { execute, view, validateState } from '../apps/api/src/model.mjs';

const baseline = createSeed();
function fresh() {
  const d = structuredClone(baseline);
  for (const key of [
    'requests',
    'proposals',
    'assignments',
    'dispatches',
    'receipts',
    'reports',
    'audit',
  ])
    d[key] = [];
  d.responses = {};
  d.lots.forEach((l) => {
    l.physical = 0;
    l.reserved = 0;
  });
  d.lots.find((l) => l.ngoId === 'ong-amanecer' && l.productId === 'kit-alimentario').physical =
    100;
  return d;
}
const user = (d, entityId) => d.users.find((u) => u.entityId === entityId);
const request = (d, communeId, population, quantity) =>
  execute(d, user(d, communeId), 'CREATE_REQUEST', {
    population,
    situation: 'Afectación del escenario.',
    justification: 'Necesidades pendientes.',
    lines: [{ productId: 'kit-alimentario', quantity }],
  }).id;

test('riesgo combina peligro y vulnerabilidad; datos ausentes no equivalen a riesgo bajo', () => {
  assert.equal(assessRisk({ hazard: 3, vulnerability: 3 }).level, 'ALTO');
  assert.equal(assessRisk({ hazard: 2, vulnerability: 2 }).level, 'MEDIO');
  assert.equal(assessRisk({ hazard: 1, vulnerability: 2 }).level, 'BAJO');
  assert.equal(assessRisk({ hazard: 3 }).level, 'SIN_EVALUAR');
  assert.equal(assessRisk({ hazard: 4, vulnerability: 1 }).level, 'SIN_EVALUAR');
  assert.match(assessmentMethod.riskRule, /Escala propia del MVP/);
  assert.ok(Object.values(communityScenarios).every((c) => assessRisk(c).simulated));
});

test('prioridad considera necesidad, desplazamiento y accesibilidad y no copia el nivel de riesgo', () => {
  const needs = (productId) => [{ population: 40, lines: [{ productId, quantity: 10 }] }];
  assert.equal(assessRisk(communityScenarios.piura).level, 'BAJO');
  assert.equal(assessPriority(communityScenarios.piura, needs('carpa')).level, 'Alta');
  assert.equal(assessPriority(communityScenarios.piura, needs('higiene')).level, 'Media');
  assert.equal(assessPriority(communityScenarios.catacaos, needs('kit-alimentario')).level, 'Alta');
  assert.equal(assessPriority(communityScenarios['cura-mori'], needs('frazada')).level, 'Alta');
  assert.equal(
    assessPriority(communityScenarios.catacaos, [
      { population: 40, balance: [{ productId: 'agua', unsatisfied: 0 }] },
    ]).level,
    'Baja',
  );
  const unreported = assessPriority(communityScenarios.catacaos, []);
  assert.equal(unreported.hasRequests, false);
  assert.match(unreported.reasons[0], /confirmar necesidades/);
});

test('las necesidades se priorizan sin generar propuestas ni reservar stock', () => {
  const d = fresh(),
    medium = request(d, 'piura', 200, 100),
    high = request(d, 'catacaos', 320, 100);
  assert.deepEqual(
    view(d, user(d, 'ong-amanecer'))
      .requests.sort(compareAttention)
      .map((row) => row.id),
    [high, medium],
  );
  assert.deepEqual(d.proposals, []);
  assert.ok(d.lots.every((lot) => lot.reserved === 0));
  validateState(d);
});

test('la recepción reduce prioridad de atención sin reducir el riesgo ni reescribir el registro inicial', () => {
  const d = fresh(),
    requestId = request(d, 'catacaos', 80, 30);
  const assignment = execute(
    d,
    user(d, 'ong-amanecer'),
    'COMMIT_SUPPORT',
    supportPayload(d, requestId, 'acopio-amanecer'),
  ).id;
  execute(d, user(d, 'ong-amanecer'), 'PREPARE_DELIVERY', {
    id: assignment,
    confirmed: true,
    version: 0,
  });
  const dispatch = execute(d, user(d, 'brigada-norte'), 'CLAIM_DELIVERY', {
    id: assignment,
    version: 1,
    capacityConfirmed: true,
  }).id;
  execute(d, user(d, 'brigada-norte'), 'WITHDRAW', { id: dispatch, complete: true });
  const beforeReceipt = view(d, user(d, 'catacaos'));
  assert.equal(beforeReceipt.requests[0].priority, 'Alta');
  execute(d, user(d, 'brigada-norte'), 'ARRIVE', { id: dispatch });
  execute(d, user(d, 'catacaos'), 'RECEIVE', {
    id: dispatch,
    lines: [
      {
        productId: 'kit-alimentario',
        conforming: 30,
        missing: 0,
        damaged: 0,
        wrong: 0,
        reason: '',
      },
    ],
  });
  const projected = view(d, user(d, 'catacaos'));
  assert.equal(projected.requests[0].priority, 'Baja');
  assert.equal(projected.requests[0].priorityAtCreation, 'Alta');
  assert.equal(projected.communes[0].risk, 'ALTO');
  assert.equal(d.requests[0].priority, 'Alta');
  validateState(d);
});

test('poblaciones de solicitudes no se suman como si fueran personas únicas', () => {
  const result = assessPriority(communityScenarios.piura, [
    { population: 80, lines: [] },
    { population: 120, lines: [] },
  ]);
  assert.equal(result.factors.population, 120);
});

test('todos los roles comparten la prioridad comunitaria aunque la brigada solo vea solicitudes de sus despachos', () => {
  const d = fresh(),
    ngo = user(d, 'ong-amanecer'),
    brigade = user(d, 'brigada-norte');
  execute(d, ngo, 'ADD_STOCK', {
    productId: 'frazada',
    quantity: 5,
    warehouseId: 'acopio-amanecer',
    expiry: null,
    cap: null,
  });
  const first = execute(d, user(d, 'la-arena'), 'CREATE_REQUEST', {
    population: 80,
    situation: 'Viviendas anegadas.',
    justification: 'Abrigo necesario.',
    lines: [{ productId: 'frazada', quantity: 5 }],
  }).id;
  const assignment = execute(
    d,
    ngo,
    'COMMIT_SUPPORT',
    supportPayload(d, first, 'acopio-amanecer'),
  ).id;
  execute(d, ngo, 'PREPARE_DELIVERY', { id: assignment, confirmed: true, version: 0 });
  assert.equal(view(d, brigade).communes.find((c) => c.id === 'la-arena').priority, 'Media');
  const second = execute(d, user(d, 'la-arena'), 'CREATE_REQUEST', {
    population: 80,
    situation: 'Sin suministro de agua potable.',
    justification: 'Atención inmediata.',
    lines: [{ productId: 'agua', quantity: 1000 }],
  }).id;
  const accounts = [user(d, 'la-arena'), ngo, brigade];
  const assessments = accounts.map(
    (u) => view(d, u).communes.find((c) => c.id === 'la-arena').priorityAssessment,
  );
  assert.ok(assessments.every((a) => a.level === 'Alta'));
  for (const assessment of assessments) assert.deepEqual(assessment, assessments[0]);
  const brigadeView = view(d, brigade);
  assert.ok(!brigadeView.requests.some((r) => r.id === second));
  assert.ok(brigadeView.requests.every((r) => !('lines' in r) && !('balance' in r)));
  validateState(d);
});
