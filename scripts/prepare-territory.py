"""Capture official geography; preserve CSV identity and unresolved records.

Usage: python3 scripts/prepare-territory.py --csv-dir /path/to/supplied/csvs
Network calls only during preparation. Existing captures are reused.
"""
import argparse
import concurrent.futures
import csv
import datetime
import gzip
import hashlib
import json
import math
import pathlib
import unicodedata
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
CAPTURES = ROOT / 'docs/geography/territory'
DATA = ROOT / 'server/data'
INEI = 'https://sig.cenepred.gob.pe/sigrid/rest/services/S06_ICO/MapServer/2110002'
FLOOD = 'https://geosinpad.indeci.gob.pe/indeci/rest/services/SIRAIM/SDE_areasInundadasPiura2017/MapServer/0'
RADIUS = 6371008.8


def write_json(path, data, compressed=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    content = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
    path.write_bytes(gzip.compress(content, mtime=0) if compressed else content)


def capture(path, url, params):
    if path.exists():
        content = gzip.decompress(path.read_bytes()) if path.suffix == '.gz' else path.read_bytes()
        return json.loads(content)
    request_url = url + '?' + urllib.parse.urlencode(params)
    request = urllib.request.Request(request_url, headers={'User-Agent': 'Reto21-geography-preparation/0.4'})
    with urllib.request.urlopen(request, timeout=90) as response:
        data = json.load(response)
    if 'error' in data:
        raise ValueError(data['error'])
    write_json(path, data, path.suffix == '.gz')
    return data


def layer(name, url, where, oid, fields, geojson=False):
    folder = CAPTURES / name
    metadata = capture(folder / 'metadata.json', url, {'f': 'pjson'})
    ids = capture(folder / 'ids.json', url + '/query', {'f': 'json', 'where': where, 'returnIdsOnly': 'true'})['objectIds']
    offsets = range(0, len(ids), 2000)

    def page(offset):
        result = capture(folder / f'page-{offset:05d}.json.gz', url + '/query', {
            'f': 'geojson' if geojson else 'json', 'where': where, 'outFields': fields,
            'returnGeometry': 'true', 'outSR': 4326, 'orderByFields': oid + ' ASC',
            'resultOffset': offset, 'resultRecordCount': 2000,
        })
        features = result['features']
        print(f'{name}: {offset + len(features)}/{len(ids)}', flush=True)
        return features

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        features = [feature for page_result in pool.map(page, offsets) for feature in page_result]
    actual = [feature['properties' if geojson else 'attributes'][oid] for feature in features]
    if len(actual) != len(set(actual)) or set(actual) != set(ids):
        raise ValueError(f'{name}: captura incompleta o duplicada; no publicar')
    return metadata, features


def normalized(value):
    return ''.join(c for c in unicodedata.normalize('NFD', value.strip().upper()) if not unicodedata.combining(c))


def distance(a, b):
    lon1, lat1, lon2, lat2 = map(math.radians, [*a, *b])
    h = math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return 2 * RADIUS * math.atan2(math.sqrt(h), math.sqrt(max(0, 1-h)))


def ring_area(ring):
    # Spherical GeoJSON area (Chamberlain-Duquette). Metric is explicitly approximate.
    return abs(sum(math.radians(b[0]-a[0]) * (2 + math.sin(math.radians(a[1])) + math.sin(math.radians(b[1])))
                   for a, b in zip(ring, ring[1:]))) * RADIUS**2 / 2


def metrics(geometry):
    polygons = [geometry['coordinates']] if geometry['type'] == 'Polygon' else geometry['coordinates']
    area = perimeter = 0
    points = []
    for polygon in polygons:
        for index, ring in enumerate(polygon):
            if len(ring) < 4 or ring[0] != ring[-1]:
                raise ValueError('Anillo oficial no cerrado; no inventar su geometría')
            points.extend(ring)
            area += ring_area(ring) * (1 if index == 0 else -1)
            perimeter += sum(distance(a, b) for a, b in zip(ring, ring[1:]))
    if area < 0 or not points:
        raise ValueError('Área oficial inválida')
    return [min(p[0] for p in points), min(p[1] for p in points), max(p[0] for p in points), max(p[1] for p in points)], area, perimeter


def overview(features, extent):
    # An overview raster is only a rendering of the full official geometry.
    # EPSG:3857 pixel projection matches Leaflet's imageOverlay, including holes.
    from PIL import Image, ImageDraw
    west, south, east, north = extent
    mercator_y = lambda latitude: math.log(math.tan(math.pi / 4 + math.radians(latitude) / 2))
    top, bottom = mercator_y(north), mercator_y(south)
    width = 3072
    height = round(width * (top-bottom) / math.radians(east-west))
    mask = Image.new('L', (width, height), 0)
    draw = ImageDraw.Draw(mask)
    for feature in features:
        geometry = feature['geometry']
        polygons = [geometry['coordinates']] if geometry['type'] == 'Polygon' else geometry['coordinates']
        for polygon in polygons:
            rings = [[((longitude-west)/(east-west)*width, (top-mercator_y(latitude))/(top-bottom)*height)
                      for longitude, latitude in ring] for ring in polygon]
            if len(rings) == 1:
                draw.polygon(rings[0], fill=148)
                continue
            left = max(0, math.floor(min(p[0] for p in rings[0])))
            upper = max(0, math.floor(min(p[1] for p in rings[0])))
            right = min(width, math.ceil(max(p[0] for p in rings[0]))+1)
            lower = min(height, math.ceil(max(p[1] for p in rings[0]))+1)
            if left >= right or upper >= lower:
                continue
            part = Image.new('L', (right-left, lower-upper), 0)
            part_draw = ImageDraw.Draw(part)
            for index, ring in enumerate(rings):
                part_draw.polygon([(x-left, y-upper) for x, y in ring], fill=255 if index == 0 else 0)
            mask.paste(148, (left, upper), part)
    image = Image.new('RGBA', mask.size, (24, 125, 204, 0))
    image.putalpha(mask)
    image.save(ROOT / 'public/piura-flood-2017-overview.png')
    return {'url': '/piura-flood-2017-overview.png', 'width': width, 'height': height,
            'projection': 'EPSG:3857', 'note': 'Vista general rasterizada de todos los polígonos oficiales. Al acercar se consulta la geometría vectorial completa.'}


def save_flood(features, metadata):
    folder = DATA / 'flood-2017'
    index = []
    for offset in range(0, len(features), 2000):
        page = f'page-{offset:05d}.json.gz'
        batch = features[offset:offset+2000]
        write_json(folder / page, batch, True)
        index.extend({'id': f['properties']['OBJECTID'], 'bbox': f['bbox'], 'page': page} for f in batch)
    write_json(folder / 'index.json', index)
    write_json(DATA / 'piura-flood-2017-meta.json', metadata)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--csv-dir', type=pathlib.Path, required=True)
    args = parser.parse_args()
    captured = datetime.datetime.now(datetime.timezone.utc).isoformat()
    ineimeta, census = layer('inei-2017', INEI, "nomb_dep = 'PIURA'", 'objectid_1',
                            'arnombre,nomb_dep,nomb_pro,nomb_dist,codccpp,pob_total,objectid_1')
    index = {}
    for feature in census:
        attr = feature['attributes']
        index.setdefault(tuple(normalized(attr[k]) for k in ['arnombre', 'nomb_dist', 'nomb_pro']), []).append(feature)
    reviews = json.loads((CAPTURES / 'google-maps-review.json').read_text())
    review_by_name = {normalized(r['name']): r for r in reviews['places']}
    originals = {}

    def read_csv(filename):
        path = args.csv_dir / filename
        originals[filename] = hashlib.sha256(path.read_bytes()).hexdigest()
        with path.open(encoding='utf-8-sig', newline='') as file:
            return list(csv.DictReader(file))

    localities = []
    for row in read_csv('centros_poblados.csv'):
        matches = index.get(tuple(normalized(row[k]) for k in ['nombre', 'distrito', 'provincia']), [])
        review = review_by_name.get(normalized(row['nombre']))
        # Name + district + province must all match. No nearest-neighbour or fuzzy identity joins.
        official = matches[0] if len(matches) == 1 else None
        csv_position = [float(row['latitud']), float(row['longitud'])]
        reference = {'position': csv_position, 'source': row['fuente_coord'], 'date': row['fecha_consulta'], 'confidence': row['confianza_espacial']}
        if official:
            attr, point = official['attributes'], official['geometry']
            position = [point['y'], point['x']]
            source = INEI
            status = 'VERIFICADA_INEI_2017'
            note = 'Punto censal de localidad, no perímetro ni población actual.'
            code = attr['codccpp']
        else:
            # Original CSV reference stays visible as such; ambiguous identities are not mapped.
            ambiguous = bool(review and review.get('ambiguousIdentity'))
            position = None if ambiguous else csv_position
            source, status, code = row['fuente_coord'], 'REFERENCIA_CSV', None
            note = review.get('note', 'Referencia cartográfica CSV; falta corroboración oficial de identidad.') if review else 'Sin revisión de identidad.'
        localities.append({'id': row['id'], 'name': row['nombre'], 'district': row['distrito'], 'province': row['provincia'],
                           'position': position, 'source': source, 'status': status, 'ineiCode': code,
                           'csvReference': reference, 'googleReview': review, 'note': note, 'boundary': None, 'operational': False})
    facilities = [{
        'id': row['id'], 'name': row['nombre'], 'kind': row['tipo'], 'district': row['distrito'], 'province': row['provincia'],
        'position': [float(row['latitud']), float(row['longitud'])], 'source': row['fuente_coord'],
        'date': row['fecha_consulta'], 'status': row['estado_operativo'], 'note': row['nota'], 'operational': False,
    } for row in read_csv('instalaciones_cartografiadas.csv')]
    logistics = [{
        'id': row['id'], 'name': row['nombre'], 'kind': row['tipo'], 'district': row['distrito'], 'province': row['provincia'],
        'position': None, 'referenceId': row['referencia_geografica_id'] or None, 'operator': row['operador'],
        'date': row['fecha_dato'], 'status': row['estado_actual'], 'source': row['url_fuente'],
        'note': row['restricciones'] or row['observaciones'], 'operational': False,
    } for row in read_csv('centros_logisticos.csv')]
    shelters = read_csv('albergues.csv')
    write_json(DATA / 'piura-territory.json', {
        'capturedAt': captured, 'definition': 'Comunidad: núcleo poblado o sector habitado identificable por nombre, distrito y provincia. Un punto es una referencia; su huella requiere una geometría propia verificable.',
        'localities': localities, 'facilities': facilities, 'logistics': logistics,
        'quality': {'localityCount': len(localities), 'officialMatches': sum(c['ineiCode'] is not None for c in localities),
                    'unmappedLocalities': sum(c['position'] is None for c in localities), 'facilities': len(facilities),
                    'unlocatedLogistics': len(logistics), 'unlocatedShelters': len(shelters), 'csvSha256': originals},
        'censusSource': INEI, 'censusDescription': ineimeta['description'],
    })
    floodmeta, features = layer('indeci-2017', FLOOD, '1=1', 'OBJECTID', 'OBJECTID,ID,AREA_KM2,SHAPE_LENG', geojson=True)
    for feature in features:
        box, area, perimeter = metrics(feature['geometry'])
        feature['bbox'] = box
        feature['properties']['areaApproxM2'] = round(area, 2)
        feature['properties']['perimeterApproxM'] = round(perimeter, 2)
    extent = floodmeta['extent']
    flood_captured = datetime.datetime.fromtimestamp(max(p.stat().st_mtime for p in (CAPTURES / 'indeci-2017').glob('page-*.json.gz')), datetime.timezone.utc).isoformat()
    metadata = {'source': FLOOD, 'publisher': 'INDECI · GeoSINPAD', 'year': 2017, 'capturedAt': flood_captured, 'preparedAt': captured,
                'featureCount': len(features), 'extent': [extent['xmin'], extent['ymin'], extent['xmax'], extent['ymax']],
                'metricsMethod': 'Área y perímetro aproximados sobre esfera de radio 6371008.8 m; geometría oficial sin simplificación.',
                'sourceAreaWarning': 'AREA_KM2 no se usa como medida: su unidad no está acreditada en los metadatos del servicio.',
                'limitation': 'Huella histórica de inundación de 2017. No es peligro vigente. Ausencia de polígono no acredita ausencia de inundación.'}
    metadata['overview'] = overview(features, metadata['extent'])
    save_flood(features, metadata)
    print(json.dumps({'localities': len(localities), 'officialMatches': sum(c['ineiCode'] is not None for c in localities),
                      'floodPolygons': len(features)}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
