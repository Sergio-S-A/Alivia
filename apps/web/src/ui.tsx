import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type MouseEvent,
} from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import type { Data, Line, Dispatch, Receipt, Audit, User } from './types';
import { ApiError } from './api';
import { emergencyLink } from './emergency-context';
import { lockScroll } from './scroll-lock';
import { publicTrackingCode } from '@alivia/contracts/public-code.mjs';

export function shortCode(
  code: string | undefined,
  kind: 'request' | 'dispatch' = 'request',
  id?: string,
) {
  if (!code) return '';
  if (code.length > 16 && /^(?:ALV|ENV)-[A-F0-9]{16,}$/i.test(code)) {
    return id ? publicTrackingCode(kind, id) : code.slice(0, 10);
  }
  return code;
}

const PLACE_LOWER_WORDS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'en']);

export function formatPlace(raw?: string | null) {
  if (!raw) return '';
  return raw
    .split('·')
    .map((segment) => {
      const text = segment.trim();
      if (!text) return '';
      if (text !== text.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]/.test(text)) return text;
      return text
        .toLocaleLowerCase('es')
        .split(/\s+/)
        .map((word, idx) =>
          idx > 0 && PLACE_LOWER_WORDS.has(word)
            ? word
            : word.charAt(0).toLocaleUpperCase('es') + word.slice(1),
        )
        .join(' ');
    })
    .filter(Boolean)
    .join(' · ');
}

export const roleNames = {
  COM: 'Representante de comunidad',
  ONG: 'Responsable de ONG',
  BRI: 'Responsable de brigada',
  DC: 'Defensa Civil',
  ADMIN: 'Superadmin',
  PENDING: 'Cuenta personal',
};
export const roleLabel = (user: User) =>
  user.role === 'COM' && user.communityRole === 'COLLABORATOR'
    ? 'Integrante del equipo'
    : user.role === 'ONG' && user.ngoRole === 'MEMBER'
      ? 'Integrante de ONG'
      : user.role === 'BRI' && user.brigadeRole === 'MEMBER'
        ? 'Integrante de brigada'
        : roleNames[user.role];
export const WorkspaceRefreshContext = createContext<{
  refresh: () => void;
  refreshing: boolean;
  checkedAt: Date | null;
  unavailable: boolean;
  emergencyFilter?: ReactNode;
  emergencyLabel?: string;
} | null>(null);
export const OperationResultContext = createContext<((message: string) => void) | null>(null);
export const prefixes = {
  COM: '/comuna',
  ONG: '/ong',
  BRI: '/brigada',
  DC: '/defensa-civil',
  ADMIN: '/admin',
  PENDING: '/cuenta',
};
let routerNavigate: ((path: string, replace: boolean) => void) | undefined;
export function configureNavigation(go: (path: string, replace: boolean) => void) {
  routerNavigate = go;
}
export function navigate(path: string, replace = false) {
  if (routerNavigate) routerNavigate(path, replace);
  else {
    window.history[replace ? 'replaceState' : 'pushState']({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}
export function Link({
  to,
  children,
  className = '',
  onClick,
  ...props
}: {
  to: string;
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  title?: string;
  'aria-label'?: string;
  'aria-current'?: 'page' | 'location';
}) {
  to = emergencyLink(to);
  function click(e: MouseEvent<HTMLAnchorElement>) {
    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      navigate(to);
      onClick?.();
    }
  }
  return (
    <a href={to} className={className} onClick={click} {...props}>
      {children}
    </a>
  );
}
export function date(value?: string, short = false) {
  return value
    ? new Intl.DateTimeFormat('es-PE', {
        dateStyle: short ? 'short' : 'medium',
        ...(short ? {} : { timeStyle: 'short' as const }),
        timeZone: 'America/Lima',
      }).format(new Date(value))
    : '—';
}
export function day(value: string) {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'America/Lima',
  }).format(new Date(value));
}
export const num = (value: number) => new Intl.NumberFormat('es-PE').format(value);
export const productName = (d: Data, id: string) => d.products.find((p) => p.id === id)?.name ?? id;
export const unit = (d: Data, id: string) => d.products.find((p) => p.id === id)?.unit ?? '';
export const communeName = (d: Data, id: string) =>
  d.communes.find((c) => c.id === id)?.name ?? 'Comunidad';
export const ngoName = (d: Data, id: string) => d.ngos.find((n) => n.id === id)?.name ?? 'ONG';
export function lineSummary(d: Data, lines: Line[]) {
  return lines
    .map((l) => `${num(l.quantity)} ${unit(d, l.productId)} · ${productName(d, l.productId)}`)
    .join(' / ');
}
const labels: Record<string, string> = {
  PREPARACION_PENDIENTE: 'Preparación pendiente',
  RECEPCION_PARCIAL: 'Conteo en curso',
  EXPIRADA: 'Plazo vencido',
  LIBERADA: 'Reserva liberada',
  CANCELADO: 'Cancelado',
  RETIRO_IMPOSIBLE: 'Retiro imposible',
  INTERRUMPIDO: 'Traslado interrumpido',
  DEVUELTO: 'Devuelto al acopio',
  CONCILIADO: 'Custodia conciliada',
  CUARENTENA: 'En cuarentena',
  DANADO: 'Dañado',
  CONCILIACION: 'En cierre',
  PRESENTADA: 'Presentada',
  EN_ATENCION: 'En atención',
  ATENDIDA: 'Atendida',
  PARCIAL: 'Atención parcial',
  PENDIENTE: 'Por revisar',
  APROBADA: 'Aprobada',
  AJUSTADA_Y_APROBADA: 'Aprobada parcialmente',
  RECHAZADA: 'Rechazada',
  INVALIDADA: 'Invalidada',
  RESERVADA: 'Por autorizar',
  SALIDA_AUTORIZADA: 'Salida autorizada',
  AUTORIZADO: 'Por retirar',
  EN_ENTREGA: 'En traslado',
  EN_TRANSITO: 'En traslado',
  LLEGADA_REGISTRADA: 'Llegada registrada',
  RECIBIDA: 'Recibida conforme',
  CON_INCIDENCIA: 'Con incidencia',
  CON_OBSERVACIONES: 'Con observaciones',
  CONFORME: 'Conforme',
  ACTIVA: 'En curso',
  FINALIZADA: 'Finalizado',
  Alta: 'Prioridad alta',
  Media: 'Prioridad media',
  Baja: 'Prioridad baja',
  SIN_EVALUAR: 'Riesgo sin evaluar',
  ALTO: 'Riesgo alto',
  MEDIO: 'Riesgo medio',
  BAJO: 'Riesgo bajo',
  APTO: 'Utilizable',
  VENCIDO: 'Vencido',
};
export function Badge({ state }: { state: string }) {
  const success = [
    'ATENDIDA',
    'APROBADA',
    'RECIBIDA',
    'CONFORME',
    'FINALIZADA',
    'BAJO',
    'Baja',
    'APTO',
  ].includes(state);
  const danger = [
    'INTERRUMPIDO',
    'RETIRO_IMPOSIBLE',
    'DANADO',
    'RECHAZADA',
    'INVALIDADA',
    'ALTO',
    'Alta',
    'VENCIDO',
  ].includes(state);
  const warning = [
    'PARCIAL',
    'AJUSTADA_Y_APROBADA',
    'RESERVADA',
    'AUTORIZADO',
    'PENDIENTE',
    'CON_INCIDENCIA',
    'CON_OBSERVACIONES',
    'MEDIO',
    'Media',
  ].includes(state);
  return (
    <span className={`badge ${success ? 'green' : danger ? 'red' : warning ? 'amber' : 'teal'}`}>
      {labels[state] ?? state}
    </span>
  );
}
export function Header({
  title,
  description,
  eyebrow,
  action,
  back,
  filters,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  action?: ReactNode;
  back?: string;
  filters?: ReactNode;
}) {
  return (
    <header className={`page-heading${back ? ' has-back' : ''}`}>
      <div className={`heading-row ${!action ? 'heading-row-compact' : ''}`}>
        <div className="heading-title-wrap">
          {back && (
            <Link to={back} className="back" aria-label="Volver">
              <ArrowLeft size={18} aria-hidden="true" />
              <span>Volver</span>
            </Link>
          )}
          <div>
            {eyebrow && <div className="eyebrow">{eyebrow}</div>}
            <h1>{title}</h1>
            {description && <p>{description}</p>}
          </div>
        </div>
        {action && <div className="heading-action">{action}</div>}
      </div>
      {filters ? (
        <div className="heading-filters">
          <EmergencyPicker />
          {filters}
        </div>
      ) : (
        <EmergencyPicker />
      )}
    </header>
  );
}
/** Keeps the emergency selector one tap away without displacing the screen's main task. */
function EmergencyPicker() {
  const workspace = useContext(WorkspaceRefreshContext);
  if (!workspace?.emergencyFilter) return null;
  if (!workspace.emergencyLabel) return workspace.emergencyFilter;
  return (
    <details className="heading-emergency">
      <summary>
        Emergencia: <strong>{workspace.emergencyLabel}</strong>
      </summary>
      {workspace.emergencyFilter}
    </details>
  );
}
export function Panel({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {title && (
        <div className="panel-heading">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Info size={25} />
      </div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
export function Alert({
  children,
  tone = 'info',
}: {
  children: ReactNode;
  tone?: 'info' | 'warning' | 'error' | 'success';
}) {
  return (
    <div className={`alert ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {tone === 'error' || tone === 'warning' ? <AlertCircle size={19} /> : <Info size={19} />}
      <div>{children}</div>
    </div>
  );
}
export function ErrorBox({ error, reveal = true }: { error: unknown; reveal?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [dismissed, setDismissed] = useState<unknown>(null);
  useEffect(() => {
    if (!error || error === dismissed || !reveal) return;
    const frame = requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [error, dismissed, reveal]);
  return error && error !== dismissed ? (
    <div ref={ref} tabIndex={-1} className="error-feedback">
      <Alert tone="error">
        {error instanceof Error ? error.message : 'Revisa los datos e inténtalo nuevamente.'}
      </Alert>
      <button type="button" aria-label="Cerrar aviso de error" onClick={() => setDismissed(error)}>
        <X size={18} />
      </button>
    </div>
  ) : null;
}
export function FieldError({ error, field }: { error: unknown; field: string }) {
  const message = error instanceof ApiError ? error.fields[field] : null;
  return message ? (
    <span id={`error-${field}`} className="field-error" role="alert">
      {message}
    </span>
  ) : null;
}
export function Kpis({
  items,
}: {
  items: { label: string; value: number | string; hint?: string; icon: ReactNode; tone?: string }[];
}) {
  return (
    <div className="kpis">
      {items.map((i) => (
        <div className="kpi" key={i.label}>
          <div className={`kpi-icon ${i.tone ?? ''}`}>{i.icon}</div>
          <div className="kpi-label">{i.label}</div>
          <strong>{typeof i.value === 'number' ? num(i.value) : i.value}</strong>
          {i.hint && <span>{i.hint}</span>}
        </div>
      ))}
    </div>
  );
}
export function Table({
  columns,
  children,
  className = '',
}: {
  columns: string[];
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`table-wrap ${className}`}>
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function Cell({
  label,
  children,
  className = '',
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <td data-label={label} className={className}>
      {children}
    </td>
  );
}
export function LineTable({
  data,
  lines,
  label = 'Cantidad',
}: {
  data: Data;
  lines: Line[];
  label?: string;
}) {
  return (
    <Table columns={['Producto', 'Unidad', label]}>
      {lines.map((l) => (
        <tr key={l.productId}>
          <Cell label="Producto">
            <strong>{productName(data, l.productId)}</strong>
          </Cell>
          <Cell label="Unidad">{unit(data, l.productId)}</Cell>
          <Cell label={label} className="numeric">
            {num(l.quantity)}
          </Cell>
        </tr>
      ))}
    </Table>
  );
}
export function LineItems({ data, lines }: { data: Data; lines: Line[] }) {
  return (
    <ul className="line-items">
      {lines.map((l) => (
        <li key={l.productId}>
          <strong>{num(l.quantity)}</strong>
          <span>
            {productName(data, l.productId)} <small>{unit(data, l.productId)}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}
function useDialog(resultFocus: 'global' | 'local' = 'global') {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const focus = document.activeElement as HTMLElement | null,
      scrollY = window.scrollY;
    const releaseScroll = lockScroll(document.body);
    const previousResult = document
      .querySelector('.operation-result')
      ?.getAttribute('data-result-version');
    const sourceLocation = window.location.pathname + window.location.search;
    ref.current?.showModal();
    if (resultFocus === 'global') window.scrollTo(0, 0);
    return () => {
      ref.current?.close();
      releaseScroll();
      const result = document.querySelector<HTMLElement>('.operation-result');
      if (
        resultFocus === 'global' &&
        result &&
        result.getAttribute('data-result-version') !== previousResult &&
        !document.querySelector('dialog[open]')
      ) {
        result.focus({ preventScroll: true });
        result.scrollIntoView({ block: 'start', behavior: 'auto' });
      } else if (sourceLocation === window.location.pathname + window.location.search) {
        window.scrollTo(0, scrollY);
        if (focus?.isConnected) focus.focus({ preventScroll: true });
      }
    };
  }, []);
  return ref;
}
function clickedDialogBackdrop(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget || (event.clientX === 0 && event.clientY === 0))
    return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}
export function DetailDialog({
  label,
  children,
  onClose,
  busy = false,
  className = '',
  resultFocus = 'global',
}: {
  label: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  className?: string;
  resultFocus?: 'global' | 'local';
}) {
  const ref = useDialog(resultFocus);
  return (
    <dialog
      ref={ref}
      className={`detail-dialog ${className}`}
      aria-label={label}
      onClick={(event) => {
        if (!busy && clickedDialogBackdrop(event)) onClose();
      }}
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else onClose();
      }}
    >
      {children}
    </dialog>
  );
}
export function ConfirmDialog({
  title,
  children,
  label = 'Confirmar',
  cancelLabel = 'Volver a revisar',
  showCancel = true,
  busy,
  onConfirm,
  onClose,
  danger = false,
  confirmDisabled = false,
  resultFocus = 'global',
}: {
  title: string;
  children: ReactNode;
  label?: string;
  cancelLabel?: string;
  showCancel?: boolean;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
  danger?: boolean;
  confirmDisabled?: boolean;
  resultFocus?: 'global' | 'local';
}) {
  const ref = useDialog(resultFocus);
  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      onClick={(event) => {
        if (!busy && clickedDialogBackdrop(event)) onClose();
      }}
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else onClose();
      }}
      aria-labelledby="confirm-title"
    >
      <div className="confirm-dialog-header">
        <h2 id="confirm-title">{title}</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Cerrar"
          onClick={onClose}
          disabled={busy}
        >
          <X size={18} />
        </button>
      </div>
      <div className="dialog-content">{children}</div>
      <div className="form-actions">
        {showCancel && (
          <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </button>
        )}
        <button
          type="button"
          className={`btn ${danger ? 'danger' : 'primary'}`}
          onClick={onConfirm}
          disabled={busy || confirmDisabled}
        >
          {busy ? <Loader2 className="spin" size={16} /> : <CheckCircle2 size={16} />}{' '}
          {busy ? 'Guardando…' : label}
        </button>
      </div>
    </dialog>
  );
}
export function Flow({ dispatch, receipt }: { dispatch?: Dispatch; receipt?: Receipt }) {
  const stage =
    receipt && receipt.final !== false
      ? 4
      : dispatch?.arrivedAt
        ? 3
        : dispatch?.withdrawnAt
          ? 2
          : dispatch
            ? 1
            : 0;
  return (
    <ol className="flow">
      {[
        'Aporte reservado',
        'Salida autorizada',
        'Retiro físico',
        'Llegada registrada',
        'Recepción confirmada',
      ].map((s, i) => (
        <li key={s} className={i <= stage ? 'done' : ''}>
          <span>{i <= stage ? <CheckCircle2 size={16} /> : i + 1}</span>
          <small>{s}</small>
        </li>
      ))}
    </ol>
  );
}
export function Meta({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="meta-grid">
      {items.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function ActionLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="row-link">
      {children}
      <ArrowRight size={15} />
    </Link>
  );
}
const eventLabels: Record<string, string> = {
  SOLICITUD_PRESENTADA: 'Solicitud presentada',
  MATCHING_PROPUESTO: 'Propuesta generada por el sistema',
  PROPUESTA_INVALIDADA: 'Propuesta reemplazada',
  PROPUESTA_RECHAZADA: 'Aporte rechazado',
  PROPUESTA_APROBADA_Y_RESERVADA: 'Aporte confirmado y reservado',
  SALIDA_AUTORIZADA: 'Salida autorizada',
  RETIRO_COMPLETO_CONFIRMADO: 'Retiro completo confirmado',
  LLEGADA_REGISTRADA: 'Llegada al destino',
  RECEPCION_CONFORME: 'Recepción conforme',
  RECEPCION_CON_OBSERVACIONES: 'Recepción con observaciones',
  EMERGENCIA_FINALIZADA: 'Evento de fin de emergencia',
  INGRESO_INVENTARIO: 'Ingreso al inventario',
  AJUSTE_INVENTARIO: 'Ajuste de inventario',
  SALIDA_FISICA_INVENTARIO: 'Salida física del inventario',
};
export function Timeline({ events, data }: { events: Audit[]; data: Data }) {
  return (
    <ol className="timeline">
      {events.map((e) => (
        <li key={e.id}>
          <div className="timeline-dot" />
          <div>
            <strong>{eventLabels[e.type] ?? 'Actividad registrada'}</strong>
            <p>
              {e.actor} · {date(e.at)}
            </p>
            {typeof e.detail === 'object' && e.detail.lines && (
              <small>
                {e.detail.lines
                  .map(
                    (l) =>
                      `${productName(data, l.productId)}: ${l.conforming ?? l.quantity} ${unit(data, l.productId)}`,
                  )
                  .join(' · ')}
              </small>
            )}
            {typeof e.detail === 'object' && e.detail.reason && <small>{e.detail.reason}</small>}
            {typeof e.detail === 'object' && e.detail.before !== undefined && (
              <small>
                {e.detail.before} → {e.detail.after}{' '}
                {e.detail.productId && unit(data, e.detail.productId)}
              </small>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function tabKeys(event: React.KeyboardEvent<HTMLElement>) {
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
  const buttons = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  );
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const index =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : (current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
  event.preventDefault();
  buttons[index]?.focus();
  buttons[index]?.click();
}
