import threading

import pytest
from conftest import wait_for

from server import converter
from server.security import split_upload_name


def upload(client, name="photo.png", target="jpg", body=b"x" * 100, **params):
    return client.post("/api/convert", params={"name": name, "target": target, **params}, content=body,
                       headers={"Content-Type": "application/octet-stream"})


def code(response):
    return response.json()["detail"]["code"]


def test_upload_convert_download(client):
    r = upload(client, name="Mes vacances.png", body=b"pixels")
    assert r.status_code == 202
    job = wait_for(client, r.json()["id"])
    assert job["filename"] == "Mes vacances.jpg"

    f = client.get(f"/api/jobs/{job['id']}/file")
    assert f.content == b"pixels"
    assert "attachment" in f.headers["content-disposition"]
    # The upload itself is deleted once converted.
    assert not (client.app.state.jobs.download_dir / job["id"] / "in").exists()


def test_options_reach_the_converter(client):
    seen = {}

    def spy(source, target, out_dir, *, on_progress=None, should_cancel=None, **options):
        seen.update(options, source=source.name, target=target)
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "o.mp4").write_bytes(b"x")
        return {"filepath": out_dir / "o.mp4", "title": "o"}

    client.app.state.jobs._convert_fn = spy
    r = upload(client, "clip.MOV", "MP4", quality="small", resolution=720, audio_bitrate=128)
    wait_for(client, r.json()["id"])
    assert seen["source"] == "source.mov" and seen["target"] == "mp4"
    assert (seen["stem"], seen["quality"], seen["resolution"], seen["audio_bitrate"]) == ("clip", "small", 720, 128)


@pytest.mark.parametrize("name,target", [("virus.exe", "mp4"), ("noext", "jpg"), ("a.png", "mp3"), ("page.html", "pdf")])
def test_unsupported_formats(client, name, target):
    r = upload(client, name, target)
    assert r.status_code == 422 and code(r) == "unsupported_format"


@pytest.mark.parametrize("params", [{"resolution": 999}, {"audio_bitrate": 1}, {"sample_rate": 7},
                                    {"channels": 9}, {"quality": "ultra"}, {"image_quality": 500}])
def test_invalid_options(client, params):
    r = upload(client, **params)
    assert r.status_code == 400 and code(r) == "invalid_option"


def test_empty_and_oversized_files(client, monkeypatch):
    from server import config

    assert code(upload(client, body=b"")) == "empty_file"
    monkeypatch.setattr(config, "MAX_UPLOAD_MB", 1)
    r = upload(client, body=b"x" * (1024 * 1024 + 1))
    assert r.status_code == 413 and code(r) == "file_too_large"
    assert client.app.state.jobs._jobs == {}  # nothing was reserved or written


def test_documents_need_libreoffice(client, monkeypatch):
    monkeypatch.setattr(converter, "soffice_path", lambda: None)
    r = upload(client, "cv.docx", "pdf")
    assert r.status_code == 503 and code(r) == "libreoffice_missing"
    assert client.get("/api/health").json()["convert"]["documents"] is False


def test_conversions_share_the_job_rate_limit(client, monkeypatch):
    from server import config

    monkeypatch.setattr(config, "RATE_JOBS_PER_HOUR", 1)
    assert upload(client).status_code == 202
    r = upload(client)
    assert r.status_code == 429 and code(r) == "rate_limited"


def test_active_cap_applies_before_the_upload_is_read(client, monkeypatch):
    from server import config

    monkeypatch.setattr(config, "MAX_ACTIVE_PER_IP", 1)
    release = threading.Event()

    def blocking(source, target, out_dir, **_):
        release.wait(5)
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "o.jpg").write_bytes(b"x")
        return {"filepath": out_dir / "o.jpg", "title": "o"}

    client.app.state.jobs._convert_fn = blocking
    first = upload(client)
    r = upload(client)
    assert r.status_code == 429 and code(r) == "too_many_active"
    release.set()
    wait_for(client, first.json()["id"])


def test_engine_errors_reach_the_visitor(client):
    def broken(*_args, **_kwargs):
        raise converter.ConvertError("invalid_file")

    client.app.state.jobs._convert_fn = broken
    job = wait_for(client, upload(client).json()["id"], state="error")
    assert job["error"] == "invalid_file"
    assert not (client.app.state.jobs.download_dir / job["id"]).exists()


def test_abandoned_uploads_are_cleaned_up(client):
    manager = client.app.state.jobs
    job = manager.reserve_upload(owner="1.2.3.4")
    job.created -= 2 * 60 * 60
    job.last_received -= 2 * 60 * 60
    manager.cleanup()
    assert job.error_code == "upload_interrupted"
    assert not manager.job_dir(job).exists()


def test_a_long_upload_that_is_still_receiving_is_kept(client):
    manager = client.app.state.jobs
    job = manager.reserve_upload(owner="1.2.3.4")
    job.created -= 5 * 60 * 60      # started hours ago (big file, slow line)...
    manager.cleanup()               # ...but data arrived just now
    assert job.state == "uploading"
    assert manager.job_dir(job).exists()


def test_health_lists_conversions(client):
    data = client.get("/api/health").json()["convert"]
    assert data["max_upload_mb"] == 0       # no size limit by default
    assert "pdf" in data["formats"]["docx"]["targets"]["document"]
    assert data["formats"]["mov"]["category"] == "video"


@pytest.mark.parametrize("name,expected", [
    ("photo.JPG", ("photo", "jpg")),
    ("../../etc/passwd.png", ("passwd", "png")),
    ("C:\\Users\\x\\clip.mp4", ("clip", "mp4")),
    ('a<b>:"c|?*.mp3', ("a_b___c___", "mp3")),
    ("-rf.wav", ("rf", "wav")),
    ("CON.png", ("_CON", "png")),
    (".png", ("fichier", "png")),
    ("noextension", ("", "")),
    ("bad.ext!", ("", "")),
    ("", ("", "")),
])
def test_split_upload_name(name, expected):
    assert split_upload_name(name) == expected


def test_long_names_are_truncated():
    stem, ext = split_upload_name("a" * 500 + ".png")
    assert len(stem) == 120 and ext == "png"
