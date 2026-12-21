import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight, ClipboardList, Eye, EyeOff, Search } from 'lucide-react';
import Wordmark from './Wordmark';
import { api, post } from '../api';
import { UsernameField } from '../IdentityFields';
import PrivacyNotice from '../PrivacyNotice';
import type { User } from '../types';
import { ErrorBox, Link } from '../ui';
import { guidedAccess } from './guided-access';
import './login.css';

interface LoginAccess {
  usernameAccess: boolean;
  registrationEnabled: boolean;
  setupPending: boolean;
}

const defaultLoginAccess: LoginAccess = {
  usernameAccess: true,
  registrationEnabled: true,
  setupPending: false,
};

export default function Login({
  onLogin,
  search,
}: {
  onLogin: (user?: User) => Promise<void>;
  search: string;
}) {
  const guidance = guidedAccess(search);
  const registerPath = guidance ? `/registro?tipo=${guidance.accessType}` : '/registro';
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [statusError, setStatusError] = useState<unknown>(null);
  const [access, setAccess] = useState<LoginAccess>(defaultLoginAccess);
  const [accessAttempt, setAccessAttempt] = useState(0);

  useEffect(() => {
    document.title = 'Iniciar sesión · Alivía';
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 25_000);
    void api<LoginAccess>('/public-status', { signal: controller.signal })
      .then((status) => {
        if (controller.signal.aborted) return;
        setAccess(status);
        setStatusError(null);
      })
      .catch(() => {
        if (!controller.signal.aborted || timedOut) {
          setStatusError(
            new Error('No pudimos cargar el acceso. Revisa tu conexión e inténtalo de nuevo.'),
          );
        }
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });
    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [accessAttempt]);

  function handlePasswordKey(event: KeyboardEvent<HTMLInputElement>) {
    if (typeof event.getModifierState === 'function') {
      setCapsLockOn(event.getModifierState('CapsLock'));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setShowPassword(false);
    setSubmitError(null);
    try {
      const payload = access.usernameAccess
        ? { username: username.trim().toLowerCase(), password }
        : { email: email.trim(), password };
      const result = await post<{ user?: User }>('/login', payload);
      await onLogin(result?.user);
    } catch (reason) {
      setSubmitError(reason);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main" className="login-page unified-login" tabIndex={-1}>
      <div className="unified-login-shell">
        <div className="login-box">
          <div className="guided-login-header">
            <Link to="/" className="login-home">
              <ArrowLeft size={16} aria-hidden="true" />
              Inicio
            </Link>
            <Link to="/" className="guided-login-brand" aria-label="Inicio de Alivía">
              <Wordmark />
            </Link>
          </div>

          <h1>Iniciar sesión</h1>
          <p className="guided-login-hint">
            Usa tu usuario y contraseña. Si participas en más de un rol, podrás cambiar de espacio
            al entrar.
          </p>

          {statusError ? (
            <div className="login-status-recovery">
              <ErrorBox error={statusError} />
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  setStatusError(null);
                  setAccessAttempt((count) => count + 1);
                }}
              >
                Reintentar
              </button>
            </div>
          ) : (
            <>
              <ErrorBox error={submitError} />
              <form method="post" onSubmit={submit}>
                {access.usernameAccess ? (
                  <UsernameField
                    id="login-username"
                    name="username"
                    enterKeyHint="next"
                    value={username}
                    change={(next) => {
                      setUsername(next);
                      if (submitError) setSubmitError(null);
                    }}
                    error={submitError}
                  />
                ) : (
                  <label htmlFor="login-email">
                    Correo electrónico
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="next"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        if (submitError) setSubmitError(null);
                      }}
                      placeholder="nombre@organizacion.pe"
                      required
                    />
                  </label>
                )}

                <div className="login-field">
                  <div className="login-label-row">
                    <label htmlFor="login-password">Contraseña</label>
                    {capsLockOn && (
                      <span id="login-capslock-note" className="login-capslock" role="status">
                        Bloq Mayús activado
                      </span>
                    )}
                  </div>
                  <div className="login-password-wrap">
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      enterKeyHint="done"
                      value={password}
                      onKeyDown={handlePasswordKey}
                      onKeyUp={handlePasswordKey}
                      onBlur={() => setCapsLockOn(false)}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (submitError) setSubmitError(null);
                      }}
                      aria-describedby={capsLockOn ? 'login-capslock-note' : undefined}
                      required
                    />
                    <button
                      type="button"
                      className="login-password-toggle"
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
                </div>

                <button type="submit" className="btn primary login-submit" disabled={busy}>
                  {busy ? 'Ingresando…' : 'Iniciar sesión'}
                </button>
              </form>
            </>
          )}

          {access.setupPending && (
            <div className="access-links">
              <Link to="/configuracion">Activar superadmin inicial</Link>
            </div>
          )}

          {access.registrationEnabled && (
            <div className="unified-login-register">
              <span>¿Aún no tienes cuenta?</span>
              <Link to={registerPath}>Solicitar acceso</Link>
            </div>
          )}

          <div className="login-privacy-row">
            <PrivacyNotice compact />
          </div>
        </div>

        <section className="unified-public-access" aria-label="Consulta pública">
          <span className="unified-public-label">Consulta pública</span>
          <nav className="unified-public-grid" aria-label="Consulta abierta">
            <Link className="unified-public-card" to="/rastrear">
              <span className="unified-public-icon" aria-hidden="true">
                <Search size={18} />
              </span>
              <span>
                <strong>Rastrear ayuda</strong>
                <small>Ver avance de una entrega</small>
              </span>
            </Link>
            <Link className="unified-public-card" to="/movimientos">
              <span className="unified-public-icon" aria-hidden="true">
                <ClipboardList size={18} />
              </span>
              <span>
                <strong>Movimientos</strong>
                <small>Registro público de eventos</small>
              </span>
            </Link>
          </nav>
          <Link className="unified-about-link" to="/">
            <span>
              ¿Primera vez en Alivía? <strong>Conoce qué es y cómo funciona</strong>
            </span>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </section>
      </div>
    </main>
  );
}
