import type { Data, User } from './types';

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
  return (
    <div className="session-identity" role="group" aria-label="Sesión actual">
      <div className="session-person">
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
          </span>
        )}
      </div>
    </div>
  );
}
