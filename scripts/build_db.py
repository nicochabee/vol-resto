#!/usr/bin/env python3
"""Construit la base des restos/cafés/bars autour des aéroports (OpenStreetMap via Overpass).

Écrit data/restos/<CODE>.json pour chaque aéroport et data/restos/index.json.
Option --detect-missing : compare avec Google Places (clé dans GOOGLE_API_KEY) pour repérer
les lieux absents d'OSM ; le rapport est écrit dans report/ (jamais dans data/).
"""
import argparse, json, math, os, re, subprocess, sys, time, unicodedata, urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data'
OUT = DATA / 'restos'
REPORT = ROOT / 'report'
MIRRORS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]
UA = 'vol-resto-db-builder/1.0 (+https://github.com/nicochabee/vol-resto)'
RADIUS_M = 5800          # ~30 min à vélo (15 km/h) / détour 1,3
KINDS = 'restaurant|cafe|bar|pub|fast_food'
CAP = 350                # lieux gardés par aéroport
CHUNK = 6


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


def overpass(query, tries=4):
    last = None
    for t in range(tries):
        url = MIRRORS[t % len(MIRRORS)]
        try:
            req = urllib.request.Request(url, data=('data=' + urllib.request.quote(query)).encode(),
                                         headers={'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded'})
            with urllib.request.urlopen(req, timeout=150) as r:
                txt = r.read().decode('utf-8', 'replace')
            if txt.lstrip().startswith('{'):
                j = json.loads(txt)
                if not j.get('remark') or j.get('elements'):
                    return j
                last = j['remark'][:120]
            else:
                last = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', txt))[:120]
        except Exception as e:  # noqa: BLE001
            last = str(e)[:120]
        wait = min(30, 6 * (t + 1))
        log(f'  Overpass {url.split("/")[2]} : {last} -> pause {wait}s')
        time.sleep(wait)
    raise RuntimeError(f'Overpass indisponible : {last}')


def build_query(chunk):
    around = lambda r, f: ''.join(f(f'around:{r},{a["lat"]},{a["lon"]}') for a in chunk)  # noqa: E731
    return (
        '[out:json][timeout:180];('
        + around(RADIUS_M, lambda x: f'nwr({x})["amenity"~"^({KINDS})$"]["name"];')
        + ')->.r1;('
        + around(2500, lambda x: f'way({x})["aeroway"="aerodrome"];')
        + ')->.ad;.ad map_to_area->.aa;'
        + f'nwr(area.aa)["amenity"~"^({KINDS})$"]["name"]->.r2;('
        + around(2000, lambda x: f'nwr({x})["aeroway"="terminal"];')
        + ')->.t;(.r1;.r2;);out center tags qt;.ad out geom qt;.t out center tags qt;'
    )


def process_chunk(chunk, elements):
    info = {a['code']: {'polys': [], 'terms': [], 'rest': []} for a in chunk}

    def nearest(lat, lon, mx):
        best, bd = None, 1e18
        for a in chunk:
            d = hav(a['lat'], a['lon'], lat, lon)
            if d < bd:
                best, bd = a, d
        return best if bd <= mx else None

    rest = []
    for e in elements:
        t = e.get('tags') or {}
        if t.get('aeroway') == 'aerodrome' and e.get('geometry'):
            poly = [(g['lat'], g['lon']) for g in e['geometry']]
            clat = sum(p[0] for p in poly) / len(poly)
            clon = sum(p[1] for p in poly) / len(poly)
            a = nearest(clat, clon, 4000)
            if a:
                info[a['code']]['polys'].append(poly)
        elif t.get('aeroway') == 'terminal':
            lat = e.get('lat', (e.get('center') or {}).get('lat'))
            lon = e.get('lon', (e.get('center') or {}).get('lon'))
            if lat is None:
                continue
            a = nearest(lat, lon, 3000)
            if a:
                info[a['code']]['terms'].append((round(lat, 5), round(lon, 5)))
        elif t.get('amenity'):
            rest.append(e)
    for e in rest:
        lat = e.get('lat', (e.get('center') or {}).get('lat'))
        lon = e.get('lon', (e.get('center') or {}).get('lon'))
        if lat is None:
            continue
        t = e['tags']
        best, air = None, False
        for a in chunk:
            if any(in_poly(lat, lon, p) for p in info[a['code']]['polys']):
                best, air = a, True
                break
        if not best:
            best = nearest(lat, lon, RADIUS_M + 700)
            if not best:
                continue
        inf = info[best['code']]
        d = hav(best['lat'], best['lon'], lat, lon)
        for tl, tn in inf['terms']:
            d = min(d, hav(tl, tn, lat, lon))
        if not air and d <= 120 and inf['terms']:
            air = True
        if not air and not inf['terms'] and not inf['polys'] and hav(best['lat'], best['lon'], lat, lon) <= 250:
            air = True
        if not air and d > RADIUS_M:
            continue
        inf['rest'].append([
            f"{e['type'][0]}{e['id']}", t.get('name', ''), t.get('amenity', ''), round(lat, 5), round(lon, 5),
            int(d), 1 if air else 0, t.get('cuisine', ''), t.get('opening_hours', ''),
            t.get('website') or t.get('contact:website') or '',
        ])
    return info



KIND_SET = set(KINDS.split('|'))
KEEP_TAGS = ('name', 'amenity', 'cuisine', 'opening_hours', 'website', 'contact:website')


def _centroid(ring):
    n = len(ring)
    return sum(p[1] for p in ring) / n, sum(p[0] for p in ring) / n  # lat, lon


class PbfIndex:
    """Index spatial (grille de 0,1°) des lieux, aérogares et contours d'aéroports lus depuis `osmium export`."""
    CELL = 0.1

    def __init__(self):
        self.pois, self.terms, self.polys = {}, {}, {}
        self.n = 0
        self.seen = set()

    def _k(self, lat, lon):
        return int(math.floor(lat / self.CELL)), int(math.floor(lon / self.CELL))

    def load(self, path):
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
                    lat, lon = _centroid(ring)
                elif gt == 'MultiPolygon' and g['coordinates']:
                    ring = max((p[0] for p in g['coordinates'] if p), key=len, default=None)
                    if not ring:
                        continue
                    lat, lon = _centroid(ring)
                elif gt == 'LineString' and t.get('aeroway') == 'aerodrome' and len(g['coordinates']) > 3 and g['coordinates'][0] == g['coordinates'][-1]:
                    ring = g['coordinates']
                    lat, lon = _centroid(ring)
                else:
                    continue
                fid = ft.get('id') or ''
                if fid in self.seen:
                    continue
                self.seen.add(fid)
                if t.get('aeroway') == 'terminal':
                    self.terms.setdefault(self._k(lat, lon), []).append((lat, lon))
                elif t.get('aeroway') == 'aerodrome':
                    if ring:
                        self.polys.setdefault(self._k(lat, lon), []).append([(p[1], p[0]) for p in ring])
                elif t.get('amenity') in KIND_SET and t.get('name'):
                    el = {'type': 'way' if str(fid).startswith('w') else 'node', 'id': str(fid)[1:] if fid and str(fid)[0] in 'nwr' else fid, 'lat': lat, 'lon': lon, 'tags': {k: t[k] for k in KEEP_TAGS if k in t}}
                    self.pois.setdefault(self._k(lat, lon), []).append(el)
                    self.n += 1
        log(f'  index : {self.n} lieux, {sum(len(v) for v in self.terms.values())} aérogares, {sum(len(v) for v in self.polys.values())} contours')

    def _cells(self, a, radius_m):
        dlat = radius_m / 111000.0
        dlon = radius_m / (111000.0 * max(0.2, math.cos(math.radians(a['lat']))))
        i0, j0 = self._k(a['lat'] - dlat, a['lon'] - dlon)
        i1, j1 = self._k(a['lat'] + dlat, a['lon'] + dlon)
        return [(i, j) for i in range(i0, i1 + 1) for j in range(j0, j1 + 1)]

    def elements_for(self, a):
        els = []
        for c in self._cells(a, RADIUS_M + 800):
            for e in self.pois.get(c, ()):
                if hav(a['lat'], a['lon'], e['lat'], e['lon']) <= RADIUS_M + 700:
                    els.append(e)
        for c in self._cells(a, 3000):
            for (lat, lon) in self.terms.get(c, ()):
                if hav(a['lat'], a['lon'], lat, lon) <= 2000:
                    els.append({'type': 'node', 'id': 0, 'lat': lat, 'lon': lon, 'tags': {'aeroway': 'terminal'}})
            for ring in self.polys.get(c, ()):
                clat, clon = _centroid([(p[1], p[0]) for p in ring])
                if hav(a['lat'], a['lon'], clat, clon) <= 2500:
                    els.append({'type': 'way', 'id': 0, 'tags': {'aeroway': 'aerodrome'}, 'geometry': [{'lat': p[0], 'lon': p[1]} for p in ring]})
        return els


def write_airport(a, inf, stamp):
    p = sorted(inf['rest'], key=lambda r: (-r[6], r[5]))[:CAP]
    # dédoublonnage par id
    seen, uniq = set(), []
    for r in p:
        if r[0] not in seen:
            seen.add(r[0])
            uniq.append(r)
    doc = {'c': a['code'], 'u': stamp, 't': inf['terms'], 'p': uniq}
    (OUT / f"{a['code']}.json").write_text(json.dumps(doc, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
    return len(uniq)


def detect_missing(airports, outdir, limit):
    key = os.environ.get('GOOGLE_API_KEY_BUILD') or os.environ.get('GOOGLE_API_KEY')
    if not key:
        log('GOOGLE_API_KEY absente : détection Google ignorée.')
        return
    referer = os.environ.get('GOOGLE_REFERER', '')  # vide = clé serveur (sans restriction de référent)
    missing, calls, errs = [], 0, 0
    for a in airports:
        if calls >= limit or errs >= 5:
            break
        f = OUT / f"{a['code']}.json"
        doc = json.loads(f.read_text(encoding='utf-8')) if f.exists() else {'t': [], 'p': []}
        ref = doc['t'][0] if doc['t'] else (a['lat'], a['lon'])
        body = json.dumps({'includedTypes': ['restaurant', 'cafe', 'bar'], 'maxResultCount': 20,
                           'locationRestriction': {'circle': {'center': {'latitude': ref[0], 'longitude': ref[1]}, 'radius': 700.0}}}).encode()
        req = urllib.request.Request('https://places.googleapis.com/v1/places:searchNearby', data=body, headers={
            'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'User-Agent': UA, **({'Referer': referer} if referer else {}),
            'X-Goog-FieldMask': 'places.id,places.displayName,places.location,places.primaryType,places.formattedAddress'})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                res = json.loads(r.read())
            calls += 1
            errs = 0
        except Exception as e:  # noqa: BLE001
            errs += 1
            log(f'  Google {a["code"]} : {str(e)[:100]}')
            continue
        for g in res.get('places', []):
            name = (g.get('displayName') or {}).get('text', '')
            lat, lon = g['location']['latitude'], g['location']['longitude']
            match = False
            for p in doc['p']:
                dd = hav(lat, lon, p[3], p[4])
                n1, n2 = norm(name), norm(p[1])
                if dd <= 50 or (dd <= 600 and n1 and n2 and (n1 in n2 or n2 in n1)):
                    match = True
                    break
            if match:
                continue
            addr = g.get('formattedAddress', '')
            dref = hav(ref[0], ref[1], lat, lon)
            missing.append({'airport': a['code'], 'airport_name': a['name'], 'name': name, 'type': g.get('primaryType', ''),
                            'lat': lat, 'lon': lon, 'google_place_id': g['id'], 'address': addr,
                            'dist_to_terminal_m': int(dref),
                            'on_airport_likely': bool(dref <= 250 or re.search(r'a[ée]roport|airport|a[ée]rodrome', name + ' ' + addr, re.I))})
        time.sleep(0.15)
    outdir.mkdir(exist_ok=True)
    (outdir / 'missing-osm-places.json').write_text(json.dumps(missing, ensure_ascii=False, indent=1), encoding='utf-8')
    log(f'Détection : {len(missing)} lieux Google absents d\'OSM ({calls} appels Google).')


def heuristic_report(airports, outdir):
    rows = []
    for a in airports:
        f = OUT / f"{a['code']}.json"
        if not f.exists():
            continue
        d = json.loads(f.read_text(encoding='utf-8'))
        onsite = sum(1 for p in d['p'] if p[6])
        near300 = sum(1 for p in d['p'] if p[5] <= 300)
        if d['t'] and onsite == 0 and near300 == 0:
            rows.append({'airport': a['code'], 'name': a['name'], 'terminals': len(d['t']), 'reason': 'aérogare dans OSM mais aucun resto/café à moins de 300 m'})
    outdir.mkdir(exist_ok=True)
    (outdir / 'airports-with-terminal-no-food.json').write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding='utf-8')
    log(f'Rapport heuristique : {len(rows)} aéroports avec aérogare mais sans resto proche dans OSM.')


def write_index(failed, stamp):
    files = [f for f in OUT.glob('*.json') if f.name != 'index.json']
    n_places = 0
    for f in files:
        try:
            n_places += len(json.loads(f.read_text(encoding='utf-8'))['p'])
        except Exception:  # noqa: BLE001
            pass
    idx = {'updated': stamp, 'airports': len(files), 'places': n_places, 'radius_m': RADIUS_M, 'failed': failed}
    (OUT / 'index.json').write_text(json.dumps(idx, ensure_ascii=False), encoding='utf-8')
    log('Index :', idx['airports'], 'aéroports,', n_places, 'lieux,', len(failed), 'échecs')


def git_commit(msg):
    try:
        subprocess.run(['git', 'add', 'data/restos'], cwd=ROOT, check=True)
        if subprocess.run(['git', 'diff', '--cached', '--quiet'], cwd=ROOT).returncode == 0:
            return
        subprocess.run(['git', 'commit', '-q', '-m', msg], cwd=ROOT, check=True)
        subprocess.run(['git', 'pull', '-q', '--rebase', '-X', 'theirs', 'origin', 'main'], cwd=ROOT, check=True)
        subprocess.run(['git', 'push', '-q', 'origin', 'HEAD:main'], cwd=ROOT, check=True)
        log('  (enregistré dans git)')
    except Exception as e:  # noqa: BLE001
        log(f'  git : {e}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--airports', default='', help='codes séparés par des virgules (vide = tous)')
    ap.add_argument('--detect-missing', action='store_true')
    ap.add_argument('--google-limit', type=int, default=4500)
    ap.add_argument('--max-airports', type=int, default=0, help='pour tests')
    ap.add_argument('--geojsonseq', nargs='*', default=[], help='fichiers produits par osmium export (source PBF, recommandé)')
    ap.add_argument('--force', action='store_true', help='refaire aussi les aéroports déjà à jour')
    ap.add_argument('--skip-fresh-days', type=float, default=2.0, help='saute les aéroports mis à jour depuis moins de N jours (reprise)')
    ap.add_argument('--time-budget-min', type=float, default=320.0, help='arrêt propre après N minutes')
    ap.add_argument('--commit-every', type=int, default=240, help='enregistre dans git tous les N aéroports (0 = jamais)')
    args = ap.parse_args()

    raw = json.loads((DATA / 'airports.json').read_text(encoding='utf-8'))
    allap = [{'code': r[0], 'name': r[1], 'lat': r[2], 'lon': r[3], 'rwy': r[6]} for r in raw]
    want = {c.strip().upper() for c in args.airports.split(',') if c.strip()}
    todo = [a for a in allap if not want or a['code'] in want]
    if args.max_airports:
        todo = todo[:args.max_airports]
    # tri géographique approximatif pour grouper les aéroports voisins dans une même requête
    todo.sort(key=lambda a: (round(a['lat'] / 2), a['lon']))
    OUT.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    log(f'{len(todo)} aéroports à traiter')
    done, failed, skipped, consec = 0, [], 0, 0
    t0 = time.time()
    fresh = 0 if args.force else args.skip_fresh_days
    now = datetime.now(timezone.utc)

    def is_fresh(a):
        f = OUT / f"{a['code']}.json"
        if not f.exists() or fresh <= 0:
            return False
        try:
            u = json.loads(f.read_text(encoding='utf-8')).get('u', '')
            return (now - datetime.strptime(u, '%Y-%m-%d').replace(tzinfo=timezone.utc)).total_seconds() < fresh * 86400
        except Exception:  # noqa: BLE001
            return False

    if args.geojsonseq:
        idx = PbfIndex()
        for p in args.geojsonseq:
            log(f'Lecture de {p}')
            idx.load(p)
        for k, a in enumerate(todo):
            info = process_chunk([a], idx.elements_for(a))
            write_airport(a, info[a['code']], stamp)
            done += 1
            if (k + 1) % 500 == 0:
                log(f'{k + 1}/{len(todo)} aéroports')
        pending = []
        log(f'{done} aéroports traités depuis le fichier OSM')
    else:
        pending = [a for a in todo if not is_fresh(a)]
    skipped = len(todo) - len(pending)
    if not args.geojsonseq:
        log(f'{skipped} déjà à jour (sautés), {len(pending)} à faire')
    since_commit = 0
    stopped = ''
    for i in range(0, len(pending), CHUNK):
        if (time.time() - t0) / 60 > args.time_budget_min:
            stopped = 'budget de temps atteint'
            break
        if consec >= 6:
            stopped = 'serveurs Overpass indisponibles (6 échecs de suite)'
            break
        chunk = pending[i:i + CHUNK]
        results = {}
        try:
            j = overpass(build_query(chunk))
            results = process_chunk(chunk, j.get('elements', []))
        except Exception as e:  # noqa: BLE001
            log(f'  groupe {[a["code"] for a in chunk]} en échec ({e}) -> un par un')
            for a in chunk:
                try:
                    j = overpass(build_query([a]), tries=2)
                    results.update(process_chunk([a], j.get('elements', [])))
                except Exception as e2:  # noqa: BLE001
                    log(f'  ÉCHEC {a["code"]} : {e2}')
                    failed.append(a['code'])
        ok = 0
        for a in chunk:
            if a['code'] in results:
                write_airport(a, results[a['code']], stamp)
                done += 1
                ok += 1
        consec = 0 if ok else consec + 1
        since_commit += ok
        log(f'{done}/{len(pending)} faits, {len(failed)} échecs ({chunk[0]["code"]}…), {int((time.time()-t0)/60)} min')
        if args.commit_every and since_commit >= args.commit_every:
            write_index(failed, stamp)
            git_commit(f'Base de restos : progression ({done}/{len(pending)})')
            since_commit = 0
        time.sleep(2)
    if stopped:
        log(f'ARRÊT : {stopped}. Relance la tâche pour reprendre (les aéroports déjà faits sont sautés).')

    write_index(failed, stamp)

    heuristic_report(allap, REPORT)
    if args.detect_missing:
        detect_missing(sorted(allap, key=lambda a: -a['rwy']) if not want else todo, REPORT, args.google_limit)
    return 0


if __name__ == '__main__':
    sys.exit(main())
