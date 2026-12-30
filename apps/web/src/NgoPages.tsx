import { sameOrganizationProfile } from '@alivia/contracts/organization-profile.mjs';
import AdminAccessNavigation from './AdminAccessNavigation';
import { AdminDetails, AdminRecord } from './AdminRecord';
import { useWorkspaceFilter } from './WorkspaceControls';
import { AdminDepartmentFilter } from './RegionScopeBar';
import { departmentLabel } from './peru-departments';
import './community.css';
import './ngo.css';
import { lazy, Suspense, useRef, useState } from 'react';
import { Plus, QrCode, X } from 'lucide-react';
import type {
  NGO,
  NgoAdmission,
  NgoMembership,
  NgoPermission,
  PageProps,
  Warehouse,
} from './types';
import {
  Alert,
  Badge,
  ConfirmDialog,
  DetailDialog,
  Empty,
  ErrorBox,
  FieldError,
  Header,
  Link,
  Meta,
  Panel,
  date,
  formatPlace,
  navigate,
  prefixes,
  tabKeys,
} from './ui';
import { PlaceFields, DeclaredPoint, placePayload, placeValues } from './CommunityForms';
import { useDraft } from './useDraft';
import { canNgo, ngoPermissionLabels } from './ngo-permissions';
import { describeMemberRole, ngoRolePresets, RolePresetSelector } from './team-roles';
import { AccountStatus, isRootAdmin, UsernameField } from './IdentityFields';
import { AddPersonalAccess } from './IdentityPages';
import { CommunityDialog as NgoDialog, CommunityResult as NgoResult } from './CommunityFeedback';
import { InvitationShareCard } from './InvitationShareCard';
import { ListPagination } from './ListPagination';
import TerritorySelector from './TerritorySelector';
import { administrativePayload, emptyAdministrativeArea } from './administrative-cache';
const WarehouseMap = lazy(() => import('./LocationPicker'));
const localNgoCommand =
  (p: PageProps): PageProps['command'] =>
  (type, payload, options) =>
    p.command(type, payload, { ...options, feedback: 'local' });

function Editor({
  title,
  busy,
  close,
  children,
}: {
  title: string;
  busy: boolean;
  close: () => void;
  children: React.ReactNode;
}) {
  return (
    <DetailDialog className="form-dialog" label={title} busy={busy} onClose={close}>
      <div className="dialog-title">
        <h2>{title}</h2>
        <button className="icon-btn" aria-label="Cerrar editor" disabled={busy} onClick={close}>
          <X size={20} />
        </button>
      </div>
      {children}
    </DetailDialog>
  );
}
function NgoFields({
  initial,
  version,
  draftKey,
  busy,
  label,
  save,
  cancel,
}: {
  initial?: Pick<NGO, 'name' | 'zone' | 'contact' | 'administrativeArea'>;
  version?: number;
  draftKey: string;
  busy: boolean;
  label: string;
  save: (body: unknown) => Promise<unknown>;
  cancel?: () => void;
}) {
  const [draft, setDraft, clear, warning, draftState] = useDraft(draftKey, {
    name: initial?.name ?? '',
    zone: initial?.zone ?? '',
    contact: initial?.contact ?? '',
    administrativeArea: initial?.administrativeArea ?? emptyAdministrativeArea,
  });
  const enrolling = version === undefined;
  const changed = !sameOrganizationProfile(initial, draft);
  const [error, setError] = useState<unknown>();
  return (
    <form
      className="community-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || (version !== undefined && !changed)) return;
        setError(null);
        try {
          await save(
            enrolling
              ? {
                  name: draft.name,
                  contact: draft.contact,
                  administrativeArea: administrativePayload(draft.administrativeArea),
                }
              : {
                  name: draft.name,
                  zone: draft.zone,
                  contact: draft.contact,
                  administrativeArea: administrativePayload(draft.administrativeArea),
                  version,
                },
          );
          clear();
        } catch (error) {
          setError(error);
        }
      }}
    >
      <ErrorBox error={error} />
      {warning && <Alert tone="warning">{warning}</Alert>}
      <label>
        Nombre de la ONG
        <input
          autoFocus={Boolean(cancel)}
          required
          pattern=".*\S.*"
          maxLength={180}
          placeholder="Ej. Red Solidaria Regional"
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
        <FieldError error={error} field="name" />
      </label>
      <TerritorySelector
        value={draft.administrativeArea}
        change={(administrativeArea) => setDraft({ ...draft, administrativeArea })}
        error={error}
      />
      {!enrolling && (
        <label>
          Localidad o referencia
          <input
            required
            pattern=".*\S.*"
            maxLength={200}
            placeholder="Ej. Miraflores, Lima o Castilla, Piura"
            value={draft.zone}
            onChange={(event) => setDraft({ ...draft, zone: event.target.value })}
          />
          <FieldError error={error} field="zone" />
        </label>
      )}
      <label>
        Teléfono o correo de contacto
        <input
          required
          pattern=".*\S.*"
          maxLength={254}
          placeholder="Ej. 987 654 321 o contacto@ong.pe"
          value={draft.contact}
          onChange={(event) => setDraft({ ...draft, contact: event.target.value })}
        />
        <FieldError error={error} field="contact" />
      </label>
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
        <button className="btn primary" disabled={busy || (version !== undefined && !changed)}>
          {busy ? 'Guardando…' : label}
        </button>
      </div>
    </form>
  );
}
export function NgoAdmissionPage(p: PageProps) {
  const [switchError, setSwitchError] = useState<unknown>();
  if (p.data.identityAccessVersion && !p.data.loginAccesses?.some((a) => a.accessType === 'ONG'))
    return <AddPersonalAccess {...p} accessType="ONG" />;
  const pending = p.data.ngoAdmissions?.find((a) => ['PENDING', 'INVITED'].includes(a.state)),
    last = p.data.ngoAdmissions?.at(-1);
  const canReturn = p.data.user.role !== 'PENDING';
  const homePath = canReturn ? `${prefixes[p.data.user.role]}/dashboard` : '/cuenta/dashboard';
  const approvedNgo =
    p.data.user.role !== 'ONG' && pending?.state !== 'INVITED' && pending?.state !== 'PENDING'
      ? p.data.ngoMemberships
          ?.filter((m) => p.data.ngos.find((n) => n.id === m.ngoId)?.active !== false)
          .at(-1)
      : undefined;
  return (
    <div className="focused-form-shell">
      {pending?.state !== 'PENDING' && !approvedNgo && (
        <ol className="onboarding-steps onboarding-steps-inline" aria-label="Progreso de registro">
          <li className="is-done">
            <span>✓</span>
            <strong>Cuenta creada</strong>
          </li>
          <li className="is-current">
            <span>2</span>
            <strong>Datos de tu ONG</strong>
          </li>
        </ol>
      )}
      <Header
        title={approvedNgo ? 'Acceso de ONG' : 'Registrar mi ONG'}
        back={canReturn ? homePath : undefined}
        description={
          pending?.state === 'PENDING' || approvedNgo
            ? undefined
            : 'Selecciona el departamento y distrito donde opera tu organización.'
        }
      />
      {approvedNgo ? (
        <Panel title="Acceso de ONG aprobado" className="role-approved-card">
          <ErrorBox error={switchError} />
          <Badge state="APROBADA" />
          <p>
            <strong>{approvedNgo.ngoName ?? 'Tu ONG'}</strong> ya está activa en tu cuenta.
          </p>
          <div className="form-actions">
            {canReturn && (
              <Link className="btn secondary" to={homePath}>
                Volver al inicio
              </Link>
            )}
            <button
              type="button"
              className="btn primary"
              disabled={p.busy}
              onClick={() => {
                setSwitchError(null);
                void p.command('SWITCH_NGO', { ngoId: approvedNgo.ngoId }).catch(setSwitchError);
              }}
            >
              Entrar a mi ONG
            </button>
          </div>
        </Panel>
      ) : pending?.state === 'PENDING' ? (
        <Panel title="Solicitud enviada · en revisión" className="admission-status">
          <p>
            <strong>{pending.profile?.name}</strong>
          </p>
          <p>
            Tu solicitud fue recibida. Te habilitaremos el acceso en cuanto el equipo la verifique.
          </p>
          <Meta
            items={[
              ['Ciudad o distrito', pending.profile?.zone],
              ['Registro', date(pending.createdAt)],
            ]}
          />
          {canReturn && (
            <div className="form-actions">
              <Link className="btn secondary" to={homePath}>
                Volver al inicio
              </Link>
            </div>
          )}
        </Panel>
      ) : (
        <Panel>
          {last?.state === 'REJECTED' && (
            <Alert tone="warning">Registro rechazado: {last.reason}</Alert>
          )}
          <NgoFields
            initial={last?.state === 'REJECTED' ? last.profile : undefined}
            draftKey={`${p.data.user.id}:ngo-admission`}
            busy={p.busy}
            label={
              pending?.state === 'INVITED' ? 'Completar registro y entrar' : 'Enviar solicitud'
            }
            cancel={canReturn ? () => navigate(homePath) : undefined}
            save={(body) => p.command('SUBMIT_NGO', body)}
          />
        </Panel>
      )}
    </div>
  );
}
export function NgoProfile(p: PageProps & { embedded?: boolean }) {
  const ngo = p.data.ngos.find((n) => n.id === p.data.user.entityId);
  const [editing, setEditing] = useState<NGO | null>(null),
    [message, setMessage] = useState('');
  const editButton = useRef<HTMLButtonElement>(null);
  const cancelEdit = () => {
    setEditing(null);
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
  };
  if (!ngo) return <Empty title="ONG no disponible" />;
  const canEdit = p.data.user.ngoRole === 'RESPONSIBLE';
  const editAction = canEdit && (
    <button
      ref={editButton}
      className="btn secondary"
      disabled={p.busy}
      onClick={() => {
        setMessage('');
        setEditing(structuredClone({ ...ngo, version: ngo.version ?? 1 }));
      }}
    >
      Editar datos
    </button>
  );
  const editor = editing && canEdit && (
    <>
      {(ngo.version ?? 1) !== editing.version && (
        <Alert tone="warning">
          Los datos cambiaron durante la edición. Tu borrador se conserva.
        </Alert>
      )}
      <NgoFields
        initial={editing}
        version={editing.version ?? 1}
        draftKey={`${p.data.user.id}:ngo-profile:${editing.id}:${editing.version ?? 1}`}
        busy={p.busy}
        label="Guardar cambios"
        cancel={cancelEdit}
        save={async (body) => {
          if (editing.id !== p.data.user.entityId)
            throw new Error('La ONG de trabajo cambió. Vuelve a abrir la edición.');
          const result = await localNgoCommand(p)('UPDATE_NGO', body);
          setMessage(result.message);
          setEditing(null);
          return result;
        }}
      />
    </>
  );
  return (
    <>
      {!p.embedded && (
        <Header
          title="Datos de la ONG"
          description={ngo.name}
          back="/ong/dashboard"
          action={editAction}
        />
      )}
      {p.embedded && editor ? (
        editor
      ) : (
        <section className="organization-profile">
          <Meta
            items={[
              ['Localidad', formatPlace(ngo.zone) || 'Sin registrar'],
              ['Contacto', ngo.contact ?? 'Sin registrar'],
            ]}
          />
          <NgoResult message={message} />
          {p.embedded && editAction}
        </section>
      )}
      {!p.embedded && editor && (
        <NgoDialog title="Editar datos de la ONG" busy={p.busy} close={cancelEdit}>
          {editor}
        </NgoDialog>
      )}
    </>
  );
}
function NgoPermissionFields({
  value,
  change,
  allowed,
}: {
  value: NgoPermission[];
  change: (value: NgoPermission[]) => void;
  allowed: NgoPermission[];
}) {
  return (
    <RolePresetSelector
      value={value}
      onChange={change}
      allowed={allowed}
      presets={ngoRolePresets}
      labels={ngoPermissionLabels}
    />
  );
}
export function NgoInviteForm(p: PageProps & { member?: boolean }) {
  const [email, setEmail] = useState(''),
    [permissions, setPermissions] = useState<NgoPermission[]>([]),
    [error, setError] = useState<unknown>(),
    [link, setLink] = useState('');
  if (link)
    return (
      <InvitationShareCard
        link={link}
        onCreateAnother={() => {
          setLink('');
          setEmail('');
        }}
      />
    );
  return (
    <form
      className="community-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (p.busy) return;
        try {
          const result = await p.command(p.member ? 'INVITE_NGO_MEMBER' : 'INVITE_NGO', {
            ...(p.data.identityAccessVersion ? { username: email } : { email }),
            ...(p.member ? { permissions } : {}),
          });
          setLink(`${window.location.origin}/invitacion#${result.invitationToken}`);
        } catch (error) {
          setError(error);
        }
      }}
    >
      <ErrorBox error={error} />
      {p.data.identityAccessVersion ? (
        <UsernameField
          label="Usuario de acceso ONG"
          value={email}
          change={setEmail}
          error={error}
        />
      ) : (
        <label>
          Correo personal de la persona invitada
          <input
            type="email"
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <FieldError error={error} field="email" />
        </label>
      )}
      {p.member && (
        <NgoPermissionFields
          value={permissions}
          change={setPermissions}
          allowed={p.data.user.ngoPermissions ?? []}
        />
      )}
      <button className="btn primary" disabled={p.busy}>
        {p.busy ? 'Generando enlace…' : 'Generar enlace y QR'}
      </button>
    </form>
  );
}
function NgoInvitations(p: PageProps & { history?: boolean }) {
  const [error, setError] = useState<unknown>(),
    [message, setMessage] = useState(''),
    [openQrId, setOpenQrId] = useState<string | null>(null),
    [page, setPage] = useState(1);
  const pageSize = 10;
  const rows =
    p.data.ngoInvitations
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
      {p.data.user.role === 'ONG' && <NgoResult message={message} />}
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
                <small>
                  {pending ? 'Vence' : 'Vencimiento'}: {date(invite.expiresAt)}
                </small>
              </div>
              <div className="record-actions">
                <span
                  className={`badge ${invite.acceptedAt ? 'green' : pending ? 'amber' : 'teal'}`}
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
                      onClick={async () => {
                        setError(undefined);
                        try {
                          const result = await p.command('REVOKE_NGO_INVITATION', {
                            id: invite.id,
                          });
                          if (openQrId === invite.id) setOpenQrId(null);
                          setMessage(result.message);
                        } catch (error) {
                          setError(error);
                        }
                      }}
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
export function NgoTeam(p: PageProps) {
  const [dialog, setDialog] = useState<'invite' | 'pending'>();
  const [editor, setEditor] = useState<NgoMembership | null>(null),
    [removed, setRemoved] = useState<NgoMembership | null>(null),
    [permissions, setPermissions] = useState<NgoPermission[]>([]),
    [error, setError] = useState<unknown>();
  const [result, setResult] = useState<{
    id: string;
    message: string;
    removed?: NgoMembership;
    index?: number;
  }>();
  const [page, setPage] = useState(1);
  const pageSize = 10;
  if (!canNgo(p.data, 'members'))
    return (
      <>
        <Header title="Equipo" />
        <Empty title="No tienes permiso para gestionar el equipo" />
      </>
    );
  const members = p.data.ngoTeam?.filter((m) => m.active) ?? [];
  const rows = [...members];
  if (result?.removed && !members.some((m) => m.id === result.id))
    rows.splice(Math.min(result.index ?? rows.length, rows.length), 0, result.removed);
  const safePage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visibleRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const pending =
    p.data.ngoInvitations?.filter(
      (i) => !i.acceptedAt && !i.revokedAt && Date.parse(i.expiresAt) > Date.now(),
    ) ?? [];
  const command = localNgoCommand(p);
  return (
    <>
      <Header
        title="Equipo"
        action={
          <button className="btn primary" disabled={p.busy} onClick={() => setDialog('invite')}>
            <Plus size={17} />
            Invitar integrante
          </button>
        }
      />
      {pending.length > 0 && (
        <button className="btn secondary pending-invitations" onClick={() => setDialog('pending')}>
          Invitaciones pendientes · {pending.length}
        </button>
      )}
      <section className="community-team-list" aria-label="Integrantes de la ONG">
        {visibleRows.map((member) => {
          const roleInfo = !member.active
            ? { title: 'Acceso retirado', summary: '' }
            : member.role === 'RESPONSIBLE'
              ? {
                  title: 'Responsable de ONG',
                  summary: 'Acceso completo a inventario, aportes, despachos y equipo.',
                }
              : describeMemberRole(member.permissions, ngoRolePresets, ngoPermissionLabels);
          return (
            <article className="community-member" key={member.id}>
              <div className="community-member-summary">
                <div>
                  <strong>{member.person?.name}</strong>
                  <small>{member.person?.username ?? member.person?.email}</small>
                  <AccountStatus person={member.person} />
                  <span className="member-role-line">
                    <b>{roleInfo.title}</b>
                    {roleInfo.summary && <> · {roleInfo.summary}</>}
                  </span>
                </div>
                {member.active &&
                  member.role !== 'RESPONSIBLE' &&
                  member.userId !== p.data.user.id &&
                  member.permissions.every((permission) =>
                    p.data.user.ngoPermissions?.includes(permission),
                  ) && (
                    <div className="record-actions">
                      <button
                        className="btn secondary"
                        disabled={p.busy}
                        onClick={() => {
                          setEditor(structuredClone(member));
                          setPermissions([...member.permissions]);
                          setError(undefined);
                        }}
                      >
                        Rol y permisos
                      </button>
                      <button
                        className="btn danger"
                        disabled={p.busy}
                        onClick={() => {
                          setRemoved(structuredClone(member));
                          setError(undefined);
                        }}
                      >
                        Retirar acceso
                      </button>
                    </div>
                  )}
              </div>
              <NgoResult message={result?.id === member.id ? result.message : undefined} />
            </article>
          );
        })}
      </section>
      <ListPagination
        page={safePage}
        totalItems={rows.length}
        pageSize={pageSize}
        onPageChange={setPage}
        itemLabel="integrantes"
      />
      {dialog && (
        <NgoDialog
          title={dialog === 'invite' ? 'Invitar integrante' : 'Invitaciones pendientes'}
          busy={p.busy}
          close={() => setDialog(undefined)}
        >
          {dialog === 'invite' ? (
            <NgoInviteForm {...p} command={command} member />
          ) : (
            <NgoInvitations {...p} command={command} />
          )}
        </NgoDialog>
      )}
      {editor && (
        <ConfirmDialog
          title={`Rol y permisos de ${editor.person?.name}`}
          resultFocus="local"
          showCancel={false}
          label="Guardar cambios"
          busy={p.busy}
          onClose={() => setEditor(null)}
          onConfirm={async () => {
            setError(undefined);
            try {
              const saved = await command('UPDATE_NGO_MEMBER', {
                id: editor.id,
                version: editor.version,
                active: true,
                permissions,
              });
              setResult({ id: editor.id, message: saved.message });
              setEditor(null);
            } catch (error) {
              setError(error);
            }
          }}
        >
          <ErrorBox error={error} />
          <NgoPermissionFields
            value={permissions}
            change={setPermissions}
            allowed={p.data.user.ngoPermissions ?? []}
          />
        </ConfirmDialog>
      )}
      {removed && (
        <ConfirmDialog
          title="Retirar acceso a la ONG"
          resultFocus="local"
          label="Retirar acceso"
          busy={p.busy}
          danger
          onClose={() => setRemoved(null)}
          onConfirm={async () => {
            setError(undefined);
            try {
              const saved = await command('UPDATE_NGO_MEMBER', {
                id: removed.id,
                version: removed.version,
                active: false,
                permissions: [],
              });
              setResult({
                id: removed.id,
                message: saved.message,
                removed: { ...removed, active: false },
                index: members.findIndex((m) => m.id === removed.id),
              });
              setRemoved(null);
            } catch (error) {
              setError(error);
            }
          }}
        >
          <ErrorBox error={error} />
          <p>
            {removed.person?.name} dejará de operar en esta ONG. Sus registros anteriores se
            conservan.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
export function NgoWarehouses(p: PageProps) {
  const [editor, setEditor] = useState<Warehouse | 'new' | null>(null),
    [error, setError] = useState<{ id: string; value: unknown }>();
  const [result, setResult] = useState<{ id: string; message: string }>(),
    [selectedId, setSelectedId] = useState(''),
    [focus, setFocus] = useState(0),
    [mapOpen, setMapOpen] = useState(false),
    [mapViewed, setMapViewed] = useState(false);
  const warehouses = p.data.warehouses,
    selected =
      warehouses.find((w) => w.id === selectedId) ??
      warehouses.find((w) => w.active !== false) ??
      warehouses[0];
  const sites = warehouses.flatMap((w) =>
    w.position ? [{ id: w.id, name: w.name, position: w.position, active: w.active }] : [],
  );
  function select(id: string, showMap = false) {
    setSelectedId(id);
    setFocus((n) => n + 1);
    if (showMap && window.matchMedia('(max-width: 1050px)').matches) setMapOpen(true);
  }
  const map = (
    <Suspense fallback={<p role="status">Cargando mapa…</p>}>
      <WarehouseMap
        point={selected?.position ?? null}
        map={p.data.map}
        sites={sites}
        selectedSiteId={selected?.id}
        onSiteSelect={(id) => select(id)}
        focusKey={`${selected?.id}:${focus}`}
        caption={
          <>
            <strong>{selected?.name}</strong>
            <span>{selected?.active === false ? 'Desactivado' : 'Habilitado'}</span>
          </>
        }
      />
    </Suspense>
  );
  return (
    <>
      <Header
        title="Almacenes"
        action={
          canNgo(p.data, 'inventory') && (
            <button className="btn primary" disabled={p.busy} onClick={() => setEditor('new')}>
              <Plus size={17} />
              Registrar almacén
            </button>
          )
        }
      />
      <nav className="ngo-inventory-nav">
        <Link to="/ong/inventario">Inventario</Link>
        <span aria-current="page">Almacenes</span>
      </nav>
      {!warehouses.length ? (
        <Empty title="No hay almacenes registrados">
          Registra un almacén para incorporar productos.
        </Empty>
      ) : (
        <div className="community-points-layout">
          <section className="community-point-list" aria-label="Almacenes registrados">
            {warehouses.map((w) => (
              <article
                className={`community-point-row${w.active === false ? ' inactive' : ''}${selected?.id === w.id ? ' selected' : ''}`}
                key={w.id}
              >
                <div className="point-row-summary">
                  <button
                    type="button"
                    className="point-select"
                    aria-pressed={selected?.id === w.id}
                    onClick={() => select(w.id, true)}
                  >
                    <strong>{w.name}</strong>
                  </button>
                  <span className={`badge ${w.active === false ? 'neutral' : 'green'}`}>
                    {w.active === false ? 'Desactivado' : 'Habilitado'}
                  </span>
                </div>
                {canNgo(p.data, 'inventory') && (
                  <div className="point-row-actions">
                    <button
                      className="btn text"
                      disabled={p.busy}
                      onClick={() => setEditor(structuredClone(w))}
                    >
                      Editar
                    </button>
                    <button
                      className="btn text"
                      disabled={p.busy}
                      onClick={async () => {
                        setError(undefined);
                        try {
                          const saved = await localNgoCommand(p)('SET_WAREHOUSE_ACTIVE', {
                            id: w.id,
                            version: w.version ?? 1,
                            active: w.active === false,
                          });
                          setResult({ id: w.id, message: saved.message });
                        } catch (value) {
                          setError({ id: w.id, value });
                        }
                      }}
                    >
                      {w.active === false ? 'Habilitar' : 'Desactivar'}
                    </button>
                  </div>
                )}
                <ErrorBox error={error?.id === w.id ? error.value : undefined} />
                <NgoResult message={result?.id === w.id ? result.message : undefined} />
              </article>
            ))}
          </section>
          <details
            className="details community-points-map"
            onToggle={(event) => {
              if (event.currentTarget.open) setMapViewed(true);
            }}
          >
            <summary>Ver mapa de almacenes</summary>
            {mapViewed && (
              <>
                <div className="point-map-heading">
                  <h2>{selected?.name}</h2>
                  <p>{selected?.geography?.reference}</p>
                </div>
                {map}
              </>
            )}
          </details>
        </div>
      )}
      {mapOpen && selected && (
        <NgoDialog title={selected.name} close={() => setMapOpen(false)} map>
          {map}
        </NgoDialog>
      )}
      {editor && (
        <NgoDialog
          title={editor === 'new' ? 'Registrar almacén' : 'Editar almacén'}
          busy={p.busy}
          close={() => setEditor(null)}
        >
          <WarehouseForm
            {...p}
            warehouse={editor === 'new' ? undefined : editor}
            done={(saved) => {
              select(saved.id!);
              setResult({ id: saved.id!, message: saved.message });
              setEditor(null);
            }}
            cancel={() => setEditor(null)}
          />
        </NgoDialog>
      )}
    </>
  );
}
function WarehouseForm(
  p: PageProps & {
    warehouse?: Warehouse;
    done: (saved: { id?: string; message: string }) => void;
    cancel: () => void;
  },
) {
  const snapshot = p.warehouse;
  const key = `${p.data.user.id}:warehouse:${p.data.user.entityId}:${snapshot?.id ?? 'new'}:${snapshot?.version ?? 0}`;
  const [draft, setDraft, clear, warning] = useDraft(key, {
    name: snapshot?.name ?? '',
    ...placeValues(
      snapshot?.position
        ? { position: snapshot.position, geography: snapshot.geography }
        : undefined,
    ),
  });
  const [error, setError] = useState<unknown>();
  const reference = snapshot?.position
    ? snapshot
    : p.data.warehouses.find((w) => w.active !== false && w.position);
  return (
    <form
      className="community-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (p.busy) return;
        setError(undefined);
        try {
          const saved = await localNgoCommand(p)('SAVE_WAREHOUSE', {
            ...(snapshot ? { id: snapshot.id, version: snapshot.version ?? 1 } : {}),
            name: draft.name,
            ...placePayload(draft),
          });
          clear();
          p.done(saved);
        } catch (error) {
          setError(error);
        }
      }}
    >
      <ErrorBox error={error} />
      {warning && <Alert tone="warning">{warning}</Alert>}
      <label>
        Nombre del almacén
        <input
          required
          pattern=".*\S.*"
          maxLength={180}
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
        <FieldError error={error} field="name" />
      </label>
      <PlaceFields
        alwaysVisible
        value={draft}
        onChange={(place) => setDraft({ ...draft, ...place })}
        map={p.data.map}
        error={error}
        context={
          reference?.position ? { name: reference.name, position: reference.position } : undefined
        }
      />
      <div className="form-actions">
        <button type="button" className="btn secondary" disabled={p.busy} onClick={p.cancel}>
          Cancelar
        </button>
        <button className="btn primary" disabled={p.busy}>
          {p.busy ? 'Guardando…' : 'Guardar almacén'}
        </button>
      </div>
    </form>
  );
}
export function AdminNgos(p: PageProps) {
  const [department, setDepartment] = useWorkspaceFilter('department', '');
  const matchesDept = (code?: string) => !department || code === department;
  const pending =
    p.data.ngoAdmissions?.filter(
      (a) => a.state === 'PENDING' && matchesDept(a.profile?.administrativeArea?.departmentCode),
    ) ?? [];
  const history =
    p.data.ngoAdmissions
      ?.filter(
        (a) =>
          ['APPROVED', 'REJECTED'].includes(a.state) &&
          matchesDept(a.profile?.administrativeArea?.departmentCode),
      )
      .slice()
      .reverse() ?? [];
  const filteredNgos = p.data.ngos.filter((n) => matchesDept(n.administrativeArea?.departmentCode));
  const registeredCount = filteredNgos.length;
  const defaultTab = pending.length === 0 && registeredCount > 0 ? 'registered' : 'pending';
  const [chosenTab, setTab] = useWorkspaceFilter('tab', defaultTab);
  const tab = ['pending', 'registered', 'invitations', 'history'].includes(chosenTab)
    ? chosenTab
    : defaultTab;
  const [invite, setInvite] = useState(false),
    [rejected, setRejected] = useState<NgoAdmission | null>(null),
    [selected, setSelected] = useState<NGO | null>(null),
    [status, setStatus] = useState<NGO | null>(null);
  const [detailId, setDetailId] = useState(''),
    [reason, setReason] = useState(''),
    [error, setError] = useState<unknown>();
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const rows = tab === 'pending' ? pending : history;
  const safeNgoPage = Math.min(page, Math.max(1, Math.ceil(filteredNgos.length / pageSize)));
  const visibleNgos = filteredNgos.slice((safeNgoPage - 1) * pageSize, safeNgoPage * pageSize);
  const ngoLocation = (ngo: Partial<NGO>) =>
    ngo.administrativeArea
      ? [
          formatPlace(ngo.administrativeArea.districtName),
          departmentLabel(
            ngo.administrativeArea.departmentCode,
            formatPlace(ngo.administrativeArea.departmentName),
          ),
        ]
          .filter((part, index, list) => Boolean(part) && list.indexOf(part) === index)
          .join(' · ')
      : formatPlace(ngo.zone) || ngo.zone;
  const organization =
    tab === 'registered' ? p.data.ngos.find((n) => n.id === detailId) : undefined;
  const admission =
    tab !== 'registered' ? p.data.ngoAdmissions?.find((a) => a.id === detailId) : undefined;
  const profile = organization ?? admission?.profile;
  const responsible = (id: string) =>
    p.data.ngoTeam?.find((m) => m.ngoId === id && m.active && m.role === 'RESPONSIBLE')?.person;
  const person = organization ? responsible(organization.id) : admission?.applicant;
  const members = organization
    ? (p.data.ngoTeam?.filter((m) => m.ngoId === organization.id && m.active) ?? [])
    : [];
  function showDetails(id: string) {
    setError(undefined);
    setDetailId(id);
  }
  function reject(record: NgoAdmission) {
    setDetailId('');
    setRejected(record);
    setReason('');
  }
  async function approve(record: NgoAdmission) {
    try {
      await p.command('REVIEW_NGO', { id: record.id, approve: true });
      setDetailId('');
    } catch (error) {
      setError(error);
    }
  }
  const actions = (record: NgoAdmission) => (
    <>
      <button className="btn secondary" disabled={p.busy} onClick={() => reject(record)}>
        Rechazar registro
      </button>
      <button className="btn primary" disabled={p.busy} onClick={() => void approve(record)}>
        Aprobar registro
      </button>
    </>
  );
  return (
    <>
      <Header
        title="ONG"
        action={
          <button className="btn primary" onClick={() => setInvite(true)}>
            <Plus size={17} />
            Invitar ONG
          </button>
        }
      />
      <ErrorBox error={error} reveal={!profile} />
      <AdminAccessNavigation active="ong" />
      <AdminDepartmentFilter
        value={department}
        onChange={(next) => {
          setDepartment(next);
          setPage(1);
        }}
        total={tab === 'registered' ? registeredCount : rows.length}
      />
      <div className="tabs registration-tabs" role="tablist" aria-label="ONG" onKeyDown={tabKeys}>
        {(
          [
            ['pending', 'Por revisar', pending.length],
            ['registered', 'Registradas', registeredCount],
            ['invitations', 'Invitaciones', 0],
            ['history', 'Historial', 0],
          ] as const
        ).map(([value, label, count]) => (
          <button
            key={value}
            id={`ngo-registration-tab-${value}`}
            role="tab"
            aria-controls="ngo-registration-content"
            aria-selected={value === tab}
            tabIndex={value === tab ? 0 : -1}
            onClick={() => {
              setTab(value);
              setDetailId('');
            }}
          >
            {label}
            {count > 0 && <span>{count}</span>}
          </button>
        ))}
      </div>
      <section
        role="tabpanel"
        id="ngo-registration-content"
        aria-labelledby={`ngo-registration-tab-${tab}`}
      >
        {tab === 'invitations' ? (
          <Panel>
            <NgoInvitations {...p} history />
          </Panel>
        ) : tab === 'registered' ? (
          <>
            <Panel>
              {!filteredNgos.length && (
                <p className="empty-inline">No hay ONG registradas con ese criterio.</p>
              )}
              {visibleNgos.map((ngo) => (
                <AdminRecord
                  key={ngo.id}
                  name={ngo.name}
                  status={
                    <span className={`badge ${ngo.active === false ? 'neutral' : 'green'}`}>
                      {ngo.active === false ? 'Desactivada' : 'Habilitada'}
                    </span>
                  }
                  facts={[
                    ['Ubicación', ngoLocation(ngo)],
                    ['Responsable', responsible(ngo.id)?.name],
                  ]}
                  onDetails={() => showDetails(ngo.id)}
                  actions={
                    isRootAdmin(p.data.user) ? (
                      <>
                        <button
                          className="btn secondary"
                          disabled={p.busy || ngo.active === false}
                          onClick={() => setSelected(ngo)}
                        >
                          Cambiar responsable
                        </button>
                        <button
                          className="btn secondary"
                          disabled={p.busy}
                          onClick={() => {
                            setStatus(ngo);
                            setReason('');
                          }}
                        >
                          {ngo.active === false ? 'Habilitar' : 'Desactivar'}
                        </button>
                      </>
                    ) : undefined
                  }
                />
              ))}
            </Panel>
            <ListPagination
              page={safeNgoPage}
              totalItems={filteredNgos.length}
              pageSize={pageSize}
              onPageChange={setPage}
              itemLabel="ONG"
            />
          </>
        ) : (
          <Panel>
            {!rows.length && (
              <p className="empty-inline">
                {tab === 'pending'
                  ? 'No hay registros por revisar.'
                  : 'No hay registros revisados.'}
              </p>
            )}
            {rows.map((record) => (
              <AdminRecord
                key={record.id}
                name={record.profile?.name ?? 'Registro de ONG'}
                status={
                  tab !== 'pending' && (
                    <Badge state={record.state === 'APPROVED' ? 'APROBADA' : 'RECHAZADA'} />
                  )
                }
                facts={[
                  ['Localidad', formatPlace(record.profile?.zone) || record.profile?.zone],
                  ['Solicitante', record.applicant.name],
                ]}
                detailLabel={tab === 'pending' ? 'Revisar' : undefined}
                onDetails={() => showDetails(record.id)}
              />
            ))}
          </Panel>
        )}
      </section>
      {profile && (
        <AdminDetails title={profile.name} busy={p.busy} close={() => setDetailId('')}>
          <ErrorBox error={error} />
          <Meta
            items={[
              ...(organization
                ? ([['Estado', organization.active === false ? 'Desactivada' : 'Habilitada']] as [
                    string,
                    string,
                  ][])
                : []),
              ['Localidad', formatPlace(profile.zone) || 'Sin dato'],
              ['Contacto', profile.contact ?? 'Sin dato'],
              [organization ? 'Responsable' : 'Solicitante', person?.name ?? 'Sin dato'],
              ['Usuario', person?.username ?? person?.email ?? 'Sin dato'],
              ...(admission
                ? ([['Registro', date(admission.createdAt)]] as [string, string][])
                : []),
            ]}
          />
          {organization?.geography && (
            <DeclaredPoint
              place={{
                position: organization.geography.position,
                geography: organization.geography,
              }}
              map={p.data.map}
            />
          )}
          {members.length > 0 && (
            <section className="admin-detail-section">
              <h3>Equipo de la ONG</h3>
              {members.map((m) => (
                <div className="admin-detail-person" key={m.id}>
                  <div>
                    <strong>{m.person?.name ?? 'Sin dato'}</strong>
                    <small>{m.person?.username ?? m.person?.email}</small>
                  </div>
                  <span>{m.role === 'RESPONSIBLE' ? 'Responsable' : 'Integrante'}</span>
                </div>
              ))}
            </section>
          )}
          {admission?.reason && <p>{admission.reason}</p>}
          {admission?.state === 'PENDING' && (
            <div className="form-actions">{actions(admission)}</div>
          )}
        </AdminDetails>
      )}
      {invite && (
        <Editor title="Invitar a registrar una ONG" busy={p.busy} close={() => setInvite(false)}>
          <NgoInviteForm {...p} />
        </Editor>
      )}
      {rejected && (
        <ConfirmDialog
          title="Rechazar registro de ONG"
          label="Rechazar registro"
          confirmDisabled={!reason.trim()}
          busy={p.busy}
          danger
          onClose={() => setRejected(null)}
          onConfirm={async () => {
            try {
              await p.command('REVIEW_NGO', { id: rejected.id, approve: false, reason });
              setRejected(null);
            } catch (error) {
              setError(error);
              setRejected(null);
            }
          }}
        >
          <label>
            Motivo
            <textarea
              required
              maxLength={2000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <small>La persona solicitante podrá leerlo.</small>
          </label>
        </ConfirmDialog>
      )}
      {selected && (
        <Editor title="Cambiar responsable de ONG" busy={p.busy} close={() => setSelected(null)}>
          <ResponsibleChange {...p} ngo={selected} done={() => setSelected(null)} />
        </Editor>
      )}
      {status && (
        <ConfirmDialog
          title={status.active === false ? 'Habilitar ONG' : 'Desactivar ONG'}
          label={status.active === false ? 'Habilitar' : 'Desactivar'}
          confirmDisabled={!reason.trim()}
          danger={status.active !== false}
          busy={p.busy}
          onClose={() => setStatus(null)}
          onConfirm={async () => {
            try {
              await p.command('SET_NGO_ACTIVE', {
                id: status.id,
                version: status.version ?? 1,
                active: status.active === false,
                reason,
              });
              setStatus(null);
            } catch (error) {
              setError(error);
              setStatus(null);
            }
          }}
        >
          <p>{status.name}</p>
          <label>
            Motivo
            <textarea
              required
              maxLength={2000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <p className="field-hint">
            {status.active === false
              ? 'La ONG volverá a quedar disponible para operar si su responsable está activo.'
              : 'Baja lógica reversible: se conserva todo el historial y solo procede sin aportes ni traslados pendientes.'}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
function ResponsibleChange(p: PageProps & { ngo: NGO; done: () => void }) {
  const [membershipId, setMembershipId] = useState(''),
    [reason, setReason] = useState(''),
    [error, setError] = useState<unknown>();
  const members =
    p.data.ngoTeam?.filter((m) => m.ngoId === p.ngo.id && m.active && m.role === 'MEMBER') ?? [];
  return members.length ? (
    <form
      className="community-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (p.busy) return;
        try {
          await p.command('TRANSFER_NGO_RESPONSIBLE', {
            ngoId: p.ngo.id,
            membershipId,
            version: p.ngo.version ?? 1,
            reason,
          });
          p.done();
        } catch (error) {
          setError(error);
        }
      }}
    >
      <ErrorBox error={error} />
      <label>
        Persona del equipo
        <select
          required
          value={membershipId}
          onChange={(event) => setMembershipId(event.target.value)}
        >
          <option value="">Selecciona una persona</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.person?.name} · {member.person?.username ?? member.person?.email}
            </option>
          ))}
        </select>
      </label>
      <label>
        Motivo del cambio
        <textarea
          required
          maxLength={2000}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <p>
        La persona responsable anterior conservará acceso de consulta. Ambas deberán iniciar sesión
        de nuevo.
      </p>
      <button className="btn primary" disabled={p.busy || !reason.trim()}>
        Confirmar cambio
      </button>
    </form>
  ) : (
    <p>Primero debe incorporarse una persona al equipo de esta ONG.</p>
  );
}
