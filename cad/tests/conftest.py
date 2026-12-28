import json
from pathlib import Path

import ezdxf
import jsonschema
import pytest
from ezdxf import units

from cad_reader import dxf, step

from . import parts

CONTRACT = Path(__file__).parents[2] / "contracts" / "cad-reader"


@pytest.fixture(scope="session")
def check_response():
    schema = json.loads((CONTRACT / "response.schema.json").read_text())
    validator = jsonschema.Draft202012Validator(schema)

    def check(response):
        validator.validate(json.loads(json.dumps(response, allow_nan=False)))
        return response

    return check


@pytest.fixture
def example():
    return lambda name: json.loads((CONTRACT / "examples" / name).read_text())


@pytest.fixture
def check_analysis(check_response):
    def check(analysis):
        body = analysis.to_contract()
        check_response(
            {
                "contractVersion": 1,
                "readerVersion": "test",
                "status": "ok",
                "durationMs": 1,
                "analysis": body,
            }
        )
        blocking = [w["code"] for w in body["warnings"] if w["severity"] == "blocking"]
        # The rest mirrors checkKind in src/contracts/cad.ts, which the store enforces.
        if body["units"]["source"] == "assumed":
            assert "units_assumed" in [w["code"] for w in body["warnings"]]
        if body["kind"] == "unsupported":
            assert blocking
            for name in ("flatSizeIn", "thicknessIn", "areaSqIn", "cutLengthIn", "cutStarts"):
                assert body[name] is None
            assert body["tube"] is None and body["bends"] == []
        else:
            assert not blocking
            assert body["cutLengthIn"] and body["cutStarts"]
            assert (body["kind"] == "tube") == (body["tube"] is not None)
            assert (body["kind"] == "bent") == bool(body["bends"])
            if body["kind"] != "tube":
                assert body["flatSizeIn"] and body["areaSqIn"]
            assert body["previews"]["glb"]
            assert body["previews"]["svg"] == (body["kind"] != "tube")
        return body

    return check


@pytest.fixture
def read_step(tmp_path, check_analysis):
    def read(shape, unit="INCH", override=None):
        path = parts.write_step(shape, tmp_path / "part.step", unit)
        return check_analysis(step.read(path, override))

    return read


@pytest.fixture
def read_dxf(tmp_path, check_analysis):
    """Call with a function that draws into the modelspace."""

    def read(draw, unit=units.IN, override=None, setup=None):
        document = ezdxf.new(units=unit)
        document.header["$INSUNITS"] = unit
        if setup:
            setup(document)
        draw(document.modelspace())
        path = tmp_path / "part.dxf"
        document.saveas(path)
        return check_analysis(dxf.read(path, override))

    return read


def without_markers(body):
    """The contract's examples leave out the optional fields that place bend numbers."""
    body = json.loads(json.dumps(body))
    body["previews"].pop("svgViewBox")
    for bend in body["bends"]:
        bend.pop("line")
    return body


def blocking(body):
    return [w["code"] for w in body["warnings"] if w["severity"] == "blocking"]


def codes(body):
    return [w["code"] for w in body["warnings"]]
