import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomBytes, scryptSync } from 'node:crypto';
import { openStore } from './database.mjs';
import { cleanUsernameState } from './clean-start.mjs';
import { activateAdministrator, registerIdentity } from './communities.mjs';
import { execute } from './model.mjs';
import { administrativeMetadata } from './administrative-territory.mjs';

export const publicDemoUsernames = {
  ADMIN: 'super_admin',
  COM: 'jose.ramos',
  ONG: 'pablo.rivas',
  BRI: 'diego.salazar',
};

// This initializer creates synthetic records in its own directory, never imports a local database.
export function preparePublicDemo(directory) {
  const target = resolve(directory);
  if (existsSync(target)) {
    if (!existsSync(join(target, 'state.sqlite')))
      throw new Error(
        'La carpeta de la demo ya existe sin una base válida. Usa una carpeta nueva.',
      );
    const existing = new DatabaseSync(join(target, 'state.sqlite'), { readOnly: true });
    try {
      const settings = existing
        .prepare(
          "SELECT key, value FROM settings WHERE key IN ('publicDemoVersion', 'trainingWorkspace')",
        )
        .all();
      const markers = Object.fromEntries(
        settings.map(({ key, value }) => [key, JSON.parse(value)]),
      );
      if (markers.publicDemoVersion !== 1 || markers.trainingWorkspace !== true)
        throw new Error('Esta base no pertenece a la demostración pública. No se modificó.');
      return {
        created: false,
        users: existing.prepare('SELECT count(*) AS users FROM users').get().users,
      };
    } finally {
      existing.close();
    }
  }
  mkdirSync(dirname(target), { recursive: true });
  const staging = mkdtempSync(join(dirname(target), '.public-demo-'));
  const { state, token } = cleanUsernameState(publicDemoUsernames.ADMIN, {
    trainingWorkspace: true,
  });
  const temporaryPassword = randomBytes(24).toString('hex');
  writeFileSync(join(staging, 'state.json'), JSON.stringify(state), { flag: 'wx', mode: 0o600 });
  const store = openStore(staging, { allowCreate: false });
  try {
    const admin = store.enroll((d) =>
      activateAdministrator(d, {
        token,
        name: 'Coordinación General',
        password: temporaryPassword,
      }),
    ).user.id;
    const run = (userId, type, payload) =>
      store.update((d) =>
        execute(
          d,
          d.users.find((user) => user.id === userId),
          type,
          payload,
        ),
      );
    const person = (username, accessType, name, invitationToken) =>
      store.enroll((d) =>
        registerIdentity(d, {
          username,
          accessType,
          name,
          password: temporaryPassword,
          ...(invitationToken ? { invitationToken } : {}),
        }),
      ).user.id;
    const area = {
      countryCode: 'PE',
      departmentCode: '20',
      provinceCode: '2001',
      districtCode: '200104',
      catalogVersion: administrativeMetadata.version,
    };
    const community = (username, name, title, position, reference, population) => {
      const owner = person(username, 'COM', name);
      const admission = run(owner, 'SUBMIT_COMMUNITY', {
        name: title,
        zone: 'Castilla',
        population,
        administrativeArea: area,
        position,
        reference,
        locationConfirmed: true,
      });
      return { owner, id: run(admin, 'REVIEW_ADMISSION', { id: admission.id, approve: true }).id };
    };
    const primary = community(
      'jose.ramos',
      'José Ramos',
      'Sector El Arenal',
      [-5.201467209999976, -80.62278888999998],
      'Local comunal Sector El Arenal, Castilla, Piura.',
      140,
    );
    const second = community(
      'maria.torres',
      'María Torres',
      'Barrio Santa Rosa',
      [-5.1912, -80.6195],
      'Plaza principal Barrio Santa Rosa, Castilla, Piura.',
      95,
    );
    const third = community(
      'elena.vega',
      'Elena Vega',
      'A.H. Campo Verde',
      [-5.2088, -80.6174],
      'Losa deportiva A.H. Campo Verde, Castilla, Piura.',
      110,
    );
    person(
      'lucia.rojas',
      'COM',
      'Lucía Rojas',
      run(primary.owner, 'INVITE_MEMBER', { username: 'lucia.rojas', permissions: ['receipts'] })
        .invitationToken,
    );
    const futureExpiry = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);
    const ngo = (
      username,
      name,
      title,
      warehouseName,
      position,
      reference,
      contact,
      stockItems,
    ) => {
      const owner = person(username, 'ONG', name);
      const admission = run(owner, 'SUBMIT_NGO', {
        name: title,
        contact,
        administrativeArea: area,
      });
      run(admin, 'REVIEW_NGO', { id: admission.id, approve: true });
      const warehouse = run(owner, 'SAVE_WAREHOUSE', {
        name: warehouseName,
        position,
        reference,
        locationConfirmed: true,
      }).id;
      for (const [productId, quantity] of stockItems) {
        const needsExpiry = [
          'agua',
          'kit-alimentario',
          'higiene',
          'repelente',
          'botiquin',
        ].includes(productId);
        run(owner, 'ADD_STOCK', {
          warehouseId: warehouse,
          productId,
          quantity,
          ...(needsExpiry ? { expiry: futureExpiry } : {}),
        });
      }
      return owner;
    };
    const primaryNgo = ngo(
      'pablo.rivas',
      'Pablo Rivas',
      'Red Solidaria Piura',
      'Almacén Central Castilla',
      [-5.1925, -80.6285],
      'Av. Progreso cuadra 8, Castilla, Piura.',
      '972410285',
      [
        ['frazada', 120],
        ['agua', 80],
        ['kit-alimentario', 60],
        ['higiene', 50],
        ['carpa', 20],
        ['linterna', 45],
        ['repelente', 60],
        ['plastico', 35],
        ['botiquin', 25],
      ],
    );
    ngo(
      'rosa.medina',
      'Rosa Medina',
      'Asociación Apoyo del Norte',
      'Centro de Acopio Piura Norte',
      [-5.1845, -80.6252],
      'Av. Cáceres 420, Piura.',
      '972410392',
      [
        ['agua', 100],
        ['kit-alimentario', 45],
        ['frazada', 60],
        ['linterna', 30],
        ['repelente', 40],
        ['plastico', 30],
      ],
    );
    person(
      'nina.soto',
      'ONG',
      'Nina Soto',
      run(primaryNgo, 'INVITE_NGO_MEMBER', {
        username: 'nina.soto',
        permissions: ['inventory', 'contributions', 'deliveries'],
      }).invitationToken,
    );
    const brigade = (username, name, title, contact) => {
      const owner = person(username, 'BRI', name);
      const admission = run(owner, 'SUBMIT_BRIGADE', {
        name: title,
        contact,
        administrativeArea: area,
      });
      run(admin, 'REVIEW_BRIGADE', { id: admission.id, approve: true });
      return owner;
    };
    const primaryBrigade = brigade(
      'diego.salazar',
      'Diego Salazar',
      'Brigada Logística Piura Sur',
      '972410514',
    );
    brigade('carmen.ruiz', 'Carmen Ruiz', 'Brigada Voluntaria Piura Norte', '972410628');
    person(
      'mateo.flores',
      'BRI',
      'Mateo Flores',
      run(primaryBrigade, 'INVITE_BRIGADE_MEMBER', {
        username: 'mateo.flores',
        permissions: ['transfers'],
      }).invitationToken,
    );
    const requestId = run(primary.owner, 'CREATE_REQUEST', {
      population: 35,
      situation: 'Viviendas inundadas tras lluvias nocturnas; familias en zona alta.',
      justification: 'Prioridad para adultos mayores y niños.',
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [
        { productId: 'frazada', quantity: 12 },
        { productId: 'agua', quantity: 10 },
      ],
    }).id;
    run(second.owner, 'CREATE_REQUEST', {
      population: 48,
      situation:
        'Familias sin fluido eléctrico y con acceso limitado a víveres por calles anegadas.',
      justification: 'Se requiere apoyo para los próximos 3 días.',
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [
        { productId: 'kit-alimentario', quantity: 15 },
        { productId: 'linterna', quantity: 20 },
        { productId: 'repelente', quantity: 18 },
      ],
    });
    run(third.owner, 'CREATE_REQUEST', {
      population: 28,
      situation: 'Techos dañados por filtraciones; familias albergadas temporalmente.',
      justification: 'Refugio temporal en losa deportiva.',
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [
        { productId: 'carpa', quantity: 6 },
        { productId: 'plastico', quantity: 24 },
        { productId: 'frazada', quantity: 20 },
      ],
    });
    const snapshot = store.read();
    const request = snapshot.requests.find((row) => row.id === requestId);
    const ngoId = snapshot.users.find((row) => row.id === primaryNgo).entityId;
    const primaryWarehouse = snapshot.warehouses.find((row) => row.ngoId === ngoId).id;
    const assignmentId = run(primaryNgo, 'COMMIT_SUPPORT', {
      id: request.id,
      version: request.version,
      warehouseId: primaryWarehouse,
      lines: request.lines,
    }).id;
    run(primaryNgo, 'PREPARE_DELIVERY', { id: assignmentId, confirmed: true, version: 0 });
    const assignment = store.read().assignments.find((row) => row.id === assignmentId);
    run(primaryBrigade, 'CLAIM_DELIVERY', {
      id: assignmentId,
      version: assignment.preparationVersion,
      capacityConfirmed: true,
    });
    for (const account of store.accounts()) {
      const salt = randomBytes(16).toString('hex');
      store.configureAccount(
        { ...account, salt, passwordHash: scryptSync('123', salt, 64).toString('hex') },
        { reason: 'Configuración inicial de acceso.' },
      );
    }
    store.update((d) => {
      d.publicDemoVersion = 1;
    });
    if (store.read().users.length !== 11 || !store.integrity().ok)
      throw new Error('La inicialización no quedó completa.');
  } finally {
    store.close();
  }
  if (existsSync(target))
    throw new Error('La carpeta de destino apareció durante la preparación. No se sustituyó.');
  renameSync(staging, target);
  return { created: true, users: 11 };
}
