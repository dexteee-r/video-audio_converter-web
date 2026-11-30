# ytconverter — version web

[![CI](https://github.com/dexteee-r/video-audio_converter-web/actions/workflows/ci.yml/badge.svg)](https://github.com/dexteee-r/video-audio_converter-web/actions/workflows/ci.yml)

Télécharge vidéo et audio depuis YouTube, TikTok, Instagram, Vimeo et 1000+ sites, et **convertis
tes fichiers** (vidéo, audio, images, documents), depuis le navigateur. Version web de
l'[app desktop](../video-audio_converter), servie par une API FastAPI.

## Fonctionnalités

### Télécharger un lien
- **Plusieurs liens à la fois** (collés ou partagés depuis une autre app), traités un par un.
- Vidéo/Audio, qualité, format, débit ; **sous-titres** (SRT) et **miniature** (JPG) en option
  (le fichier livré est alors un **ZIP**) ; **extrait début/fin** par ligne, précis à l'image près.

### Convertir un fichier
Glisser-déposer n'importe où sur la page, format de sortie et réglages **par fichier**.

| Famille | En entrée | En sortie | Réglages |
|---|---|---|---|
| Vidéo | MP4, MKV, WEBM, MOV, AVI, M4V, FLV, WMV, MPG, 3GP, TS | MP4, MKV, WEBM, MOV, AVI, GIF + extraction audio | résolution, qualité, débit audio |
| Audio | MP3, WAV, FLAC, AAC, M4A, OGG, OPUS, WMA, AIFF | MP3, WAV, FLAC, AAC, M4A, OGG, OPUS | débit, fréquence, mono/stéréo |
| Image | JPG, PNG, WEBP, AVIF, HEIC/HEIF, BMP, TIFF, GIF, ICO | JPG, PNG, WEBP, AVIF, GIF, BMP, TIFF, ICO, PDF (GIF → MP4/WEBM) | qualité, largeur max |
| Document | DOC(X), ODT, RTF, TXT, XLS(X), ODS, CSV, PPT(X), ODP, PDF | PDF, DOCX, ODT, RTF, TXT, XLSX, ODS, CSV, PPTX, ODP | — |

GIF limité à 60 s. PDF → DOCX/ODT est peu fidèle (limite de LibreOffice). **Les documents exigent
LibreOffice** ; sans lui, le reste fonctionne et le site l'indique.

### Partout
- **Design « Noir braise »** : titres en points (Doto), boutons entre crochets, fond en matrice de LED,
  flux « source → cible » qui se matérialise pendant la conversion, et une **mascotte en particules**
  qui réagit (repos, miam au glisser-déposer, analyse, transformation, succès, erreur) et suit en
  petit quand on descend. `prefers-reduced-motion` respecté.
- **FR / EN**, préférences mémorisées, **PWA** installable + **partage mobile** (Android/Chrome ;
  iOS installe mais ne gère pas le partage).
- **Site privé** : l'accès est protégé par le reverse proxy (identifiant + mot de passe), le site
  n'a pas de comptes. Aucune limite de taille ni de durée sur les téléchargements et les
  conversions ; limitation par IP et en-têtes de sécurité en place.

Pas d'historique ni de playlists (choix volontaire).

## Lancer en local

Prérequis : **Python 3.11+**, **FFmpeg dans le PATH**, et **LibreOffice** pour les documents
(détecté automatiquement, sinon `YTC_SOFFICE`).

```powershell
python -m venv venv
venv\Scripts\python.exe -m pip install -r requirements-dev.txt
venv\Scripts\python.exe -m uvicorn server.main:app --reload
```

Ouvrir http://localhost:8000. Docs de l'API : `YTC_ENABLE_DOCS=1` puis `/api/docs`.

Tests : `venv\Scripts\python.exe -m pytest` (sans réseau ; les conversions audio/vidéo
réelles sont sautées si FFmpeg manque). La **CI GitHub Actions** les lance sur Python 3.11 et 3.13
avec FFmpeg, vérifie la syntaxe JS et le manifest. `test_i18n.py` échoue si une traduction FR/EN
manque ou si un code d'erreur du serveur n'a pas de message.
Icônes PWA : `python tools/make_icons.py` (Pillow).

## Architecture

```
server/
  main.py        routes FastAPI, envoi de fichiers en flux, en-têtes de sécurité
  downloader.py  yt-dlp (aperçu, téléchargement, extrait, extras, ZIP)
  converter.py   FFmpeg, Pillow, LibreOffice : catalogue de formats + protections
  jobs.py        file de jobs en mémoire, pool de threads, nettoyage, plafond par IP
  ratelimit.py   limiteur à fenêtre glissante par IP
  security.py    anti-SSRF et nettoyage des noms de fichiers
  config.py      réglages via variables d'environnement
web/             frontend vanilla en modules ES, sans build
  app.js         coque : onglets, langue, humeur de la mascotte, PWA, glisser-déposer
  download.js    onglet « Télécharger un lien »
  convert.js     onglet « Convertir un fichier »
  mascot.js      mascotte en particules        fx.js  fond LED, flux, effets
  core.js        appels API, formats, préférences    i18n.js  textes FR/EN
  sw.js  manifest.webmanifest  icons/  fonts/ (Doto, JetBrains Mono, licences OFL)
```

## API

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/health` | versions, options, **catalogue de conversion** |
| POST | `/api/info` `{url}` | aperçu d'un lien |
| POST | `/api/jobs` | télécharge un lien (202) |
| POST | `/api/convert?name=&target=&…` | **corps = le fichier brut** (`application/octet-stream`) ; convertit (202) |
| GET | `/api/jobs/{id}` | `uploading` `queued` `downloading` `processing` `done` `error` |
| DELETE | `/api/jobs/{id}` | annule |
| GET | `/api/jobs/{id}/file` | récupère le résultat |

Options de `/api/convert` : `quality` (`high`/`balanced`/`small`), `resolution` (0, 1080, 720, 480, 360),
`audio_bitrate`, `sample_rate`, `channels`, `image_quality` (10–100), `max_width`.
Tout ce qui peut être refusé (format, option, taille, quota) l'est **avant de lire le fichier**.
Erreurs : `{"detail": {"code": "..."}}`.

## Configuration (variables d'environnement)

| Variable | Défaut | Rôle |
|---|---|---|
| `YTC_DOWNLOAD_DIR` | `<tmp>/ytc-web` | dossier de travail et de résultats |
| `YTC_JOB_TTL_SECONDS` | `1800` | durée de vie d'un résultat |
| `YTC_MAX_CONCURRENT_JOBS` | `2` | tâches simultanées (global) |
| `YTC_MAX_QUEUED_JOBS` | `10` | tâches en attente avant 429 `busy` |
| `YTC_MAX_DURATION_SECONDS` | `0` | durée max d'un média, téléchargé ou converti (0 = illimité) |
| `YTC_MAX_FILESIZE_MB` | `0` | taille max d'un téléchargement (0 = illimité) |
| `YTC_MAX_UPLOAD_MB` | `0` | taille max d'un fichier envoyé (0 = illimité) |
| `YTC_CONVERT_TIMEOUT_SECONDS` | `0` | durée max d'une conversion audio/vidéo (0 = illimitée) |
| `YTC_DOCUMENT_TIMEOUT_SECONDS` | `120` | limite d'une conversion de document |
| `YTC_MAX_IMAGE_MEGAPIXELS` | `80` | protection contre les bombes de décompression |
| `YTC_SOFFICE` | *(auto)* | chemin de LibreOffice |
| `YTC_RATE_INFO_PER_MIN` | `60` | analyses de lien par IP et par minute |
| `YTC_RATE_JOBS_PER_HOUR` | `60` | tâches (téléchargements + conversions) par IP et par heure |
| `YTC_MAX_ACTIVE_PER_IP` | `2` | tâches en cours par IP |
| `YTC_ENABLE_DOCS` | *(vide)* | `1` = expose `/api/docs` |
| `YTC_COOKIES_FILE` | *(vide)* | cookies Netscape pour yt-dlp |

## Sécurité des conversions

Un fichier envoyé est une entrée hostile pour des analyseurs complexes. En place :
- **FFmpeg** : analyseur imposé par l'extension et accès limité aux fichiers locaux
  (une playlist déguisée en MP4 ne peut lire ni d'autres fichiers ni des URL ; testé).
- **Images** : seuls des décodeurs bitmap sûrs (pas d'EPS/Ghostscript, pas de SVG), anti-bombe.
- **LibreOffice** : profil jetable, macros et liens non fiables désactivés, délai maximal.
  **Non testé avec un LibreOffice réel** à ce jour.
- Fichier stocké sous un nom fixe, supprimé dès la conversion finie ; pas de HTML en entrée.

**Défense indispensable côté déploiement** : exécuter l'application dans un conteneur/VM **isolé,
non privilégié, sans accès au réseau local**. Idéalement, les conversions de documents tournent
**sans aucun réseau**. Garder FFmpeg, LibreOffice et Pillow à jour.

## Avant la mise en production

- **Accès** : le site n'a pas de comptes ; c'est la liste d'accès du reverse proxy qui le protège.
  Le port de l'application ne doit être joignable **que par le proxy**. Si le site est un jour ouvert
  à tous : remettre `YTC_MAX_FILESIZE_MB`, `YTC_MAX_DURATION_SECONDS`, `YTC_MAX_UPLOAD_MB` et
  `YTC_CONVERT_TIMEOUT_SECONDS`, et prévoir un anti-bot.
- **IP réelle du visiteur** : derrière un reverse proxy, uvicorn avec
  `--proxy-headers --forwarded-allow-ips=<ip du proxy>`, sinon tous partagent le même quota
  (2 tâches en cours et 60 par heure pour l'ensemble des utilisateurs).
- **Gros fichiers au proxy** : l'application ne limite aucune taille, ce sont donc les réglages du
  proxy qui comptent. Sous nginx (avec Nginx Proxy Manager : onglet « Advanced » du site), pour ce
  site seulement :

  ```nginx
  client_max_body_size 0;        # aucune limite d'envoi
  proxy_request_buffering off;   # l'envoi est transmis au fil de l'eau
  proxy_max_temp_file_size 0;    # pas de tampon disque pour les téléchargements
  ```

  Ne pas mettre la première ligne sans la deuxième : le proxy écrirait chaque envoi en entier sur son
  propre disque avant de le transmettre, et les refus de l'application n'arriveraient qu'après. Sans
  la troisième, il peut écrire jusqu'à 1 Go par téléchargement. Ses délais doivent aussi laisser
  passer un long envoi. Un tunnel Cloudflare gratuit limite les envois à 100 Mo.
- **HTTPS obligatoire** (PWA, partage mobile) ; `Strict-Transport-Security` au proxy.
- **YouTube** bloque souvent les IP de datacenter ; tester sur l'hébergeur choisi.
- **yt-dlp à jour**, **FFmpeg** et **LibreOffice** présents sur le serveur.
- **Disque** : chaque fichier passe par le disque du serveur. Résultats supprimés
  `YTC_JOB_TTL_SECONDS` après la fin, envois dès la conversion finie, échecs et annulations tout de
  suite ; après un redémarrage, les restes sont balayés une fois ce délai passé. Sans limite de
  taille, placer `YTC_DOWNLOAD_DIR` sur un vrai disque avec de la marge
  (pas un `/tmp` en mémoire). Une tâche occupe jusqu'à 2 à 3 fois la taille du fichier pendant la
  fusion et le ZIP, et le résultat reste `YTC_JOB_TTL_SECONDS`. L'encodage vidéo est gourmand en CPU.
- État **en mémoire** : un seul process/instance.
- **Juridique** : droit d'auteur, CGU des plateformes, mentions légales à ta charge.
