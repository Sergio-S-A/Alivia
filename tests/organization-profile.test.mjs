import test from 'node:test';
import assert from 'node:assert/strict';
import { sameOrganizationProfile } from '../packages/contracts/src/organization-profile.mjs';
import { operationalFixture } from './helpers/operational-fixture.mjs';
import {
  administrativeInput,
  administrativeMetadata,
} from '../apps/api/src/administrative-territory.mjs';

test('guardar un perfil idéntico no altera datos, versión ni auditoría; una versión anterior sigue en conflicto', () => {
  const f = operationalFixture();
  try {
    for (const [actor, collection, type] of [
      [f.ngo, 'ngos', 'UPDATE_NGO'],
      [f.brigade, 'brigades', 'UPDATE_BRIGADE'],
    ]) {
      const before = f.store.read(),
        row = before[collection][0];
      const values = {
        name: row.name,
        zone: row.zone,
        contact: row.contact,
        version: row.version ?? 1,
        ...(type === 'UPDATE_BRIGADE'
          ? { administrativeArea: administrativeInput(row.administrativeArea) }
          : {}),
      };
      const result = f.run(actor, type, { ...values, name: ` ${row.name} ` });
      assert.equal(result.unchanged, true);
      assert.deepEqual(f.store.read(), before);
      f.run(actor, type, { ...values, contact: '999123456' });
      const changed = f.store.read(),
        updated = changed[collection].find((r) => r.id === row.id);
      assert.equal(updated.contact, '999123456');
      assert.equal(updated.version, values.version + 1);
      assert.equal(changed.audit.length, before.audit.length + 1);
      assert.throws(
        () => f.run(actor, type, { ...values, contact: updated.contact }),
        (e) => e.status === 409,
      );
      assert.deepEqual(f.store.read(), changed);
    }
  } finally {
    f.store.close();
  }
});

test('el distrito es un cambio real del perfil; etiquetas y metadatos del catálogo no simulan una edición', () => {
  const f = operationalFixture();
  try {
    let row = f.store.read().brigades[0];
    const area = {
      countryCode: 'PE',
      departmentCode: '20',
      provinceCode: '2001',
      districtCode: '200104',
      catalogVersion: administrativeMetadata.version,
    };
    f.run(f.brigade, 'UPDATE_BRIGADE', {
      name: row.name,
      zone: row.zone,
      contact: row.contact,
      version: row.version,
      administrativeArea: area,
    });
    row = f.store.read().brigades[0];
    assert.equal(row.administrativeArea.districtCode, area.districtCode);
    const before = f.store.read();
    assert.equal(
      f.run(f.brigade, 'UPDATE_BRIGADE', {
        name: row.name,
        zone: row.zone,
        contact: row.contact,
        version: row.version,
        administrativeArea: area,
      }).unchanged,
      true,
    );
    assert.deepEqual(f.store.read(), before);
    assert.equal(
      sameOrganizationProfile(row, {
        ...row,
        administrativeArea: {
          ...area,
          districtName: 'Otra etiqueta',
          catalogVersion: 'otro-metadato',
        },
      }),
      true,
    );
    assert.equal(sameOrganizationProfile(row, { ...row, administrativeArea: undefined }), false);
    assert.equal(
      sameOrganizationProfile(row, {
        ...row,
        administrativeArea: { ...area, districtCode: '200101' },
      }),
      false,
    );
  } finally {
    f.store.close();
  }
});

test('integrantes de consulta no pueden guardar perfiles, aunque envíen valores idénticos', () => {
  const f = operationalFixture();
  try {
    for (const [owner, accessType, invite, update, collection, username] of [
      [f.ngo, 'ONG', 'INVITE_NGO_MEMBER', 'UPDATE_NGO', 'ngos', 'lector_ong'],
      [f.brigade, 'BRI', 'INVITE_BRIGADE_MEMBER', 'UPDATE_BRIGADE', 'brigades', 'lector_brigada'],
    ]) {
      const token = f.run(owner, invite, { username, permissions: [] }).invitationToken;
      const member = f.person(username, accessType, 'Integrante de consulta', token),
        row = f.store.read()[collection][0],
        before = f.store.read();
      assert.throws(
        () =>
          f.run(member, update, {
            name: row.name,
            zone: row.zone,
            contact: row.contact,
            version: row.version,
          }),
        (e) => e.status === 403,
      );
      assert.deepEqual(f.store.read(), before);
    }
  } finally {
    f.store.close();
  }
});
