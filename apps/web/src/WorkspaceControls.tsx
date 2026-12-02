import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Data } from './types';
import { navigate } from './ui';

export function setWorkspaceFilters(values: Record<string, string>) {
  const params = new URLSearchParams(window.location.search);
  for (const key of [...params.keys()]) if (key.endsWith('Page')) params.delete(key);
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  navigate(`${location.pathname}${params.size ? `?${params}` : ''}`);
}
export function useWorkspaceFilter(key: string, initial = ''): [string, (value: string) => void] {
  const value = new URLSearchParams(window.location.search).get(key) ?? initial;
  return [value, (value) => setWorkspaceFilters({ [key]: value })];
}
export function WorkspacePagination({ data, collection }: { data: Data; collection?: string }) {
  return (
    <>
      {Object.entries(data.workspace.pagination)
        .filter(([key]) =>
          collection
            ? key === collection
            : !['lots', 'movements', 'simulationOperations'].includes(key),
        )
        .map(([key, page]) => {
          if (page.totalPages < 2) return null;
          const move = (number: number, button: HTMLButtonElement) => {
            const params = new URLSearchParams(location.search);
            params.set(`${key}Page`, String(number));
            navigate(`${location.pathname}?${params}`);
            const target = collection ? button.closest('section') : document.getElementById('main');
            target?.scrollIntoView({ block: 'start' });
          };
          return (
            <nav
              key={key}
              className="pagination"
              aria-label={`Páginas de ${{ accounts: 'usuarios', lots: 'lotes', movements: 'movimientos', requests: 'solicitudes', proposals: 'propuestas', assignments: 'aportes confirmados', dispatches: 'despachos', receipts: 'recepciones', reports: 'informes', simulationOperations: 'atención registrada' }[key] ?? key}`}
            >
              <button
                className="btn secondary"
                disabled={page.page === 1}
                onClick={(e) => move(page.page - 1, e.currentTarget)}
              >
                <ChevronLeft size={16} />
                Anterior
              </button>
              <span role="status">
                {page.page} de {page.totalPages}
                <small>{page.total} registros</small>
              </span>
              <button
                className="btn secondary"
                disabled={page.page === page.totalPages}
                onClick={(e) => move(page.page + 1, e.currentTarget)}
              >
                Siguiente
                <ChevronRight size={16} />
              </button>
            </nav>
          );
        })}
    </>
  );
}
