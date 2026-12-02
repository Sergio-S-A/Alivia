import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Line, PageProps } from './types';
import { useDraft } from './useDraft';
import IntegerInput from './IntegerInput';
import {
  Alert,
  ConfirmDialog,
  ErrorBox,
  FieldError,
  LineItems,
  num,
  productName,
  unit,
} from './ui';
import { supportBounds } from './ngo-workflow';
import { canNgo } from './ngo-permissions';

export default function SupportRequest({
  data,
  command,
  busy,
  id,
  onWarehouseChange,
}: PageProps & { id: string; onWarehouseChange?: (id: string) => void }) {
  const request = data.requests.find((r) => r.id === id)!;
  const warehouses = data.warehouses.filter((w) => w.active !== false);
  const [draftId] = useState(
    `${data.user.id}:${data.user.entityId}:support:${id}:${request.version}`,
  );
  const [draft, setDraft, clear, warning] = useDraft(draftId, {
    warehouseId: warehouses.length === 1 ? warehouses[0].id : '',
    lines: request.lines.map((l) => ({ productId: l.productId, quantity: '' })),
  });
  const [review, setReview] = useState<{
    signature: string;
    lines: Line[];
    warehouseId: string;
    version: number;
    allowDirect: boolean;
    hasExcess: boolean;
  }>();
  useEffect(() => {
    onWarehouseChange?.(draft.warehouseId);
  }, [draft.warehouseId, onWarehouseChange]);
  const [error, setError] = useState<unknown>();
  const [fillNotice, setFillNotice] = useState('');
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<string>('all');

  const signature = JSON.stringify([
    request.version,
    request.balance,
    data.warehouses,
    data.warehouseStock,
    data.assignments.map((a) => [a.id, a.state, a.lines]),
  ]);
  const open =
    request.emergencyId == null ||
    data.emergencies.some((e) => e.id === request.emergencyId && e.state === 'ACTIVA');
  const allowed = canNgo(data, 'contributions') && open;
  const changed = Boolean(review && (review.signature !== signature || !allowed));

  const limits = request.balance.map((need) => {
    const bounds = supportBounds(data, id, need.productId, draft.warehouseId);
    const category = data.products.find((p) => p.id === need.productId)?.category?.trim() ?? '';
    return {
      ...need,
      category,
      available: bounds.available,
      max: bounds.maxAllowed,
      recommended: bounds.recommended,
    };
  });

  async function commit() {
    if (!review || busy || changed) return;
    try {
      await command(
        'COMMIT_SUPPORT',
        {
          id,
          version: review.version,
          warehouseId: review.warehouseId,
          lines: review.lines,
          allowDirect: review.allowDirect,
        },
        { feedback: 'local', draftKeys: [`alivia:draft:${draftId}`] },
      );
      clear();
      setReview(undefined);
    } catch (error) {
      setError(error);
    }
  }

  const pendingLines = limits.filter((l) => l.unassigned > 0);
  const selectedLines = draft.lines.filter((l) => Number(l.quantity) > 0);
  const selectedProducts = selectedLines.length;
  const selectedUnits = selectedLines.reduce((sum, l) => sum + Number(l.quantity), 0);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const line of pendingLines) {
      if (!line.category) continue;
      counts.set(line.category, (counts.get(line.category) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [pendingLines]);

  const showSearch = pendingLines.length >= 6;
  const showFilters = pendingLines.length >= 5 && (categories.length >= 2 || selectedProducts > 0);

  const visiblePending = useMemo(() => {
    const cleaned = query.trim().toLocaleLowerCase('es');
    return pendingLines.filter((line) => {
      const qty = Number(draft.lines.find((l) => l.productId === line.productId)?.quantity || 0);
      if (filterMode === 'selected' && qty <= 0) return false;
      if (filterMode !== 'all' && filterMode !== 'selected' && line.category !== filterMode) {
        return false;
      }
      if (!cleaned) return true;
      return `${productName(data, line.productId)} ${unit(data, line.productId)} ${line.category}`
        .toLocaleLowerCase('es')
        .includes(cleaned);
    });
  }, [data, draft.lines, filterMode, pendingLines, query]);

  function setLineQty(productId: string, max: number, next: number) {
    setFillNotice('');
    const qty = Math.max(0, Math.min(max, Math.trunc(next)));
    setDraft((previous) => ({
      ...previous,
      lines: previous.lines.map((l) =>
        l.productId === productId ? { ...l, quantity: qty ? String(qty) : '' } : l,
      ),
    }));
  }

  function fillAll() {
    setDraft((previous) => {
      const filled = previous.lines.map((l) => {
        const lim = limits.find((item) => item.productId === l.productId);
        return lim && lim.recommended > 0 ? { ...l, quantity: String(lim.recommended) } : l;
      });
      const count = filled.filter((l) => Number(l.quantity) > 0).length;
      setFillNotice(
        count > 0
          ? `Listo: se completaron ${count} ${count === 1 ? 'producto' : 'productos'} según lo pendiente.`
          : '',
      );
      return { ...previous, lines: filled };
    });
  }

  return (
    <div className="ngo-support-card">
      {warning && <Alert tone="warning">{warning}</Alert>}
      {!review && <ErrorBox error={error} />}
      {allowed && (
        <label className="ngo-warehouse-choice">
          Almacén o punto de recogida
          <select
            required
            disabled={busy}
            value={draft.warehouseId}
            onChange={(e) => {
              setFillNotice('');
              setDraft((previous) => ({ ...previous, warehouseId: e.target.value }));
            }}
          >
            <option value="">Selecciona punto de recogida</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!allowed || busy || !draft.warehouseId) return;
          const lines = draft.lines
            .filter((l) => Number(l.quantity) > 0)
            .map((l) => ({ productId: l.productId, quantity: Number(l.quantity) }));
          if (!lines.length) {
            setError(new Error('Indica la cantidad de al menos un producto.'));
            return;
          }
          const allowDirect = lines.some(
            (line) =>
              line.quantity > (limits.find((x) => x.productId === line.productId)?.available ?? 0),
          );
          const hasExcess = lines.some(
            (line) =>
              line.quantity > (limits.find((x) => x.productId === line.productId)?.unassigned ?? 0),
          );
          setError(undefined);
          setReview({
            signature,
            lines,
            warehouseId: draft.warehouseId,
            version: request.version ?? 1,
            allowDirect,
            hasExcess,
          });
        }}
      >
        <section className="ngo-support-list">
          <div className="ngo-support-head">
            <div>
              <h2>¿Cuánto puedes aportar?</h2>
              {pendingLines.length > 1 && (
                <small className="ngo-support-subcount">
                  {pendingLines.length} productos pendientes
                </small>
              )}
            </div>
            {allowed && draft.warehouseId && pendingLines.some((l) => l.recommended > 0) && (
              <button type="button" className="quick-chip" onClick={fillAll}>
                Cubrir lo pedido
              </button>
            )}
          </div>

          {showSearch && (
            <label className="ngo-support-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar producto pendiente…"
                aria-label="Buscar producto pendiente"
              />
              {query && (
                <button
                  type="button"
                  className="ngo-support-search-clear"
                  aria-label="Limpiar búsqueda"
                  onClick={() => setQuery('')}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </label>
          )}

          {showFilters && (
            <div
              className="ngo-support-filters"
              role="group"
              aria-label="Filtrar productos por categoría"
            >
              <button
                type="button"
                className={`ngo-support-pill${filterMode === 'all' ? ' is-active' : ''}`}
                aria-pressed={filterMode === 'all'}
                onClick={() => setFilterMode('all')}
              >
                Todos ({pendingLines.length})
              </button>
              {selectedProducts > 0 && (
                <button
                  type="button"
                  className={`ngo-support-pill${filterMode === 'selected' ? ' is-active' : ''}`}
                  aria-pressed={filterMode === 'selected'}
                  onClick={() => setFilterMode('selected')}
                >
                  Con aporte ({selectedProducts})
                </button>
              )}
              {categories.map(([cat, count]) => (
                <button
                  key={cat}
                  type="button"
                  className={`ngo-support-pill${filterMode === cat ? ' is-active' : ''}`}
                  aria-pressed={filterMode === cat}
                  onClick={() => setFilterMode(cat)}
                >
                  {cat} ({count})
                </button>
              ))}
            </div>
          )}

          {fillNotice && (
            <p className="ngo-support-live" role="status">
              {fillNotice}
            </p>
          )}

          {visiblePending.length === 0 ? (
            <div className="ngo-support-empty">
              <p>No hay productos que coincidan con este filtro.</p>
              {(query || filterMode !== 'all') && (
                <button
                  type="button"
                  className="btn text"
                  onClick={() => {
                    setQuery('');
                    setFilterMode('all');
                  }}
                >
                  Ver todos los pendientes
                </button>
              )}
            </div>
          ) : (
            visiblePending.map((line) => {
              const raw = draft.lines.find((l) => l.productId === line.productId)?.quantity ?? '';
              const qty = Number(raw || 0);
              const excess = Math.max(0, qty - line.unassigned);
              const direct = qty > line.available;
              return (
                <div
                  className={`ngo-support-row${qty > 0 ? ' is-picked' : ''}`}
                  key={line.productId}
                >
                  <div className="ngo-support-info">
                    <strong>{productName(data, line.productId)}</strong>
                    <small>
                      Faltan {line.unassigned} {unit(data, line.productId)} ·{' '}
                      {line.available > 0 ? `Stock: ${line.available}` : 'Sin stock cargado'}
                    </small>
                    {direct && (
                      <small className="ngo-support-note">
                        Sin reserva previa · se valida al retirar y recibir
                      </small>
                    )}
                    {excess > 0 && (
                      <small className="ngo-support-excess">
                        +{excess} sobre lo pedido (máx. {line.max}) · cuida el balance con otras
                        zonas
                      </small>
                    )}
                  </div>
                  {allowed ? (
                    <div className="qty-stepper">
                      <button
                        type="button"
                        aria-label={`Quitar ${productName(data, line.productId)}`}
                        disabled={busy || !draft.warehouseId || qty <= 0}
                        onClick={() => setLineQty(line.productId, line.max, qty - 1)}
                      >
                        −
                      </button>
                      <IntegerInput
                        aria-label={`Aporte ${productName(data, line.productId)}`}
                        min={0}
                        max={line.max}
                        disabled={busy || !draft.warehouseId || !line.max}
                        value={raw}
                        placeholder="0"
                        onValueChange={(quantity) => {
                          setFillNotice('');
                          setDraft((previous) => ({
                            ...previous,
                            lines: previous.lines.map((l) =>
                              l.productId === line.productId ? { ...l, quantity } : l,
                            ),
                          }));
                        }}
                      />
                      <button
                        type="button"
                        aria-label={`Sumar ${productName(data, line.productId)}`}
                        disabled={busy || !draft.warehouseId || qty >= line.max}
                        onClick={() => setLineQty(line.productId, line.max, qty + 1)}
                      >
                        +
                      </button>
                    </div>
                  ) : (
                    <small>Solo consulta</small>
                  )}
                </div>
              );
            })
          )}
          <FieldError error={error} field="lines" />
        </section>
        {allowed && (
          <div className="ngo-operation-actions ngo-support-sticky">
            {selectedProducts > 0 && (
              <span className="ngo-support-summary-meta">
                {selectedProducts} {selectedProducts === 1 ? 'producto' : 'productos'} ·{' '}
                {num(selectedUnits)} u.
              </span>
            )}
            <button
              className="btn primary"
              disabled={busy || !draft.warehouseId || !warehouses.length || selectedProducts === 0}
            >
              Confirmar aporte{selectedProducts > 0 ? ` (${selectedProducts})` : ''}
            </button>
          </div>
        )}
      </form>
      {!warehouses.length && (
        <Alert>Registra primero un almacén o punto de recogida para coordinar entregas.</Alert>
      )}
      {review && (
        <ConfirmDialog
          title="Confirmar aporte"
          label={review.allowDirect ? 'Confirmar aporte' : 'Confirmar y reservar'}
          busy={busy}
          confirmDisabled={changed}
          resultFocus="local"
          onClose={() => setReview(undefined)}
          onConfirm={commit}
        >
          <ErrorBox error={error} />
          {changed && <Alert tone="warning">El saldo cambió. Revisa antes de confirmar.</Alert>}
          {review.allowDirect && (
            <Alert>
              Sin stock cargado para todo el aporte. La brigada y la comunidad validarán lo
              entregado.
            </Alert>
          )}
          {review.hasExcess && (
            <Alert tone="warning">
              Incluye unidades extra sobre lo pedido. Confirma que no afecte a otras comunidades.
            </Alert>
          )}
          <LineItems data={data} lines={review.lines} />
          <p>{data.warehouses.find((w) => w.id === review.warehouseId)?.name}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
