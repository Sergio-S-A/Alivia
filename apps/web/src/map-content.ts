import type { GeographicReference } from './types';

export function popup(
  name: string,
  description: string,
  source?: string,
  linkLabel = 'Consultar fuente',
) {
  const box = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = name;
  box.append(title);
  const detail = document.createElement('p');
  detail.textContent = description;
  box.append(detail);
  if (source?.startsWith('https://')) {
    const link = document.createElement('a');
    link.href = source;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = linkLabel;
    box.append(link);
  }
  return box;
}

export function collectionPopup(site: GeographicReference) {
  const box = popup(
    site.reference,
    `${site.address ?? ''}. ${site.coordinateKind ?? 'Referencia de sede'}.`,
    site.source,
    'Consultar ubicación',
  );
  if (site.operationalSource?.startsWith('https://')) {
    const link = document.createElement('a');
    link.href = site.operationalSource;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `Uso documentado · ${site.documentedAt}`;
    box.append(document.createElement('br'), link);
  }
  return box;
}
