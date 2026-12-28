"""What the geometry code hands back, in the shape contracts/cad-reader defines."""

from collections.abc import Callable
from dataclasses import dataclass, field
from functools import cached_property
from typing import Any, Literal

Severity = Literal["info", "warning", "blocking"]
Point = tuple[float, float, float]
Line = tuple[tuple[float, float], tuple[float, float]]
# Parts outside this range, in inches at their longest, are often in the wrong units. No limit can
# catch every mix-up, so the store shows the size too.
SMALLEST, LARGEST = 0.5, 240.0

Units = Literal["in", "ft", "mm", "cm", "m"]


@dataclass
class Warning:
    code: str
    severity: Severity
    message: str
    at: Point | None = None


class Unreadable(Exception):
    """The file itself is broken. Becomes a 422; the message is shown to the customer."""

    def __init__(self, message: str, code: str = "file_unreadable"):
        super().__init__(message)
        self.code = code
        self.message = message


class Unsupported(Exception):
    """The file opens but can't be measured reliably, so it goes to a custom quote."""

    def __init__(self, code: str, message: str, at: Point | None = None):
        super().__init__(message)
        self.warning = Warning(code, "blocking", message, at)


@dataclass
class Bend:
    angle_deg: float | None
    inside_radius: float | None
    length: float
    direction: Literal["up", "down"] | None
    line: Line | None = None  # its ends in the SVG's coordinates
    flange: float | None = None  # None when it can't be measured
    cutout_distance: float | None = None  # None when the part has no cutouts


@dataclass
class Hole:
    shape: Literal["round", "slot", "other"]
    width: float


@dataclass
class Tube:
    profile: Literal["round", "square", "rect"]
    width: float
    height: float
    wall: float
    corner_radius: float | None
    length: float
    angled_ends: int


@dataclass
class Analysis:
    """Every length is in inches."""

    units: Units
    units_source: Literal["file", "override", "assumed"]
    kind: Literal["flat", "bent", "tube", "unsupported"] = "unsupported"
    size: tuple[float, float, float] = (0.0, 0.0, 0.0)
    flat_size: tuple[float, float] | None = None
    thickness: float | None = None
    area: float | None = None
    volume: float | None = None
    cut_length: float | None = None
    cut_starts: int | None = None
    holes: list[Hole] = field(default_factory=list)
    bends: list[Bend] = field(default_factory=list)
    tube: Tube | None = None
    nominal_thickness: float | None = None
    warnings: list[Warning] = field(default_factory=list)
    svg: str | None = None
    svg_view: tuple[float, float, float, float] | None = None
    # Building the 3D preview can be slow, so it waits until the measurements are safe.
    build_glb: Callable[[], bytes] | None = None

    @cached_property
    def glb(self) -> bytes | None:
        return self.build_glb() if self.build_glb else None

    def warn(self, code: str, severity: Severity, message: str, at: Point | None = None) -> None:
        self.warnings.append(Warning(code, severity, message, at))

    def check_scale(self) -> None:
        """Point out a size that suggests the wrong units, unless the customer just chose them."""
        longest = max(self.size)
        if self.units_source != "override" and not SMALLEST < longest < LARGEST:
            self.warn(
                "scale_suspicious",
                "warning",
                f"This part measures {longest:.4g} in at its longest. Check that the units are "
                "right.",
            )

    def make_unsupported(self, reason: Warning) -> None:
        """Drop every measurement a price could be built from."""
        self.kind = "unsupported"
        self.flat_size = self.thickness = self.area = self.tube = None
        self.cut_length = self.cut_starts = None
        self.holes, self.bends = [], []
        self.warnings.append(reason)

    def to_contract(self) -> dict[str, Any]:
        """The contract's `analysis` object. Its preview flags say which ones to expect."""
        return {
            "kind": self.kind,
            "units": {"used": self.units, "source": self.units_source},
            "sizeIn": [_round(v) for v in sorted(self.size, reverse=True)],
            "flatSizeIn": self.flat_size
            and [_round(v) for v in sorted(self.flat_size, reverse=True)],
            "thicknessIn": _round(self.thickness),
            "areaSqIn": _round(self.area),
            "volumeCuIn": _round(self.volume),
            "cutLengthIn": _round(self.cut_length),
            "cutStarts": self.cut_starts,
            "holes": _group_holes(self.holes),
            "bends": [_bend(b) for b in self.bends],
            "tube": self.tube
            and {
                "profile": self.tube.profile,
                "widthIn": _round(self.tube.width),
                "heightIn": _round(self.tube.height),
                "wallIn": _round(self.tube.wall),
                "cornerRadiusIn": _round(self.tube.corner_radius),
                "lengthIn": _round(self.tube.length),
                "angledEnds": self.tube.angled_ends,
            },
            "previews": {
                "glb": self.build_glb is not None,
                "svg": self.svg is not None,
                "nominalThicknessIn": self.nominal_thickness,
                "svgViewBox": self.svg_view and [_round(v) for v in self.svg_view],
            },
            "warnings": [
                {
                    "code": w.code,
                    "severity": w.severity,
                    "message": w.message,
                    "at": w.at and [round(float(v), 4) for v in w.at],
                }
                for w in self.warnings
            ],
        }


def _bend(bend: Bend) -> dict[str, Any]:
    body = {
        "angleDeg": None if bend.angle_deg is None else round(bend.angle_deg, 2),
        "insideRadiusIn": _round(bend.inside_radius),
        "lengthIn": _round(bend.length),
        "direction": bend.direction,
        "line": bend.line and [[_round(v) for v in end] for end in bend.line],
    }
    # The contract tells "couldn't measure" from "no cutouts" by leaving the fields out.
    if bend.flange is not None:
        body["flangeIn"] = _round(bend.flange)
        body["cutoutDistanceIn"] = _round(bend.cutout_distance)
    return body


def _round(value: float | None) -> float | None:
    if value is None:
        return None
    # Zero has a meaning of its own, so a tiny measurement keeps its digits instead.
    if 1e-9 < abs(value) < 1e-3:
        return float(f"{value:.3g}")
    return round(float(value), 4)


def _group_holes(holes: list[Hole]) -> list[dict[str, Any]]:
    groups: list[dict[str, Any]] = []
    for hole in sorted(holes, key=lambda h: (h.shape, h.width)):
        last = groups[-1] if groups else None
        # Rounding would otherwise put identical holes in separate groups.
        if last and last["shape"] == hole.shape and hole.width - last["minWidthIn"] < 5e-4:
            last["count"] += 1
        else:
            groups.append({"shape": hole.shape, "minWidthIn": _round(hole.width), "count": 1})
    return groups
