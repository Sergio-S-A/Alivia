"""Build the versioned Peru reference from the INEI IDE GeoPackages.

Input files: DEPARTAMENTO.gpkg, PROVINCIA.gpkg, DISTRITO.gpkg and the three
original .rar downloads. Supports optional Douglas-Peucker simplification
(--simplify) to keep all 25 departmental geometry archives compact for low-RAM
servers and low-bandwidth mobile clients.
The application uses the generated files; Python is only an import tool.
"""
import argparse
import gzip
import hashlib
import json
import sqlite3
import struct
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class GeometryReader:
    def __init__(self, blob):
        if blob[:2] != b"GP" or blob[2] != 0 or blob[3] & 16:
            raise ValueError("Unsupported or empty GeoPackage geometry")
        endian = "<" if blob[3] & 1 else ">"
        if struct.unpack_from(endian + "i", blob, 4)[0] != 4326:
            raise ValueError("Expected original EPSG:4326 coordinates")
        self.blob = blob
        self.offset = 8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(blob[3] >> 1) & 7]
        self.extent = [180, 90, -180, -90]

    def read(self, fmt):
        value = struct.unpack_from(fmt, self.blob, self.offset)
        self.offset += struct.calcsize(fmt)
        return value

    def geometry(self):
        endian = "<" if self.read("B")[0] else ">"
        kind, = self.read(endian + "I")
        count, = self.read(endian + "I")
        if kind == 6:
            polygons = [self.geometry() for _ in range(count)]
            if any(p["type"] != "Polygon" for p in polygons):
                raise ValueError("Invalid MultiPolygon member")
            return {"type": "MultiPolygon", "coordinates": [p["coordinates"] for p in polygons]}
        if kind != 3:
            raise ValueError("Expected original XY Polygon or MultiPolygon")
        rings = []
        for _ in range(count):
            points, = self.read(endian + "I")
            ring = [list(self.read(endian + "dd")) for _ in range(points)]
            if len(ring) < 4 or ring[0] != ring[-1]:
                raise ValueError("Invalid source ring")
            for x, y in ring:
                if not -180 <= x <= 180 or not -90 <= y <= 90:
                    raise ValueError("Invalid original coordinate")
                self.extent = [min(self.extent[0], x), min(self.extent[1], y), max(self.extent[2], x), max(self.extent[3], y)]
            rings.append(ring)
        return {"type": "Polygon", "coordinates": rings}


def rows(path, table):
    with sqlite3.connect(f"file:{path}?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("Invalid GeoPackage integrity")
        if db.execute("SELECT srs_id FROM gpkg_contents WHERE table_name=?", (table,)).fetchone()[0] != 4326:
            raise ValueError("Unexpected coordinate system")
        return [dict(row) for row in db.execute(f'SELECT * FROM "{table}"')]


def _sq_seg_dist(point, start, end):
    x, y = start
    dx, dy = end[0] - x, end[1] - y
    if dx != 0 or dy != 0:
        t = ((point[0] - x) * dx + (point[1] - y) * dy) / (dx * dx + dy * dy)
        if t > 1:
            x, y = end
        elif t > 0:
            x += dx * t
            y += dy * t
    return (point[0] - x) ** 2 + (point[1] - y) ** 2


def _douglas_peucker(points, sq_tol):
    if len(points) <= 2:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        max_d, idx = 0.0, -1
        for i in range(a + 1, b):
            d = _sq_seg_dist(points[i], points[a], points[b])
            if d > max_d:
                max_d, idx = d, i
        if max_d > sq_tol and idx != -1:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return [points[i] for i, flag in enumerate(keep) if flag]


def simplify_ring(ring, tolerance):
    if tolerance <= 0:
        return ring
    if len(ring) <= 5:
        out = [[round(x, 5), round(y, 5)] for x, y in ring]
        out[-1] = out[0]
        return out
    simplified = _douglas_peucker(ring[:-1], tolerance * tolerance)
    if len(simplified) < 3:
        simplified = [ring[0], ring[len(ring) // 3], ring[(2 * len(ring)) // 3]]
    out = [[round(x, 5), round(y, 5)] for x, y in simplified]
    out.append(out[0])
    return out


def simplify_geometry(geometry, tolerance):
    if tolerance <= 0:
        return geometry
    if geometry["type"] == "Polygon":
        return {"type": "Polygon", "coordinates": [simplify_ring(r, tolerance) for r in geometry["coordinates"]]}
    return {
        "type": "MultiPolygon",
        "coordinates": [[simplify_ring(r, tolerance) for r in poly] for poly in geometry["coordinates"]],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--output", type=Path, default=Path("apps/api/src/data/peru"))
    parser.add_argument("--simplify", type=float, default=0.0, help="Douglas-Peucker tolerance in degrees (e.g. 0.0004 ~44m)")
    args = parser.parse_args()
    sources = []
    for name in ["Departamento", "Provincia", "Distrito"]:
        archive, package = args.directory / (name + ".rar"), args.directory / (name.upper() + ".gpkg")
        sources.append({"url": f"https://ide.inei.gob.pe/files/{name}.rar", "archiveSha256": sha(archive), "packageSha256": sha(package), "archiveBytes": archive.stat().st_size})
    version = "inei-ide-2023-" + hashlib.sha256(json.dumps(sources, sort_keys=True).encode()).hexdigest()[:12]
    departments, provinces, districts, geometries = {}, {}, {}, defaultdict(dict)
    for table, target in [("DEPARTAMENTO", departments), ("PROVINCIA", provinces), ("DISTRITO", districts)]:
        for row in rows(args.directory / (table + ".gpkg"), table):
            code = row["ccdd"] + (row["ccpp"] if table != "DEPARTAMENTO" else "") + (row["ccdi"] if table == "DISTRITO" else "")
            if not code.isdigit() or len(code) != {"DEPARTAMENTO": 2, "PROVINCIA": 4, "DISTRITO": 6}[table] or code in target:
                raise ValueError("Invalid or duplicate original code")
            if table == "DISTRITO" and code != row["ubigeo"]:
                raise ValueError("UBIGEO does not match its original parents")
            if table != "DEPARTAMENTO" and row["ccdd"] not in departments:
                raise ValueError("Missing department")
            if table == "DISTRITO" and code[:4] not in provinces:
                raise ValueError("Missing province")
            reader = GeometryReader(row["geom"])
            geometry = reader.geometry()
            if reader.offset != len(reader.blob):
                raise ValueError("Unparsed source coordinates")
            name = row[{"DEPARTAMENTO": "nombdep", "PROVINCIA": "nombprov", "DISTRITO": "nombdist"}[table]]
            target[code] = {"code": code, "name": name, "bounds": reader.extent}
            if table != "DEPARTAMENTO":
                target[code]["departmentCode"] = row["ccdd"]
                if departments[row["ccdd"]]["name"] != row["nombdep"]:
                    raise ValueError("Department names differ between original layers")
            if table == "DISTRITO":
                target[code]["provinceCode"] = code[:4]
                if provinces[code[:4]]["name"] != row["nombprov"]:
                    raise ValueError("Province names differ between original layers")
                geometries[row["ccdd"]][code] = {
                    "type": "Feature",
                    "properties": {"code": code, "name": name, "catalogVersion": version, "source": row["fuente"]},
                    "geometry": simplify_geometry(geometry, args.simplify),
                }
    args.output.mkdir(parents=True, exist_ok=True)
    geometry_files = []
    for department, features in sorted(geometries.items()):
        path = args.output / ("districts-" + department + ".json.gz")
        content = json.dumps(features, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
        path.write_bytes(gzip.compress(content, compresslevel=9, mtime=0))
        geometry_files.append({"file": path.name, "sha256": sha(path), "bytes": path.stat().st_size, "districts": len(features)})
    metadata = {"version": version, "country": {"code": "PE", "name": "Perú"}, "publisher": "INEI", "edition": "2023", "capturedAt": datetime.now(timezone.utc).isoformat(), "portal": "https://ide.inei.gob.pe/", "referenceOnly": True,
                "limitation": "Edición 2023 según el portal de descarga. Límites distritales de referencia; no delimitan una comunidad ni certifican el estado territorial vigente.",
                **({"simplificationToleranceDeg": args.simplify} if args.simplify > 0 else {}),
                "sources": sources, "counts": {"departments": len(departments), "provinces": len(provinces), "districts": len(districts)}, "geometryFiles": geometry_files}
    catalog = {"metadata": metadata, "departments": list(departments.values()), "provinces": list(provinces.values()), "districts": list(districts.values())}
    (args.output / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n")
    print(json.dumps({"version": version, "counts": metadata["counts"], "geometryBytes": sum(f["bytes"] for f in geometry_files)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
