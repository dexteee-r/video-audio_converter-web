/* Tiny i18n: French + English. Language = saved choice, else the browser's.
 * Static text uses data-i18n / data-i18n-ph / data-i18n-title / data-i18n-aria;
 * dynamic text calls I18n.t(key, {vars}). */

const dict = {
    fr: {
      "meta.title": "ytconverter — télécharge et convertis, sans pub",
      "meta.desc": "Télécharge vidéo et audio depuis YouTube, TikTok, Instagram… et convertis tes fichiers vidéo, audio, images et documents. Sans pub, sans compte.",

      "nav.download": "Télécharger",
      "nav.convert": "Convertir",
      "nav.formats": "Formats",

      "hero.title1": "Colle",
      "hero.title2": "Convertis",
      "hero.kicker": "téléchargeur + convertisseur",
      "hero.lead_a": "Un lien ou un fichier entre,",
      "hero.lead_b": "le bon format sort",
      "hero.lead_c": "Vidéo, audio, images et documents. Sans pub, sans compte.",

      "stat.sites": "Sites pris en charge",
      "stat.formats": "Formats de sortie",
      "stat.ads": "Publicités",

      "mascot.idle": "Dépose un fichier ou colle un lien.",
      "mascot.eat": "Miam. Donne-moi ça.",
      "mascot.thinking": "Je regarde ça…",
      "mascot.working": "Je transforme {i} sur {n}…",
      "mascot.done": "C'est prêt. Sers-toi.",
      "mascot.error": "Aïe. Quelque chose coince.",
      "mascot.back": "Revenir à la mascotte",

      "tab.download": "Télécharger un lien",
      "tab.convert": "Convertir un fichier",

      "status.connecting": "connexion…",
      "status.down": "serveur injoignable",
      "status.ok": "yt-dlp {v} · ffmpeg ok",
      "status.noffmpeg": "yt-dlp {v} · ffmpeg absent",
      "pwa.install": "Installer",

      "dl.paste_label": "Lien du média (un ou plusieurs)",
      "dl.ph": "https://www.youtube.com/watch?v=…",
      "dl.paste": "Coller",
      "dl.paste_title": "Coller depuis le presse-papiers",
      "dl.add": "Ajouter",
      "dl.hint": "Plusieurs liens ? Colle-les tous d'un coup.",

      "opt.type": "Type de fichier",
      "opt.video": "Vidéo",
      "opt.audio": "Audio",
      "opt.quality": "Qualité",
      "opt.quality_max": "Maximale",
      "opt.format": "Format",
      "opt.bitrate": "Débit",
      "opt.subs": "Sous-titres",
      "opt.thumb": "Miniature",

      "item.analyzing": "Analyse du lien…",
      "item.queued": "En attente",
      "item.downloading": "Téléchargement",
      "item.processing": "Finalisation (fusion / conversion)…",
      "item.done": "Prêt · {size} · disponible {min} min",
      "item.remove": "Retirer",
      "item.clip": "Extrait début/fin",
      "item.save": "Enregistrer le fichier",
      "item.retry": "Réessayer",
      "item.redo": "Recommencer avec d'autres options",
      "item.clip_summary": "extrait {range}",
      "item.eta": "reste {eta}",

      "clip.start": "Début",
      "clip.end": "Fin",
      "clip.hint": "Format 1:20 ou 1:02:03. Laisse vide pour garder le début ou la fin.",
      "clip.err_format": "Temps invalide (ex. 1:20).",
      "clip.err_order": "La fin doit être après le début.",
      "clip.err_range": "Le début dépasse la durée du média.",
      "clip.fix": "Corrige les extraits signalés avant de lancer.",

      "run.empty": "En attente d'un lien",
      "run.one": "Télécharger",
      "run.many": "Tout télécharger ({n})",
      "run.running": "{p} %",
      "run.analyzing": "Analyse…",
      "run.done": "Terminé",
      "run.stop": "Arrêter",
      "run.clear": "Vider",
      "run.multi_hint": "Les fichiers s'enregistrent un par un. Si le navigateur le demande, autorise les téléchargements multiples.",

      "example.lead": "Pas de lien sous la main ?",
      "example.cta": "Essaie avec un exemple",

      "conv.drop_title": "Dépose tes fichiers ici",
      "conv.pick": "Choisir des fichiers",
      "conv.drop_hint": "Vidéo, audio, images, documents · {max} Mo max par fichier",
      "conv.drop_hint_free": "Vidéo, audio, images, documents · sans limite de taille",
      "conv.privacy": "Ton fichier est supprimé du serveur dès la conversion terminée ; le résultat reste disponible {min} min.",
      "conv.target": "Changer le format de sortie",
      "conv.settings": "Réglages",
      "conv.search": "Chercher un format",
      "conv.no_match": "Aucun format",
      "conv.extract": "Extraire l'audio",
      "conv.cat_video": "Vidéo",
      "conv.cat_audio": "Audio",
      "conv.cat_image": "Image",
      "conv.cat_document": "Document",
      "conv.uploading": "Envoi",
      "conv.converting": "Conversion",
      "conv.run_empty": "En attente d'un fichier",
      "conv.run_one": "Convertir",
      "conv.run_many": "Tout convertir ({n})",
      "conv.doc_off": "Documents indisponibles sur ce serveur pour le moment.",

      "set.resolution": "Résolution",
      "set.original": "Originale",
      "set.quality": "Qualité",
      "set.high": "Haute",
      "set.balanced": "Équilibrée",
      "set.small": "Légère",
      "set.audio_bitrate": "Débit audio",
      "set.sample_rate": "Fréquence",
      "set.channels": "Canaux",
      "set.stereo": "Stéréo",
      "set.mono": "Mono",
      "set.image_quality": "Qualité {v}",
      "set.max_width": "Largeur max (px)",
      "set.none": "Aucun réglage pour ce format.",

      "formats.title": "Tout ce qui se convertit",
      "formats.video": "Vidéo",
      "formats.audio": "Audio",
      "formats.image": "Image",
      "formats.document": "Document",
      "formats.from": "En entrée : {list}",

      "foot.legal": "Respecte le droit d'auteur et les conditions des plateformes : télécharge uniquement ce que tu as le droit de copier.",

      "err.too_many_items": "Maximum {max} éléments à la fois.",
      "err.no_url": "Aucun lien valide trouvé.",
      "err.invalid_url": "Ce lien n'est pas valide.",
      "err.forbidden_host": "Cette adresse n'est pas autorisée.",
      "err.unresolvable_host": "Impossible de joindre ce site.",
      "err.unsupported_url": "Ce site ou ce lien n'est pas pris en charge.",
      "err.unsupported_format": "Format non pris en charge.",
      "err.unsupported_file": "« {name} » : format non pris en charge.",
      "err.empty_file": "Ce fichier est vide.",
      "err.invalid_file": "Fichier illisible ou abîmé.",
      "err.file_too_large": "Fichier trop gros pour ce serveur.",
      "err.length_required": "L'envoi du fichier a échoué.",
      "err.upload_interrupted": "L'envoi a été interrompu.",
      "err.convert_failed": "La conversion a échoué.",
      "err.no_audio": "Cette vidéo n'a pas de son.",
      "err.gif_too_long": "GIF limité à 60 secondes de vidéo.",
      "err.timeout": "Conversion trop longue, abandonnée.",
      "err.libreoffice_missing": "La conversion de documents est indisponible sur ce serveur.",
      "err.too_long": "Ce média est trop long pour être traité.",
      "err.too_large": "Ce fichier est trop volumineux.",
      "err.download_too_large": "Trop lourd pour ce serveur : environ {size}, limite {limit}. Choisis une qualité inférieure.",
      "err.download_over_limit": "Trop lourd pour ce serveur (limite {limit}). Choisis une qualité inférieure.",
      "err.no_media": "Aucun média trouvé sur cette page.",
      "err.no_output": "Le fichier généré est introuvable. Réessaie.",
      "err.auth_required": "Le site demande une connexion ou bloque le serveur. Réessaie plus tard.",
      "err.private_media": "Ce média est privé ou réservé à certains comptes.",
      "err.unavailable": "Ce média n'est plus disponible.",
      "err.extract_failed": "Impossible d'analyser ce lien.",
      "err.ffmpeg_missing": "La conversion est indisponible sur le serveur (FFmpeg manquant).",
      "err.busy": "Le serveur est occupé. Réessaie dans un instant.",
      "err.rate_limited": "Trop de requêtes. Patiente un peu avant de réessayer.",
      "err.too_many_active": "Tu as déjà des tâches en cours. Attends qu'elles finissent.",
      "err.cancelled": "Annulé.",
      "err.internal_error": "Erreur interne. Réessaie.",
      "err.invalid_option": "Option invalide.",
      "err.job_not_found": "Ce fichier a expiré. Relance la tâche.",
      "err.not_ready": "Le fichier n'est pas encore prêt.",
      "err.network": "Connexion au serveur impossible.",
      "err.unknown": "Une erreur est survenue.",
    },

    en: {
      "meta.title": "ytconverter — download and convert, no ads",
      "meta.desc": "Download video and audio from YouTube, TikTok, Instagram… and convert your video, audio, image and document files. No ads, no account.",

      "nav.download": "Download",
      "nav.convert": "Convert",
      "nav.formats": "Formats",

      "hero.title1": "Paste",
      "hero.title2": "Convert",
      "hero.kicker": "downloader + converter",
      "hero.lead_a": "A link or a file goes in,",
      "hero.lead_b": "the right format comes out",
      "hero.lead_c": "Video, audio, images and documents. No ads, no account.",

      "stat.sites": "Supported sites",
      "stat.formats": "Output formats",
      "stat.ads": "Ads",

      "mascot.idle": "Drop a file or paste a link.",
      "mascot.eat": "Yum. Give it here.",
      "mascot.thinking": "Taking a look…",
      "mascot.working": "Transforming {i} of {n}…",
      "mascot.done": "Ready. Help yourself.",
      "mascot.error": "Ouch. Something is stuck.",
      "mascot.back": "Back to the mascot",

      "tab.download": "Download a link",
      "tab.convert": "Convert a file",

      "status.connecting": "connecting…",
      "status.down": "server unreachable",
      "status.ok": "yt-dlp {v} · ffmpeg ok",
      "status.noffmpeg": "yt-dlp {v} · ffmpeg missing",
      "pwa.install": "Install",

      "dl.paste_label": "Media link (one or several)",
      "dl.ph": "https://www.youtube.com/watch?v=…",
      "dl.paste": "Paste",
      "dl.paste_title": "Paste from clipboard",
      "dl.add": "Add",
      "dl.hint": "Several links? Paste them all at once.",

      "opt.type": "File type",
      "opt.video": "Video",
      "opt.audio": "Audio",
      "opt.quality": "Quality",
      "opt.quality_max": "Maximum",
      "opt.format": "Format",
      "opt.bitrate": "Bitrate",
      "opt.subs": "Subtitles",
      "opt.thumb": "Thumbnail",

      "item.analyzing": "Analyzing link…",
      "item.queued": "Waiting",
      "item.downloading": "Downloading",
      "item.processing": "Finishing (merging / converting)…",
      "item.done": "Ready · {size} · available {min} min",
      "item.remove": "Remove",
      "item.clip": "Trim start/end",
      "item.save": "Save file",
      "item.retry": "Retry",
      "item.redo": "Run again with other options",
      "item.clip_summary": "clip {range}",
      "item.eta": "{eta} left",

      "clip.start": "Start",
      "clip.end": "End",
      "clip.hint": "Format 1:20 or 1:02:03. Leave empty to keep the start or the end.",
      "clip.err_format": "Invalid time (e.g. 1:20).",
      "clip.err_order": "End must be after start.",
      "clip.err_range": "Start is beyond the media length.",
      "clip.fix": "Fix the flagged clips before starting.",

      "run.empty": "Waiting for a link",
      "run.one": "Download",
      "run.many": "Download all ({n})",
      "run.running": "{p}%",
      "run.analyzing": "Analyzing…",
      "run.done": "Done",
      "run.stop": "Stop",
      "run.clear": "Clear",
      "run.multi_hint": "Files are saved one by one. If your browser asks, allow multiple downloads.",

      "example.lead": "No link handy?",
      "example.cta": "Try an example",

      "conv.drop_title": "Drop your files here",
      "conv.pick": "Choose files",
      "conv.drop_hint": "Video, audio, images, documents · {max} MB max per file",
      "conv.drop_hint_free": "Video, audio, images, documents · no size limit",
      "conv.privacy": "Your file is deleted from the server as soon as it is converted; the result stays available {min} min.",
      "conv.target": "Change the output format",
      "conv.settings": "Settings",
      "conv.search": "Search a format",
      "conv.no_match": "No format",
      "conv.extract": "Extract audio",
      "conv.cat_video": "Video",
      "conv.cat_audio": "Audio",
      "conv.cat_image": "Image",
      "conv.cat_document": "Document",
      "conv.uploading": "Uploading",
      "conv.converting": "Converting",
      "conv.run_empty": "Waiting for a file",
      "conv.run_one": "Convert",
      "conv.run_many": "Convert all ({n})",
      "conv.doc_off": "Documents are not available on this server yet.",

      "set.resolution": "Resolution",
      "set.original": "Original",
      "set.quality": "Quality",
      "set.high": "High",
      "set.balanced": "Balanced",
      "set.small": "Small",
      "set.audio_bitrate": "Audio bitrate",
      "set.sample_rate": "Sample rate",
      "set.channels": "Channels",
      "set.stereo": "Stereo",
      "set.mono": "Mono",
      "set.image_quality": "Quality {v}",
      "set.max_width": "Max width (px)",
      "set.none": "No setting for this format.",

      "formats.title": "Everything that converts",
      "formats.video": "Video",
      "formats.audio": "Audio",
      "formats.image": "Image",
      "formats.document": "Document",
      "formats.from": "Accepted: {list}",

      "foot.legal": "Respect copyright and each platform's terms: only download what you are allowed to copy.",

      "err.too_many_items": "Maximum {max} items at once.",
      "err.no_url": "No valid link found.",
      "err.invalid_url": "This link is not valid.",
      "err.forbidden_host": "This address is not allowed.",
      "err.unresolvable_host": "Cannot reach this site.",
      "err.unsupported_url": "This site or link is not supported.",
      "err.unsupported_format": "Unsupported format.",
      "err.unsupported_file": "“{name}”: unsupported format.",
      "err.empty_file": "This file is empty.",
      "err.invalid_file": "Unreadable or damaged file.",
      "err.file_too_large": "File too big for this server.",
      "err.length_required": "The upload failed.",
      "err.upload_interrupted": "The upload was interrupted.",
      "err.convert_failed": "The conversion failed.",
      "err.no_audio": "This video has no sound.",
      "err.gif_too_long": "GIFs are limited to 60 seconds of video.",
      "err.timeout": "Conversion took too long and was stopped.",
      "err.libreoffice_missing": "Document conversion is not available on this server.",
      "err.too_long": "This media is too long to process.",
      "err.too_large": "This file is too large.",
      "err.download_too_large": "Too big for this server: about {size}, limit {limit}. Pick a lower quality.",
      "err.download_over_limit": "Too big for this server (limit {limit}). Pick a lower quality.",
      "err.no_media": "No media found on this page.",
      "err.no_output": "The generated file could not be found. Try again.",
      "err.auth_required": "The site requires a login or is blocking the server. Try again later.",
      "err.private_media": "This media is private or restricted.",
      "err.unavailable": "This media is no longer available.",
      "err.extract_failed": "Could not analyze this link.",
      "err.ffmpeg_missing": "Conversion is unavailable on the server (FFmpeg missing).",
      "err.busy": "The server is busy. Try again in a moment.",
      "err.rate_limited": "Too many requests. Wait a little before retrying.",
      "err.too_many_active": "You already have tasks in progress. Wait for them to finish.",
      "err.cancelled": "Cancelled.",
      "err.internal_error": "Internal error. Try again.",
      "err.invalid_option": "Invalid option.",
      "err.job_not_found": "This file has expired. Run the task again.",
      "err.not_ready": "The file is not ready yet.",
      "err.network": "Cannot reach the server.",
      "err.unknown": "Something went wrong.",
    },
};

const STORAGE_KEY = "ytc.lang";
let lang = detect();

function detect() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && dict[saved]) return saved;
  } catch { /* storage blocked: fall through */ }
  return (navigator.language || "en").toLowerCase().startsWith("fr") ? "fr" : "en";
}

function t(key, vars) {
  let s = (dict[lang] && dict[lang][key]) ?? dict.en[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return s;
}

function apply(root = document) {
  root.querySelectorAll("[data-i18n]").forEach((n) => { n.textContent = t(n.dataset.i18n); });
  root.querySelectorAll("[data-i18n-ph]").forEach((n) => { n.placeholder = t(n.dataset.i18nPh); });
  root.querySelectorAll("[data-i18n-title]").forEach((n) => { n.title = t(n.dataset.i18nTitle); });
  root.querySelectorAll("[data-i18n-aria]").forEach((n) => { n.setAttribute("aria-label", t(n.dataset.i18nAria)); });
  if (root === document) {
    document.documentElement.lang = lang;
    document.title = t("meta.title");
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.content = t("meta.desc");
    document.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.lang === lang));
  }
}

function setLang(next) {
  if (!dict[next]) return;
  lang = next;
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
  apply();
}

export const I18n = { t, apply, setLang, get lang() { return lang; } };
