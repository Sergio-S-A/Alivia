import AdminAccessNavigation from './AdminAccessNavigation';
import './community.css';
import { useEffect, useState } from 'react';
import { ChevronRight, Plus, QrCode, X } from 'lucide-react';
import type { AccessType, PageProps } from './types';
import { DetailDialog, Empty, ErrorBox, Header, Meta, Panel, date, Link, prefixes } from './ui';
import { AdminDetails } from './AdminRecord';
import AdminAccountDialog, { type AccountAction } from './AdminAccountDialog';
import { accessLabelFor, accessLabels, isRootAdmin, UsernameField } from './IdentityFields';
import { InvitationShareCard } from './InvitationShareCard';
import { setWorkspaceFilters, useWorkspaceFilter } from './WorkspaceControls';
import { ListPagination } from './ListPagination';

const visibleAdminAccessTypes: AccessType[] = ['COM', 'ONG', 'BRI', 'ADMIN'];

export function AddPersonalAccess(p: PageProps & { accessType: 'COM' | 'ONG' | 'BRI' }) {
  const [username, setUsername] = useState(p.data.user.username ?? ''),
    [error, setError] = useState<unknown>();
  const backPath =
    p.data.user.role === 'PENDING' ? '/cuenta/dashboard' : `${prefixes[p.data.user.role]}/perfil`;
  return (
    <div className="focused-form-shell">
      <Header
        title={
          { COM: 'Registrar mi comunidad', ONG: 'Registrar mi ONG', BRI: 'Registrar mi brigada' }[
            p.accessType
          ]
        }
        back={p.data.user.role === 'PENDING' ? undefined : backPath}
      />
      <Panel title="Tu usuario para este acceso">
        <form
          className="community-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (p.busy) return;
            try {
              await p.command('ADD_LOGIN_ACCESS', { accessType: p.accessType, username });
            } catch (error) {
              setError(error);
            }
          }}
        >
          <ErrorBox error={error} />
          <p className="field-hint">Usarás tu misma cuenta personal y contraseña.</p>
          <UsernameField value={username} change={setUsername} error={error} />
          <div className="form-actions">
            {p.data.user.role !== 'PENDING' && (
              <Link className="btn secondary" to={backPath}>
                Cancelar
              </Link>
            )}
            <button className="btn primary" disabled={p.busy}>
              {p.busy ? 'Guardando…' : 'Continuar'}
            </button>
          </div>
        </form>
      </Panel>
    </div>
  );
}

export function AdminAccounts(p: PageProps) {
  const [accountState, setAccountState] = useWorkspaceFilter('accountState', '');
  const [rawAccessType, setAccessType] = useWorkspaceFilter('access', '');
  const accessType = rawAccessType === 'DC' ? '' : rawAccessType;
  const [urlQuery] = useWorkspaceFilter('q', '');
  const [queryInput, setQueryInput] = useState(urlQuery);
  const [localPage, setLocalPage] = useState(1);
  const [action, setAction] = useState<AccountAction | null>(null);
  const [detailId, setDetailId] = useState('');
  const [invitingOperator, setInvitingOperator] = useState(false);
  const [openOperatorQrId, setOpenOperatorQrId] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<unknown>();

  const root = isRootAdmin(p.data.user);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const pendingOperatorInvites = (p.data.adminInvitations ?? []).filter(
    (invite) =>
      !invite.acceptedAt && !invite.revokedAt && Date.parse(invite.expiresAt) > Date.now(),
  );

  useEffect(() => {
    setQueryInput(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    const trimmed = queryInput.trim();
    if (trimmed === urlQuery.trim()) return;
    const timer = setTimeout(() => {
      setWorkspaceFilters({ q: trimmed });
    }, 260);
    return () => clearTimeout(timer);
  }, [queryInput, urlQuery]);

  const serverPagination = p.data.workspace?.pagination?.accounts;
  const visibleAccounts = (p.data.accounts ?? []).filter(
    (person) => !person.accesses.every((a) => a.accessType === 'DC'),
  );
  const detail = visibleAccounts.find((person) => person.id === detailId);

  const filtered = serverPagination
    ? visibleAccounts
    : visibleAccounts.filter(
        (person) =>
          (!accountState || person.accountState === accountState) &&
          (!accessType || person.accesses.some((a) => a.accessType === accessType)) &&
          `${person.name} ${person.accesses.map((a) => a.username).join(' ')}`
            .toLocaleLowerCase('es')
            .includes(queryInput.trim().toLocaleLowerCase('es')),
      );

  const localPageSize = 10;
  const safeLocalPage = Math.min(
    localPage,
    Math.max(1, Math.ceil(filtered.length / localPageSize)),
  );
  const rows = serverPagination
    ? filtered
    : filtered.slice((safeLocalPage - 1) * localPageSize, safeLocalPage * localPageSize);

  const totalCount = serverPagination?.total ?? filtered.length;
  const pageStart = serverPagination
    ? (serverPagination.page - 1) * serverPagination.pageSize + 1
    : (safeLocalPage - 1) * localPageSize + 1;
  const pageEnd = serverPagination
    ? Math.min(totalCount, pageStart + rows.length - 1)
    : Math.min(totalCount, safeLocalPage * localPageSize);

  const pendingAdmissions = [
    {
      label: 'Comunidades',
      singular: 'Comunidad',
      count: p.data.admissions?.filter((a) => a.state === 'PENDING').length ?? 0,
      to: '/admin/comunidades',
    },
    {
      label: 'ONG',
      singular: 'ONG',
      count: p.data.ngoAdmissions?.filter((a) => a.state === 'PENDING').length ?? 0,
      to: '/admin/ong',
    },
    {
      label: 'Brigadas',
      singular: 'Brigada',
      count: p.data.brigadeAdmissions?.filter((a) => a.state === 'PENDING').length ?? 0,
      to: '/admin/brigadas',
    },
  ].filter((item) => item.count > 0);
  const stateLabels: Record<string, string> = {
    '': 'Todos',
    ACTIVE: 'Activos',
    SUSPENDED: 'Suspendidos',
    DELETED: 'De baja',
  };
  const stateBadges: Record<string, { label: string; tone: string }> = {
    SUSPENDED: { label: 'Suspendida', tone: 'amber' },
    DELETED: { label: 'De baja', tone: 'red' },
  };
  if (!p.data.identityAccessVersion)
    return <Empty title="Gestión de usuarios no disponible en esta instalación" />;
  if (!root) return <Empty title="Esta sección está reservada al Superadministrador titular" />;

  return (
    <>
      <Header
        title="Usuarios"
        action={
          <button className="btn primary" onClick={() => setInvitingOperator(true)}>
            <Plus size={17} />
            Invitar gestor
          </button>
        }
      />
      <AdminAccessNavigation active="usuarios" />
      {pendingOperatorInvites.length > 0 && (
        <section
          className="operator-invites-section"
          aria-label="Invitaciones de gestores pendientes"
        >
          <ErrorBox error={inviteError} />
          <Panel title={`Invitaciones de gestores por aceptar (${pendingOperatorInvites.length})`}>
            {pendingOperatorInvites.map((invite) => {
              const qrOpen = openOperatorQrId === invite.id && Boolean(invite.shareToken);
              return (
                <article
                  className={`compact-record compact-record-expandable${qrOpen ? ' is-expanded' : ''}`}
                  key={invite.id}
                >
                  <div className="compact-record-row">
                    <div>
                      <strong>@{invite.username}</strong>
                      <small>Gestor de accesos · Vence {date(invite.expiresAt)}</small>
                    </div>
                    <div className="record-actions">
                      <span className="badge amber">Por aceptar</span>
                      {invite.shareToken && (
                        <button
                          type="button"
                          className="btn secondary"
                          aria-expanded={qrOpen}
                          onClick={() => setOpenOperatorQrId(qrOpen ? null : invite.id)}
                        >
                          <QrCode size={16} aria-hidden="true" />
                          {qrOpen ? 'Ocultar QR' : 'Ver QR'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn secondary"
                        disabled={p.busy}
                        onClick={async () => {
                          setInviteError(undefined);
                          try {
                            await p.command('REVOKE_OPERATOR_INVITATION', { id: invite.id });
                            if (openOperatorQrId === invite.id) setOpenOperatorQrId(null);
                          } catch (err) {
                            setInviteError(err);
                          }
                        }}
                      >
                        Cancelar invitación
                      </button>
                    </div>
                  </div>
                  {qrOpen && invite.shareToken && (
                    <div className="invitation-row-qr">
                      <InvitationShareCard
                        compact
                        heading="Código QR y enlace de gestor"
                        description={`Vence ${date(invite.expiresAt)} · Escanea el QR o copia el enlace.`}
                        link={`${origin}/invitacion#${invite.shareToken}`}
                      />
                    </div>
                  )}
                </article>
              );
            })}
          </Panel>
        </section>
      )}
      {pendingAdmissions.length > 0 && (
        <section className="attention-list" aria-label="Altas por revisar">
          {pendingAdmissions.map((item) => (
            <Link className="attention-row" key={item.to} to={item.to}>
              <strong>{item.count}</strong>
              <span>{item.count === 1 ? item.singular : item.label} por revisar</span>
            </Link>
          ))}
        </section>
      )}
      <form
        className="admin-account-filters"
        onSubmit={(event) => {
          event.preventDefault();
          setLocalPage(1);
          setWorkspaceFilters({ q: queryInput.trim() });
        }}
      >
        <label>
          Buscar persona o usuario
          <input
            type="search"
            value={queryInput}
            onChange={(event) => {
              setQueryInput(event.target.value);
              setLocalPage(1);
            }}
            placeholder="Nombre o usuario"
          />
        </label>
        <label>
          Estado
          <select
            value={accountState}
            onChange={(event) => {
              setLocalPage(1);
              setAccountState(event.target.value);
            }}
          >
            {Object.entries(stateLabels).map(([value, label]) => (
              <option value={value} key={value || 'all'}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tipo de acceso
          <select
            value={accessType}
            onChange={(event) => {
              setLocalPage(1);
              setAccessType(event.target.value);
            }}
          >
            <option value="">Todos</option>
            {visibleAdminAccessTypes.map((type) => (
              <option value={type} key={type}>
                {type === 'ADMIN' ? 'Administración' : accessLabels[type]}
              </option>
            ))}
          </select>
        </label>
      </form>
      <p className="admin-account-summary" role="status">
        {totalCount === 0
          ? '0 usuarios encontrados'
          : totalCount > rows.length
            ? `Mostrando ${pageStart}–${pageEnd} de ${totalCount.toLocaleString('es-PE')} usuarios`
            : `${totalCount.toLocaleString('es-PE')} ${totalCount === 1 ? 'usuario' : 'usuarios'}`}
      </p>
      <section aria-label={`Usuarios (${stateLabels[accountState] ?? 'Todos'})`}>
        <Panel>
          {!rows.length && (
            <p className="empty-inline">No hay usuarios en este estado y tipo de acceso.</p>
          )}
          {rows.map((person) => {
            const visibleAccesses = person.accesses.filter((a) => a.accessType !== 'DC');
            const nextState = person.accountState === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
            const statusBadge = person.accountState ? stateBadges[person.accountState] : undefined;
            const isProtectedRoot =
              person.id === p.data.user.id ||
              (person.role === 'ADMIN' && person.adminLevel !== 'OPERATOR');
            const note = person.id === p.data.user.id ? 'Tu cuenta' : '';
            return (
              <article className="admin-account-row" key={person.id}>
                <button
                  type="button"
                  className="admin-account-main"
                  aria-label={`Ver detalles de ${person.name}: ${visibleAccesses
                    .map(
                      (access) =>
                        `${access.username} (${accessLabelFor(access.accessType, person.adminLevel)})`,
                    )
                    .join(', ')}${note ? `. ${note}` : ''}`}
                  onClick={() => setDetailId(person.id)}
                >
                  <strong>
                    {person.name}
                    {statusBadge && (
                      <span className={`badge ${statusBadge.tone}`}>{statusBadge.label}</span>
                    )}
                    <ChevronRight aria-hidden="true" size={15} />
                  </strong>
                  <span className="admin-account-accesses">
                    {visibleAccesses.map((access) => (
                      <small key={access.accessType}>
                        {access.username} · {accessLabelFor(access.accessType, person.adminLevel)}
                      </small>
                    ))}
                  </span>
                  {note && <small>{note}</small>}
                </button>
                <div className="admin-account-actions">
                  {!isProtectedRoot && (
                    <>
                      <button
                        className="btn secondary"
                        disabled={p.busy}
                        onClick={() => setAction({ kind: 'state', person, state: nextState })}
                      >
                        {nextState === 'ACTIVE' ? 'Reactivar' : 'Suspender'}
                      </button>
                      {person.accountState !== 'DELETED' && (
                        <button
                          className="btn danger-outline"
                          disabled={p.busy}
                          onClick={() => setAction({ kind: 'state', person, state: 'DELETED' })}
                        >
                          Dar de baja
                        </button>
                      )}
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </Panel>
        {!serverPagination && (
          <ListPagination
            page={safeLocalPage}
            totalItems={filtered.length}
            pageSize={localPageSize}
            onPageChange={setLocalPage}
            itemLabel="usuarios"
          />
        )}
      </section>
      {detail && (
        <AdminDetails title={detail.name} close={() => setDetailId('')}>
          <Meta
            items={[
              [
                'Estado de la cuenta',
                detail.accountState === 'ACTIVE'
                  ? 'Activa'
                  : detail.accountState === 'SUSPENDED'
                    ? 'Suspendida'
                    : 'De baja',
              ],
              ...detail.accesses
                .filter((access) => access.accessType !== 'DC')
                .map(
                  (access) =>
                    [accessLabelFor(access.accessType, detail.adminLevel), access.username] as [
                      string,
                      string,
                    ],
                ),
            ]}
          />
          {detail.accountReason && (
            <section className="admin-detail-section">
              <h3>Último cambio de cuenta</h3>
              <p>{detail.accountReason}</p>
              <small>{date(detail.accountChangedAt)}</small>
            </section>
          )}
        </AdminDetails>
      )}
      {invitingOperator && (
        <DetailDialog
          className="form-dialog"
          label="Invitar gestor de accesos"
          busy={p.busy}
          onClose={() => setInvitingOperator(false)}
        >
          <div className="dialog-title">
            <h2>Invitar gestor de accesos</h2>
            <button
              className="icon-btn"
              aria-label="Cerrar invitación"
              disabled={p.busy}
              onClick={() => setInvitingOperator(false)}
            >
              <X size={20} />
            </button>
          </div>
          <OperatorInviteForm {...p} />
        </DetailDialog>
      )}
      {action && <AdminAccountDialog {...p} action={action} close={() => setAction(null)} />}
    </>
  );
}

function OperatorInviteForm(p: PageProps) {
  const [username, setUsername] = useState(''),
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
              const result = await p.command('INVITE_OPERATOR', { username });
              setLink(`${window.location.origin}/invitacion#${result.invitationToken}`);
              setUsername('');
            } catch (err) {
              setError(err);
            }
          }}
        >
          <p className="field-hint">
            Podrá invitar y aprobar comunidades, ONG y brigadas. No podrá eliminar cuentas ni ver a
            otros gestores o al Superadministrador.
          </p>
          <UsernameField
            label="Usuario del gestor"
            placeholder="ej. ana.gestora"
            value={username}
            change={setUsername}
            error={error}
          />
          <button className="btn primary" disabled={p.busy}>
            {p.busy ? 'Generando enlace…' : 'Generar enlace y QR'}
          </button>
        </form>
      ) : (
        <InvitationShareCard
          heading="Invitación de gestor lista"
          description="Envía este enlace o QR. La persona elegirá su contraseña (mín. 12 caracteres)."
          link={link}
          onCreateAnother={() => setLink('')}
        />
      )}
    </div>
  );
}
