import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { DetailDialog } from './ui';

export function AdminRecord({
  name,
  status,
  facts,
  actions,
  onDetails,
  notice,
  detailLabel = 'Ver detalles',
}: {
  name: string;
  status?: ReactNode;
  facts: [string, ReactNode][];
  actions?: ReactNode;
  onDetails: () => void;
  notice?: ReactNode;
  detailLabel?: string;
}) {
  return (
    <article className="admin-record">
      <div className="admin-record-main">
        <div className="admin-record-heading">
          <h2>{name}</h2>
          {status}
        </div>
        <dl className="admin-record-facts">
          {facts
            .filter(([, value]) => value !== undefined && value !== null && value !== '')
            .map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
        {notice}
      </div>
      <div className="admin-record-actions">
        <button
          type="button"
          className="btn secondary"
          aria-label={`${detailLabel}: ${name}`}
          onClick={onDetails}
        >
          {detailLabel}
        </button>
        {actions}
      </div>
    </article>
  );
}

export function AdminDetails({
  title,
  busy = false,
  close,
  children,
  className = '',
}: {
  title: string;
  busy?: boolean;
  close: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <DetailDialog
      label={title}
      className={`admin-details-dialog ${className}`}
      busy={busy}
      onClose={close}
    >
      <div className="dialog-title">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Cerrar detalles"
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
