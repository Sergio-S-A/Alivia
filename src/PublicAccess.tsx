import './community.css';
import { useEffect, useRef, useState } from 'react';
import { api, post } from './api';
import type { AccessType, User } from './types';
import AliviaLogo from './AliviaLogo';
import { Alert, ErrorBox, Link, navigate, prefixes } from './ui';
import { AccessTypeField, UsernameField, accessLabels, type InvitationPreview } from './IdentityFields';

interface PublicStatus { trainingWorkspace?: boolean; setupPending: boolean; registrationEnabled: boolean; usernameAccess: boolean; setupUsername?: string }
export default function PublicAccess({ path, complete }: { path: string; complete: () => Promise<void> }) {
  const token = useRef(path === '/invitacion' ? window.location.hash.slice(1) : '');
  const [preview, setPreview] = useState<InvitationPreview>(), [status, setStatus] = useState<PublicStatus>();
  const [email, setEmail] = useState(''), [username, setUsername] = useState(''), [accessType, setAccessType] = useState<AccessType>('COM');
  const [name, setName] = useState(''), [password, setPassword] = useState(''), [code, setCode] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState<unknown>();
  const locked = useRef(false), setup = path === '/configuracion';
  useEffect(() => {
    api<PublicStatus>('/public-status').then(setStatus).catch(setError);
    if (path === '/invitacion') post<InvitationPreview>('/invitations/preview', { token: token.current }).then(value => {
      setPreview(value); setEmail(value.email ?? ''); setUsername(value.username ?? '');
      if (value.accessType) setAccessType(value.accessType);
      sessionStorage.setItem('alivia:invitation', token.current);
    }).catch(setError);
  }, [path]);
  const title = preview?.kind === 'SUPERVISOR' ? 'Acceso a Defensa Civil' : preview?.kind === 'BRIGADE_MEMBER' ? `Unirte al equipo de ${preview.brigadeName}` : preview?.kind === 'BRIGADE_RESPONSIBLE' ? `Representar a ${preview.brigadeName}` : setup ? 'Activar cuenta de superadmin' : preview?.kind === 'NGO_MEMBER' ? `Unirte al equipo de ${preview.ngoName}` : preview?.kind === 'MEMBER' ? `Unirte al equipo de ${preview.communeName}` : preview?.kind === 'REPRESENTATIVE' ? `Representar a ${preview.communeName}` : path === '/invitacion' ? 'Aceptar invitación' : 'Crear tu cuenta';
  const existingInvite = Boolean(preview?.targetUserId);
  return <main className="access-page"><div className="access-box"><AliviaLogo/><Link to="/login">← Iniciar sesión</Link><h1>{title}</h1>{status?.trainingWorkspace && <span className="environment-tag">Práctica</span>}
    <p>{setup ? 'Introduce el código de activación y elige tu contraseña.' : existingInvite ? 'Inicia sesión con tu cuenta personal para aceptar.' : preview?.kind === 'BRIGADE' ? 'Tu registro de brigada está autorizado.' : preview?.kind === 'SUPERVISOR' ? 'Crea tu cuenta personal para aceptar el acceso a reportes.' : preview?.kind === 'NGO' ? 'Tu registro de ONG está autorizado.' : preview?.kind === 'COMMUNITY' ? 'Tu registro de comunidad está autorizado.' : 'Usa tus datos personales.'}</p><ErrorBox error={error}/>{path === '/invitacion' && !preview && Boolean(error) && <p>Solicita un enlace vigente a quien te invitó.</p>}
    {!status && !error && <p role="status">Cargando acceso…</p>}{!status && Boolean(error) && <button className="btn secondary" onClick={() => window.location.reload()}>Reintentar</button>}
    {setup && status?.setupPending === false ? <Alert>La configuración inicial ya terminó. Ingresa con la cuenta activada.</Alert> : status && !existingInvite && (path !== '/invitacion' || Boolean(preview)) && <form onSubmit={async event => {
      event.preventDefault(); if (locked.current) return; locked.current = true; setBusy(true); setError(null);
      try {
        const payload = setup ? { token: code.trim(), name, password } : { name, password, ...(status.usernameAccess ? { username, accessType } : { email }), ...(preview ? { invitationToken: token.current } : {}) };
        const result = await post<{ user: User }>(setup ? '/setup' : '/register', payload);
        if (preview) sessionStorage.removeItem('alivia:invitation');
        navigate(`${prefixes[result.user.role]}/dashboard`, true); await complete();
      } catch (error) { setError(error); } finally { locked.current = false; setBusy(false); }
    }}>
      {setup ? <>{status.setupUsername && <p className="field-hint">Superadmin · {status.setupUsername}</p>}<label>Código de configuración<input required autoComplete="off" value={code} onChange={event => setCode(event.target.value)} maxLength={64}/></label></> : status.usernameAccess ? <>{preview ? <p className="field-hint">Tipo de acceso: {accessLabels[accessType]}</p> : <AccessTypeField value={accessType} change={setAccessType} publicOnly/>}<UsernameField value={username} change={setUsername} readOnly={Boolean(preview)} error={error}/></> : <label>Correo personal<input required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} readOnly={Boolean(preview)} maxLength={254}/></label>}
      <label>Tu nombre<input required pattern=".*\S.*" autoComplete="name" value={name} onChange={event => setName(event.target.value)} maxLength={180}/></label>
      <label>Contraseña<input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={event => setPassword(event.target.value)}/><small>Mínimo 12 caracteres.</small></label>
      <button className="btn primary" disabled={busy || path === '/invitacion' && !preview || setup && !status.setupPending}>{busy ? 'Creando acceso…' : setup ? 'Activar mi cuenta' : preview ? 'Crear cuenta y aceptar' : 'Crear cuenta personal'}</button>
    </form>}
    {preview && <p>{existingInvite ? `${preview.username} · ${preview.accessType ? accessLabels[preview.accessType] : ''}` : '¿Ya tienes cuenta?'} <Link to="/login">Inicia sesión para aceptar</Link></p>}
    {path === '/registro' && !preview && status && <p className="field-hint">El alta de tu organización se revisará después de crear la cuenta.</p>}
  </div></main>;
}
