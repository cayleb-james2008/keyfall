"""In-memory generation job registry with SSE progress streams and GPU semaphore."""

from __future__ import annotations

import asyncio
import json
import time
import uuid
from dataclasses import dataclass, field
from typing import AsyncIterator

gpu_semaphore = asyncio.Semaphore(1)


@dataclass
class JobState:
    job_id: str
    status: str = "queued"  # queued | running | done | error
    progress: float = 0.0
    stage: str = "Queued"
    message: str = ""
    song_id: str | None = None
    engine: str | None = None
    error: str | None = None
    created_at: float = field(default_factory=time.time)
    events: list[dict] = field(default_factory=list)
    _notify: asyncio.Event = field(default_factory=asyncio.Event)

    def push(
        self,
        stage: str,
        progress: float,
        message: str = "",
        status: str | None = None,
        song_id: str | None = None,
        engine: str | None = None,
        error: str | None = None,
    ) -> None:
        if status is not None:
            self.status = status
        if song_id is not None:
            self.song_id = song_id
        if engine is not None:
            self.engine = engine
        if error is not None:
            self.error = error
        self.stage = stage
        self.progress = round(max(0.0, min(1.0, progress)), 3)
        self.message = message
        payload = {
            "job_id": self.job_id,
            "status": self.status,
            "stage": self.stage,
            "progress": self.progress,
            "message": self.message,
            "song_id": self.song_id,
            "engine": self.engine,
            "error": self.error,
            "elapsed_s": round(time.time() - self.created_at, 1),
        }
        self.events.append(payload)
        self._notify.set()
        self._notify = asyncio.Event()


_jobs: dict[str, JobState] = {}


def create_job() -> JobState:
    job_id = uuid.uuid4().hex[:12]
    job = JobState(job_id=job_id)
    _jobs[job_id] = job
    return job


def get_job(job_id: str) -> JobState | None:
    return _jobs.get(job_id)


async def stream_job_events(job_id: str) -> AsyncIterator[str]:
    job = _jobs.get(job_id)
    if job is None:
        yield f"data: {json.dumps({'status': 'error', 'error': 'Job not found'})}\n\n"
        return

    sent = 0
    while True:
        while sent < len(job.events):
            ev = job.events[sent]
            sent += 1
            yield f"data: {json.dumps(ev)}\n\n"
            if ev.get("status") in {"done", "error"}:
                return
        ev_wait = job._notify
        try:
            await asyncio.wait_for(ev_wait.wait(), timeout=15.0)
        except asyncio.TimeoutError:
            yield ": heartbeat\n\n"
