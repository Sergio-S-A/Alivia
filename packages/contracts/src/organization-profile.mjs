const text = (value) => (typeof value === 'string' ? value.trim() : '');

// Compare editable values, not server metadata or the order of object keys.
export function organizationProfileSignature(profile) {
  const area = profile?.administrativeArea;
  return JSON.stringify([
    text(profile?.name),
    text(profile?.zone) || text(area?.districtName),
    text(profile?.contact),
    area
      ? ['countryCode', 'departmentCode', 'provinceCode', 'districtCode'].map((key) =>
          text(area[key]),
        )
      : null,
  ]);
}

export function sameOrganizationProfile(current, next) {
  return organizationProfileSignature(current) === organizationProfileSignature(next);
}
