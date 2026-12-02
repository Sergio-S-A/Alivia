import type { FeatureCollection } from 'geojson';
import { api } from './api';
import type { AdministrativeArea } from './types';

export interface AdministrativeOption {
  code: string;
  name: string;
  bounds: [number, number, number, number];
  departmentCode?: string;
  provinceCode?: string;
}
export interface AdministrativeMetadata {
  version: string;
  edition: string;
  publisher: string;
  portal: string;
  limitation: string;
}
export interface AdministrativeList {
  metadata?: AdministrativeMetadata;
  version?: string;
  items: AdministrativeOption[];
}
const cache = new Map<string, Promise<unknown>>();
function read<T>(path: string): Promise<T> {
  const found = cache.get(path);
  if (found) return found as Promise<T>;
  if (cache.size >= 32) cache.delete(cache.keys().next().value!);
  const request = api<T>(path).catch((error) => {
    cache.delete(path);
    throw error;
  });
  cache.set(path, request);
  return request;
}
export interface TerritorySearchItem extends AdministrativeArea {
  label: string;
}
export const administrativeList = (level: string, parent = '') =>
  read<AdministrativeList>(
    `/territory/${level}${parent ? '?parent=' + encodeURIComponent(parent) : ''}`,
  );
export const administrativeGeometry = (area: AdministrativeArea) =>
  read<FeatureCollection>(`/territory/district/${area.districtCode}`);
export const searchTerritory = (query = '') =>
  read<{ version: string; items: TerritorySearchItem[] }>(
    `/territory/search${query ? '?q=' + encodeURIComponent(query) : ''}`,
  );
export const locateTerritoryPoint = (lat: number, lng: number) =>
  api<{ version: string; area: AdministrativeArea | null }>(
    `/territory/locate?lat=${encodeURIComponent(lat.toFixed(6))}&lng=${encodeURIComponent(lng.toFixed(6))}`,
  );
export const emptyAdministrativeArea: AdministrativeArea = {
  countryCode: 'PE',
  departmentCode: '',
  provinceCode: '',
  districtCode: '',
  catalogVersion: '',
};
export const administrativePayload = (area: AdministrativeArea) => ({
  countryCode: area.countryCode,
  departmentCode: area.departmentCode,
  provinceCode: area.provinceCode,
  districtCode: area.districtCode,
  catalogVersion: area.catalogVersion,
});
