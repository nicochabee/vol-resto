#!/usr/bin/env python3
"""Construit la base des lieux d'intérêt autour des aéroports (OpenStreetMap, extrait Geofabrik).

Écrit lieux/data/<CODE>.json pour chaque aéroport et lieux/data/index.json.

Enrichissement Google (option --google-limit N, clé GOOGLE_API_KEY_BUILD, Places API (New) seulement) :
  - pour un lieu OSM retrouvé chez Google, on ne garde dans la base publique que son identifiant de lieu
    (place_id), que les conditions de Google permettent de conserver ; l'app s'en sert pour charger la fiche en direct ;
  - les lieux trouvés par Google mais absents d'OSM vont dans report/ (artefact privé, jamais dans le dépôt).
"""
import argparse, json, os, re, sys, time, urllib.request
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from orionlib import ROOT, log, hav, in_poly, norm, load_airports, iter_geojsonseq, Grid, git_commit, rotate  # noqa: E402

OUT = ROOT / 'lieux' / 'data'
REPORT = ROOT / 'report'
UA = 'vol-lieux-db-builder/1.0 (+https://github.com/nicochabee/vol-resto)'
RADIUS_M = 5800          # ~30 min à vélo / détour 1,3
CAP = 220                # lieux gardés par aéroport
CAT_CAP = {'musee': 60, 'attr': 60, 'hist': 50, 'nat': 60, 'vue': 30, 'loisir': 30}
KEEP_TAGS = ('name', 'tourism', 'historic', 'natural', 'leisure', 'amenity', 'boundary', 'museum',
             'opening_hours', 'website', 'contact:website', 'wikidata', 'wikipedia', 'fee')
AVIA = re.compile(r'avia|a[ée]ro|aircraft|airplane|airliner|flight|\bair(craft|port)?\b|avion|bush ?plane|hangar', re.I)


def classify(t):
    """-> (cat, sous-type, score de base) ou None si le lieu ne nous intéresse pas."""
    name = t.get('name')
    if not name:
        return None
    wd = bool(t.get('wikidata') or t.get('wikipedia'))
    tr, hi, na, le, am = t.get('tourism'), t.get('historic'), t.get('natural'), t.get('leisure'), t.get('amenity')
    if tr in ('museum', 'gallery'):
        return 'musee', tr, 2
    if am in ('theatre', 'arts_centre', 'planetarium'):
        return 'musee', am, 1
    if tr in ('zoo', 'aquarium', 'theme_park'):
        return 'attr', tr, 2
    if tr == 'attraction':
        return 'attr', 'attraction', 1
    if le == 'water_park':
        return 'attr', 'water_park', 1
    if hi in ('castle', 'fort', 'ruins', 'archaeological_site', 'battlefield', 'aircraft'):
        return 'hist', hi, 2 if hi in ('castle', 'fort', 'aircraft') else 1
    if hi in ('monument', 'memorial') and wd:
        return 'hist', hi, 1
    if tr == 'viewpoint':
        return 'vue', 'viewpoint', 1
    if na in ('beach', 'waterfall', 'cave_entrance', 'hot_spring'):
        return 'nat', na, 1
    if na == 'peak' and wd:
        return 'nat', 'peak', 1
    if le == 'nature_reserve' or t.get('boundary') == 'national_park':
        np = t.get('boundary') == 'national_park'
        return 'nat', 'national_park' if np else 'nature_reserve', 2 if np else 1
    if le in ('park', 'garden') and (wd or t.get('website') or t.get('contact:website')):
        return 'nat', le, 0
    if le in ('golf_course', 'marina'):
        return 'loisir', le, 0
    return None


class Index:
    def __init__(self):
        self.pois, self.terms, self.polys = Grid(), Grid(), Grid()
        self.n = 0
        self.seen = set()

    def load(self, path):
        for fid, t, lat, lon, ring, gt in iter_geojsonseq(path):
            if fid in self.seen:
                continue
            self.seen.add(fid)
            if t.get('aeroway') == 'terminal':
                self.terms.add(lat, lon, (lat, lon))
            elif t.get('aeroway') == 'aerodrome':
                if ring:
                    self.polys.add(lat, lon, [(p[1], p[0]) for p in ring])
            else:
                c = classify(t)
                if not c:
                    continue
                cat, sub, base = c
                wd = t.get('wikidata') or ''
                sc = base + (3 if wd else 0) + (1 if t.get('wikipedia') else 0)
                web = t.get('website') or t.get('contact:website') or ''
                sc += (1 if web else 0) + (1 if t.get('opening_hours') else 0)
                av = 1 if (t.get('historic') == 'aircraft' or t.get('museum') in ('aviation', 'aircraft')
                           or (cat in ('musee', 'attr', 'hist') and AVIA.search(t['name']))) else 0
                self.pois.add(lat, lon, {'id': str(fid), 'name': t['name'], 'cat': cat, 'sub': sub,
                                         'lat': lat, 'lon': lon, 'oh': t.get('opening_hours', ''), 'web': web,
                                         'wd': wd, 'sc': sc, 'av': av})
                self.n += 1
        log(f'  index : {self.n} lieux, {sum(len(v) for v in self.terms.cells.values())} aérogares, '
            f'{sum(len(v) for v in self.polys.cells.values())} contours')


def build_airport(a, idx):
    terms = [t for t in idx.terms.near(a['lat'], a['lon'], 3000) if hav(a['lat'], a['lon'], t[0], t[1]) <= 2000]
    polys = []
    for ring in idx.polys.near(a['lat'], a['lon'], 3000):
        clat = sum(p[0] for p in ring) / len(ring)
        clon = sum(p[1] for p in ring) / len(ring)
        if hav(a['lat'], a['lon'], clat, clon) <= 2500:
            polys.append(ring)
    out = []
    for e in idx.pois.near(a['lat'], a['lon'], RADIUS_M + 800):
        d0 = hav(a['lat'], a['lon'], e['lat'], e['lon'])
        if d0 > RADIUS_M + 700:
            continue
        air = any(in_poly(e['lat'], e['lon'], p) for p in polys)
        d = d0
        for tl, tn in terms:
            d = min(d, hav(tl, tn, e['lat'], e['lon']))
        if not air and d <= 120 and terms:
            air = True
        if not air and not terms and not polys and d0 <= 250:
            air = True
        if not air and d > RADIUS_M:
            continue
        out.append([e['id'], e['name'], e['cat'], e['sub'], round(e['lat'], 5), round(e['lon'], 5), int(d), 1 if air else 0,
                    e['oh'], e['web'], e['wd'], e['sc'], e['av'], ''])
    # dédoublonnage : même nom normalisé à moins de 150 m -> garder le meilleur score
    out.sort(key=lambda r: -r[11])
    kept = []
    for r in out:
        n = norm(r[1])
        if any(k[2] == r[2] and norm(k[1]) == n and hav(k[4], k[5], r[4], r[5]) < 150 for k in kept):
            continue
        kept.append(r)
    kept.sort(key=lambda r: (-r[7], -r[11], r[6]))
    per, final = {}, []
    for r in kept:
        if per.get(r[2], 0) >= CAT_CAP.get(r[2], 50):
            continue
        per[r[2]] = per.get(r[2], 0) + 1
        final.append(r)
        if len(final) >= CAP:
            break
    return {'terms': [[round(t[0], 5), round(t[1], 5)] for t in terms], 'p': final}


def write_airport(a, doc, stamp):
    OUT.joinpath(f"{a['code']}.json").write_text(
        json.dumps({'c': a['code'], 'u': stamp, 't': doc['terms'], 'p': doc['p']}, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
    return len(doc['p'])


GTYPES = ['tourist_attraction', 'museum', 'art_gallery', 'park', 'national_park', 'zoo', 'aquarium', 'amusement_park', 'historical_landmark', 'beach']
GTYPES_SAFE = ['tourist_attraction', 'museum', 'park']


def google_enrich(airports, limit):
    """Une requête Nearby Search par aéroport. Ajoute le place_id aux lieux OSM retrouvés ; rapporte les absents d'OSM."""
    key = os.environ.get('GOOGLE_API_KEY_BUILD')
    if not key:
        log('GOOGLE_API_KEY_BUILD absente : enrichissement Google ignoré.')
        return
    missing, calls, matched, errs, types = [], 0, 0, 0, GTYPES
    for a in airports:
        if calls >= limit or errs >= 5:
            break
        f = OUT / f"{a['code']}.json"
        if not f.exists():
            continue
        doc = json.loads(f.read_text(encoding='utf-8'))
        ref = doc['t'][0] if doc['t'] else (a['lat'], a['lon'])
        body = json.dumps({'includedTypes': types, 'maxResultCount': 20, 'rankPreference': 'POPULARITY',
                           'locationRestriction': {'circle': {'center': {'latitude': ref[0], 'longitude': ref[1]}, 'radius': float(RADIUS_M)}}}).encode()
        req = urllib.request.Request('https://places.googleapis.com/v1/places:searchNearby', data=body, headers={
            'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'User-Agent': UA,
            'X-Goog-FieldMask': 'places.id,places.displayName,places.location,places.primaryType'})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                res = json.loads(r.read())
            calls += 1
            errs = 0
        except urllib.error.HTTPError as e:
            msg = e.read().decode('utf-8', 'replace')[:300]
            log(f'  Google {a["code"]} : HTTP {e.code} {msg}')
            if e.code == 400 and types is GTYPES:
                log('  -> types réduits')
                types = GTYPES_SAFE
            errs += 1
            continue
        except Exception as e:  # noqa: BLE001
            errs += 1
            log(f'  Google {a["code"]} : {str(e)[:100]}')
            continue
        changed = False
        for g in res.get('places', []):
            name = (g.get('displayName') or {}).get('text', '')
            lat, lon = g['location']['latitude'], g['location']['longitude']
            hit = None
            for p in doc['p']:
                dd = hav(lat, lon, p[4], p[5])
                n1, n2 = norm(name), norm(p[1])
                if dd <= 40 or (dd <= 500 and n1 and n2 and (n1 in n2 or n2 in n1)):
                    hit = p
                    break
            if hit:
                if hit[13] != g['id']:
                    hit[13] = g['id']
                    changed = True
                matched += 1
            else:
                missing.append({'airport': a['code'], 'airport_name': a['name'], 'name': name, 'type': g.get('primaryType', ''),
                                'lat': lat, 'lon': lon, 'google_place_id': g['id']})
        if changed:
            f.write_text(json.dumps(doc, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
        time.sleep(0.15)
    REPORT.mkdir(exist_ok=True)
    (REPORT / 'missing-osm-lieux.json').write_text(json.dumps(missing, ensure_ascii=False, indent=1), encoding='utf-8')
    log(f'Google : {calls} appels, {matched} lieux OSM reliés à un place_id, {len(missing)} lieux absents d\'OSM (rapport privé).')


def write_index(stamp, extra=None):
    files = [f for f in OUT.glob('*.json') if f.name != 'index.json']
    n = sum(len(json.loads(f.read_text(encoding='utf-8'))['p']) for f in files)
    idx = {'updated': stamp, 'airports': len(files), 'places': n, 'radius_m': RADIUS_M, **(extra or {})}
    (OUT / 'index.json').write_text(json.dumps(idx, ensure_ascii=False), encoding='utf-8')
    log('Index :', idx['airports'], 'aéroports,', n, 'lieux')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--airports', default='', help='codes séparés par des virgules (vide = tous)')
    ap.add_argument('--geojsonseq', nargs='+', required=True, help='fichiers produits par osmium export')
    ap.add_argument('--google-limit', type=int, default=0, help='nombre max d\'appels Google (0 = pas d\'enrichissement)')
    ap.add_argument('--rotate', action='store_true', help='rotation mensuelle des aéroports interrogés sur Google')
    ap.add_argument('--commit-every', type=int, default=0)
    args = ap.parse_args()

    allap = load_airports()
    want = {c.strip().upper() for c in args.airports.split(',') if c.strip()}
    todo = [a for a in allap if not want or a['code'] in want]
    OUT.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    idx = Index()
    for p in args.geojsonseq:
        log(f'Lecture de {p}')
        idx.load(p)
    # conserver les place_id déjà trouvés (les enrichissements Google ne sont pas refaits chaque mois)
    old = {}
    for a in todo:
        f = OUT / f"{a['code']}.json"
        if f.exists():
            try:
                old[a['code']] = {p[0]: p[13] for p in json.loads(f.read_text(encoding='utf-8'))['p'] if len(p) > 13 and p[13]}
            except Exception:  # noqa: BLE001
                pass
    done = 0
    for k, a in enumerate(todo):
        doc = build_airport(a, idx)
        gid = old.get(a['code'], {})
        for p in doc['p']:
            if p[0] in gid:
                p[13] = gid[p[0]]
        write_airport(a, doc, stamp)
        done += 1
        if (k + 1) % 500 == 0:
            log(f'{k + 1}/{len(todo)} aéroports')
        if args.commit_every and (k + 1) % args.commit_every == 0:
            write_index(stamp)
            git_commit(['lieux/data'], f'Base des lieux : progression ({k + 1}/{len(todo)})')
    log(f'{done} aéroports traités')
    if args.google_limit:
        lst = sorted(todo, key=lambda a: -a['rwy'])
        if args.rotate:
            lst = rotate(lst, args.google_limit)
        google_enrich(lst, args.google_limit)
    write_index(stamp)
    return 0


if __name__ == '__main__':
    sys.exit(main())
