interface Profile {
  name?: string;
  zone?: string;
  contact?: string;
  administrativeArea?: {
    countryCode?: string;
    departmentCode?: string;
    provinceCode?: string;
    districtCode?: string;
    catalogVersion?: string;
    districtName?: string;
  };
}
export function organizationProfileSignature(profile?: Profile): string;
export function sameOrganizationProfile(current?: Profile, next?: Profile): boolean;
