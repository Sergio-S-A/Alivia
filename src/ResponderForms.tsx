import { sameOrganizationProfile } from '../shared/organization-profile.mjs';
import './community.css';
import { useRef, useState, type ReactNode } from 'react';
import { Check, Copy, X } from 'lucide-react';
import type { Brigade, BrigadePermission, PageProps, ResponderInvitation } from './types';
import { DetailDialog, ErrorBox, FieldError, date } from './ui';
import { UsernameField } from './IdentityFields';
import { useDraft } from './useDraft';
import TerritorySelector from './TerritorySelector';
import { administrativePayload, emptyAdministrativeArea } from './administrative-cache';
import { brigadePermissionLabels } from './responder-permissions';

export function ResponderEditor({ title, busy, close, children }: { title: string; busy: boolean; close: () => void; children: ReactNode }) {
  return <DetailDialog className="form-dialog" label={title} busy={busy} onClose={close}><div className="dialog-title"><h2>{title}</h2><button type="button" className="icon-btn" aria-label="Cerrar editor" disabled={busy} onClick={close}><X size={20}/></button></div>{children}</DetailDialog>;
}
export function BrigadePermissionFields({ value, change, allowed }: { value: BrigadePermission[]; change: (next: BrigadePermission[]) => void; allowed: BrigadePermission[] }) {
  return <fieldset className="permission-fields"><legend>Permisos</legend><p className="field-hint">Consultar los traslados de la brigada siempre está incluido.</p>{allowed.map(permission => <label className="check" key={permission}><input type="checkbox" checked={value.includes(permission)} onChange={event => change(event.target.checked ? [...value, permission] : value.filter(p => p !== permission))}/>{brigadePermissionLabels[permission]}</label>)}</fieldset>;
}
export function BrigadeFields({ initial, draftKey, busy, label, save, cancel }: { initial?: Partial<Brigade>; draftKey: string; busy: boolean; label: string; save: (body: unknown) => Promise<unknown>; cancel?: () => void }) {
  const [draft, setDraft, clear, warning, draftState] = useDraft(draftKey, { name: initial?.name ?? '', zone: initial?.zone ?? '', contact: initial?.contact ?? '', territory: Boolean(initial?.administrativeArea), administrativeArea: initial?.administrativeArea ?? emptyAdministrativeArea });
  const editing = initial?.version !== undefined;
  const changed = !sameOrganizationProfile(initial, { ...draft, administrativeArea: draft.territory ? draft.administrativeArea : undefined });
  const [error, setError] = useState<unknown>();
  return <form className="community-form" onSubmit={async event => {
    event.preventDefault(); if (busy || editing && !changed) return; setError(null);
    try { await save({ name: draft.name, zone: draft.zone, contact: draft.contact, ...(draft.territory ? { administrativeArea: administrativePayload(draft.administrativeArea) } : {}), ...(initial?.version !== undefined ? { version: initial.version } : {}) }); clear(); } catch (error) { setError(error); }
  }}><ErrorBox error={error}/>{warning && <p role="status">{warning}</p>}
    <label>Nombre de la brigada<input autoFocus={Boolean(cancel)} required pattern=".*\S.*" maxLength={180} placeholder="Ej. Brigada Logística Piura Sur" value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })}/><FieldError error={error} field="name"/></label>
    <label>Zona donde operan{draft.territory ? ' (opcional)' : ''}<input required={!draft.territory} pattern={draft.territory ? undefined : '.*\\S.*'} maxLength={200} placeholder="Ej. Castilla, Piura y Catacaos" value={draft.zone} onChange={event => setDraft({ ...draft, zone: event.target.value })}/><FieldError error={error} field="zone"/></label>
    <label>Teléfono o correo de contacto<input required maxLength={254} placeholder="Ej. 987 654 321" value={draft.contact} onChange={event => setDraft({ ...draft, contact: event.target.value })}/><FieldError error={error} field="contact"/></label>
    <label className="check"><input type="checkbox" checked={draft.territory} onChange={event => setDraft({ ...draft, territory: event.target.checked })}/>Indicar departamento, provincia y distrito (opcional)</label>
    {draft.territory && <TerritorySelector value={draft.administrativeArea} change={administrativeArea => setDraft({ ...draft, administrativeArea })} error={error}/>}
    <div className="form-actions">{cancel && <button type="button" className="btn secondary" disabled={busy} onClick={() => { draftState.discard(); cancel(); }}>Cancelar</button>}<button className="btn primary" disabled={busy || editing && !changed}>{busy ? 'Guardando…' : label}</button></div>
  </form>;
}
const inviteCommands: Record<ResponderInvitation['kind'], string> = { BRIGADE: 'INVITE_BRIGADE', BRIGADE_MEMBER: 'INVITE_BRIGADE_MEMBER', BRIGADE_RESPONSIBLE: 'INVITE_BRIGADE_RESPONSIBLE', SUPERVISOR: 'INVITE_SUPERVISOR' };
export function ResponderInviteForm(p: PageProps & { kind: ResponderInvitation['kind']; brigadeId?: string }) {
  const [recipient, setRecipient] = useState(''), [permissions, setPermissions] = useState<BrigadePermission[]>([]), [reason, setReason] = useState(''), [link, setLink] = useState(''), [copied, setCopied] = useState(false), [error, setError] = useState<unknown>();
  const linkRef = useRef<HTMLInputElement>(null);
  return <div className="invite-form"><ErrorBox error={error}/>{!link ? <form onSubmit={async event => {
    event.preventDefault(); if (p.busy) return; setError(null);
    try {
      const result = await p.command(inviteCommands[p.kind], { ...(p.data.identityAccessVersion ? { username: recipient } : { email: recipient }), ...(p.kind === 'BRIGADE_MEMBER' ? { permissions } : p.kind === 'BRIGADE_RESPONSIBLE' ? { brigadeId: p.brigadeId, reason } : {}) });
      setLink(`${window.location.origin}/invitacion#${result.invitationToken}`); setRecipient(''); setCopied(false); requestAnimationFrame(() => linkRef.current?.focus());
    } catch (error) { setError(error); }
  }}>{p.data.identityAccessVersion ? <UsernameField label={p.kind === 'SUPERVISOR' ? 'Usuario de acceso Defensa Civil' : 'Usuario de acceso Brigada'} value={recipient} change={setRecipient} error={error}/> : <label>Correo personal<input type="email" required maxLength={254} value={recipient} onChange={event => setRecipient(event.target.value)}/></label>}
    {p.kind === 'BRIGADE_MEMBER' && <BrigadePermissionFields value={permissions} change={setPermissions} allowed={p.data.user.brigadePermissions ?? []}/>}
    {p.kind === 'BRIGADE_RESPONSIBLE' && <label>Motivo del relevo<textarea required maxLength={2000} value={reason} onChange={event => setReason(event.target.value)}/></label>}
    <button className="btn primary" disabled={p.busy}>{p.busy ? 'Generando enlace…' : 'Generar enlace de invitación'}</button>
  </form> : <div className="invitation-result" role="status"><strong>Invitación lista para compartir</strong><p>Copia y comparte el enlace. Vence en 72 horas.</p><label>Enlace de invitación<input ref={linkRef} readOnly value={link} onFocus={event => event.target.select()}/></label><button type="button" className="btn secondary" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { linkRef.current?.focus(); linkRef.current?.select(); } }}>{copied ? <Check size={17}/> : <Copy size={17}/>} {copied ? 'Copiado' : 'Copiar enlace'}</button><button className="btn text" type="button" onClick={() => setLink('')}>Crear otra invitación</button></div>}</div>;
}
export function ResponderInvitations(p: PageProps & { supervisor?: boolean; history?: boolean }) {
  const [error, setError] = useState<unknown>();
  const rows = p.data.responderInvitations?.filter(i => (i.kind === 'SUPERVISOR') === Boolean(p.supervisor) && (p.history || !i.acceptedAt && !i.revokedAt && Date.parse(i.expiresAt) > Date.now())).slice().reverse() ?? [];
  return <><ErrorBox error={error}/>{!rows.length && <p className="empty-inline">No hay invitaciones{p.history ? '' : ' pendientes'}.</p>}{rows.map(invite => {
    const pending = !invite.acceptedAt && !invite.revokedAt && Date.parse(invite.expiresAt) > Date.now();
    return <article className="compact-record" key={invite.id}><div><strong>{invite.username ?? invite.email}</strong>{invite.kind === 'BRIGADE_RESPONSIBLE' && <small>Cambio de responsable</small>}<small>Vencimiento: {date(invite.expiresAt)}</small></div><div className="record-actions"><span className={`badge ${invite.acceptedAt ? 'green' : pending ? 'amber' : 'neutral'}`}>{invite.acceptedAt ? 'Aceptada' : invite.revokedAt ? 'Cancelada' : pending ? 'Por aceptar' : 'Vencida'}</span>{pending && <button className="btn secondary" disabled={p.busy} onClick={() => p.command('REVOKE_RESPONDER_INVITATION', { id: invite.id }).catch(setError)}>Cancelar invitación</button>}</div></article>;
  })}</>;
}
