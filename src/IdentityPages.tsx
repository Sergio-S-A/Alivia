import AdminAccessNavigation from './AdminAccessNavigation';
import './community.css';
import { useEffect, useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import type { AccessType, PageProps } from './types';
import { Empty, ErrorBox, Header, Meta, Panel, date, Link } from './ui';
import { AdminDetails } from './AdminRecord';
import AdminAccountDialog, { type AccountAction } from './AdminAccountDialog';
import { accessLabels, UsernameField } from './IdentityFields';
import { setWorkspaceFilters, useWorkspaceFilter } from './WorkspaceControls';
import { ListPagination } from './ListPagination';
import { ResponderEditor, ResponderInvitations, ResponderInviteForm } from './ResponderForms';

export function AddPersonalAccess(p: PageProps & { accessType: 'COM' | 'ONG' | 'BRI' }) {
  const [username, setUsername] = useState(p.data.user.username ?? ''), [error, setError] = useState<unknown>();
  return <div className="focused-form-shell"><Header title={{ COM: 'Registrar mi comunidad', ONG: 'Registrar mi ONG', BRI: 'Registrar mi brigada' }[p.accessType]}/><Panel title="Tu usuario para este acceso"><form className="community-form" onSubmit={async event => { event.preventDefault(); if (p.busy) return; try { await p.command('ADD_LOGIN_ACCESS', { accessType: p.accessType, username }); } catch (error) { setError(error); } }}><ErrorBox error={error}/><p className="field-hint">Usarás tu misma cuenta personal y contraseña.</p><UsernameField value={username} change={setUsername} error={error}/><button className="btn primary" disabled={p.busy}>{p.busy ? 'Guardando…' : 'Continuar'}</button></form></Panel></div>;
}

export function AdminAccounts(p: PageProps) {
  const [accountState, setAccountState] = useWorkspaceFilter('accountState', '');
  const [accessType, setAccessType] = useWorkspaceFilter('access', '');
  const [urlQuery] = useWorkspaceFilter('q', '');
  const [queryInput, setQueryInput] = useState(urlQuery);
  const [localPage, setLocalPage] = useState(1);
  const [action, setAction] = useState<AccountAction | null>(null);
  const [invite, setInvite] = useState(false);
  const [detailId, setDetailId] = useState('');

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
  const detail = p.data.accounts?.find(person => person.id === detailId);

  // When server pagination is active, accounts are already filtered & sliced server-side;
  // fallback client filtering & pagination protects standalone/SSR views.
  const filtered = serverPagination
    ? (p.data.accounts ?? [])
    : (p.data.accounts ?? []).filter(
        person =>
          (!accountState || person.accountState === accountState) &&
          (!accessType || person.accesses.some(a => a.accessType === accessType)) &&
          `${person.name} ${person.accesses.map(a => a.username).join(' ')}`
            .toLocaleLowerCase('es')
            .includes(queryInput.trim().toLocaleLowerCase('es')),
      );

  const localPageSize = 20;
  const safeLocalPage = Math.min(localPage, Math.max(1, Math.ceil(filtered.length / localPageSize)));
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
    { label: 'Comunidades', singular: 'Comunidad', count: p.data.admissions?.filter(a => a.state === 'PENDING').length ?? 0, to: '/admin/comunidades' },
    { label: 'ONG', singular: 'ONG', count: p.data.ngoAdmissions?.filter(a => a.state === 'PENDING').length ?? 0, to: '/admin/ong' },
    { label: 'Brigadas', singular: 'Brigada', count: p.data.brigadeAdmissions?.filter(a => a.state === 'PENDING').length ?? 0, to: '/admin/brigadas' },
  ].filter(item => item.count > 0);
  const stateLabels: Record<string, string> = { '': 'Todos', ACTIVE: 'Activos', SUSPENDED: 'Suspendidos', DELETED: 'De baja' };
  const stateBadges: Record<string, { label: string; tone: string }> = {
    SUSPENDED: { label: 'Suspendida', tone: 'amber' },
    DELETED: { label: 'De baja', tone: 'red' },
  };
  if (!p.data.identityAccessVersion) return <Empty title="Gestión de usuarios no disponible en esta instalación"/>;

  return (
    <>
      <Header
        title="Usuarios"
        action={
          accessType === 'DC' &&
          Boolean(p.data.responderAccessVersion) && (
            <button className="btn primary" onClick={() => setInvite(true)}>
              <Plus size={17} />
              Dar acceso a reportes
            </button>
          )
        }
      />
      <AdminAccessNavigation active="usuarios" />
      {pendingAdmissions.length > 0 && (
        <section className="attention-list" aria-label="Altas por revisar">
          {pendingAdmissions.map(item => (
            <Link className="attention-row" key={item.to} to={item.to}>
              <strong>{item.count}</strong>
              <span>
                {item.count === 1 ? item.singular : item.label} por revisar
              </span>
            </Link>
          ))}
        </section>
      )}
      <form
        className="admin-account-filters"
        onSubmit={event => {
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
            onChange={event => {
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
            onChange={event => {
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
            onChange={event => {
              setLocalPage(1);
              setAccessType(event.target.value);
            }}
          >
            <option value="">Todos</option>
            {(Object.keys(accessLabels) as AccessType[]).map(type => (
              <option value={type} key={type}>
                {accessLabels[type]}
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
          {rows.map(person => {
            const supervision = p.data.supervisionAccesses?.find(a => a.userId === person.id && a.active);
            const wasSupervisor = p.data.supervisionAccesses?.some(a => a.userId === person.id);
            const nextState = person.accountState === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
            const statusBadge = person.accountState ? stateBadges[person.accountState] : undefined;
            const note = [
              person.id === p.data.user.id ? 'Tu cuenta' : '',
              !supervision && wasSupervisor ? 'Acceso a reportes retirado' : '',
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <article className="admin-account-row" key={person.id}>
                <button
                  type="button"
                  className="admin-account-main"
                  aria-label={`Ver detalles de ${person.name}: ${person.accesses
                    .map(access => `${access.username} (${accessLabels[access.accessType]})`)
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
                    {person.accesses.map(access => (
                      <small key={access.accessType}>
                        {access.username} · {accessLabels[access.accessType]}
                      </small>
                    ))}
                  </span>
                  {note && <small>{note}</small>}
                </button>
                <div className="admin-account-actions">
                  {person.id !== p.data.user.id && (
                    <>
                      <button
                        className="btn secondary"
                        disabled={p.busy}
                        onClick={() => setAction({ kind: 'state', person, state: nextState })}
                      >
                        {nextState === 'ACTIVE' ? 'Reactivar' : 'Suspender'}
                      </button>
                      {supervision && (
                        <button
                          className="btn secondary supervision-revoke"
                          title="Retirar únicamente el acceso a reportes de Defensa Civil"
                          aria-label={`Retirar acceso de ${person.name} a reportes de Defensa Civil`}
                          disabled={p.busy}
                          onClick={() => setAction({ kind: 'revoke', person, access: supervision })}
                        >
                          Retirar acceso
                        </button>
                      )}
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
      {accessType === 'DC' && Boolean(p.data.responderAccessVersion) && (
        <details className="community-details">
          <summary>Invitaciones de Defensa Civil</summary>
          <Panel>
            <ResponderInvitations {...p} supervisor history />
          </Panel>
        </details>
      )}
      {invite && (
        <ResponderEditor
          title="Dar acceso a reportes de Defensa Civil"
          busy={p.busy}
          close={() => setInvite(false)}
        >
          <ResponderInviteForm {...p} kind="SUPERVISOR" />
        </ResponderEditor>
      )}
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
              ...detail.accesses.map(
                access => [accessLabels[access.accessType], access.username] as [string, string],
              ),
            ]}
          />
          {p.data.supervisionAccesses?.some(access => access.userId === detail.id) && (
            <p>
              {p.data.supervisionAccesses.some(access => access.userId === detail.id && access.active)
                ? 'Acceso a reportes habilitado'
                : 'Acceso a reportes retirado'}
            </p>
          )}
          {detail.accountReason && (
            <section className="admin-detail-section">
              <h3>Último cambio de cuenta</h3>
              <p>{detail.accountReason}</p>
              <small>{date(detail.accountChangedAt)}</small>
            </section>
          )}
        </AdminDetails>
      )}
      {action && <AdminAccountDialog {...p} action={action} close={() => setAction(null)} />}
    </>
  );
}
