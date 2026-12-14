"""Outils communs aux scripts de construction des bases Vol-… (restos, lieux d'intérêt, …)."""
import json, math, re, subprocess, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data'


def rotate(airports, limit, month=None):
    """Rotation mensuelle : chaque mois, la recherche Google commence plus loin dans la liste,
    pour que tous les aéroports soient couverts en quelques mois malgré le plafond d'appels."""
    import datetime
    if not limit or len(airports) <= limit:
        return airports
    pages = math.ceil(len(airports) / limit)
    d = month or datetime.date.today()
    k = ((d.year * 12 + d.month) % pages) * limit
    log(f'Rotation Google : page {k // limit + 1}/{pages} (aéroports {k + 1} à {min(k + limit, len(airports))} sur {len(airports)})')
    return airports[k:] + airports[:k]


def log(*a):
    print(*a, flush=True)


def hav(lat1, lon1, lat2, lon2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl, dn = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dl / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dn / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def in_poly(lat, lon, poly):
    c = False
    j = len(poly) - 1
    for i in range(len(poly)):
        yi, xi = poly[i]
        yj, xj = poly[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def norm(s):
    s = unicodedata.normalize('NFD', (s or '').lower())
    return re.sub(r'[^a-z0-9]', '', ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn'))


def centroid(ring):
    """ring = [(lon, lat), …] (GeoJSON) -> (lat, lon)"""
    n = len(ring)
    return sum(p[1] for p in ring) / n, sum(p[0] for p in ring) / n


def load_airports():
    raw = json.loads((DATA / 'airports.json').read_text(encoding='utf-8'))
    return [{'code': r[0], 'name': r[1], 'lat': r[2], 'lon': r[3], 'rwy': r[6]} for r in raw]


def iter_geojsonseq(path):
    """Lit un fichier produit par `osmium export -f geojsonseq` et rend (id, tags, lat, lon, ring|None, type de géométrie).
    Les contours d'aéroports dessinés en lignes fermées sont aussi rendus comme anneaux."""
    with open(path, encoding='utf-8') as f:
        for line in f:
            line = line.strip().lstrip('\x1e')
            if not line:
                continue
            try:
                ft = json.loads(line)
            except ValueError:
                continue
            t = ft.get('properties') or {}
            g = ft.get('geometry') or {}
            gt = g.get('type')
            ring = None
            if gt == 'Point':
                lon, lat = g['coordinates'][:2]
            elif gt == 'Polygon' and g['coordinates']:
                ring = g['coordinates'][0]
                lat, lon = centroid(ring)
            elif gt == 'MultiPolygon' and g['coordinates']:
                ring = max((p[0] for p in g['coordinates'] if p), key=len, default=None)
                if not ring:
                    continue
                lat, lon = centroid(ring)
            elif gt == 'LineString' and len(g['coordinates']) > 3 and g['coordinates'][0] == g['coordinates'][-1] \
                    and (t.get('aeroway') == 'aerodrome'):
                ring = g['coordinates']
                lat, lon = centroid(ring)
            elif gt == 'LineString' and g['coordinates']:
                ring = None
                mid = g['coordinates'][len(g['coordinates']) // 2]
                lon, lat = mid[:2]
            else:
                continue
            yield ft.get('id') or '', t, lat, lon, ring, gt


class Grid:
    """Index spatial en grille de 0,1° pour les listes de points."""
    CELL = 0.1

    def __init__(self):
        self.cells = {}

    def key(self, lat, lon):
        return int(math.floor(lat / self.CELL)), int(math.floor(lon / self.CELL))

    def add(self, lat, lon, item):
        self.cells.setdefault(self.key(lat, lon), []).append(item)

    def near(self, lat, lon, radius_m):
        dlat = radius_m / 111000.0
        dlon = radius_m / (111000.0 * max(0.2, math.cos(math.radians(lat))))
        i0, j0 = self.key(lat - dlat, lon - dlon)
        i1, j1 = self.key(lat + dlat, lon + dlon)
        for i in range(i0, i1 + 1):
            for j in range(j0, j1 + 1):
                yield from self.cells.get((i, j), ())


def git_commit(paths, msg):
    try:
        subprocess.run(['git', 'add', *paths], cwd=ROOT, check=True)
        if subprocess.run(['git', 'diff', '--cached', '--quiet'], cwd=ROOT).returncode == 0:
            return
        subprocess.run(['git', 'commit', '-q', '-m', msg], cwd=ROOT, check=True)
        subprocess.run(['git', 'pull', '-q', '--rebase', '-X', 'theirs', 'origin', 'main'], cwd=ROOT, check=True)
        subprocess.run(['git', 'push', '-q', 'origin', 'HEAD:main'], cwd=ROOT, check=True)
        log('  (enregistré dans git)')
    except Exception as e:  # noqa: BLE001
        log(f'  git : {e}')
