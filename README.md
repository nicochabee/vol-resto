# Orion Vol : bases de données des restos et des lieux

Ce dépôt ne sert plus qu'à **construire les bases de données** utilisées par les outils d'Orion Aeroventures : Vol-Resto, Vol-Lieux et le briefing Orion.

Depuis le 14 décembre 2026, **le code des applications vit sur le site** `orion-aeroventures.com` (dossiers `/vol/`, `/vol-resto/`, `/vol-lieux/`). C'est la version de référence : ne plus copier de code depuis ce dépôt.

## Ce que fait le dépôt
| Routine | Quand | Produit |
|---|---|---|
| `build-db.yml` | le 1er du mois, 7 h UTC, ou à la demande | `data/restos/<CODE>.json` : restos, cafés, bars autour de chaque aéroport |
| `build-lieux.yml` | le 1er du mois, 9 h UTC, ou à la demande | `lieux/data/<CODE>.json` : lieux d'intérêt autour de chaque aéroport |

- **Source** : extraits OpenStreetMap de Geofabrik (Canada et États-Unis), traités avec osmium. Ce traitement est trop lourd pour l'hébergement du site, d'où GitHub Actions.
- **Aéroports** : `data/airports.json` (aéroports publics d'Amérique du Nord).
- **Copie sur le site** : chaque matin, le site vérifie la date `updated` des fichiers `index.json`. Si elle a changé, il télécharge l'archive du dépôt et remplace sa copie `/vol-data/` (extension `orion-vol-data.php`, onglet « Bases des outils » de l'administration Orion). Les applications et le briefing lisent cette copie, pas GitHub.

## Recherche Google des lieux absents d'OpenStreetMap
- **Automatique au lancement mensuel** :
  - restos : 2 500 appels Nearby Search ;
  - lieux : 2 000 appels.
  - Soit 4 500 en tout, sous le palier gratuit de Google (5 000 appels Nearby Search Pro par mois et par compte de facturation, partagé avec le bouton « Compléter avec Google » de Vol-Resto).
- **Rotation** : chaque mois, la recherche commence plus loin dans la liste des aéroports (les plus longues pistes d'abord), pour couvrir tous les aéroports en deux ou trois mois.
- **Données Google** : jamais publiées dans ce dépôt. Seuls les `place_id` sont gardés dans la base des lieux. Les lieux Google absents d'OSM vont dans un rapport privé (artefact gardé 30 jours) **et sont envoyés au site Orion**, dans la liste privée de l'administrateur. On y accède par l'outil `/vol/outils/osm-manquants.html` ; dans Vol-Resto, ils apparaissent marqués « non vérifié » pour l'administrateur seulement.
- **Compléter OpenStreetMap** : vérifier chaque lieu soi-même (site du lieu, sur place) avant de l'ajouter à OSM. **Ne jamais recopier les données de Google dans OSM.** La reconstruction suivante l'intègre alors pour tout le monde.

## Secrets du dépôt (Settings → Secrets and variables → Actions)
| Secret | Rôle |
|---|---|
| `GOOGLE_API_KEY_BUILD` | Clé Google serveur (Places API (New) seulement), pour la recherche des manquants |
| `ORION_REPORT_URL` | Adresse du site qui reçoit les rapports (affichée dans l'administration Orion, onglet « Bases des outils ») |
| `ORION_REPORT_TOKEN` | Code d'accès correspondant (même endroit). À recréer depuis l'administration si besoin |

Budget : une alerte de budget et un quota journalier (Nearby Search) se règlent dans la **Google Cloud Console**, pas ici.

## Lancer à la main
Onglet **Actions**, choisir la routine, puis **Run workflow** : codes d'aéroports à rafraîchir (vide = tous), recherche Google, nombre d'appels.

## Scripts
`scripts/build_db.py`, `scripts/build_lieux.py`, `scripts/orionlib.py` (fonctions communes, dont `rotate()` pour la rotation mensuelle).
