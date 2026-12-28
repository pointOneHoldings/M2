"""Opens STEP files and decides what kind of part they hold."""

import logging
import math
from pathlib import Path

import numpy as np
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
from .result import Analysis, Unreadable, Unsupported
from .solid import Solid

UNIT_MM = {
    "millimetre": 1.0,
    "centimetre": 10.0,
    "metre": 1000.0,
    "inch": 25.4,
    "inches": 25.4,
    "foot": 304.8,
    "mm": 1.0,
    "cm": 10.0,
    "m": 1000.0,
    "in": 25.4,
    "ft": 304.8,
}
MAX_FACES = 5000

log = logging.getLogger(__name__)


def read(path: Path, units_override: str | None = None) -> Analysis:
    if not path.read_bytes()[:4096].lstrip().startswith(b"ISO-10303-21"):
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
    try:
        whole = Solid(shape)
        points = whole.mesh_points
        low, high = points.min(axis=0), points.max(axis=0)
        result.size = tuple(float(v) for v in high - low)
        move = np.array([-(low[0] + high[0]) / 2, -(low[1] + high[1]) / 2, -low[2]])
        result.glb = whole.preview(np.eye(3), move)
    except Exception:
        log.exception("preview failed")


def _single_solid(shape: TopoDS_Shape) -> Solid:
    if _count(shape, TopAbs_FACE) > MAX_FACES:
        raise Unsupported("other", "This model is too detailed for an instant price.")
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
    known = {UNIT_MM[name] for name in names if name in UNIT_MM}
    file_mm = known.pop() if len(known) == 1 else None

    if override:
        result = Analysis(units=override, units_source="override")
        drawn_mm = file_mm or 1.0
        return result, (1.0 if override == "in" else 1 / 25.4) / drawn_mm
    if file_mm is None:
        result = Analysis(units="mm", units_source="assumed")
        result.warn(
            "units_assumed",
            "warning",
            "This file doesn't clearly say which units it uses. We assumed millimeters, "
            "so check the size.",
        )
    else:
        result = Analysis(units="in" if file_mm in (25.4, 304.8) else "mm", units_source="file")
    return result, 1 / 25.4
