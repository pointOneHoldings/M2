"""Flat geometry shared by DXF drawings and unfolded STEP parts."""

import math

import numpy as np
import shapely
from shapely import Polygon
from shapely.geometry.base import BaseGeometry

from .result import Analysis, Hole, Line

View = tuple[float, float, float, float]
FACING = math.cos(math.radians(10))  # two walls this close to parallel form a passage
MIN_SLIT = 0.002  # inches: a shorter end is the tip of a curve drawn as segments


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
    known: dict[bytes, Hole] = {}
    holes = []
    for ring in rings:
        # A perforated sheet repeats a few cutouts thousands of times.
        points = shapely.get_coordinates(ring)
        key = np.round(points - points.min(axis=0), 5).tobytes()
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
                # The outline's points are on the true circle, though its area is a hair small.
                points = shapely.get_coordinates(ring)
                center = shapely.get_coordinates(ring.centroid)[0]
                return Hole("round", 2 * float(np.median(np.hypot(*(points - center).T))))
            return Hole("slot", width)
    return Hole("other", _narrowest(ring, width))


def _narrowest(ring: Polygon, width: float) -> float:
    """Width of the tightest passage in a cutout, such as the slit of a keyhole.

    A passage has a wall on both sides, so it is narrowest either at a corner that points into the
    cutout or between two walls that face each other. A corner that points outward isn't one.
    """
    circle = shapely.maximum_inscribed_circle(ring, tolerance=max(width * 1e-4, 1e-6))
    narrowest = 2 * float(circle.length)
    # Keeps every slit and corner that matters, with few points on curves: every corner is compared
    # with every side.
    tolerance = 1e-3 * min(width, 1)
    outline = shapely.orient_polygons(ring).exterior.simplify(tolerance)
    while len(outline.coords) > 1500:
        tolerance *= 2
        outline = outline.simplify(tolerance)
    start = np.asarray(outline.coords)[:-1]
    side = np.roll(start, -1, axis=0) - start
    side_length = np.hypot(*side.T)
    heading = side / side_length[:, None]
    inward = np.c_[-heading[:, 1], heading[:, 0]]
    room = shapely.buffer(Polygon(outline), width * 1e-5, join_style="mitre")
    shapely.prepare(room)

    def look(eyes: np.ndarray, targets: np.ndarray, facing: np.ndarray) -> None:
        """Keep the shortest line of sight from each eye to the targets it faces."""
        nonlocal narrowest
        eyes, targets = np.broadcast_arrays(eyes, targets)
        distance = np.hypot(*np.moveaxis(targets - eyes, -1, 0))
        near = facing & (distance > width * 1e-6) & (distance < narrowest)
        sights = shapely.linestrings(np.stack([eyes[near], targets[near]], 1))
        distance = distance[near][shapely.covers(room, sights)]
        narrowest = min(narrowest, float(distance.min(initial=np.inf)))

    # Corners pointing into the cutout, and the directions to the outline on either side of them.
    before = -np.roll(heading, 1, axis=0)
    pointed = np.flatnonzero(before[:, 0] * heading[:, 1] - before[:, 1] * heading[:, 0] > 0)
    corners = start[pointed][:, None]

    def ahead(gap: np.ndarray, index: np.ndarray) -> np.ndarray:
        """Whether moving along the outline from these corners only makes the gap wider."""
        limit = 1e-6 * np.hypot(*np.moveaxis(gap, -1, 0))
        return ((gap * before[index]).sum(-1) <= limit) & ((gap * heading[index]).sum(-1) <= limit)

    # From each corner square to every side, and to every other corner.
    along = ((corners - start) * heading).sum(-1)
    feet = start + along[..., None] * heading
    gap = feet - corners
    reaches = (along >= 0) & (along <= side_length) & ((gap * inward).sum(-1) < 0)
    look(corners, feet, reaches & ahead(gap, pointed[:, None]))
    others = start[pointed][None]
    gap = others - corners
    look(corners, others, ahead(gap, pointed[:, None]) & ahead(-gap, pointed[None]))

    # From the middle of each side straight across, for a slit that tapers. Only between long walls
    # that don't meet: the tip of a leaf or a wedge is a corner, not a passage.
    middle = (start + side / 2)[:, None]
    across = inward @ inward.T
    with np.errstate(divide="ignore", invalid="ignore"):
        distance = ((start - middle) * inward).sum(-1) / across
    feet = middle + np.where(across < 0, distance, 0)[..., None] * inward[:, None]
    along = ((feet - start) * heading).sum(-1)
    n = np.arange(len(start))
    meet = np.isin((n[:, None] - n) % len(n), (1, len(n) - 1))
    walls = (across < -FACING) & ~meet & (side_length[:, None] > 20 * np.abs(distance))
    look(middle, feet, walls & (along >= 0) & (along <= side_length))

    # A blunt end does count: a short side between two walls that face each other.
    next_heading = np.roll(heading, -1, axis=0)
    blunt = ((-before * next_heading).sum(-1) < -FACING) & (side_length > MIN_SLIT)
    blunt &= (-before * inward).sum(-1) < -0.9
    return min(narrowest, float(side_length[blunt].min(initial=np.inf)))


def place_bends(result: Analysis, part: Polygon, folds: list[list[np.ndarray]]) -> None:
    """Draw the 2D view and add what depends on where each bend is on it."""
    pieces = [piece for fold in folds for piece in fold]
    result.svg, result.svg_view = svg(polygon_rings(part), [], pieces)
    room = beside_bends(part, folds)
    for bend, fold, (flange, distance) in zip(result.bends, folds, room, strict=True):
        ends = np.vstack(fold)
        reach = (ends - ends[0]) @ (ends[1] - ends[0])
        bend.line = svg_line(ends[[reach.argmin(), reach.argmax()]])
        bend.flange, bend.cutout_distance = flange, distance


def beside_bends(
    part: Polygon, bends: list[list[np.ndarray]]
) -> list[tuple[float | None, float | None]]:
    """The shortest flange and the nearest cutout for each bend, from its centre line.

    Each bend is one or more straight pieces on the same line, since a cutout or a tab can split
    it. A flange runs square from the bend to the part's outer edge or to the next bend.
    """
    outline = Polygon(part.exterior.simplify(1e-4))
    shapely.prepare(outline)
    reach = 2 * outline.length
    corners = np.asarray(outline.exterior.coords)
    cutouts = [Polygon(ring) for ring in part.interiors]
    drawn = [shapely.MultiLineString([piece[[0, -1]] for piece in bend]) for bend in bends]
    result = []
    for i, bend in enumerate(bends):
        walls = shapely.union_all([outline.exterior, *(d for j, d in enumerate(drawn) if j != i)])
        ends = np.vstack([corners, *(shapely.get_coordinates(d) for d in drawn)])
        flanges = [_shortest_flange(piece, outline, walls, ends, reach) for piece in bend]
        # One piece that can't be measured leaves the whole bend unmeasured.
        flange = None if None in flanges else min(flanges)
        result.append((flange, min((float(drawn[i].distance(c)) for c in cutouts), default=None)))
    return result


def _shortest_flange(
    line: np.ndarray, outline: Polygon, walls: BaseGeometry, ends: np.ndarray, reach: float
) -> float | None:
    start, end = np.asarray(line[0]), np.asarray(line[-1])
    size = float(np.hypot(*(end - start)))
    along = (end - start) / size
    square = np.array([-along[1], along[0]])
    inset = min(0.01, 0.01 * size)
    # Between two corners the edge is straight, so the shortest flange is next to a corner.
    stops = (ends - start) @ along
    stops = np.concatenate([[inset, size / 2, size - inset], stops - 1e-5, stops + 1e-5])
    stops = np.unique(stops[(stops >= inset) & (stops <= size - inset)])
    feet = start + stops[:, None] * along
    feet = feet[shapely.contains_xy(outline, feet)]
    if len(feet) == 0:
        return None
    looks = np.vstack([square, -square])
    rays = [np.stack([feet + 1e-7 * look, feet + reach * look], 1) for look in looks]
    gaps = shapely.distance(
        shapely.points(np.tile(feet, (2, 1))),
        shapely.intersection(shapely.linestrings(np.vstack(rays)), walls),
    )
    shortest = float(np.nanmin(gaps)) if np.isfinite(gaps).any() else 0.0
    return shortest if shortest > 1e-4 else None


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
