import type { Data, User } from './types';
import { createContext, useContext } from 'react';
import { Settings } from 'lucide-react';

export const OrganizationDetailsContext = createContext<{
  open: () => void;
  expanded: boolean;
} | null>(null);

export const sessionRole = (user: User) =>
  user.role === 'ADMIN' && user.adminLevel === 'OPERATOR'
    ? 'Gestor de accesos'
    : {
        ADMIN: 'Superadmin',
        COM: 'Comunidad',
        ONG: 'ONG',
        BRI: 'Brigada',
        DC: 'Defensa Civil',
        PENDING: 'Cuenta personal',
      }[user.role];
export default function SessionIdentity({ data }: { data: Data }) {
  const user = data.user;
  const entity =
    user.role === 'COM'
      ? data.communes.find((c) => c.id === user.entityId)?.name
      : user.role === 'ONG'
        ? data.ngos.find((n) => n.id === user.entityId)?.name
        : user.role === 'BRI'
          ? data.brigades.find((b) => b.id === user.entityId)?.name
          : undefined;
  const member =
    (user.role === 'COM' && user.communityRole === 'COLLABORATOR') ||
    (user.role === 'ONG' && user.ngoRole === 'MEMBER') ||
    (user.role === 'BRI' && user.brigadeRole === 'MEMBER');
  const organizationDetails = useContext(OrganizationDetailsContext);
  const canOpen =
    entity &&
    organizationDetails &&
    ((user.role === 'COM' && data.communityAccessVersion) ||
      (user.role === 'ONG' && data.ngoAccessVersion) ||
      (user.role === 'BRI' && data.responderAccessVersion));
  const identity = (
    <>
      <div className="session-account">
        <span className="session-role-pill">
          {sessionRole(user)}
          {member ? ' · integrante' : ''}
        </span>
        {!entity && (
          <strong className="session-entity-name">
            {user.username ? `@${user.username}` : user.name}
          </strong>
        )}
      </div>
      {entity && (
        <span className="session-entity" title={entity}>
          <strong className="session-entity-name">{entity}</strong>
          {canOpen && <Settings size={13} aria-hidden="true" />}
        </span>
      )}
    </>
  );
  return (
    <div className="session-identity" role="group" aria-label="Sesión actual">
      {canOpen ? (
        <button
          type="button"
          className="session-person session-organization"
          aria-label={`Datos de ${entity}`}
          aria-haspopup="dialog"
          aria-expanded={organizationDetails.expanded}
          onClick={organizationDetails.open}
        >
          {identity}
        </button>
      ) : (
        <div className="session-person">{identity}</div>
      )}
    </div>
  );
}
