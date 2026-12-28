"""Flat geometry shared by DXF drawings and unfolded STEP parts."""

import math

import numpy as np
import shapely
from shapely import Polygon

from .result import Hole, Line

View = tuple[float, float, float, float]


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


def classify_holes(rings: list[Polygon]) -> list[Hole]:
    """Shape and narrowest width of each cutout, from its outline."""
    known: dict[tuple[float, float], Hole] = {}
    holes = []
    for ring in rings:
        # A perforated sheet repeats a few cutouts thousands of times.
        key = (round(ring.area, 7), round(ring.length, 6))
        if key not in known:
            known[key] = _classify_hole(ring)
        holes.append(known[key])
    return holes


def _classify_hole(ring: Polygon) -> Hole:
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
    return Hole("other", _narrowest(ring, width))


def _narrowest(ring: Polygon, width: float) -> float:
    """Width of the tightest passage in a cutout, such as the slit of a keyhole."""
    ring = ring.simplify(width * 1e-3)
    circle = shapely.maximum_inscribed_circle(ring, tolerance=max(width * 1e-4, 1e-6))
    widest = 2 * circle.length

    def fits(tool: float) -> bool:
        """Whether a round tool of this width reaches everywhere but the corners."""
        radius = tool / 2
        reach = ring.buffer(-radius)
        if reach.geom_type != "Polygon" or reach.is_empty:
            return False
        missed = shapely.get_coordinates(ring.difference(reach.buffer(radius * 1.001)))
        if len(missed) == 0:
            return True
        # The tool's center stays 1.4 radii from a square corner and 3.3 from a 35 degree one.
        # Farther than that isn't a corner, it is a passage the tool can't enter.
        return bool(shapely.distance(shapely.points(missed), reach).max() < 3.5 * radius)

    if fits(0.98 * widest):
        return widest
    low, high = 0.0, widest
    for _ in range(12):
        middle = (low + high) / 2
        low, high = (middle, high) if fits(middle) else (low, middle)
    return high


def beside_bends(part: Polygon, lines: list[np.ndarray]) -> list[tuple[float | None, float | None]]:
    """The shortest flange and the nearest cutout for each bend, from its centre line.

    A flange runs square from the bend to the part's outer edge or to the next bend.
    """
    outline = Polygon(part.exterior.simplify(1e-4))
    shapely.prepare(outline)
    reach = 2 * outline.length
    corners = np.asarray(outline.exterior.coords)
    cutouts = [Polygon(ring) for ring in part.interiors]
    bends = [shapely.LineString(line[[0, -1]]) for line in lines]
    result = []
    for i, line in enumerate(lines):
        start, end = np.asarray(line[0]), np.asarray(line[-1])
        size = float(np.hypot(*(end - start)))
        along = (end - start) / size
        square = np.array([-along[1], along[0]])
        inset = min(0.01, 0.01 * size)
        # Between two corners the edge is straight, so the shortest flange is next to a corner.
        ends = np.vstack([corners, *(np.asarray(b.coords) for b in bends)])
        stops = (ends - start) @ along
        stops = np.concatenate([[inset, size / 2, size - inset], stops - 1e-5, stops + 1e-5])
        stops = np.unique(stops[(stops >= inset) & (stops <= size - inset)])
        feet = start + stops[:, None] * along
        feet = feet[shapely.contains_xy(outline, feet)]
        walls = shapely.union_all([outline.exterior, *(b for j, b in enumerate(bends) if j != i)])
        shortest = None
        for side in (square, -square):
            if len(feet) == 0:
                break
            rays = shapely.linestrings(np.stack([feet + 1e-7 * side, feet + reach * side], 1))
            hits = shapely.intersection(rays, walls)
            gaps = shapely.distance(shapely.points(feet), hits)
            gap = float(np.nanmin(gaps)) if np.isfinite(gaps).any() else None
            if gap is not None and (shortest is None or gap < shortest):
                shortest = gap
        nearest = min((float(bends[i].distance(c)) for c in cutouts), default=None)
        result.append((shortest if shortest and shortest > 1e-4 else None, nearest))
    return result


def ring_path(coords: np.ndarray, tolerance: float) -> str:
    line = shapely.LineString(coords).simplify(tolerance)
    points = [f"{x:.4f},{-y:.4f}" for x, y in line.coords]
    return "M" + "L".join(points)


def svg(
    closed: list[np.ndarray], open_lines: list[np.ndarray], bends: list[np.ndarray]
) -> tuple[str, View] | tuple[None, None]:
    """2D view in inches with its viewBox. SVG's Y axis points down, so Y is flipped."""
    everything = [np.asarray(c, float)[:, :2] for c in (*closed, *open_lines, *bends) if len(c) > 1]
    if not everything:
        return None, None
    points = np.vstack(everything)
    low, high = points.min(axis=0), points.max(axis=0)
    span = float(max(high - low))
    if span <= 0:
        return None, None
    pad, tolerance = span * 0.02, span * 2e-4
    width, height = high - low + 2 * pad
    view = (float(low[0] - pad), float(-high[1] - pad), float(width), float(height))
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
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}">{body}</svg>', view


def svg_line(line: np.ndarray) -> Line:
    """A line's two ends in the coordinates `svg` draws in."""
    (x1, y1), (x2, y2) = np.asarray(line, float)[[0, -1], :2]
    return (float(x1), float(-y1)), (float(x2), float(-y2))


def polygon_rings(polygon: Polygon) -> list[np.ndarray]:
    return [np.asarray(r.coords) for r in (polygon.exterior, *polygon.interiors)]
