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
    else:
        if analysis.glb:
            (out / "part.glb").write_bytes(analysis.glb)
        if analysis.svg:
            (out / "part.svg").write_text(analysis.svg)
        answer = {"analysis": analysis.to_contract()}
    # Written last and to its own file, because OpenCascade prints to stdout.
    (out / "result.json").write_text(json.dumps(answer, allow_nan=False))


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2], sys.argv[3], Path(sys.argv[4]))
