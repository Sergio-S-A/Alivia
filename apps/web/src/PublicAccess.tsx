import './community.css';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { api, post } from './api';
import type { AccessType, User } from './types';
import PrivacyNotice from './PrivacyNotice';
import Wordmark from './landing/Wordmark';
import { showPracticeLabel } from './EnvironmentNotice';
import { Alert, ErrorBox, Link, navigate, prefixes } from './ui';
import {
  AccessTypeField,
  UsernameField,
  accessLabels,
  type InvitationPreview,
} from './IdentityFields';

interface PublicStatus {
  trainingWorkspace?: boolean;
  setupPending: boolean;
  registrationEnabled: boolean;
  usernameAccess: boolean;
  setupUsername?: string;
}

const defaultPublicStatus: PublicStatus = {
  setupPending: false,
  registrationEnabled: true,
  usernameAccess: true,
};

function initialPublicType(): AccessType {
  if (typeof window === 'undefined') return 'COM';
  const raw = new URLSearchParams(window.location.search).get('tipo')?.toUpperCase();
  return raw === 'ONG' || raw === 'BRI' || raw === 'COM' ? raw : 'COM';
}

export default function PublicAccess({
  path,
  complete,
}: {
  path: string;
  complete: () => Promise<void>;
}) {
  const token = useRef(path === '/invitacion' ? window.location.hash.slice(1) : '');
  const [preview, setPreview] = useState<InvitationPreview>();
  const [status, setStatus] = useState<PublicStatus>(defaultPublicStatus);
  const [statusReady, setStatusReady] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [accessType, setAccessType] = useState<AccessType>(initialPublicType);
  const [extraRoles, setExtraRoles] = useState<AccessType[]>([]);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const locked = useRef(false);
  const setup = path === '/configuracion';

  useEffect(() => {
    let cancelled = false;
    setError(undefined);
    setStatusError(false);
    api<PublicStatus>('/public-status')
      .then((value) => {
        if (cancelled) return;
        setStatus(value);
        setStatusReady(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setStatusError(true);
        setError(err);
      });
    if (path === '/invitacion') {
      post<InvitationPreview>('/invitations/preview', { token: token.current })
        .then((value) => {
          if (cancelled) return;
          setPreview(value);
          setEmail(value.email ?? '');
          setUsername(value.username ?? '');
          if (value.accessType) setAccessType(value.accessType);
          sessionStorage.setItem('alivia:invitation', token.current);
        })
        .catch((err) => {
          if (!cancelled) setError(err);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [path]);

  const isOperatorInvite = preview?.kind === 'ADMIN_OPERATOR';
  const isOrgRegistrationInvite = Boolean(
    preview && ['COMMUNITY', 'NGO', 'BRIGADE'].includes(preview.kind),
  );
  const isTeamInvite = Boolean(
    preview &&
    ['MEMBER', 'NGO_MEMBER', 'BRIGADE_MEMBER', 'REPRESENTATIVE', 'BRIGADE_RESPONSIBLE'].includes(
      preview.kind,
    ),
  );
  const existingInvite = Boolean(preview?.targetUserId);
  const isSelfRegister = path === '/registro' && !preview;
  const showsTwoStepFlow = isSelfRegister || isOrgRegistrationInvite;
  const stepTwoLabel =
    accessType === 'ONG'
      ? 'Datos de tu ONG'
      : accessType === 'BRI'
        ? 'Datos de tu brigada'
        : 'Datos de tu comunidad';

  const title = isOperatorInvite
    ? 'Activar acceso de gestor'
    : preview?.kind === 'BRIGADE_MEMBER'
      ? `Únete a ${preview.brigadeName}`
      : preview?.kind === 'BRIGADE_RESPONSIBLE'
        ? `Responsable de ${preview.brigadeName}`
        : setup
          ? 'Activar cuenta de superadmin'
          : preview?.kind === 'NGO_MEMBER'
            ? `Únete a ${preview.ngoName}`
            : preview?.kind === 'MEMBER'
              ? `Únete a ${preview.communeName}`
              : preview?.kind === 'REPRESENTATIVE'
                ? `Representante de ${preview.communeName}`
                : preview?.kind === 'COMMUNITY'
                  ? 'Registra tu comunidad'
                  : preview?.kind === 'NGO'
                    ? 'Registra tu ONG'
                    : preview?.kind === 'BRIGADE'
                      ? 'Registra tu brigada'
                      : path === '/invitacion'
                        ? 'Aceptar invitación'
                        : 'Crear tu cuenta';

  const subtitle = setup
    ? 'Introduce el código de activación y elige tu contraseña.'
    : existingInvite
      ? 'Tu usuario ya existe. Inicia sesión para aceptar esta invitación.'
      : isOperatorInvite
        ? 'Tu invitación está aprobada. Ingresa tu nombre y una contraseña segura para gestionar altas de organizaciones.'
        : isTeamInvite
          ? 'Solo ingresa tu nombre y una contraseña para empezar a operar de inmediato.'
          : isOrgRegistrationInvite
            ? 'Tu invitación ya está aprobada. Crea tu contraseña y en el siguiente paso completa los datos de tu organización.'
            : path === '/invitacion'
              ? 'Estamos validando los detalles de tu enlace de invitación.'
              : 'Crea tu cuenta y completa los datos de tu organización. Podrás consultar el estado de tu solicitud al iniciar sesión.';

  const otherPublicRoles = (['COM', 'ONG', 'BRI'] as const).filter((role) => role !== accessType);
  const minPasswordLength = setup || isOperatorInvite ? 12 : 8;
  const passwordReady = password.length >= minPasswordLength;
  const remainingChars = Math.max(0, minPasswordLength - password.length);

  function toggleExtraRole(role: AccessType) {
    setExtraRoles((current) =>
      current.includes(role) ? current.filter((r) => r !== role) : [...current, role],
    );
  }

  return (
    <main className="access-page">
      <div className="access-box access-box-wide">
        <div className="access-box-header">
          <Link to="/" className="access-back">
            <ArrowLeft size={16} aria-hidden="true" />
            Inicio
          </Link>
          <Link to="/" className="access-brand" aria-label="Volver al inicio de Alivía">
            <Wordmark />
          </Link>
        </div>

        {showsTwoStepFlow && !existingInvite && (
          <ol className="onboarding-steps" aria-label="Progreso de registro">
            <li className="is-current">
              <span>1</span>
              <strong>Tu acceso</strong>
            </li>
            <li>
              <span>2</span>
              <strong>{stepTwoLabel}</strong>
            </li>
          </ol>
        )}

        <div className="access-heading">
          <h1>{title}</h1>
          {status?.trainingWorkspace && showPracticeLabel && (
            <span className="environment-tag">Práctica</span>
          )}
        </div>
        <p className="access-subtitle">{subtitle}</p>
        <PrivacyNotice compact closeLabel="Volver al registro" />

        {preview && !existingInvite && (
          <div className="invite-context-banner" role="status">
            <ShieldCheck size={18} aria-hidden="true" />
            <div>
              <strong>
                {isOperatorInvite ? 'Gestor de accesos' : accessLabels[accessType]}
                {preview.username
                  ? ` · @${preview.username}`
                  : preview.email
                    ? ` · ${preview.email}`
                    : ''}
              </strong>
              <small>
                {isOperatorInvite
                  ? 'Acceso para invitar y aprobar comunidades, ONG y brigadas'
                  : (preview.communeName ??
                    preview.ngoName ??
                    preview.brigadeName ??
                    'Invitación verificada y lista para activar')}
              </small>
            </div>
          </div>
        )}

        <ErrorBox error={error} />
        {path === '/invitacion' && !preview && Boolean(error) && (
          <p className="field-hint">Solicita un enlace o código QR vigente a quien te invitó.</p>
        )}
        {path === '/invitacion' && !preview && !error && (
          <p role="status">Comprobando invitación…</p>
        )}
        {setup && !statusReady && !error && <p role="status">Comprobando configuración…</p>}
        {statusError && !statusReady && (
          <button className="btn secondary" onClick={() => window.location.reload()}>
            Reintentar
          </button>
        )}

        {setup && statusReady && status.setupPending === false ? (
          <Alert>La configuración inicial ya terminó. Ingresa con la cuenta activada.</Alert>
        ) : (
          (!setup || statusReady) &&
          !existingInvite &&
          (path !== '/invitacion' || Boolean(preview)) &&
          !(statusError && !statusReady) && (
            <form
              className="access-form"
              onSubmit={async (event) => {
                event.preventDefault();
                if (locked.current) return;
                locked.current = true;
                setBusy(true);
                setError(null);
                try {
                  const cleanedExtras =
                    !preview && status.usernameAccess
                      ? extraRoles.filter((r) => r !== accessType)
                      : [];
                  const payload = setup
                    ? { token: code.trim(), name, password }
                    : {
                        name,
                        password,
                        ...(status.usernameAccess
                          ? {
                              username,
                              accessType,
                              ...(cleanedExtras.length ? { extraAccessTypes: cleanedExtras } : {}),
                            }
                          : { email }),
                        ...(preview ? { invitationToken: token.current } : {}),
                      };
                  const result = await post<{ user: User }>(
                    setup ? '/setup' : '/register',
                    payload,
                  );
                  if (preview) sessionStorage.removeItem('alivia:invitation');
                  navigate(
                    result.user.role === 'ADMIN' && result.user.adminLevel === 'OPERATOR'
                      ? '/admin/comunidades'
                      : `${prefixes[result.user.role]}/dashboard`,
                    true,
                  );
                  await complete();
                } catch (err) {
                  setError(err);
                } finally {
                  locked.current = false;
                  setBusy(false);
                }
              }}
            >
              {setup ? (
                <>
                  {status.setupUsername && (
                    <p className="field-hint">Superadmin · {status.setupUsername}</p>
                  )}
                  <label>
                    Código de configuración
                    <input
                      required
                      autoComplete="off"
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                      maxLength={64}
                    />
                  </label>
                </>
              ) : !preview ? (
                status.usernameAccess ? (
                  <>
                    <AccessTypeField
                      label="¿Con qué rol ingresarás primero?"
                      value={accessType}
                      change={(next) => {
                        setAccessType(next);
                        setExtraRoles((prev) => prev.filter((r) => r !== next));
                      }}
                      publicOnly
                    />
                    <UsernameField value={username} change={setUsername} error={error} />
                    <details className="extra-roles-collapsible">
                      <summary>¿También operarás con otro rol? (opcional)</summary>
                      <div className="extra-roles-list">
                        {otherPublicRoles.map((role) => (
                          <label key={role} className="check extra-role-check">
                            <input
                              type="checkbox"
                              checked={extraRoles.includes(role)}
                              onChange={() => toggleExtraRole(role)}
                            />
                            {accessLabels[role]}
                          </label>
                        ))}
                      </div>
                      <small className="field-hint">
                        Usarás el mismo usuario y contraseña para alternar de rol dentro de Alivía.
                      </small>
                    </details>
                  </>
                ) : (
                  <label>
                    Correo personal
                    <input
                      required
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      maxLength={254}
                    />
                  </label>
                )
              ) : null}

              <label>
                Tu nombre completo
                <input
                  required
                  autoFocus={Boolean(preview)}
                  pattern=".*\S.*"
                  autoComplete="name"
                  placeholder="Ej. María Quispe"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={180}
                />
              </label>

              <label>
                Crea tu contraseña
                <div className="password-input-wrap">
                  <input
                    required
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={minPasswordLength}
                    maxLength={128}
                    placeholder={`Mínimo ${minPasswordLength} caracteres`}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? (
                      <Eye size={18} aria-hidden="true" />
                    ) : (
                      <EyeOff size={18} aria-hidden="true" />
                    )}
                  </button>
                </div>
                <small className={`password-meter${passwordReady ? ' is-ready' : ''}`}>
                  {passwordReady ? (
                    <>
                      <CheckCircle2 size={14} aria-hidden="true" />
                      Contraseña lista ({password.length} caracteres)
                    </>
                  ) : password.length > 0 ? (
                    `Faltan ${remainingChars} ${remainingChars === 1 ? 'carácter' : 'caracteres'} (mínimo ${minPasswordLength})`
                  ) : setup || isOperatorInvite ? (
                    'Usa una clave segura de al menos 12 caracteres.'
                  ) : (
                    'Usa al menos 8 caracteres y evita claves obvias.'
                  )}
                </small>
              </label>

              <button
                className="btn primary access-submit"
                disabled={
                  busy || (path === '/invitacion' && !preview) || (setup && !status.setupPending)
                }
              >
                {busy
                  ? 'Creando acceso…'
                  : setup
                    ? 'Activar mi cuenta'
                    : isOperatorInvite
                      ? 'Activar acceso de gestor'
                      : isTeamInvite
                        ? 'Crear cuenta y unirme'
                        : 'Continuar al paso 2'}
              </button>
            </form>
          )
        )}

        {!preview && !setup && (
          <p className="access-footer-link">
            ¿Ya tienes cuenta? <Link to="/login">Iniciar sesión</Link>
          </p>
        )}
        {preview && !isOperatorInvite && (
          <p className="access-footer-link">
            {existingInvite
              ? `${preview.username ?? preview.email} · ${preview.accessType ? accessLabels[preview.accessType] : ''}`
              : '¿Ya tienes cuenta?'}{' '}
            <Link to="/login">Iniciar sesión para aceptar</Link>
          </p>
        )}
        {preview && isOperatorInvite && (
          <p className="access-footer-link">
            ¿Ya activaste este acceso? <Link to="/login">Ingresar al panel</Link>
          </p>
        )}
      </div>
    </main>
  );
}
