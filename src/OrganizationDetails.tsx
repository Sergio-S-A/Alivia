import { Suspense } from 'react';
import { deferredPage } from './deferred-page';
import type { PageProps } from './types';
import { CommunityDialog } from './CommunityFeedback';

const NgoProfile = deferredPage('NgoProfile', () => import('./NgoPages').then(m => m.NgoProfile));
const BrigadeProfile = deferredPage('BrigadeProfile', () => import('./BrigadePages').then(m => m.BrigadeProfile));

export default function OrganizationDetails(p: PageProps & { close: () => void }) {
  const { user } = p.data;
  const organization = (user.role === 'ONG' ? p.data.ngos : p.data.brigades).find(item => item.id === user.entityId);
  if (!organization || !['ONG', 'BRI'].includes(user.role)) return null;
  return <CommunityDialog title={`Datos de ${organization.name}`} busy={p.busy} close={p.close}>
    <Suspense fallback={<p role="status">Cargando datos…</p>}>{user.role === 'ONG' ? <NgoProfile {...p} embedded/> : <BrigadeProfile {...p} embedded/>}</Suspense>
  </CommunityDialog>;
}
