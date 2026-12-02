import type { Data, NgoPermission } from './types';
export const ngoPermissionLabels: Record<NgoPermission, string> = {
  inventory: 'Gestionar inventario y almacenes',
  contributions: 'Evaluar y confirmar aportes',
  deliveries: 'Preparar ayuda y gestionar devoluciones',
  members: 'Gestionar equipo',
};
export const canNgo = (data: Data, permission: NgoPermission) =>
  !data.ngoAccessVersion || Boolean(data.user.ngoPermissions?.includes(permission));
