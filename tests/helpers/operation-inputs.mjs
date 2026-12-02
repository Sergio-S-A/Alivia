import { administrativeMetadata } from '../../apps/api/src/administrative-territory.mjs';

export const piuraArea = {
  countryCode: 'PE',
  departmentCode: '20',
  provinceCode: '2001',
  districtCode: '200104',
  catalogVersion: administrativeMetadata.version,
};

export function supportPayload(state, requestId, warehouseId, lines) {
  const request = state.requests.find((row) => row.id === requestId);
  return { id: request.id, version: request.version, warehouseId, lines: lines ?? request.lines };
}
