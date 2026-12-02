import './admin.css';
import { useEffect, useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { api } from './api';
import type { AdminActivityPage as ActivityData, PageProps } from './types';
import { isRootAdmin } from './IdentityFields';
import { ListPagination } from './ListPagination';
import { Empty, ErrorBox, Header, Panel, date, tabKeys } from './ui';
import { setWorkspaceFilters, useWorkspaceFilter } from './WorkspaceControls';

const operationCategories = [
  { value: '', label: 'Todos los movimientos' },
  { value: 'solicitudes', label: 'Solicitudes' },
  { value: 'aportes', label: 'Aportes' },
  { value: 'traslados', label: 'Traslados' },
  { value: 'entregas', label: 'Entregas' },
  { value: 'incidencias', label: 'Incidencias' },
  { value: 'inventario', label: 'Inventario' },
] as const;

export default function AdminActivityPage(p: PageProps) {
  const [rawScope, setScope] = useWorkspaceFilter('tab', 'access');
  const scope: 'access' | 'operation' = rawScope === 'operation' ? 'operation' : 'access';
  const [actorId] = useWorkspaceFilter('actor', '');
  const [category, setCategory] = useWorkspaceFilter('category', '');
  const [page, setPage] = useState(1);
  const [activity, setActivity] = useState<ActivityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [exporting, setExporting] = useState<'pdf' | 'xlsx' | null>(null);
  const [exportError, setExportError] = useState<unknown>(null);

  const root = isRootAdmin(p.data.user);

  async function exportActivity(format: 'pdf' | 'xlsx') {
    if (exporting) return;
    setExporting(format);
    setExportError(null);
    try {
      const params = new URLSearchParams({ format, scope });
      if (scope === 'access' && actorId) params.set('actorId', actorId);
      if (scope === 'operation' && category) params.set('category', category);
      const response = await fetch(`/api/admin/activity/export?${params.toString()}`, {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(
          body?.error || 'No pudimos generar el archivo de actividad. Intenta nuevamente.',
        );
      }
      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') ?? '';
      const match = disposition.match(/filename="([^"]+)"/);
      const filename =
        match?.[1] ?? `alivia-actividad-${scope === 'access' ? 'accesos' : 'operacion'}.${format}`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err);
    } finally {
      setExporting(null);
    }
  }

  useEffect(() => {
    setPage(1);
  }, [scope, actorId, category]);

  useEffect(() => {
    if (!root) return;
    let active = true;
    const params = new URLSearchParams({
      scope,
      page: String(page),
      pageSize: '20',
    });
    if (scope === 'access' && actorId) params.set('actorId', actorId);
    if (scope === 'operation' && category) params.set('category', category);

    const fetchActivity = (silent: boolean) => {
      if (!silent) setLoading(true);
      api<ActivityData>(`/admin/activity?${params.toString()}`)
        .then((result) => {
          if (!active) return;
          setActivity(result);
          setError(null);
        })
        .catch((err) => {
          if (!active || silent) return;
          setError(err);
        })
        .finally(() => {
          if (active && !silent) setLoading(false);
        });
    };

    fetchActivity(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) fetchActivity(true);
    }, 15_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) fetchActivity(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [root, scope, actorId, category, page, p.data.workspace?.revision]);

  if (!root) {
    return (
      <>
        <Header title="Actividad" />
        <Empty title="Esta sección está reservada al Superadministrador titular" />
      </>
    );
  }

  const summaries = activity?.actorSummaries ?? [];
  const items = activity?.items ?? [];
  const total = activity?.total ?? 0;

  return (
    <>
      <Header
        title="Actividad"
        action={
          <div className="activity-export-actions">
            <button
              type="button"
              className="btn secondary"
              disabled={exporting !== null}
              onClick={() => void exportActivity('xlsx')}
            >
              <FileSpreadsheet size={16} aria-hidden="true" />
              {exporting === 'xlsx' ? 'Exportando…' : 'Exportar Excel'}
            </button>
            <button
              type="button"
              className="btn secondary"
              disabled={exporting !== null}
              onClick={() => void exportActivity('pdf')}
            >
              <FileText size={16} aria-hidden="true" />
              {exporting === 'pdf' ? 'Exportando…' : 'Exportar PDF'}
            </button>
          </div>
        }
      />

      <div
        className="tabs registration-tabs"
        role="tablist"
        aria-label="Tipo de actividad"
        onKeyDown={tabKeys}
      >
        {(
          [
            ['access', 'Gestión de accesos'],
            ['operation', 'Operación'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            id={`activity-tab-${value}`}
            role="tab"
            aria-controls="activity-panel"
            aria-selected={scope === value}
            tabIndex={scope === value ? 0 : -1}
            className={scope === value ? 'active' : ''}
            onClick={() => setScope(value)}
          >
            {label}
          </button>
        ))}
      </div>

      <section id="activity-panel" role="tabpanel" aria-labelledby={`activity-tab-${scope}`}>
        <ErrorBox error={exportError ?? error} />

        {scope === 'access' && summaries.length > 0 && (
          <div className="activity-actor-strip" aria-label="Resumen por administrador y gestor">
            <button
              type="button"
              className={`activity-actor-card${!actorId ? ' is-selected' : ''}`}
              onClick={() => setWorkspaceFilters({ actor: '' })}
            >
              <div className="activity-actor-head">
                <strong>Todos</strong>
                <span className="badge neutral">{summaries.length} cuentas</span>
              </div>
              <p className="activity-actor-counts">
                {summaries.reduce((acc, s) => acc + s.approvals, 0)} aprob. ·{' '}
                {summaries.reduce((acc, s) => acc + s.rejections, 0)} rech. ·{' '}
                {summaries.reduce((acc, s) => acc + s.invitations, 0)} invit.
              </p>
            </button>
            {summaries.map((person) => {
              const selected = actorId === person.id;
              return (
                <button
                  type="button"
                  key={person.id}
                  className={`activity-actor-card${selected ? ' is-selected' : ''}`}
                  onClick={() => setWorkspaceFilters({ actor: selected ? '' : person.id })}
                >
                  <div className="activity-actor-head">
                    <strong>{person.name}</strong>
                    <span
                      className={`badge ${
                        person.state !== 'ACTIVE'
                          ? 'amber'
                          : person.adminLevel === 'ROOT'
                            ? 'teal'
                            : 'neutral'
                      }`}
                    >
                      {person.adminLevel === 'ROOT' ? 'Superadmin' : 'Gestor'}
                    </span>
                  </div>
                  <small className="activity-actor-user">@{person.username}</small>
                  <p className="activity-actor-counts">
                    {person.approvals} aprob. · {person.rejections} rech. · {person.invitations}{' '}
                    invit.
                  </p>
                </button>
              );
            })}
          </div>
        )}

        {scope === 'operation' && (
          <div className="activity-filters">
            <label>
              Categoría
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                {operationCategories.map((opt) => (
                  <option key={opt.value || 'all'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <p className="admin-account-summary" role="status">
          {loading && !activity
            ? 'Cargando movimientos…'
            : total === 0
              ? 'Sin movimientos registrados en esta vista.'
              : `${total.toLocaleString('es-PE')} ${total === 1 ? 'movimiento' : 'movimientos'}`}
        </p>

        <Panel>
          {!loading && !items.length && (
            <p className="empty-inline">
              {scope === 'access'
                ? 'Aún no hay movimientos administrativos con este filtro.'
                : 'Aún no hay movimientos operativos registrados.'}
            </p>
          )}
          {items.map((item) => (
            <article className="activity-row" key={item.id}>
              <div className="activity-row-main">
                <div className="activity-row-top">
                  <span className={`badge ${item.tone}`}>{item.actionLabel}</span>
                  <time className="activity-time" dateTime={item.occurredAt}>
                    {date(item.occurredAt)}
                  </time>
                </div>
                <p className="activity-summary">{item.summary}</p>
                {item.detail && <p className="activity-detail">{item.detail}</p>}
              </div>
              <div className="activity-row-actor">
                <strong>{item.actorName}</strong>
                <small>{item.actorRoleLabel}</small>
              </div>
            </article>
          ))}
        </Panel>

        {activity && activity.total > activity.pageSize && (
          <ListPagination
            page={activity.page}
            totalItems={activity.total}
            pageSize={activity.pageSize}
            onPageChange={setPage}
            itemLabel="movimientos"
          />
        )}
      </section>
    </>
  );
}
