"""Captura puntual de lugares OSM y trazados OSRM. No descarga teselas."""
import json
import time
import urllib.request
from pathlib import Path
from datetime import datetime, timezone

root = Path(__file__).resolve().parents[1]
source = json.loads((root / 'docs/geography/osm-places-source.json').read_text())
elements = {e['id']: e for e in source['response']['elements']}
definitions = {
    'piura': 272379571, 'catacaos': 320109749, 'la-arena': 2610809562,
    'cura-mori': 3285241339, 'la-union': 2610809567, 'bernal': 2611314855,
    'monte-castillo': 10279069262, 'acopio-amanecer': 272379571,
    'acopio-puente': 3285242971, 'acopio-manos': 7573595458,
}
places = {key: {'position': [elements[value]['lat'], elements[value]['lon']],
                'reference': elements[value]['tags']['name'],
                'source': f'https://www.openstreetmap.org/node/{value}'}
          for key, value in definitions.items()}
pairs = [
    ('acopio-puente', 'piura'), ('acopio-manos', 'piura'),
    ('piura', 'catacaos'), ('piura', 'monte-castillo'),
    ('monte-castillo', 'catacaos'), ('monte-castillo', 'la-arena'),
    ('catacaos', 'la-arena'), ('catacaos', 'cura-mori'),
    ('la-arena', 'cura-mori'), ('cura-mori', 'bernal'),
    ('la-arena', 'la-union'), ('la-union', 'bernal'),
]
pairs += [(b, a) for a, b in list(pairs)]
target = root / 'server/data/piura-geography.json'
capture = json.loads(target.read_text()) if target.exists() else {}
cached = capture.get('routes', [])
routes = []
changed = False
for start, end in pairs:
    previous = next((r for r in cached if r['from'] == start and r['to'] == end), None)
    if previous:
        routes.append(previous)
        continue
    a, b = places[start]['position'], places[end]['position']
    url = f'https://router.project-osrm.org/route/v1/driving/{a[1]},{a[0]};{b[1]},{b[0]}?overview=full&geometries=geojson&steps=false'
    request = urllib.request.Request(url, headers={'User-Agent': 'Reto21-Piura/0.2 geography verification'})
    with urllib.request.urlopen(request, timeout=30) as response:
        result = json.load(response)
    if result.get('code') != 'Ok' or not result.get('routes'):
        raise ValueError(f'Trazado no disponible: {start} - {end}')
    route = result['routes'][0]
    changed = True
    routes.append({'from': start, 'to': end, 'url': url, 'distance': route['distance'],
                   'points': [[lat, lon] for lon, lat in route['geometry']['coordinates']],
                   'waypoints': result['waypoints']})
    print(f'{start} → {end}: {route["distance"] / 1000:.2f} km, {len(route["geometry"]["coordinates"])} vértices', flush=True)
    time.sleep(1)
captured = (capture.get('capturedAt') if not changed else None) or datetime.now(timezone.utc).isoformat()
output = {'version': 'piura-osm-20261010-v1', 'capturedAt': captured,
          'license': 'OpenStreetMap contributors · ODbL 1.0', 'places': places, 'routes': routes}
(root / 'server/data').mkdir(exist_ok=True)
(root / 'server/data/piura-geography.json').write_text(json.dumps(output, ensure_ascii=False, indent=2))
print('Captura geográfica guardada. Datos operativos independientes.')
