import AdminAccessNavigation from './AdminAccessNavigation';
import { AdminDetails, AdminRecord } from './AdminRecord';
import './community.css';
import { useRef, useState } from 'react';
import { Plus, Users } from 'lucide-react';
import type {
  Brigade,
  BrigadeAdmission,
  BrigadeMembership,
  BrigadePermission,
  PageProps,
} from './types';
import {
  Alert,
  Badge,
  ConfirmDialog,
  Empty,
  ErrorBox,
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
import { useWorkspaceFilter } from './WorkspaceControls';
import { AdminDepartmentFilter } from './RegionScopeBar';
import { departmentLabel } from './peru-departments';
import { AddPersonalAccess } from './IdentityPages';
import { AccountStatus, isRootAdmin } from './IdentityFields';
import {
  BrigadeFields,
  BrigadePermissionFields,
  ResponderEditor,
  ResponderInvitations,
  ResponderInviteForm,
} from './ResponderForms';
import { brigadePermissionLabels, canBrigade, responsibleBrigade } from './responder-permissions';
import { brigadeRolePresets, describeMemberRole } from './team-roles';
import { CommunityDialog, CommunityResult } from './CommunityFeedback';
import { ListPagination } from './ListPagination';

export function BrigadeAdmissionPage(p: PageProps) {
  const [switchError, setSwitchError] = useState<unknown>();
  if (p.data.identityAccessVersion && !p.data.loginAccesses?.some((a) => a.accessType === 'BRI'))
    return <AddPersonalAccess {...p} accessType="BRI" />;
  const pending = p.data.brigadeAdmissions?.find((a) => ['PENDING', 'INVITED'].includes(a.state)),
    last = p.data.brigadeAdmissions?.at(-1);
  const canReturn = p.data.user.role !== 'PENDING';
  const homePath = canReturn ? `${prefixes[p.data.user.role]}/dashboard` : '/cuenta/dashboard';
  const approvedBrigade =
    p.data.user.role !== 'BRI' && pending?.state !== 'INVITED' && pending?.state !== 'PENDING'
      ? p.data.brigadeMemberships
          ?.filter((m) => p.data.brigades.find((b) => b.id === m.brigadeId)?.active !== false)
          .at(-1)
      : undefined;
  return (
    <div className="focused-form-shell">
      {pending?.state !== 'PENDING' && !approvedBrigade && (
        <ol className="onboarding-steps onboarding-steps-inline" aria-label="Progreso de registro">
          <li className="is-done">
            <span>✓</span>
            <strong>Cuenta creada</strong>
          </li>
          <li className="is-current">
            <span>2</span>
            <strong>Datos de tu brigada</strong>
          </li>
        </ol>
      )}
      <Header
        title={approvedBrigade ? 'Acceso de brigada' : 'Registrar mi brigada'}
        back={canReturn ? homePath : undefined}
        description={
          pending?.state === 'PENDING' || approvedBrigade
            ? undefined
            : 'Último paso · Solo 3 datos rápidos para activar tu brigada.'
        }
      />
      {approvedBrigade ? (
        <Panel title="Acceso de brigada aprobado" className="role-approved-card">
          <ErrorBox error={switchError} />
          <Badge state="APROBADA" />
          <p>
            <strong>{approvedBrigade.brigadeName ?? 'Tu brigada'}</strong> ya está activa en tu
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
                  .command('SWITCH_BRIGADE', { brigadeId: approvedBrigade.brigadeId })
                  .catch(setSwitchError);
              }}
            >
              Entrar a mi brigada
            </button>
          </div>
        </Panel>
      ) : pending?.state === 'PENDING' ? (
        <Panel title="Solicitud enviada · en revisión" className="admission-status">
          <Meta
            items={[
              ['Brigada', pending.profile?.name],
              ['Zona donde opera', pending.profile?.zone],
              ['Enviado', date(pending.createdAt)],
            ]}
          />
          <p>
            Tu solicitud fue recibida. Te habilitaremos el acceso en cuanto el equipo la verifique.
          </p>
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
            <Alert tone="warning">El registro anterior fue rechazado: {last.reason}</Alert>
          )}
          <BrigadeFields
            territoryRequired
            key={pending?.id ?? last?.id ?? 'new'}
            initial={last?.state === 'REJECTED' ? last.profile : undefined}
            draftKey={`${p.data.user.id}:brigade-admission`}
            busy={p.busy}
            label={
              pending?.state === 'INVITED' ? 'Completar registro y entrar' : 'Enviar solicitud'
            }
            cancel={canReturn ? () => navigate(homePath) : undefined}
            save={(body) => p.command('SUBMIT_BRIGADE', body)}
          />
        </Panel>
      )}
    </div>
  );
}
export function BrigadeProfile(p: PageProps & { embedded?: boolean }) {
  const brigade = p.data.brigades.find((b) => b.id === p.data.user.entityId);
  const [editing, setEditing] = useState<Brigade | null>(null),
    [message, setMessage] = useState('');
  const editButton = useRef<HTMLButtonElement>(null);
  const cancelEdit = () => {
    setEditing(null);
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
  };
  if (!p.data.responderAccessVersion || !brigade)
    return <Empty title="Ficha de brigada no disponible en esta instalación" />;
  const canEdit = responsibleBrigade(p.data);
  const editAction = canEdit && (
    <button
      ref={editButton}
      className="btn secondary"
      disabled={p.busy}
      onClick={() => {
        setMessage('');
        setEditing(structuredClone({ ...brigade, version: brigade.version ?? 1 }));
      }}
    >
      Editar datos
    </button>
  );
  const editor = editing && canEdit && (
    <>
      {(brigade.version ?? 1) !== editing.version && (
        <Alert tone="warning">
          Los datos cambiaron durante la edición. Tu borrador se conserva.
        </Alert>
      )}
      <BrigadeFields
        initial={editing}
        draftKey={`${p.data.user.id}:brigade-profile:${editing.id}:${editing.version}`}
        busy={p.busy}
        label="Guardar cambios"
        cancel={cancelEdit}
        save={async (body) => {
          if (editing.id !== p.data.user.entityId)
            throw new Error('La brigada de trabajo cambió. Vuelve a abrir la edición.');
          const result = await p.command('UPDATE_BRIGADE', body, { feedback: 'local' });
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
          title="Datos de la brigada"
          description={brigade.name}
          back="/brigada/dashboard"
          action={editAction}
        />
      )}
      {p.embedded && editor ? (
        editor
      ) : (
        <section className="organization-profile">
          <BrigadeMeta brigade={brigade} />
          <CommunityResult message={message} />
          {p.embedded && editAction}
          <div className="community-shortcuts">
            {canBrigade(p.data, 'members') && (
              <Link className="btn secondary" to="/brigada/equipo">
                <Users size={17} />
                Equipo
              </Link>
            )}
            <Link className="btn text" to="/brigada/alta">
              Registrar otra brigada
            </Link>
          </div>
        </section>
      )}
      {!p.embedded && editor && (
        <CommunityDialog title="Editar datos de la brigada" busy={p.busy} close={cancelEdit}>
          {editor}
        </CommunityDialog>
      )}
    </>
  );
}
function BrigadeMeta({
  brigade,
  responsible,
  compact = false,
}: {
  brigade: Brigade;
  responsible?: string;
  compact?: boolean;
}) {
  const territory: [string, string | undefined][] = brigade.administrativeArea
    ? [
        ['Departamento', formatPlace(brigade.administrativeArea.departmentName)],
        ['Provincia', formatPlace(brigade.administrativeArea.provinceName)],
        ['Distrito', formatPlace(brigade.administrativeArea.districtName)],
      ]
    : [];
  return (
    <>
      <Meta
        items={[
          ['Zona de referencia', formatPlace(brigade.zone) || brigade.zone],
          ['Contacto', brigade.contact],
          ...(responsible ? ([['Responsable', responsible]] as [string, string][]) : []),
          ...(!compact ? territory : []),
        ]}
      />
      {compact && territory.length > 0 && (
        <details className="community-details">
          <summary>Referencia territorial</summary>
          <Meta items={territory} />
        </details>
      )}
    </>
  );
}
export function BrigadeTeam(p: PageProps) {
  const [invite, setInvite] = useState(false),
    [editor, setEditor] = useState<BrigadeMembership | null>(null),
    [removed, setRemoved] = useState<BrigadeMembership | null>(null),
    [permissions, setPermissions] = useState<BrigadePermission[]>([]),
    [error, setError] = useState<unknown>();
  const [page, setPage] = useState(1);
  const pageSize = 10;
  if (!p.data.responderAccessVersion || !canBrigade(p.data, 'members'))
    return (
      <>
        <Header title="Equipo" />
        <Empty title="No tienes permiso para gestionar el equipo" />
      </>
    );
  const activeMembers = p.data.brigadeTeam?.filter((m) => m.active) ?? [];
  const safePage = Math.min(page, Math.max(1, Math.ceil(activeMembers.length / pageSize)));
  const visibleMembers = activeMembers.slice((safePage - 1) * pageSize, safePage * pageSize);
  return (
    <>
      <Header
        title="Equipo"
        action={
          <button className="btn primary" onClick={() => setInvite(true)}>
            <Plus size={17} />
            Invitar integrante
          </button>
        }
      />
      <ErrorBox error={error} />
      <Panel title="Integrantes">
        {visibleMembers.map((member) => {
          const roleInfo =
            member.role === 'RESPONSIBLE'
              ? {
                  title: 'Responsable de brigada',
                  summary: 'Acceso completo a traslados y equipo.',
                }
              : describeMemberRole(member.permissions, brigadeRolePresets, brigadePermissionLabels);
          return (
            <article className="compact-record" key={member.id}>
              <div>
                <strong>{member.person?.name}</strong>
                <small>{member.person?.username ?? member.person?.email}</small>
                <AccountStatus person={member.person} />
                <span className="member-role-line">
                  <b>{roleInfo.title}</b> · {roleInfo.summary}
                </span>
              </div>
              {member.role !== 'RESPONSIBLE' &&
                member.userId !== p.data.user.id &&
                member.permissions.every((permission) =>
                  p.data.user.brigadePermissions?.includes(permission),
                ) && (
                  <div className="record-actions">
                    <button
                      className="btn secondary"
                      onClick={() => {
                        setEditor(member);
                        setPermissions(member.permissions);
                      }}
                    >
                      Rol y permisos
                    </button>
                    <button className="btn secondary" onClick={() => setRemoved(member)}>
                      Retirar acceso
                    </button>
                  </div>
                )}
            </article>
          );
        })}
      </Panel>
      <ListPagination
        page={safePage}
        totalItems={activeMembers.length}
        pageSize={pageSize}
        onPageChange={setPage}
        itemLabel="integrantes"
      />
      <Panel title="Invitaciones pendientes">
        <ResponderInvitations {...p} />
      </Panel>
      {invite && (
        <ResponderEditor
          title="Invitar integrante de brigada"
          busy={p.busy}
          close={() => setInvite(false)}
        >
          <ResponderInviteForm {...p} kind="BRIGADE_MEMBER" />
        </ResponderEditor>
      )}
      {editor && (
        <ConfirmDialog
          title={`Rol y permisos de ${editor.person?.name}`}
          label="Guardar cambios"
          showCancel={false}
          busy={p.busy}
          onClose={() => setEditor(null)}
          onConfirm={async () => {
            try {
              await p.command('UPDATE_BRIGADE_MEMBER', {
                id: editor.id,
                version: editor.version,
                active: true,
                permissions,
              });
              setEditor(null);
            } catch (error) {
              setError(error);
              setEditor(null);
            }
          }}
        >
          <BrigadePermissionFields
            value={permissions}
            change={setPermissions}
            allowed={p.data.user.brigadePermissions ?? []}
          />
        </ConfirmDialog>
      )}
      {removed && (
        <ConfirmDialog
          title="Retirar acceso a la brigada"
          label="Retirar acceso"
          danger
          busy={p.busy}
          onClose={() => setRemoved(null)}
          onConfirm={async () => {
            try {
              await p.command('UPDATE_BRIGADE_MEMBER', {
                id: removed.id,
                version: removed.version,
                active: false,
                permissions: [],
              });
              setRemoved(null);
            } catch (error) {
              setError(error);
              setRemoved(null);
            }
          }}
        >
          <p>
            {removed.person?.name} dejará de operar en esta brigada. Sus registros anteriores se
            conservan.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
export function AdminBrigades(p: PageProps) {
  const [department, setDepartment] = useWorkspaceFilter('department', '');
  const matchesDept = (code?: string) => !department || code === department;
  const pending =
      p.data.brigadeAdmissions?.filter(
        (a) => a.state === 'PENDING' && matchesDept(a.profile?.administrativeArea?.departmentCode),
      ) ?? [],
    history =
      p.data.brigadeAdmissions
        ?.filter(
          (a) =>
            ['APPROVED', 'REJECTED'].includes(a.state) &&
            matchesDept(a.profile?.administrativeArea?.departmentCode),
        )
        .slice()
        .reverse() ?? [];
  const filteredBrigades = p.data.brigades.filter((b) =>
    matchesDept(b.administrativeArea?.departmentCode),
  );
  const registeredCount = filteredBrigades.length;
  const defaultTab = pending.length === 0 && registeredCount > 0 ? 'registered' : 'pending';
  const [tab, setTab] = useWorkspaceFilter('tab', defaultTab),
    current = ['pending', 'registered', 'invitations', 'history'].includes(tab) ? tab : defaultTab;
  const [invite, setInvite] = useState(false),
    [rejected, setRejected] = useState<BrigadeAdmission | null>(null),
    [selected, setSelected] = useState<Brigade | null>(null),
    [status, setStatus] = useState<Brigade | null>(null);
  const [detailId, setDetailId] = useState(''),
    [reason, setReason] = useState(''),
    [error, setError] = useState<unknown>();
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const rows = current === 'pending' ? pending : history;
  const safeBrigadePage = Math.min(
    page,
    Math.max(1, Math.ceil(filteredBrigades.length / pageSize)),
  );
  const visibleBrigades = filteredBrigades.slice(
    (safeBrigadePage - 1) * pageSize,
    safeBrigadePage * pageSize,
  );
  const registered =
    current === 'registered' ? p.data.brigades.find((b) => b.id === detailId) : undefined;
  const admission =
    current !== 'registered' ? p.data.brigadeAdmissions?.find((a) => a.id === detailId) : undefined;
  const profile = registered ?? admission?.profile;
  const responsible = (id: string) =>
    p.data.brigadeTeam?.find((m) => m.brigadeId === id && m.active && m.role === 'RESPONSIBLE')
      ?.person;
  const person = registered ? responsible(registered.id) : admission?.applicant;
  const members = registered
    ? (p.data.brigadeTeam?.filter((m) => m.brigadeId === registered.id && m.active) ?? [])
    : [];
  const areaLabel = (brigade?: Partial<Brigade>) =>
    brigade?.administrativeArea
      ? [
          formatPlace(brigade.administrativeArea.districtName),
          formatPlace(brigade.administrativeArea.provinceName),
          departmentLabel(
            brigade.administrativeArea.departmentCode,
            formatPlace(brigade.administrativeArea.departmentName),
          ),
        ]
          .filter((part, index, list) => Boolean(part) && list.indexOf(part) === index)
          .join(' · ')
      : formatPlace(brigade?.zone) || brigade?.zone;
  function showDetails(id: string) {
    setError(undefined);
    setDetailId(id);
  }
  function reject(record: BrigadeAdmission) {
    setDetailId('');
    setRejected(record);
    setReason('');
  }
  async function approve(record: BrigadeAdmission) {
    try {
      await p.command('REVIEW_BRIGADE', { id: record.id, approve: true });
      setDetailId('');
    } catch (error) {
      setError(error);
    }
  }
  const actions = (record: BrigadeAdmission) => (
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
        title="Brigadas"
        action={
          <button className="btn primary" onClick={() => setInvite(true)}>
            <Plus size={17} />
            Invitar brigada
          </button>
        }
      />
      <ErrorBox error={error} reveal={!profile} />
      <AdminAccessNavigation active="brigadas" />
      <AdminDepartmentFilter
        value={department}
        onChange={(next) => {
          setDepartment(next);
          setPage(1);
        }}
        total={current === 'registered' ? registeredCount : rows.length}
      />
      <div
        className="tabs registration-tabs"
        role="tablist"
        aria-label="Brigadas"
        onKeyDown={tabKeys}
      >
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
            id={`brigade-registration-tab-${value}`}
            role="tab"
            aria-label={count ? `${label} (${count})` : label}
            aria-controls="brigade-registration-content"
            aria-selected={current === value}
            tabIndex={current === value ? 0 : -1}
            onClick={() => {
              setTab(value);
              setDetailId('');
            }}
          >
            {label}
            {count > 0 && <span aria-hidden="true">{count}</span>}
          </button>
        ))}
      </div>
      <section
        role="tabpanel"
        id="brigade-registration-content"
        aria-labelledby={`brigade-registration-tab-${current}`}
      >
        {current === 'invitations' ? (
          <Panel>
            <ResponderInvitations {...p} history />
          </Panel>
        ) : current === 'registered' ? (
          <>
            <Panel>
              {!filteredBrigades.length && (
                <p className="empty-inline">No hay brigadas registradas con ese criterio.</p>
              )}
              {visibleBrigades.map((brigade) => (
                <AdminRecord
                  key={brigade.id}
                  name={brigade.name}
                  status={
                    <span className={`badge ${brigade.active === false ? 'neutral' : 'green'}`}>
                      {brigade.active === false ? 'Desactivada' : 'Habilitada'}
                    </span>
                  }
                  facts={[
                    ['Zona', areaLabel(brigade)],
                    ['Responsable', responsible(brigade.id)?.name],
                  ]}
                  onDetails={() => showDetails(brigade.id)}
                  actions={
                    isRootAdmin(p.data.user) ? (
                      <>
                        <button
                          className="btn secondary"
                          disabled={p.busy || brigade.active === false}
                          onClick={() => setSelected(brigade)}
                        >
                          Cambiar responsable
                        </button>
                        <button
                          className="btn secondary"
                          disabled={p.busy}
                          onClick={() => {
                            setStatus(brigade);
                            setReason('');
                          }}
                        >
                          {brigade.active === false ? 'Habilitar' : 'Desactivar'}
                        </button>
                      </>
                    ) : undefined
                  }
                />
              ))}
            </Panel>
            <ListPagination
              page={safeBrigadePage}
              totalItems={filteredBrigades.length}
              pageSize={pageSize}
              onPageChange={setPage}
              itemLabel="brigadas"
            />
          </>
        ) : (
          <Panel>
            {!rows.length && (
              <p className="empty-inline">
                {current === 'pending'
                  ? 'No hay registros por revisar.'
                  : 'No hay registros revisados.'}
              </p>
            )}
            {rows.map((record) => (
              <AdminRecord
                key={record.id}
                name={record.profile?.name ?? 'Registro de brigada'}
                status={
                  current !== 'pending' && (
                    <Badge state={record.state === 'APPROVED' ? 'APROBADA' : 'RECHAZADA'} />
                  )
                }
                facts={[
                  ['Zona', areaLabel(record.profile)],
                  ['Solicitante', record.applicant.name],
                ]}
                detailLabel={current === 'pending' ? 'Revisar' : undefined}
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
              ...(registered
                ? ([['Estado', registered.active === false ? 'Desactivada' : 'Habilitada']] as [
                    string,
                    string,
                  ][])
                : []),
              ['Contacto', profile.contact ?? 'Sin dato'],
              [registered ? 'Responsable' : 'Solicitante', person?.name ?? 'Sin dato'],
              ['Usuario', person?.username ?? person?.email ?? 'Sin dato'],
              ['Zona de referencia', profile.zone || 'Sin dato'],
              ...(profile.administrativeArea
                ? ([
                    ['Departamento', profile.administrativeArea.departmentName],
                    ['Provincia', profile.administrativeArea.provinceName],
                    ['Distrito', profile.administrativeArea.districtName],
                  ] as [string, string | undefined][])
                : []),
              ...(admission
                ? ([['Registro', date(admission.createdAt)]] as [string, string][])
                : []),
            ]}
          />
          {members.length > 0 && (
            <section className="admin-detail-section">
              <h3>Equipo de la brigada</h3>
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
        <ResponderEditor
          title="Invitar a registrar una brigada"
          busy={p.busy}
          close={() => setInvite(false)}
        >
          <ResponderInviteForm {...p} kind="BRIGADE" />
        </ResponderEditor>
      )}
      {selected && (
        <ResponderEditor
          title="Cambiar responsable de brigada"
          busy={p.busy}
          close={() => setSelected(null)}
        >
          <BrigadeResponsibleChange {...p} brigade={selected} done={() => setSelected(null)} />
        </ResponderEditor>
      )}
      {rejected && (
        <ConfirmDialog
          title="Rechazar registro de brigada"
          label="Rechazar registro"
          confirmDisabled={!reason.trim()}
          busy={p.busy}
          danger
          onClose={() => setRejected(null)}
          onConfirm={async () => {
            try {
              await p.command('REVIEW_BRIGADE', { id: rejected.id, approve: false, reason });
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
      {status && (
        <ConfirmDialog
          title={status.active === false ? 'Habilitar brigada' : 'Desactivar brigada'}
          label={status.active === false ? 'Habilitar' : 'Desactivar'}
          confirmDisabled={!reason.trim()}
          danger={status.active !== false}
          busy={p.busy}
          onClose={() => setStatus(null)}
          onConfirm={async () => {
            try {
              await p.command('SET_BRIGADE_ACTIVE', {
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
        </ConfirmDialog>
      )}
    </>
  );
}
function BrigadeResponsibleChange(p: PageProps & { brigade: Brigade; done: () => void }) {
  const members =
    p.data.brigadeTeam?.filter(
      (m) => m.brigadeId === p.brigade.id && m.active && m.role === 'MEMBER' && m.person?.active,
    ) ?? [];
  const [method, setMethod] = useState(members.length ? 'member' : 'invite'),
    [membershipId, setMembershipId] = useState(''),
    [reason, setReason] = useState(''),
    [error, setError] = useState<unknown>();
  return (
    <div className="representative-change">
      <p>{p.brigade.name}</p>
      <label>
        Nueva persona responsable
        <select
          value={method}
          disabled={p.busy}
          onChange={(event) => setMethod(event.target.value)}
        >
          <option value="member" disabled={!members.length}>
            Una persona del equipo
          </option>
          <option value="invite">Invitar a otra persona</option>
        </select>
      </label>
      {method === 'invite' ? (
        <ResponderInviteForm {...p} kind="BRIGADE_RESPONSIBLE" brigadeId={p.brigade.id} />
      ) : (
        <form
          className="community-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (p.busy) return;
            try {
              await p.command('TRANSFER_BRIGADE_RESPONSIBLE', {
                brigadeId: p.brigade.id,
                membershipId,
                version: p.brigade.version ?? 1,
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
            Integrante del equipo
            <select
              required
              value={membershipId}
              onChange={(event) => setMembershipId(event.target.value)}
            >
              <option value="">Selecciona una persona</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.person?.name} · {m.person?.username ?? m.person?.email}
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
          <Alert>
            El responsable anterior conservará acceso de consulta. Los traslados siguen
            perteneciendo a la misma brigada.
          </Alert>
          <button className="btn primary" disabled={p.busy || !membershipId || !reason.trim()}>
            Confirmar cambio
          </button>
        </form>
      )}
    </div>
  );
}
