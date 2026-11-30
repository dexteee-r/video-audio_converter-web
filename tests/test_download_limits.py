"""A refused or failed stream must never turn into a "successful" partial file.

Regression: a 1060 MB video with a 1024 MB limit was delivered as its 42 MB
audio track (`.f140.m4a`), because yt-dlp drops an oversized stream silently.
"""

import os
import time

import pytest
from conftest import wait_for

from server import config, downloader
from server.downloader import DownloaderError

MB = 1024 * 1024


def video_info(video_mb=None, audio_mb=None, duration=100):
    def stream(format_id, size):
        return {"format_id": format_id, **({"filesize": size * MB} if size else {})}

    return {"title": "Long live", "duration": duration,
            "requested_formats": [stream("399", video_mb), stream("140", audio_mb)]}


@pytest.fixture
def fake_ytdlp(monkeypatch):
    """Replace yt-dlp. `scenario["download"]` plays what happens on disk."""
    scenario = {"info": video_info(10, 1), "download": None, "downloaded": False,
                "default_limit": config.MAX_FILESIZE_MB}

    class FakeYDL:
        def __init__(self, opts):
            self.opts = scenario["opts"] = opts

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def extract_info(self, url, download=False):
            return scenario["info"]

        def process_ie_result(self, info, download=True):
            scenario["downloaded"] = True
            out = __import__("pathlib").Path(self.opts["outtmpl"]).parent
            return scenario["download"](out, self.opts["logger"], info)

    monkeypatch.setattr(downloader.yt_dlp, "YoutubeDL", FakeYDL)
    monkeypatch.setattr(downloader, "ffmpeg_available", lambda: True)
    monkeypatch.setattr(config, "MAX_FILESIZE_MB", 1024)
    return scenario


def run(tmp_path, **options):
    return downloader.download("https://example.com/v", "video", tmp_path / "job", **options)


def audio_only_leftovers(out, logger, info):
    """What yt-dlp leaves when the video stream is refused for its size."""
    logger.debug("[download] File is larger than max-filesize (1111000000 bytes > 1073741824 bytes). Aborting.")
    (out / "Long live.f399.mp4.part").write_bytes(b"partial video")
    (out / "Long live.f140.m4a").write_bytes(b"audio")
    (out / "Long live.webp").write_bytes(b"thumb")
    return {**info, "requested_downloads": [{"filepath": str(out / "Long live.mp4")}]}


def test_oversized_download_is_refused_before_it_starts(tmp_path, fake_ytdlp):
    fake_ytdlp["info"] = video_info(1060, 42)
    with pytest.raises(DownloaderError) as error:
        run(tmp_path)
    assert error.value.code == "download_too_large"
    assert error.value.meta == {"size_mb": 1102, "limit_mb": 1024}
    assert fake_ytdlp["downloaded"] is False  # no gigabyte wasted


def test_streams_are_added_up(tmp_path, fake_ytdlp):
    fake_ytdlp["info"] = video_info(1000, 100)  # each fits, the total does not
    with pytest.raises(DownloaderError):
        run(tmp_path)


def test_unknown_size_never_delivers_the_audio_alone(tmp_path, fake_ytdlp):
    fake_ytdlp["info"] = video_info(None, None)  # sizes not announced
    fake_ytdlp["download"] = audio_only_leftovers
    with pytest.raises(DownloaderError) as error:
        run(tmp_path, thumbnail=True)
    assert error.value.code == "download_too_large"
    assert error.value.meta == {"limit_mb": 1024}
    assert not list((tmp_path / "job").glob("*.zip"))


def test_a_missing_merged_file_is_an_error_not_a_guess(tmp_path, fake_ytdlp):
    def merge_failed(out, logger, info):
        (out / "Long live.f140.m4a").write_bytes(b"audio")
        return {**info, "requested_downloads": [{"filepath": str(out / "Long live.mp4")}]}

    fake_ytdlp["download"] = merge_failed
    with pytest.raises(DownloaderError) as error:
        run(tmp_path)
    assert error.value.code == "no_output"


def test_a_complete_download_is_delivered(tmp_path, fake_ytdlp):
    def merged(out, logger, info):
        (out / "Long live.mp4").write_bytes(b"video+audio")
        return {**info, "requested_downloads": [{"filepath": str(out / "Long live.mp4")}]}

    fake_ytdlp["download"] = merged
    assert run(tmp_path)["filepath"].name == "Long live.mp4"


def test_an_excerpt_is_judged_on_its_own_size(tmp_path, fake_ytdlp):
    fake_ytdlp["info"] = video_info(4000, 100, duration=1000)

    def excerpt(out, logger, info):
        (out / "Long live.mp4").write_bytes(b"cut")
        return {**info, "requested_downloads": [{"filepath": str(out / "Long live.mp4")}]}

    fake_ytdlp["download"] = excerpt
    assert run(tmp_path, clip_start=10, clip_end=110)["filepath"].exists()  # 10% of 4.1 GB
    with pytest.raises(DownloaderError):
        run(tmp_path, clip_start=0, clip_end=900)


def test_huge_downloads_are_accepted_by_default(tmp_path, fake_ytdlp, monkeypatch):
    monkeypatch.setattr(config, "MAX_FILESIZE_MB", fake_ytdlp["default_limit"])
    fake_ytdlp["info"] = video_info(20000, 500, duration=10 * 3600)  # 20 GB, 10 hours

    def merged(out, logger, info):
        (out / "Long live.mp4").write_bytes(b"video+audio")
        return {**info, "requested_downloads": [{"filepath": str(out / "Long live.mp4")}]}

    fake_ytdlp["download"] = merged
    assert run(tmp_path)["filepath"].name == "Long live.mp4"
    assert "max_filesize" not in fake_ytdlp["opts"]


def test_the_visitor_gets_the_figures(client):
    def too_big(*_args, **_kwargs):
        raise DownloaderError("download_too_large", meta={"size_mb": 1102, "limit_mb": 1024})

    client.app.state.jobs._download_fn = too_big
    r = client.post("/api/jobs", json={"url": "https://example.com/v", "kind": "video"})
    job = wait_for(client, r.json()["id"], state="error")
    assert job["error"] == "download_too_large"
    assert job["error_meta"] == {"size_mb": 1102, "limit_mb": 1024}


def test_old_folders_forgotten_after_a_restart_are_removed(client):
    manager = client.app.state.jobs
    old = manager.download_dir / "AbCdEfGh12345678"
    recent = manager.download_dir / "ZyXwVuTs87654321"
    unrelated = manager.download_dir / "my-photos"
    for folder in (old, recent, unrelated):
        folder.mkdir()
        (folder / "file.bin").write_bytes(b"x")
    long_ago = time.time() - config.JOB_TTL_SECONDS - 60
    for folder in (old, unrelated):
        os.utime(folder, (long_ago, long_ago))

    manager.cleanup()

    assert not old.exists()
    assert recent.exists()      # may still belong to someone
    assert unrelated.exists()   # not a job folder: never touched
