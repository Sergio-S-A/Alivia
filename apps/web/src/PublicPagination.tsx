import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface PaginationInfo {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  from: number;
  to: number;
}

function pageNumbers(current: number, total: number): (number | 'gap')[] {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set<number>([1, total, current, current - 1, current + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const result: (number | 'gap')[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) result.push('gap');
    result.push(sorted[i]);
  }
  return result;
}

export default function PublicPagination({
  pagination,
  itemLabel,
  pageSizes,
  onPage,
  onPageSize,
}: {
  pagination: PaginationInfo;
  itemLabel: string;
  pageSizes?: number[];
  onPage: (nextPage: number) => void;
  onPageSize?: (nextSize: number) => void;
}) {
  if (pagination.total === 0) return null;
  const pages = pageNumbers(pagination.page, pagination.totalPages);
  const showSizeSelect = Boolean(pageSizes && pageSizes.length > 1 && onPageSize);
  return (
    <nav className="pub-pagination" aria-label={`Paginación de ${itemLabel}`}>
      <div className="pub-pagination-meta">
        <span>
          Mostrando{' '}
          <strong>
            {pagination.from.toLocaleString('es-PE')}–{pagination.to.toLocaleString('es-PE')}
          </strong>{' '}
          de <strong>{pagination.total.toLocaleString('es-PE')}</strong> {itemLabel}
        </span>
        {showSizeSelect && pageSizes && onPageSize && (
          <label className="pub-pagesize">
            <span>Por página</span>
            <select
              value={pagination.pageSize}
              onChange={(event) => onPageSize(Number(event.target.value))}
              aria-label={`Cantidad de ${itemLabel} por página`}
            >
              {pageSizes.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {pagination.totalPages > 1 && (
        <div className="pub-page-buttons">
          <button
            type="button"
            className="pub-page-btn"
            disabled={pagination.page <= 1}
            onClick={() => onPage(pagination.page - 1)}
            aria-label="Página anterior"
          >
            <ChevronLeft size={15} aria-hidden="true" />
            Anterior
          </button>
          <div className="pub-page-numbers">
            {pages.map((entry, idx) =>
              entry === 'gap' ? (
                <span key={`gap-${idx}`} className="pub-page-gap" aria-hidden="true">
                  …
                </span>
              ) : (
                <button
                  key={entry}
                  type="button"
                  className={`pub-page-num${entry === pagination.page ? ' is-current' : ''}`}
                  aria-current={entry === pagination.page ? 'page' : undefined}
                  onClick={() => onPage(entry)}
                >
                  {entry}
                </button>
              ),
            )}
          </div>
          <button
            type="button"
            className="pub-page-btn"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => onPage(pagination.page + 1)}
            aria-label="Página siguiente"
          >
            Siguiente
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </nav>
  );
}
