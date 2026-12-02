import { useRef, useState } from 'react';
import type { PageProps, User } from './types';
import { AdminDetails } from './AdminRecord';
import { accountResponsibilities } from './account-responsibilities';
import { ConfirmDialog, ErrorBox, Link } from './ui';

export type AccountAction = {
  kind: 'state';
  person: User;
  state: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
};

export default function AdminAccountDialog(
  p: PageProps & { action: AccountAction; close: () => void },
) {
  const { action } = p;
  const [reason, setReason] = useState(''),
    [error, setError] = useState<unknown>();
  const [saving, setSaving] = useState(false),
    submitting = useRef(false);
  const busy = p.busy || saving;
  const activating = action.state === 'ACTIVE';
  const suspending = action.state === 'SUSPENDED';
  const verb = activating ? 'Reactivar cuenta' : suspending ? 'Suspender cuenta' : 'Dar de baja';
  const responsibilities = !activating ? accountResponsibilities(p.data, action.person.id) : [];
  const consequence = activating
    ? 'Podrá iniciar sesión de nuevo con sus accesos vigentes.'
    : 'No podrá iniciar sesión con ninguno de sus accesos. Se cerrarán sus sesiones y se conservarán sus registros e historial.';

  async function confirm() {
    if (submitting.current || busy || !reason.trim()) return;
    submitting.current = true;
    setSaving(true);
    setError(undefined);
    try {
      await p.command('SET_ACCOUNT_STATE', {
        id: action.person.id,
        version: action.person.accountVersion,
        state: action.state,
        reason: reason.trim(),
      });
      p.close();
    } catch (error) {
      setError(error);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  if (responsibilities.length)
    return (
      <AdminDetails
        title={suspending ? 'Antes de suspender esta cuenta' : 'Antes de dar de baja esta cuenta'}
        close={p.close}
      >
        <p>
          <strong>{action.person.name}</strong> tiene responsabilidades activas. Primero cambia a la
          persona responsable en cada organización.
        </p>
        <ul className="account-responsibilities">
          {responsibilities.map((item) => (
            <li key={item.key}>
              <div>
                <strong>{item.name}</strong>
                <small>{item.role}</small>
              </div>
              <Link className="btn secondary" to={item.to}>
                Revisar organización
              </Link>
            </li>
          ))}
        </ul>
        <p className="field-hint">
          La cuenta sigue activa. Cuando termines los cambios, vuelve a Usuarios para{' '}
          {suspending ? 'suspenderla' : 'darla de baja'}.
        </p>
        <div className="form-actions">
          <button type="button" className="btn secondary" onClick={p.close}>
            Volver a usuarios
          </button>
        </div>
      </AdminDetails>
    );

  return (
    <ConfirmDialog
      title={verb}
      label={verb}
      cancelLabel="Cancelar"
      busy={busy}
      danger={!activating}
      confirmDisabled={!reason.trim() || Boolean(error)}
      onClose={p.close}
      onConfirm={() => void confirm()}
    >
      <p className="account-dialog-person">
        <strong>{action.person.name}</strong>
      </p>
      <label>
        Motivo
        <textarea
          autoFocus
          required
          maxLength={2000}
          value={reason}
          disabled={busy}
          onChange={(event) => {
            setReason(event.target.value);
            setError(undefined);
          }}
        />
      </label>
      <p className="account-consequence">{consequence}</p>
      <ErrorBox error={error} />
      {Boolean(error) && (
        <p className="field-hint">
          El cambio no se confirmó. Cierra este aviso y revisa el estado actual de la cuenta antes
          de volver a intentarlo.
        </p>
      )}
    </ConfirmDialog>
  );
}
