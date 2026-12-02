import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { clientModuleUrl } from './helpers/client-module.mjs';
import { operationalFixture } from './helpers/operational-fixture.mjs';
import { projectWorkspace, workspaceLocation } from '../apps/api/src/workspace.mjs';
import { staticAsset } from '../apps/api/src/static-assets.mjs';

const { communityRequestStages } = await import(
  clientModuleUrl(new URL('../apps/web/src/request-progress.ts', import.meta.url))
);
const { roleActivationLinks, workspaceContexts } = await import(
  clientModuleUrl(new URL('../apps/web/src/workspace-contexts.ts', import.meta.url))
);

test('communityRequestStages refleja exactamente las 5 etapas del ciclo de ayuda en Comunidad', () => {
  const f = operationalFixture();
  try {
    const event = f.create();
    const requestId = f.request(event, 4);
    const readForCom = () => {
      const d = f.store.read();
      const user = d.users.find((u) => u.id === f.representative);
      const data = projectWorkspace(
        d,
        user,
        workspaceLocation(`/comuna/solicitudes/${requestId}`, user),
        'test',
      );
      const request = data.requests.find((r) => r.id === requestId);
      const dispatch = data.dispatches.find((x) => x.requestId === requestId);
      return { data, request, dispatch };
    };

    // 1. Registrada sin aporte confirmado
    let snap = readForCom();
    assert.deepEqual(
      communityRequestStages(snap.data, snap.request, snap.dispatch).map((s) => s.status),
      ['done', 'current', 'pending', 'pending', 'pending'],
    );

    // 2. Aporte confirmado por ONG, aún sin preparar
    const assignmentId = f.accept(requestId);
    snap = readForCom();
    assert.deepEqual(
      communityRequestStages(snap.data, snap.request, snap.dispatch).map((s) => s.status),
      ['done', 'done', 'current', 'pending', 'pending'],
    );

    // 3. Preparado y autorizado para retiro de brigada
    const dispatchId = f.authorize(assignmentId);
    snap = readForCom();
    assert.deepEqual(
      communityRequestStages(snap.data, snap.request, snap.dispatch).map((s) => s.status),
      ['done', 'done', 'done', 'current', 'pending'],
    );

    // 4. Retirado y llegada registrada -> esperando confirmación de comunidad
    f.run(f.brigade, 'VERIFY_ROUTE', {
      id: dispatchId,
      available: true,
      source: 'Prueba',
      location: 'Origen',
    });
    f.run(f.brigade, 'WITHDRAW', { id: dispatchId, complete: true });
    f.run(f.brigade, 'ARRIVE', { id: dispatchId });
    snap = readForCom();
    assert.deepEqual(
      communityRequestStages(snap.data, snap.request, snap.dispatch).map((s) => s.status),
      ['done', 'done', 'done', 'done', 'current'],
    );

    // 5. Recepción final confirmada -> todas las etapas completas
    f.run(f.representative, 'RECEIVE', {
      id: dispatchId,
      final: true,
      lines: [
        { productId: 'frazada', conforming: 4, damaged: 0, missing: 0, wrong: 0, reason: '' },
      ],
    });
    snap = readForCom();
    assert.deepEqual(
      communityRequestStages(snap.data, snap.request, snap.dispatch).map((s) => s.status),
      ['done', 'done', 'done', 'done', 'done'],
    );
  } finally {
    f.store.close();
  }
});

test('manifest.webmanifest es válido y todos los íconos PWA existen en public/', () => {
  const publicDir = fileURLToPath(new URL('../apps/web/public', import.meta.url));
  const manifestPath = `${publicDir}/manifest.webmanifest`;
  assert.ok(existsSync(manifestPath));
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.short_name, 'Alivía');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, '#0a5c6b');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    assert.ok(existsSync(`${publicDir}${icon.src}`), `Falta ícono PWA ${icon.src}`);
  }
});

test('metadatos Open Graph y vista previa para enlaces compartidos están completos y resuelven URLs absolutas', () => {
  const rootDir = fileURLToPath(new URL('../apps/web/', import.meta.url));
  const previewPath = `${rootDir}public/og-preview.jpg`;
  assert.ok(existsSync(previewPath), 'Falta public/og-preview.jpg');
  const previewStat = statSync(previewPath);
  assert.ok(
    previewStat.size > 5_000 && previewStat.size < 300_000,
    'og-preview.jpg debe pesar menos de 300 KB',
  );
  const header = readFileSync(previewPath).subarray(0, 3);
  assert.deepEqual(
    [...header],
    [0xff, 0xd8, 0xff],
    'og-preview.jpg debe ser un archivo JPEG válido',
  );

  const indexPath = `${rootDir}index.html`;
  const rawHtml = readFileSync(indexPath, 'utf8').replace(/\s+/g, ' ');
  const expectedDesc =
    'Pide ayuda, aporta insumos o traslada entregas con seguimiento público paso a paso.';
  assert.ok(rawHtml.includes(`name="description" content="${expectedDesc}"`));
  assert.ok(rawHtml.includes(`property="og:description" content="${expectedDesc}"`));
  assert.ok(rawHtml.includes('property="og:image:width" content="1200"'));
  assert.ok(rawHtml.includes('property="og:image:height" content="630"'));
  assert.ok(rawHtml.includes('name="twitter:card" content="summary_large_image"'));
  assert.doesNotMatch(expectedDesc, /aliv[ií]a/i);

  const prodAsset = staticAsset(indexPath, 'https://alivia-demo-gratis.onrender.com');
  const prodHtml = prodAsset.body.toString('utf8');
  assert.ok(
    prodHtml.includes('property="og:url" content="https://alivia-demo-gratis.onrender.com/"'),
  );
  assert.ok(
    prodHtml.includes(
      'property="og:image" content="https://alivia-demo-gratis.onrender.com/og-preview.jpg?v=2"',
    ),
  );
  assert.ok(
    prodHtml.includes(
      'property="og:image:secure_url" content="https://alivia-demo-gratis.onrender.com/og-preview.jpg?v=2"',
    ),
  );
  assert.ok(
    prodHtml.includes(
      'name="twitter:image" content="https://alivia-demo-gratis.onrender.com/og-preview.jpg?v=2"',
    ),
  );

  const localAsset = staticAsset(indexPath, 'http://127.0.0.1:4173');
  assert.notEqual(prodAsset.etag, localAsset.etag);
});

test('AccessTypeField oculta Defensa Civil y Superadmin, modales y accesos reflejan el flujo pulido', async () => {
  const { createServer } = await import('vite');
  const f = operationalFixture();
  const previousLocation = globalThis.location;
  const previousWindow = globalThis.window;
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../apps/web/', import.meta.url)),
    resolve: {
      alias: [
        {
          find: /^leaflet$/,
          replacement: fileURLToPath(new URL('./helpers/leaflet-ssr.mjs', import.meta.url)),
        },
      ],
    },
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
  });
  try {
    globalThis.location = new URL('http://localhost/comuna/solicitudes');
    globalThis.window = { location: globalThis.location };
    const { AccessTypeField } = await vite.ssrLoadModule('/src/IdentityFields.tsx');
    const { default: RequestOverview } = await vite.ssrLoadModule('/src/RequestOverview.tsx');
    const { default: ShareTrackingBar } = await vite.ssrLoadModule('/src/ShareTrackingBar.tsx');
    const { default: Login } = await vite.ssrLoadModule('/src/landing/Login.tsx');
    const { default: ProfilePage } = await vite.ssrLoadModule('/src/ProfilePage.tsx');
    const { CommunityProfile } = await vite.ssrLoadModule('/src/CommunityPages.tsx');
    const { RequestsPage, ReceiptsPage } = await vite.ssrLoadModule('/src/ComunaPages.tsx');
    const { ReceiptDetail } = await vite.ssrLoadModule('/src/ReceptionForm.tsx');
    const { InvitationShareCard } = await vite.ssrLoadModule('/src/InvitationShareCard.tsx');
    const { hasEmergencyPicker } = await vite.ssrLoadModule('/src/emergency-context.ts');
    const { communityPermissionLabels, communityRolePresets, describeMemberRole, matchRolePreset } =
      await vite.ssrLoadModule('/src/team-roles.tsx');
    const { ConfirmDialog, Header, WorkspaceRefreshContext } =
      await vite.ssrLoadModule('/src/ui.tsx');

    const headerHtml = renderToStaticMarkup(
      createElement(
        WorkspaceRefreshContext.Provider,
        {
          value: {
            refresh: () => {},
            refreshing: false,
            checkedAt: new Date(),
            unavailable: false,
          },
        },
        createElement(Header, { title: 'Mi comunidad' }),
      ),
    );
    assert.doesNotMatch(headerHtml, /page-refresh|Actualizar/);

    const selectorHtml = renderToStaticMarkup(
      createElement(AccessTypeField, { value: 'COM', change: () => {} }),
    );
    assert.match(selectorHtml, /Comunidad/);
    assert.match(selectorHtml, /ONG/);
    assert.match(selectorHtml, /Brigada/);
    assert.doesNotMatch(selectorHtml, /Defensa Civil|value="DC"|Superadmin|value="ADMIN"/);

    const dialogHtml = renderToStaticMarkup(
      createElement(
        ConfirmDialog,
        {
          title: 'Permisos de Ana',
          label: 'Guardar permisos',
          showCancel: false,
          busy: false,
          onConfirm: () => {},
          onClose: () => {},
        },
        'Contenido',
      ),
    );
    assert.match(dialogHtml, /aria-label="Cerrar"/);
    assert.match(dialogHtml, /Guardar permisos/);
    assert.doesNotMatch(dialogHtml, /Volver a revisar/);

    const trackingBarHtml = renderToStaticMarkup(
      createElement(ShareTrackingBar, { code: 'SOL-010' }),
    );
    assert.match(
      trackingBarHtml,
      /href="\/rastrear\/ALV-[A-Z0-9]+" target="_blank" rel="noopener noreferrer"[^>]*>.*Ver avance/,
    );

    const publicLoginHtml = renderToStaticMarkup(
      createElement(Login, { onLogin: async () => {}, search: '', pathname: '/' }),
    );
    assert.match(publicLoginHtml, /Iniciar sesión/);
    assert.match(publicLoginHtml, /Rastrear ayuda/);
    assert.match(publicLoginHtml, /Transacciones/);
    assert.doesNotMatch(publicLoginHtml, /Necesito ayuda|Quiero ayudar|Tipo de acceso/);

    const adminLoginHtml = renderToStaticMarkup(
      createElement(Login, { onLogin: async () => {}, search: '', pathname: '/acceso-admin' }),
    );
    assert.match(adminLoginHtml, /Administración/);
    assert.ok(
      adminLoginHtml.indexOf('class="login-home"') <
        adminLoginHtml.indexOf('class="guided-login-brand"'),
    );
    assert.doesNotMatch(adminLoginHtml, /Solicitar acceso|Rastrear ayuda|Transacciones/);

    const requestId = f.request(f.create(), 3);
    const d = f.store.read();
    const user = d.users.find((u) => u.id === f.representative);
    const data = projectWorkspace(
      d,
      user,
      workspaceLocation(`/comuna/solicitudes/${requestId}`, user),
      'test',
    );
    const request = data.requests.find((r) => r.id === requestId);
    const overviewHtml = renderToStaticMarkup(createElement(RequestOverview, { data, request }));
    assert.match(overviewHtml, /class="request-stages"/);
    assert.match(overviewHtml, /Registrada/);
    assert.match(overviewHtml, /Aporte/);
    assert.match(overviewHtml, /Preparada/);
    assert.match(overviewHtml, /En camino/);
    assert.match(overviewHtml, /Recibida/);

    const manyBalance = Array.from({ length: 24 }, (_, i) => ({
      productId: `p-${i + 1}`,
      quantity: 10,
      requested: 10,
      approved: 4,
      grossApproved: 4,
      withdrawn: 0,
      received: 0,
      approvedNotReceived: 4,
      unassigned: 6,
      unsatisfied: 10,
    }));
    const manyOverviewHtml = renderToStaticMarkup(
      createElement(RequestOverview, {
        data: {
          ...data,
          products: manyBalance.map((b) => ({
            id: b.productId,
            name: `Artículo ${b.productId}`,
            unit: 'unidad',
            category: 'General',
            expires: false,
          })),
        },
        request: { ...request, balance: manyBalance },
      }),
    );
    assert.match(manyOverviewHtml, /Mostrando 1–10 de 24 productos/);
    assert.match(manyOverviewHtml, /Filtrar producto/);

    const comHomeData = projectWorkspace(
      d,
      user,
      workspaceLocation('/comuna/dashboard', user),
      'test',
    );
    const comHomeHtml = renderToStaticMarkup(
      createElement(
        WorkspaceRefreshContext.Provider,
        {
          value: {
            refresh: () => {},
            refreshing: false,
            checkedAt: new Date(),
            unavailable: false,
          },
        },
        createElement(CommunityProfile, {
          data: comHomeData,
          command: async () => ({ message: '' }),
          busy: false,
        }),
      ),
    );
    assert.match(comHomeHtml, /Solicitar ayuda/);
    assert.match(comHomeHtml, /class="community-home-grid"/);
    assert.doesNotMatch(
      comHomeHtml,
      /Editar perfil|Datos de la comunidad|community-context-filter/,
    );

    const requestsPageHtml = renderToStaticMarkup(
      createElement(
        WorkspaceRefreshContext.Provider,
        {
          value: {
            refresh: () => {},
            refreshing: false,
            checkedAt: new Date(),
            unavailable: false,
          },
        },
        createElement(RequestsPage, {
          data: comHomeData,
          command: async () => ({ message: '' }),
          busy: false,
        }),
      ),
    );
    assert.match(requestsPageHtml, /class="requests-filter-pills"/);
    assert.doesNotMatch(requestsPageHtml, /community-list-filters/);

    const comProfileData = projectWorkspace(
      d,
      user,
      workspaceLocation('/comuna/perfil', user),
      'test',
    );
    const comProfileHtml = renderToStaticMarkup(
      createElement(
        WorkspaceRefreshContext.Provider,
        {
          value: {
            refresh: () => {},
            refreshing: false,
            checkedAt: new Date(),
            unavailable: false,
          },
        },
        createElement(ProfilePage, {
          data: comProfileData,
          command: async () => ({ message: '' }),
          busy: false,
        }),
      ),
    );
    assert.match(comProfileHtml, /Datos de mi comunidad/);
    assert.match(comProfileHtml, /Cuenta y roles/);
    assert.match(comProfileHtml, /class="profile-grid"/);

    // Role preset matching & human descriptions
    assert.equal(matchRolePreset(['receipts'], communityRolePresets)?.name, 'Recepcionista');
    assert.equal(
      matchRolePreset(['requests', 'centers', 'members'], communityRolePresets)?.name,
      'Gestor',
    );
    assert.equal(
      describeMemberRole(['receipts'], communityRolePresets, communityPermissionLabels).title,
      'Recepcionista',
    );
    assert.equal(
      describeMemberRole(['requests', 'receipts'], communityRolePresets, communityPermissionLabels)
        .title,
      'Rol personalizado',
    );

    // ReceptionForm allows collaborator with 'receipts' and shows photo upload directly (no <details>)
    const arrivedDispatch = {
      id: 'disp-test-1',
      code: 'TR-001',
      requestId,
      communeId: user.entityId,
      ngoId: 'ngo-1',
      brigadeId: 'bri-1',
      state: 'LLEGADA_REGISTRADA',
      createdAt: new Date().toISOString(),
      arrivedAt: new Date().toISOString(),
      lines: [{ productId: 'frazada', quantity: 3 }],
      destination: { name: 'Punto Central' },
    };
    const receptionistHtml = renderToStaticMarkup(
      createElement(ReceiptDetail, {
        id: arrivedDispatch.id,
        data: {
          ...data,
          communityAccessVersion: 1,
          user: { ...data.user, communityRole: 'COLLABORATOR', permissions: ['receipts'] },
          dispatches: [arrivedDispatch],
          receipts: [],
        },
        command: async () => ({ message: '' }),
        busy: false,
      }),
    );
    assert.match(receptionistHtml, /class="receipt-evidence-section"/);
    assert.match(receptionistHtml, /Foto de evidencia y observación/);
    assert.doesNotMatch(receptionistHtml, /receipt-attachments/);

    // Recepciones hides Emergencia: Todas picker
    assert.equal(hasEmergencyPicker(comHomeData, '/comuna/recepciones'), false);
    const receiptsPageHtml = renderToStaticMarkup(
      createElement(
        WorkspaceRefreshContext.Provider,
        {
          value: {
            refresh: () => {},
            refreshing: false,
            checkedAt: new Date(),
            unavailable: false,
            emergencyLabel: 'Todas',
            emergencyFilter: createElement('div', null, 'Selector de emergencia'),
          },
        },
        createElement(ReceiptsPage, {
          data: comHomeData,
          command: async () => ({ message: '' }),
          busy: false,
        }),
      ),
    );
    assert.doesNotMatch(receiptsPageHtml, /heading-emergency|Emergencia:/);

    // Invitation QR card renders crisp inline SVG QR + download + copy actions
    const inviteQrHtml = renderToStaticMarkup(
      createElement(InvitationShareCard, {
        link: 'https://alivia-demo-gratis.onrender.com/invitacion#token-demo-123',
        onCreateAnother: () => {},
      }),
    );
    assert.match(inviteQrHtml, /class="invitation-qr-svg"/);
    assert.match(inviteQrHtml, /<path d="M/);
    assert.match(inviteQrHtml, /Descargar QR/);
    assert.match(inviteQrHtml, /Copiar enlace/);

    const dualData = {
      ...comHomeData,
      identityAccessVersion: 1,
      ngoAccessVersion: 1,
      responderAccessVersion: 1,
      ngoMemberships: [
        {
          id: 'nm-1',
          ngoId: 'ngo-1',
          ngoName: 'ONG Amanecer',
          role: 'RESPONSIBLE',
          active: true,
          permissions: [],
        },
      ],
    };
    const contexts = workspaceContexts(dualData);
    assert.equal(contexts.length, 2);
    assert.equal(contexts[0].role, 'COM');
    assert.equal(contexts[1].role, 'ONG');
    const activations = roleActivationLinks(dualData);
    assert.deepEqual(
      activations.map((a) => a.to),
      ['/comuna/brigada-alta'],
    );
  } finally {
    globalThis.location = previousLocation;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    await vite.close();
    f.store.close();
  }
});

test('login unificado entra por rol principal, soporta cambio de rol principal y mantiene aislado a Superadmin', async () => {
  const { registerIdentity } = await import('../apps/api/src/communities.mjs');
  const { executeIdentity, resolvePrimaryAccessType } =
    await import('../apps/api/src/identity-access.mjs');
  const f = operationalFixture();
  try {
    const enrolled = f.store.enroll((d) =>
      registerIdentity(d, {
        name: 'Persona Dual',
        username: 'dual.user',
        accessType: 'COM',
        extraAccessTypes: ['ONG'],
        password: 'PasswordSeguro2026!',
      }),
    );
    const userId = enrolled.user.id;
    assert.equal(enrolled.user.primaryRole, 'COM');

    // Without accessType, lookup finds dual.user as a single candidate and resolves to COM
    const candidates = f.store.lookupLoginCandidates({
      username: 'dual.user',
      operationalMode: true,
    });
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].id, userId);

    // Superadmin must NEVER be returned by public unified lookup
    const adminCandidates = f.store.lookupLoginCandidates({
      username: 'admin_prueba',
      operationalMode: true,
    });
    assert.equal(adminCandidates.length, 0);

    let selected = f.store.selectPrimaryLoginContext(userId);
    assert.equal(selected.identity.accessType, 'COM');

    // Change primary role to ONG and verify unified login resolves to ONG
    f.store.update((d) => {
      const actor = d.users.find((u) => u.id === userId);
      executeIdentity(d, actor, 'SET_PRIMARY_ROLE', { accessType: 'ONG' });
      assert.equal(resolvePrimaryAccessType(d, actor), 'ONG');
    });
    selected = f.store.selectPrimaryLoginContext(userId);
    assert.equal(selected.identity.accessType, 'ONG');
  } finally {
    f.store.close();
  }
});

test('directorio de usuarios de Superadmin filtra y pagina en el servidor (10 por página) para soportar cientos o miles de cuentas y excluye Defensa Civil', async () => {
  const { registerIdentity } = await import('../apps/api/src/communities.mjs');
  const f = operationalFixture();
  try {
    for (let i = 1; i <= 42; i++) {
      const created = f.store.enroll((d) =>
        registerIdentity(d, {
          name: `Usuario Escalabilidad ${String(i).padStart(2, '0')}`,
          username: `usuario.escala.${i}`,
          accessType: i % 2 === 0 ? 'ONG' : 'COM',
          password: 'PasswordSeguro2026!',
        }),
      );
      if (i <= 5) {
        f.run(f.admin, 'SET_ACCOUNT_STATE', {
          id: created.user.id,
          version: 1,
          state: 'SUSPENDED',
          reason: 'Prueba de filtro por estado',
        });
      }
    }

    const d = f.store.read();
    const admin = d.users.find((u) => u.id === f.admin);

    const page1 = projectWorkspace(d, admin, workspaceLocation('/admin/usuarios', admin), 'test');
    assert.equal(page1.accounts.length, 10);
    assert.equal(page1.workspace.pagination.accounts.page, 1);
    assert.equal(page1.workspace.pagination.accounts.pageSize, 10);
    assert.ok(page1.workspace.pagination.accounts.total >= 42);
    assert.ok(page1.workspace.pagination.accounts.totalPages >= 5);
    assert.equal(
      page1.accounts.some((a) => a.accesses.every((x) => x.accessType === 'DC')),
      false,
    );

    const lastPageNum = page1.workspace.pagination.accounts.totalPages;
    const lastPage = projectWorkspace(
      d,
      admin,
      workspaceLocation(`/admin/usuarios?accountsPage=${lastPageNum}`, admin),
      'test',
    );
    assert.equal(lastPage.workspace.pagination.accounts.page, lastPageNum);
    assert.equal(
      lastPage.accounts.length,
      page1.workspace.pagination.accounts.total - (lastPageNum - 1) * 10,
    );

    const suspended = projectWorkspace(
      d,
      admin,
      workspaceLocation('/admin/usuarios?accountState=SUSPENDED', admin),
      'test',
    );
    assert.equal(suspended.accounts.length, 5);
    assert.equal(suspended.workspace.pagination.accounts.total, 5);

    const searched = projectWorkspace(
      d,
      admin,
      workspaceLocation('/admin/usuarios?q=escala.42&access=ONG', admin),
      'test',
    );
    assert.equal(searched.accounts.length, 1);
    assert.equal(searched.accounts[0].name, 'Usuario Escalabilidad 42');
  } finally {
    f.store.close();
  }
});

test('pending invitations keep shareToken to reopen QR across community, NGO, and brigade and clear it on revoke, accept, or expiry', async () => {
  const { createServer } = await import('vite');
  const { registerIdentity } = await import('../apps/api/src/communities.mjs');
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../apps/web/', import.meta.url)),
    resolve: {
      alias: [
        {
          find: /^leaflet$/,
          replacement: fileURLToPath(new URL('./helpers/leaflet-ssr.mjs', import.meta.url)),
        },
      ],
    },
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
  });
  const f = operationalFixture();
  try {
    const comInvite = f.run(f.admin, 'INVITE_COMMUNITY', { username: 'nueva.com.qr' });
    const ngoInvite = f.run(f.admin, 'INVITE_NGO', { username: 'nueva.ong.qr' });
    const briInvite = f.run(f.admin, 'INVITE_BRIGADE', { username: 'nueva.bri.qr' });
    const memberInvite = f.run(f.representative, 'INVITE_MEMBER', {
      username: 'integrante.qr',
      permissions: ['receipts'],
    });

    const d1 = f.store.read();
    const admin = d1.users.find((u) => u.id === f.admin);
    const rep = d1.users.find((u) => u.id === f.representative);

    const adminComView = projectWorkspace(
      d1,
      admin,
      workspaceLocation('/admin/comunidades?tab=invitations', admin),
      'test',
    );
    const adminNgoView = projectWorkspace(
      d1,
      admin,
      workspaceLocation('/admin/ong?tab=invitations', admin),
      'test',
    );
    const adminBriView = projectWorkspace(
      d1,
      admin,
      workspaceLocation('/admin/brigadas?tab=invitations', admin),
      'test',
    );
    const teamView = projectWorkspace(d1, rep, workspaceLocation('/comuna/equipo', rep), 'test');

    assert.equal(
      adminComView.invitations.find((i) => i.id === comInvite.id)?.shareToken,
      comInvite.invitationToken,
    );
    assert.equal(
      adminNgoView.ngoInvitations.find((i) => i.id === ngoInvite.id)?.shareToken,
      ngoInvite.invitationToken,
    );
    assert.equal(
      adminBriView.responderInvitations.find((i) => i.id === briInvite.id)?.shareToken,
      briInvite.invitationToken,
    );
    assert.equal(
      teamView.invitations.find((i) => i.id === memberInvite.id)?.shareToken,
      memberInvite.invitationToken,
    );
    assert.ok(!JSON.stringify(adminComView.invitations).includes('tokenHash'));
    assert.ok(!JSON.stringify(adminNgoView.ngoInvitations).includes('tokenHash'));
    assert.ok(!JSON.stringify(adminBriView.responderInvitations).includes('tokenHash'));

    // SSR renders "Ver QR" button for pending invitations with shareToken
    const { InvitationsList } = await vite.ssrLoadModule('/src/CommunityPages.tsx');
    const pendingHtml = renderToStaticMarkup(
      createElement(InvitationsList, {
        data: adminComView,
        command: async () => ({ message: '' }),
        busy: false,
        includeClosed: true,
      }),
    );
    assert.match(pendingHtml, /Ver QR/);

    // Revoking clears shareToken from storage and view
    f.run(f.admin, 'REVOKE_INVITATION', { id: comInvite.id });
    f.run(f.admin, 'REVOKE_NGO_INVITATION', { id: ngoInvite.id });
    f.run(f.admin, 'REVOKE_RESPONDER_INVITATION', { id: briInvite.id });

    // Accepting clears shareToken from storage and view
    f.store.enroll((d) =>
      registerIdentity(d, {
        name: 'Integrante QR',
        username: 'integrante.qr',
        accessType: 'COM',
        password: 'PasswordSeguro2026!',
        invitationToken: memberInvite.invitationToken,
      }),
    );

    // Expiring hides shareToken in view
    const expInvite = f.run(f.admin, 'INVITE_COMMUNITY', { username: 'expirada.qr' });
    f.store.update((d) => {
      d.invitations.find((i) => i.id === expInvite.id).expiresAt = '2000-01-01T00:00:00.000Z';
    });

    const d2 = f.store.read();
    assert.equal(d2.invitations.find((i) => i.id === comInvite.id)?.shareToken, undefined);
    assert.equal(d2.invitations.find((i) => i.id === memberInvite.id)?.shareToken, undefined);
    assert.equal(d2.ngoInvitations.find((i) => i.id === ngoInvite.id)?.shareToken, undefined);
    assert.equal(d2.responderInvitations.find((i) => i.id === briInvite.id)?.shareToken, undefined);

    const adminComAfter = projectWorkspace(
      d2,
      admin,
      workspaceLocation('/admin/comunidades?tab=invitations', admin),
      'test',
    );
    assert.equal(
      adminComAfter.invitations.find((i) => i.id === comInvite.id)?.shareToken,
      undefined,
    );
    assert.equal(
      adminComAfter.invitations.find((i) => i.id === expInvite.id)?.shareToken,
      undefined,
    );
    const closedHtml = renderToStaticMarkup(
      createElement(InvitationsList, {
        data: adminComAfter,
        command: async () => ({ message: '' }),
        busy: false,
        includeClosed: true,
      }),
    );
    assert.doesNotMatch(closedHtml, /Ver QR/);
  } finally {
    f.store.close();
    await vite.close();
  }
});

test('prepareCleanProduction initializes an empty operational database with only the real Superadmin account and zero transactions', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { prepareCleanProduction, DEFAULT_PRODUCTION_ADMIN } =
    await import('../apps/api/src/production-bootstrap.mjs');
  const { openStore } = await import('../apps/api/src/database.mjs');
  const { validPassword, passwordRecord } = await import('../apps/api/src/auth.mjs');

  const root = mkdtempSync(join(tmpdir(), 'alivia-clean-prod-'));
  const dir = join(root, 'prod');
  try {
    assert.deepEqual(prepareCleanProduction(dir), { created: true, users: 1 });
    const store = openStore(dir, { allowCreate: false });
    try {
      const state = store.read();
      assert.equal(state.trainingWorkspace, false);
      assert.equal(state.simulatedOperations, false);
      assert.equal(Boolean(state.bootstrap), false);
      assert.equal(state.users.length, 1);
      assert.equal(state.users[0].role, 'ADMIN');
      assert.equal(state.users[0].active, true);
      assert.equal(state.loginAliases.length, 1);
      assert.equal(state.loginAliases[0].username, DEFAULT_PRODUCTION_ADMIN.username);
      for (const key of [
        'communes',
        'ngos',
        'warehouses',
        'brigades',
        'lots',
        'emergencies',
        'requests',
        'proposals',
        'assignments',
        'dispatches',
        'receipts',
        'audit',
        'reports',
        'invitations',
        'ngoInvitations',
        'responderInvitations',
      ]) {
        assert.equal(state[key].length, 0, `${key} should be empty`);
      }
      const cred = store.credential(state.users[0].id);
      assert.equal(validPassword({ ...state.users[0], ...cred }, '123'), false);
      assert.equal(validPassword({ ...state.users[0], ...cred }, 'Demo2026!'), false);
      assert.equal(store.integrity().ok, true);
    } finally {
      store.close();
    }

    // Re-running does not wipe existing real database even when replacePublicDemo is true
    assert.deepEqual(prepareCleanProduction(dir, { replacePublicDemo: true }), {
      created: false,
      users: 1,
    });

    // Replaces a legacy synthetic public demo database when replacePublicDemo is true
    const { preparePublicDemo } = await import('../apps/api/src/public-demo.mjs');
    const legacyDemoDir = join(root, 'legacy-demo');
    assert.deepEqual(preparePublicDemo(legacyDemoDir), { created: true, users: 11 });
    assert.deepEqual(prepareCleanProduction(legacyDemoDir, { replacePublicDemo: true }), {
      created: true,
      users: 1,
    });
    const replacedStore = openStore(legacyDemoDir, { allowCreate: false });
    try {
      assert.equal(replacedStore.read().users.length, 1);
      assert.equal(replacedStore.read().trainingWorkspace, false);
      assert.equal(replacedStore.read().audit.length, 0);
    } finally {
      replacedStore.close();
    }

    // Custom credentials work too
    const customDir = join(root, 'custom');
    const customCred = passwordRecord('ClaveOperativaDePrueba2026!');
    assert.deepEqual(
      prepareCleanProduction(customDir, {
        username: 'admin_custom',
        salt: customCred.salt,
        passwordHash: customCred.passwordHash,
      }),
      { created: true, users: 1 },
    );
    const customStore = openStore(customDir, { allowCreate: false });
    try {
      const u = customStore.read().users[0];
      assert.equal(
        validPassword({ ...u, ...customStore.credential(u.id) }, 'ClaveOperativaDePrueba2026!'),
        true,
      );
    } finally {
      customStore.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
