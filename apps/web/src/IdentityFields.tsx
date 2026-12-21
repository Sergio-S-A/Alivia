import type { AccessType, AdminLevel, User } from './types';
import { FieldError } from './ui';

export const accessLabels: Record<AccessType, string> = {
  ADMIN: 'Superadmin',
  COM: 'Comunidad',
  ONG: 'ONG',
  BRI: 'Brigada',
  DC: 'Defensa Civil',
};
export function isRootAdmin(user?: User | null) {
  return user?.role === 'ADMIN' && user.adminLevel !== 'OPERATOR';
}
export function accessLabelFor(accessType: AccessType, adminLevel?: AdminLevel | null) {
  if (accessType === 'ADMIN' && adminLevel === 'OPERATOR') return 'Gestor de accesos';
  return accessLabels[accessType];
}
export interface InvitationPreview {
  email?: string;
  username?: string;
  accessType?: AccessType;
  adminLevel?: AdminLevel;
  targetUserId?: string | null;
  kind: string;
  communeName: string | null;
  ngoName?: string | null;
  brigadeName?: string | null;
}

export function AccountStatus({ person }: { person?: User }) {
  return person?.accountState === 'SUSPENDED' || person?.accountState === 'DELETED' ? (
    <span className="badge neutral">
      {person.accountState === 'SUSPENDED' ? 'Cuenta suspendida' : 'Cuenta de baja'}
    </span>
  ) : null;
}

export function UsernameField({
  value,
  change,
  readOnly = false,
  label = 'Usuario',
  placeholder = 'ej. maria.quispe',
  error,
  id,
  name = 'username',
  enterKeyHint,
}: {
  value: string;
  change: (value: string) => void;
  readOnly?: boolean;
  label?: string;
  placeholder?: string;
  error?: unknown;
  id?: string;
  name?: string;
  enterKeyHint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
}) {
  return (
    <label htmlFor={id}>
      {label}
      <input
        id={id}
        name={name}
        required
        type="text"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint={enterKeyHint}
        minLength={3}
        maxLength={32}
        pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,31}"
        placeholder={placeholder}
        title="De 3 a 32 caracteres: letras sin tildes, números, punto, guion o guion bajo, sin espacios."
        readOnly={readOnly}
        value={value}
        onBlur={(event) => {
          if (!readOnly) change(event.target.value.trim().toLowerCase());
        }}
        onChange={(event) => change(event.target.value)}
      />
      <FieldError error={error} field="username" />
    </label>
  );
}

export function AccessTypeField({
  value,
  change,
  publicOnly = false,
  label = 'Tipo de acceso',
}: {
  value: AccessType;
  change: (value: AccessType) => void;
  publicOnly?: boolean;
  label?: string;
}) {
  const values: AccessType[] = publicOnly ? ['COM', 'ONG', 'BRI'] : ['COM', 'ONG', 'BRI'];
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => change(event.target.value as AccessType)}>
        {values.map((type) => (
          <option key={type} value={type}>
            {accessLabels[type]}
          </option>
        ))}
      </select>
    </label>
  );
}
