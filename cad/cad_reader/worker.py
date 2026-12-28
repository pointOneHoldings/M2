"""Measures one file in its own process: python -m cad_reader.worker FILE FORMAT UNITS OUT_DIR

OpenCascade is native code. A hostile or broken file can crash it, hang it or fill the memory, and
a separate process keeps that away from the server.
"""

import json
import logging
import resource
import sys
from pathlib import Path

from .result import Unreadable

MEMORY_LIMIT = 4 * 1024**3


def main(source: Path, file_format: str, units: str, out: Path) -> None:
    logging.basicConfig(level=logging.INFO, stream=sys.stderr)
    try:
        resource.setrlimit(resource.RLIMIT_AS, (MEMORY_LIMIT, MEMORY_LIMIT))
    except (ValueError, OSError):  # macOS doesn't support this limit.
        pass
    if file_format == "dxf":
        from .dxf import read
    else:
        from .step import read
    try:
        analysis = read(source, None if units == "-" else units)
    except Unreadable as error:
        answer = {"error": {"code": error.code, "message": error.message}}
        _save(out / "result.json", json.dumps(answer).encode())
        return
    if analysis.svg:
        _save(out / "part.svg", analysis.svg.encode())
    # OpenCascade prints to stdout, so the answer goes in a file.
    answer = json.dumps({"analysis": analysis.to_contract()}, allow_nan=False)
    _save(out / "result.json", answer.encode())
    # From here on the measurements are safe, even if the 3D preview is too much.
    if analysis.build_glb:
        _save(out / "part.glb", analysis.glb)


def _save(path: Path, content: bytes) -> None:
    """The server may look at any moment, so a file appears only when it is complete."""
    draft = path.with_suffix(".tmp")
    draft.write_bytes(content)
    draft.rename(path)


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2], sys.argv[3], Path(sys.argv[4]))
