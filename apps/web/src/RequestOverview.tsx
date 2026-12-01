import './request-detail.css';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { Balance, Data, Dispatch, Request } from './types';
import { Link, num, productName, unit } from './ui';
import { communityRequestStages, communityRequestStep } from './request-progress';
import { ListPagination } from './ListPagination';

const PRODUCTS_PAGE_SIZE = 10;

export interface RequestOverviewProps {
  data: Data;
  request: Request;
  dispatch?: Dispatch;
  deliveryTo?: string;
  extraMain?: ReactNode;
  aside?: ReactNode;
}

export default function RequestOverview({
  data,
  request,
  dispatch,
  deliveryTo,
  extraMain,
  aside,
}: RequestOverviewProps) {
  const step = communityRequestStep(data, request, dispatch);
  const stages = communityRequestStages(data, request, dispatch);
  const incident = dispatch?.incidents?.at(-1);
  const [tracking, setTracking] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const productsId = useId();
  const needsAttention = step.tone === 'action' || step.tone === 'warning';

  const filteredBalance = useMemo(() => {
    const cleaned = query.trim().toLocaleLowerCase('es');
    if (!cleaned) return request.balance;
    return request.balance.filter(line =>
      `${productName(data, line.productId)} ${unit(data, line.productId)}`
        .toLocaleLowerCase('es')
        .includes(cleaned),
    );
  }, [data, query, request.balance]);

  const totalPages = Math.max(1, Math.ceil(filteredBalance.length / PRODUCTS_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleLines = useMemo(() => {
    const start = (currentPage - 1) * PRODUCTS_PAGE_SIZE;
    return filteredBalance.slice(start, start + PRODUCTS_PAGE_SIZE);
  }, [filteredBalance, currentPage]);

  const showSearch = request.balance.length > PRODUCTS_PAGE_SIZE;
  const packageTotals = useMemo(() => {
    const requested = request.balance.reduce((sum, l) => sum + l.requested, 0);
    const receivedCapped = request.balance.reduce((sum, l) => sum + Math.min(l.received, l.requested), 0);
    const received = request.balance.reduce((sum, l) => sum + l.received, 0);
    const committedCapped = request.balance.reduce(
      (sum, l) => sum + Math.min(Math.max(l.approved, l.received), l.requested),
      0,
    );
    const committed = request.balance.reduce((sum, l) => sum + Math.max(l.approved, l.received), 0);
    const receivedPct = requested > 0 ? Math.min(100, Math.round((receivedCapped / requested) * 100)) : 0;
    const committedPct = requested > 0 ? Math.min(100, Math.round((committedCapped / requested) * 100)) : 0;
    const extra = Math.max(0, Math.max(committed, received) - requested);
    return { requested, received, committed, receivedPct, committedPct, extra };
  }, [request.balance]);

  const stepCard = (
    <section
      className={`request-step ${needsAttention ? step.tone : 'quiet'}`}
      aria-label="Siguiente paso"
    >
      <div>
        <h2>{step.title}</h2>
        <p>{step.detail}</p>
      </div>
      {step.deliveryAction && deliveryTo && (
        <Link
          className={`btn ${step.tone === 'action' ? 'primary' : 'secondary'}`}
          to={deliveryTo}
        >
          {step.deliveryAction}
        </Link>
      )}
    </section>
  );

  const productsCard = (
    <section className="request-card request-products" aria-label="Productos solicitados">
      <div className="request-products-heading">
        <div>
          <h2>Productos solicitados</h2>
          <span className="request-products-count">
            {request.balance.length}{' '}
            {request.balance.length === 1 ? 'producto' : 'productos'}
          </span>
        </div>
        {showSearch && (
          <label className="request-products-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={event => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Filtrar producto…"
              aria-label="Filtrar productos de la solicitud"
            />
            {query && (
              <button
                type="button"
                className="request-products-clear"
                aria-label="Limpiar filtro"
                onClick={() => {
                  setQuery('');
                  setPage(1);
                }}
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </label>
        )}
      </div>

      {packageTotals.requested > 0 && (
        <div
          className="request-global-progress"
          aria-label={`Avance global del paquete: ${packageTotals.receivedPct}% recibido, ${packageTotals.committedPct}% cubierto`}
        >
          <div className="request-global-progress-head">
            <span>Avance del paquete</span>
            <strong>{packageTotals.receivedPct}% recibido</strong>
          </div>
          <div className="request-progress-track">
            <span
              className="request-progress-committed"
              style={{ width: `${packageTotals.committedPct}%` }}
            />
            <span
              className="request-progress-received"
              style={{ width: `${packageTotals.receivedPct}%` }}
            />
          </div>
          <div className="request-progress-meta">
            <span>
              {num(packageTotals.received)}/{num(packageTotals.requested)} u. recibidas
            </span>
            {packageTotals.committedPct > packageTotals.receivedPct && (
              <span>{packageTotals.committedPct}% en curso</span>
            )}
            {packageTotals.extra > 0 && (
              <span className="request-progress-extra">+{num(packageTotals.extra)} extra</span>
            )}
          </div>
        </div>
      )}

      {visibleLines.length === 0 ? (
        <p className="request-products-empty">
          No hay productos que coincidan con “{query}”.
        </p>
      ) : (
        <ul id={productsId} className="request-compact-list">
          {visibleLines.map(line => (
            <RequestProduct
              key={line.productId}
              data={data}
              line={line}
              tracking={tracking}
            />
          ))}
        </ul>
      )}

      {filteredBalance.length > PRODUCTS_PAGE_SIZE && (
        <div className="request-products-pagination">
          <ListPagination
            page={currentPage}
            totalItems={filteredBalance.length}
            pageSize={PRODUCTS_PAGE_SIZE}
            onPageChange={setPage}
            itemLabel="productos"
          />
        </div>
      )}

      <button
        type="button"
        className="request-tracking-toggle"
        aria-expanded={tracking}
        aria-controls={productsId}
        onClick={() => setTracking(!tracking)}
      >
        <ChevronDown size={16} aria-hidden="true" />
        {tracking ? 'Ocultar desglose completo' : 'Ver desglose completo'}
      </button>
    </section>
  );

  return (
    <div className="request-detail">
      <ol className="request-stages" aria-label="Avance de la solicitud">
        {stages.map((stage, index) => (
          <li
            key={stage.key}
            className={`is-${stage.status}`}
            aria-current={stage.status === 'current' ? 'step' : undefined}
          >
            <span className="request-stage-node" aria-hidden="true">
              {stage.status === 'done' ? <Check size={13} strokeWidth={2.8} /> : index + 1}
            </span>
            <span className="request-stage-label">{stage.label}</span>
          </li>
        ))}
      </ol>

      {aside ? (
        <div className="community-case-grid">
          <div className="community-case-main">
            {productsCard}
            {extraMain}
            {incident && (
              <details
                className="request-incident"
                open={dispatch?.state === 'INTERRUMPIDO'}
              >
                <summary>Incidencia registrada</summary>
                <p>{incident.reason}</p>
                <small>{incident.location}</small>
              </details>
            )}
          </div>
          <aside className="community-case-aside" aria-label="Acciones y seguimiento">
            {stepCard}
            {aside}
          </aside>
        </div>
      ) : (
        <>
          {stepCard}
          <div className="request-detail-grid community-request-detail">{productsCard}</div>
          {extraMain}
          {incident && (
            <details className="request-incident" open={dispatch?.state === 'INTERRUMPIDO'}>
              <summary>Incidencia registrada</summary>
              <p>{incident.reason}</p>
              <small>{incident.location}</small>
            </details>
          )}
        </>
      )}
    </div>
  );
}

function RequestProduct({
  data,
  line,
  tracking,
}: {
  data: Data;
  line: Balance;
  tracking: boolean;
}) {
  const received = line.received >= line.requested && line.unsatisfied === 0;
  const receivedPct =
    line.requested > 0 ? Math.min(100, Math.round((Math.min(line.received, line.requested) / line.requested) * 100)) : 0;
  const committedQty = Math.max(line.approved, line.received);
  const committedPct =
    line.requested > 0 ? Math.min(100, Math.round((Math.min(committedQty, line.requested) / line.requested) * 100)) : 0;
  const extraUnits = Math.max(0, committedQty - line.requested);
  const counts: [string, number][] = [
    ['Confirmado', line.approved],
    ['Recibido', line.received],
    ['Por recibir', line.unsatisfied],
  ];
  if (tracking) {
    counts.push(['Retirado', line.withdrawn], ['Sin aporte', line.unassigned]);
  }

  return (
    <li className="request-compact-row">
      <div className="request-compact-main">
        <div className="request-compact-name">
          <h3>{productName(data, line.productId)}</h3>
          <small>{unit(data, line.productId)}</small>
          {received && (
            <span className="request-product-badge complete">
              <Check size={12} aria-hidden="true" />
              Completa
            </span>
          )}
        </div>
        <div className="request-compact-qty">
          <strong>{num(line.requested)}</strong>
          <span>solicitado</span>
        </div>
      </div>
      <dl className={`request-compact-counts${tracking ? ' is-expanded' : ''}`}>
        {counts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{num(value)}</dd>
          </div>
        ))}
      </dl>
      <div
        className="request-item-progress"
        aria-label={`${productName(data, line.productId)}: ${receivedPct}% recibido`}
      >
        <div className="request-progress-track is-thin">
          <span className="request-progress-committed" style={{ width: `${committedPct}%` }} />
          <span className="request-progress-received" style={{ width: `${receivedPct}%` }} />
        </div>
        <div className="request-progress-meta">
          <span>{receivedPct}% recibido ({num(line.received)}/{num(line.requested)})</span>
          {committedPct > receivedPct && <span>{committedPct}% en curso</span>}
          {extraUnits > 0 && <span className="request-progress-extra">+{num(extraUnits)} extra</span>}
        </div>
      </div>
    </li>
  );
}
