import AdminAccessNavigation from './AdminAccessNavigation';
import { AdminDetails, AdminRecord } from './AdminRecord';
import { lazy, Suspense, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { Admission, Commune, PageProps, User } from './types';
import { isRootAdmin } from './IdentityFields';
import { InviteForm, InvitationsList } from './CommunityPages';
import { ListPagination } from './ListPagination';
import { AdminDepartmentFilter } from './RegionScopeBar';
import { departmentLabel } from './peru-departments';
import { useWorkspaceFilter } from './WorkspaceControls';
import {
  Alert,
  Badge,
  ConfirmDialog,
  DetailDialog,
  ErrorBox,
  Header,
  Meta,
  Panel,
  date,
  formatPlace,
  tabKeys,
} from './ui';

const LocationPicker = lazy(() => import('./LocationPicker'));

const territory = (community?: Commune) =>
  community?.administrativeArea
    ? [
        formatPlace(community.administrativeArea.districtName),
        formatPlace(community.administrativeArea.provinceName),
        departmentLabel(
          community.administrativeArea.departmentCode,
          formatPlace(community.administrativeArea.departmentName),
        ),
      ]
        .filter((part, index, list) => Boolean(part) && list.indexOf(part) === index)
        .join(' · ')
    : formatPlace(community?.locality || community?.zone) || undefined;

function CommunityDetails({
  community,
  person,
  submittedAt,
  data,
  personLabel = 'Representante',
}: {
  community?: Commune;
  person?: User;
  submittedAt?: string;
  data: PageProps['data'];
  personLabel?: string;
}) {
  if (!community) return <p>No hay una ficha disponible.</p>;
  const area = community.administrativeArea;
  const members = data.team?.filter((m) => m.communeId === community.id && m.active) ?? [];
  return (
    <div className="admin-community-body">
      <div className="admin-community-summary">
        <section className="admin-community-map" aria-label="Ubicación de la comunidad">
          <p className="admin-community-territory">
            {territory(community) ?? 'Ubicación sin indicar'}
          </p>
          {area?.pointWithinReference === false && (
            <Alert tone="warning">
              Revisar ubicación: el punto está fuera del límite de referencia del distrito.
            </Alert>
          )}
          <Suspense
            fallback={
              <div className="admin-map-loading" role="status">
                Cargando mapa…
              </div>
            }
          >
            <LocationPicker point={community.position} map={data.map} administrativeArea={area} />
          </Suspense>
        </section>
        <section className="admin-community-person" aria-label="Datos de la comunidad">
          <dl>
            {community.active !== undefined && (
              <div>
                <dt>Estado</dt>
                <dd>{community.active === false ? 'Desactivada' : 'Habilitada'}</dd>
              </div>
            )}
            <div>
              <dt>{personLabel}</dt>
              <dd>{person?.name ?? 'Sin dato'}</dd>
            </div>
            {community.population != null && (
              <div>
                <dt>Población estimada</dt>
                <dd>{community.population.toLocaleString('es-PE')}</dd>
              </div>
            )}
          </dl>
          <details className="admin-registration-data">
            <summary>Datos del registro</summary>
            <Meta
              items={[
                ['Usuario', person?.username ?? person?.email ?? 'Sin dato'],
                ...(community.population == null
                  ? ([['Población estimada', 'Sin estimar']] as [string, string][])
                  : []),
                ...(area
                  ? ([
                      ['País', 'Perú'],
                      ['Departamento', area.departmentName],
                      ['Provincia', area.provinceName],
                      ['Distrito', area.districtName],
                    ] as [string, string | undefined][])
                  : []),
                ['Localidad o sector', community.locality || community.zone || 'Sin dato'],
                ['Referencia', community.geography?.reference ?? 'Sin dato'],
                ['Coordenadas', community.position.join(', ')],
                ...(submittedAt ? ([['Enviado', date(submittedAt)]] as [string, string][]) : []),
              ]}
            />
          </details>
        </section>
      </div>
      {members.length > 0 && (
        <details className="admin-registration-data">
          <summary>Equipo de la comunidad · {members.length}</summary>
          {members.map((m) => (
            <div className="admin-detail-person" key={m.id}>
              <div>
                <strong>{m.person?.name ?? 'Sin dato'}</strong>
                <small>{m.person?.username ?? m.person?.email}</small>
              </div>
              <span>{m.role === 'REPRESENTATIVE' ? 'Representante' : 'Integrante'}</span>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

export function AdminCommunities(p: PageProps) {
  const [department, setDepartment] = useWorkspaceFilter('department', '');
  const matchesDept = (code?: string) => !department || code === department;
  const pending =
    p.data.admissions?.filter(
      (a) => a.state === 'PENDING' && matchesDept(a.profile?.administrativeArea?.departmentCode),
    ) ?? [];
  const history =
    p.data.admissions
      ?.filter(
        (a) =>
          ['APPROVED', 'REJECTED'].includes(a.state) &&
          matchesDept(a.profile?.administrativeArea?.departmentCode),
      )
      .slice()
      .reverse() ?? [];
  const filteredCommunes = p.data.communes.filter((c) =>
    matchesDept(c.administrativeArea?.departmentCode),
  );
  const registeredCount = filteredCommunes.length;
  const defaultTab = pending.length === 0 && registeredCount > 0 ? 'registered' : 'pending';
  const [tab, selectTab] = useWorkspaceFilter('tab', defaultTab);
  const currentTab = ['pending', 'registered', 'invitations', 'history'].includes(tab)
    ? tab
    : defaultTab;
  const [inviting, setInviting] = useState(false),
    [detailId, setDetailId] = useState('');
  const [rejected, setRejected] = useState<Admission | null>(null),
    [reason, setReason] = useState(''),
    [error, setError] = useState<unknown>();
  const rows = currentTab === 'pending' ? pending : history;
  const detail = p.data.admissions?.find((a) => a.id === detailId);
  function showDetails(id: string) {
    setError(undefined);
    setDetailId(id);
  }
  function reject(admission: Admission) {
    setDetailId('');
    setRejected(admission);
    setReason('');
  }
  async function approve(admission: Admission) {
    try {
      await p.command('REVIEW_ADMISSION', { id: admission.id, approve: true });
      setDetailId('');
    } catch (error) {
      setError(error);
    }
  }
  const actions = (admission: Admission) => (
    <>
      <button className="btn secondary" disabled={p.busy} onClick={() => reject(admission)}>
        Rechazar
      </button>
      <button className="btn primary" disabled={p.busy} onClick={() => void approve(admission)}>
        Aprobar registro
      </button>
    </>
  );
  return (
    <>
      <Header
        title="Comunidades"
        action={
          <button className="btn primary" onClick={() => setInviting(true)}>
            <Plus size={17} />
            Invitar comunidad
          </button>
        }
      />
      <ErrorBox error={error} reveal={!detail} />
      <AdminAccessNavigation active="comunidades" />
      <AdminDepartmentFilter
        value={department}
        onChange={setDepartment}
        total={currentTab === 'registered' ? registeredCount : rows.length}
      />
      <div
        className="tabs registration-tabs"
        role="tablist"
        aria-label="Comunidades"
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
            id={`registration-tab-${value}`}
            role="tab"
            aria-label={count ? `${label} (${count})` : label}
            aria-controls="registration-content"
            aria-selected={currentTab === value}
            tabIndex={currentTab === value ? 0 : -1}
            className={currentTab === value ? 'active' : ''}
            onClick={() => {
              selectTab(value);
              setDetailId('');
            }}
          >
            {label}
            {count > 0 && <span aria-hidden="true">{count}</span>}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="registration-content"
        aria-labelledby={`registration-tab-${currentTab}`}
      >
        {currentTab === 'registered' ? (
          <RegisteredCommunities {...p} communes={filteredCommunes} />
        ) : currentTab === 'invitations' ? (
          <Panel>
            <InvitationsList {...p} includeClosed />
          </Panel>
        ) : (
          <Panel>
            {!rows.length && (
              <p className="empty-inline">
                {currentTab === 'pending'
                  ? 'No hay registros por revisar.'
                  : 'No hay registros revisados.'}
              </p>
            )}
            {rows.map((admission) => (
              <AdminRecord
                key={admission.id}
                name={admission.profile?.name ?? 'Registro de comunidad'}
                status={
                  currentTab !== 'pending' && (
                    <Badge state={admission.state === 'APPROVED' ? 'APROBADA' : 'RECHAZADA'} />
                  )
                }
                facts={[
                  ['Ubicación', territory(admission.profile)],
                  ['Población', admission.profile?.population],
                  ['Solicitante', admission.applicant.name],
                ]}
                notice={
                  admission.profile?.administrativeArea?.pointWithinReference === false && (
                    <p className="admin-record-notice">Ubicación por revisar</p>
                  )
                }
                detailLabel={currentTab === 'pending' ? 'Revisar' : undefined}
                onDetails={() => showDetails(admission.id)}
              />
            ))}
          </Panel>
        )}
      </div>
      {detail && (
        <AdminDetails
          title={detail.profile?.name ?? 'Detalle de comunidad'}
          className="admin-community-dialog"
          busy={p.busy}
          close={() => setDetailId('')}
        >
          <ErrorBox error={error} />
          <CommunityDetails
            community={detail.profile}
            person={detail.applicant}
            submittedAt={detail.createdAt}
            data={p.data}
            personLabel="Solicitante"
          />
          {detail.reason && <p className="admin-review-reason">{detail.reason}</p>}
          {detail.state === 'PENDING' && (
            <div className="admin-dialog-footer">{actions(detail)}</div>
          )}
        </AdminDetails>
      )}
      {inviting && (
        <DetailDialog
          className="form-dialog"
          label="Invitar a registrar una comunidad"
          busy={p.busy}
          onClose={() => setInviting(false)}
        >
          <div className="dialog-title">
            <h2>Invitar comunidad</h2>
            <button
              className="icon-btn"
              aria-label="Cerrar invitación"
              disabled={p.busy}
              onClick={() => setInviting(false)}
            >
              <X size={20} />
            </button>
          </div>
          <InviteForm {...p} kind="COMMUNITY" />
        </DetailDialog>
      )}
      {rejected && (
        <ConfirmDialog
          title={`Rechazar registro de ${rejected.profile?.name}`}
          busy={p.busy}
          confirmDisabled={!reason.trim()}
          danger
          label="Rechazar registro"
          onClose={() => setRejected(null)}
          onConfirm={async () => {
            try {
              await p.command('REVIEW_ADMISSION', { id: rejected.id, approve: false, reason });
              setRejected(null);
            } catch (e) {
              setError(e);
              setRejected(null);
            }
          }}
        >
          <label>
            Motivo del rechazo
            <textarea
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={2000}
            />
            <small>El solicitante podrá leerlo.</small>
          </label>
        </ConfirmDialog>
      )}
    </>
  );
}

function RegisteredCommunities(p: PageProps & { communes: Commune[] }) {
  const root = isRootAdmin(p.data.user);
  const [selected, setSelected] = useState<Commune | null>(null),
    [status, setStatus] = useState<Commune | null>(null),
    [reason, setReason] = useState(''),
    [error, setError] = useState<unknown>(),
    [detailId, setDetailId] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const safePage = Math.min(page, Math.max(1, Math.ceil(p.communes.length / pageSize)));
  const visible = p.communes.slice((safePage - 1) * pageSize, safePage * pageSize);
  const detail = p.data.communes.find((c) => c.id === detailId);
  const representative = (id: string) =>
    p.data.team?.find((m) => m.communeId === id && m.active && m.role === 'REPRESENTATIVE')?.person;
  return (
    <>
      <ErrorBox error={error} />
      <Panel>
        {!p.communes.length && (
          <p className="empty-inline">No hay comunidades registradas con ese criterio.</p>
        )}
        {visible.map((community) => (
          <AdminRecord
            key={community.id}
            name={community.name}
            status={
              <span className={`badge ${community.active === false ? 'neutral' : 'green'}`}>
                {community.active === false ? 'Desactivada' : 'Habilitada'}
              </span>
            }
            facts={[
              ['Ubicación', territory(community)],
              ['Población', community.population],
              ['Representante', representative(community.id)?.name],
            ]}
            onDetails={() => setDetailId(community.id)}
            actions={
              root ? (
                <>
                  <button
                    className="btn secondary"
                    disabled={p.busy || community.active === false}
                    onClick={() => setSelected(community)}
                  >
                    Cambiar representante
                  </button>
                  <button
                    className="btn secondary"
                    disabled={p.busy}
                    onClick={() => {
                      setError(undefined);
                      setStatus(community);
                      setReason('');
                    }}
                  >
                    {community.active === false ? 'Habilitar' : 'Desactivar'}
                  </button>
                </>
              ) : undefined
            }
          />
        ))}
      </Panel>
      <ListPagination
        page={safePage}
        totalItems={p.communes.length}
        pageSize={pageSize}
        onPageChange={setPage}
        itemLabel="comunidades"
      />
      {detail && (
        <AdminDetails
          title={detail.name}
          className="admin-community-dialog"
          close={() => setDetailId('')}
        >
          <CommunityDetails community={detail} person={representative(detail.id)} data={p.data} />
        </AdminDetails>
      )}
      {selected && (
        <DetailDialog
          className="form-dialog"
          label={`Cambiar representante de ${selected.name}`}
          busy={p.busy}
          onClose={() => setSelected(null)}
        >
          <div className="dialog-title">
            <h2>Cambiar representante</h2>
            <button
              className="icon-btn"
              aria-label="Cerrar cambio de representante"
              disabled={p.busy}
              onClick={() => setSelected(null)}
            >
              <X size={20} />
            </button>
          </div>
          <RepresentativeChange {...p} commune={selected} done={() => setSelected(null)} />
        </DetailDialog>
      )}
      {status && (
        <ConfirmDialog
          title={status.active === false ? 'Habilitar comunidad' : 'Desactivar comunidad'}
          label={status.active === false ? 'Habilitar' : 'Desactivar'}
          confirmDisabled={!reason.trim()}
          danger={status.active !== false}
          busy={p.busy}
          onClose={() => setStatus(null)}
          onConfirm={async () => {
            try {
              await p.command('SET_COMMUNE_ACTIVE', {
                id: status.id,
                version: status.version ?? 1,
                active: status.active === false,
                reason,
              });
              setStatus(null);
            } catch (err) {
              setError(err);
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
              ? 'La comunidad volverá a quedar disponible para operar si su representante está activo.'
              : 'Baja lógica reversible: se conserva todo el historial y solo procede sin aportes ni traslados pendientes.'}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

function RepresentativeChange(p: PageProps & { commune: Commune; done: () => void }) {
  const members =
    p.data.team?.filter(
      (m) => m.communeId === p.commune.id && m.active && m.role === 'COLLABORATOR',
    ) ?? [];
  const [method, setMethod] = useState(members.length ? 'member' : 'invite');
  const [membershipId, setMembershipId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<unknown>();
  return (
    <div className="representative-change">
      <p>{p.commune.name}</p>
      <label>
        Nueva persona representante
        <select value={method} disabled={p.busy} onChange={(e) => setMethod(e.target.value)}>
          <option value="member" disabled={!members.length}>
            Una persona del equipo
          </option>
          <option value="invite">Invitar a otra persona</option>
        </select>
      </label>
      {method === 'invite' ? (
        <InviteForm {...p} kind="REPRESENTATIVE" communeId={p.commune.id} />
      ) : (
        <form
          className="community-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (p.busy) return;
            try {
              await p.command('TRANSFER_REPRESENTATIVE', {
                communeId: p.commune.id,
                membershipId,
                version: p.commune.version,
                reason,
              });
              p.done();
            } catch (e) {
              setError(e);
            }
          }}
        >
          <ErrorBox error={error} />
          <label>
            Integrante del equipo
            <select required value={membershipId} onChange={(e) => setMembershipId(e.target.value)}>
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
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={2000}
            />
          </label>
          <Alert>El representante anterior conservará acceso de consulta.</Alert>
          <button className="btn primary" disabled={p.busy || !membershipId || !reason.trim()}>
            Confirmar cambio
          </button>
        </form>
      )}
    </div>
  );
}
