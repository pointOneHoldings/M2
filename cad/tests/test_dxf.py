from math import pi

import ezdxf
import numpy as np
import pytest
import shapely
from ezdxf import units
from shapely import Point, Polygon, affinity

from cad_reader import dxf
from cad_reader.plane import beside_bends, classify_holes
from cad_reader.result import Unreadable

from .conftest import blocking, codes, without_markers


def lines(space, points, **attributes):
    for start, end in zip(points, [*points[1:], points[0]], strict=True):
        space.add_line(start, end, dxfattribs=attributes)


def plate(space):
    lines(space, [(0, 0), (12, 0), (12, 8), (0, 8)])
    for x in (1, 11):
        for y in (1, 7):
            space.add_circle((x, y), 0.25)
    space.add_line((4, 3.75), (6.5, 3.75))
    space.add_line((6.5, 4.25), (4, 4.25))
    space.add_arc((4, 4), 0.25, 90, 270)
    space.add_arc((6.5, 4), 0.25, 270, 90)


def close(value, tolerance=1e-3):
    return pytest.approx(value, abs=tolerance)


def test_plate_matches_the_contract_example(read_dxf, example):
    part, expected = read_dxf(plate), example("response.flat-dxf.json")["analysis"]
    assert part.pop("areaSqIn") == close(expected.pop("areaSqIn"))
    assert without_markers(part) == expected


def test_units(read_dxf):
    assert read_dxf(plate, units.MM)["sizeIn"] == close([12 / 25.4, 8 / 25.4, 0])
    assert read_dxf(plate, units.CM)["sizeIn"] == close([120 / 25.4, 80 / 25.4, 0])
    assert read_dxf(plate, units.FT)["sizeIn"] == close([144, 96, 0])
    assert read_dxf(plate, units.MM, "in")["sizeIn"] == close([12, 8, 0])
    assert read_dxf(plate, units.CM)["units"] == {"used": "cm", "source": "file"}
    unknown = read_dxf(plate, 0)
    assert unknown["sizeIn"] == close([12, 8, 0])
    assert unknown["units"] == {"used": "in", "source": "assumed"}
    assert codes(unknown) == ["units_assumed"]


def test_bend_lines(read_dxf):
    def draw(space):
        plate(space)
        # One bend drawn as two dashes, crossing the slot's row but not the slot.
        space.add_line((0, 2), (5, 2), dxfattribs={"layer": "BEND"})
        space.add_line((6, 2), (12, 2), dxfattribs={"layer": "BEND"})
        space.add_line((9, 0), (9, 8), dxfattribs={"layer": "IV_BEND_DOWN"})
        space.add_line((0, 1.8), (12, 1.8), dxfattribs={"layer": "BEND_EXTENT"})

    part = read_dxf(draw)
    assert part["kind"] == "bent"
    assert part["thicknessIn"] is None
    assert part["cutLengthIn"] == close(52.854)
    assert [b["line"] for b in part["bends"]] == [[[0, -2], [12, -2]], [[9, 0], [9, -8]]]
    assert without_markers(part)["bends"] == [
        {"angleDeg": None, "insideRadiusIn": None, "lengthIn": 12, "direction": None}
        | {
            "flangeIn": 2,
            "cutoutDistanceIn": 0.75,
        },
        {"angleDeg": None, "insideRadiusIn": None, "lengthIn": 8, "direction": "down"}
        | {
            "flangeIn": 3,
            "cutoutDistanceIn": 1.75,
        },
    ]


def test_lines_drawn_twice_count_once(read_dxf):
    part = read_dxf(lambda space: (plate(space), plate(space)))
    assert part["cutLengthIn"] == close(52.854)
    assert part["cutStarts"] == 6
    assert codes(part) == ["duplicate_geometry"]


def test_scaled_turned_and_mirrored_block(read_dxf):
    def draw(space):
        place = {"xscale": -2, "yscale": 2, "rotation": 30}
        space.add_blockref("PLATE", (3, 4), dxfattribs=place)

    part = read_dxf(draw, setup=lambda document: plate(document.blocks.new("PLATE")))
    assert part["sizeIn"] == close([24, 16, 0])
    assert part["cutLengthIn"] == close(2 * 52.854)
    assert part["cutStarts"] == 6


def test_mirrored_polyline_with_arcs(read_dxf):
    points = [(0, 0, 0, 0, 1), (4, 0, 0, 0, 0), (4, 2, 0, 0, 1), (0, 2)]
    part = read_dxf(
        lambda space: space.add_lwpolyline(points, close=True, dxfattribs={"extrusion": (0, 0, -1)})
    )
    assert part["sizeIn"] == close([6, 4, 0])
    assert part["cutLengthIn"] == close(4 * pi + 4)


def test_curves(read_dxf):
    def draw(space):
        space.add_ellipse((0, 0), (3, 0), 0.5)
        space.add_spline([(1, 0), (0, 0.5), (-1, 0), (0, -0.5), (1, 0)])

    part = read_dxf(draw)
    assert part["cutStarts"] == 2
    assert part["sizeIn"] == close([6, 3, 0])


def test_tilted_part_is_measured_square(read_dxf):
    points = [(0, 0), (3, 4), (-1, 7), (-4, 3)]
    assert read_dxf(lambda s: lines(s, points))["flatSizeIn"] == close([5, 5])


def test_tiny_gap_is_closed(read_dxf):
    part = read_dxf(lambda s: s.add_lwpolyline([(0, 0), (5, 0), (5, 5), (0, 5), (0, 0.003)]))
    assert part["kind"] == "flat"
    assert part["cutStarts"] == 1


@pytest.mark.parametrize(
    ("draw", "code"),
    [
        (
            lambda s: s.add_lwpolyline([(0, 0), (5, 0), (5, 5), (0, 5), (0, 0.03)]),
            "open_contour",
        ),
        (lambda s: (plate(s), s.add_line((8, 5), (9, 6))), "open_contour"),
        (lambda s: (s.add_circle((0, 0), 1), s.add_circle((5, 0), 1)), "multiple_parts"),
        (
            lambda s: (plate(s), lines(s, [(-1, -1), (13, -1), (13, 9), (-1, 9)])),
            "multiple_parts",
        ),
        (lambda s: lines(s, [(0, 0), (5, 5), (5, 0), (0, 5)]), "self_intersection"),
        (lambda s: (plate(s), s.add_circle((12, 4), 0.5)), "self_intersection"),
        (lambda s: (plate(s), s.add_3dface([(0, 0), (1, 0), (1, 1)])), "ignored_entities"),
        (
            lambda s: (plate(s), s.add_circle((6, 6), 0.3, dxfattribs={"layer": "ETCH"})),
            "other",
        ),
        (lambda s: lines(s, [(0, 0, 0), (5, 0, 0), (5, 5, 2), (0, 5, 2)]), "other"),
        (lambda s: s.add_text("Quote please"), "no_cut_geometry"),
        (
            lambda s: (
                plate(s),
                s.add_line((20, 0), (20, 8), dxfattribs={"layer": "BEND"}),
            ),
            "low_confidence",
        ),
    ],
)
def test_goes_to_custom_quote(read_dxf, draw, code):
    part = read_dxf(draw)
    assert part["kind"] == "unsupported"
    assert blocking(part) == [code]


def test_text_and_dimensions_are_reported(read_dxf):
    def draw(space):
        plate(space)
        space.add_text("1/4 A36")
        space.add_linear_dim((0, -1), (0, 0), (12, 0)).render()

    part = read_dxf(draw)
    assert part["cutLengthIn"] == close(52.854)
    assert set(codes(part)) == {"text_not_outlined", "ignored_entities"}


@pytest.mark.parametrize("content", [b"hello", b"AC1032\0\0\0", b"0\nSECTION\n2\nENTITIES\n"])
def test_unreadable(tmp_path, content):
    path = tmp_path / "part.dxf"
    path.write_bytes(content)
    with pytest.raises(Unreadable):
        dxf.read(path)


SQUARE = [(0, 0), (5, 0), (5, 5), (0, 5)]
FRAME = [(-10, -10), (15, -10), (15, 15), (-10, 15)]


def test_border_or_plate_with_a_window(read_dxf):
    def draw(space):
        lines(space, FRAME)
        lines(space, SQUARE)

    part = read_dxf(draw)
    assert part["kind"] == "flat"
    assert codes(part) == ["multiple_parts"]
    noted = read_dxf(lambda space: (draw(space), space.add_text("SCALE 1:1")))
    assert blocking(noted) == ["multiple_parts"]


def test_hidden_block_is_left_out(read_dxf):
    def setup(document):
        lines(document.blocks.new("TITLE"), FRAME, layer="FRAME")
        document.layers.add("TITLE").freeze()

    def draw(space):
        lines(space, SQUARE)
        space.add_blockref("TITLE", (0, 0), dxfattribs={"layer": "TITLE"})

    part = read_dxf(draw, setup=setup)
    assert part["flatSizeIn"] == close([5, 5])
    assert [(w["code"], w["severity"]) for w in part["warnings"]] == [
        ("ignored_entities", "warning")
    ]


@pytest.mark.parametrize(
    ("layer", "kind"),
    [
        ("Sketch1", "flat"),
        ("Unfolded", "flat"),
        ("Manifold", "flat"),
        ("ETCH", "unsupported"),
        ("LaserEtch", "unsupported"),
        ("LASER_MARK", "unsupported"),
        ("LaserMarking", "unsupported"),
        ("MarkLines", "unsupported"),
        ("Bend Marks", "unsupported"),
        ("Markup", "flat"),
        ("SheetMarkup", "flat"),
        ("Remarks", "flat"),
        ("BEND", "unsupported"),
        ("SheetBend", "unsupported"),
    ],
)
def test_layer_names(read_dxf, layer, kind):
    assert read_dxf(lambda s: lines(s, SQUARE, layer=layer))["kind"] == kind


def test_only_bend_lines(read_dxf):
    part = read_dxf(lambda s: s.add_line((0, 0), (5, 0), dxfattribs={"layer": "BEND"}))
    assert blocking(part) == ["no_cut_geometry"]


@pytest.mark.parametrize("radius", ["0,777", "0.0", "1e13"])
def test_damaged_circle_is_never_dropped(tmp_path, check_analysis, radius):
    document = ezdxf.new(units=units.IN)
    lines(document.modelspace(), SQUARE)
    document.modelspace().add_circle((2, 2), 0.777)
    path = tmp_path / "part.dxf"
    document.saveas(path)
    text = path.read_text()
    assert text.count("0.777") == 1
    path.write_text(text.replace("0.777", radius))
    assert blocking(check_analysis(dxf.read(path))) == ["low_confidence"]


def test_unexpected_errors_go_to_custom_quote(read_dxf, monkeypatch):
    monkeypatch.setattr(dxf, "_nest", lambda _: 1 / 0)
    assert blocking(read_dxf(plate)) == ["low_confidence"]


def box_ring(*corners):
    return shapely.box(*corners).exterior


disc = Point(0, 0).buffer(1, 64)


@pytest.mark.parametrize(
    ("cutout", "narrowest"),
    [
        (shapely.box(1, 1, 3, 2), 1),
        (disc | shapely.box(0, -0.02, 4, 0.02), 0.04),  # keyhole with a slit
        (
            # Two squares joined by a neck.
            shapely.box(1, 1, 2, 2) | shapely.box(1.9, 1.48, 2.6, 1.52) | shapely.box(2.5, 1, 4, 2),
            0.04,
        ),
        (Polygon([(0, 0), (2, 0), (1, 1.732)]), 1.1547),  # sharp corners don't count
        (affinity.scale(disc, 2, 1), 2),
        # Slits barely longer than the opening they leave.
        (affinity.scale(disc, 0.5, 0.5) | shapely.box(0, -0.01, 1.1, 0.01), 0.02),
        (shapely.box(0, 0, 3, 2) | shapely.box(3, 1, 4, 1.03), 0.03),
        (disc | affinity.translate(disc, 1.99, 0), 0.1997),  # figure eight
        (shapely.box(0, 0, 4, 2) - Polygon([(1.9, 0), (2.1, 0), (2, 1.97)]), 0.03),  # needle
        (shapely.box(0, 0, 9, 5) | shapely.box(0, 0, 20, 0.1) | shapely.box(10, -5, 20, 0.1), 0.1),
        (shapely.box(0, 0, 3, 3) | shapely.box(2.4, 2.2, 6, 6), 1.0),  # overlap at the corners
        (Point(0, 4.975).buffer(5, 64) & Point(0, -4.975).buffer(5, 64), 0.05),
        (affinity.scale(disc, 2, 0.1), 0.2),
        (Polygon([(0, -0.15), (4, 0), (0, 0.15)]), 0.289),
        (  # A slit that tapers to a rounded end counts from its middle.
            shapely.box(-2, -1, 0, 1)
            | Polygon([(0, -0.05), (2, -0.01), (2, 0.01), (0, 0.05)])
            | Point(2, 0).buffer(0.01),
            0.06,
        ),
        (  # A leaf shape: its pointed tips aren't passages.
            Point(0, 0.75).buffer(1, 64) & Point(0, -0.75).buffer(1, 64),
            0.5,
        ),
        # A slit that tapers from 0.1 to a blunt 0.02 end.
        (shapely.box(-2, -1, 0, 1) | Polygon([(0, -0.05), (0, 0.05), (2, 0.01), (2, -0.01)]), 0.02),
    ],
)
def test_narrowest_width(cutout, narrowest):
    hole = classify_holes([cutout])[0]
    assert hole.shape == "other"
    assert hole.width == pytest.approx(narrowest, rel=0.03)


def test_says_where_to_look_in_the_drawing_units(read_dxf):
    gap = [(100, 50), (200, 50), (200, 90), (100, 90), (100, 60)]
    part = read_dxf(lambda s: s.add_lwpolyline(gap), units.MM)
    assert part["warnings"][0]["message"].endswith("Look near X 100, Y 50 mm.")


def test_block_on_a_layer_that_is_only_off(read_dxf):
    """AutoCAD still shows such a block's parts when their own layers are on."""

    def setup(document):
        document.blocks.new("HOLE").add_circle((2, 2), 0.5, dxfattribs={"layer": "CUT"})
        document.layers.add("HOLES").off()

    def draw(space):
        lines(space, SQUARE)
        space.add_blockref("HOLE", (0, 0), dxfattribs={"layer": "HOLES"})

    assert read_dxf(draw, setup=setup)["cutStarts"] == 2


def test_missing_external_reference(read_dxf):
    def draw(space):
        lines(space, SQUARE)
        space.add_blockref("HOLES", (0, 0))

    part = read_dxf(draw, setup=lambda document: document.add_xref_def("holes.dwg", "HOLES"))
    assert blocking(part) == ["ignored_entities"]


def test_engraved_text(read_dxf):
    def draw(space):
        lines(space, SQUARE)
        space.add_text("SN 123", dxfattribs={"layer": "ETCH"})

    assert blocking(read_dxf(draw)) == ["other"]


def test_hole_on_a_layer_that_sounds_like_a_helper(read_dxf):
    def draw(space):
        lines(space, SQUARE)
        space.add_circle((2, 2), 0.5, dxfattribs={"layer": "Tangent holes"})

    assert read_dxf(draw)["cutStarts"] == 2


def test_large_disc_in_a_border(read_dxf):
    def draw(space):
        lines(space, [(0, 0), (20, 0), (20, 16), (0, 16)])
        space.add_circle((10, 8), 4)

    assert codes(read_dxf(draw)) == ["multiple_parts"]


@pytest.mark.parametrize(
    ("layer", "direction"),
    [
        ("BEND_UP", "up"),
        ("Bend Down", "down"),
        ("BendUp", "up"),
        ("IV_BEND", "up"),
        ("GROUP_BEND", None),
        ("SUPPORT-BEND", None),
        ("BEND", None),
    ],
)
def test_bend_direction_comes_from_whole_words(read_dxf, layer, direction):
    def draw(space):
        lines(space, SQUARE)
        space.add_line((0, 2), (5, 2), dxfattribs={"layer": layer})

    assert read_dxf(draw)["bends"][0]["direction"] == direction


def test_binary_file(tmp_path, check_analysis):
    document = ezdxf.new(units=units.IN)
    plate(document.modelspace())
    path = tmp_path / "part.dxf"
    document.saveas(path, fmt="bin")
    assert check_analysis(dxf.read(path))["cutStarts"] == 6


def test_suspicious_size(read_dxf):
    assert codes(read_dxf(plate, units.MM)) == ["scale_suspicious"]
    assert codes(read_dxf(plate, units.FT)) == []
    assert codes(read_dxf(plate, units.M)) == ["scale_suspicious"]


def test_room_beside_bends():
    part = Polygon([(0, 0), (10, 0), (10, 4), (6, 4), (5, 3), (0, 3)], [box_ring(7, 1.5, 8, 2.5)])
    first, second = np.array([[0, 1], [10, 1]]), np.array([[0, 2], [10, 2]])
    room = beside_bends(part, [[first], [second]])
    # Down to the edge 1, up to the other bend 1. The window starts 0.5 above.
    assert room[0] == close((1, 0.5))
    # The window crosses the second bend. Its shortest flange is over the low part.
    assert room[1] == close((1, 0))
    assert beside_bends(Polygon(part.exterior), [[second]])[0] == (close(1), None)


def test_short_spot_in_a_flange():
    """A notch in the middle of a flange counts, however narrow."""
    part = shapely.box(0, 0, 10, 5) - shapely.box(4, 2.3, 4.1, 5)
    assert beside_bends(part, [[np.array([[0, 2], [10, 2]])]])[0][0] == close(0.3)


def test_same_size_cutouts_are_measured_separately():
    """These two L shapes have the same area and perimeter, but not the same arms."""
    wide = shapely.box(0, 0, 3, 3) - shapely.box(1, 1, 3, 3)
    thin = shapely.box(0, 0, 3, 3) - shapely.box(0.5, 1.4, 3, 3)
    assert [h.width for h in classify_holes([wide, thin])] == close([1, 0.5])


def test_many_slits():
    """A detailed outline is made simpler to compare, but not so far that its slits vanish."""
    slits = [shapely.box(x / 10, 0.9, x / 10 + 0.02, 2) for x in range(130)]
    comb = shapely.union_all([shapely.box(0, 0, 13, 1), *slits])
    assert classify_holes([comb])[0].width == close(0.02)


@pytest.mark.parametrize("diameter", [1 / 16, 3 / 16])
def test_exact_hole_sizes(read_dxf, diameter):
    """The store compares these with its smallest hole, so a hair too small matters."""

    def draw(space):
        lines(space, SQUARE)
        for x in (1, 2.3, 3.7):
            space.add_circle((x, 2), diameter / 2)

    assert read_dxf(draw)["holes"] == [
        {"shape": "round", "minWidthIn": close(diameter, 5e-5), "count": 3}
    ]


def test_circle_drawn_as_tiny_lines(read_dxf):
    """Neighbors this short lie almost on top of each other, but none is a copy."""
    angles = np.linspace(0, 2 * pi, 720, endpoint=False)
    circle = [(2 + 0.1 * np.cos(a), 2 + 0.1 * np.sin(a)) for a in angles]
    part = read_dxf(lambda s: (lines(s, SQUARE), lines(s, circle)))
    assert part["cutLengthIn"] == close(20 + 0.2 * pi)
    assert part["cutStarts"] == 2


def test_two_tabs_on_one_bend_line(read_dxf):
    """The tongue between them stays flat, so its length and its hole don't count."""

    def draw(space):
        tabs = [(10, 6), (8, 6), (8, 4), (7, 4), (7, 8), (3, 8), (3, 4), (2, 4), (2, 6), (0, 6)]
        lines(space, [(0, 0), (10, 0), *tabs])
        space.add_circle((5, 4), 0.5)
        for x in (0, 8):
            space.add_line((x, 3.5), (x + 2, 3.5), dxfattribs={"layer": "BEND"})

    (bend,) = read_dxf(draw)["bends"]
    assert bend["lengthIn"] == close(4)
    assert bend["flangeIn"] == close(2.5)
    assert bend["cutoutDistanceIn"] == close(np.hypot(3, 0.5) - 0.5)


def test_hidden_bend_lines(read_dxf):
    def draw(space):
        lines(space, SQUARE)
        space.add_line((0, 2), (5, 2), dxfattribs={"layer": "BEND"})

    part = read_dxf(draw, setup=lambda d: d.layers.add("BEND").off())
    assert blocking(part) == ["ignored_entities"]

    def noted(space):
        draw(space)
        space.add_text("UP 90", dxfattribs={"layer": "Bend Notes"})

    assert read_dxf(noted, setup=lambda d: d.layers.add("Bend Notes").off())["kind"] == "bent"


def test_dash_dot_dot_bend(read_dxf):
    def draw(space):
        lines(space, [(0, 0), (10, 0), (10, 4), (0, 4)])
        x = 0
        while x < 9.5:
            for length in (0.5, 0.02, 0.02):
                space.add_line((x, 2), (x + length, 2), dxfattribs={"layer": "BEND"})
                x += length + 0.25

    assert read_dxf(draw)["bends"][0]["lengthIn"] > 9.5


def test_phantom_line_bend(read_dxf):
    """Its gaps are as long as its short dashes."""

    def draw(space):
        lines(space, [(0, 0), (14, 0), (14, 4), (0, 4)])
        x = 0
        while x < 13.9:
            for length in (0.875, 0.175, 0.175):
                space.add_line((x, 2), (x + length, 2), dxfattribs={"layer": "BEND"})
                x += length + 0.175

    assert read_dxf(draw)["bends"][0]["lengthIn"] > 13.8


def test_filled_shapes(read_dxf):
    def solid(space):
        lines(space, SQUARE)
        space.add_solid([(1, 1), (2, 1), (1, 2), (2, 2)])

    def logo(space):
        lines(space, SQUARE)
        hatch = space.add_hatch(dxfattribs={"layer": "ETCH"})
        hatch.paths.add_polyline_path([(1, 1), (2, 1), (2, 2)])

    assert blocking(read_dxf(solid)) == ["ignored_entities"]
    assert blocking(read_dxf(logo)) == ["other"]


def test_border_with_hidden_notes(read_dxf):
    def draw(space):
        lines(space, FRAME)
        lines(space, SQUARE)
        space.add_text("SCALE 1:1", dxfattribs={"layer": "NOTES"})

    part = read_dxf(draw, setup=lambda d: d.layers.add("NOTES").off())
    assert blocking(part) == ["multiple_parts"]


def aside(draw, layer="Centerline"):
    return lambda space: (lines(space, SQUARE), draw(space, {"layer": layer}))


def fill(space, points):
    space.add_hatch().paths.add_polyline_path(points)


@pytest.mark.parametrize("layer", ["Centerline", "Center Mark (ANSI)", "Defpoints", "HIDDEN"])
@pytest.mark.parametrize(
    "draw",
    [
        lambda s, a: s.add_circle((2, 2), 0.5, dxfattribs=a),
        lambda s, a: lines(s, [(1, 1), (2, 1), (2, 2), (1, 2)], **a),
        lambda s, a: s.add_line((2, 0), (2, 5), dxfattribs=a),
        lambda s, a: s.add_line((2, -1), (2, 6), dxfattribs=a),
        lambda s, a: s.add_lwpolyline([(1, 0), (1, 1), (2, 1), (2, 0)], dxfattribs=a),  # notch
        lambda s, a: s.add_line((2, 1), (2, 2), dxfattribs=a),
        lambda s, a: s.add_solid([(1, 1), (2, 1), (1, 2), (2, 2)], dxfattribs=a),
        lambda s, a: s.add_3dface([(1, 1), (2, 1), (2, 2)], dxfattribs=a),
        lambda s, a: fill(s, [(1, 1), (2, 1), (2, 2)]),
    ],
)
def test_never_prices_without_a_possible_cutout_or_bend(read_dxf, draw, layer):
    part = read_dxf(aside(draw, layer), setup=lambda d: d.layers.add("HIDDEN").off())
    assert blocking(part) == ["ignored_entities"]


@pytest.mark.parametrize(
    "draw",
    [
        lambda s, a: s.add_circle((9, 9), 1, dxfattribs=a),  # beside the part
        lambda s, a: lines(s, SQUARE, **a),  # the outline again
        lambda s, a: s.add_line((2, 1), (2, 1), dxfattribs=a),  # no length
        lambda s, a: fill(s, SQUARE),
        lambda s, a: s.add_line((2, 1), (2, 2), dxfattribs={"layer": "IV_TANGENT"}),
    ],
)
def test_harmless_lines_left_out(read_dxf, draw):
    part = read_dxf(aside(draw))
    assert part["kind"] == "flat"
    assert [w["severity"] for w in part["warnings"]] == ["info"]


def test_separate_bends_beside_a_long_one(read_dxf):
    """A gap shorter than the line beside it is joined, as in a dashed line. A longer one isn't."""

    def draw(space):
        lines(space, [(0, 0), (20, 0), (20, 4), (0, 4)])
        for start, end in ((0, 5), (9, 10), (14, 15)):
            space.add_line((start, 2), (end, 2), dxfattribs={"layer": "BEND"})

    assert read_dxf(draw)["bends"][0]["lengthIn"] == close(11)


@pytest.mark.parametrize(("code", "per_inch"), [(9, 1000), (13, 25400)])
def test_tiny_units(read_dxf, code, per_inch):
    size = 5 * per_inch
    part = read_dxf(lambda s: lines(s, [(0, 0), (size, 0), (size, size), (0, size)]), code)
    assert part["sizeIn"] == close([5, 5, 0])
    assert part["units"]["source"] == "file"
