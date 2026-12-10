#!/usr/bin/env python3
"""Assemble les dossiers à publier sur orion-aeroventures.com : dist/vol-resto, dist/vol-lieux, dist/vol (menu).
Chaque dossier est autonome ; la base de données des restos/lieux reste lue sur GitHub Pages."""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
if DIST.exists():
    shutil.rmtree(DIST)
common = ROOT / 'common'


def put(dst, files):
    dst.mkdir(parents=True, exist_ok=True)
    for f in files:
        shutil.copy2(f, dst / Path(f).name)
    (dst / 'common').mkdir(exist_ok=True)
    for f in common.iterdir():
        shutil.copy2(f, dst / 'common' / f.name)


# Vol-Resto (racine du dépôt)
put(DIST / 'vol-resto', [ROOT / n for n in ('index.html', 'app.js', 'manifest.json', 'sw.js', 'icon-180.png', 'icon-512.png')])
(DIST / 'vol-resto' / 'data').mkdir()
shutil.copy2(ROOT / 'data' / 'airports.json', DIST / 'vol-resto' / 'data' / 'airports.json')

# Vol-Lieux : ../common/ devient common/
lx = DIST / 'vol-lieux'
put(lx, [p for p in (ROOT / 'lieux').iterdir() if p.is_file()])
for n in ('index.html', 'sw.js'):
    p = lx / n
    p.write_text(p.read_text(encoding='utf-8').replace('../common/', 'common/'), encoding='utf-8')
# l'app lit airports.json et la base sur GitHub Pages (voir lieux/app.js)

# Menu d'accueil
hm = DIST / 'vol'
put(hm, [p for p in (ROOT / 'home').iterdir() if p.is_file()])
for n in ('index.html',):
    p = hm / n
    p.write_text(p.read_text(encoding='utf-8').replace('../common/', 'common/'), encoding='utf-8')
print('OK', *sorted(str(p.relative_to(DIST)) for p in DIST.rglob('*') if p.is_file()), sep='\n  ')
