"""Opens DXF drawings and measures the closed outlines in them."""

import logging
import math
import re
from collections import Counter
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path

import ezdxf
import ezdxf.path
import numpy as np
import shapely
from ezdxf import recover, units
from ezdxf.audit import AuditError
from ezdxf.document import Drawing
from ezdxf.entities import DXFEntity
from shapely import LineString, MultiLineString, Polygon, STRtree

from .mesh import extrude
from .plane import blank_size, classify_holes, place_bends, svg
from .result import Analysis, Bend, Point, Units, Unreadable, Unsupported

NOMINAL_THICKNESS = 0.125
FLATNESS = 2e-5  # inches a curve may differ from the segments drawn for it
SAME_POINT = 1e-4  # inches: endpoints this close are the same point
MAX_GAP = 5e-3  # inches: a smaller break in an outline is closed, a larger one is reported
DOT = 0.1  # inches: too short to be a bend by itself
MAX_ENTITIES = 50_000
MAX_NESTING = 16
MAX_RADIUS = 1e5  # inches: a "circle" this large is a damaged number

log = logging.getLogger(__name__)


def _layer_words(*starts: str) -> re.Pattern[str]:
    """Layer names with a word starting like this: "BEND", "sheet_bend", "SheetBend".

    Not "Unfolded" or "Sketch", which only happen to contain the letters.
    """
    lower, title = "|".join(starts), "|".join(s.title() for s in starts)
    return re.compile(rf"(?<![A-Za-z])(?i:{lower})|(?<=[a-z])(?:{title})")


# What CAD programs call the layers they put bend lines on (Fusion, Inventor, SolidWorks, Onshape).
BEND_LAYER = _layer_words("bend", "fold")
# Geometry those programs add by themselves next to the outline. It never matters.
GENERATED_LAYER = re.compile(
    r"bend[_ -]?extent|^iv_(tangent|roll|arc_centers|altrep|tool_center|unconsumed)"
    r"|^tangent([_ -]?lines?)?$|^defpoints$",
    re.I,
)
# Where people draw things that aren't cut. Inventor adds the standard: "Centerline (ANSI)".
HELPER_LAYER = re.compile(
    r"^(dimensions?|annotations?|center[_ -]?(lines?|marks?))( \(\w+\))?$", re.I
)
MARK_LAYER = _layer_words("etch", "engrav", "scribe", "mark(?!up)")

TEXT = {"TEXT", "MTEXT", "ATTRIB", "ATTDEF"}
HARMLESS = {
    "DIMENSION", "ARC_DIMENSION", "LARGE_RADIAL_DIMENSION", "LEADER", "MULTILEADER", "MLEADER",
    "TOLERANCE", "POINT", "VIEWPORT", "XLINE", "RAY", "ACAD_TABLE", "WIPEOUT",
}  # fmt: skip
FILLED = {"HATCH", "MPOLYGON"}
CURVES = {"LINE", "ARC", "CIRCLE", "ELLIPSE", "SPLINE", "LWPOLYLINE", "POLYLINE"}

PLAIN_NAMES = {
    "3DSOLID": "a 3D solid",
    "BODY": "a 3D body",
    "REGION": "a region",
    "IMAGE": "an image",
    "MESH": "a 3D mesh",
    "3DFACE": "3D faces",
    "MLINE": "multilines",
    "INSERT": "a block we can't open",
    "SOLID": "filled shapes",
    "TRACE": "filled shapes",
}

# $INSUNITS codes: the closest unit the contract has a name for, and its exact size in inches.
UNITS: dict[int, tuple[Units, float]] = {
    units.IN: ("in", 1.0),
    units.FT: ("ft", 12.0),
    units.YD: ("ft", 36.0),
    units.MM: ("mm", 1 / 25.4),
    units.CM: ("cm", 10 / 25.4),
    units.DM: ("cm", 100 / 25.4),
    units.M: ("m", 1000 / 25.4),
    units.KM: ("m", 1e6 / 25.4),
    units.MI: ("ft", 63360.0),
    8: ("in", 1e-6),  # microinches
    9: ("in", 1e-3),  # mils
    13: ("mm", 1e-3 / 25.4),  # microns
}
# Repairs ezdxf makes that can remove or change something the customer drew.
DAMAGED = {
    AuditError.REMOVED_INVALID_GRAPHIC_ENTITY,
    AuditError.REMOVED_ENTITY_WITH_INVALID_OWNER_HANDLE,
    AuditError.UNDEFINED_BLOCK,
    AuditError.UNDEFINED_BLOCK_NAME,
    AuditError.INVALID_BLOCK_REFERENCE_CYCLE,
    AuditError.INVALID_FLOATING_POINT_VALUE,
    AuditError.INVALID_EXTRUSION_VECTOR,
    AuditError.INVALID_MAJOR_AXIS,
    AuditError.INVALID_ELLIPSE_RATIO,
    AuditError.INVALID_SPLINE_DEFINITION,
    AuditError.INVALID_SPLINE_CONTROL_POINT_COUNT,
    AuditError.INVALID_SPLINE_FIT_POINT_COUNT,
    AuditError.INVALID_SPLINE_KNOT_VALUE_COUNT,
    AuditError.INVALID_SPLINE_WEIGHT_COUNT,
}


@dataclass
class Curve:
    points: np.ndarray
    length: float
    layer: str

    @property
    def closed(self) -> bool:
        return bool(np.hypot(*(self.points[0] - self.points[-1])) < SAME_POINT)


@dataclass
class Loop:
    polygon: Polygon
    length: float


@dataclass
class BendLine:
    pieces: MultiLineString
    length: float  # inside the part, without cutouts
    direction: str | None


def read(path: Path, units_override: str | None = None) -> Analysis:
    document, damaged = _open(path)
    result, scale = _units(document, units_override)
    curves: list[Curve] = []
    bend_curves: list[Curve] = []
    problem = None
    try:
        if damaged:
            raise Unsupported(
                "low_confidence",
                "Part of this DXF file is damaged, so something may be missing. "
                "Export it again, or we'll check it by hand.",
            )
        cut_curves, others, annotated = _collect(document, scale, result)
        curves = [c for c in cut_curves if not BEND_LAYER.search(c.layer)]
        bend_curves = [c for c in cut_curves if BEND_LAYER.search(c.layer)]
        _measure(curves, bend_curves, others, annotated, result)
    except Unsupported as error:
        problem = error.warning
    except Exception:
        # The file opened, so it isn't broken. It is only beyond what we can measure.
        log.exception("measuring failed")
        problem = Unsupported(
            "low_confidence", "We couldn't measure this drawing reliably, so we need to check it."
        ).warning
    if problem:
        if problem.at:
            # Tell customers where to look in the units their CAD program shows them.
            x, y = (f"{v / scale:.4g}" for v in problem.at[:2])
            unit = f" {result.units}" if result.units_source == "file" else ""
            problem.message += f" Look near X {x}, Y {y}{unit}."
            problem.at = None  # The contract wants 3D preview coordinates, and there is none.
        result.make_unsupported(problem)
        points = [c.points for c in (*curves, *bend_curves)]
        if points:
            width, height = np.ptp(np.vstack(points), axis=0)
            result.size = (float(width), float(height), 0.0)
        result.svg, result.svg_view = svg(
            [], [c.points for c in curves], [c.points for c in bend_curves]
        )
    return result


def _open(path: Path) -> tuple[Drawing, bool]:
    """The drawing, and whether opening it meant repairing geometry."""
    head = path.read_bytes()[:64]
    if head.startswith(b"AC10"):
        raise Unreadable("This is a DWG file. Save it as DXF and upload it again.")
    try:
        if head.startswith(b"AutoCAD Binary DXF"):
            document = ezdxf.readfile(path)
            auditor = document.audit()
        else:
            document, auditor = recover.readfile(path)
    except (OSError, ezdxf.DXFError, ValueError, KeyError, IndexError, TypeError) as error:
        raise Unreadable(
            "This file couldn't be opened as a DXF file. Try exporting it again as DXF R2010."
        ) from error
    if len(document.modelspace()) == 0:
        raise Unreadable("This DXF file has nothing drawn in it.", "file_empty")
    problems = {entry.code for entry in (*auditor.errors, *auditor.fixes)}
    return document, bool(problems & DAMAGED)


def _units(document: Drawing, override: str | None) -> tuple[Analysis, float]:
    """The result to fill in, and the factor from drawing units to inches."""
    if override:
        scale = 1.0 if override == "in" else 1 / 25.4
        return Analysis(units=override, units_source="override"), scale
    code = document.header.get("$INSUNITS", 0)
    if code in UNITS:
        name, scale = UNITS[code]
        return Analysis(units=name, units_source="file"), scale
    result = Analysis(units="in", units_source="assumed")
    reason = "This file uses units we don't know." if code else "This file doesn't say its units."
    result.warn(
        "units_assumed",
        "warning",
        f"{reason} We assumed inches, so check the size.",
    )
    return result, 1.0


def _collect(
    document: Drawing, scale: float, result: Analysis
) -> tuple[list[Curve], list[Curve], bool]:
    """The lines to cut or bend, those left out, and whether the drawing has anything else."""
    layers = {layer.dxf.name.lower(): layer for layer in document.layers}

    def left_out(entity: DXFEntity, layer: str) -> str | None:
        if GENERATED_LAYER.search(layer):
            return "generated"
        settings = layers.get(layer.lower())
        if entity.dxf.get("invisible", 0) or (settings and settings.is_frozen()):
            return "hidden"
        # Turning a layer off doesn't hide a block's own parts on other layers. Freezing it does.
        if settings and settings.is_off() and entity.dxftype() != "INSERT":
            return "hidden"
        return "helper" if HELPER_LAYER.search(layer) else None

    curves: list[Curve] = []
    others: list[Curve] = []
    notes = text = hidden = 0
    heights: list[float] = []
    for entity, layer, reason in _explode(document.modelspace(), left_out):
        kind = entity.dxftype()
        if reason:
            hidden += reason == "hidden"
            notes += reason != "hidden"
            if reason != "generated":
                others += _outlines(entity, layer, scale)
        elif MARK_LAYER.search(layer):
            raise Unsupported("other", "This drawing has engraving, which needs a custom quote.")
        elif kind in TEXT:
            text += 1
        elif kind in HARMLESS:
            notes += 1
        elif kind in FILLED:
            notes += 1
            others += _outlines(entity, layer, scale)
        elif kind not in CURVES:
            raise Unsupported(
                "ignored_entities",
                f"This drawing contains {_plain(kind)}, which we can't measure. "
                "Export the outline as lines and arcs.",
            )
        else:
            for points, length in _flatten(entity, scale):
                heights += [float(points[:, 2].min()), float(points[:, 2].max())]
                curves.append(Curve(points[:, :2], length, layer))

    if text:
        result.warn(
            "text_not_outlined",
            "warning",
            "This drawing has text that won't be cut. Convert it to outlines if it should be.",
        )
    if hidden:
        result.warn(
            "ignored_entities",
            "warning",
            "We left out hidden objects in this drawing. If they should be cut, show their layers "
            "and export the file again.",
        )
    if notes:
        result.warn(
            "ignored_entities", "info", "We left out notes, dimensions and construction lines."
        )
    if heights and max(heights) - min(heights) > 1e-3:
        raise Unsupported(
            "other", "This drawing isn't flat. Export a flat outline, or upload a STEP file."
        )
    curves = [c for c in curves if c.length > 0]
    if not curves:
        raise Unsupported("no_cut_geometry", "This drawing has no lines to cut.")
    return curves, others, bool(notes or text or hidden)


def _outlines(entity: DXFEntity, layer: str, scale: float) -> list[Curve]:
    """The lines of something left out, to see whether it may matter."""
    kind = entity.dxftype()
    if kind in FILLED:
        paths = ezdxf.path.from_hatch(entity)
        drawn = [np.array([tuple(p) for p in path.flattening(1e-3 / scale)]) for path in paths]
        lines = [(np.vstack([points, points[:1]]) * scale, 0.0) for points in drawn if len(points)]
    elif kind in CURVES:
        try:
            lines = list(_flatten(entity, scale))
        except Unsupported:  # Such as a 3D mesh on a hidden layer.
            return []
    else:
        return []
    return [Curve(points[:, :2], length, layer) for points, length in lines]


def _plain(kind: str) -> str:
    return PLAIN_NAMES.get(kind, "an object")


def _explode(
    entities: Iterable[DXFEntity], left_out: Callable[[DXFEntity, str], str | None]
) -> Iterator[tuple[DXFEntity, str, str | None]]:
    """Every entity, also inside blocks, with its layer and why it is left out, if it is."""
    count = 0
    stack = [(entity, entity.dxf.get("layer", "0"), 0, None) for entity in reversed(list(entities))]
    while stack:
        entity, layer, depth, reason = stack.pop()
        reason = reason or left_out(entity, layer)
        count += 1
        if count > MAX_ENTITIES:
            raise Unsupported("other", "This drawing is too detailed for an instant price.")
        if entity.dxftype() != "INSERT" or depth >= MAX_NESTING:
            yield entity, layer, reason
            continue
        copies = entity.dxf.get("row_count", 1) * entity.dxf.get("column_count", 1)
        if copies > MAX_ENTITIES:
            raise Unsupported("other", "This drawing is too detailed for an instant price.")
        block = entity.block()
        if reason and (block is None or block.block.is_xref):
            yield entity, layer, reason
            continue
        if block is None or block.block.is_xref:
            raise Unsupported(
                "ignored_entities",
                "This drawing uses another file that wasn't uploaded. "
                "Bind the external reference and export the file again.",
            )
        for insert in entity.multi_insert() if copies > 1 else [entity]:
            failed: list[str] = []
            children = list(
                insert.virtual_entities(
                    skipped_entity_callback=lambda e, reason, failed=failed: failed.append(reason)
                )
            )
            if failed:
                yield entity, layer, reason
            for child in children:
                own = child.dxf.get("layer", "0")
                # Layer 0 inside a block means "whatever layer the block is on".
                stack.append((child, layer if own == "0" else own, depth + 1, reason))
                if len(stack) > MAX_ENTITIES:
                    raise Unsupported("other", "This drawing is too detailed for an instant price.")


def _flatten(entity: DXFEntity, scale: float) -> Iterator[tuple[np.ndarray, float]]:
    """3D points in inches along a curve, and the curve's exact length."""
    kind = entity.dxftype()
    if kind in ("LWPOLYLINE", "POLYLINE"):
        if kind == "POLYLINE" and not (entity.is_2d_polyline or entity.is_3d_polyline):
            raise Unsupported("other", "This drawing contains a 3D surface, not a flat outline.")
        for piece in entity.virtual_entities():
            yield from _flatten(piece, scale)
        return
    if kind == "LINE":
        points = np.array([entity.dxf.start, entity.dxf.end], float) * scale
    elif kind in ("ARC", "CIRCLE"):
        radius = abs(entity.dxf.radius) * scale
        start, sweep = 0.0, 2 * math.pi
        if kind == "ARC":
            start = math.radians(entity.dxf.start_angle)
            sweep = math.radians((entity.dxf.end_angle - entity.dxf.start_angle) % 360) or sweep
        if not 0 < radius < MAX_RADIUS:
            raise Unsupported(
                "low_confidence", "This drawing has a circle or arc with an impossible radius."
            )
        step = 2 * math.acos(max(1 - FLATNESS / radius, 0.9))
        angles = start + np.linspace(0, sweep, max(math.ceil(sweep / step), 8) + 1)
        center = entity.dxf.center
        local = np.c_[
            center.x * scale + radius * np.cos(angles),
            center.y * scale + radius * np.sin(angles),
            np.full(len(angles), center.z * scale),
        ]
        ocs = entity.ocs()
        points = np.array([tuple(ocs.to_wcs(p)) for p in local]) if ocs.transform else local
        yield points, radius * sweep
        return
    else:
        points = np.array([tuple(p) for p in entity.flattening(FLATNESS / scale)]) * scale
    if len(points) > 1 and np.isfinite(points).all():
        yield points, float(np.linalg.norm(np.diff(points, axis=0), axis=1).sum())


def _measure(
    curves: list[Curve],
    bend_curves: list[Curve],
    others: list[Curve],
    annotated: bool,
    result: Analysis,
) -> None:
    loops = _loops(_without_duplicates(curves, result), result)
    if not loops:
        raise Unsupported(
            "no_cut_geometry",
            "This drawing has bend lines but no outline. Put the outline on its own layer.",
        )
    part = _nest(loops)
    _check_border(part, annotated, result)
    _check_left_out(part, others, result)
    result.area = part.area
    result.cut_length = sum(loop.length for loop in loops)
    result.cut_starts = len(loops)
    result.holes = classify_holes([Polygon(ring) for ring in part.interiors])
    result.flat_size, turn = blank_size(part)
    result.size = (*result.flat_size, 0.0)

    lines = _bend_lines(bend_curves, part)
    result.kind = "bent" if lines else "flat"
    result.bends = [Bend(None, None, b.length, b.direction) for b in lines]

    result.check_scale()
    part, *folds = (
        shapely.affinity.rotate(shape, turn, origin=(0, 0), use_radians=True)
        for shape in (part, *(b.pieces for b in lines))
    )
    place_bends(result, part, [[np.asarray(p.coords) for p in fold.geoms] for fold in folds])
    result.nominal_thickness = NOMINAL_THICKNESS
    result.build_glb = lambda: extrude(part, NOMINAL_THICKNESS)


def _without_duplicates(curves: list[Curve], result: Analysis) -> list[Curve]:
    """Drop lines drawn twice, which would double the cutting price."""
    kept: list[Curve] = []
    buckets: dict[tuple[int, ...], list[Curve]] = {}
    for curve in curves:
        middle = curve.points.mean(axis=0) if curve.closed else _halfway(curve.points)
        cell = np.floor(middle / 0.01).astype(int)
        near = [
            other
            for dx in (-1, 0, 1)
            for dy in (-1, 0, 1)
            for other in buckets.get((cell[0] + dx, cell[1] + dy), [])
        ]
        if any(_same_curve(curve, other) for other in near):
            continue
        buckets.setdefault((cell[0], cell[1]), []).append(curve)
        kept.append(curve)
    if len(kept) < len(curves):
        result.warn(
            "duplicate_geometry",
            "info",
            "Some lines were drawn twice on top of each other. We counted them once.",
        )
    return kept


def _halfway(points: np.ndarray) -> np.ndarray:
    return np.asarray(LineString(points).interpolate(0.5, normalized=True).coords[0])


def _same_curve(a: Curve, b: Curve) -> bool:
    # Next to each other, two very short lines are also "close". That doesn't make them copies.
    tolerance = min(2 * SAME_POINT, 0.1 * a.length)
    if abs(a.length - b.length) > tolerance or a.closed != b.closed:
        return False
    distance = shapely.hausdorff_distance(LineString(a.points), LineString(b.points))
    return bool(distance < tolerance)


def _loops(curves: list[Curve], result: Analysis) -> list[Loop]:
    """Join curves end to end into closed outlines."""
    loops = [_loop([c.points], c.length) for c in curves if c.closed and c.length > SAME_POINT]
    pieces = [c for c in curves if not c.closed]
    if not pieces:
        return loops
    ends = np.array([p for c in pieces for p in (c.points[0], c.points[-1])])
    joint = _joints(ends, result)
    at_joint: dict[int, list[int]] = {}
    for end, name in enumerate(joint):
        at_joint.setdefault(name, []).append(end)
    for meeting in at_joint.values():
        if len(meeting) > 2:
            raise Unsupported(
                "self_intersection",
                "More than two lines meet at one point, so we can't tell what to cut.",
                _at(ends[meeting[0]]),
            )

    unused = set(range(len(pieces)))
    while unused:
        first = min(unused)
        end, chain, length = 2 * first, [], 0.0
        while True:
            piece = end // 2
            unused.discard(piece)
            points = pieces[piece].points
            chain.append(points if end % 2 == 0 else points[::-1])
            length += pieces[piece].length
            leaving = end ^ 1
            end = next(e for e in at_joint[joint[leaving]] if e != leaving)
            if end // 2 == first:
                break
        loops.append(_loop(chain, length))
    return loops


def _joints(ends: np.ndarray, result: Analysis) -> list[int]:
    """Name the point each curve end sits on. Ends that meet share a name."""
    tree = STRtree(shapely.points(ends))
    name = list(range(len(ends)))

    def find(i: int) -> int:
        while name[i] != i:
            name[i] = name[name[i]]
            i = name[i]
        return i

    for a, b in tree.query(shapely.points(ends), "dwithin", SAME_POINT).T:
        name[find(int(a))] = find(int(b))
    counts = Counter(find(i) for i in range(len(ends)))
    loose = [i for i in range(len(ends)) if counts[find(i)] == 1]
    if not loose:
        return [find(i) for i in range(len(ends))]

    # Close tiny breaks, but only where two loose ends have no other partner.
    points = shapely.points(ends[loose])
    partners: dict[int, set[int]] = {i: set() for i in loose}
    for a, b in STRtree(points).query(points, "dwithin", MAX_GAP).T:
        if a != b:
            partners[loose[a]].add(loose[b])
    for i in loose:
        if len(partners[i]) != 1 or partners[next(iter(partners[i]))] != {i}:
            raise Unsupported(
                "open_contour",
                "The outline has a gap, so we can't tell what to cut. "
                "If this is a bend line, put it on a layer named BEND.",
                _at(ends[i]),
            )
    for i in loose:
        name[find(i)] = find(next(iter(partners[i])))
    result.warn("open_contour", "info", "The outline had tiny gaps, which we closed.")
    return [find(i) for i in range(len(ends))]


def _at(point) -> Point:
    return float(point[0]), float(point[1]), 0.0


def _loop(chain: list[np.ndarray], length: float) -> Loop:
    points = np.vstack(chain)
    # Where two curves join, their ends differ by rounding. Left in, that hair of a step back can
    # make a good outline look as if it crosses itself.
    step = np.hypot(*np.diff(points, axis=0).T)
    points = points[np.r_[True, step > SAME_POINT / 10]]
    if np.hypot(*(points[-1] - points[0])) < SAME_POINT:
        points = points[:-1]
    polygon = Polygon(points) if len(points) > 2 else None
    if polygon is None or polygon.area < SAME_POINT**2:
        raise Unsupported("self_intersection", "A line doubles back on itself.", _at(points[0]))
    if not polygon.is_valid:
        raise Unsupported("self_intersection", "An outline crosses itself.", _at(points[0]))
    return Loop(polygon, length)


def _nest(loops: list[Loop]) -> Polygon:
    """One outline with holes, or Unsupported."""
    polygons = [loop.polygon for loop in loops]
    rings = [p.exterior for p in polygons]
    touching = STRtree(rings).query(rings, "intersects")
    for a, b in touching.T:
        if a < b:
            raise Unsupported(
                "self_intersection",
                "Two outlines touch or cross.",
                _at(polygons[b].exterior.coords[0]),
            )
    outer = max(polygons, key=lambda p: p.area)
    holes = [p for p in polygons if p is not outer]
    inside = STRtree(holes).query(outer, "contains") if holes else []
    nested = STRtree(holes).query(holes, "contains_properly").T if holes else []
    if len(inside) < len(holes) or len(nested):
        raise Unsupported(
            "multiple_parts",
            "This drawing has more than one part, or a border around the part. "
            "Upload one file for each part, with only its cut lines.",
        )
    return Polygon(outer.exterior, [p.exterior for p in holes])


def _check_border(part: Polygon, annotated: bool, result: Analysis) -> None:
    """A rectangle around a single shape may be a plate with a window, or a sheet border."""
    around = Polygon(part.exterior)
    if len(part.interiors) != 1 or around.area < 0.999 * around.minimum_rotated_rectangle.area:
        return
    window = classify_holes([Polygon(part.interiors[0])])[0]
    window_area = Polygon(part.interiors[0]).area
    if window.shape != "other" and window_area < 0.1 * around.area:
        return  # An ordinary plate with a hole.
    if annotated:
        raise Unsupported(
            "multiple_parts",
            "This drawing looks like a part inside a border with notes. "
            "Upload only the part's cut lines.",
        )
    result.warn(
        "multiple_parts",
        "warning",
        "We read the outer rectangle as the part and the shape inside it as a cutout. "
        "If the rectangle is only a border, remove it and upload the file again.",
    )


def _check_left_out(part: Polygon, others: list[Curve], result: Analysis) -> None:
    """Never price a part without something that may be a cutout or a bend.

    That is anything on a bend layer, any closed shape, and any line that runs from edge to edge.
    """
    metal = part.buffer(-2e-3)  # An outline drawn again on another layer doesn't count.
    middle = Polygon(part.exterior).buffer(-0.02)
    shapely.prepare(metal)
    # Meet at 0.001 in, so that a square drawn as four lines is one closed shape.
    lines = [LineString(np.round(c.points, 3)) for c in others]
    if not any(metal.intersects(line) for line in lines):
        return
    suspects = [line for c, line in zip(others, lines, strict=True) if BEND_LAYER.search(c.layer)]
    merged = shapely.line_merge(MultiLineString([line for line in lines if line.length > 0]))
    for line in shapely.get_parts(merged):
        ends = shapely.points(shapely.get_coordinates(line)[[0, -1]])
        if line.is_closed or not middle.intersects(ends).any():
            suspects.append(line)
    for line in suspects:
        if metal.intersects(line):
            raise Unsupported(
                "ignored_entities",
                "This drawing has a filled area, or lines on a hidden or construction layer, that "
                "may be a cutout or a bend. Move cutouts to the outline's layer and bend lines to "
                "a layer named BEND, and delete the rest.",
                _at(metal.intersection(line).representative_point().coords[0]),
            )
    result.warn(
        "ignored_entities",
        "warning",
        "There are construction lines on the part that won't be cut or bent.",
    )


def _direction(layer: str) -> str | None:
    if layer.lower() == "iv_bend":  # Inventor's name for bends up. Down is IV_BEND_DOWN.
        return "up"
    words = {word.lower() for word in re.findall(r"[A-Z]?[a-z]+|[A-Z]+", layer)}
    return next(iter(words), None) if len(words := words & {"up", "down"}) == 1 else None


def _bend_lines(curves: list[Curve], part: Polygon) -> list[BendLine]:
    """Straight bend lines, with the dashes and pieces of one bend joined."""
    groups: list[tuple[np.ndarray, np.ndarray, list[np.ndarray], str | None]] = []
    for curve in curves:
        points = curve.points
        span = points[-1] - points[0]
        size = float(np.hypot(*span))
        if size < SAME_POINT or curve.length - size > 1e-3:
            raise Unsupported("unsupported_bend", "This drawing has a curved bend line.")
        heading = span / size
        direction = _direction(curve.layer)
        for start, along, members, kind in groups:
            normal = np.array([-along[1], along[0]])
            if kind == direction and np.abs((points - start) @ normal).max() < 2e-3:
                members.append(points)
                break
        else:
            groups.append((points[0], heading, [points], direction))

    lines = []
    for start, along, members, direction in groups:
        spans = sorted(sorted(((m - start) @ along)[[0, -1]].tolist()) for m in members)
        pieces = MultiLineString(
            [[start + low * along, start + high * along] for low, high in _join_dashes(spans)]
        )
        inside = part.buffer(1e-3).intersection(pieces).length
        if inside < 0.05 * pieces.length or inside < 0.01:
            raise Unsupported("low_confidence", "This drawing has a bend line outside the part.")
        lines.append(BendLine(pieces, inside, direction))
    return lines


def _join_dashes(spans: list[list[float]]) -> list[list[float]]:
    """Join the dashes of one bend, but not two tabs that happen to bend on the same line."""
    longest = max(high - low for low, high in spans)
    joined, last = [spans[0]], spans[0][1] - spans[0][0]
    for low, high in spans[1:]:
        # A gap in a dashed line is shorter than the dashes beside it, except between two dots.
        beside = max(last, high - low)
        if low - joined[-1][1] <= (longest if beside < DOT else beside):
            joined[-1][1] = max(joined[-1][1], high)
        else:
            joined.append([low, high])
        last = high - low
    return joined
