import { Suspense, useState } from 'react';
import { ArrowLeftRight, Plus } from 'lucide-react';
import { deferredPage } from './deferred-page';
import type { PageProps } from './types';
import { CommunityDialog } from './CommunityFeedback';
import { ErrorBox, Link } from './ui';
import { roleActivationLinks, workspaceContexts } from './workspace-contexts';

const CommunityProfileCard = deferredPage('CommunityProfileCard', () =>
  import('./CommunityPages').then((m) => m.CommunityProfileCard),
);
const NgoProfile = deferredPage('NgoProfile', () => import('./NgoPages').then((m) => m.NgoProfile));
const BrigadeProfile = deferredPage('BrigadeProfile', () =>
  import('./BrigadePages').then((m) => m.BrigadeProfile),
);

export default function OrganizationDetails(p: PageProps & { close: () => void }) {
  const { user } = p.data;
  const [switchError, setSwitchError] = useState<unknown>();
  const organization =
    user.role === 'COM'
      ? p.data.communes.find((item) => item.id === user.entityId)
      : user.role === 'ONG'
        ? p.data.ngos.find((item) => item.id === user.entityId)
        : user.role === 'BRI'
          ? p.data.brigades.find((item) => item.id === user.entityId)
          : undefined;
  if (!organization || !['COM', 'ONG', 'BRI'].includes(user.role)) return null;

  const currentValue = `${user.role}:${user.entityId}`;
  const otherContexts = workspaceContexts(p.data).filter((c) => c.value !== currentValue);
  const activationLinks = roleActivationLinks(p.data);

  return (
    <CommunityDialog title={`Datos de ${organization.name}`} busy={p.busy} close={p.close}>
      <Suspense fallback={<p role="status">Cargando datos…</p>}>
        {user.role === 'COM' ? (
          <CommunityProfileCard {...p} />
        ) : user.role === 'ONG' ? (
          <NgoProfile {...p} embedded />
        ) : (
          <BrigadeProfile {...p} embedded />
        )}
      </Suspense>
      {(otherContexts.length > 0 || activationLinks.length > 0) && (
        <section className="organization-roles" aria-label="Otros roles y espacios">
          <h3>Tus roles en Alivía</h3>
          <ErrorBox error={switchError} />
          {otherContexts.length > 0 && (
            <div className="organization-role-list">
              {otherContexts.map((ctx) => (
                <button
                  key={ctx.value}
                  type="button"
                  className="btn secondary"
                  disabled={p.busy}
                  onClick={() => {
                    setSwitchError(null);
                    void p.command(ctx.type, ctx.payload).then(p.close).catch(setSwitchError);
                  }}
                >
                  <ArrowLeftRight size={15} aria-hidden="true" />
                  Cambiar a {ctx.name}
                </button>
              ))}
            </div>
          )}
          {activationLinks.length > 0 && (
            <div className="organization-role-links">
              {activationLinks.map((item) => (
                <Link key={item.to} to={item.to} className="btn text" onClick={p.close}>
                  <Plus size={15} aria-hidden="true" />
                  {item.label}
                </Link>
              ))}
            </div>
          )}
        </section>
      )}
    </CommunityDialog>
  );
}
