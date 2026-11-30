"""In-memory job queue.

A job = one download (from a URL) or one conversion (of an uploaded file). Jobs
run in a small thread pool (yt-dlp, FFmpeg and LibreOffice are blocking), live
in a dict keyed by an unguessable id, and their files are deleted after
JOB_TTL_SECONDS.

Each job owns a folder: download_dir/<id>/. A conversion keeps the upload in
<id>/in/ (deleted as soon as the conversion ends) and the result in <id>/out/.

In-memory state is fine for one server process. If the site ever needs several
workers/instances, swap this module for a Redis/DB-backed store.
"""

import re
import secrets
import shutil
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

from server import config, converter, downloader
from server.converter import ConvertError
from server.downloader import DownloaderError

# Signatures of the work functions (injectable so tests don't need network/FFmpeg).
DownloadFn = Callable[..., dict]
ConvertFn = Callable[..., dict]

# An upload that has sent nothing for this long is considered abandoned. It is the
# silence that counts: a very large file on a slow line may take hours.
UPLOAD_IDLE_TIMEOUT_SECONDS = 60 * 60

# What secrets.token_urlsafe(12) produces.
_JOB_ID = re.compile(r"[A-Za-z0-9_-]{16}")


@dataclass
class Job:
    id: str
    url: str                        # source URL ("" for a conversion)
    kind: str                       # "video" | "audio" | "convert"
    options: dict
    owner: str = ""                 # client IP, for the per-IP active-jobs cap
    state: str = "queued"           # uploading | queued | downloading | processing | done | error
    progress: float = 0.0
    speed: Optional[float] = None   # bytes/s
    eta: Optional[int] = None       # seconds
    title: str = ""
    filename: str = ""
    filesize: int = 0
    error_code: str = ""
    error_meta: dict = field(default_factory=dict)
    created: float = field(default_factory=time.time)
    last_received: float = field(default_factory=time.time)   # uploads: last chunk
    finished: Optional[float] = None
    filepath: Optional[Path] = None
    cancelled: bool = False

    def public(self) -> dict:
        """What the API exposes (never the server-side path)."""
        return {
            "id": self.id,
            "state": self.state,
            "progress": self.progress,
            "speed": self.speed,
            "eta": self.eta,
            "title": self.title,
            "filename": self.filename,
            "filesize": self.filesize,
            "error": self.error_code or None,
            "error_meta": self.error_meta,
            "expires_in": self._expires_in(),
        }

    def _expires_in(self) -> Optional[int]:
        if self.finished is None:
            return None
        return max(0, int(self.finished + config.JOB_TTL_SECONDS - time.time()))


class QueueFull(Exception):
    pass


class TooManyActive(Exception):
    """This client already has the maximum number of queued/running jobs."""


_WAITING_STATES = ("uploading", "queued")
_ACTIVE_STATES = ("uploading", "queued", "downloading", "processing")


class JobManager:
    def __init__(
        self,
        download_dir: Path = config.DOWNLOAD_DIR,
        max_workers: int = config.MAX_CONCURRENT_JOBS,
        max_queued: int = config.MAX_QUEUED_JOBS,
        download_fn: DownloadFn = downloader.download,
        convert_fn: ConvertFn = converter.convert,
    ):
        self.download_dir = download_dir
        self.max_queued = max_queued
        self._download_fn = download_fn
        self._convert_fn = convert_fn
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()
        self._pool = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="job")
        self._stop = threading.Event()
        self.download_dir.mkdir(parents=True, exist_ok=True)

    # ---- public API --------------------------------------------------
    def submit(self, url: str, kind: str, options: dict, owner: str = "") -> Job:
        """Queue a download."""
        job = self._register(Job(id=self._new_id(), url=url, kind=kind, options=options, owner=owner))

        def work(on_progress, should_cancel):
            return self._download_fn(
                job.url, job.kind, self.job_dir(job),
                on_progress=on_progress, should_cancel=should_cancel, **job.options,
            )

        self._pool.submit(self._run, job, work, "downloading")
        return job

    def reserve_upload(self, owner: str = "") -> Job:
        """Take a slot *before* receiving a file, so limits apply to the upload too."""
        job = self._register(
            Job(id=self._new_id(), url="", kind="convert", options={}, owner=owner, state="uploading")
        )
        (self.job_dir(job) / "in").mkdir(parents=True, exist_ok=True)
        return job

    def start_conversion(self, job: Job, source: Path, target: str, options: dict) -> None:
        """Queue the conversion of an uploaded file."""
        job.options = options
        job.state = "queued"

        def work(on_progress, should_cancel):
            try:
                return self._convert_fn(
                    source, target, self.job_dir(job) / "out",
                    on_progress=on_progress, should_cancel=should_cancel, **job.options,
                )
            finally:
                # The visitor's file is no longer needed once we are done with it.
                shutil.rmtree(source.parent, ignore_errors=True)

        self._pool.submit(self._run, job, work, "processing")

    def abort(self, job: Job, code: str) -> None:
        """Fail a job from outside a worker (e.g. the upload was interrupted)."""
        self._fail(job, code)

    def get(self, job_id: str) -> Optional[Job]:
        with self._lock:
            return self._jobs.get(job_id)

    def cancel(self, job_id: str) -> bool:
        job = self.get(job_id)
        if not job or job.state in ("done", "error"):
            return False
        job.cancelled = True
        return True

    def job_dir(self, job: Job) -> Path:
        return self.download_dir / job.id

    def start_cleanup(self, interval: int = 60) -> None:
        threading.Thread(target=self._cleanup_loop, args=(interval,), daemon=True).start()

    def shutdown(self) -> None:
        self._stop.set()
        self._pool.shutdown(wait=False, cancel_futures=True)

    # ---- internals ---------------------------------------------------
    @staticmethod
    def _new_id() -> str:
        return secrets.token_urlsafe(12)

    def _register(self, job: Job) -> Job:
        with self._lock:
            waiting = sum(1 for j in self._jobs.values() if j.state in _WAITING_STATES)
            if waiting >= self.max_queued:
                raise QueueFull()
            cap = config.MAX_ACTIVE_PER_IP
            if cap > 0 and job.owner:
                active = sum(
                    1 for j in self._jobs.values() if j.owner == job.owner and j.state in _ACTIVE_STATES
                )
                if active >= cap:
                    raise TooManyActive()
            self._jobs[job.id] = job
        return job

    def _on_progress(self, job: Job, data: dict) -> None:
        job.state = data.get("state", job.state)
        job.progress = data.get("progress", job.progress)
        job.speed = data.get("speed")
        job.eta = data.get("eta")

    def _run(self, job: Job, work: Callable, running_state: str) -> None:
        if job.cancelled:
            self._fail(job, "cancelled")
            return
        job.state = running_state
        try:
            result = work(lambda d: self._on_progress(job, d), lambda: job.cancelled)
        except (DownloaderError, ConvertError) as exc:
            self._fail(job, exc.code, getattr(exc, "meta", None))
            return
        except Exception:  # noqa: BLE001 - never let a worker thread die silently
            self._fail(job, "internal_error")
            return

        path = Path(result["filepath"])
        job.filepath = path
        job.filename = path.name
        job.filesize = path.stat().st_size
        job.title = result.get("title", path.stem)
        job.progress = 100.0
        job.speed = job.eta = None
        job.finished = time.time()
        job.state = "done"

    def _fail(self, job: Job, code: str, meta: Optional[dict] = None) -> None:
        job.error_meta = meta or {}
        job.error_code = code
        job.state = "error"
        job.speed = job.eta = None
        job.finished = time.time()
        shutil.rmtree(self.job_dir(job), ignore_errors=True)

    def _cleanup_loop(self, interval: int) -> None:
        while not self._stop.wait(interval):
            self.cleanup()

    def cleanup(self) -> int:
        """Delete expired jobs and their files. Returns how many were removed."""
        now = time.time()
        with self._lock:
            stale = [
                j for j in self._jobs.values()
                if j.state == "uploading" and now - j.last_received > UPLOAD_IDLE_TIMEOUT_SECONDS
            ]
        for job in stale:
            self._fail(job, "upload_interrupted")
        with self._lock:
            expired = [
                j for j in self._jobs.values()
                if j.finished is not None and now - j.finished > config.JOB_TTL_SECONDS
            ]
            for job in expired:
                del self._jobs[job.id]
        for job in expired:
            shutil.rmtree(self.job_dir(job), ignore_errors=True)
        self._remove_orphans(now)
        return len(expired)

    def _remove_orphans(self, now: float) -> None:
        """Delete old job folders that no job refers to (a restart forgets jobs,
        but not their files). Only folders named like a job id are touched."""
        with self._lock:
            known = set(self._jobs)
        for folder in self.download_dir.iterdir():
            if (
                _JOB_ID.fullmatch(folder.name)
                and folder.name not in known
                and folder.is_dir()
                and now - folder.stat().st_mtime > config.JOB_TTL_SECONDS
            ):
                shutil.rmtree(folder, ignore_errors=True)
