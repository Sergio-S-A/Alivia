"""Captura manual de sedes OSM y recorridos. Nunca se ejecuta desde la aplicación."""
import json
import re
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / 'server/data/piura-operations.json'
EVIDENCE = ROOT / 'docs/geography/operations'
EVIDENCE.mkdir(exist_ok=True)
NOW = datetime.now(timezone.utc).isoformat()
geography = json.loads((ROOT / 'server/data/piura-geography.json').read_text())
CASTILLA = {'position': [-5.2016348, -80.6224752], 'reference': 'Castilla', 'source': 'https://www.openstreetmap.org/node/3285242971'}
cache = json.loads(TARGET.read_text()) if TARGET.exists() else {'routes': []}

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Reto21/0.5 geographic-verification'})
    with urllib.request.urlopen(req, timeout=30) as response:
        return response.read()

def osm_node(node_id):
    file = EVIDENCE / f'node-{node_id}.osm'
    if not file.exists():
        file.write_bytes(get(f'https://www.openstreetmap.org/api/0.6/node/{node_id}'))
    node = ET.fromstring(file.read_bytes()).find('node')
    return [float(node.get('lat')), float(node.get('lon'))]

sites = [
    dict(id='acopio-amanecer', csvId='CEN-UDEP-ACO', name='UDEP · acceso por Ramón Mugica', node=5029556005,
         address='Av. Ramón Mugica 131, Urb. San Eduardo, Piura', coordinateKind='Acceso cartografiado de la sede',
         documentedAt='2023-03-16', documentedUse='Punto de acopio de la campaña Todos somos Piura',
         operationalSource='https://www.udep.edu.pe/hoy/2023/03/reinicia-todos-somos-piura-para-ayudar-a-los-damnificados-de-la-region/',
         note='La fuente sitúa el acopio en la puerta principal. Se usa un acceso OSM por Ramón Mugica; no un almacén interno. Actividad actual sin confirmar.'),
    dict(id='acopio-puente', csvId='CEN-COER-PIU', name='COER Piura · acceso a la sede', node=11053482014,
         address='Carretera Piura–Sullana km 5.5, Veintiséis de Octubre', coordinateKind='Acceso cartografiado de la sede',
         documentedAt='2026-08-08', documentedUse='Almacenes de bienes de ayuda humanitaria del COER',
         operationalSource='https://www.gob.pe/institucion/mpfn/noticias/1427392-fiscalia-de-prevencion-del-delito-de-piura-verifico-condiciones-de-almacenes-del-coer-para-garantizar-atencion-humanitaria',
         note='CSV CEN-COER-PIU y sede OSM 397142650. El acceso no localiza los ambientes internos ni acredita disponibilidad actual.'),
    dict(id='acopio-manos', csvId=None, name='Pinacoteca Municipal · Museo Vicús', node=5177275421,
         address='Av. Sullana con Jr. Huánuco, Piura', coordinateKind='Punto cartográfico de la sede',
         documentedAt='2017-05-31', documentedUse='Centro de acopio municipal documentado durante la emergencia de 2017',
         operationalSource='https://cdn.www.gob.pe/uploads/document/file/3286638/ACTA_SESION_31-05-17.pdf?v=1655917477',
         addressSource='https://www.gob.pe/institucion/munipiura/noticias/1011562-museo-municipal-vicus-acogera-exposicion-artistica-individual-mundos-oniricos',
         note='Acopio histórico, no centro activo verificado. Punto OSM del Museo Vicús que alberga la pinacoteca; el ambiente de almacenamiento no está georreferenciado.'),
]
for site in sites:
    site['position'] = osm_node(site['node'])
    site['source'] = f'https://www.openstreetmap.org/node/{site.pop("node")}'
    site['reference'] = site['name']
    site['currentStatus'] = 'ACTIVIDAD_ACTUAL_NO_VERIFICADA'
    site['capturedAt'] = NOW
    site['simulatedAssociation'] = True

def route(start, end, via=None):
    route_id = f'{start["id"]}:{end}:{"alternative" if via else "normal"}'
    previous = next((r for r in cache['routes'] if r['id'] == route_id and r['origin'] == start['position']), None)
    if previous and not (via and end == 'monte-castillo' and previous.get('via') != 'Castilla / Catacaos'):
        return previous
    intermediate = [CASTILLA['position']] if via else []
    if via and end == 'monte-castillo':
        intermediate.append(geography['places']['catacaos']['position'])
    points = [start['position'], *intermediate, geography['places'][end]['position']]
    locations = ';'.join(f'{lon},{lat}' for lat, lon in points)
    url = f'https://router.project-osrm.org/route/v1/driving/{locations}?overview=full&geometries=geojson&steps=true&alternatives=false'
    result = json.loads(get(url))
    if result.get('code') != 'Ok':
        raise ValueError(f'No hay geometría vial: {route_id}')
    found = result['routes'][0]
    steps = [s for leg in found['legs'] for s in leg['steps']]
    captured = dict(id=route_id, **{'from': start['id'], 'to': end}, origin=start['position'],
                    kind='alternative' if via else 'normal', url=url, capturedAt=NOW,
                    source='OpenStreetMap / OSRM · captura estática de conducción',
                    distance=found['distance'], duration=found['duration'], via='Castilla / Catacaos' if via and end == 'monte-castillo' else 'Castilla' if via else None,
                    points=[[lat, lon] for lon, lat in found['geometry']['coordinates']],
                    waypoints=result['waypoints'], roadNames=list(dict.fromkeys(s['name'] for s in steps if s['name'])),
                    steps=[dict(name=s['name'], distance=s['distance'], points=[[lat, lon] for lon, lat in s['geometry']['coordinates']]) for s in steps])
    cache['routes'].append(captured)
    TARGET.write_text(json.dumps(cache, ensure_ascii=False))
    print(f'{route_id}: {found["distance"]/1000:.2f} km', flush=True)
    time.sleep(.3)
    return captured

routes = []
communes = [key for key in geography['places'] if not key.startswith('acopio-')]
for site in sites:
    for commune in communes:
        routes.append(route(site, commune))
        if commune not in ['piura', 'cura-mori']:
            # Castilla es un waypoint real. OSRM conserva los sentidos de circulación.
            # No se unen puntos manualmente; la geometría completa sigue vías OSM.
            routes.append(route(site, commune, 'castilla'))

direct = next(r for r in routes if r['from'] == 'acopio-amanecer' and r['to'] == 'catacaos' and r['kind'] == 'normal')
gullman = next(s for s in direct['steps'] if s['name'] == 'Avenida Guillermo Gullman' and s['distance'] > 500)
middle = len(gullman['points']) // 2
block_points = gullman['points'][middle-2:middle+3]
cura = next(r for r in routes if r['from'] == 'acopio-amanecer' and r['to'] == 'cura-mori')
closures = [
    dict(id='gullman-inundacion-demo', name='Av. Guillermo Gullman · inundación simulada', points=block_points,
         reason='Agua sobre la calzada impide el paso del vehículo del escenario.', evidence='SIMULADO', eventDate=None,
         source=None, note='No es un cierre reportado en 2017 ni una alerta de tránsito vigente.'),
    dict(id='cucungara-acceso-demo', name='Acceso final a Cucungará · cierre simulado', points=cura['points'][-5:],
         reason='Acceso final bloqueado en el escenario; sin alternativa precargada verificada.', evidence='SIMULADO', eventDate=None,
         source=None, note='No acredita aislamiento real de Cura Mori ni cierre de todos sus accesos.'),
]
output = dict(version='piura-operations-20261010-v2', capturedAt=NOW, sites=sites, routes=routes, closures=closures, alternativeWaypoint=CASTILLA,
              limitations='Geometrías de conducción OSM; no acreditan paso de camiones, estado actual de puentes ni tránsito durante 2017. Asociaciones a ONG, bloqueos, existencias y operaciones simuladas.')
formatted = json.dumps(output, ensure_ascii=False, indent=2)
# Una pareja por línea conserva todos los vértices y facilita revisar el catálogo.
formatted = re.sub(r'\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]', lambda m: f'[{m[1]}, {m[2]}]', formatted)
TARGET.write_text(formatted)
print('Catálogo operativo geográfico guardado.', flush=True)
