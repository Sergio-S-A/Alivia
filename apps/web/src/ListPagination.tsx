import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface ListPaginationProps {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
}

export function ListPagination({
  page,
  totalItems,
  pageSize,
  onPageChange,
  itemLabel = 'elementos',
}: ListPaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalPages <= 1) return null;

  const current = Math.min(Math.max(1, page), totalPages);
  const start = (current - 1) * pageSize + 1;
  const end = Math.min(totalItems, current * pageSize);

  return (
    <nav className="list-pagination" aria-label={`Paginación de ${itemLabel}`}>
      <span className="list-pagination-info">
        Mostrando {start}–{end} de {totalItems} {itemLabel}
      </span>
      <div className="list-pagination-controls">
        <button
          type="button"
          className="btn secondary list-pagination-btn"
          disabled={current <= 1}
          onClick={() => onPageChange(current - 1)}
        >
          <ChevronLeft size={15} aria-hidden="true" />
          Anterior
        </button>
        <span className="list-pagination-page" aria-current="page">
          {current} / {totalPages}
        </span>
        <button
          type="button"
          className="btn secondary list-pagination-btn"
          disabled={current >= totalPages}
          onClick={() => onPageChange(current + 1)}
        >
          Siguiente
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
