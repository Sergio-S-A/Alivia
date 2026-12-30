import { useState } from 'react';
import type { PageProps, PreparedPickup } from './types';
import {
  Alert,
  Empty,
  ErrorBox,
  Header,
  LineItems,
  Link,
  communeName,
  navigate,
  ngoName,
} from './ui';
import { CommunityDialog } from './CommunityFeedback';
import DeliveryDestination from './DeliveryDestination';
import { RegionScopeBar } from './RegionScopeBar';
import { departmentLabel, formatAreaLabel } from './peru-departments';
import { setWorkspaceFilters } from './WorkspaceControls';
import { canBrigade } from './responder-permissions';

export function PickupOffers({
  data,
  command,
  busy,
  preview = false,
}: PageProps & { preview?: boolean }) {
  const [selected, setSelected] = useState<PreparedPickup>();
  const [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState<unknown>();
  const rows = data.availablePickups ?? [],
    current = rows.find((x) => x.id === selected?.id);
  const regionSummary = data.workspace.regionSummary;
  const communeLocation = (communeId: string) => {
    const commune = data.communes.find((c) => c.id === communeId);
    return formatAreaLabel(commune?.administrativeArea, commune?.zone);
  };
  const originDepartment = (ngoId: string) => {
    const ngo = data.ngos.find((n) => n.id === ngoId);
    const area = ngo?.administrativeArea;
    return area ? departmentLabel(area.departmentCode, area.departmentName) : '';
  };
  const changed = Boolean(
    selected && (!current || current.version !== selected.version || !current.usable),
  );
  async function claim() {
    if (!selected || busy || changed || !confirmed || !canBrigade(data, 'transfers')) return;
    try {
      const result = await command('CLAIM_DELIVERY', {
        id: selected.id,
        version: selected.version,
        capacityConfirmed: true,
      });
      setSelected(undefined);
      navigate(`/brigada/despachos/${result.id}`);
    } catch (error) {
      setError(error);
    }
  }
  return (
    <>
      {rows.length ? (
        <div className="pickup-offers">
          {(preview ? rows.slice(0, 3) : rows).map((item) => {
            const place = communeLocation(item.communeId);
            const warehouseName = data.warehouses.find((w) => w.id === item.warehouseId)?.name;
            const originDept = originDepartment(item.ngoId);
            return (
              <article className="pickup-offer" key={item.id}>
                <div>
                  <strong>{communeName(data, item.communeId)}</strong>
                  {place && <small className="pickup-offer-place">{place}</small>}
                  <small>
                    Recogida:{' '}
                    {[warehouseName, ngoName(data, item.ngoId)].filter(Boolean).join(' · ')}
                    {originDept ? ` (${originDept})` : ''}
                  </small>
                  <LineItems data={data} lines={item.lines} />
                  {!item.usable && <p>La ONG debe revisar los productos antes del recojo.</p>}
                </div>
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => {
                    setSelected(structuredClone(item));
                    setConfirmed(false);
                    setError(undefined);
                  }}
                >
                  Ver carga
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        !preview && (
          <Empty
            title={
              regionSummary && regionSummary.activeDepartment !== 'all'
                ? `No hay ayuda preparada en ${departmentLabel(regionSummary.activeDepartment, regionSummary.ownDepartmentName)}`
                : 'No hay ayuda preparada para recoger'
            }
            action={
              regionSummary &&
              regionSummary.activeDepartment !== 'all' &&
              regionSummary.nationalCount > 0 ? (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setWorkspaceFilters({ department: 'all' })}
                >
                  Ver ayuda en todo el Perú ({regionSummary.nationalCount})
                </button>
              ) : undefined
            }
          />
        )
      )}
      {preview && rows.length > 0 && (
        <Link className="btn text" to="/brigada/disponibles">
          Ver toda la ayuda disponible
        </Link>
      )}
      {selected && (
        <CommunityDialog title="Asumir entrega" busy={busy} close={() => setSelected(undefined)}>
          <ErrorBox error={error} />
          {selected.interrupted && (
            <Alert tone="warning">
              El traslado está interrumpido. Asumirlo conserva la pausa y requiere comprobar el
              acceso.
            </Alert>
          )}
          {!selected.preparedAt && (
            <Alert>
              Autorización anterior: la ONG deberá confirmar la preparación antes del retiro.
            </Alert>
          )}
          {changed && (
            <Alert tone="warning">
              La entrega dejó de estar disponible o cambió. Cierra y revisa la lista actual.
            </Alert>
          )}
          <LineItems data={data} lines={selected.lines} />
          <p>
            Recogida:{' '}
            <strong>{data.warehouses.find((w) => w.id === selected.warehouseId)?.name}</strong>
            {originDepartment(selected.ngoId) ? ` (${originDepartment(selected.ngoId)})` : ''}
          </p>
          <DeliveryDestination
            data={data}
            operation={selected}
            compact
            origin={data.warehouses.find((w) => w.id === selected.warehouseId)?.position}
          />
          {canBrigade(data, 'transfers') ? (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy || changed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                Mi brigada puede trasladar esta carga al destino indicado.
              </label>
              <p className="field-hint">
                El retiro se registra después. Un retiro parcial exige motivo y libera el resto de
                la reserva.
              </p>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn secondary"
                  disabled={busy}
                  onClick={() => setSelected(undefined)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || changed || !confirmed}
                  onClick={claim}
                >
                  Asumir entrega
                </button>
              </div>
            </>
          ) : (
            <p>Solo una persona autorizada para traslados puede asumir esta entrega.</p>
          )}
        </CommunityDialog>
      )}
    </>
  );
}
export default function AvailablePickups(p: PageProps) {
  return (
    <>
      <Header title="Ayuda disponible" back="/brigada/dashboard" />
      <RegionScopeBar
        summary={p.data.workspace.regionSummary}
        label="Filtrar ayuda disponible por departamento"
      />
      <PickupOffers {...p} />
    </>
  );
}
