"""The HTTP side: download a file, measure it in a worker process, upload the previews."""

import contextlib
import hmac
import json
import logging
import os
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from . import READER_VERSION
from .models import CONTRACT_VERSION, AnalyzeRequest, UploadTarget

MAX_BYTES = 50 * 1024 * 1024
DEADLINE = 50.0  # seconds: the store gives up at 60
UPLOAD_RESERVE = 8.0  # seconds kept back for sending previews
PREVIEW_TIME = 10.0  # seconds a finished measurement waits for its 3D preview
FAIR_TIME = 20.0  # seconds after which a file, not the queue, is what takes too long
# Each worker can use 4 GB, and a container doesn't always say how much of its host it may use.
WORKERS = max(int(os.environ.get("CAD_READER_WORKERS") or 2), 1)
MAX_WAITING = 30  # requests held at once. FastAPI has 40 threads for them.
BUSY = "The CAD reader is busy. Try again in a minute."

logging.basicConfig(level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)  # It logs signed URLs.
log = logging.getLogger("cad_reader")
slots = threading.BoundedSemaphore(WORKERS)
places = threading.BoundedSemaphore(MAX_WAITING)
app = FastAPI(title="CAD reader", version=READER_VERSION, docs_url=None, redoc_url=None)

MESSAGES = {
    "invalid_request": "The request doesn't match the CAD reader contract.",
    "unauthorized": "The CAD reader secret is missing or wrong.",
    "download_failed": "The file couldn't be downloaded.",
    "file_too_large": "This file is larger than 50 MB.",
    "file_empty": "This file is empty.",
    "timeout": "This file took too long to measure.",
    "internal": "Something went wrong while measuring this file.",
}
STATUS = {
    "invalid_request": 400,
    "unauthorized": 401,
    "file_too_large": 422,
    "file_unreadable": 422,
    "file_empty": 422,
    "download_failed": 502,
    "timeout": 504,
    "internal": 500,
}


class Failure(Exception):
    def __init__(self, code: str, message: str | None = None, retryable: bool = False):
        super().__init__(code)
        self.code, self.retryable = code, retryable
        self.message = message or MESSAGES[code]


def _failure_response(failure: Failure) -> JSONResponse:
    return JSONResponse(
        {
            "contractVersion": CONTRACT_VERSION,
            "readerVersion": READER_VERSION,
            "status": "error",
            "error": {
                "code": failure.code,
                "message": failure.message,
                "retryable": failure.retryable,
            },
        },
        STATUS[failure.code],
    )


@app.middleware("http")
async def admit(request: Request, call_next):
    """Runs before the body is read, so strangers learn nothing about the contract."""
    if request.url.path != "/health":
        secret = os.environ.get("CAD_READER_SECRET", "")
        given = request.headers.get("authorization", "")
        if not secret:
            log.error("CAD_READER_SECRET isn't set, so every request is refused")
        if not secret or not hmac.compare_digest(given.encode(), f"Bearer {secret}".encode()):
            return _failure_response(Failure("unauthorized"))
    # The store stops waiting 60 seconds after it asked, however long the queue is here.
    request.state.arrived = time.monotonic()
    if request.url.path != "/analyze":
        return await call_next(request)
    if not places.acquire(blocking=False):
        return _failure_response(Failure("timeout", BUSY, retryable=True))
    try:
        return await call_next(request)
    finally:
        places.release()


@app.exception_handler(RequestValidationError)
async def invalid_request(_: Request, error: RequestValidationError) -> JSONResponse:
    fields = sorted({".".join(map(str, e["loc"][1:])) or "body" for e in error.errors()})
    return _failure_response(
        Failure("invalid_request", f"{MESSAGES['invalid_request']} Check: {', '.join(fields)}.")
    )


@app.exception_handler(Failure)
async def failed(_: Request, failure: Failure) -> JSONResponse:
    return _failure_response(failure)


@app.exception_handler(Exception)
async def crashed(_: Request, error: Exception) -> JSONResponse:
    return _failure_response(Failure("internal", retryable=True))


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "readerVersion": READER_VERSION}


@app.post("/analyze")
def analyze(request: AnalyzeRequest, http: Request) -> dict[str, Any]:
    started = http.state.arrived
    deadline = started + DEADLINE
    with tempfile.TemporaryDirectory(prefix="cad-") as folder:
        source, out = Path(folder, "source"), Path(folder, "out")
        out.mkdir()
        with httpx.Client(follow_redirects=False, timeout=10.0, trust_env=False) as client:
            _download(client, request.file.url, source, deadline)
            analysis = _measure(source, request, out, deadline - UPLOAD_RESERVE)
            _upload_previews(client, request, out, analysis, deadline)
    duration = round((time.monotonic() - started) * 1000)
    log.info("request %r: %s in %d ms", request.requestId, analysis["kind"], duration)
    return {
        "contractVersion": CONTRACT_VERSION,
        "readerVersion": READER_VERSION,
        "status": "ok",
        "durationMs": duration,
        "analysis": analysis,
    }


def _download(client: httpx.Client, url: str, target: Path, deadline: float) -> None:
    size = 0
    try:
        with client.stream("GET", url) as response, target.open("wb") as file:
            if response.status_code != 200:
                raise Failure("download_failed", retryable=response.status_code >= 500)
            for chunk in response.iter_bytes():
                size += len(chunk)
                if size > MAX_BYTES:
                    raise Failure("file_too_large")
                if time.monotonic() > deadline - UPLOAD_RESERVE:
                    raise Failure("timeout", retryable=True)
                file.write(chunk)
    except (httpx.HTTPError, httpx.InvalidURL) as error:
        raise Failure("download_failed", retryable=True) from error
    if size == 0:
        raise Failure("file_empty")


def _measure(source: Path, request: AnalyzeRequest, out: Path, deadline: float) -> dict[str, Any]:
    if not slots.acquire(timeout=max(deadline - time.monotonic(), 0)):
        raise Failure("timeout", retryable=True)
    try:
        return _run_worker(source, request, out, deadline)
    finally:
        slots.release()


def _run_worker(
    source: Path, request: AnalyzeRequest, out: Path, deadline: float
) -> dict[str, Any]:
    answer_file, log_file = out / "result.json", out / "log.txt"
    command = [sys.executable, "-m", "cad_reader.worker"]
    arguments = [str(source), request.file.format, request.unitsOverride or "-", str(out)]
    # The worker reads untrusted files, so it doesn't get the secret.
    environment = {k: v for k, v in os.environ.items() if k != "CAD_READER_SECRET"}
    started = time.monotonic()
    with log_file.open("wb") as errors:
        process = subprocess.Popen(
            command + arguments,
            cwd=Path(__file__).parent.parent,
            env=environment,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=errors,
        )
        try:
            while process.poll() is None and time.monotonic() < deadline:
                if answer_file.exists():
                    # Measured. Give the 3D preview a little longer, but don't hold up the price.
                    deadline = min(deadline, time.monotonic() + PREVIEW_TIME)
                    with contextlib.suppress(subprocess.TimeoutExpired):
                        process.wait(max(deadline - time.monotonic(), 0))
                    break
                time.sleep(0.02)
        finally:
            finished = process.poll() is not None
            process.kill()
            process.wait()

    if process.returncode != 0:
        end = log_file.read_bytes()[-4000:].decode(errors="replace")
        log.error(
            "request %r: worker ended with %s: %s", request.requestId, process.returncode, end
        )
    if answer_file.exists():
        answer = json.loads(answer_file.read_text())
        if "error" in answer:
            raise Failure(answer["error"]["code"], answer["error"]["message"])
        return answer["analysis"]
    if finished:
        raise Failure("internal")
    # A worker that got little time because others were ahead of it deserves another try.
    raise Failure("timeout", retryable=time.monotonic() - started < FAIR_TIME)


def _until(deadline: float, content: bytes) -> Iterator[bytes]:
    """The content in pieces, giving up at the deadline. httpx only limits each single step."""
    for start in range(0, len(content), 65536):
        if time.monotonic() > deadline:
            raise httpx.WriteTimeout("The preview upload ran out of time")
        yield content[start : start + 65536]


def _upload_previews(
    client: httpx.Client,
    request: AnalyzeRequest,
    out: Path,
    analysis: dict[str, Any],
    deadline: float,
) -> None:
    """A lost preview isn't worth losing the measurements, so failures only leave a note."""
    targets: dict[str, UploadTarget] = {"glb": request.previews.glb, "svg": request.previews.svg}
    lost = False
    for name, target in targets.items():
        if not analysis["previews"][name]:
            continue  # There isn't one for this part, such as a 2D view of a tube.
        file, stored = out / f"part.{name}", False
        remaining = deadline - time.monotonic()
        if file.exists() and remaining > 0:
            try:
                content = file.read_bytes()
                answer = client.put(
                    target.url,
                    content=_until(deadline, content),
                    headers={**target.headers, "content-length": str(len(content))},
                    timeout=min(remaining, 5.0),
                )
                stored = answer.is_success
            except (httpx.HTTPError, httpx.InvalidURL, ValueError) as error:
                log.warning("request %r: %s upload: %r", request.requestId, name, error)
        analysis["previews"][name] = stored
        lost = lost or not stored
    if not analysis["previews"]["svg"]:
        analysis["previews"]["svgViewBox"] = None
    if lost:
        analysis["warnings"].append(
            {
                "code": "preview_failed",
                "severity": "info",
                "message": "The preview isn't available, but the measurements are.",
                "at": None,
            }
        )
