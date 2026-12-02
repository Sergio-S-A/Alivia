import type { BrigadePermission, Data } from './types';

export const brigadePermissionLabels: Record<BrigadePermission, string> = {
  transfers: 'Operar traslados',
  members: 'Gestionar equipo',
};
export const canBrigade = (data: Data, permission: BrigadePermission) =>
  !data.responderAccessVersion || Boolean(data.user.brigadePermissions?.includes(permission));
export const responsibleBrigade = (data: Data) =>
  !data.responderAccessVersion || data.user.brigadeRole === 'RESPONSIBLE';
