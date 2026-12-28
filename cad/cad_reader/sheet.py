"""Recognizes flat and bent sheet metal, measures it and unfolds it.

A sheet part has two skins, a constant thickness apart, joined by cut edges. We find one skin by
starting on a flat face and crossing every edge that has no corner, find the other the same way
from the opposite side, and call everything else a cut. Several independent checks then have to
agree before a measurement is returned. If they don't, the part goes to a custom quote.
"""

import math
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
import shapely
from shapely import Polygon

from .mesh import extrude
from .plane import blank_size, classify_holes, place_bends
from .result import Analysis, Bend, Unsupported
from .solid import Edge, Face, Solid, loops, smooth, unit

# Thicker than this isn't sheet. It only decides what kind of part this is: the store has the
# real limits for each material.
MAX_SHEET_THICKNESS = 2.0
MAX_BEND_THICKNESS = 1.0
# Bent metal's neutral line: 0.5 is the middle of the sheet. The contract's flat sizes use this.
# MachineTop applies its own bend deduction when it makes the production flat pattern.
K_FACTOR = 0.5
SQUARE_TO_SKIN = math.sin(math.radians(2))
SEEDS = 8  # largest flat faces to start from. Smaller ones are cut edges.

Map2D = Callable[[np.ndarray], np.ndarray]

NOT_SHEET = (
    "This doesn't look like sheet metal or tube with one constant thickness. If it is a bent part, "
    "model the bends with an inside radius. Otherwise it needs a custom quote."
)

SHARP_BEND = (
    "This looks like bent sheet metal with sharp corners. Give each bend an inside radius in your "
    "model and upload it again for an instant price."
)


@dataclass
class Sheet:
    base: Face
    thickness: float
    area: float
    pattern: Polygon
    bend_lines: list[list[np.ndarray]]  # the pieces of each bend
    bends: list[Bend]
    cut_length: float
    cut_starts: int
    skins: set[int]
    frame: np.ndarray


def recognize(solid: Solid) -> Sheet:
    """The one believable way to read this solid as sheet metal, or Unsupported.

    The thinnest reading wins, because sheet is thin. If a thinner one nearly fits, or two fit
    about equally well, nothing does.
    """
    planes = sorted((f for f in solid.faces if f.kind == "plane"), key=lambda f: -f.area)
    readings: list[Sheet] = []
    problem: Unsupported | None = None
    nearly: list[tuple[float, Unsupported]] = []
    for seed in planes[:SEEDS]:
        if any(seed.index in reading.skins for reading in readings):
            continue
        opposite, thickness = _opposite(solid, seed)
        if opposite is None:
            continue
        try:
            readings.append(_read(solid, seed, opposite, thickness))
        except Unsupported as error:
            problem = problem or error
            if error.warning.code != "not_sheet_or_tube":
                nearly.append((thickness, error))
    if not readings:
        if not nearly and _sharp_bend(planes, math.inf):
            raise Unsupported("unsupported_bend", SHARP_BEND)
        raise problem or Unsupported("not_sheet_or_tube", NOT_SHEET)

    flat = min((r for r in readings if not r.bends), key=lambda r: r.thickness, default=None)
    bent = min((r for r in readings if r.bends), key=lambda r: r.thickness, default=None)
    if flat is None:
        return bent
    if bent is None:
        # Seen from its narrow side, a bent strip is a valid flat shape. Don't price it as thick
        # plate just because its bends can't be measured. With a hole from that side it is a plate
        # or a frame, unless most of it is so thin that it must be a strip bent into a ring.
        thin = flat.thickness / 6
        thick_area = flat.pattern.buffer(-thin).buffer(thin).area
        if flat.pattern.interiors and thick_area > flat.area / 2:
            return flat
        for thickness, error in nearly:
            if thickness < flat.thickness:
                raise error
        if _sharp_bend(planes, flat.thickness):
            raise Unsupported("unsupported_bend", SHARP_BEND)
        return flat
    # A narrow bent strip is also a valid flat shape seen from its side, cut from thicker plate.
    # Up to three times as wide as it is thick, it could be either.
    ratio = flat.thickness / bent.thickness
    if ratio < 1:
        return flat
    if ratio >= 3:
        return bent
    raise Unsupported(
        "low_confidence",
        "This part could be cut flat from thicker plate or bent from thinner sheet, "
        "so we need to check which one you want.",
    )


def measure(solid: Solid, sheet: Sheet, result: Analysis) -> None:
    result.kind = "bent" if sheet.bends else "flat"
    result.thickness = sheet.thickness
    result.area = sheet.area
    result.cut_length = sheet.cut_length
    result.cut_starts = sheet.cut_starts
    result.bends = sheet.bends

    result.flat_size, turn = blank_size(sheet.pattern)
    pattern = shapely.affinity.rotate(sheet.pattern, turn, origin=(0, 0), use_radians=True)
    spin = np.array([[math.cos(turn), -math.sin(turn)], [math.sin(turn), math.cos(turn)]])
    result.holes = classify_holes([Polygon(r) for r in pattern.interiors])
    folds = [[piece @ spin.T for piece in pieces] for pieces in sheet.bend_lines]
    place_bends(result, pattern, folds)
    if not sheet.bends:
        result.size = (*result.flat_size, sheet.thickness)
        result.build_glb = lambda: extrude(pattern, sheet.thickness)
        return

    rotation = sheet.frame
    footprint = shapely.MultiPoint(solid.outline_points @ rotation[:2].T).convex_hull
    size, turn = blank_size(footprint)
    c, s = math.cos(turn), math.sin(turn)
    rotation = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]) @ rotation
    points = solid.outline_points @ rotation.T
    low, high = points.min(axis=0), points.max(axis=0)
    result.size = (*size, float(high[2] - low[2]))
    floor = float(sheet.base.origin @ rotation[2])
    move = np.array([-(low[0] + high[0]) / 2, -(low[1] + high[1]) / 2, -floor])
    result.build_glb = lambda: solid.preview(rotation, move)


def _opposite(solid: Solid, base: Face) -> tuple[Face | None, float]:
    """The flat face straight across the metal from this one, and how far it is."""
    start = base.inside_point()
    hit = None if start is None else solid.face_hit(start, -base.normal)
    if hit is None or hit[0].kind != "plane" or hit[0].normal @ base.normal > -0.99999:
        return None, 0.0
    return hit


def _read(solid: Solid, base: Face, opposite: Face, thickness: float) -> Sheet:
    not_sheet = Unsupported("not_sheet_or_tube", NOT_SHEET)
    skin_a, skin_b = _grow(base), _grow(opposite)
    if skin_a.keys() & skin_b.keys():
        raise not_sheet
    area_a = sum(f.area for f in skin_a.values())
    area_b = sum(f.area for f in skin_b.values())
    area = (area_a + area_b) / 2
    error = abs(solid.volume - area * thickness) / solid.volume
    bent = len(skin_a) > 1 or len(skin_b) > 1
    if thickness > (MAX_BEND_THICKNESS if bent else MAX_SHEET_THICKNESS):
        raise not_sheet

    # Far from a sheet's volume, it is some other kind of part. Close to it, it is a sheet with
    # a feature we can't cut, and the customer deserves to hear which.
    if error > 0.25:
        raise not_sheet
    _check_skins(skin_a, skin_b)
    edges_a, edges_b = _check_cuts(solid, skin_a, skin_b)
    if error > 0.005:
        raise Unsupported(
            "non_uniform_thickness",
            "The thickness isn't the same everywhere, so this part needs a custom quote.",
        )

    loops_a, loops_b = loops(edges_a), loops(edges_b)
    if loops_a is None or loops_b is None or len(loops_a) != len(loops_b):
        raise Unsupported(
            "low_confidence", "Some cut lines meet at a point, so we need to check this part."
        )
    # The two skins differ in length around a bend. Their average is the middle of the sheet.
    cut_length = (sum(e.length for e in edges_a) + sum(e.length for e in edges_b)) / 2
    cut_area = sum(f.area for f in solid.faces if f.index not in skin_a and f.index not in skin_b)
    if abs(cut_area / thickness - cut_length) > 0.02 * cut_length:
        raise Unsupported(
            "beveled_edge", "Some cut edges aren't square to the sheet, so we need to check them."
        )

    frame = _frame(base)
    pattern, fold_lines = _unfold(base, skin_a, thickness, frame)
    bends, bend_lines = _bends(skin_a, thickness, fold_lines)
    if len(pattern.interiors) + 1 != len(loops_a) or abs(pattern.area - area) > 0.01 * area:
        raise Unsupported(
            "low_confidence", "We couldn't unfold this part cleanly, so we need to check it."
        )
    return Sheet(
        base=base,
        thickness=thickness,
        area=area,
        pattern=pattern,
        bend_lines=bend_lines,
        bends=bends,
        cut_length=cut_length,
        cut_starts=len(loops_a),
        skins=set(skin_a) | set(skin_b),
        frame=frame,
    )


def _sharp_bend(planes: list[Face], thinner_than: float) -> bool:
    """Whether two thin walls of the same thickness stand at an angle to each other."""
    walls: list[tuple[np.ndarray, float]] = []
    for face in planes[:SEEDS]:
        gaps = [
            float((face.origin - other.origin) @ face.normal)
            for other in planes
            if other.normal @ face.normal < -0.99999
        ]
        thickness = min((gap for gap in gaps if gap > 1e-3), default=None)
        # A wall is at least five times as long as it is thick. Otherwise this is a block.
        if thickness and thickness < min(0.2 * math.sqrt(face.area), 0.999 * thinner_than):
            walls.append((face.normal, thickness))
    return any(
        abs(a @ b) < 0.99 and abs(s - t) < 1e-3
        for i, (a, s) in enumerate(walls)
        for b, t in walls[i + 1 :]
    )


def _grow(start: Face) -> dict[int, Face]:
    """Every face reachable from this one without crossing a corner."""
    skin, queue = {start.index: start}, deque([start])
    while queue:
        face = queue.popleft()
        for edge in face.edges:
            neighbor = edge.other(face)
            if neighbor and neighbor.index not in skin and smooth(edge, face, neighbor):
                skin[neighbor.index] = neighbor
                queue.append(neighbor)
    return skin


def _check_skins(skin_a: dict[int, Face], skin_b: dict[int, Face]) -> None:
    for face in (*skin_a.values(), *skin_b.values()):
        if face.kind not in ("plane", "cylinder"):
            raise Unsupported(
                "unsupported_bend",
                "This part has a formed or curved shape that isn't a straight bend.",
            )
        if face.kind == "cylinder" and face.sweep > math.pi + 1e-3:
            raise Unsupported("unsupported_bend", "This part has a curl of more than 180 degrees.")


def _check_cuts(
    solid: Solid, skin_a: dict[int, Face], skin_b: dict[int, Face]
) -> tuple[list[Edge], list[Edge]]:
    """Every remaining face must be a square cut going all the way through."""
    edges_a: dict[int, Edge] = {}
    edges_b: dict[int, Edge] = {}
    for face in solid.faces:
        if face.index in skin_a or face.index in skin_b:
            continue
        touches_a = touches_b = False
        for edge in face.edges:
            neighbor = edge.other(face)
            if neighbor is None:
                continue
            if neighbor.index in skin_a:
                touches_a, edges_a[edge.index] = True, edge
            elif neighbor.index in skin_b:
                touches_b, edges_b[edge.index] = True, edge
            else:
                continue
            normal = face.normal_on(edge)
            # Holes cut across a bend are straight in the model but not square to the curve.
            if neighbor.kind == "plane" and (
                normal is None or abs(normal @ neighbor.normal) > SQUARE_TO_SKIN
            ):
                raise Unsupported(
                    "beveled_edge",
                    "This part has a countersink, chamfer or beveled edge, "
                    "which needs a custom quote.",
                )
        if not (touches_a and touches_b):
            raise Unsupported(
                "non_through_feature",
                "This part has a feature that doesn't go all the way through, such as a pocket, "
                "step or blind hole.",
            )
    return list(edges_a.values()), list(edges_b.values())


def _frame(base: Face) -> np.ndarray:
    """Rows are the preview's X, Y and Z axes, with `base` facing down."""
    up = -base.normal
    # Keep the customer's own axes when the part is already square to them.
    guide = np.eye(3)[np.argmin(np.abs(up))]
    x = unit(guide - (guide @ up) * up)
    return np.array([x, np.cross(up, x), up])


def _neutral_radius(face: Face, thickness: float) -> tuple[float, float]:
    """Radius of the metal's neutral line, and the inside radius of the bend."""
    inside = face.radius - thickness if face.convex else face.radius
    return inside + K_FACTOR * thickness, inside


def _unfold(
    base: Face, skin: dict[int, Face], thickness: float, frame: np.ndarray
) -> tuple[Polygon, dict[int, np.ndarray]]:
    """The flat outline, and where the middle of each curved face lands on it."""
    maps: dict[int, Map2D] = {base.index: lambda p: (np.atleast_2d(p) - base.origin) @ frame[:2].T}
    queue = deque([base])
    while queue:
        face = queue.popleft()
        for edge in face.edges:
            neighbor = edge.other(face)
            if neighbor is None or neighbor.index not in skin:
                continue
            if neighbor.index in maps:
                here, there = maps[face.index](edge.points), maps[neighbor.index](edge.points)
                if np.abs(here - there).max() > 0.01:
                    # The metal closes on itself, like a tube or a welded box.
                    raise Unsupported(
                        "unsupported_bend",
                        "This part folds into a closed shape that can't be bent from one sheet.",
                    )
                continue
            maps[neighbor.index] = _cross(maps[face.index], face, edge, neighbor, thickness)
            queue.append(neighbor)

    pieces: list[Polygon] = []
    fold_lines: dict[int, np.ndarray] = {}
    for index, face in skin.items():
        rings = [maps[index](ring) for ring in face.rings()]
        piece = Polygon(rings[0], rings[1:])
        pieces.append(piece if piece.is_valid else piece.buffer(0))
        if face.kind == "cylinder":
            along = (np.vstack(face.rings()) - face.origin) @ face.axis
            middle = face.middle_angle
            foot = face.origin + face.radius * (
                math.cos(middle) * face.x_axis + math.sin(middle) * face.y_axis
            )
            ends = np.array([foot + along.min() * face.axis, foot + along.max() * face.axis])
            fold_lines[index] = maps[index](ends)
    # Neighbouring pieces share an edge to within rounding. Grow and shrink to close the seams.
    seam = 2e-4
    whole = shapely.union_all([p.buffer(seam, join_style="mitre") for p in pieces])
    whole = whole.buffer(-seam, join_style="mitre")
    total = sum(p.area for p in pieces)
    if whole.geom_type != "Polygon" or total - whole.area > max(0.002 * total, 0.002):
        raise Unsupported(
            "unsupported_bend",
            "Unfolded, this part overlaps itself, so it can't be cut from one sheet.",
        )
    return whole, fold_lines


def _cross(known: Map2D, face: Face, edge: Edge, neighbor: Face, thickness: float) -> Map2D:
    """Extend the flat layout from a face to its neighbour across a bend's tangent line."""
    cylinder = neighbor if neighbor.kind == "cylinder" else face
    if cylinder.kind != "cylinder" or abs(edge.direction @ cylinder.axis) < 0.9999:
        raise Unsupported("unsupported_bend", "This part has a bend that isn't a straight line.")
    point, axis = edge.middle, cylinder.axis
    radial = point - cylinder.origin
    radial = unit(radial - (radial @ axis) * axis)
    around = np.cross(axis, radial)

    # `ahead` points from the known face into the new one, square to the bend line.
    if neighbor.kind == "cylinder":
        ahead = around if neighbor.angle(point)[0] < 0 else -around
    else:
        ahead = around if face.angle(point)[0] > 0 else -around
    # Look slightly back along the known face, which is certainly mapped, to find its 2D heading.
    step = 1e-4
    if face.kind == "plane":
        behind = point - step * ahead
        flat_step = step
    else:
        turn = step / face.radius
        behind = (
            point
            + face.radius * ((math.cos(turn) - 1) * radial)
            - face.radius * (math.sin(turn) * ahead)
        )
        flat_step = turn * _neutral_radius(face, thickness)[0]
    here = known(point)[0]
    ahead_2d = (here - known(behind)[0]) / flat_step
    axis_2d = (known(point + step * axis)[0] - here) / step

    if neighbor.kind == "plane":
        return lambda p: (
            here
            + ((np.atleast_2d(p) - point) @ axis)[:, None] * axis_2d
            + ((np.atleast_2d(p) - point) @ ahead)[:, None] * ahead_2d
        )
    neutral = _neutral_radius(neighbor, thickness)[0]
    entry = neighbor.angle(point)[0]
    sense = 1.0 if entry < 0 else -1.0
    return lambda p: (
        here
        + ((np.atleast_2d(p) - point) @ axis)[:, None] * axis_2d
        + (sense * neutral * (neighbor.angle(p) - entry))[:, None] * ahead_2d
    )


def _bends(
    skin: dict[int, Face], thickness: float, fold_lines: dict[int, np.ndarray]
) -> tuple[list[Bend], list[list[np.ndarray]]]:
    """One entry per bend. Pieces of a bend split by a cutout share an axis and count once."""
    groups: list[tuple[Face, float, list[np.ndarray]]] = []
    for face in skin.values():
        if face.kind != "cylinder":
            continue
        along = (np.vstack(face.rings()) - face.origin) @ face.axis
        length = float(np.ptp(along))
        for i, (other, total, lines) in enumerate(groups):
            offset = other.origin - face.origin
            offset = offset - (offset @ face.axis) * face.axis
            if (
                abs(other.axis @ face.axis) > 0.99999
                and np.linalg.norm(offset) < 1e-3
                and abs(other.radius - face.radius) < 1e-3
                and abs(other.sweep - face.sweep) < 1e-3
                and other.convex == face.convex
            ):
                groups[i] = (other, total + length, [*lines, fold_lines[face.index]])
                break
        else:
            groups.append((face, length, [fold_lines[face.index]]))
    bends, bend_lines = [], []
    for face, length, lines in groups:
        inside = _neutral_radius(face, thickness)[1]
        if inside < -1e-4:
            raise Unsupported("unsupported_bend", "The bend radii don't match the thickness.")
        bends.append(
            Bend(
                angle_deg=min(math.degrees(face.sweep), 180.0),
                inside_radius=max(inside, 0.0),
                length=length,
                direction="up" if face.convex else "down",
            )
        )
        bend_lines.append(lines)
    return bends, bend_lines
