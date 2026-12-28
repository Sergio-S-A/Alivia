import type { User } from '../types';

const rolePrefixes: Record<User['role'], string> = {
  ADMIN: '/admin',
  COM: '/comuna',
  ONG: '/ong',
  BRI: '/brigada',
  DC: '/dc',
  PENDING: '/cuenta',
};

export const SESSION_NOTICE_KEY = 'alivia:session-notice';

export function homePathFor(user: Pick<User, 'role' | 'adminLevel'>) {
  return user.role === 'ADMIN' && user.adminLevel === 'OPERATOR'
    ? '/admin/comunidades'
    : `${rolePrefixes[user.role]}/dashboard`;
}
