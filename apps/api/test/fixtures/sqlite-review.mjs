import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { cleanUsernameState } from '../../src/clean-start.mjs';
import { activateAdministrator } from '../../src/communities.mjs';
import { openStore } from '../../src/database.mjs';
import { execute, finalizeEmergency } from '../../src/model.mjs';
import { preparePublicDemo, publicDemoUsernames } from '../../src/public-demo.mjs';
import { createVerifiedBackup } from '../../src/recovery.mjs';

export const demoUsername = publicDemoUsernames;
export const demoPassword = '123';
export const secondaryUsername = 'jose.aportes';
export const evidenceBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+XcAAAAASUVORK5CYII=',
  'base64',
);

export async function makeSqliteReview(directory, populated = true) {
  const data = join(directory, 'source');
  const snapshot = join(directory, 'snapshot.sqlite');
  if (populated) preparePublicDemo(data);
  const initial = populated ? null : cleanUsernameState(demoUsername.ADMIN);
  if (initial)
    writeFileSync(join(directory, 'state.json'), JSON.stringify(initial.state), {
      flag: 'wx',
      mode: 0o600,
    });
  const store = openStore(initial ? directory : data, { allowCreate: false });
  try {
    if (initial) {
      store.enroll((state) =>
        activateAdministrator(state, {
          token: initial.token,
          name: 'Administración de ensayo',
          password: 'ensayo-local-alivia',
        }),
      );
    } else {
      store.update((state) => {
        const user = (role, name) => {
          const alias = state.loginAliases.find(
            (row) => row.username === name && row.accessType === role,
          );
          return state.users.find((row) => row.id === alias.userId);
        };
        const community = user('COM', demoUsername.COM);
        const ngo = user('ONG', demoUsername.ONG);
        const admin = user('ADMIN', demoUsername.ADMIN);
        const suspended = user('ONG', 'nina.soto');
        const outgoing = user('BRI', demoUsername.BRI);
        const incoming = user('BRI', 'carmen.ruiz');
        const run = (actor, type, body) => execute(state, actor, type, body);
        run(admin, 'SET_ACCOUNT_STATE', {
          id: suspended.id,
          version: suspended.accountVersion,
          state: 'SUSPENDED',
          reason: 'Cuenta de ensayo suspendida.',
        });
        run(community, 'ADD_LOGIN_ACCESS', { accessType: 'ONG', username: secondaryUsername });
        const dispatch = state.dispatches[0];
        const id = dispatch.id;
        const [first, second] = dispatch.lines;
        run(outgoing, 'VERIFY_ROUTE', {
          id,
          available: true,
          source: 'Verificación de ensayo',
          location: 'Almacén',
        });
        run(outgoing, 'WITHDRAW', {
          id,
          lines: [{ ...first, quantity: first.quantity - 2 }, second],
          reason: 'Retiro parcial de ensayo.',
        });
        run(outgoing, 'OFFER_HANDOFF', {
          id,
          brigadeId: incoming.entityId,
          reason: 'Cambio de equipo.',
          location: 'Almacén',
        });
        run(incoming, 'ACCEPT_HANDOFF', { id, reason: 'Carga verificada.', location: 'Almacén' });
        run(incoming, 'VERIFY_ROUTE', {
          id,
          available: true,
          source: 'Verificación de ensayo',
          location: 'Ruta',
        });
        run(incoming, 'REQUEST_RETURN', {
          id,
          lines: [{ productId: first.productId, quantity: 1 }],
          reason: 'Embalaje dañado.',
          location: 'Almacén',
        });
        run(ngo, 'ACCEPT_RETURN', { id, reason: 'Verificado en el almacén.' });
        run(ngo, 'RESOLVE_LOSS', {
          id,
          lines: [{ productId: second.productId, quantity: 1 }],
          reason: 'Diferencia documentada.',
          location: 'Ruta',
        });
        run(incoming, 'ARRIVE', { id, location: 'Punto comunal' });
        const line = (productId, conforming, damaged = 0, missing = 0) => ({
          productId,
          conforming,
          damaged,
          wrong: 0,
          missing,
          reason: damaged || missing ? 'Diferencia de ensayo.' : '',
        });
        run(community, 'RECEIVE', {
          id,
          final: false,
          lines: [line(first.productId, 3), line(second.productId, 2)],
          evidence: {
            name: 'evidencia.png',
            data: 'data:image/png;base64,' + evidenceBytes.toString('base64'),
          },
        });
        const receipt = state.receipts[0];
        run(community, 'RECEIVE', {
          id,
          version: receipt.version,
          lines: [
            line(first.productId, first.quantity - 7, 1),
            line(second.productId, second.quantity - 4, 0, 1),
          ],
          observation: 'Recepción final del ensayo local.',
        });
        run(community, 'AUTHORIZE_REPLACEMENT', {
          id: receipt.id,
          version: receipt.version,
          reason: 'Reposición de ensayo.',
        });
        const request = state.requests.find((row) => row.id === dispatch.requestId);
        run(ngo, 'COMMIT_SUPPORT', {
          id: request.id,
          version: request.version,
          warehouseId: dispatch.warehouseId,
          lines: [{ productId: first.productId, quantity: 2 }],
        });
        run(community, 'AMEND_REQUEST', {
          id: request.id,
          version: request.version,
          population: request.population,
          situation: request.situation,
          lines: request.lines,
          reason: 'Actualización de ensayo.',
        });
        const historical = state.requests.find((row) => row.communeId !== request.communeId);
        const emergencyId = 'ensayo-historico';
        state.emergencies.push({ id: emergencyId, name: 'Expediente de ensayo', state: 'ACTIVA' });
        historical.emergencyId = emergencyId;
        finalizeEmergency(state, {
          id: 'cierre-ensayo',
          type: 'EMERGENCIA_FINALIZADA',
          emergencyId,
        });
      });
    }
    await createVerifiedBackup(store.path, snapshot);
  } finally {
    store.close();
  }
  return { snapshot, source: initial ? directory : data };
}
