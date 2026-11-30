"""File conversion: audio/video (FFmpeg), images (Pillow), documents (LibreOffice).

Uploaded files are untrusted input to complex parsers, so:
- FFmpeg gets the demuxer forced from the extension and may only open local
  files. A playlist disguised as "video.mp4" therefore cannot make it read
  other files or call URLs.
- Pillow may only use plain raster decoders (no EPS, which would run
  Ghostscript) and refuses decompression bombs.
- LibreOffice runs with a throwaway profile that disables macros and untrusted
  links. This is defence in depth: in production the converter should also run
  without network access (see README).
"""

import os
import shutil
import subprocess
import sys
import time
import warnings
from pathlib import Path
from typing import Callable, Optional

from PIL import Image, ImageOps, ImageSequence, UnidentifiedImageError
from pillow_heif import register_heif_opener

from server import config

register_heif_opener()

VIDEO_IN = ("mp4", "mkv", "webm", "mov", "avi", "m4v", "flv", "wmv", "mpg", "mpeg", "3gp", "ts")
AUDIO_IN = ("mp3", "wav", "flac", "aac", "m4a", "ogg", "opus", "wma", "aiff")
IMAGE_IN = ("jpg", "jpeg", "png", "webp", "avif", "heic", "heif", "bmp", "tif", "tiff", "gif", "ico")
WRITER_IN = ("doc", "docx", "odt", "rtf", "txt")
SHEET_IN = ("xls", "xlsx", "ods", "csv")
SLIDES_IN = ("ppt", "pptx", "odp")
PDF_IN = ("pdf",)
DOCUMENT_IN = WRITER_IN + SHEET_IN + SLIDES_IN + PDF_IN

VIDEO_OUT = ("mp4", "mkv", "webm", "mov", "avi", "gif")
AUDIO_OUT = ("mp3", "wav", "flac", "aac", "m4a", "ogg", "opus")
IMAGE_OUT = ("jpg", "png", "webp", "avif", "gif", "bmp", "tiff", "ico", "pdf")
WRITER_OUT = ("pdf", "docx", "odt", "rtf", "txt")
SHEET_OUT = ("pdf", "xlsx", "ods", "csv")
SLIDES_OUT = ("pdf", "pptx", "odp")
PDF_OUT = ("docx", "odt", "txt")

QUALITIES = ("high", "balanced", "small")
RESOLUTIONS = (0, 1080, 720, 480, 360)
AUDIO_BITRATES = (128, 192, 256, 320)
SAMPLE_RATES = (0, 44100, 48000)
CHANNELS = (0, 1, 2)
GIF_MAX_SECONDS = 60
MAX_ANIMATION_FRAMES = 600

ProgressCb = Callable[[dict], None]
CancelCb = Callable[[], bool]


class ConvertError(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code
        self.detail = detail


# ---- catalogue --------------------------------------------------------------
def category(ext: str) -> Optional[str]:
    ext = ext.lower()
    if ext in VIDEO_IN:
        return "video"
    if ext in AUDIO_IN:
        return "audio"
    if ext in IMAGE_IN:
        return "image"
    if ext in DOCUMENT_IN:
        return "document"
    return None


def targets_for(ext: str) -> dict[str, tuple[str, ...]]:
    """Output formats offered for an input extension, grouped by kind."""
    ext = ext.lower()
    cat = category(ext)
    if cat == "video":
        return {"video": VIDEO_OUT, "audio": AUDIO_OUT}
    if cat == "audio":
        return {"audio": AUDIO_OUT}
    if cat == "image":
        if ext == "gif":  # animated GIFs can also become real videos
            return {"image": IMAGE_OUT, "video": ("mp4", "webm")}
        return {"image": IMAGE_OUT}
    if ext in WRITER_IN:
        return {"document": WRITER_OUT}
    if ext in SHEET_IN:
        return {"document": SHEET_OUT}
    if ext in SLIDES_IN:
        return {"document": SLIDES_OUT}
    if ext in PDF_IN:
        return {"document": PDF_OUT}
    return {}


def group_of(ext: str, target: str) -> str:
    """Which engine/option set a conversion uses. Raises if not offered."""
    for group, formats in targets_for(ext).items():
        if target in formats:
            return group
    raise ConvertError("unsupported_format", f"{ext} -> {target}")


def catalog() -> dict:
    """Everything the UI needs to build its format pickers."""
    inputs = VIDEO_IN + AUDIO_IN + IMAGE_IN + DOCUMENT_IN
    return {
        ext: {"category": category(ext), "targets": {g: list(f) for g, f in targets_for(ext).items()}}
        for ext in inputs
    }


# ---- tools --------------------------------------------------------------------
def ffmpeg_path() -> Optional[str]:
    return shutil.which("ffmpeg")


def soffice_path() -> Optional[str]:
    if config.SOFFICE_PATH:
        return config.SOFFICE_PATH if Path(config.SOFFICE_PATH).exists() else None
    for name in ("soffice", "libreoffice"):
        if found := shutil.which(name):
            return found
    if sys.platform == "win32":
        for base in (os.getenv("ProgramFiles"), os.getenv("ProgramFiles(x86)")):
            candidate = Path(base or "") / "LibreOffice" / "program" / "soffice.exe"
            if base and candidate.exists():
                return str(candidate)
    return None


def _kill_tree(proc: subprocess.Popen) -> None:
    """Kill a process and its children (soffice starts a second process)."""
    if proc.poll() is not None:
        return
    if sys.platform == "win32":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True, check=False)
    else:
        import signal

        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    proc.wait(timeout=10)


def _run_process(
    args: list[str],
    log: Path,
    timeout: int,
    should_cancel: CancelCb,
    on_tick: Callable[[], None] = lambda: None,
) -> int:
    """Run a command, polling for cancel/timeout (0 = no timeout). Output goes to a log file."""
    started = time.monotonic()
    with open(log, "wb") as out:
        proc = subprocess.Popen(
            args,
            stdin=subprocess.DEVNULL,
            stdout=out,
            stderr=subprocess.STDOUT,
            start_new_session=sys.platform != "win32",
        )
        try:
            while proc.poll() is None:
                if should_cancel():
                    raise ConvertError("cancelled")
                if timeout and time.monotonic() - started > timeout:
                    raise ConvertError("timeout")
                on_tick()
                time.sleep(0.2)
        finally:
            _kill_tree(proc)
    return proc.returncode


# ---- audio / video (FFmpeg) ------------------------------------------------------
# Extension -> demuxer. Forcing it stops FFmpeg from "sniffing" a playlist format.
DEMUXERS = {
    "mp4": "mov", "m4v": "mov", "mov": "mov", "m4a": "mov", "3gp": "mov",
    "mkv": "matroska", "webm": "matroska", "avi": "avi", "flv": "flv",
    "wmv": "asf", "wma": "asf", "mpg": "mpeg", "mpeg": "mpeg", "ts": "mpegts",
    "gif": "gif", "mp3": "mp3", "wav": "wav", "flac": "flac", "aac": "aac",
    "ogg": "ogg", "opus": "ogg", "aiff": "aiff",
}
_AUDIO_CODECS = {
    "mp3": "libmp3lame", "wav": "pcm_s16le", "flac": "flac", "aac": "aac",
    "m4a": "aac", "ogg": "libvorbis", "opus": "libopus",
}
_LOSSLESS = ("wav", "flac")
_X264_CRF = {"high": 19, "balanced": 23, "small": 28}
_VP9_CRF = {"high": 28, "balanced": 33, "small": 39}
_MPEG4_Q = {"high": 2, "balanced": 5, "small": 9}


def _input_args(source: Path, ext: str) -> list[str]:
    return ["-protocol_whitelist", "file", "-f", DEMUXERS[ext], "-i", str(source)]


def ffmpeg_args(
    source: Path,
    ext: str,
    target: str,
    group: str,
    *,
    quality: str = "balanced",
    resolution: int = 0,
    audio_bitrate: int = 192,
    sample_rate: int = 0,
    channels: int = 0,
) -> list[str]:
    """Arguments after the `ffmpeg` binary, without the output path."""
    args = ["-hide_banner", "-nostdin", "-y", *_input_args(source, ext)]

    if group == "audio":
        args += ["-vn", "-sn", "-dn", "-c:a", _AUDIO_CODECS[target]]
        if target not in _LOSSLESS:
            args += ["-b:a", f"{audio_bitrate}k"]
        if target == "opus":
            args += ["-ar", "48000"]               # Opus only works at 48 kHz
        elif sample_rate:
            args += ["-ar", str(sample_rate)]
        if channels:
            args += ["-ac", str(channels)]
        return args

    if target == "gif":
        size = f"scale=-2:'min({resolution},ih)'" if resolution else "scale='min(640,iw)':-2"
        graph = f"fps=12,{size}:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse"
        return args + ["-an", "-sn", "-dn", "-vf", graph, "-loop", "0"]

    # H.264 and friends need even dimensions.
    if resolution:
        scale = f"scale=-2:'trunc(min({resolution},ih)/2)*2'"
    else:
        scale = "scale='trunc(iw/2)*2':'trunc(ih/2)*2'"
    args += ["-sn", "-dn", "-vf", scale]

    if target == "webm":
        args += ["-c:v", "libvpx-vp9", "-crf", str(_VP9_CRF[quality]), "-b:v", "0",
                 "-deadline", "good", "-cpu-used", "4", "-row-mt", "1", "-pix_fmt", "yuv420p",
                 "-c:a", "libopus"]
    elif target == "avi":
        args += ["-c:v", "mpeg4", "-q:v", str(_MPEG4_Q[quality]), "-c:a", "libmp3lame"]
    else:  # mp4, mkv, mov
        args += ["-c:v", "libx264", "-preset", "medium", "-crf", str(_X264_CRF[quality]),
                 "-pix_fmt", "yuv420p", "-c:a", "aac"]
        if target in ("mp4", "mov"):
            args += ["-movflags", "+faststart"]
    return args + ["-b:a", f"{audio_bitrate}k"]


def probe_duration(source: Path, ext: str) -> Optional[float]:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        return None
    result = subprocess.run(
        [ffprobe, "-v", "error", "-protocol_whitelist", "file", "-f", DEMUXERS[ext],
         "-show_entries", "format=duration", "-of", "csv=p=0", str(source)],
        capture_output=True, text=True, timeout=60, check=False,
    )
    if result.returncode != 0:
        raise ConvertError("invalid_file", result.stderr[-500:])
    try:
        return float(result.stdout.strip())
    except ValueError:
        return None


def _read_progress(path: Path, duration: Optional[float]) -> Optional[float]:
    """Percent done, from the file FFmpeg writes with -progress."""
    if not duration or not path.exists():
        return None
    for line in reversed(path.read_text(errors="ignore").splitlines()):
        if line.startswith("out_time_us="):
            value = line.split("=", 1)[1]
            if value.isdigit():
                return min(99.0, int(value) / 1_000_000 / duration * 100)
    return None


def _convert_media(source, ext, target, group, dest, work, on_progress, should_cancel, options):
    ffmpeg = ffmpeg_path()
    if not ffmpeg:
        raise ConvertError("ffmpeg_missing")

    duration = probe_duration(source, ext)
    if config.MAX_DURATION_SECONDS and duration and duration > config.MAX_DURATION_SECONDS:
        raise ConvertError("too_long")
    if target == "gif" and duration and duration > GIF_MAX_SECONDS:
        raise ConvertError("gif_too_long")

    progress_file, log = work / "progress.txt", work / "ffmpeg.log"
    args = [ffmpeg, *ffmpeg_args(source, ext, target, group, **options),
            "-progress", str(progress_file), "-nostats", str(dest)]

    def tick():
        percent = _read_progress(progress_file, duration)
        if percent is not None:
            on_progress({"state": "processing", "progress": round(percent, 1)})

    code = _run_process(args, log, config.CONVERT_TIMEOUT_SECONDS, should_cancel, tick)
    if code != 0:
        tail = log.read_text(errors="ignore")[-1500:]
        if "does not contain any stream" in tail or "matches no streams" in tail:
            raise ConvertError("no_audio" if group == "audio" else "invalid_file", tail)
        if "Invalid data found" in tail:
            raise ConvertError("invalid_file", tail)
        raise ConvertError("convert_failed", tail)


# ---- images (Pillow) -----------------------------------------------------------
_SAFE_DECODERS = ["JPEG", "PNG", "WEBP", "AVIF", "HEIF", "BMP", "TIFF", "GIF", "ICO"]
_ENCODERS = {"jpg": "JPEG", "png": "PNG", "webp": "WEBP", "avif": "AVIF", "gif": "GIF",
             "bmp": "BMP", "tiff": "TIFF", "ico": "ICO", "pdf": "PDF"}


def _shrink(img: Image.Image, max_width: int) -> Image.Image:
    if max_width and img.width > max_width:
        height = max(1, round(img.height * max_width / img.width))
        return img.resize((max_width, height), Image.Resampling.LANCZOS)
    return img


def _flatten(img: Image.Image) -> Image.Image:
    """For formats without transparency: put the image on white."""
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        base = Image.new("RGB", rgba.size, (255, 255, 255))
        base.paste(rgba, mask=rgba.getchannel("A"))
        return base
    return img.convert("RGB")


def _convert_image(source, target, dest, image_quality: int = 85, max_width: int = 0):
    Image.MAX_IMAGE_PIXELS = config.MAX_IMAGE_MEGAPIXELS * 1_000_000
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(source, formats=_SAFE_DECODERS) as img:
                if getattr(img, "is_animated", False) and target in ("gif", "webp"):
                    frames = []
                    for index, frame in enumerate(ImageSequence.Iterator(img)):
                        if index >= MAX_ANIMATION_FRAMES:
                            raise ConvertError("too_large", "too many frames")
                        frames.append(_shrink(frame.convert("RGBA"), max_width))
                    frames[0].save(
                        dest, _ENCODERS[target], save_all=True, append_images=frames[1:],
                        duration=img.info.get("duration", 100), loop=img.info.get("loop", 0),
                    )
                    return

                picture = _shrink(ImageOps.exif_transpose(img), max_width)
                params: dict = {}
                if target in ("jpg", "bmp", "pdf"):
                    picture = _flatten(picture)
                elif picture.mode not in ("RGB", "RGBA", "L", "LA"):
                    picture = picture.convert("RGBA")
                if target in ("jpg", "webp", "avif"):
                    params["quality"] = image_quality
                if target == "png":
                    params["optimize"] = True
                if target == "tiff":
                    params["compression"] = "tiff_lzw"
                if target == "ico":
                    picture = picture.convert("RGBA")
                    picture.thumbnail((256, 256), Image.Resampling.LANCZOS)
                    side = max(picture.size)
                    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
                    square.paste(picture, ((side - picture.width) // 2, (side - picture.height) // 2))
                    picture = square
                    params["sizes"] = [(s, s) for s in (16, 32, 48, 64, 128, 256) if s <= side] or [(side, side)]
                picture.save(dest, _ENCODERS[target], **params)
    except ConvertError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise ConvertError("too_large", str(exc)) from exc
    except (UnidentifiedImageError, SyntaxError) as exc:
        raise ConvertError("invalid_file", str(exc)) from exc
    except (OSError, ValueError) as exc:
        raise ConvertError("convert_failed", str(exc)) from exc


# ---- documents (LibreOffice) ------------------------------------------------------
_OFFICE_FILTERS = {
    "pdf": "pdf",
    "docx": "docx:MS Word 2007 XML",
    "odt": "odt",
    "rtf": "rtf",
    "txt": "txt:Text (encoded):UTF8",
    "xlsx": "xlsx:Calc MS Excel 2007 XML",
    "ods": "ods",
    "csv": "csv:Text - txt - csv (StarCalc):44,34,76,1",
    "pptx": "pptx:Impress MS PowerPoint 2007 XML",
    "odp": "odp",
}
_OFFICE_INFILTERS = {
    "pdf": "writer_pdf_import",
    "txt": "Text (encoded):UTF8",
    "csv": "Text - txt - csv (StarCalc):44,34,76,1",
}
_SECURITY_SETTINGS = (
    ("/org.openoffice.Office.Common/Security/Scripting", "MacroSecurityLevel", "3"),
    ("/org.openoffice.Office.Common/Security/Scripting", "DisableMacrosExecution", "true"),
    ("/org.openoffice.Office.Common/Security/Scripting", "BlockUntrustedRefererLinks", "true"),
)


def _write_office_profile(profile: Path) -> None:
    user = profile / "user"
    user.mkdir(parents=True, exist_ok=True)
    items = "".join(
        f'<item oor:path="{path}"><prop oor:name="{name}" oor:op="fuse"><value>{value}</value></prop></item>'
        for path, name, value in _SECURITY_SETTINGS
    )
    (user / "registrymodifications.xcu").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<oor:items xmlns:oor="http://openoffice.org/2001/registry" '
        'xmlns:xs="http://www.w3.org/2001/XMLSchema" '
        f'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">{items}</oor:items>',
        encoding="utf-8",
    )


def office_args(soffice: str, source: Path, ext: str, target: str, out_dir: Path, profile: Path) -> list[str]:
    args = [soffice, "--headless", "--invisible", "--nologo", "--nodefault", "--norestore",
            "--nolockcheck", f"-env:UserInstallation={profile.resolve().as_uri()}"]
    if ext in _OFFICE_INFILTERS:
        args.append(f"--infilter={_OFFICE_INFILTERS[ext]}")
    return args + ["--convert-to", _OFFICE_FILTERS[target], "--outdir", str(out_dir), str(source)]


def _convert_document(source, ext, target, dest, work, should_cancel):
    soffice = soffice_path()
    if not soffice:
        raise ConvertError("libreoffice_missing")
    profile, out_dir = work / "profile", work / "office-out"
    _write_office_profile(profile)
    out_dir.mkdir(exist_ok=True)
    code = _run_process(
        office_args(soffice, source, ext, target, out_dir, profile),
        work / "office.log", config.DOCUMENT_TIMEOUT_SECONDS, should_cancel,
    )
    produced = out_dir / f"{source.stem}.{target}"
    if code != 0 or not produced.exists():
        raise ConvertError("convert_failed", (work / "office.log").read_text(errors="ignore")[-1500:])
    shutil.move(str(produced), dest)
    shutil.rmtree(profile, ignore_errors=True)


# ---- entry point -------------------------------------------------------------
def convert(
    source: Path,
    target: str,
    out_dir: Path,
    *,
    stem: str = "",
    quality: str = "balanced",
    resolution: int = 0,
    audio_bitrate: int = 192,
    sample_rate: int = 0,
    channels: int = 0,
    image_quality: int = 85,
    max_width: int = 0,
    on_progress: Optional[ProgressCb] = None,
    should_cancel: Optional[CancelCb] = None,
) -> dict:
    """Convert `source` to `target` inside out_dir. Returns {filepath, title}."""
    on_progress = on_progress or (lambda _d: None)
    should_cancel = should_cancel or (lambda: False)
    ext = source.suffix.lstrip(".").lower()
    group = group_of(ext, target)

    out_dir.mkdir(parents=True, exist_ok=True)
    work = out_dir.parent / "work"
    work.mkdir(parents=True, exist_ok=True)
    dest = out_dir / f"{stem or source.stem}.{target}"
    on_progress({"state": "processing", "progress": 0.0})

    if group == "image":
        _convert_image(source, target, dest, image_quality, max_width)
    elif group == "document":
        _convert_document(source, ext, target, dest, work, should_cancel)
    else:
        options = {"quality": quality, "resolution": resolution, "audio_bitrate": audio_bitrate,
                   "sample_rate": sample_rate, "channels": channels}
        _convert_media(source, ext, target, group, dest, work, on_progress, should_cancel, options)

    if should_cancel():
        raise ConvertError("cancelled")
    if not dest.exists() or dest.stat().st_size == 0:
        raise ConvertError("no_output")
    shutil.rmtree(work, ignore_errors=True)
    return {"filepath": dest, "title": dest.stem}
