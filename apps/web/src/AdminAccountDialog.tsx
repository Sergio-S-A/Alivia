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
    [deactivateOrgs, setDeactivateOrgs] = useState(false),
    [error, setError] = useState<unknown>();
  const [saving, setSaving] = useState(false),
    submitting = useRef(false);
  const busy = p.busy || saving;
  const activating = action.state === 'ACTIVE';
  const suspending = action.state === 'SUSPENDED';
  const deleting = action.state === 'DELETED';
  const verb = activating ? 'Reactivar cuenta' : suspending ? 'Suspender cuenta' : 'Dar de baja';
  const responsibilities = !activating ? accountResponsibilities(p.data, action.person.id) : [];
  const totalOtherMembers = responsibilities.reduce((sum, item) => sum + item.otherMembers, 0);
  const consequence = activating
    ? 'Podrá iniciar sesión de nuevo con sus accesos vigentes. Si sus organizaciones fueron desactivadas, deberán habilitarse por separado.'
    : 'No podrá iniciar sesión con ninguno de sus accesos. Se cerrarán sus sesiones y se conservarán su usuario, registros e historial.';

  async function confirm(withOrgs = false) {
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
        ...(withOrgs ? { deactivateOwnedOrganizations: true } : {}),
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
        busy={busy}
        close={p.close}
      >
        <p>
          <strong>{action.person.name}</strong> tiene responsabilidades activas. Si la organización
          seguirá operando, cambia primero a la persona responsable.
        </p>
        <ul className="account-responsibilities">
          {responsibilities.map((item) => (
            <li key={item.key}>
              <div>
                <strong>{item.name}</strong>
                <small>
                  {item.role} ·{' '}
                  {item.otherMembers === 0
                    ? 'Única persona activa'
                    : `+${item.otherMembers} ${item.otherMembers === 1 ? 'integrante activo' : 'integrantes activos'}`}
                </small>
              </div>
              <Link className="btn secondary" to={item.to}>
                Revisar organización
              </Link>
            </li>
          ))}
        </ul>
        {deleting ? (
          <div className="account-deactivate-orgs">
            <label className="check">
              <input
                type="checkbox"
                checked={deactivateOrgs}
                disabled={busy}
                onChange={(event) => {
                  setDeactivateOrgs(event.target.checked);
                  setError(undefined);
                }}
              />
              <span>
                {responsibilities.length === 1
                  ? 'Desactivar también esta organización y dar de baja la cuenta'
                  : 'Desactivar también estas organizaciones y dar de baja la cuenta'}
              </span>
            </label>
            <p className="field-hint">
              Úsalo si el registro fue un error o dejará de operar. Es una baja lógica reversible:
              conserva todo el historial y solo procede si no hay aportes ni traslados pendientes.
              {totalOtherMembers > 0 &&
                ` Aviso: hay ${totalOtherMembers} ${totalOtherMembers === 1 ? 'integrante adicional que perderá' : 'integrantes adicionales que perderán'} acceso a esa organización mientras esté desactivada.`}
            </p>
            {deactivateOrgs && (
              <>
                <label>
                  Motivo de la baja
                  <textarea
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
                <ErrorBox error={error} />
                <div className="form-actions">
                  <button type="button" className="btn secondary" disabled={busy} onClick={p.close}>
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    disabled={busy || !reason.trim()}
                    onClick={() => void confirm(true)}
                  >
                    {busy ? 'Procesando…' : 'Dar de baja y desactivar'}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <p className="field-hint">
            También puedes desactivar la organización desde su sección si ya no operará. Cuando
            termines, vuelve a Usuarios para suspender esta cuenta.
          </p>
        )}
        {(!deleting || !deactivateOrgs) && (
          <div className="form-actions">
            <button type="button" className="btn secondary" disabled={busy} onClick={p.close}>
              Volver a usuarios
            </button>
          </div>
        )}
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
