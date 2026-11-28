import { useRef, useState } from 'react';
import type { PageProps, SupervisionAccess, User } from './types';
import { AdminDetails } from './AdminRecord';
import { accountResponsibilities } from './account-responsibilities';
import { ConfirmDialog, ErrorBox, Link } from './ui';

export type AccountAction = { kind: 'revoke'; person: User; access: SupervisionAccess }
  | { kind: 'state'; person: User; state: 'ACTIVE' | 'SUSPENDED' | 'DELETED' };

export default function AdminAccountDialog(p: PageProps & { action: AccountAction; close: () => void }) {
  const { action } = p;
  const [reason, setReason] = useState(''), [review, setReview] = useState(false), [error, setError] = useState<unknown>();
  const [saving, setSaving] = useState(false), submitting = useRef(false);
  const busy = p.busy || saving, revoke = action.kind === 'revoke';
  const activating = action.kind === 'state' && action.state === 'ACTIVE';
  const suspending = action.kind === 'state' && action.state === 'SUSPENDED';
  const verb = revoke ? 'Retirar acceso a reportes' : activating ? 'Reactivar cuenta' : suspending ? 'Suspender cuenta' : 'Dar de baja';
  const responsibilities = !revoke && !activating ? accountResponsibilities(p.data, action.person.id) : [];
  const consequence = revoke
    ? 'Se retirará su acceso a los reportes de Defensa Civil y se cerrarán sus sesiones. Conservará su cuenta y sus otros accesos vigentes.'
    : activating ? 'Podrá iniciar sesión de nuevo con sus accesos vigentes.'
    : 'No podrá iniciar sesión con ninguno de sus accesos. Se cerrarán sus sesiones y se conservarán sus registros e historial.';

  async function confirm() {
    if (submitting.current || busy || !reason.trim()) return;
    if (revoke && !review) { setReview(true); return; }
    submitting.current = true; setSaving(true); setError(undefined);
    try {
      if (action.kind === 'revoke') await p.command('REVOKE_SUPERVISION_ACCESS', { id: action.access.id, version: action.access.version, reason: reason.trim() });
      else await p.command('SET_ACCOUNT_STATE', { id: action.person.id, version: action.person.accountVersion, state: action.state, reason: reason.trim() });
      p.close();
    } catch (error) { setError(error); }
    finally { submitting.current = false; setSaving(false); }
  }

  if (responsibilities.length) return <AdminDetails title={suspending ? 'Antes de suspender esta cuenta' : 'Antes de dar de baja esta cuenta'} close={p.close}>
    <p><strong>{action.person.name}</strong> tiene responsabilidades activas. Primero cambia a la persona responsable en cada organización.</p>
    <ul className="account-responsibilities">{responsibilities.map(item => <li key={item.key}><div><strong>{item.name}</strong><small>{item.role}</small></div><Link className="btn secondary" to={item.to}>Revisar organización</Link></li>)}</ul>
    <p className="field-hint">La cuenta sigue activa. Cuando termines los cambios, vuelve a Usuarios para {suspending ? 'suspenderla' : 'darla de baja'}.</p>
    <div className="form-actions"><button type="button" className="btn secondary" onClick={p.close}>Volver a usuarios</button></div>
  </AdminDetails>;

  return <ConfirmDialog key={review ? 'review' : 'reason'} title={review ? '¿Retirar este acceso?' : verb} label={revoke && !review ? 'Continuar' : review ? 'Sí, retirar acceso' : verb}
    cancelLabel="Cancelar" busy={busy} danger={(!revoke || review) && !activating} confirmDisabled={!reason.trim() || Boolean(error)} onClose={p.close} onConfirm={() => void confirm()}>
    <p className="account-dialog-person"><strong>{action.person.name}</strong>{action.kind === 'revoke' && <span>Defensa Civil · acceso a reportes</span>}</p>
    {review ? <div className="account-reason-review"><strong>Motivo</strong><p>{reason.trim()}</p><button type="button" className="btn text" disabled={busy} onClick={() => { setReview(false); setError(undefined); }}>Editar motivo</button></div>
      : <label>Motivo<textarea autoFocus required maxLength={2000} value={reason} disabled={busy} onChange={event => { setReason(event.target.value); setError(undefined); }}/></label>}
    <p className="account-consequence">{consequence}</p>
    <ErrorBox error={error}/>{Boolean(error) && <p className="field-hint">El cambio no se confirmó. Cierra este aviso y revisa el estado actual de la cuenta antes de volver a intentarlo.</p>}
  </ConfirmDialog>;
}
