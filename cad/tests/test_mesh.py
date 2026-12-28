import json
import struct

import numpy as np
import pytest
from shapely import Point, Polygon, box

from cad_reader import step
from cad_reader.mesh import extrude

from . import parts


def read_glb(data):
    size = struct.unpack("<I", data[12:16])[0]
    header, body = json.loads(data[20 : 20 + size]), data[28 + size :]
    kinds = {5126: ("<f4", 4), 5125: ("<u4", 4)}
    arrays = []
    for accessor in header["accessors"]:
        kind, width = kinds[accessor["componentType"]]
        start = header["bufferViews"][accessor["bufferView"]]["byteOffset"]
        count = accessor["count"] * (3 if accessor["type"] == "VEC3" else 1)
        arrays.append(np.frombuffer(body[start : start + count * width], kind).reshape(-1, 3))
    return arrays


def check(data, volume):
    """Outward-facing, watertight triangles add up to the part's volume."""
    points, normals, triangles = read_glb(data)
    a, b, c = (points[triangles[:, i]].astype(float) for i in range(3))
    assert np.einsum("ij,ij->i", a, np.cross(b, c)).sum() / 6 == pytest.approx(volume, rel=0.01)
    facing = np.cross(b - a, c - a)
    shade = normals[triangles].sum(axis=1)
    assert (np.einsum("ij,ij->i", facing, shade) > -1e-9).all()
    assert np.linalg.norm(normals, axis=1) == pytest.approx(1, abs=1e-3)


def test_extruded_drawing():
    polygon = box(0, 0, 4, 3) - Point(1, 1).buffer(0.5, quad_segs=32) - box(2, 1, 3, 2)
    check(extrude(polygon, 0.125), polygon.area * 0.125)


@pytest.mark.parametrize("degrees", [0, 40])
def test_step_part(tmp_path, degrees):
    shape = parts.strip([2, (90, 0.1), 1, (-60, 0.2), 2], 3, 0.1)
    shape = parts.cut(shape, parts.cylinder(0.3, 4, (1, 1, -2)))
    path = parts.write_step(parts.turn(shape, (1, 2, 0), degrees), tmp_path / "part.step")
    result = step.read(path)
    check(result.glb, result.volume)


def test_many_holes_stay_light():
    holes = [
        Point(1 + i, 1 + j).buffer(0.3, quad_segs=32).exterior for i in range(40) for j in range(40)
    ]
    data = extrude(Polygon(box(0, 0, 41, 41).exterior, holes), 0.125)
    assert len(data) < 12_000_000
