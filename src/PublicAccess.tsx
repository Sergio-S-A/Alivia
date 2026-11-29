import './community.css';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { api, post } from './api';
import type { AccessType, User } from './types';
import Wordmark from './landing/Wordmark';
import { showPracticeLabel } from './EnvironmentNotice';
import { Alert, ErrorBox, Link, navigate, prefixes } from './ui';
import { AccessTypeField, UsernameField, accessLabels, type InvitationPreview } from './IdentityFields';

interface PublicStatus { trainingWorkspace?: boolean; setupPending: boolean; registrationEnabled: boolean; usernameAccess: boolean; setupUsername?: string }

function initialPublicType(): AccessType {
  if (typeof window === 'undefined') return 'COM';
  const raw = new URLSearchParams(window.location.search).get('tipo')?.toUpperCase();
  return raw === 'ONG' || raw === 'BRI' || raw === 'COM' ? raw : 'COM';
}

export default function PublicAccess({ path, complete }: { path: string; complete: () => Promise<void> }) {
  const token = useRef(path === '/invitacion' ? window.location.hash.slice(1) : '');
  const [preview, setPreview] = useState<InvitationPreview>(), [status, setStatus] = useState<PublicStatus>();
  const [email, setEmail] = useState(''), [username, setUsername] = useState(''), [accessType, setAccessType] = useState<AccessType>(initialPublicType);
  const [extraRoles, setExtraRoles] = useState<AccessType[]>([]);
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
  const isSelfRegister = path === '/registro' && !preview;
  const isCommunity = false;
  const loginReturnTo = '/';
  const otherPublicRoles = (['COM', 'ONG', 'BRI'] as const).filter(role => role !== accessType);
  function toggleExtraRole(role: AccessType) {
    setExtraRoles(current => current.includes(role) ? current.filter(r => r !== role) : [...current, role]);
  }
  return <main className={`access-page${isCommunity ? ' is-community' : ''}`}><div className="access-box">
    <div className="access-box-header">
      <Link to={loginReturnTo} className="access-back"><ArrowLeft size={16} aria-hidden="true"/>Iniciar sesión</Link>
      <Link to="/" className="access-brand" aria-label="Volver al inicio de Alivía"><Wordmark/></Link>
    </div>
    {isSelfRegister && <span className="access-step-badge">Paso 1 de 2 · Datos de acceso</span>}
    <h1>{title}</h1>
    {status?.trainingWorkspace && showPracticeLabel && <span className="environment-tag">Práctica</span>}
    <p>{setup ? 'Introduce el código de activación y elige tu contraseña.' : existingInvite ? 'Inicia sesión con tu cuenta personal para aceptar.' : preview?.kind === 'BRIGADE' ? 'Tu registro de brigada está autorizado.' : preview?.kind === 'SUPERVISOR' ? 'Crea tu cuenta personal para aceptar el acceso a reportes.' : preview?.kind === 'NGO' ? 'Tu registro de ONG está autorizado.' : preview?.kind === 'COMMUNITY' ? 'Tu registro de comunidad está autorizado.' : 'Elige qué vas a registrar y crea tu usuario. Luego completarás los datos de tu organización.'}</p>
    <ErrorBox error={error}/>{path === '/invitacion' && !preview && Boolean(error) && <p>Solicita un enlace vigente a quien te invitó.</p>}
    {!status && !error && <p role="status">Cargando acceso…</p>}{!status && Boolean(error) && <button className="btn secondary" onClick={() => window.location.reload()}>Reintentar</button>}
    {setup && status?.setupPending === false ? <Alert>La configuración inicial ya terminó. Ingresa con la cuenta activada.</Alert> : status && !existingInvite && (path !== '/invitacion' || Boolean(preview)) && <form onSubmit={async event => {
      event.preventDefault(); if (locked.current) return; locked.current = true; setBusy(true); setError(null);
      try {
        const cleanedExtras = !preview && status.usernameAccess ? extraRoles.filter(r => r !== accessType) : [];
        const payload = setup
          ? { token: code.trim(), name, password }
          : { name, password, ...(status.usernameAccess ? { username, accessType, ...(cleanedExtras.length ? { extraAccessTypes: cleanedExtras } : {}) } : { email }), ...(preview ? { invitationToken: token.current } : {}) };
        const result = await post<{ user: User }>(setup ? '/setup' : '/register', payload);
        if (preview) sessionStorage.removeItem('alivia:invitation');
        navigate(`${prefixes[result.user.role]}/dashboard`, true); await complete();
      } catch (error) { setError(error); } finally { locked.current = false; setBusy(false); }
    }}>
      {setup ? <>{status.setupUsername && <p className="field-hint">Superadmin · {status.setupUsername}</p>}<label>Código de configuración<input required autoComplete="off" value={code} onChange={event => setCode(event.target.value)} maxLength={64}/></label></> : status.usernameAccess ? <>{preview ? <p className="field-hint">Tipo de acceso: {accessLabels[accessType]}</p> : <><AccessTypeField label="Rol principal (con el que ingresarás primero)" value={accessType} change={next => { setAccessType(next); setExtraRoles(prev => prev.filter(r => r !== next)); }} publicOnly/><fieldset className="extra-roles-fieldset"><legend>¿También operarás con otro rol? (opcional)</legend><div className="extra-roles-list">{otherPublicRoles.map(role => <label key={role} className="check extra-role-check"><input type="checkbox" checked={extraRoles.includes(role)} onChange={() => toggleExtraRole(role)}/>{accessLabels[role]}</label>)}</div><small className="field-hint">Usarás el mismo usuario y contraseña y podrás cambiar de rol dentro de Alivía.</small></fieldset></>}<UsernameField value={username} change={setUsername} readOnly={Boolean(preview)} error={error}/></> : <label>Correo personal<input required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} readOnly={Boolean(preview)} maxLength={254}/></label>}
      <label>Tu nombre completo<input required pattern=".*\S.*" autoComplete="name" placeholder="ej. María Quispe" value={name} onChange={event => setName(event.target.value)} maxLength={180}/></label>
      <label>Contraseña<input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={event => setPassword(event.target.value)}/><small>Mínimo 12 caracteres.</small></label>
      <button className="btn primary access-submit" disabled={busy || path === '/invitacion' && !preview || setup && !status.setupPending}>{busy ? 'Creando acceso…' : setup ? 'Activar mi cuenta' : preview ? 'Crear cuenta y aceptar' : 'Continuar al paso 2'}</button>
    </form>}
    {preview && <p>{existingInvite ? `${preview.username} · ${preview.accessType ? accessLabels[preview.accessType] : ''}` : '¿Ya tienes cuenta?'} <Link to="/">Inicia sesión para aceptar</Link></p>}
  </div></main>;
}
