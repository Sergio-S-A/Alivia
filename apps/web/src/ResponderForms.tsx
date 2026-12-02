import { sameOrganizationProfile } from '@alivia/contracts/organization-profile.mjs';
import './community.css';
import { useState, type ReactNode } from 'react';
import { QrCode, X } from 'lucide-react';
import type { Brigade, BrigadePermission, PageProps, ResponderInvitation } from './types';
import { DetailDialog, ErrorBox, FieldError, date } from './ui';
import { isRootAdmin, UsernameField } from './IdentityFields';
import { useDraft } from './useDraft';
import TerritorySelector from './TerritorySelector';
import { administrativePayload, emptyAdministrativeArea } from './administrative-cache';
import { brigadePermissionLabels } from './responder-permissions';
import { brigadeRolePresets, RolePresetSelector } from './team-roles';
import { InvitationShareCard } from './InvitationShareCard';
import { ListPagination } from './ListPagination';

export function ResponderEditor({
  title,
  busy,
  close,
  children,
}: {
  title: string;
  busy: boolean;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <DetailDialog className="form-dialog" label={title} busy={busy} onClose={close}>
      <div className="dialog-title">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Cerrar editor"
          disabled={busy}
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </DetailDialog>
  );
}
export function BrigadePermissionFields({
  value,
  change,
  allowed,
}: {
  value: BrigadePermission[];
  change: (next: BrigadePermission[]) => void;
  allowed: BrigadePermission[];
}) {
  return (
    <RolePresetSelector
      value={value}
      onChange={change}
      allowed={allowed}
      presets={brigadeRolePresets}
      labels={brigadePermissionLabels}
    />
  );
}
export function BrigadeFields({
  initial,
  draftKey,
  busy,
  label,
  save,
  cancel,
  piuraOnly = false,
}: {
  initial?: Partial<Brigade>;
  draftKey: string;
  busy: boolean;
  label: string;
  save: (body: unknown) => Promise<unknown>;
  cancel?: () => void;
  piuraOnly?: boolean;
}) {
  const editing = initial?.version !== undefined;
  const requiresTerritory = piuraOnly || editing;
  const [draft, setDraft, clear, warning, draftState] = useDraft(draftKey, {
    name: initial?.name ?? '',
    zone: initial?.zone ?? '',
    contact: initial?.contact ?? '',
    territory: requiresTerritory || Boolean(initial?.administrativeArea),
    administrativeArea: initial?.administrativeArea ?? emptyAdministrativeArea,
  });
  const usesTerritory = requiresTerritory || draft.territory;
  const changed = !sameOrganizationProfile(initial, {
    ...draft,
    administrativeArea: usesTerritory ? draft.administrativeArea : undefined,
  });
  const [error, setError] = useState<unknown>();
  return (
    <form
      className="community-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || (editing && !changed)) return;
        setError(null);
        try {
          await save({
            name: draft.name,
            zone: draft.zone,
            contact: draft.contact,
            ...(usesTerritory
              ? { administrativeArea: administrativePayload(draft.administrativeArea) }
              : {}),
            ...(initial?.version !== undefined ? { version: initial.version } : {}),
          });
          clear();
        } catch (error) {
          setError(error);
        }
      }}
    >
      <ErrorBox error={error} />
      {warning && <p role="status">{warning}</p>}
      <label>
        Nombre de la brigada
        <input
          autoFocus={Boolean(cancel)}
          required
          pattern=".*\S.*"
          maxLength={180}
          placeholder="Ej. Brigada Logística Piura Sur"
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
        <FieldError error={error} field="name" />
      </label>
      <label>
        Zona donde operan{usesTerritory ? ' (opcional)' : ''}
        <input
          required={!usesTerritory}
          pattern={usesTerritory ? undefined : '.*\\S.*'}
          maxLength={200}
          placeholder="Ej. Castilla, Piura y Catacaos"
          value={draft.zone}
          onChange={(event) => setDraft({ ...draft, zone: event.target.value })}
        />
        <FieldError error={error} field="zone" />
      </label>
      <label>
        Teléfono o correo de contacto
        <input
          required
          maxLength={254}
          placeholder="Ej. 987 654 321"
          value={draft.contact}
          onChange={(event) => setDraft({ ...draft, contact: event.target.value })}
        />
        <FieldError error={error} field="contact" />
      </label>
      {!requiresTerritory && (
        <label className="check">
          <input
            type="checkbox"
            checked={draft.territory}
            onChange={(event) => setDraft({ ...draft, territory: event.target.checked })}
          />
          Indicar departamento, provincia y distrito (opcional)
        </label>
      )}
      {usesTerritory && (
        <TerritorySelector
          piuraOnly={requiresTerritory}
          value={draft.administrativeArea}
          change={(administrativeArea) => setDraft({ ...draft, administrativeArea })}
          error={error}
        />
      )}
      <div className="form-actions">
        {cancel && (
          <button
            type="button"
            className="btn secondary"
            disabled={busy}
            onClick={() => {
              draftState.discard();
              cancel();
            }}
          >
            Cancelar
          </button>
        )}
        <button className="btn primary" disabled={busy || (editing && !changed)}>
          {busy ? 'Guardando…' : label}
        </button>
      </div>
    </form>
  );
}
const inviteCommands: Record<ResponderInvitation['kind'], string> = {
  BRIGADE: 'INVITE_BRIGADE',
  BRIGADE_MEMBER: 'INVITE_BRIGADE_MEMBER',
  BRIGADE_RESPONSIBLE: 'INVITE_BRIGADE_RESPONSIBLE',
};
export function ResponderInviteForm(
  p: PageProps & { kind: ResponderInvitation['kind']; brigadeId?: string },
) {
  const [recipient, setRecipient] = useState(''),
    [permissions, setPermissions] = useState<BrigadePermission[]>([]),
    [reason, setReason] = useState(''),
    [link, setLink] = useState(''),
    [error, setError] = useState<unknown>();
  return (
    <div className="invite-form">
      <ErrorBox error={error} />
      {!link ? (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (p.busy) return;
            setError(null);
            try {
              const result = await p.command(inviteCommands[p.kind], {
                ...(p.data.identityAccessVersion ? { username: recipient } : { email: recipient }),
                ...(p.kind === 'BRIGADE_MEMBER'
                  ? { permissions }
                  : p.kind === 'BRIGADE_RESPONSIBLE'
                    ? { brigadeId: p.brigadeId, reason }
                    : {}),
              });
              setLink(`${window.location.origin}/invitacion#${result.invitationToken}`);
              setRecipient('');
            } catch (error) {
              setError(error);
            }
          }}
        >
          {p.data.identityAccessVersion ? (
            <UsernameField
              label="Usuario de acceso Brigada"
              value={recipient}
              change={setRecipient}
              error={error}
            />
          ) : (
            <label>
              Correo personal
              <input
                type="email"
                required
                maxLength={254}
                value={recipient}
                onChange={(event) => setRecipient(event.target.value)}
              />
            </label>
          )}
          {p.kind === 'BRIGADE_MEMBER' && (
            <BrigadePermissionFields
              value={permissions}
              change={setPermissions}
              allowed={p.data.user.brigadePermissions ?? []}
            />
          )}
          {p.kind === 'BRIGADE_RESPONSIBLE' && (
            <label>
              Motivo del relevo
              <textarea
                required
                maxLength={2000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          )}
          <button className="btn primary" disabled={p.busy}>
            {p.busy ? 'Generando enlace…' : 'Generar enlace y QR'}
          </button>
        </form>
      ) : (
        <InvitationShareCard link={link} onCreateAnother={() => setLink('')} />
      )}
    </div>
  );
}
export function ResponderInvitations(p: PageProps & { history?: boolean }) {
  const [error, setError] = useState<unknown>(),
    [openQrId, setOpenQrId] = useState<string | null>(null),
    [page, setPage] = useState(1);
  const pageSize = 10;
  const rows =
    p.data.responderInvitations
      ?.filter(
        (i) => p.history || (!i.acceptedAt && !i.revokedAt && Date.parse(i.expiresAt) > Date.now()),
      )
      .slice()
      .reverse() ?? [];
  const safePage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visibleRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return (
    <>
      <ErrorBox error={error} />
      {!rows.length && (
        <p className="empty-inline">No hay invitaciones{p.history ? '' : ' pendientes'}.</p>
      )}
      {visibleRows.map((invite) => {
        const pending =
          !invite.acceptedAt && !invite.revokedAt && Date.parse(invite.expiresAt) > Date.now();
        const qrOpen = pending && openQrId === invite.id && Boolean(invite.shareToken);
        return (
          <article
            className={`compact-record compact-record-expandable${qrOpen ? ' is-expanded' : ''}`}
            key={invite.id}
          >
            <div className="compact-record-row">
              <div>
                <strong>{invite.username ?? invite.email}</strong>
                {invite.kind === 'BRIGADE_RESPONSIBLE' && <small>Cambio de responsable</small>}
                <small>
                  {pending ? 'Vence' : 'Vencimiento'}: {date(invite.expiresAt)}
                </small>
              </div>
              <div className="record-actions">
                <span
                  className={`badge ${invite.acceptedAt ? 'green' : pending ? 'amber' : 'neutral'}`}
                >
                  {invite.acceptedAt
                    ? 'Aceptada'
                    : invite.revokedAt
                      ? 'Cancelada'
                      : pending
                        ? 'Por aceptar'
                        : 'Vencida'}
                </span>
                {pending && invite.shareToken && (
                  <button
                    type="button"
                    className="btn secondary"
                    aria-expanded={qrOpen}
                    onClick={() => setOpenQrId(qrOpen ? null : invite.id)}
                  >
                    <QrCode size={16} aria-hidden="true" />
                    {qrOpen ? 'Ocultar QR' : 'Ver QR'}
                  </button>
                )}
                {pending &&
                  (p.data.user.role !== 'ADMIN' ||
                    isRootAdmin(p.data.user) ||
                    Boolean(invite.shareToken)) && (
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={p.busy}
                      onClick={() =>
                        p
                          .command('REVOKE_RESPONDER_INVITATION', { id: invite.id })
                          .then(() => {
                            if (openQrId === invite.id) setOpenQrId(null);
                          })
                          .catch(setError)
                      }
                    >
                      Cancelar invitación
                    </button>
                  )}
              </div>
            </div>
            {qrOpen && invite.shareToken && (
              <div className="invitation-row-qr">
                <InvitationShareCard
                  compact
                  heading="Código QR y enlace vigente"
                  description={`Vence ${date(invite.expiresAt)} · Escanea el QR o copia el enlace.`}
                  link={`${origin}/invitacion#${invite.shareToken}`}
                />
              </div>
            )}
          </article>
        );
      })}
      <ListPagination
        page={safePage}
        totalItems={rows.length}
        pageSize={pageSize}
        onPageChange={setPage}
        itemLabel="invitaciones"
      />
    </>
  );
}
