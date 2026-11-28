"""Reconstruye límites GeoJSON desde la captura OSM local, sin inventar vértices."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = json.loads((root / 'docs/geography/osm-boundaries-source.json').read_text())
features = []
communes = {1986170: 'bernal', 1986174: 'catacaos', 1986179: 'cura-mori',
            1986188: 'la-arena', 1986192: 'la-union', 1986208: 'piura'}
for relation in source['response']['elements']:
    ways = []
    for member in relation['members']:
        if member['type'] == 'way' and member['role'] == 'inner':
            raise ValueError('La captura incluye anillos interiores: requiere asociarlos antes de exportar.')
        if member['type'] == 'way' and member['role'] == 'outer':
            ways.append([[p['lon'], p['lat']] for p in member['geometry']])
    rings = []
    while ways:
        ring = ways.pop(0)
        while ring[0] != ring[-1]:
            for i, way in enumerate(ways):
                if way[0] == ring[-1]:
                    ring += way[1:]
                    ways.pop(i)
                    break
                if way[-1] == ring[-1]:
                    ring += list(reversed(way))[1:]
                    ways.pop(i)
                    break
            else:
                raise ValueError(f"Límite OSM sin cerrar: {relation['id']}")
        if len(ring) < 4:
            raise ValueError('Anillo incompleto.')
        rings.append([ring])
    features.append({'type': 'Feature', 'properties': {
        'name': relation['tags']['name'],
        'source': f"https://www.openstreetmap.org/relation/{relation['id']}",
        'communeId': communes[relation['id']], 'kind': 'district',
        'affectedPerimeterVerified': False
    }, 'geometry': {'type': 'MultiPolygon', 'coordinates': rings}})
output = {'type': 'FeatureCollection', 'features': features}
target = root / 'public/piura-districts.geojson'
target.write_text(json.dumps(output, ensure_ascii=False))
print(f'{len(features)} límites OSM reconstruidos desde la captura local.')
