import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, ClipboardList, Search } from 'lucide-react';
import Wordmark from './Wordmark';
import { api, post } from '../api';
import { UsernameField } from '../IdentityFields';
import PrivacyNotice from '../PrivacyNotice';
import type { User } from '../types';
import { ErrorBox, Link } from '../ui';
import { ADMIN_LOGIN_PATH, guidedAccess } from './guided-access';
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
  pathname = typeof window !== 'undefined' ? window.location.pathname : '/',
}: {
  onLogin: (user?: User) => Promise<void>;
  search: string;
  pathname?: string;
}) {
  const guidance = guidedAccess(search, pathname);
  const isAdmin = pathname === ADMIN_LOGIN_PATH || guidance?.accessType === 'ADMIN';
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [access, setAccess] = useState<LoginAccess>(defaultLoginAccess);
  const [accessReady, setAccessReady] = useState(false);
  const [accessAttempt, setAccessAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25_000)]) };
    void api<LoginAccess>('/public-status', options)
      .then((status) => {
        if (controller.signal.aborted) return;
        setAccess(status);
        setAccessReady(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAccessReady(false);
          setError(
            new Error('No pudimos cargar el acceso. Revisa tu conexión e inténtalo de nuevo.'),
          );
        }
      });
    return () => controller.abort();
  }, [accessAttempt]);

  useEffect(() => {
    setUsername('');
    setPassword('');
    setError(null);
  }, [isAdmin]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const payload = access.usernameAccess
        ? isAdmin
          ? { accessType: 'ADMIN', username, password }
          : { username, password }
        : { email, password };
      const result = await post<{ user?: User }>('/login', payload);
      await onLogin(result?.user);
    } catch (reason) {
      setError(reason);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main
      id="main"
      className={`login-page unified-login${isAdmin ? ' is-admin-login' : ''}`}
      tabIndex={-1}
    >
      <div className="unified-login-shell">
        <div className="login-box">
          {isAdmin ? (
            <div className="guided-login-header">
              <Link to="/" className="login-home">
                <ArrowLeft size={16} aria-hidden="true" />
                Inicio
              </Link>
              <Link to="/" className="guided-login-brand" aria-label="Inicio de Alivía">
                <Wordmark />
              </Link>
            </div>
          ) : (
            <header className="unified-login-brand">
              <Wordmark />
              <p className="unified-login-tagline">Coordinación de ayuda humanitaria</p>
            </header>
          )}

          <h1>{isAdmin ? 'Administración' : 'Iniciar sesión'}</h1>
          {isAdmin && (
            <p className="guided-login-hint">Acceso restringido con usuario y contraseña.</p>
          )}

          <ErrorBox error={error} />
          {!accessReady && Boolean(error) && (
            <button
              className="btn secondary"
              onClick={() => {
                setError(null);
                setAccessAttempt((count) => count + 1);
              }}
            >
              Reintentar
            </button>
          )}

          {(!error || accessReady) && (
            <form onSubmit={submit}>
              {access.usernameAccess ? (
                <UsernameField value={username} change={setUsername} error={error} />
              ) : (
                <label>
                  Correo electrónico
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="username"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="nombre@organizacion.pe"
                    required
                  />
                </label>
              )}
              <label>
                Contraseña
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </label>
              <button className="btn primary login-submit" disabled={busy || !access}>
                {busy ? 'Ingresando…' : 'Iniciar sesión'}
              </button>
            </form>
          )}

          {access?.setupPending && (
            <div className="access-links">
              <Link to="/configuracion">Activar superadmin inicial</Link>
            </div>
          )}

          {!isAdmin && access?.registrationEnabled && (
            <div className="unified-login-register">
              <span>¿Aún no tienes cuenta?</span>
              <Link to="/registro">Solicitar acceso</Link>
            </div>
          )}

          <PrivacyNotice />
        </div>

        {!isAdmin && (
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
              <Link className="unified-public-card" to="/transacciones">
                <span className="unified-public-icon" aria-hidden="true">
                  <ClipboardList size={18} />
                </span>
                <span>
                  <strong>Transacciones</strong>
                  <small>Movimientos recientes</small>
                </span>
              </Link>
            </nav>
            <Link className="unified-about-link" to="/landing">
              <span>
                ¿Primera vez en Alivía? <strong>Conoce qué es y cómo funciona</strong>
              </span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </section>
        )}
      </div>
    </main>
  );
}
