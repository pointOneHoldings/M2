"""Flat geometry shared by DXF drawings and unfolded STEP parts."""

import math

import numpy as np
import shapely
from shapely import Polygon

from .result import Hole


def blank_size(polygon: Polygon) -> tuple[tuple[float, float], float]:
    """Smallest rectangle around the part, and the turn in radians that squares it up.

    Prefers the drawing's own orientation unless turning the part really saves material.
    """
    x0, y0, x1, y1 = polygon.bounds
    upright = (x1 - x0, y1 - y0)
    corners = np.asarray(shapely.minimum_rotated_rectangle(polygon).exterior.coords)
    side, other = corners[1] - corners[0], corners[2] - corners[1]
    turned = (float(np.hypot(*side)), float(np.hypot(*other)))
    if turned[0] * turned[1] < 0.99 * upright[0] * upright[1]:
        return turned, -math.atan2(side[1], side[0])
    return upright, 0.0


def classify_hole(ring: Polygon) -> Hole:
    """Shape and narrowest width of a cutout, from its outline."""
    corners = np.asarray(shapely.minimum_rotated_rectangle(ring).exterior.coords)
    sides = sorted(float(np.hypot(*(corners[i + 1] - corners[i]))) for i in (0, 1))
    width, length = sides
    if width > 0:
        obround = (length - width) * width + math.pi * width**2 / 4
        if abs(ring.area - obround) < 0.005 * obround:
            # The rectangle around a circle drawn as segments can be a hair off square.
            if length - width < 0.01 * width:
                return Hole("round", math.sqrt(4 * ring.area / math.pi))
            return Hole("slot", width)
    circle = shapely.maximum_inscribed_circle(ring, tolerance=max(width * 1e-4, 1e-6))
    return Hole("other", 2 * circle.length)


def ring_path(coords: np.ndarray, tolerance: float) -> str:
    line = shapely.LineString(coords).simplify(tolerance)
    points = [f"{x:.4f},{-y:.4f}" for x, y in line.coords]
    return "M" + "L".join(points)


def svg(
    closed: list[np.ndarray], open_lines: list[np.ndarray], bends: list[np.ndarray]
) -> str | None:
    """2D view in inches. SVG's Y axis points down, so Y is flipped."""
    everything = [np.asarray(c, float)[:, :2] for c in (*closed, *open_lines, *bends) if len(c) > 1]
    if not everything:
        return None
    points = np.vstack(everything)
    low, high = points.min(axis=0), points.max(axis=0)
    span = float(max(high - low))
    if span <= 0:
        return None
    pad, tolerance = span * 0.02, span * 2e-4
    view = (low[0] - pad, -high[1] - pad, high[0] - low[0] + 2 * pad, high[1] - low[1] + 2 * pad)
    style = 'fill="none" stroke="currentColor" vector-effect="non-scaling-stroke"'
    body = ""
    outline = "".join(ring_path(c, tolerance) + "Z" for c in closed)
    if outline:
        body += f'<path class="cut" {style} d="{outline}"/>'
    loose = "".join(ring_path(c, tolerance) for c in open_lines)
    if loose:
        body += f'<path class="open" {style} d="{loose}"/>'
    folds = "".join(ring_path(c, tolerance) for c in bends)
    if folds:
        body += f'<path class="bend" {style} stroke-dasharray="6 4" d="{folds}"/>'
    box = " ".join(f"{v:.4f}" for v in view)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}">{body}</svg>'


def polygon_rings(polygon: Polygon) -> list[np.ndarray]:
    return [np.asarray(r.coords) for r in (polygon.exterior, *polygon.interiors)]
