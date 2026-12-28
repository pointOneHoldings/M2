"""The HTTP side: download a file, measure it in a worker process, upload the previews."""

import hmac
import json
import logging
import os
import subprocess
import sys
import tempfile
import threading
import time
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
WORKERS = max(int(os.environ.get("CAD_READER_WORKERS") or os.cpu_count() or 1), 1)

logging.basicConfig(level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)  # It logs signed URLs.
log = logging.getLogger("cad_reader")
slots = threading.BoundedSemaphore(WORKERS)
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
async def require_secret(request: Request, call_next):
    """Runs before the body is read, so strangers learn nothing about the contract."""
    if request.url.path != "/health":
        secret = os.environ.get("CAD_READER_SECRET", "")
        given = request.headers.get("authorization", "")
        if not secret:
            log.error("CAD_READER_SECRET isn't set, so every request is refused")
        if not secret or not hmac.compare_digest(given.encode(), f"Bearer {secret}".encode()):
            return _failure_response(Failure("unauthorized"))
    return await call_next(request)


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
def health() -> dict[str, str]:
    return {"status": "ok", "readerVersion": READER_VERSION}


@app.post("/analyze")
def analyze(request: AnalyzeRequest) -> dict[str, Any]:
    started = time.monotonic()
    deadline = started + DEADLINE
    with tempfile.TemporaryDirectory(prefix="cad-") as folder:
        source, out = Path(folder, "source"), Path(folder, "out")
        out.mkdir()
        with httpx.Client(follow_redirects=False, timeout=10.0, trust_env=False) as client:
            _download(client, str(request.file.url), source, deadline)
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
    except httpx.HTTPError as error:
        raise Failure("download_failed", retryable=True) from error
    if size == 0:
        raise Failure("file_empty")


def _measure(source: Path, request: AnalyzeRequest, out: Path, deadline: float) -> dict[str, Any]:
    if not slots.acquire(timeout=max(deadline - time.monotonic(), 0)):
        raise Failure("timeout", retryable=True)
    try:
        command = [sys.executable, "-m", "cad_reader.worker"]
        arguments = [str(source), request.file.format, request.unitsOverride or "-", str(out)]
        # The worker reads untrusted files, so it doesn't get the secret.
        environment = {k: v for k, v in os.environ.items() if k != "CAD_READER_SECRET"}
        try:
            process = subprocess.run(
                command + arguments,
                cwd=Path(__file__).parent.parent,
                env=environment,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                timeout=max(deadline - time.monotonic(), 0.1),
            )
        except subprocess.TimeoutExpired as error:
            raise Failure("timeout") from error
    finally:
        slots.release()
    answer_file = out / "result.json"
    if process.returncode != 0 or not answer_file.exists():
        log.error(
            "request %r: worker ended with %d: %s",
            request.requestId,
            process.returncode,
            process.stderr[-4000:].decode(errors="replace"),
        )
        raise Failure("internal")
    answer = json.loads(answer_file.read_text())
    if "error" in answer:
        raise Failure(answer["error"]["code"], answer["error"]["message"])
    return answer["analysis"]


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
        file = out / f"part.{name}"
        if not file.exists():
            # Tubes have no 2D view on purpose. Every part should have a 3D one unless it is a
            # drawing we couldn't close into an outline.
            analysis["previews"][name] = False
            continue
        stored = False
        remaining = deadline - time.monotonic()
        if remaining > 0:
            try:
                answer = client.put(
                    str(target.url),
                    content=file.read_bytes(),
                    headers=target.headers,
                    timeout=min(remaining, 10.0),
                )
                stored = answer.is_success
            except (httpx.HTTPError, ValueError) as error:
                log.warning("request %r: %s upload: %r", request.requestId, name, error)
        analysis["previews"][name] = stored
        lost = lost or not stored
    if lost:
        analysis["warnings"].append(
            {
                "code": "preview_failed",
                "severity": "info",
                "message": "The preview isn't available, but the measurements are.",
                "at": None,
            }
        )
