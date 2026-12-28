import { Suspense, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowLeftRight, CheckCircle2, Eye, EyeOff, KeyRound, Plus } from 'lucide-react';
import { ApiError, post } from './api';
import { deferredPage } from './deferred-page';
import { accessLabels } from './IdentityFields';
import { sessionRole } from './SessionIdentity';
import type { AccessType, PageProps, User } from './types';
import { Alert, ErrorBox, Header, Link, Meta, Panel } from './ui';
import { CommunityResult } from './CommunityFeedback';
import { roleActivationLinks, workspaceContexts } from './workspace-contexts';

const CommunityProfileCard = deferredPage('CommunityProfileCard', () =>
  import('./CommunityPages').then((m) => m.CommunityProfileCard),
);
const NgoProfile = deferredPage('NgoProfile', () => import('./NgoPages').then((m) => m.NgoProfile));
const BrigadeProfile = deferredPage('BrigadeProfile', () =>
  import('./BrigadePages').then((m) => m.BrigadeProfile),
);

interface PasswordChangeResponse {
  ok: boolean;
  revokedOtherSessions: number;
  message: string;
}

function PasswordChangeSection({ user, busy }: { user: User; busy: boolean }) {
  const headingId = useId();
  const minLength = user.role === 'ADMIN' ? 12 : 8;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [touchedCurrent, setTouchedCurrent] = useState(false);
  const [touchedNew, setTouchedNew] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<unknown>();
  const [successMessage, setSuccessMessage] = useState('');
  const currentRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLInputElement>(null);

  const serverFields = serverError instanceof ApiError ? serverError.fields : {};

  function validateCurrent(value: string) {
    if (!value) return 'Ingresa tu contraseña actual.';
    return '';
  }

  function validateNew(value: string, currentValue: string) {
    if (!value) return 'Ingresa una contraseña nueva.';
    if (value.length < minLength)
      return `Usa al menos ${minLength} caracteres (te faltan ${minLength - value.length}).`;
    if (value.length > 128) return 'La contraseña no puede superar los 128 caracteres.';
    if (currentValue && value === currentValue)
      return 'La nueva contraseña debe ser distinta a la actual.';
    if (user.username && value.trim().toLowerCase() === user.username.trim().toLowerCase())
      return 'La contraseña no puede ser igual a tu usuario.';
    return '';
  }

  const currentFieldError =
    serverFields.currentPassword ||
    (submitted || touchedCurrent ? validateCurrent(currentPassword) : '');
  const newFieldError =
    serverFields.newPassword ||
    (submitted || touchedNew ? validateNew(newPassword, currentPassword) : '');

  const showTopError = Boolean(
    serverError &&
    !(
      serverError instanceof ApiError &&
      (serverError.fields.currentPassword || serverError.fields.newPassword)
    ),
  );
  const passwordReady =
    newPassword.length >= minLength && !validateNew(newPassword, currentPassword);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || busy) return;
    setSubmitted(true);
    setSuccessMessage('');
    setServerError(undefined);

    const currentErr = validateCurrent(currentPassword);
    const newErr = validateNew(newPassword, currentPassword);
    if (currentErr) {
      currentRef.current?.focus();
      return;
    }
    if (newErr) {
      newRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      const response = await post<PasswordChangeResponse>('/account/password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setShowCurrent(false);
      setShowNew(false);
      setTouchedCurrent(false);
      setTouchedNew(false);
      setSubmitted(false);
      setSuccessMessage(response.message);
    } catch (reason) {
      setServerError(reason);
      if (reason instanceof ApiError) {
        if (reason.fields.currentPassword) currentRef.current?.focus();
        else if (reason.fields.newPassword) newRef.current?.focus();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title="Contraseña y seguridad">
      <div className="profile-panel-body">
        <p id={headingId} className="field-hint">
          Al cambiar tu contraseña, tu sesión seguirá abierta en este dispositivo y se cerrarán las
          sesiones en otros equipos.
        </p>

        {showTopError && <ErrorBox error={serverError} />}
        <div role="status" aria-live="polite">
          {successMessage && <Alert tone="success">{successMessage}</Alert>}
        </div>

        <form
          method="post"
          className="password-change-form"
          aria-labelledby={headingId}
          noValidate
          onSubmit={(event) => void handleSubmit(event)}
        >
          {user.username && (
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={user.username}
              readOnly
              hidden
              aria-hidden="true"
              tabIndex={-1}
            />
          )}

          <div className="password-field">
            <label htmlFor="profile-current-password">Contraseña actual</label>
            <div className="password-input-wrap">
              <input
                ref={currentRef}
                id="profile-current-password"
                name="current-password"
                type={showCurrent ? 'text' : 'password'}
                autoComplete="current-password"
                enterKeyHint="next"
                required
                maxLength={128}
                readOnly={saving}
                className={currentFieldError ? 'field-is-invalid' : undefined}
                aria-invalid={currentFieldError ? 'true' : 'false'}
                aria-describedby={currentFieldError ? 'error-currentPassword' : undefined}
                value={currentPassword}
                onBlur={() => {
                  if (currentPassword) setTouchedCurrent(true);
                }}
                onChange={(event) => {
                  setCurrentPassword(event.target.value);
                  if (serverError) setServerError(undefined);
                  if (successMessage) setSuccessMessage('');
                }}
              />
              <button
                type="button"
                className="password-toggle-btn"
                aria-pressed={showCurrent}
                aria-label={showCurrent ? 'Ocultar contraseña actual' : 'Mostrar contraseña actual'}
                onClick={() => setShowCurrent((visible) => !visible)}
              >
                {showCurrent ? (
                  <Eye size={18} aria-hidden="true" />
                ) : (
                  <EyeOff size={18} aria-hidden="true" />
                )}
              </button>
            </div>
            {currentFieldError && (
              <span id="error-currentPassword" className="field-error" role="alert">
                {currentFieldError}
              </span>
            )}
          </div>

          <div className="password-field">
            <label htmlFor="profile-new-password">Nueva contraseña</label>
            <span id="profile-new-password-hint" className="field-hint">
              Mínimo {minLength} caracteres, distinta a tu usuario y evita claves obvias.
            </span>
            <div className="password-input-wrap">
              <input
                ref={newRef}
                id="profile-new-password"
                name="new-password"
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                enterKeyHint="done"
                required
                minLength={minLength}
                maxLength={128}
                readOnly={saving}
                className={newFieldError ? 'field-is-invalid' : undefined}
                aria-invalid={newFieldError ? 'true' : 'false'}
                aria-describedby={
                  newFieldError
                    ? 'profile-new-password-hint error-newPassword'
                    : 'profile-new-password-hint'
                }
                value={newPassword}
                onBlur={() => {
                  if (newPassword) setTouchedNew(true);
                }}
                onChange={(event) => {
                  setNewPassword(event.target.value);
                  if (serverError) setServerError(undefined);
                  if (successMessage) setSuccessMessage('');
                }}
              />
              <button
                type="button"
                className="password-toggle-btn"
                aria-pressed={showNew}
                aria-label={showNew ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'}
                onClick={() => setShowNew((visible) => !visible)}
              >
                {showNew ? (
                  <Eye size={18} aria-hidden="true" />
                ) : (
                  <EyeOff size={18} aria-hidden="true" />
                )}
              </button>
            </div>
            {newFieldError ? (
              <span id="error-newPassword" className="field-error" role="alert">
                {newFieldError}
              </span>
            ) : passwordReady ? (
              <small className="password-meter is-ready">
                <CheckCircle2 size={14} aria-hidden="true" />
                Longitud lista ({newPassword.length} caracteres)
              </small>
            ) : null}
          </div>

          <div className="password-form-actions">
            <button type="submit" className="btn primary" disabled={saving || busy}>
              <KeyRound size={15} aria-hidden="true" />
              {saving ? 'Actualizando…' : 'Actualizar contraseña'}
            </button>
          </div>
        </form>
      </div>
    </Panel>
  );
}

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

  const hasEntityProfile = Boolean(entity && ['COM', 'ONG', 'BRI'].includes(user.role));

  if (!hasEntityProfile) {
    const accountContexts = workspaceContexts(p.data);
    return (
      <div className="profile-page-shell">
        <Header title="Perfil" description={sessionRole(user)} />

        <div className="profile-grid">
          <Panel title="Mi cuenta">
            <div className="profile-panel-body profile-account-section">
              <Meta
                items={[
                  ['Persona', user.name],
                  ...(user.username ? [['Usuario', `@${user.username}`] as [string, string]] : []),
                  ['Rol', sessionRole(user)],
                ]}
              />

              <ErrorBox error={error} />

              {accountContexts.length > 0 && (
                <div className="profile-roles-block">
                  <h3>Espacios disponibles</h3>
                  <div className="organization-role-list">
                    {accountContexts.map((ctx) => (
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
            </div>
          </Panel>

          <PasswordChangeSection user={user} busy={p.busy} />
        </div>
      </div>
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
      <Header title="Perfil" description={entity!.name} />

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

        <div className="profile-side-stack">
          <Panel title="Cuenta y roles">
            <div className="profile-panel-body profile-account-section">
              <Meta
                items={[
                  ['Persona', user.name],
                  ...(user.username ? [['Usuario', `@${user.username}`] as [string, string]] : []),
                  [
                    'Espacio actual',
                    `${accessLabels[user.role as AccessType] ?? user.role} · ${entity!.name}`,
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
                    Usa tu misma cuenta para activar otro rol y alternar desde el panel izquierdo
                    sin cerrar sesión.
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

          <PasswordChangeSection user={user} busy={p.busy} />
        </div>
      </div>
    </div>
  );
}
