import './request-detail.css';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { Balance, Data, Dispatch, Request } from './types';
import { Badge, Link, num, productName, tabKeys, unit } from './ui';
import { communityRequestStages, communityRequestStep } from './request-progress';
import { ListPagination } from './ListPagination';

const PRODUCTS_PAGE_SIZE = 10;
const SEARCH_THRESHOLD = 6;

type ProductStatusFilter = 'all' | 'pending' | 'complete';
type CaseTab = 'products' | 'deliveries' | 'details';

export interface RequestContextSummary {
  situation?: string;
  population: number | null;
  createdAt: string;
  priority: string;
}

export interface RequestOverviewProps {
  data: Data;
  request: Request;
  dispatch?: Dispatch;
  deliveryTo?: string;
  extraMain?: ReactNode;
  aside?: ReactNode;
  deliveriesCount?: number;
  deliveriesPanel?: ReactNode;
  detailsPanel?: ReactNode;
  contextSummary?: RequestContextSummary;
}

function isLineComplete(line: Balance) {
  return line.received >= line.requested && line.unsatisfied === 0;
}

function productCategory(data: Data, productId: string) {
  return data.products.find(p => p.id === productId)?.category?.trim() ?? '';
}

export default function RequestOverview({
  data,
  request,
  dispatch,
  deliveryTo,
  extraMain,
  aside,
  deliveriesCount = 0,
  deliveriesPanel,
  detailsPanel,
  contextSummary,
}: RequestOverviewProps) {
  const step = communityRequestStep(data, request, dispatch);
  const stages = communityRequestStages(data, request, dispatch);
  const incident = dispatch?.incidents?.at(-1);
  const [activeTab, setActiveTab] = useState<CaseTab>('products');
  const [tracking, setTracking] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [statusFilter, setStatusFilter] = useState<ProductStatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const productsId = useId();
  const tabsId = useId();
  const needsAttention = step.tone === 'action' || step.tone === 'warning';
  const hasTabs = Boolean(deliveriesPanel || detailsPanel);

  const currentStageIndex = useMemo(() => {
    const active = stages.findIndex(s => s.status === 'current');
    if (active >= 0) return active;
    return stages.every(s => s.status === 'done') ? stages.length - 1 : 0;
  }, [stages]);
  const currentStage = stages[currentStageIndex];

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const line of request.balance) {
      const cat = productCategory(data, line.productId);
      if (!cat) continue;
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [data, request.balance]);

  const statusCounts = useMemo(() => {
    let complete = 0;
    let pending = 0;
    for (const line of request.balance) {
      if (isLineComplete(line)) complete += 1;
      else pending += 1;
    }
    return { all: request.balance.length, pending, complete };
  }, [request.balance]);

  const filteredBalance = useMemo(() => {
    const cleaned = query.trim().toLocaleLowerCase('es');
    return request.balance.filter(line => {
      if (statusFilter === 'pending' && isLineComplete(line)) return false;
      if (statusFilter === 'complete' && !isLineComplete(line)) return false;
      const cat = productCategory(data, line.productId);
      if (categoryFilter !== 'all' && cat !== categoryFilter) return false;
      if (!cleaned) return true;
      return `${productName(data, line.productId)} ${unit(data, line.productId)} ${cat}`
        .toLocaleLowerCase('es')
        .includes(cleaned);
    });
  }, [categoryFilter, data, query, request.balance, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredBalance.length / PRODUCTS_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleLines = useMemo(() => {
    const start = (currentPage - 1) * PRODUCTS_PAGE_SIZE;
    return filteredBalance.slice(start, start + PRODUCTS_PAGE_SIZE);
  }, [filteredBalance, currentPage]);

  const showSearch = request.balance.length >= SEARCH_THRESHOLD;
  const showStatusFilters = request.balance.length >= 2;
  const showCategoryFilters = request.balance.length >= 5 && categories.length >= 2;

  const packageTotals = useMemo(() => {
    const requested = request.balance.reduce((sum, l) => sum + l.requested, 0);
    const receivedCapped = request.balance.reduce(
      (sum, l) => sum + Math.min(l.received, l.requested),
      0,
    );
    const received = request.balance.reduce((sum, l) => sum + l.received, 0);
    const committedCapped = request.balance.reduce(
      (sum, l) => sum + Math.min(Math.max(l.approved, l.received), l.requested),
      0,
    );
    const committed = request.balance.reduce((sum, l) => sum + Math.max(l.approved, l.received), 0);
    const receivedPct =
      requested > 0 ? Math.min(100, Math.round((receivedCapped / requested) * 100)) : 0;
    const committedPct =
      requested > 0 ? Math.min(100, Math.round((committedCapped / requested) * 100)) : 0;
    const extra = Math.max(0, Math.max(committed, received) - requested);
    return { requested, received, committed, receivedPct, committedPct, extra };
  }, [request.balance]);

  function toggleRow(productId: string) {
    setExpandedRows(prev => ({ ...prev, [productId]: !prev[productId] }));
  }

  function resetProductFilters() {
    setStatusFilter('all');
    setCategoryFilter('all');
    setQuery('');
    setPage(1);
  }

  const heroCard = (
    <section
      className={`request-hero-card${needsAttention ? ` is-${step.tone}` : ''}`}
      aria-label="Estado y avance de la solicitud"
    >
      <div className="request-hero-top">
        <div className="request-hero-status">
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
      </div>

      <div className="request-stages-wrap">
        <div className="request-stages-mobile-summary" aria-hidden="true">
          <span>
            Paso {currentStageIndex + 1} de {stages.length}
          </span>
          <strong>{currentStage?.label}</strong>
        </div>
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
      </div>

      {contextSummary && (
        <div className="request-context-strip" aria-label="Resumen de contexto">
          {contextSummary.situation ? (
            <p className="request-context-situation">{contextSummary.situation}</p>
          ) : (
            <p className="request-context-situation">
              {request.balance.length}{' '}
              {request.balance.length === 1 ? 'producto solicitado' : 'productos solicitados'}
            </p>
          )}
          <div className="request-context-facts">
            <span>
              {contextSummary.population != null
                ? `${num(contextSummary.population)} personas`
                : 'Personas por confirmar'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{contextSummary.createdAt}</span>
            <Badge state={contextSummary.priority} />
          </div>
        </div>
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
            {request.balance.length > 1 && (
              <span>
                {statusCounts.complete} de {statusCounts.all} completos
              </span>
            )}
            {packageTotals.committedPct > packageTotals.receivedPct && (
              <span>{packageTotals.committedPct}% en curso</span>
            )}
            {packageTotals.extra > 0 && (
              <span className="request-progress-extra">+{num(packageTotals.extra)} extra</span>
            )}
          </div>
        </div>
      )}

      {(showStatusFilters || showCategoryFilters) && (
        <div className="request-products-filters">
          {showStatusFilters && (
            <div className="request-filter-strip" role="group" aria-label="Filtrar por avance">
              {(
                [
                  ['all', `Todos (${statusCounts.all})`],
                  ['pending', `Faltan (${statusCounts.pending})`],
                  ['complete', `Completos (${statusCounts.complete})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`request-filter-pill${statusFilter === key ? ' is-active' : ''}`}
                  aria-pressed={statusFilter === key}
                  onClick={() => {
                    setStatusFilter(key);
                    setPage(1);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {showCategoryFilters && (
            <div className="request-filter-strip is-categories" role="group" aria-label="Filtrar por categoría">
              <button
                type="button"
                className={`request-filter-pill is-subtle${categoryFilter === 'all' ? ' is-active' : ''}`}
                aria-pressed={categoryFilter === 'all'}
                onClick={() => {
                  setCategoryFilter('all');
                  setPage(1);
                }}
              >
                Todas las categorías
              </button>
              {categories.map(([cat, count]) => (
                <button
                  key={cat}
                  type="button"
                  className={`request-filter-pill is-subtle${categoryFilter === cat ? ' is-active' : ''}`}
                  aria-pressed={categoryFilter === cat}
                  onClick={() => {
                    setCategoryFilter(cat);
                    setPage(1);
                  }}
                >
                  {cat} ({count})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {visibleLines.length === 0 ? (
        <div className="request-products-empty-box">
          <p className="request-products-empty">
            No hay productos que coincidan con este filtro.
          </p>
          {(query || statusFilter !== 'all' || categoryFilter !== 'all') && (
            <button type="button" className="btn text" onClick={resetProductFilters}>
              Mostrar todos los productos
            </button>
          )}
        </div>
      ) : (
        <ul
          id={productsId}
          className={`request-compact-list${visibleLines.length >= 4 ? ' is-grid' : ''}`}
        >
          {visibleLines.map(line => (
            <RequestProduct
              key={line.productId}
              data={data}
              line={line}
              expanded={tracking || Boolean(expandedRows[line.productId])}
              onToggle={() => toggleRow(line.productId)}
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
        {tracking ? 'Ocultar desglose en todos' : 'Ver desglose en todos'}
      </button>
    </section>
  );

  const incidentBlock = incident && (
    <details className="request-incident request-card" open={dispatch?.state === 'INTERRUMPIDO'}>
      <summary>Incidencia registrada</summary>
      <p>{incident.reason}</p>
      <small>{incident.location}</small>
    </details>
  );

  if (hasTabs) {
    return (
      <div className="request-detail request-detail-clean">
        {heroCard}

        <div
          className="request-case-tabs"
          role="tablist"
          aria-label="Secciones de la solicitud"
          onKeyDown={tabKeys}
        >
          <button
            type="button"
            id={`${tabsId}-products`}
            role="tab"
            aria-selected={activeTab === 'products'}
            aria-controls={`${tabsId}-panel-products`}
            tabIndex={activeTab === 'products' ? 0 : -1}
            onClick={() => setActiveTab('products')}
          >
            Productos
            <span>{request.balance.length}</span>
          </button>
          {deliveriesPanel && (
            <button
              type="button"
              id={`${tabsId}-deliveries`}
              role="tab"
              aria-selected={activeTab === 'deliveries'}
              aria-controls={`${tabsId}-panel-deliveries`}
              tabIndex={activeTab === 'deliveries' ? 0 : -1}
              onClick={() => setActiveTab('deliveries')}
            >
              Entregas
              <span className={step.tone === 'action' ? 'is-alert' : undefined}>
                {deliveriesCount}
              </span>
            </button>
          )}
          {detailsPanel && (
            <button
              type="button"
              id={`${tabsId}-details`}
              role="tab"
              aria-selected={activeTab === 'details'}
              aria-controls={`${tabsId}-panel-details`}
              tabIndex={activeTab === 'details' ? 0 : -1}
              onClick={() => setActiveTab('details')}
            >
              Información
            </button>
          )}
        </div>

        {activeTab === 'products' && (
          <div
            role="tabpanel"
            id={`${tabsId}-panel-products`}
            aria-labelledby={`${tabsId}-products`}
            className="request-tab-panel"
          >
            {productsCard}
            {incidentBlock}
          </div>
        )}

        {activeTab === 'deliveries' && deliveriesPanel && (
          <div
            role="tabpanel"
            id={`${tabsId}-panel-deliveries`}
            aria-labelledby={`${tabsId}-deliveries`}
            className="request-tab-panel"
          >
            {deliveriesPanel}
            {incidentBlock}
          </div>
        )}

        {activeTab === 'details' && detailsPanel && (
          <div
            role="tabpanel"
            id={`${tabsId}-panel-details`}
            aria-labelledby={`${tabsId}-details`}
            className="request-tab-panel"
          >
            {detailsPanel}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="request-detail">
      {heroCard}
      {aside ? (
        <div className="community-case-grid">
          <div className="community-case-main">
            {productsCard}
            {extraMain}
            {incidentBlock}
          </div>
          <aside className="community-case-aside" aria-label="Acciones y seguimiento">
            {aside}
          </aside>
        </div>
      ) : (
        <>
          <div className="request-detail-grid community-request-detail">{productsCard}</div>
          {extraMain}
          {incidentBlock}
        </>
      )}
    </div>
  );
}

function RequestProduct({
  data,
  line,
  expanded,
  onToggle,
}: {
  data: Data;
  line: Balance;
  expanded: boolean;
  onToggle: () => void;
}) {
  const name = productName(data, line.productId);
  const prodUnit = unit(data, line.productId);
  const category = productCategory(data, line.productId);
  const received = isLineComplete(line);
  const receivedPct =
    line.requested > 0
      ? Math.min(100, Math.round((Math.min(line.received, line.requested) / line.requested) * 100))
      : 0;
  const committedQty = Math.max(line.approved, line.received);
  const committedPct =
    line.requested > 0
      ? Math.min(100, Math.round((Math.min(committedQty, line.requested) / line.requested) * 100))
      : 0;
  const extraUnits = Math.max(0, committedQty - line.requested);

  const counts: [string, number][] = [
    ['Solicitado', line.requested],
    ['Confirmado', line.approved],
    ['Retirado', line.withdrawn],
    ['Recibido', line.received],
    ['Por recibir', line.unsatisfied],
    ['Sin aporte', line.unassigned],
  ];

  return (
    <li className={`request-compact-row${expanded ? ' is-open' : ''}${received ? ' is-complete' : ''}`}>
      <button
        type="button"
        className="request-row-trigger"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <div className="request-compact-main">
          <div className="request-compact-name">
            <div className="request-compact-title-line">
              <h3>{name}</h3>
              {received && (
                <span className="request-product-badge complete">
                  <Check size={11} aria-hidden="true" />
                  Completa
                </span>
              )}
            </div>
            <small>
              {prodUnit}
              {category ? ` · ${category}` : ''}
            </small>
          </div>
          <div className="request-compact-right">
            <div className="request-compact-qty">
              <strong>
                {num(line.received)} / {num(line.requested)}
              </strong>
              <span>
                {receivedPct}%{committedPct > receivedPct ? ` · ${committedPct}% en curso` : ''}
                {extraUnits > 0 ? ` · +${num(extraUnits)} extra` : ''}
              </span>
            </div>
            <ChevronDown size={16} className="request-row-chevron" aria-hidden="true" />
          </div>
        </div>

        <div
          className="request-item-progress"
          aria-label={`${name}: ${receivedPct}% recibido`}
        >
          <div className="request-progress-track is-thin">
            <span
              className="request-progress-committed"
              style={{ width: `${committedPct}%` }}
            />
            <span
              className="request-progress-received"
              style={{ width: `${receivedPct}%` }}
            />
          </div>
        </div>
      </button>

      {expanded && (
        <dl className="request-compact-counts">
          {counts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{num(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}
