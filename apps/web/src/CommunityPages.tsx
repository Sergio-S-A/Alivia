import './community.css';
import { lazy, Suspense, useContext, useEffect, useRef, useState } from 'react';
import { Plus, Check, X, PackageCheck, ClipboardList, ChevronRight, QrCode } from 'lucide-react';
import type {
  Commune,
  CommandResult,
  CommunityCenter,
  CommunityPermission,
  Membership,
  PageProps,
} from './types';
import {
  CommunityForm,
  DeclaredPoint,
  PlaceFields,
  placePayload,
  placeValues,
} from './CommunityForms';
import {
  Alert,
  Badge,
  ConfirmDialog,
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
  WorkspaceRefreshContext,
} from './ui';
import { post } from './api';
import {
  AccountStatus,
  isRootAdmin,
  UsernameField,
  type InvitationPreview,
} from './IdentityFields';
import { AddPersonalAccess } from './IdentityPages';
import { CommunityDialog, CommunityResult } from './CommunityFeedback';
import { InvitationShareCard } from './InvitationShareCard';
import { ListPagination } from './ListPagination';
import { RequestList } from './ComunaPages';
import {
  communityPermissionLabels,
  communityRolePresets,
  describeMemberRole,
  RolePresetSelector,
} from './team-roles';

const BrigadeAdmissionPage = lazy(() =>
  import('./BrigadePages').then((m) => ({ default: m.BrigadeAdmissionPage })),
);
const PointMap = lazy(() => import('./LocationPicker'));
const NgoAdmissionPage = lazy(() =>
  import('./NgoPages').then((m) => ({ default: m.NgoAdmissionPage })),
);

export const permissionLabels = communityPermissionLabels;
export const can = (p: PageProps, permission: CommunityPermission) =>
  !p.data.communityAccessVersion || Boolean(p.data.user.permissions?.includes(permission));
export const representative = (p: PageProps) =>
  !p.data.communityAccessVersion || p.data.user.communityRole === 'REPRESENTATIVE';
export const canReceive = (p: PageProps) => representative(p) || can(p, 'receipts');
function PermissionFields({
  value,
  onChange,
  allowed,
}: {
  value: CommunityPermission[];
  onChange: (value: CommunityPermission[]) => void;
  allowed: CommunityPermission[];
}) {
  return (
    <RolePresetSelector
      value={value}
      onChange={onChange}
      allowed={allowed}
      presets={communityRolePresets}
      labels={communityPermissionLabels}
    />
  );
}
export function InviteForm(
  p: PageProps & { kind: 'COMMUNITY' | 'MEMBER' | 'REPRESENTATIVE'; communeId?: string },
) {
  const [email, setEmail] = useState(''),
    [reason, setReason] = useState(''),
    [permissions, setPermissions] = useState<CommunityPermission[]>([]),
    [link, setLink] = useState(''),
    [error, setError] = useState<unknown>();
  return (
    <div className="invite-form">
      <ErrorBox error={error} />
      {!link && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (p.busy) return;
            setError(null);
            try {
              const result = await p.command(
                p.kind === 'COMMUNITY'
                  ? 'INVITE_COMMUNITY'
                  : p.kind === 'REPRESENTATIVE'
                    ? 'INVITE_REPRESENTATIVE'
                    : 'INVITE_MEMBER',
                {
                  ...(p.data.identityAccessVersion ? { username: email } : { email }),
                  ...(p.kind === 'MEMBER'
                    ? { permissions }
                    : p.kind === 'REPRESENTATIVE'
                      ? { communeId: p.communeId, reason }
                      : {}),
                },
              );
              setLink(`${window.location.origin}/invitacion#${result.invitationToken}`);
              setEmail('');
            } catch (e) {
              setError(e);
            }
          }}
        >
          {p.data.identityAccessVersion ? (
            <UsernameField
              label={p.kind === 'MEMBER' ? 'Usuario del integrante' : 'Usuario de acceso Comunidad'}
              value={email}
              change={setEmail}
              error={error}
            />
          ) : (
            <label>
              {p.kind === 'MEMBER'
                ? 'Correo personal del integrante'
                : 'Correo de la persona invitada'}
              <input
                type="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}
          {p.kind === 'REPRESENTATIVE' && (
            <label>
              Motivo del relevo
              <textarea
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={2000}
              />
            </label>
          )}
          {p.kind === 'MEMBER' && (
            <PermissionFields
              value={permissions}
              onChange={setPermissions}
              allowed={p.data.user.permissions ?? []}
            />
          )}
          <button className="btn primary" disabled={p.busy}>
            {p.busy ? 'Generando enlace…' : 'Generar enlace y QR'}
          </button>
        </form>
      )}
      {link && <InvitationShareCard link={link} onCreateAnother={() => setLink('')} />}
    </div>
  );
}
export function InvitationsList(p: PageProps & { includeClosed?: boolean }) {
  const [error, setError] = useState<unknown>(),
    [message, setMessage] = useState(''),
    [openQrId, setOpenQrId] = useState<string | null>(null),
    [page, setPage] = useState(1);
  const pageSize = 10;
  const rows =
    p.data.invitations
      ?.filter(
        (invite) =>
          p.includeClosed ||
          (!invite.acceptedAt && !invite.revokedAt && Date.parse(invite.expiresAt) > Date.now()),
      )
      .slice()
      .reverse() ?? [];
  const safePage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visibleRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return (
    <>
      <ErrorBox error={error} />
      {p.data.user.role === 'COM' && <CommunityResult message={message} />}
      {visibleRows.map((invite) => {
        const pending =
          !invite.acceptedAt && !invite.revokedAt && Date.parse(invite.expiresAt) > Date.now();
        const label = invite.acceptedAt
          ? 'Aceptada'
          : invite.revokedAt
            ? 'Cancelada'
            : pending
              ? 'Por aceptar'
              : 'Vencida';
        const qrOpen = pending && openQrId === invite.id && Boolean(invite.shareToken);
        return (
          <article
            className={`compact-record compact-record-expandable${qrOpen ? ' is-expanded' : ''}`}
            key={invite.id}
          >
            <div className="compact-record-row">
              <div>
                <strong>{invite.username ?? invite.email}</strong>
                {invite.kind !== 'MEMBER' && (
                  <small>
                    {invite.kind === 'COMMUNITY'
                      ? 'Registro de comunidad'
                      : 'Cambio de representante'}
                  </small>
                )}
                <small>
                  {pending ? 'Vence' : 'Vencimiento'} {date(invite.expiresAt)}
                </small>
              </div>
              <div className="record-actions">
                <span
                  className={`badge ${invite.acceptedAt ? 'green' : pending ? 'amber' : 'teal'}`}
                >
                  {label}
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
                        setMessage('');
                        try {
                          const result = await p.command('REVOKE_INVITATION', { id: invite.id });
                          if (openQrId === invite.id) setOpenQrId(null);
                          if (p.data.user.role === 'COM') setMessage(result.message);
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
      {!rows.length && !message && (
        <p className="empty-inline">No hay invitaciones{p.includeClosed ? '' : ' pendientes'}.</p>
      )}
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

export function InvitationAcceptance(p: PageProps) {
  const [token, setToken] = useState(() => sessionStorage.getItem('alivia:invitation') ?? ''),
    [preview, setPreview] = useState<InvitationPreview>(),
    [error, setError] = useState<unknown>();
  useEffect(() => {
    if (!token) return;
    post<typeof preview>('/invitations/preview', { token })
      .then(setPreview)
      .catch((err) => {
        if (err && typeof err === 'object' && 'status' in err && err.status === 410) {
          sessionStorage.removeItem('alivia:invitation');
          setToken('');
          return;
        }
        setError(err);
      });
  }, [token]);
  if (!token) return null;
  const mismatch = preview?.username
    ? Boolean(
        (preview.targetUserId && preview.targetUserId !== p.data.user.id) ||
        p.data.loginAccesses?.some(
          (a) => a.accessType === preview.accessType && a.username !== preview.username,
        ),
      )
    : Boolean(preview && preview.email !== p.data.user.email);
  return (
    <Panel title="Invitación recibida">
      <ErrorBox error={error} />
      <p>
        {preview
          ? `${preview.username ?? preview.email} · ${preview.ngoName ?? preview.communeName ?? preview.brigadeName ?? (preview.kind === 'SUPERVISOR' ? 'Defensa Civil' : preview.kind === 'BRIGADE' ? 'Registrar una brigada' : preview.kind === 'NGO' ? 'Registrar una ONG' : 'Registrar una comunidad')}`
          : 'Comprobando invitación…'}
      </p>
      <div className="form-actions">
        <button
          className="btn secondary"
          onClick={() => {
            sessionStorage.removeItem('alivia:invitation');
            setToken('');
          }}
        >
          Cerrar
        </button>
        <button
          className="btn primary"
          disabled={p.busy || !preview || mismatch}
          onClick={async () => {
            try {
              await p.command('ACCEPT_INVITATION', { token });
              sessionStorage.removeItem('alivia:invitation');
              setToken('');
              const prefix = prefixes[p.data.user.role];
              if (preview?.kind === 'COMMUNITY')
                navigate(
                  p.data.user.role === 'PENDING'
                    ? '/cuenta/dashboard?registro=community'
                    : `${prefix}/${p.data.user.role === 'COM' ? 'alta' : 'comunidad-alta'}?registro=community`,
                );
              if (preview?.kind === 'NGO')
                navigate(
                  p.data.user.role === 'PENDING'
                    ? '/cuenta/dashboard?registro=ngo'
                    : `${prefix}/${p.data.user.role === 'ONG' ? 'alta' : 'ong-alta'}`,
                );
              if (preview?.kind === 'BRIGADE')
                navigate(
                  p.data.user.role === 'PENDING'
                    ? '/cuenta/dashboard?registro=brigade'
                    : `${prefix}/${p.data.user.role === 'BRI' ? 'alta' : 'brigada-alta'}`,
                );
            } catch (e) {
              setError(e);
            }
          }}
        >
          Aceptar invitación
        </button>
      </div>
      {preview && mismatch && (
        <Alert tone="warning">
          Esta invitación corresponde a otra cuenta. Inicia sesión con la cuenta invitada.
        </Alert>
      )}
    </Panel>
  );
}
export function AccountDashboard(p: PageProps) {
  const path = typeof window !== 'undefined' ? window.location.pathname : '/cuenta/dashboard';
  useEffect(() => {
    if (path === '/cuenta/dashboard' && p.data.user.role !== 'PENDING') {
      navigate(`${prefixes[p.data.user.role]}/dashboard`, true);
    }
  }, [path, p.data.user.role]);
  if (path === '/cuenta/dashboard' && p.data.user.role !== 'PENDING') {
    return null;
  }
  if (path.endsWith('/comunidad-alta') || path === '/comuna/alta') {
    return (
      <>
        <InvitationAcceptance {...p} />
        <CommunityAdmissionPage {...p} />
      </>
    );
  }
  const params =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const requested = params.get('registro');
  const invitedKind =
    requested === 'brigade' &&
    p.data.brigadeAdmissions?.some((a) => ['PENDING', 'INVITED'].includes(a.state))
      ? 'brigade'
      : requested === 'ngo' &&
          p.data.ngoAdmissions?.some((a) => ['PENDING', 'INVITED'].includes(a.state))
        ? 'ngo'
        : requested === 'community' &&
            p.data.admissions?.some((a) => ['PENDING', 'INVITED'].includes(a.state))
          ? 'community'
          : null;
  const kind =
    invitedKind ??
    (p.data.brigadeAdmissions?.some((a) => ['PENDING', 'INVITED'].includes(a.state))
      ? 'brigade'
      : p.data.ngoAdmissions?.some((a) => ['PENDING', 'INVITED'].includes(a.state))
        ? 'ngo'
        : p.data.admissions?.some((a) => ['PENDING', 'INVITED'].includes(a.state))
          ? 'community'
          : p.data.user.accessType === 'BRI'
            ? 'brigade'
            : p.data.user.accessType === 'ONG'
              ? 'ngo'
              : 'community');
  return (
    <>
      <InvitationAcceptance {...p} />
      {kind === 'community' ? (
        <CommunityAdmissionPage {...p} />
      ) : (
        <Suspense fallback={<p role="status">Cargando registro…</p>}>
          {kind === 'brigade' ? <BrigadeAdmissionPage {...p} /> : <NgoAdmissionPage {...p} />}
        </Suspense>
      )}
    </>
  );
}
function CommunityAdmissionPage(p: PageProps) {
  const [switchError, setSwitchError] = useState<unknown>();
  if (p.data.identityAccessVersion && !p.data.loginAccesses?.some((a) => a.accessType === 'COM'))
    return <AddPersonalAccess {...p} accessType="COM" />;
  const pending = p.data.admissions?.find((a) => ['PENDING', 'INVITED'].includes(a.state));
  const last = p.data.admissions?.at(-1);
  const canReturn = p.data.user.role !== 'PENDING';
  const homePath = canReturn ? `${prefixes[p.data.user.role]}/dashboard` : '/cuenta/dashboard';
  const approvedCommunity =
    p.data.user.role !== 'COM' && pending?.state !== 'INVITED' && pending?.state !== 'PENDING'
      ? p.data.memberships
          ?.filter((m) => p.data.communes.find((c) => c.id === m.communeId)?.active !== false)
          .at(-1)
      : undefined;
  return (
    <div className="focused-form-shell">
      {pending?.state !== 'PENDING' && !approvedCommunity && (
        <ol className="onboarding-steps onboarding-steps-inline" aria-label="Progreso de registro">
          <li className="is-done">
            <span>✓</span>
            <strong>Cuenta creada</strong>
          </li>
          <li className="is-current">
            <span>2</span>
            <strong>Datos de tu comunidad</strong>
          </li>
        </ol>
      )}
      <Header
        title={approvedCommunity ? 'Acceso de comunidad' : 'Registrar mi comunidad'}
        back={canReturn ? homePath : undefined}
        description={
          pending?.state === 'PENDING' || approvedCommunity
            ? undefined
            : 'Último paso · Elige ubicación y marca el punto en el mapa.'
        }
      />
      {approvedCommunity ? (
        <Panel title="Acceso de comunidad aprobado" className="role-approved-card">
          <ErrorBox error={switchError} />
          <Badge state="APROBADA" />
          <p>
            <strong>{approvedCommunity.communeName ?? 'Tu comunidad'}</strong> ya está activa en tu
            cuenta.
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
                void p
                  .command('SWITCH_COMMUNITY', { communeId: approvedCommunity.communeId })
                  .catch(setSwitchError);
              }}
            >
              Entrar a mi comunidad
            </button>
          </div>
        </Panel>
      ) : pending?.state === 'PENDING' ? (
        <Panel title="Solicitud enviada · en revisión" className="admission-status">
          <Badge state="PENDIENTE" />
          <h3>{pending.profile?.name}</h3>
          <p>
            Tu solicitud fue recibida. Te habilitaremos el acceso en cuanto el equipo la verifique.
          </p>
          <Meta
            items={[
              ['Enviada por', p.data.user.name],
              ['Localidad', pending.profile?.zone],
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
            <Alert tone="warning">La solicitud anterior fue rechazada: {last.reason}</Alert>
          )}
          <CommunityForm
            draftKey={`${p.data.user.id}:community-admission`}
            map={p.data.map}
            territoryRequired
            piuraOnly
            busy={p.busy}
            label={
              pending?.state === 'INVITED' ? 'Completar registro y entrar' : 'Enviar solicitud'
            }
            cancel={canReturn ? () => navigate(homePath) : undefined}
            submit={async (body) => {
              await p.command('SUBMIT_COMMUNITY', body);
            }}
          />
        </Panel>
      )}
    </div>
  );
}
export function CommunityProfile(p: PageProps) {
  const workspace = useContext(WorkspaceRefreshContext);
  const commune = p.data.communes.find((c) => c.id === p.data.user.entityId);
  if (!commune) return <Empty title="Comunidad no disponible" />;
  const pendingReceipts = p.data.workspace.summary.pendingReceipts;
  const totalRequests = p.data.workspace.summary.requests;
  const nextReceipt = p.data.dispatches.find(
    (x) =>
      x.state === 'LLEGADA_REGISTRADA' &&
      x.arrivedAt &&
      !p.data.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
  );
  const receiptTarget =
    pendingReceipts === 1 && nextReceipt
      ? `/comuna/recepciones/${nextReceipt.id}`
      : '/comuna/recepciones?receiptSection=pending';
  const receiptAction = `${canReceive(p) ? 'Confirmar' : 'Ver'} ${pendingReceipts === 1 ? 'entrega' : 'entregas'}`;
  const invited =
    p.data.communityAccessVersion && p.data.admissions?.some((a) => a.state === 'INVITED');
  const activeRequests = p.data.requests
    .filter((request) => request.state !== 'ATENDIDA')
    .slice(0, 6);
  const create = p.data.communityAccessVersion
    ? can(p, 'requests')
    : p.data.emergencies.some((e) => e.id === p.data.activeEmergencyId && e.state === 'ACTIVA');
  return (
    <div className="community-home-shell">
      <WorkspaceRefreshContext.Provider
        value={workspace && { ...workspace, emergencyFilter: undefined }}
      >
        <Header title="Inicio" />
      </WorkspaceRefreshContext.Provider>
      <div className="community-home-grid">
        <div className="community-home-main">
          <section
            className="community-home-requests"
            aria-labelledby="community-home-requests-title"
          >
            <div className="community-home-requests-heading">
              <h2 id="community-home-requests-title">Solicitudes en curso</h2>
              {totalRequests > 0 && (
                <Link to="/comuna/solicitudes">Ver todas ({totalRequests})</Link>
              )}
            </div>
            {activeRequests.length > 0 ? (
              <RequestList data={p.data} rows={activeRequests} />
            ) : (
              <Empty
                title={
                  totalRequests > 0
                    ? 'Sin solicitudes activas en este momento'
                    : 'Aún no tienes solicitudes'
                }
              >
                {totalRequests > 0
                  ? 'Todas tus solicitudes anteriores ya fueron atendidas. Puedes consultarlas en Solicitudes.'
                  : 'Registra los productos que necesita tu comunidad para coordinar ayuda.'}
              </Empty>
            )}
          </section>
          <CommunitySelector {...p} />
        </div>
        <aside className="community-home-side" aria-label="Acciones rápidas">
          <nav className="community-home-notices" aria-label="Tareas de la comunidad">
            {create && (
              <Link to="/comuna/solicitudes/nueva" className="community-home-notice primary-task">
                <Plus size={20} aria-hidden="true" />
                <span>
                  <strong>Solicitar ayuda</strong>
                  <small>Registrar productos necesarios</small>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            )}
            {pendingReceipts > 0 && (
              <Link to={receiptTarget} className="community-home-notice receipt">
                <PackageCheck size={20} aria-hidden="true" />
                <span>
                  <strong>{receiptAction}</strong>
                  <small>{pendingReceipts} por confirmar</small>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            )}
            <Link
              to="/comuna/solicitudes"
              className={
                create || activeRequests.length > 0
                  ? 'community-home-notice'
                  : 'community-home-notice primary-task'
              }
            >
              <ClipboardList size={20} aria-hidden="true" />
              <span>
                <strong>Solicitudes</strong>
                <small>
                  {totalRequests > 0
                    ? `${totalRequests} ${totalRequests === 1 ? 'registrada' : 'registradas'}`
                    : 'Consultar historial'}
                </small>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
            {invited && (
              <Link to="/comuna/alta" className="community-home-notice">
                <Plus size={20} aria-hidden="true" />
                <span>
                  <strong>Completar registro</strong>
                  <small>Otra comunidad</small>
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            )}
          </nav>
        </aside>
      </div>
    </div>
  );
}

export function CommunityProfileCard(p: PageProps) {
  const commune = p.data.communes.find((c) => c.id === p.data.user.entityId);
  const [editing, setEditing] = useState<Commune | null>(null),
    [message, setMessage] = useState('');
  const editButton = useRef<HTMLButtonElement>(null);
  const cancelEdit = () => {
    setEditing(null);
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
  };
  if (!commune) return <Empty title="Comunidad no disponible" />;
  const area = commune.administrativeArea;
  const canEdit = Boolean(p.data.communityAccessVersion && representative(p));
  if (editing && canEdit) {
    return (
      <CommunityForm
        initial={editing}
        draftKey={`${p.data.user.id}:community-profile:${editing.id}:${editing.version}`}
        map={p.data.map}
        territoryRequired={Boolean(p.data.administrativeAccessVersion)}
        busy={p.busy}
        label="Guardar cambios"
        cancel={cancelEdit}
        submit={async (body) => {
          if (editing.id !== p.data.user.entityId)
            throw new Error(
              'La comunidad de trabajo cambió. Vuelve a abrir la edición; tu borrador se conserva.',
            );
          const result = await p.command('UPDATE_COMMUNITY', body, { feedback: 'local' });
          setEditing(null);
          setMessage(result.message);
          return result;
        }}
      />
    );
  }
  return (
    <section className="organization-profile">
      {area && (
        <p className="territory-path">
          Perú · {formatPlace(area.departmentName)} · {formatPlace(area.provinceName)} ·{' '}
          {formatPlace(area.districtName)}
        </p>
      )}
      <Meta
        items={[
          ['Nombre de la comunidad', commune.name],
          ['Localidad o sector', formatPlace(commune.locality || commune.zone) || 'Sin registrar'],
          ['Población estimada', commune.population ?? 'Sin estimar'],
        ]}
      />
      <DeclaredPoint place={commune} map={p.data.map} />
      <CommunityResult message={message} />
      {canEdit && (
        <button
          ref={editButton}
          type="button"
          className="btn secondary"
          disabled={p.busy}
          onClick={() => {
            setMessage('');
            setEditing(structuredClone(commune));
          }}
        >
          Editar datos
        </button>
      )}
    </section>
  );
}

export function CommunitySelector(p: PageProps) {
  const [error, setError] = useState<unknown>();
  if ((p.data.memberships?.length ?? 0) < 2) return null;
  return (
    <Panel>
      <ErrorBox error={error} />
      <label>
        Comunidad de trabajo
        <select
          value={p.data.user.entityId ?? ''}
          disabled={p.busy}
          onChange={(e) =>
            p.command('SWITCH_COMMUNITY', { communeId: e.target.value }).catch(setError)
          }
        >
          {p.data.memberships?.map((m) => (
            <option key={m.id} value={m.communeId}>
              {m.communeName}
            </option>
          ))}
        </select>
      </label>
    </Panel>
  );
}
export function CentersPage(p: PageProps) {
  const [editor, setEditor] = useState<CommunityCenter | 'new' | null>(null);
  const centers = p.data.centers ?? [],
    commune = p.data.communes.find((c) => c.id === p.data.user.entityId);
  const [selectedId, setSelectedId] = useState(
    () => centers.find((c) => c.active)?.id ?? centers[0]?.id ?? '',
  );
  const [focusVersion, setFocusVersion] = useState(0);
  const [result, setResult] = useState<{ id: string; message: string; created?: boolean }>();
  const [failure, setFailure] = useState<{ id: string; error: unknown }>();
  const [mapOpen, setMapOpen] = useState(false);
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth > 1050) {
      setMapOpen(true);
    }
  }, []);
  const selected =
    centers.find((c) => c.id === selectedId) ?? centers.find((c) => c.active) ?? centers[0];
  const rows = [...centers];
  if (result?.created) rows.sort((a, b) => Number(b.id === result.id) - Number(a.id === result.id));
  function select(id: string) {
    setSelectedId(id);
    setFocusVersion((version) => version + 1);
  }
  async function toggle(center: CommunityCenter) {
    setSelectedId(center.id);
    setFailure(undefined);
    setResult(undefined);
    try {
      await p.command(
        'SET_CENTER_ACTIVE',
        { id: center.id, version: center.version, active: !center.active },
        { feedback: 'local' },
      );
      setResult({
        id: center.id,
        message: center.active
          ? 'Punto desactivado. Los destinos anteriores se conservan.'
          : 'Punto habilitado para nuevas solicitudes.',
      });
    } catch (error) {
      setFailure({ id: center.id, error });
    }
  }
  return (
    <>
      <Header
        title="Puntos de ayuda"
        action={
          can(p, 'centers') && (
            <button
              className="btn primary"
              disabled={p.busy}
              onClick={() => {
                setResult(undefined);
                setEditor('new');
              }}
            >
              <Plus size={17} />
              Registrar punto
            </button>
          )
        }
      />
      <div className="community-points-layout">
        <section className="community-point-list" aria-label="Puntos registrados">
          {!rows.length ? (
            <Empty title="Aún no hay puntos registrados">
              Puedes recibir ayuda en la ubicación de la comunidad.
            </Empty>
          ) : (
            rows.map((center) => (
              <article
                key={center.id}
                className={`community-point-row${center.active ? '' : ' inactive'}${selected?.id === center.id ? ' selected' : ''}`}
              >
                <div className="point-row-summary">
                  <button
                    type="button"
                    className="point-select"
                    aria-pressed={selected?.id === center.id}
                    aria-label={`Ubicar ${center.name}`}
                    onClick={() => select(center.id)}
                  >
                    <strong>{center.name}</strong>
                    <span>
                      {p.data.centerFunctions?.includes(center.function)
                        ? center.function
                        : 'Función sin clasificar'}
                    </span>
                  </button>
                  <span className={`badge ${center.active ? 'green' : 'neutral'}`}>
                    {center.active ? <Check size={14} /> : <X size={14} />}
                    {center.active ? 'Habilitado' : 'Desactivado'}
                  </span>
                </div>
                {can(p, 'centers') && (
                  <div className="point-row-actions">
                    <button
                      className="btn text"
                      disabled={p.busy}
                      aria-label={`Editar ${center.name}`}
                      onClick={() => {
                        setSelectedId(center.id);
                        setResult(undefined);
                        setEditor(structuredClone(center));
                      }}
                    >
                      Editar
                    </button>
                    <button
                      className="btn text"
                      disabled={p.busy}
                      aria-label={`${center.active ? 'Desactivar' : 'Habilitar'} ${center.name}`}
                      onClick={() => void toggle(center)}
                    >
                      {center.active ? 'Desactivar' : 'Habilitar'}
                    </button>
                  </div>
                )}
                <ErrorBox error={failure?.id === center.id ? failure.error : null} />
                <CommunityResult message={result?.id === center.id ? result.message : undefined} />
              </article>
            ))
          )}
        </section>
        {(selected || commune) && (
          <details
            className="details community-points-map"
            open={mapOpen}
            onToggle={(event) => setMapOpen(event.currentTarget.open)}
          >
            <summary>Mapa de ubicación</summary>
            {mapOpen && (
              <>
                <div className="point-map-heading">
                  <h2>{selected?.name ?? commune?.name}</h2>
                  <p>{selected?.geography.reference ?? commune?.geography?.reference}</p>
                </div>
                <Suspense fallback={<p role="status">Cargando mapa…</p>}>
                  <PointMap
                    caption={
                      <>
                        <strong>{selected?.name ?? commune?.name}</strong>
                        <span>
                          {selected
                            ? `${p.data.centerFunctions?.includes(selected.function) ? selected.function : 'Función sin clasificar'} · ${selected.active ? 'Habilitado' : 'Desactivado'}`
                            : 'Ubicación de la comunidad'}
                        </span>
                      </>
                    }
                    point={selected?.position ?? null}
                    focusKey={`${selected?.id ?? commune?.id}:${focusVersion}`}
                    selectedSiteId={selected?.id}
                    onSiteSelect={select}
                    sites={centers}
                    context={
                      commune ? { name: commune.name, position: commune.position } : undefined
                    }
                    administrativeArea={selected?.administrativeArea ?? commune?.administrativeArea}
                    map={p.data.map}
                  />
                </Suspense>
                <details className="coordinate-details">
                  <summary>Coordenadas</summary>
                  <small>{(selected?.position ?? commune?.position)?.join(', ')}</small>
                </details>
              </>
            )}
          </details>
        )}
      </div>
      {editor && (
        <CommunityDialog
          busy={p.busy}
          title={editor === 'new' ? 'Registrar punto' : 'Editar punto'}
          close={() => setEditor(null)}
        >
          <CenterForm
            {...p}
            center={editor === 'new' ? undefined : editor}
            cancel={() => setEditor(null)}
            done={(saved) => {
              select(saved.id!);
              setResult({
                id: saved.id!,
                message: 'Punto de ayuda guardado.',
                created: editor === 'new',
              });
              setEditor(null);
            }}
          />
        </CommunityDialog>
      )}
    </>
  );
}
function CenterForm(
  p: PageProps & {
    center?: CommunityCenter;
    done: (result: CommandResult) => void;
    cancel: () => void;
  },
) {
  const functions = p.data.centerFunctions ?? [];
  const commune = p.data.communes.find((c) => c.id === p.data.user.entityId);
  const [name, setName] = useState(p.center?.name ?? ''),
    [purpose, setPurpose] = useState(
      p.center && functions.includes(p.center.function) ? p.center.function : '',
    );
  const [place, setPlace] = useState({
    ...placeValues(p.center),
    locationConfirmed: Boolean(p.center),
  });
  const [error, setError] = useState<unknown>();
  return (
    <form
      className="community-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (p.busy) return;
        if (!place.latitude.trim() || !place.longitude.trim()) {
          setError(
            new Error(
              'Toca el mapa o pulsa «Usar mi ubicación» para indicar dónde queda este punto.',
            ),
          );
          return;
        }
        setError(null);
        try {
          const saved = await p.command(
            'SAVE_CENTER',
            {
              ...(p.center ? { id: p.center.id, version: p.center.version } : {}),
              name,
              function: purpose,
              ...placePayload({ ...place, locationConfirmed: true }),
            },
            { feedback: 'local' },
          );
          p.done(saved);
        } catch (error) {
          setError(error);
        }
      }}
    >
      <ErrorBox error={error} />
      <label>
        Nombre del punto
        <input
          required
          pattern=".*\S.*"
          maxLength={180}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <FieldError error={error} field="name" />
      </label>
      <label>
        Función
        <select required value={purpose} onChange={(e) => setPurpose(e.target.value)}>
          <option value="">Selecciona una función</option>
          {functions.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        <small className="field-hint">
          <strong>Recepción:</strong> lugar donde llega la ayuda y se resguarda.{' '}
          <strong>Distribución:</strong> punto de entrega directa a las familias.
        </small>
        <FieldError error={error} field="function" />
      </label>
      <PlaceFields
        alwaysVisible
        value={place}
        onChange={setPlace}
        map={p.data.map}
        error={error}
        administrativeArea={p.center?.administrativeArea ?? commune?.administrativeArea}
        context={commune ? { position: commune.position, name: commune.name } : undefined}
      />
      <div className="form-actions">
        <button type="button" className="btn secondary" disabled={p.busy} onClick={p.cancel}>
          Cancelar
        </button>
        <button className="btn primary" disabled={p.busy}>
          {p.busy ? 'Guardando…' : 'Guardar punto'}
        </button>
      </div>
    </form>
  );
}
export function TeamPage(p: PageProps) {
  const [dialog, setDialog] = useState<'invite' | 'pending' | null>(null);
  const [editor, setEditor] = useState<Membership | null>(null),
    [remove, setRemove] = useState<Membership | null>(null),
    [permissions, setPermissions] = useState<CommunityPermission[]>([]),
    [error, setError] = useState<unknown>();
  const [result, setResult] = useState<{
    id: string;
    message: string;
    removed?: Membership;
    index?: number;
  }>();
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const team = p.data.team?.filter((m) => m.active) ?? [];
  const pending =
    p.data.invitations?.filter(
      (i) => !i.acceptedAt && !i.revokedAt && Date.parse(i.expiresAt) > Date.now(),
    ) ?? [];
  const rows = [...team];
  if (result?.removed && !team.some((m) => m.id === result.id))
    rows.splice(Math.min(result.index ?? rows.length, rows.length), 0, result.removed);
  const safePage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visibleRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  if (!can(p, 'members'))
    return (
      <>
        <Header title="Equipo" />
        <Empty title="No tienes permiso para gestionar el equipo">
          Tu acceso permite consultar la comunidad y realizar las tareas que te delegaron.
        </Empty>
      </>
    );
  const localCommand: PageProps['command'] = (type, payload, options) =>
    p.command(type, payload, { ...options, feedback: 'local' });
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
      <section className="community-team-list" aria-label="Integrantes">
        {visibleRows.map((member) => {
          const roleInfo = !member.active
            ? { title: 'Acceso retirado', summary: '' }
            : member.role === 'REPRESENTATIVE'
              ? {
                  title: 'Representante',
                  summary: 'Acceso completo a solicitudes, recepciones, puntos y equipo.',
                }
              : describeMemberRole(
                  member.permissions,
                  communityRolePresets,
                  communityPermissionLabels,
                );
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
                {result?.removed?.id !== member.id &&
                  member.role !== 'REPRESENTATIVE' &&
                  member.userId !== p.data.user.id && (
                    <div className="record-actions">
                      <button
                        className="btn secondary"
                        disabled={p.busy}
                        onClick={() => {
                          setResult(undefined);
                          setEditor(structuredClone(member));
                          setPermissions(member.permissions);
                          setError(null);
                        }}
                      >
                        Rol y permisos
                      </button>
                      <button
                        className="btn danger"
                        disabled={p.busy}
                        onClick={() => {
                          setResult(undefined);
                          setRemove(structuredClone(member));
                          setError(null);
                        }}
                      >
                        Retirar acceso
                      </button>
                    </div>
                  )}
              </div>
              <CommunityResult message={result?.id === member.id ? result.message : undefined} />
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
        <CommunityDialog
          title={dialog === 'invite' ? 'Invitar integrante' : 'Invitaciones pendientes'}
          busy={p.busy}
          close={() => setDialog(null)}
        >
          {dialog === 'invite' ? (
            <InviteForm {...p} command={localCommand} kind="MEMBER" />
          ) : (
            <InvitationsList {...p} command={localCommand} />
          )}
        </CommunityDialog>
      )}
      {editor && (
        <ConfirmDialog
          title={`Rol y permisos de ${editor.person?.name}`}
          resultFocus="local"
          showCancel={false}
          busy={p.busy}
          label="Guardar cambios"
          onClose={() => setEditor(null)}
          onConfirm={async () => {
            setError(null);
            try {
              const saved = await localCommand('UPDATE_MEMBER', {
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
          <PermissionFields
            value={permissions}
            onChange={setPermissions}
            allowed={p.data.user.permissions ?? []}
          />
        </ConfirmDialog>
      )}
      {remove && (
        <ConfirmDialog
          title="Retirar acceso"
          resultFocus="local"
          busy={p.busy}
          danger
          label="Retirar acceso"
          onClose={() => setRemove(null)}
          onConfirm={async () => {
            setError(null);
            try {
              const index = team.findIndex((m) => m.id === remove.id);
              const saved = await localCommand('UPDATE_MEMBER', {
                id: remove.id,
                version: remove.version,
                active: false,
                permissions: [],
              });
              setResult({
                id: remove.id,
                message: saved.message,
                removed: { ...remove, active: false },
                index,
              });
              setRemove(null);
            } catch (error) {
              setError(error);
            }
          }}
        >
          <ErrorBox error={error} />
          <p>
            <strong>{remove.person?.name}</strong> dejará de operar en esta comunidad. Sus registros
            anteriores se conservarán.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
