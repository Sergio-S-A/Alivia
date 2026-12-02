import test from 'node:test';
import assert from 'node:assert/strict';
import { clientModuleUrl } from './helpers/client-module.mjs';

const { communityRequestStep } = await import(
  clientModuleUrl(new URL('../apps/web/src/request-progress.ts', import.meta.url))
);
const request = { id: 'request-test', state: 'PRESENTADA', balance: [{ received: 0 }] };
const data = {
  communityAccessVersion: 1,
  user: { communityRole: 'REPRESENTATIVE' },
  receipts: [],
  assignments: [],
};
const dispatch = { id: 'dispatch-test', state: 'LLEGADA_REGISTRADA' };

test('solicitud pendiente y aporte reservado explican el siguiente paso sin ofrecer acciones de ONG a la comunidad', () => {
  assert.equal(communityRequestStep(data, request).title, 'Pendiente de aporte');
  assert.equal(communityRequestStep(data, request).deliveryAction, undefined);
  const reserved = communityRequestStep(
    { ...data, assignments: [{ requestId: request.id, state: 'RESERVADA' }] },
    request,
  );
  assert.equal(reserved.title, 'Aporte confirmado');
  assert.equal(reserved.deliveryAction, undefined);
});

test('la proyección de comunidad reconoce un aporte confirmado aunque no incluya las asignaciones internas', () => {
  const projected = {
    ...request,
    state: 'EN_ATENCION',
    balance: [{ received: 0, approved: 4, approvedNotReceived: 4 }],
  };
  const step = communityRequestStep(data, projected);
  assert.equal(step.title, 'Aporte confirmado');
  assert.match(step.detail, /preparar/);
  assert.equal(step.deliveryAction, undefined);
});

test('llegada y recepción parcial mantienen acciones distintas y respetan la representación', () => {
  assert.equal(communityRequestStep(data, request, dispatch).deliveryAction, 'Confirmar recepción');
  const partial = { ...data, receipts: [{ dispatchId: dispatch.id, final: false }] };
  assert.equal(
    communityRequestStep(partial, request, dispatch).deliveryAction,
    'Completar recepción',
  );
  const member = communityRequestStep(
    { ...data, user: { communityRole: 'COLLABORATOR' } },
    request,
    dispatch,
  );
  assert.equal(member.deliveryAction, 'Ver entrega');
  assert.match(member.detail, /representante/);
});

test('traslado, incidencias y reposición conservan su responsable', () => {
  assert.equal(
    communityRequestStep(data, request, { ...dispatch, state: 'EN_TRANSITO' }).title,
    'Ayuda en camino',
  );
  assert.equal(
    communityRequestStep(data, request, { ...dispatch, state: 'INTERRUMPIDO' }).tone,
    'warning',
  );
  const receipt = {
    dispatchId: dispatch.id,
    final: true,
    state: 'CON_OBSERVACIONES',
    lines: [{ damaged: 1, wrong: 0, missing: 0 }],
  };
  assert.match(
    communityRequestStep({ ...data, receipts: [receipt] }, request, dispatch).detail,
    /Revisa/,
  );
  const authorized = { ...receipt, lines: [{ ...receipt.lines[0], replacement: { damaged: 1 } }] };
  assert.match(
    communityRequestStep({ ...data, receipts: [authorized] }, request, dispatch).detail,
    /ONG/,
  );
});

test('recibir una entrega no declara atendida la solicitud que aún tiene saldo', () => {
  const received = { ...request, state: 'PARCIAL', balance: [{ received: 4 }] };
  const completedDispatch = { ...dispatch, state: 'LLEGADA_REGISTRADA' };
  const receipt = { dispatchId: dispatch.id, final: true, state: 'CONFORME' };
  assert.equal(
    communityRequestStep({ ...data, receipts: [receipt] }, received, completedDispatch).title,
    'Ayuda recibida parcialmente',
  );
  assert.equal(
    communityRequestStep(
      { ...data, receipts: [receipt] },
      { ...received, state: 'ATENDIDA' },
      completedDispatch,
    ).title,
    'Solicitud atendida',
  );
});
