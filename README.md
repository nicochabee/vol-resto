# Orion Vol — applications de préparation de vol

Suite d'applications web (PWA, pensées pour l'iPad) d'Orion Aeroventures. Chaque application est un dossier statique publié sous `orion-aeroventures.com/vol-…`.

| Dossier | Publié sous | Rôle |
|---|---|---|
| `/` (racine) | `/vol-resto/` | Destinations avec restos, cafés et bars à pied ou à vélo |
| `lieux/` | `/vol-lieux/` | Lieux d'intérêt près des aéroports |
| `prepa/` | `/vol-prepa/` | Préparation d'un vol (route, météo, points d'attention, espaces aériens, destination). Paramètres d'URL : `dep`, `arr`, `t` (heure locale au départ), `tas`, `alt`. Modules ajoutables dans `prepa/modules/` (voir `core.js`) |
| `home/` | `/vol/` | Menu d'accueil des applications |
| `common/` | copié dans chaque application | Gabarit commun : `orion-common.js` (géo, fuseaux, horaires OSM, météo Open-Meteo, vent, plan de vol, carte de base, TAF/METAR, fiche Google, stockage Orion) et `orion.css` (charte Orion) |

## Construire une nouvelle application
1. Créer un dossier (ex. `meteo/`) avec `index.html`, `app.js`, `manifest.json`, `sw.js`, icônes ; charger `../common/orion.css` et `../common/orion-common.js` avant `app.js`.
2. Utiliser `planCandidates()` pour choisir les destinations atteignables avec météo et vent prévus, `baseMap()` pour la carte, `gDetails()` pour la fiche Google, `tafHtml()` pour le TAF/METAR.
3. Ajouter une ligne dans `home/index.html` (`APPS`) et dans `scripts/package.py`.

## Bases de données (GitHub Actions, clés propres)
- `build-db.yml` → `data/restos/` (restos, cafés, bars) ; `build-lieux.yml` → `lieux/data/` (lieux d'intérêt). Mensuel (1er du mois) ou à la demande (Actions > Run workflow).
- Source : extraits OpenStreetMap de Geofabrik. Enrichissement Google **seulement à la construction**, avec le secret `GOOGLE_API_KEY_BUILD` (Places API (New) seulement). Dans le dépôt public, on ne garde que les `place_id` Google ; les lieux Google absents d'OSM vont dans un artefact privé (30 jours).
- Les applications publiées sur Orion lisent ces bases sur GitHub Pages et utilisent la clé publique du projet `vol-resto-public` (restreinte au domaine Orion) pour les fiches Google.

## Publier sur Orion
`python3 scripts/package.py` assemble `dist/vol-resto`, `dist/vol-lieux` et `dist/vol` (autonomes) à copier dans le dossier du site.
