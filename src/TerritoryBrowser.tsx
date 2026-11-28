import type { Locality, TerritoryCatalog } from './types';

export default function TerritoryBrowser({ catalog, selected, district, onDistrict, onSelect, compact }: { catalog: TerritoryCatalog; selected: string; district: string; onDistrict: (value: string) => void; onSelect: (locality: Locality) => void; compact: boolean }) {
  const localities = catalog.localities.filter(l => !district || l.district === district);
  const locality = catalog.localities.find(l => l.id === selected);
  const districts = [...new Set(catalog.localities.map(l => l.district))].sort((a, b) => a.localeCompare(b, 'es'));
  return <details className={`territory-browser ${compact ? 'compact' : ''}`}>
    <summary>Localidades <span>{catalog.quality.localityCount} referencias · {catalog.quality.officialMatches} identificadas en INEI</span></summary>
    <div className="territory-controls">
      <label>Distrito de la localidad<select value={district} onChange={e => onDistrict(e.target.value)}><option value="">Todos los distritos</option>{districts.map(d => <option key={d}>{d}</option>)}</select></label>
      <label>Localidad / comunidad<select value={selected} onChange={e => { const locality = catalog.localities.find(l => l.id === e.target.value); if (locality) onSelect(locality); }}><option value="">Seleccionar localidad</option>{localities.map(l => <option key={l.id} value={l.id}>{l.name}{!district ? ` · ${l.district}` : ''}{!l.position ? ' · pendiente' : ''}</option>)}</select></label>
    </div>
    {locality ? <div className="territory-detail" aria-live="polite">
      <div className="territory-detail-heading"><strong>{locality.name}</strong><span className={`geo-status ${locality.ineiCode ? 'verified' : 'pending'}`}>{locality.ineiCode ? 'INEI · Censo 2017' : locality.position ? 'Referencia CSV' : 'Identidad pendiente'}</span></div>
      <p>{locality.district} · {locality.province}{locality.ineiCode && ` · Código ${locality.ineiCode}`}</p>
      <p>{locality.position ? `${locality.position[0].toFixed(6)}, ${locality.position[1].toFixed(6)} · Punto de referencia; sin perímetro propio acreditado.` : 'Sin pin: falta una identificación inequívoca de la localidad.'}</p>
      {!locality.ineiCode && <p>{locality.note}</p>}
      <div className="territory-links">{locality.position && locality.source !== locality.csvReference.source && <a href={locality.source} target="_blank" rel="noopener noreferrer">Fuente del punto</a>}<a href={locality.csvReference.source} target="_blank" rel="noopener noreferrer">Referencia original CSV</a>{locality.googleReview && <a href={locality.googleReview.queryUrl} target="_blank" rel="noopener noreferrer">Buscar en Google Maps</a>}</div>
      {locality.googleReview && <details className="territory-review"><summary>Contraste de identidad en Google Maps</summary><p>{locality.googleReview.observedName ?? 'Sin coincidencia inequívoca'}. {locality.googleReview.note}</p></details>}
    </div> : <p className="territory-definition">{catalog.definition} Las referencias del catálogo no tienen una ficha operativa activa.</p>}
    <details className="territory-pending"><summary>Acopios documentados <span>{catalog.collectionSites?.length ?? 0} sedes georreferenciadas</span></summary>
      <ul className="collection-site-list">{catalog.collectionSites?.map(s => <li key={s.id}><strong>{s.name}</strong><small>{s.address} · {s.position.map(n => n.toFixed(6)).join(', ')} · WGS84</small><small>{s.documentedUse} · {s.documentedAt}. Disponibilidad de la sede pendiente de confirmación.</small><div className="territory-links"><a href={s.source} target="_blank" rel="noopener noreferrer">Punto OSM</a><a href={s.operationalSource} target="_blank" rel="noopener noreferrer">Uso documentado</a></div></li>)}</ul>
    </details>
    <details className="territory-pending"><summary>Ubicaciones humanitarias pendientes <span>{catalog.quality.unlocatedLogistics} referencias logísticas · {catalog.quality.unlocatedShelters} albergues</span></summary>
      <p>Las {catalog.quality.facilities} sedes del mapa son referencias físicas. Su ubicación no acredita un almacén, albergue o acopio activo.</p>
      <ul>{catalog.logistics.map(c => <li key={c.id}><strong>{c.name}</strong><small>{c.operator || 'Operador no determinado'} · {c.date || 'Fecha no publicada'} · ubicación exacta pendiente</small><a href={c.source} target="_blank" rel="noopener noreferrer">Fuente documental</a></li>)}</ul>
    </details>
  </details>;
}
