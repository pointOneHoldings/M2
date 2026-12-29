import json
import struct
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from fastapi.testclient import TestClient

from cad_reader import app as service

from .conftest import without_markers
from .parts import rect_tube, strip, write_step

SECRET = {"authorization": "Bearer test-secret"}


@pytest.fixture
def store():
    """Stands in for the store's signed URLs."""
    files: dict[str, bytes] = {}
    received: dict[str, tuple[bytes, str]] = {}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/moved":
                self.send_response(302)
                self.send_header("location", "/part")
                self.end_headers()
                return
            body = files.get(self.path)
            self.send_response(200 if body is not None else 404)
            self.send_header("content-length", str(len(body or b"")))
            self.end_headers()
            self.wfile.write(body or b"")

        def do_PUT(self):
            body = self.rfile.read(int(self.headers["content-length"]))
            refused = self.path == "/refused"
            if not refused:
                received[self.path] = (body, self.headers["x-token"])
            self.send_response(403 if refused else 200)
            self.send_header("content-length", "0")
            self.end_headers()

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    server.files, server.received = files, received
    server.base = f"http://127.0.0.1:{server.server_port}"
    yield server
    server.shutdown()


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("CAD_READER_SECRET", "test-secret")
    return TestClient(service.app, raise_server_exceptions=False)


def request(store, kind="step", path="/part", glb="/glb", svg="/svg"):
    def target(where):
        return {"url": store.base + where, "headers": {"x-token": "abc"}}

    return {
        "contractVersion": 1,
        "requestId": "r1",
        "file": {
            "url": store.base + path,
            "name": "../../part",
            "format": kind,
            "sizeBytes": 10,
        },
        "unitsOverride": None,
        "previews": {"glb": target(glb), "svg": target(svg)},
    }


def bracket(tmp_path):
    shape = strip([2.75, (90, 0.125), 1.75], 4, 0.125)
    return write_step(shape, tmp_path / "in.step").read_bytes()


def test_measures_and_stores_previews(client, store, tmp_path, check_response, example):
    store.files["/part"] = bracket(tmp_path)
    answer = client.post("/analyze", json=request(store), headers=SECRET)
    assert answer.status_code == 200
    body = check_response(answer.json())
    assert without_markers(body["analysis"]) == example("response.bent-step.json")["analysis"]

    glb, token = store.received["/glb"]
    assert token == "abc"
    magic, version, length = struct.unpack("<4sII", glb[:12])
    assert (magic, version, length) == (b"glTF", 2, len(glb))
    header = json.loads(glb[20 : 20 + struct.unpack("<I", glb[12:16])[0]])
    box = header["accessors"][0]
    # On the ground, centered, with the short flange pointing up.
    assert box["min"][2] == pytest.approx(0, abs=1e-3)
    assert box["max"][2] == pytest.approx(2, abs=1e-3)
    for axis in (0, 1):
        assert box["min"][axis] == pytest.approx(-box["max"][axis], abs=1e-3)
    svg = store.received["/svg"][0].decode()
    assert 'class="bend"' in svg and "<script" not in svg


def test_tube_has_no_svg(client, store, tmp_path, check_response):
    store.files["/part"] = write_step(rect_tube(2, 2, 24, 0.125), tmp_path / "in").read_bytes()
    body = client.post("/analyze", json=request(store), headers=SECRET).json()
    previews = check_response(body)["analysis"]["previews"]
    assert (previews["glb"], previews["svg"]) == (True, False)
    assert body["analysis"]["warnings"] == []


def test_lost_preview_keeps_the_measurements(client, store, tmp_path, check_response):
    store.files["/part"] = bracket(tmp_path)
    body = client.post("/analyze", json=request(store, glb="/refused"), headers=SECRET).json()
    analysis = check_response(body)["analysis"]
    assert analysis["kind"] == "bent"
    assert (analysis["previews"]["glb"], analysis["previews"]["svg"]) == (False, True)
    assert [w["code"] for w in analysis["warnings"]] == ["preview_failed"]


@pytest.mark.parametrize("headers", [{}, {"authorization": "Bearer nope"}])
def test_needs_the_secret(client, store, headers, check_response):
    for body in (request(store), {"nonsense": True}):
        answer = client.post("/analyze", json=body, headers=headers)
        assert answer.status_code == 401
        assert check_response(answer.json())["error"]["code"] == "unauthorized"


def test_refuses_everything_without_a_configured_secret(client, store, monkeypatch):
    monkeypatch.delenv("CAD_READER_SECRET")
    answer = client.post("/analyze", json=request(store), headers={"authorization": "Bearer "})
    assert answer.status_code == 401


def test_health_needs_no_secret(client):
    assert client.get("/health").json()["status"] == "ok"


def failure(client, body, check_response):
    answer = client.post("/analyze", json=body, headers=SECRET)
    return answer.status_code, check_response(answer.json())["error"]["code"]


def test_errors(client, store, monkeypatch, check_response):
    store.files.update({"/part": b"not cad", "/empty": b""})

    def outcome(**changes):
        return failure(client, request(store, **changes), check_response)

    assert outcome() == (422, "file_unreadable")
    assert outcome(kind="dxf") == (422, "file_unreadable")
    assert outcome(path="/empty") == (422, "file_empty")
    assert outcome(path="/missing") == (502, "download_failed")
    assert outcome(path="/moved") == (502, "download_failed")
    monkeypatch.setattr(service, "MAX_BYTES", 3)
    assert outcome() == (422, "file_too_large")
    assert failure(client, {"contractVersion": 1}, check_response) == (400, "invalid_request")


def test_slow_file_times_out(client, store, tmp_path, monkeypatch, check_response):
    store.files["/part"] = bracket(tmp_path)
    monkeypatch.setattr(service, "DEADLINE", service.UPLOAD_RESERVE + 0.05)
    started = time.monotonic()
    answer = client.post("/analyze", json=request(store), headers=SECRET)
    assert answer.status_code == 504
    error = check_response(answer.json())["error"]
    # It got almost no time, so the store should try again.
    assert (error["code"], error["retryable"]) == ("timeout", True)
    assert time.monotonic() - started < 5


def test_long_signed_urls_arrive_unchanged(client, store, tmp_path):
    query = "?token=" + "a%2Fb" * 1000
    store.files["/part" + query] = bracket(tmp_path)
    answer = client.post("/analyze", json=request(store, path="/part" + query), headers=SECRET)
    assert answer.status_code == 200


def test_slow_preview_keeps_the_measurements(client, store, tmp_path, monkeypatch, check_response):
    store.files["/part"] = bracket(tmp_path)
    worker = tmp_path / "slow.py"
    worker.write_text(
        "import runpy, time\n"
        "from cad_reader.solid import Solid\n"
        "Solid.preview = lambda *_: time.sleep(60)\n"
        "runpy.run_module('cad_reader.worker', run_name='__main__')\n"
    )
    real = service.subprocess.Popen

    def popen(command, **options):
        options["env"] = {**options["env"], "PYTHONPATH": str(options["cwd"])}
        return real([command[0], str(worker), *command[3:]], **options)

    monkeypatch.setattr(service.subprocess, "Popen", popen)
    monkeypatch.setattr(service, "PREVIEW_TIME", 0.2)
    body = client.post("/analyze", json=request(store), headers=SECRET).json()
    analysis = check_response(body)["analysis"]
    assert analysis["kind"] == "bent"
    assert (analysis["previews"]["glb"], analysis["previews"]["svg"]) == (False, True)
    assert [w["code"] for w in analysis["warnings"]] == ["preview_failed"]


def test_too_many_requests_are_told_to_retry(client, store, monkeypatch, check_response):
    monkeypatch.setattr(service, "places", threading.BoundedSemaphore(1))
    service.places.acquire()
    answer = client.post("/analyze", json=request(store), headers=SECRET)
    assert answer.status_code == 504
    assert check_response(answer.json())["error"]["retryable"]
    assert client.get("/health").status_code == 200
