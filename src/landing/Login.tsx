import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ChevronRight, ClipboardList, Search } from 'lucide-react';
import Wordmark from './Wordmark';
import { api, post } from '../api';
import { UsernameField } from '../IdentityFields';
import PrivacyNotice from '../PrivacyNotice';
import type { AccessType, Role, User } from '../types';
import { ErrorBox, Link, roleNames } from '../ui';
import { ADMIN_LOGIN_PATH, guidedAccess } from './guided-access';
import './login.css';

interface DemoAccount { name: string; email: string; role: Role }
interface LoginAccess {
  usernameAccess: boolean;
  registrationEnabled: boolean;
  setupPending: boolean;
  trainingWorkspace: boolean;
  publicDemo?: boolean;
  demoUsernames?: Partial<Record<AccessType, string>>;
}

const demoUsernames: Partial<Record<AccessType, string>> = JSON.parse(import.meta.env.VITE_DEMO_USERNAMES || '{}');
const mainEmails = ['catacaos@demo.local', 'amanecer@demo.local', 'brigada@demo.local', 'defensa@demo.local'];
const demoRoleLabels: Partial<Record<AccessType, string>> = {
  COM: 'Comunidad',
  ONG: 'ONG',
  BRI: 'Brigada',
};

export default function Login({ onLogin, search, pathname = typeof window !== 'undefined' ? window.location.pathname : '/' }: { onLogin: (user?: User) => Promise<void>; search: string; pathname?: string }) {
  const guidance = guidedAccess(search, pathname);
  const isAdmin = pathname === ADMIN_LOGIN_PATH || guidance?.accessType === 'ADMIN';
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [access, setAccess] = useState<LoginAccess>();
  const [accessAttempt, setAccessAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25_000)]) };
    void api<LoginAccess>('/public-status', options).then(status => {
      if (controller.signal.aborted) return;
      setAccess(status);
      if (!status.usernameAccess) void api<DemoAccount[]>('/demo-accounts', options).then(setAccounts).catch(() => {});
    }).catch(() => {
      if (!controller.signal.aborted) setError(new Error('No pudimos cargar el acceso. Revisa tu conexión e inténtalo de nuevo.'));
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
    if (!access || busy) return;
    setBusy(true);
    setError(null);
    try {
      const payload = access.usernameAccess
        ? (isAdmin ? { accessType: 'ADMIN', username, password } : { username, password })
        : { email, password };
      const result = await post<{ user?: User }>('/login', payload);
      await onLogin(result?.user);
    } catch (reason) { setError(reason); }
    finally { setBusy(false); }
  }

  function fillDemoUsername(userHandle: string) {
    setUsername(userHandle);
    setPassword('123');
    setError(null);
  }

  function fill(account: DemoAccount) {
    setEmail(account.email);
    setPassword('Demo2026!');
    setError(null);
    document.getElementById('login-email')?.focus();
  }

  const availableDemo = !isAdmin && access?.usernameAccess && access.trainingWorkspace
    ? (['COM', 'ONG', 'BRI'] as const)
        .map(role => ({ role, label: demoRoleLabels[role] ?? role, username: (access.demoUsernames ?? demoUsernames)[role] }))
        .filter((item): item is { role: 'COM' | 'ONG' | 'BRI'; label: string; username: string } => Boolean(item.username))
    : [];

  const primaryAccounts = mainEmails.flatMap(address => accounts.filter(account => account.email === address));

  return (
    <main id="main" className={`login-page unified-login${isAdmin ? ' is-admin-login' : ''}`} tabIndex={-1}>
      <div className="unified-login-shell">
        <div className="login-box">
          {isAdmin ? (
            <div className="guided-login-header">
              <Link to="/" className="login-home"><ArrowLeft size={16} aria-hidden="true"/>Inicio</Link>
              <Link to="/" className="guided-login-brand" aria-label="Inicio de Alivía"><Wordmark/></Link>
            </div>
          ) : (
            <header className="unified-login-brand">
              <Wordmark/>
              <p className="unified-login-tagline">Coordinación de ayuda humanitaria</p>
            </header>
          )}

          <h1>{isAdmin ? 'Administración' : 'Iniciar sesión'}</h1>
          {isAdmin && <p className="guided-login-hint">Acceso restringido con usuario y contraseña.</p>}

          <ErrorBox error={error}/>
          {!access && (error
            ? <button className="btn secondary" onClick={() => { setError(null); setAccessAttempt(count => count + 1); }}>Reintentar</button>
            : <p role="status" className="login-loading-status">Cargando acceso…</p>)}

          {access && (
            <form onSubmit={submit}>
              {access.usernameAccess
                ? <UsernameField value={username} change={setUsername} error={error}/>
                : <label>Correo electrónico<input id="login-email" type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} placeholder="nombre@organizacion.pe" required/></label>}
              <label>Contraseña<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required/></label>
              <button className="btn primary login-submit" disabled={busy || !access}>{busy ? 'Ingresando…' : 'Iniciar sesión'}</button>
            </form>
          )}

          {access?.setupPending && <div className="access-links"><Link to="/configuracion">Activar superadmin inicial</Link></div>}

          {!isAdmin && access?.registrationEnabled && (
            <div className="unified-login-register">
              <span>¿Aún no tienes cuenta?</span>
              <Link to="/registro">Solicitar acceso</Link>
            </div>
          )}

          {availableDemo.length > 0 && (
            <details className="unified-demo-picker">
              <summary>Cuentas de prueba</summary>
              <div className="unified-demo-list">
                {availableDemo.map(item => (
                  <button
                    key={item.role}
                    type="button"
                    className="unified-demo-chip"
                    onClick={() => fillDemoUsername(item.username)}
                  >
                    <strong>{item.label}</strong>
                    <small>{item.username}</small>
                  </button>
                ))}
              </div>
            </details>
          )}

          <PrivacyNotice/>

          {!isAdmin && accounts.length > 0 && (
            <div className="demo-accounts">
              <div className="demo-account-title"><strong>Cuentas de demostración</strong><small>Contraseña común <code>Demo2026!</code></small></div>
              <div className="account-grid">{primaryAccounts.map(account => <button type="button" key={account.email} className="demo-account" onClick={() => fill(account)}>
                <span>{roleNames[account.role]}</span><strong>{account.name}</strong><small>{account.email}</small><ChevronRight aria-hidden="true" size={15}/>
              </button>)}</div>
              <details><summary>Más comunidades y organizaciones</summary><div className="other-accounts">
                {accounts.filter(account => !mainEmails.includes(account.email)).map(account => <button type="button" onClick={() => fill(account)} key={account.email}><span>{account.name} · {roleNames[account.role]}</span><strong>{account.email}</strong></button>)}
              </div></details>
            </div>
          )}
        </div>

        {!isAdmin && (
          <section className="unified-public-access" aria-label="Acceso público sin cuenta">
            <span className="unified-public-label">Acceso público sin cuenta</span>
            <nav className="unified-public-grid" aria-label="Consulta abierta">
              <Link className="unified-public-card" to="/rastrear">
                <span className="unified-public-icon" aria-hidden="true"><Search size={18}/></span>
                <span>
                  <strong>Rastrear ayuda</strong>
                  <small>Seguir una entrega por código</small>
                </span>
              </Link>
              <Link className="unified-public-card" to="/transacciones">
                <span className="unified-public-icon" aria-hidden="true"><ClipboardList size={18}/></span>
                <span>
                  <strong>Transacciones</strong>
                  <small>Registro público de entregas</small>
                </span>
              </Link>
            </nav>
          </section>
        )}
      </div>
    </main>
  );
}
