"""Opens STEP files and decides what kind of part they hold."""

import logging
import math
import re
from pathlib import Path

import numpy as np
from OCP.Bnd import Bnd_Box
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.collections import Sequence_TCollection_AsciiString as Strings
from OCP.gp import gp_Pnt, gp_Trsf
from OCP.IFSelect import IFSelect_RetDone
from OCP.ShapeFix import ShapeFix_Shape
from OCP.ShapeUpgrade import ShapeUpgrade_UnifySameDomain
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_FACE, TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS_Shape

from . import sheet, tube
from .result import Analysis, Units, Unreadable, Unsupported, Warning
from .solid import Solid, vec

# Millimeters in each unit, by the names STEP files use.
UNITS: dict[str, tuple[Units, float]] = {
    "millimetre": ("mm", 1.0),
    "centimetre": ("cm", 10.0),
    "metre": ("m", 1000.0),
    "inch": ("in", 25.4),
    "inches": ("in", 25.4),
    "foot": ("ft", 304.8),
    "feet": ("ft", 304.8),
    "yard": ("ft", 914.4),
    "mm": ("mm", 1.0),
    "cm": ("cm", 10.0),
    "m": ("m", 1000.0),
    "in": ("in", 25.4),
    "ft": ("ft", 304.8),
}
# OpenCascade takes about 9 seconds to load a sheet with 1,000 holes, and three times that for
# twice as many. Past this, a quick custom quote beats a long wait that may fail.
MAX_FACES = 1000

TOO_DETAILED = Warning(
    "other", "blocking", "This model is too detailed for an instant price, so we need to check it."
)

log = logging.getLogger(__name__)


def read(path: Path, units_override: str | None = None) -> Analysis:
    content = path.read_bytes()
    if not content[:4096].lstrip().startswith(b"ISO-10303-21"):
        raise Unreadable(
            "This file isn't a STEP file. Export it from your CAD program as STEP AP214 or AP242."
        )
    reader = STEPControl_Reader()
    if reader.ReadFile(str(path)) != IFSelect_RetDone:
        raise Unreadable(
            "This file couldn't be opened as a STEP file. "
            "Try exporting it again as STEP AP214 or AP242."
        )
    result, scale = _units(reader, units_override)
    if any(w.severity == "blocking" for w in result.warnings):
        return result
    if len(re.findall(rb"=\s*(?:ADVANCED_FACE|FACE_SURFACE)\s*\(", content)) > MAX_FACES:
        # Turning it into shapes is the slow part, so stop before that.
        result.make_unsupported(TOO_DETAILED)
        return result
    reader.TransferRoots()
    if reader.NbShapes() == 0:
        raise Unreadable("This STEP file has no 3D shapes in it.", "file_empty")
    shape = reader.OneShape()
    if shape.IsNull() or _count(shape, TopAbs_FACE) == 0:
        raise Unreadable("This STEP file has no 3D shapes in it.", "file_empty")

    shrink = gp_Trsf()
    shrink.SetScale(gp_Pnt(0, 0, 0), scale)
    shape = BRepBuilderAPI_Transform(shape, shrink, True).Shape()
    analyze(shape, result)
    return result


def analyze(shape: TopoDS_Shape, result: Analysis) -> None:
    """Fill in `result` for a shape already in inches."""
    try:
        solid = _single_solid(shape)
        result.volume = solid.volume
        _measure(solid, result)
        result.check_scale()
        return
    except Unsupported as error:
        problem = error.warning
    except Exception:
        # The file opened, so it isn't broken. It is only beyond what we can measure.
        log.exception("measuring failed")
        problem = Unsupported(
            "low_confidence", "We couldn't measure this part reliably, so we need to check it."
        ).warning

    result.make_unsupported(problem)
    faces = _count(shape, TopAbs_FACE)
    bounds = Bnd_Box()
    if faces <= MAX_FACES / 10:
        BRepBndLib.AddOptimal_s(shape, bounds, False, False)
    else:  # Slightly generous, and much faster.
        BRepBndLib.Add_s(shape, bounds, False)
    if bounds.IsVoid():
        return
    low, high = vec(bounds.CornerMin()), vec(bounds.CornerMax())
    result.size = tuple(float(v) for v in high - low)
    if faces <= MAX_FACES:
        move = np.array([-(low[0] + high[0]) / 2, -(low[1] + high[1]) / 2, -low[2]])
        result.build_glb = lambda: Solid(shape).preview(np.eye(3), move)


def _single_solid(shape: TopoDS_Shape) -> Solid:
    faces = _count(shape, TopAbs_FACE)
    if faces > MAX_FACES:
        # An assembly can repeat one part many times, which its text doesn't show.
        raise Unsupported(TOO_DETAILED.code, TOO_DETAILED.message)
    solids = _count(shape, TopAbs_SOLID)
    if solids == 0:
        raise Unsupported(
            "not_sheet_or_tube",
            "This file has surfaces but no solid body. Export the part as a solid.",
        )
    if solids > 1:
        raise Unsupported(
            "multiple_parts",
            f"This file has {solids} separate bodies. Upload one file for each part.",
        )
    if _count(TopExp_Explorer(shape, TopAbs_SOLID).Current(), TopAbs_FACE) < faces:
        raise Unsupported(
            "multiple_parts",
            "This file has loose surfaces next to the solid part. Export only the part itself.",
        )
    return _clean(shape)


def _measure(solid: Solid, result: Analysis) -> None:
    tube_problem = sheet_problem = None
    tube_reading = sheet_reading = None
    try:
        tube_reading = tube.recognize(solid)
    except Unsupported as error:
        tube_problem = error
    try:
        sheet_reading = sheet.recognize(solid)
    except Unsupported as error:
        sheet_problem = error

    if tube_reading and sheet_reading:
        # A ring is both a very short tube and a flat plate with a hole.
        length, across = tube_reading.tube.length, tube_reading.tube.width
        if length <= tube_reading.tube.wall or (length <= 1.0 and length < across / 2):
            tube_reading = None
        else:
            sheet_reading = None
    if tube_reading:
        tube.measure(solid, tube_reading, result)
    elif sheet_reading:
        sheet.measure(solid, sheet_reading, result)
    else:
        # A disc with a countersink looks a bit like a tube too. Give the reason that fits a sheet
        # when only a feature keeps it from being one.
        if sheet_problem.warning.code in ("beveled_edge", "non_through_feature"):
            raise sheet_problem
        raise tube_problem or sheet_problem


def _clean(shape: TopoDS_Shape) -> Solid:
    """Repair small export errors and merge faces that CAD programs split in half."""
    explorer = TopExp_Explorer(shape, TopAbs_SOLID)
    body = explorer.Current()
    if not BRepCheck_Analyzer(body).IsValid():
        fixer = ShapeFix_Shape(body)
        fixer.Perform()
        body = fixer.Shape()
        if not BRepCheck_Analyzer(body).IsValid() or _count(body, TopAbs_SOLID) != 1:
            raise Unsupported(
                "low_confidence", "This model has errors in its surfaces, so we need to check it."
            )
    merge = ShapeUpgrade_UnifySameDomain(body, True, True, True)
    merge.Build()
    merged = merge.Shape()
    if BRepCheck_Analyzer(merged).IsValid():
        body = merged
    solid = Solid(body)
    if not math.isfinite(solid.volume) or solid.volume <= 0:
        raise Unsupported(
            "low_confidence", "This model isn't a closed solid, so we need to check it."
        )
    return solid


def _count(shape: TopoDS_Shape, kind) -> int:
    explorer, count = TopExp_Explorer(shape, kind), 0
    while explorer.More():
        count += 1
        explorer.Next()
    return count


def _units(reader: STEPControl_Reader, override: str | None) -> tuple[Analysis, float]:
    """The result to fill in, and the factor from OpenCascade's millimeters to inches."""
    lengths, angles, solid_angles = Strings(), Strings(), Strings()
    reader.FileUnits(lengths, angles, solid_angles)
    names = {lengths.Value(i).ToCString().lower() for i in range(1, lengths.Length() + 1)}
    known = {UNITS[name] for name in names if name in UNITS}
    file_unit, file_mm = next(iter(known)) if len(known) == 1 else (None, 1.0)

    if override:
        result = Analysis(units=override, units_source="override")
        if names and file_unit is None:
            # OpenCascade already converted from units we can't name, or from several at once, so
            # there is no one correction.
            result.make_unsupported(
                Warning(
                    "low_confidence",
                    "blocking",
                    "This file mixes units or uses unusual ones, "
                    "so we need to check its size with you.",
                )
            )
            return result, 1 / 25.4
        return result, (1.0 if override == "in" else 1 / 25.4) / file_mm
    if file_unit is None:
        result = Analysis(units="mm", units_source="assumed")
        result.warn(
            "units_assumed",
            "warning",
            "This file doesn't clearly say which units it uses. We assumed millimeters, "
            "so check the size.",
        )
    else:
        result = Analysis(units=file_unit, units_source="file")
    return result, 1 / 25.4
