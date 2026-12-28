"""Triangles for the 3D preview, written as GLB. Never used for measuring."""

import json
import math
import struct

import numpy as np
import shapely
from shapely import Polygon

SMOOTH_ANGLE = math.radians(30)
# Past this many outline points, holes are drawn coarser to keep the file light in a browser.
MAX_POINTS = 30_000


def glb(positions: np.ndarray, normals: np.ndarray, triangles: np.ndarray) -> bytes:
    """A single-mesh GLB with no material, because the store styles it."""
    position_bytes = positions.astype("<f4").tobytes()
    normal_bytes = normals.astype("<f4").tobytes()
    index_bytes = triangles.astype("<u4").tobytes()
    body = position_bytes + normal_bytes + index_bytes
    stored = np.frombuffer(position_bytes, "<f4").reshape(-1, 3)
    document = {
        "asset": {"version": "2.0", "generator": "cad-reader"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "part"}],
        "meshes": [
            {"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2, "mode": 4}]}
        ],
        "buffers": [{"byteLength": len(body)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": len(position_bytes), "target": 34962},
            {
                "buffer": 0,
                "byteOffset": len(position_bytes),
                "byteLength": len(normal_bytes),
                "target": 34962,
            },
            {
                "buffer": 0,
                "byteOffset": len(position_bytes) + len(normal_bytes),
                "byteLength": len(index_bytes),
                "target": 34963,
            },
        ],
        "accessors": [
            {
                "bufferView": 0,
                "componentType": 5126,
                "count": len(positions),
                "type": "VEC3",
                "min": stored.min(axis=0).tolist(),
                "max": stored.max(axis=0).tolist(),
            },
            {"bufferView": 1, "componentType": 5126, "count": len(normals), "type": "VEC3"},
            {"bufferView": 2, "componentType": 5125, "count": triangles.size, "type": "SCALAR"},
        ],
    }
    header = json.dumps(document, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    total = 12 + 8 + len(header) + 8 + len(body)
    return (
        struct.pack("<4sII", b"glTF", 2, total)
        + struct.pack("<I4s", len(header), b"JSON")
        + header
        + struct.pack("<I4s", len(body), b"BIN\0")
        + body
    )


def extrude(polygon: Polygon, thickness: float) -> bytes:
    """Give a flat outline a thickness, centered on X and Y with its bottom at Z = 0."""
    x0, y0, x1, y1 = polygon.bounds
    center = np.array([(x0 + x1) / 2, (y0 + y1) / 2])
    # Measuring needs finer curves than a screen does.
    # Ring by ring, because simplifying a perforated sheet as a whole takes far longer.
    rings = [polygon.exterior, *polygon.interiors]
    tolerance = max(x1 - x0, y1 - y0) * 1e-4
    for _ in range(6):
        simpler = [ring.simplify(tolerance) for ring in rings]
        candidate = Polygon(simpler[0], simpler[1:])
        if not candidate.is_valid:
            break
        polygon = candidate
        if shapely.get_num_coordinates(polygon) < MAX_POINTS:
            break
        tolerance *= 2
    polygon = shapely.orient_polygons(shapely.remove_repeated_points(polygon, 1e-6))
    positions, normals, triangles = [], [], []
    count = 0

    def add(points: np.ndarray, normal: np.ndarray, faces: np.ndarray) -> None:
        nonlocal count
        positions.append(points)
        normals.append(np.broadcast_to(normal, points.shape))
        triangles.append(faces + count)
        count += len(points)

    caps = [
        np.asarray(t.exterior.coords)[:3]
        for t in shapely.constrained_delaunay_triangles(polygon).geoms
    ]
    flat = np.vstack(caps) - center
    corners = np.arange(len(flat)).reshape(-1, 3)
    a, b, c = flat[corners[:, 0]], flat[corners[:, 1]], flat[corners[:, 2]]
    clockwise = np.cross(np.c_[b - a, np.zeros(len(a))], np.c_[c - a, np.zeros(len(a))])[:, 2] < 0
    corners[clockwise] = corners[clockwise][:, ::-1]
    up = np.array([0.0, 0.0, 1.0])
    add(np.c_[flat, np.full(len(flat), thickness)], up, corners)
    add(np.c_[flat, np.zeros(len(flat))], -up, corners[:, ::-1])

    for ring in (polygon.exterior, *polygon.interiors):
        points = np.asarray(ring.coords)[:-1] - center
        after = np.roll(points, -1, axis=0)
        direction = after - points
        direction /= np.linalg.norm(direction, axis=1)[:, None]
        # With the exterior counterclockwise and holes clockwise, outward is to the right.
        outward = np.c_[direction[:, 1], -direction[:, 0]]
        before, following = np.roll(outward, 1, axis=0), np.roll(outward, -1, axis=0)
        start, end = outward.copy(), outward.copy()
        smooth = (outward * before).sum(axis=1) > math.cos(SMOOTH_ANGLE)
        start[smooth] += before[smooth]
        smooth = (outward * following).sum(axis=1) > math.cos(SMOOTH_ANGLE)
        end[smooth] += following[smooth]
        n = len(points)
        low, high = np.zeros(n), np.full(n, thickness)
        wall = np.stack(
            [np.c_[points, low], np.c_[after, low], np.c_[after, high], np.c_[points, high]], 1
        ).reshape(-1, 3)
        shade = np.stack([start, end, end, start], 1).reshape(-1, 2)
        shade /= np.linalg.norm(shade, axis=1)[:, None]
        base = np.arange(n)[:, None] * 4
        quads = np.vstack([base + [0, 1, 2], base + [0, 2, 3]])
        add(wall, np.c_[shade, np.zeros(len(shade))], quads)

    return glb(np.vstack(positions), np.vstack(normals), np.vstack(triangles))
