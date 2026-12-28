import time
from math import pi, sqrt

import pytest
from OCP.BRep import BRep_Builder
from OCP.BRepBuilderAPI import (
    BRepBuilderAPI_MakeEdge,
    BRepBuilderAPI_MakeFace,
    BRepBuilderAPI_MakeWire,
)
from OCP.BRepPrimAPI import BRepPrimAPI_MakePrism
from OCP.gp import gp_Ax2, gp_Dir, gp_Elips, gp_Pnt, gp_Vec
from OCP.TCollection import TCollection_AsciiString
from OCP.TopAbs import TopAbs_SHELL
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS_Compound

from cad_reader import step
from cad_reader.result import Unreadable

from .conftest import blocking, codes, without_markers
from .parts import (
    box,
    common,
    cone,
    cut,
    cylinder,
    fuse,
    rect_tube,
    round_tube,
    rounded_bar,
    sphere,
    strip,
    turn,
)

near = lambda value: pytest.approx(value, abs=2e-3)  # noqa: E731


def plate():
    """12 x 8 x 1/4 in, with four 1/2 in holes and a slot."""
    holes = [cylinder(0.25, 1, (x, y, -0.5)) for x in (1, 11) for y in (1, 7)]
    slot = [
        box(2.5, 0.5, 1, (4, 3.75, -0.5)),
        cylinder(0.25, 1, (4, 4, -0.5)),
        cylinder(0.25, 1, (6.5, 4, -0.5)),
    ]
    return cut(box(12, 8, 0.25), *holes, *slot)


@pytest.mark.parametrize("unit", ["INCH", "MM", "M"])
@pytest.mark.parametrize("turned", [False, True])
def test_flat_plate(read_step, unit, turned):
    shape = turn(plate(), (1, 2, 3), 37, (5, -3, 40)) if turned else plate()
    part = read_step(shape, unit)
    assert part["kind"] == "flat"
    assert part["units"] == {"used": {"INCH": "in", "MM": "mm", "M": "m"}[unit], "source": "file"}
    assert part["sizeIn"] == near([12, 8, 0.25])
    assert part["flatSizeIn"] == near([12, 8])
    assert part["thicknessIn"] == near(0.25)
    assert part["areaSqIn"] == near(96 - 5 * pi * 0.25**2 - 2.5 * 0.5)
    assert part["cutLengthIn"] == near(40 + 5 * pi * 0.5 + 5)
    assert part["cutStarts"] == 6
    assert part["holes"] == [
        {"shape": "round", "minWidthIn": 0.5, "count": 4},
        {"shape": "slot", "minWidthIn": 0.5, "count": 1},
    ]
    assert part["warnings"] == []


def test_units_override_reads_the_same_numbers_differently(read_step):
    # 10 x 5 x 0.5 mm, really meant as inches.
    small = box(10 / 25.4, 5 / 25.4, 0.5 / 25.4)
    part = read_step(small, "MM", "in")
    assert part["sizeIn"] == near([10, 5, 0.5])
    assert part["units"] == {"used": "in", "source": "override"}
    part = read_step(box(10, 5, 0.5), "INCH", "mm")
    assert part["sizeIn"] == near([10 / 25.4, 5 / 25.4, 0.5 / 25.4])


def test_hole_wall_split_in_halves(read_step):
    """Many CAD programs export each hole as two half cylinders."""
    halves = [common(cylinder(1, 1, (3, 3, -0.4)), box(2, 1, 1, (2, y, -0.4))) for y in (2, 3)]
    part = read_step(cut(box(6, 6, 0.2), *halves))
    assert part["cutStarts"] == 2
    assert part["cutLengthIn"] == near(24 + 2 * pi)
    assert part["holes"] == [{"shape": "round", "minWidthIn": 2.0, "count": 1}]


def test_flat_disc_with_a_hole_is_not_a_tube(read_step):
    part = read_step(cut(cylinder(1, 0.125), cylinder(0.5, 1, (0, 0, -0.5))))
    assert part["kind"] == "flat"
    assert part["thicknessIn"] == near(0.125)


def test_bent_bracket_matches_the_contract_example(read_step, example):
    part = read_step(strip([2.75, (90, 0.125), 1.75], 4, 0.125))
    expected = example("response.bent-step.json")["analysis"]
    assert without_markers(part) == expected


def test_bends_in_both_directions(read_step):
    shape = strip([2, (90, 0.1), 1, (-90, 0.1), 2.5, (45, 0.1), 1], 3, 0.1)
    part = read_step(turn(cut(shape, cylinder(0.2, 9, (1, 1, -1))), (1, 1, 0), 20))
    developed = 6.5 + (pi / 2 + pi / 2 + pi / 4) * 0.15
    assert part["flatSizeIn"] == near([developed, 3])
    assert part["areaSqIn"] == near(developed * 3 - pi * 0.04)
    assert part["cutLengthIn"] == near(2 * developed + 6 + 0.4 * pi)
    assert sorted(b["angleDeg"] for b in part["bends"]) == near([45, 90, 90])
    # Which way counts as up depends on the side the part rests on, but the pattern doesn't.
    directions = {b["direction"] for b in part["bends"] if b["angleDeg"] == 90}
    assert directions == {"up", "down"}


def test_cutout_across_a_bend_leaves_one_bend(read_step):
    shape = cut(strip([2.75, (90, 0.125), 1.75], 4, 0.125), box(2, 1, 2, (2, 1.5, -0.5)))
    part = read_step(shape)
    assert part["cutStarts"] == 2
    assert [b["lengthIn"] for b in part["bends"]] == near([3])


def test_square_tube_with_an_angled_end_matches_the_contract_example(read_step, example):
    waste = turn(box(9, 9, 9, (0, -1, 0)), (0, 1, 0), 45, (22, 0, 0))
    part = read_step(cut(rect_tube(2, 2, 24, 0.125), waste))
    assert without_markers(part) == example("response.tube-step.json")["analysis"]


@pytest.mark.parametrize("turned", [False, True])
def test_rectangular_tube_with_cutouts(read_step, turned):
    shape = cut(
        rect_tube(4, 2, 30, 0.125, 0.25),
        cylinder(0.25, 9, (5, 2, -1)),  # through both walls
        box(1, 1, 9, (10, 1, 1)),  # one wall
        box(2, 1, 1, (25, -0.1, -0.1)),  # around a corner
    )
    part = read_step(turn(shape, (1, 1, 1), 50) if turned else shape)
    assert part["kind"] == "tube"
    assert part["tube"] == {
        "profile": "rect",
        "widthIn": 4,
        "heightIn": 2,
        "wallIn": 0.125,
        "cornerRadiusIn": 0.25,
        "lengthIn": 30,
        "angledEnds": 0,
    }
    around = 12 - 8 * 0.25 + 2 * pi * 0.25
    corner = 2 * 2 + 2 * (2 * 0.65 + pi / 2 * 0.25)
    assert part["cutLengthIn"] == near(2 * around + 2 * pi * 0.5 + 4 + corner)
    assert part["cutStarts"] == 6
    assert {"shape": "round", "minWidthIn": 0.5, "count": 2} in part["holes"]


def test_round_tube(read_step):
    waste = turn(box(9, 9, 9, (0, -4, -4)), (0, 1, 0), 30, (22, 0, 0))
    part = read_step(cut(round_tube(2, 24, 0.125), waste, cylinder(0.25, 9, (5, 0, -4))))
    assert part["tube"]["profile"] == "round"
    assert part["tube"]["wallIn"] == near(0.125)
    assert part["tube"]["cornerRadiusIn"] is None
    assert part["tube"]["angledEnds"] == 1
    assert part["cutStarts"] == 4
    assert part["holes"] == [{"shape": "round", "minWidthIn": 0.5, "count": 2}]


def test_tube_end_around_the_wrap(read_step):
    """A notch where the angle around the tube jumps from 180 to -180 is still one cutout."""
    part = read_step(cut(rect_tube(2, 3, 20, 0.12), box(2, 1, 1, (8, -0.5, 1))))
    assert part["cutStarts"] == 3
    assert part["holes"] == [{"shape": "other", "minWidthIn": 1.0, "count": 1}]


def crossing_tabs():
    """Two walls whose side tabs would need the same piece of the sheet."""

    def bend(corner, along, length, quarter):
        ring = cut(cylinder(0.2, length, corner, along), cylinder(0.1, length, corner, along))
        return common(ring, box(*quarter[1], quarter[0]))

    return fuse(
        box(2, 2, 0.1),
        bend((2, 0, 0.2), (0, 1, 0), 2, ((2, 0, 0), (0.2, 2, 0.2))),
        box(0.1, 2, 2.8, (2.1, 0, 0.2)),
        bend((0, 2, 0.2), (1, 0, 0), 2, ((0, 2, 0), (2, 0.2, 0.2))),
        box(2, 0.1, 2.8, (0, 2.1, 0.2)),
        bend((2.3, 2, 0.3), (0, 0, 1), 1.1, ((2.1, 2, 0.3), (0.2, 0.2, 1.1))),
        box(1.7, 0.1, 1.1, (2.3, 2.1, 0.3)),
        bend((2, 2.3, 1.6), (0, 0, 1), 1.2, ((2, 2.1, 1.6), (0.2, 0.2, 1.2))),
        box(0.1, 1.7, 1.2, (2.1, 2.3, 1.6)),
    )


def beveled_tube():
    """Square tube with one end ground to 45 degrees all round, as for welding."""
    shape = rect_tube(2, 2, 24, 0.25)
    waste = turn(box(9, 4, 9, (-9, -1, -4.5)), (0, 1, 0), -45, (0.25, 0, 0))
    for _ in range(4):
        shape = turn(cut(shape, waste), (1, 0, 0), 90, (0, 2, 0))
    return shape


UNSUPPORTED = {
    "block": (lambda: box(4, 3, 2.25), "not_sheet_or_tube"),
    "cube": (lambda: box(4, 4, 4), "not_sheet_or_tube"),
    "ball": (lambda: sphere(2), "not_sheet_or_tube"),
    "solid bar": (lambda: cylinder(1, 10), "not_sheet_or_tube"),
    "countersink": (lambda: cut(plate(), cone(0.2, 0.45, 0.25, (3, 3, 0))), "beveled_edge"),
    "pocket": (lambda: cut(plate(), box(1, 1, 1, (8, 3, 0.125))), "non_through_feature"),
    "two bodies": (lambda: fuse(box(1, 1, 0.1), box(1, 1, 0.1, (3, 0, 0))), "multiple_parts"),
    "sharp bend": (
        lambda: fuse(box(3, 4, 0.125), box(0.125, 4, 2)),
        "unsupported_bend",
    ),
    "open channel": (
        lambda: cut(rect_tube(2, 2, 24, 0.125), box(30, 0.2, 1, (-1, 0.9, 1.5))),
        "unsupported_tube_profile",
    ),
    "uneven walls": (
        lambda: cut(box(20, 2, 2), box(22, 1.7, 1.6, (-1, 0.1, 0.2))),
        "unsupported_tube_profile",
    ),
    "beveled tube end": (beveled_tube, "beveled_edge"),
    "blind tube hole": (
        lambda: cut(rect_tube(4, 2, 30, 0.125, 0.25), cylinder(0.25, 0.06, (5, 2, 1.94))),
        "non_through_feature",
    ),
    "flat or bent": (lambda: strip([1, (90, 0.125), 1], 0.2, 0.125), "low_confidence"),
    "overlaps when unfolded": (crossing_tabs, "unsupported_bend"),
    "rounded solid": (lambda: rounded_bar(2, 2, 6, 0.3), "not_sheet_or_tube"),
}


@pytest.mark.parametrize("name", UNSUPPORTED)
def test_goes_to_custom_quote(read_step, name):
    build, code = UNSUPPORTED[name]
    part = read_step(build())
    assert part["kind"] == "unsupported"
    assert blocking(part) == [code]
    assert part["previews"]["glb"]


def test_a_crash_while_measuring_goes_to_custom_quote(read_step, monkeypatch):
    def explode(_):
        raise RuntimeError("Standard_Failure")

    monkeypatch.setattr(step.sheet, "recognize", explode)
    assert codes(read_step(plate())) == ["low_confidence"]


@pytest.mark.parametrize("content", [b"", b"hello", b"ISO-10303-21;\nHEADER;\ngarbage"])
def test_unreadable(tmp_path, content):
    path = tmp_path / "part.step"
    path.write_bytes(content)
    with pytest.raises(Unreadable):
        step.read(path)


def test_mitred_round_end_length(read_step):
    """A 45 degree cut through a round tube is an ellipse with sides R and R times root 2."""
    waste = turn(box(9, 9, 9, (0, -4, -4)), (0, 1, 0), 45, (20, 0, 0))
    part = read_step(cut(round_tube(2, 24, 0.1), waste))
    a, b = sqrt(2), 1.0
    h = ((a - b) / (a + b)) ** 2
    ellipse = pi * (a + b) * (1 + 3 * h / (10 + sqrt(4 - 3 * h)))
    assert part["cutLengthIn"] == near(2 * pi + ellipse)


def ellipse_post(at):
    """An elliptical post, which has a wall that is neither flat nor round."""
    curve = gp_Elips(gp_Ax2(gp_Pnt(*map(float, at)), gp_Dir(0, 0, 1)), 0.5, 0.25)
    wire = BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(curve).Edge()).Wire()
    return BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(wire).Face(), gp_Vec(0, 0, 9)).Shape()


def test_elliptical_cutouts(read_step):
    rounded_plate = turn(rounded_bar(6, 4, 0.25, 0.5), (0, 1, 0), 90)
    part = read_step(cut(rounded_plate, ellipse_post((2, 3, -4))))
    assert (part["kind"], part["cutStarts"]) == ("flat", 2)
    part = read_step(cut(strip([4, (90, 0.125), 2], 4, 0.125), ellipse_post((2, 2, -4))))
    assert (part["kind"], part["cutStarts"]) == ("bent", 2)
    part = read_step(cut(round_tube(3, 12, 0.12), ellipse_post((6, 0, -4))))
    assert (part["kind"], part["cutStarts"]) == ("tube", 4)


def compound(*shapes):
    whole, builder = TopoDS_Compound(), BRep_Builder()
    builder.MakeCompound(whole)
    for shape in shapes:
        builder.Add(whole, shape)
    return whole


def test_loose_surface_next_to_a_solid(read_step):
    shell = TopExp_Explorer(box(4, 4, 0.25, (5, 0, 0)), TopAbs_SHELL).Current()
    assert blocking(read_step(compound(box(3, 3, 0.25), shell))) == ["multiple_parts"]


def test_bends_are_placed_on_the_flat_pattern(read_step):
    shape = cut(strip([1, (90, 0.1), 2, (90, 0.1), 1.5], 4, 0.1), box(9, 1, 0.3, (0.9, 1.5, -0.1)))
    part = read_step(shape)
    x, y, width, height = part["previews"]["svgViewBox"]
    assert len(part["bends"]) == 2
    for bend in part["bends"]:
        (x1, y1), (x2, y2) = bend["line"]
        assert x < min(x1, x2) and max(x1, x2) < x + width
        assert y < min(y1, y2) and max(y1, y2) < y + height
        # The cutout stays in the middle panel and in the bends beside it.
        assert bend["flangeIn"] > 1
        # The full bend is drawn, even where a cutout takes some of it away.
        assert ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5 == near(4)


def test_many_holes(read_step):
    """A perforated plate has to fit in the time limit."""
    tools = [cylinder(0.2, 1, (1 + i, 1 + j, -0.5)) for i in range(20) for j in range(20)]
    plate = cut(box(21, 21, 0.1), compound(*tools))
    started = time.monotonic()
    part = read_step(plate)
    assert part["holes"] == [{"shape": "round", "minWidthIn": 0.4, "count": 400}]
    assert time.monotonic() - started < 15


def test_too_many_faces(read_step, monkeypatch):
    monkeypatch.setattr(step, "MAX_FACES", 5)
    part = read_step(plate())
    assert blocking(part) == ["other"]


@pytest.mark.parametrize(
    "shape",
    [
        lambda: fuse(box(3, 1, 0.125), box(0.125, 1, 2)),
        lambda: strip([1, (200, 0.2), 1], 1, 0.125),
    ],
)
def test_narrow_bent_strip_is_not_thick_plate(read_step, shape):
    assert blocking(read_step(shape())) == ["unsupported_bend"]


def test_flat_frame_with_narrow_arms(read_step):
    part = read_step(cut(box(6, 5, 0.25), box(5, 4, 1, (1, 1, -0.5))))
    assert (part["kind"], part["thicknessIn"]) == ("flat", 0.25)
    part = read_step(cut(box(12, 12, 0.5), box(11.2, 11.2, 1, (0.4, 0.4, -0.2))))
    assert (part["kind"], part["thicknessIn"]) == ("flat", 0.5)


def test_window_near_a_corner(read_step):
    part = read_step(cut(box(10, 10, 1), box(1, 1, 3, (0.3, 0.3, -1))))
    assert (part["kind"], part["thicknessIn"]) == ("flat", 1)


def test_countersunk_washer_is_not_called_a_tube(read_step):
    washer = cut(
        cylinder(2, 0.25), cylinder(0.5, 1, (0, 0, -0.5)), cone(0.1, 0.35, 0.25, (1, 0, 0))
    )
    assert "tube" not in read_step(washer)["warnings"][0]["message"]


def test_strip_bent_into_a_ring_is_not_thick_plate(read_step):
    """Seen from its side it is a flat frame, but one with bars far thinner than the plate."""
    ring = cut(
        turn(rounded_bar(4, 4, 1.5, 0.5), (0, 1, 0), -90),
        turn(rounded_bar(3.75, 3.75, 9, 0.375, (-1, 0.125, 0.125)), (0, 1, 0), -90),
    )
    assert read_step(ring)["kind"] != "flat"


def test_ring_with_a_lap_is_not_thick_plate(read_step):
    ring = cut(box(6, 1, 4), box(5.6, 3, 3.6, (0.2, -1, 0.2)))
    part = read_step(fuse(ring, box(2.5, 1, 0.2, (1, 0, 0.2))))
    assert part["kind"] == "unsupported"


def test_suspicious_size(read_step):
    assert codes(read_step(box(0.08, 0.04, 0.002))) == ["scale_suspicious"]
    assert codes(read_step(rect_tube(2, 2, 300, 0.12))) == ["scale_suspicious"]
    # Even a tiny part keeps the measurements that let its customer correct the units.
    assert read_step(box(0.08, 0.04, 0.002), "MM")["volumeCuIn"] > 0


def test_mixed_units(read_step, monkeypatch):
    """OpenCascade converts each shape itself, so one correction can't fit them all."""

    def file_units(_, lengths, *others):
        for name in ("INCH", "millimetre"):
            lengths.Append(TCollection_AsciiString(name))

    monkeypatch.setattr(step.STEPControl_Reader, "FileUnits", file_units)
    part = read_step(box(10, 5, 0.5))
    assert part["sizeIn"] == near([10, 5, 0.5])
    assert codes(part) == ["units_assumed"]
    assert blocking(read_step(box(10, 5, 0.5), "INCH", "in")) == ["low_confidence"]


@pytest.mark.parametrize(("name", "size"), [("YARD", 10 * 25.4 / 914.4), ("FURLONG", None)])
def test_override_of_unusual_units(read_step, monkeypatch, name, size):
    monkeypatch.setattr(
        step.STEPControl_Reader,
        "FileUnits",
        lambda _, lengths, *others: lengths.Append(TCollection_AsciiString(name)),
    )
    part = read_step(box(10, 5, 0.5), "INCH", "in")
    if size:
        assert part["sizeIn"][0] == near(size)
    else:
        assert blocking(part) == ["low_confidence"]
