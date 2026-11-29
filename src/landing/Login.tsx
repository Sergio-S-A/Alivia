import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, Search, UserPlus } from 'lucide-react';
import Wordmark from './Wordmark';
import { api, post } from '../api';
import { showPracticeLabel } from '../EnvironmentNotice';
import { AccessTypeField, UsernameField } from '../IdentityFields';
import PrivacyNotice from '../PrivacyNotice';
import type { AccessType, Role } from '../types';
import { ErrorBox, Link, roleNames } from '../ui';
import { guidedAccess } from './guided-access';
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

export default function Login({ onLogin, search }: { onLogin: () => Promise<void>; search: string }) {
  const guidance = guidedAccess(search);
  const preferredAccess = guidance?.accessType ?? 'COM';
  const [accessType, setAccessType] = useState<AccessType>(preferredAccess);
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
    setAccessType(preferredAccess);
  }, [preferredAccess]);

  useEffect(() => {
    const available = access?.demoUsernames ?? demoUsernames;
    if (!access?.usernameAccess || !access.trainingWorkspace || !Object.keys(available).length) return;
    const selected = available[accessType];
    setUsername(selected ?? '');
    setPassword(selected ? '123' : '');
    setError(null);
  }, [accessType, access?.usernameAccess, access?.trainingWorkspace, access?.demoUsernames]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!access || busy) return;
    setBusy(true);
    setError(null);
    try {
      await post('/login', access.usernameAccess ? { accessType, username, password } : { email, password });
      await onLogin();
    } catch (reason) { setError(reason); }
    finally { setBusy(false); }
  }

  function fill(account: DemoAccount) {
    setEmail(account.email);
    setPassword('Demo2026!');
    setError(null);
    document.getElementById('login-email')?.focus();
  }

  const returnTo = guidance?.accessType === 'COM' ? '/' : guidance ? '/?opcion=ayudar' : '/';
  const isCommunity = guidance?.accessType === 'COM';
  const primaryAccounts = mainEmails.flatMap(address => accounts.filter(account => account.email === address));
  return <main id="main" className={`login-page guided-login${isCommunity ? ' is-community' : ''}`} tabIndex={-1}>
    <div className="login-form-section"><div className="login-box">
      <div className="guided-login-header">
        <Link to="/" className="guided-login-brand" aria-label="Volver al inicio de Alivía"><Wordmark/></Link>
        <Link to={returnTo} className="login-home"><ArrowLeft size={17} aria-hidden="true"/>{guidance ? 'Volver' : 'Inicio'}</Link>
      </div>
      <h1>{guidance ? guidance.title : 'Iniciar sesión'}</h1>
      {guidance && <p className="guided-login-hint">{guidance.hint}</p>}
      {access?.trainingWorkspace && showPracticeLabel && <span className="environment-tag">Práctica</span>}
      <ErrorBox error={error}/>
      {!access && (error
        ? <button className="btn secondary" onClick={() => { setError(null); setAccessAttempt(count => count + 1); }}>Reintentar</button>
        : <p role="status">Cargando acceso…</p>)}
      {access && <form onSubmit={submit}>
        {access.usernameAccess ? <>
          {!guidance && <AccessTypeField value={accessType} change={setAccessType}/>}
          <UsernameField value={username} change={setUsername} error={error}/>
        </> : <label>Correo electrónico<input id="login-email" type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} placeholder="nombre@organizacion.pe" required/></label>}
        <label>Contraseña<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required/></label>
        <button className="btn primary login-submit" disabled={busy || !access}>{busy ? 'Verificando cuenta…' : 'Iniciar sesión'}</button>
      </form>}
      {access?.setupPending && <div className="access-links"><Link to="/configuracion">Activar superadmin inicial</Link></div>}
      <div className="guided-login-exits" aria-label="Otras opciones sin cuenta">
        {access?.registrationEnabled && <Link className="guided-login-exit" to="/registro">
          <UserPlus size={16} aria-hidden="true"/>
          <span><strong>¿Aún no tienes cuenta?</strong><small>Solicitar acceso para tu comunidad, ONG o brigada</small></span>
          <ArrowRight size={15} aria-hidden="true"/>
        </Link>}
        <Link className="guided-login-exit" to="/rastrear">
          <Search size={16} aria-hidden="true"/>
          <span><strong>Solo quiero ver cómo va una entrega</strong><small>Rastrear envío sin iniciar sesión</small></span>
          <ArrowRight size={15} aria-hidden="true"/>
        </Link>
      </div>
      <PrivacyNotice/>
      {accounts.length > 0 && <div className="demo-accounts">
        <div className="demo-account-title"><strong>Cuentas de demostración</strong><small>Contraseña común <code>Demo2026!</code></small></div>
        <div className="account-grid">{primaryAccounts.map(account => <button type="button" key={account.email} className="demo-account" onClick={() => fill(account)}>
          <span>{roleNames[account.role]}</span><strong>{account.name}</strong><small>{account.email}</small><ChevronRight aria-hidden="true" size={15}/>
        </button>)}</div>
        <details><summary>Más comunidades y organizaciones</summary><div className="other-accounts">
          {accounts.filter(account => !mainEmails.includes(account.email)).map(account => <button type="button" onClick={() => fill(account)} key={account.email}><span>{account.name} · {roleNames[account.role]}</span><strong>{account.email}</strong></button>)}
        </div></details>
      </div>}
    </div></div>
  </main>;
}
