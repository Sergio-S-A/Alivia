import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Bell, CheckCheck, Settings, X } from 'lucide-react';
import { api, post } from './api';
import { useConstrainedNetwork } from './network-profile';
import type { Data } from './types';
import { Link, navigate, prefixes } from './ui';

export interface NotificationSummary {
  unreadCount: number;
  latestId: string | null;
  latestAt: string | null;
}

export interface NotificationRow {
  id: string;
  roleScope: string;
  organizationId: string | null;
  category: string;
  tone: 'info' | 'success' | 'warning' | 'urgent';
  title: string;
  body: string;
  href: string;
  readAt: string | null;
  createdAt: string;
}

interface NotificationListResponse {
  unreadCount: number;
  items: NotificationRow[];
}

function relativeTime(iso: string) {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSec < 60) return 'Ahora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Hace ${diffHours} h`;
  return new Date(parsed).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' });
}

export default function NotificationBell({ data }: { data: Data }) {
  const constrained = useConstrainedNetwork();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const summarySeqRef = useRef(0);
  const listSeqRef = useRef(0);
  const lastFocusCheckRef = useRef(0);

  const scopeKey = `${data.user.id}:${data.user.role}:${data.user.entityId ?? ''}`;
  const revision = data.workspace.revision;
  const profilePrefix = prefixes[data.user.role] ?? '/cuenta';
  const settingsPath = `${profilePrefix}/perfil#notificaciones`;

  const fetchSummary = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const seq = ++summarySeqRef.current;
    try {
      const summary = await api<NotificationSummary>('/notifications/summary');
      if (seq === summarySeqRef.current) {
        setUnreadCount(summary.unreadCount ?? 0);
      }
    } catch {
      // Non-blocking background badge check
    }
  }, []);

  const fetchList = useCallback(async () => {
    const seq = ++listSeqRef.current;
    setLoading(true);
    setLoadError('');
    try {
      const response = await api<NotificationListResponse>('/notifications?limit=25');
      if (seq === listSeqRef.current) {
        setItems(response.items ?? []);
        setUnreadCount(response.unreadCount ?? 0);
      }
    } catch {
      if (seq === listSeqRef.current) {
        setLoadError(
          'No pudimos cargar tus notificaciones. Revisa tu conexión e inténtalo de nuevo.',
        );
      }
    } finally {
      if (seq === listSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    summarySeqRef.current++;
    listSeqRef.current++;
    setOpen(false);
    setItems([]);
    void fetchSummary();
  }, [scopeKey, revision, fetchSummary]);

  useEffect(() => {
    const intervalMs = constrained ? 120_000 : 45_000;
    const timer = window.setInterval(() => {
      if (!document.hidden) void fetchSummary();
    }, intervalMs);
    const onVisibility = () => {
      if (!document.hidden) {
        void fetchSummary();
        if (open) void fetchList();
      }
    };
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocusCheckRef.current < 10_000) return;
      lastFocusCheckRef.current = now;
      void fetchSummary();
      if (open) void fetchList();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [constrained, fetchSummary, fetchList, open]);

  useEffect(() => {
    if (!open) return;
    void fetchList();
  }, [open, fetchList]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  function openItem(item: NotificationRow) {
    setOpen(false);
    if (!item.readAt) {
      const nowIso = new Date().toISOString();
      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, readAt: nowIso } : row)),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      void post<{ ok: boolean; unreadCount: number }>(
        `/notifications/${encodeURIComponent(item.id)}/read`,
        {},
      )
        .then((res) => setUnreadCount(res.unreadCount))
        .catch(() => {});
    }
    if (item.href.startsWith('/') && !item.href.startsWith('//')) {
      navigate(item.href);
    }
  }

  async function markAllRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await post('/notifications/read-all', {});
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((row) => ({ ...row, readAt: row.readAt ?? nowIso })));
      setUnreadCount(0);
    } catch {
      setLoadError('No pudimos marcar las notificaciones como leídas.');
    } finally {
      setMarkingAll(false);
    }
  }

  const badgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="notif-bell-btn"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={
          unreadCount > 0
            ? `Notificaciones (${unreadCount} ${unreadCount === 1 ? 'sin leer' : 'sin leer'})`
            : 'Notificaciones'
        }
        title="Notificaciones"
        onClick={() => setOpen((current) => !current)}
      >
        <Bell size={19} aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="notif-badge" aria-hidden="true">
            {badgeLabel}
          </span>
        )}
      </button>

      {open && (
        <section id={panelId} className="notif-panel" aria-label="Centro de notificaciones">
          <div className="notif-panel-head">
            <h2>Notificaciones</h2>
            <div className="notif-panel-actions">
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="notif-mark-all"
                  disabled={markingAll}
                  onClick={() => void markAllRead()}
                >
                  <CheckCheck size={15} aria-hidden="true" />
                  Marcar leídas
                </button>
              )}
              <button
                type="button"
                className="icon-btn notif-close-btn"
                aria-label="Cerrar notificaciones"
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                <X size={17} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="notif-panel-body">
            {loading && items.length === 0 ? (
              <p className="notif-empty" role="status">
                Cargando notificaciones…
              </p>
            ) : loadError ? (
              <div className="notif-error-box">
                <p>{loadError}</p>
                <button type="button" className="btn secondary" onClick={() => void fetchList()}>
                  Reintentar
                </button>
              </div>
            ) : items.length === 0 ? (
              <p className="notif-empty">
                No tienes notificaciones todavía. Aquí aparecerán los avisos importantes de tu
                espacio.
              </p>
            ) : (
              <ul className="notif-list">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`notif-item${item.readAt ? '' : ' is-unread'}`}
                      onClick={() => openItem(item)}
                    >
                      <span className="notif-dot" data-tone={item.tone} aria-hidden="true" />
                      <span className="notif-item-copy">
                        <strong className="notif-item-title">{item.title}</strong>
                        <span className="notif-item-body">{item.body}</span>
                        <time className="notif-item-time" dateTime={item.createdAt}>
                          {relativeTime(item.createdAt)}
                        </time>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="notif-panel-foot">
            <Link to={settingsPath} className="notif-settings-link" onClick={() => setOpen(false)}>
              <Settings size={15} aria-hidden="true" />
              Configurar notificaciones
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
