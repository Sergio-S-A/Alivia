import { Suspense, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Plus } from 'lucide-react';
import { deferredPage } from './deferred-page';
import { accessLabels } from './IdentityFields';
import type { AccessType, PageProps } from './types';
import { Empty, ErrorBox, Header, Link, Meta, Panel } from './ui';
import { CommunityResult } from './CommunityFeedback';
import { roleActivationLinks, workspaceContexts } from './workspace-contexts';

const CommunityProfileCard = deferredPage('CommunityProfileCard', () =>
  import('./CommunityPages').then((m) => m.CommunityProfileCard),
);
const NgoProfile = deferredPage('NgoProfile', () => import('./NgoPages').then((m) => m.NgoProfile));
const BrigadeProfile = deferredPage('BrigadeProfile', () =>
  import('./BrigadePages').then((m) => m.BrigadeProfile),
);

export default function ProfilePage(p: PageProps) {
  const { user } = p.data;
  const [error, setError] = useState<unknown>();
  const [message, setMessage] = useState('');
  const currentPrimary =
    user.primaryRole ?? user.identityType ?? (user.role !== 'PENDING' ? user.role : undefined);
  const [selectedPrimary, setSelectedPrimary] = useState<AccessType | ''>(currentPrimary ?? '');

  const entity =
    user.role === 'COM'
      ? p.data.communes.find((c) => c.id === user.entityId)
      : user.role === 'ONG'
        ? p.data.ngos.find((n) => n.id === user.entityId)
        : user.role === 'BRI'
          ? p.data.brigades.find((b) => b.id === user.entityId)
          : undefined;

  if (!entity || !['COM', 'ONG', 'BRI'].includes(user.role)) {
    return (
      <>
        <Header title="Perfil" />
        <Empty title="Perfil no disponible" />
      </>
    );
  }

  const panelTitle =
    user.role === 'COM'
      ? 'Datos de mi comunidad'
      : user.role === 'ONG'
        ? 'Datos de mi organización'
        : 'Datos de mi brigada';

  const currentValue = `${user.role}:${user.entityId}`;
  const contexts = workspaceContexts(p.data);
  const otherContexts = contexts.filter((c) => c.value !== currentValue);
  const activationLinks = roleActivationLinks(p.data);
  const ownedRoles = (p.data.loginAccesses ?? [])
    .map((a) => a.accessType)
    .filter((type): type is AccessType => type !== 'ADMIN');
  const uniqueOwnedRoles = [...new Set(ownedRoles)];
  const activePrimary =
    (selectedPrimary && uniqueOwnedRoles.includes(selectedPrimary)
      ? selectedPrimary
      : currentPrimary) ??
    uniqueOwnedRoles[0] ??
    '';

  async function savePrimaryRole(nextRole: AccessType) {
    if (p.busy || nextRole === currentPrimary) return;
    setError(null);
    setMessage('');
    try {
      const result = await p.command(
        'SET_PRIMARY_ROLE',
        { accessType: nextRole },
        { feedback: 'local' },
      );
      setMessage(result.message);
    } catch (reason) {
      setError(reason);
    }
  }

  return (
    <div className="profile-page-shell">
      <Header title="Perfil" description={entity.name} />

      <div className="profile-grid">
        <Panel title={panelTitle}>
          <div className="profile-panel-body">
            <Suspense fallback={<p role="status">Cargando datos…</p>}>
              {user.role === 'COM' ? (
                <CommunityProfileCard {...p} />
              ) : user.role === 'ONG' ? (
                <NgoProfile {...p} embedded />
              ) : (
                <BrigadeProfile {...p} embedded />
              )}
            </Suspense>
          </div>
        </Panel>

        <Panel title="Cuenta y roles">
          <div className="profile-panel-body profile-account-section">
            <Meta
              items={[
                ['Persona', user.name],
                ...(user.username ? [['Usuario', `@${user.username}`] as [string, string]] : []),
                [
                  'Espacio actual',
                  `${accessLabels[user.role as AccessType] ?? user.role} · ${entity.name}`,
                ],
              ]}
            />

            <ErrorBox error={error} />
            <CommunityResult message={message} />

            {uniqueOwnedRoles.length > 1 && (
              <div className="profile-primary-role">
                <label>
                  Rol principal al iniciar sesión
                  <select
                    value={activePrimary}
                    disabled={p.busy}
                    onChange={(event) => setSelectedPrimary(event.target.value as AccessType)}
                  >
                    {uniqueOwnedRoles.map((role) => (
                      <option key={role} value={role}>
                        {accessLabels[role]}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="btn secondary"
                  disabled={p.busy || !activePrimary || activePrimary === currentPrimary}
                  onClick={() => activePrimary && void savePrimaryRole(activePrimary)}
                >
                  <CheckCircle2 size={15} aria-hidden="true" />
                  Guardar rol principal
                </button>
                <small className="field-hint">
                  Al iniciar sesión con tu usuario y contraseña entrarás directamente a este rol.
                </small>
              </div>
            )}

            {otherContexts.length > 0 && (
              <div className="profile-roles-block">
                <h3>Cambiar de espacio ahora</h3>
                <div className="organization-role-list">
                  {otherContexts.map((ctx) => (
                    <button
                      key={ctx.value}
                      type="button"
                      className="btn secondary"
                      disabled={p.busy}
                      onClick={() => {
                        setError(null);
                        void p.command(ctx.type, ctx.payload).catch(setError);
                      }}
                    >
                      <ArrowLeftRight size={15} aria-hidden="true" />
                      Ir a {ctx.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activationLinks.length > 0 && (
              <div className="profile-roles-block">
                <h3>Operar también con otro rol</h3>
                <p className="field-hint">
                  Usa tu misma cuenta para activar otro rol y alternar desde el panel izquierdo sin
                  cerrar sesión.
                </p>
                <div className="organization-role-links">
                  {activationLinks.map((item) => (
                    <Link key={item.to} to={item.to} className="btn secondary">
                      <Plus size={15} aria-hidden="true" />
                      {item.label}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
