"""Conversion engine. Image tests run everywhere; audio/video tests need FFmpeg."""

import shutil
import subprocess
import sys

import pytest
from PIL import Image

from server import config, converter
from server.converter import ConvertError, convert

needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="FFmpeg not installed")


def run_convert(tmp_path, source, target, **options):
    return convert(source, target, tmp_path / "job" / "out", stem="result", **options)["filepath"]


def code_of(tmp_path, source, target, **options):
    with pytest.raises(ConvertError) as error:
        run_convert(tmp_path, source, target, **options)
    return error.value.code


# ---- catalogue ------------------------------------------------------------
def test_every_offered_conversion_has_an_encoder():
    for ext, entry in converter.catalog().items():
        for group, targets in entry["targets"].items():
            for target in targets:
                if group in ("video", "audio"):
                    assert converter.ffmpeg_args(__import__("pathlib").Path("x"), ext, target, group)
                elif group == "image":
                    assert target in converter._ENCODERS, (ext, target)
                else:
                    assert target in converter._OFFICE_FILTERS, (ext, target)


def test_unsupported_conversions_are_refused():
    for ext, target in (("exe", "mp4"), ("mp3", "mp4"), ("png", "docx"), ("html", "pdf"), ("svg", "png")):
        with pytest.raises(ConvertError) as error:
            converter.group_of(ext, target)
        assert error.value.code == "unsupported_format"


def test_ffmpeg_only_reads_local_files_with_a_forced_demuxer():
    """The protection against playlists that point at other files or URLs."""
    from pathlib import Path

    for ext in converter.VIDEO_IN + converter.AUDIO_IN + ("gif",):
        args = converter.ffmpeg_args(Path("in"), ext, "mp4" if ext == "gif" else "mp3",
                                     "video" if ext == "gif" else "audio")
        before_input = args[: args.index("-i")]
        assert ["-protocol_whitelist", "file"] == before_input[-4:-2], ext
        assert before_input[-2] == "-f", ext
        assert before_input[-1] not in ("hls", "concat"), ext


def test_office_runs_headless_with_a_locked_down_profile(tmp_path):
    args = converter.office_args("soffice", tmp_path / "source.pdf", "pdf", "docx",
                                 tmp_path / "out", tmp_path / "profile")
    assert "--headless" in args
    assert any(a.startswith("-env:UserInstallation=file:") for a in args)
    assert "--infilter=writer_pdf_import" in args

    converter._write_office_profile(tmp_path / "profile")
    settings = (tmp_path / "profile" / "user" / "registrymodifications.xcu").read_text()
    assert "DisableMacrosExecution" in settings and "BlockUntrustedRefererLinks" in settings


def test_documents_report_a_missing_libreoffice(tmp_path, monkeypatch):
    monkeypatch.setattr(converter, "soffice_path", lambda: None)
    source = tmp_path / "source.docx"
    source.write_bytes(b"x")
    assert code_of(tmp_path, source, "pdf") == "libreoffice_missing"


# ---- images -----------------------------------------------------------------
@pytest.fixture
def png(tmp_path):
    """200x100, left half transparent."""
    img = Image.new("RGBA", (200, 100), (255, 0, 0, 255))
    img.paste((0, 0, 0, 0), (0, 0, 100, 100))
    path = tmp_path / "source.png"
    img.save(path)
    return path


@pytest.mark.parametrize("target", converter.IMAGE_OUT)
def test_image_to_every_format(tmp_path, png, target):
    out = run_convert(tmp_path, png, target)
    assert out.name == f"result.{target}" and out.stat().st_size > 0
    if target == "pdf":
        assert out.read_bytes()[:4] == b"%PDF"
    else:
        with Image.open(out) as img:
            assert img.format == converter._ENCODERS[target]


def test_transparency_becomes_white_in_jpg(tmp_path, png):
    with Image.open(run_convert(tmp_path, png, "jpg")) as img:
        assert all(channel > 240 for channel in img.convert("RGB").getpixel((20, 50)))


def test_max_width_only_shrinks(tmp_path, png):
    with Image.open(run_convert(tmp_path, png, "png", max_width=50)) as img:
        assert img.size == (50, 25)
    with Image.open(run_convert(tmp_path, png, "webp", max_width=5000)) as img:
        assert img.size == (200, 100)


def test_heic_photo_to_jpg(tmp_path):
    source = tmp_path / "source.heic"
    Image.new("RGB", (64, 48), (10, 120, 200)).save(source, "HEIF")
    with Image.open(run_convert(tmp_path, source, "jpg")) as img:
        assert img.size == (64, 48)


def test_animated_gif_stays_animated_in_webp(tmp_path):
    frames = [Image.new("RGB", (40, 40), color) for color in ("red", "green", "blue")]
    source = tmp_path / "source.gif"
    frames[0].save(source, save_all=True, append_images=frames[1:], duration=100)
    with Image.open(run_convert(tmp_path, source, "webp")) as img:
        assert img.n_frames == 3


def test_a_text_file_renamed_png_is_invalid(tmp_path):
    source = tmp_path / "source.png"
    source.write_text("definitely not an image")
    assert code_of(tmp_path, source, "jpg") == "invalid_file"


def test_eps_disguised_as_png_never_reaches_ghostscript(tmp_path):
    source = tmp_path / "source.png"
    source.write_bytes(b"%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 10 10\nshowpage\n")
    assert code_of(tmp_path, source, "jpg") == "invalid_file"


def test_decompression_bombs_are_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MAX_IMAGE_MEGAPIXELS", 1)
    source = tmp_path / "source.png"
    Image.new("L", (1300, 1300)).save(source)
    assert code_of(tmp_path, source, "jpg") == "too_large"


# ---- audio / video (real FFmpeg) ----------------------------------------------
def make_media(path, *, seconds=2, video=True, audio=True, rate=10):
    args = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
    if video:
        args += ["-f", "lavfi", "-i", f"testsrc=size=160x120:rate={rate}:duration={seconds}"]
    if audio:
        args += ["-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}"]
    subprocess.run(args + ["-shortest", str(path)] if video and audio else args + [str(path)], check=True)
    return path


def duration_of(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                          str(path)], capture_output=True, text=True, check=True)
    return float(out.stdout)


@needs_ffmpeg
@pytest.mark.parametrize("target", ["mkv", "webm", "mov", "avi", "gif", "mp3", "wav", "flac", "m4a", "ogg", "opus", "aac"])
def test_video_to_every_format(tmp_path, target):
    source = make_media(tmp_path / "source.mp4")
    seen = []
    out = run_convert(tmp_path, source, target, resolution=360, on_progress=seen.append)
    assert out.name == f"result.{target}" and out.stat().st_size > 0
    assert duration_of(out) == pytest.approx(2, abs=0.4)
    assert seen[0]["progress"] == 0.0
    assert not (tmp_path / "job" / "work").exists()  # scratch files removed


@needs_ffmpeg
def test_wav_to_mp3_mono(tmp_path):
    source = make_media(tmp_path / "source.wav", video=False)
    out = run_convert(tmp_path, source, "mp3", audio_bitrate=128, channels=1, sample_rate=44100)
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=channels,sample_rate", "-of",
                            "csv=p=0", str(out)], capture_output=True, text=True, check=True)
    assert probe.stdout.strip() == "44100,1"


@needs_ffmpeg
def test_extracting_audio_from_a_silent_video_says_so(tmp_path):
    source = make_media(tmp_path / "source.mp4", audio=False)
    assert code_of(tmp_path, source, "mp3") == "no_audio"


@needs_ffmpeg
def test_long_gif_is_refused(tmp_path):
    source = make_media(tmp_path / "source.mp4", seconds=61, audio=False, rate=1)
    assert code_of(tmp_path, source, "gif") == "gif_too_long"


@needs_ffmpeg
@pytest.mark.parametrize("playlist", [
    "#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\n{secret}\n#EXT-X-ENDLIST\n",
    "ffconcat version 1.0\nfile '{secret}'\n",
])
def test_playlist_disguised_as_video_cannot_read_other_files(tmp_path, playlist):
    secret = make_media(tmp_path / "secret.ts")
    source = tmp_path / "source.mp4"
    source.write_text(playlist.format(secret=secret.as_posix()))
    assert code_of(tmp_path, source, "mp3") in ("invalid_file", "convert_failed")
    assert not (tmp_path / "job" / "out" / "result.mp3").exists()


def test_a_zero_timeout_means_no_time_limit(tmp_path):
    slow = [sys.executable, "-c", "import time; time.sleep(0.6)"]
    assert converter._run_process(slow, tmp_path / "log", 0, lambda: False) == 0


def test_a_time_limit_still_applies_when_set(tmp_path):
    slow = [sys.executable, "-c", "import time; time.sleep(30)"]
    with pytest.raises(ConvertError) as error:
        converter._run_process(slow, tmp_path / "log", 0.3, lambda: False)
    assert error.value.code == "timeout"


@needs_ffmpeg
def test_cancel_stops_ffmpeg(tmp_path):
    source = make_media(tmp_path / "source.mp4")
    assert code_of(tmp_path, source, "webm", should_cancel=lambda: True) == "cancelled"
