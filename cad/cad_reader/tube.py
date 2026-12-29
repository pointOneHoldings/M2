"""Recognizes round, square and rectangular tube with straight or angled ends and cutouts.

The outside and inside walls are found first. Everything else must be a cut through the wall. A
real tube has exactly two cuts that go all the way around it, one at each end, which is what
tells a tube from an open channel.
"""

import math
from dataclasses import dataclass

import numpy as np
import shapely
from shapely import Polygon

from .plane import classify_holes
from .result import Analysis, Hole, Tube, Unsupported
from .solid import Edge, Face, Solid, loops, unit

ALIGNED = 0.99999
NEAR = 2e-3  # inches
SQUARE_TO_SKIN = math.sin(math.radians(2))
ANGLED_END = 0.01  # inches of difference along the tube


@dataclass
class Profile:
    """A tube's cross-section. `u` and `v` are its two sides, `axis` its length."""

    axis: np.ndarray
    u: np.ndarray
    v: np.ndarray
    center: np.ndarray
    width: float
    height: float
    wall: float
    corner_radius: float | None
    outer: dict[int, Face]
    inner: dict[int, Face]

    @property
    def round(self) -> bool:
        return self.corner_radius is None

    def across(self, points: np.ndarray) -> np.ndarray:
        offset = np.atleast_2d(points) - self.center
        return np.c_[offset @ self.u, offset @ self.v]

    def along(self, points: np.ndarray) -> np.ndarray:
        return (np.atleast_2d(points) - self.center) @ self.axis


@dataclass
class TubeReading:
    profile: Profile
    tube: Tube
    cut_length: float
    cut_starts: int
    holes: list[Hole]


def recognize(solid: Solid) -> TubeReading | None:
    """None when the part is nothing like a tube, Unsupported when it nearly is one."""
    problem: Unsupported | None = None
    for find in (_round_profile, _rect_profile):
        try:
            profile = find(solid)
            if profile:
                return _read(solid, profile)
        except Unsupported as error:
            problem = problem or error
    if problem:
        raise problem
    return None


def measure(solid: Solid, reading: TubeReading, result: Analysis) -> None:
    result.kind = "tube"
    result.tube = reading.tube
    result.cut_length = reading.cut_length
    result.cut_starts = reading.cut_starts
    result.holes = reading.holes
    profile = reading.profile
    result.size = (reading.tube.length, profile.width, profile.height)
    wide, narrow = profile.u, profile.v
    if profile.height > profile.width:
        wide, narrow = narrow, wide
    rotation = np.array([profile.axis, wide, np.cross(profile.axis, wide)])
    points = solid.outline_points @ rotation.T
    # The section is centered on the profile, because cutouts can shift the outline's middle.
    move = -(rotation @ profile.center)
    move[0] = -(points[:, 0].min() + points[:, 0].max()) / 2
    result.build_glb = lambda: solid.preview(rotation, move)


def _round_profile(solid: Solid) -> Profile | None:
    outside = [f for f in solid.faces if f.kind == "cylinder" and f.convex]
    if not outside:
        return None
    main = max(outside, key=lambda f: f.area)
    axis, center = main.axis, main.origin

    def coaxial(face: Face) -> bool:
        if face.kind != "cylinder":
            return False
        offset = face.origin - center
        offset = offset - (offset @ axis) * axis
        return abs(face.axis @ axis) > ALIGNED and float(np.linalg.norm(offset)) < NEAR

    outer = {
        f.index: f
        for f in solid.faces
        if coaxial(f) and f.convex and abs(f.radius - main.radius) < NEAR
    }
    bores = [f for f in solid.faces if coaxial(f) and not f.convex and f.radius < main.radius]
    if not bores:
        return None
    bore = max(bores, key=lambda f: f.area)
    inner = {f.index: f for f in bores if abs(f.radius - bore.radius) < NEAR}
    profile = Profile(
        axis=axis,
        u=main.x_axis,
        v=main.y_axis,
        center=center,
        width=2 * main.radius,
        height=2 * main.radius,
        wall=main.radius - bore.radius,
        corner_radius=None,
        outer=outer,
        inner=inner,
    )
    # Anything sticking out, or a corner cylinder on some other part, means it isn't this tube.
    if np.linalg.norm(profile.across(solid.outline_points), axis=1).max() > main.radius + NEAR:
        return None
    return profile


def _rect_profile(solid: Solid) -> Profile | None:
    planes = sorted((f for f in solid.faces if f.kind == "plane"), key=lambda f: -f.area)
    if not planes:
        return None
    u = planes[0].normal
    side = next((f for f in planes if abs(f.normal @ u) < 1e-4), None)
    if side is None:
        return None
    # The two largest faces usually are two walls. On a short tube one of them can be an end.
    for v in (side.normal, np.cross(u, side.normal)):
        profile = _rect_profile_along(solid, planes, u, unit(v))
        if profile:
            return profile
    return None


def _rect_profile_along(
    solid: Solid, planes: list[Face], u: np.ndarray, v: np.ndarray
) -> Profile | None:
    axis = np.cross(u, v)
    points = solid.outline_points
    outer: dict[int, Face] = {}
    inner: dict[int, Face] = {}
    walls, center, sizes = [], np.zeros(3), []
    for side in (u, v):
        reach = points @ side
        low, high = float(reach.min()), float(reach.max())
        sizes.append(high - low)
        middle = (low + high) / 2
        center = center + middle * side
        for direction, limit in ((side, high - middle), (-side, middle - low)):
            depth = {f.index: float((f.origin - middle * side) @ direction) for f in planes}
            facing = {f.index: float(f.normal @ direction) for f in planes}
            skin = [
                f for f in planes if facing[f.index] > ALIGNED and limit - depth[f.index] < NEAR
            ]
            lining = [
                f
                for f in planes
                if facing[f.index] < -ALIGNED and NEAR < depth[f.index] < limit - NEAR
            ]
            if not skin or not lining:
                return None
            main = max(lining, key=lambda f: f.area)
            walls.append(limit - depth[main.index])
            outer.update({f.index: f for f in skin})
            inner.update(
                {f.index: f for f in lining if abs(depth[f.index] - depth[main.index]) < NEAR}
            )
    wall = float(np.mean(walls))
    if np.ptp(walls) > max(0.03 * wall, 0.003):
        raise Unsupported(
            "unsupported_tube_profile", "This tube's walls don't all have the same thickness."
        )

    width, height = sizes
    profile = Profile(axis, u, v, center, width, height, wall, 0.0, outer, inner)
    radii = []
    for face in solid.faces:
        if face.kind != "cylinder" or abs(face.axis @ axis) < ALIGNED:
            continue
        across = np.abs(profile.across(face.origin)[0])
        inset = 0.0 if face.convex else wall
        corner = np.array([width / 2 - inset - face.radius, height / 2 - inset - face.radius])
        if np.abs(across - corner).max() < NEAR:
            (outer if face.convex else inner)[face.index] = face
            if face.convex:
                radii.append(face.radius)
    if radii:
        if np.ptp(radii) > max(0.05 * max(radii), NEAR):
            raise Unsupported(
                "unsupported_tube_profile", "This tube's corners don't all have the same radius."
            )
        profile.corner_radius = float(np.mean(radii))
    return profile


def _read(solid: Solid, profile: Profile) -> TubeReading:
    outer_edges: dict[int, Edge] = {}
    inner_edges: dict[int, Edge] = {}
    cuts = [f for f in solid.faces if f.index not in profile.outer and f.index not in profile.inner]
    for face in cuts:
        touches = [False, False]
        for edge in face.edges:
            neighbor = edge.other(face)
            if neighbor and neighbor.index in profile.outer:
                touches[0], outer_edges[edge.index] = True, edge
            elif neighbor and neighbor.index in profile.inner:
                touches[1], inner_edges[edge.index] = True, edge
        if not all(touches):
            raise Unsupported(
                "non_through_feature",
                "This tube has a feature that isn't a simple cut through its wall.",
            )
        if face.kind == "cone":
            raise Unsupported(
                "beveled_edge", "This tube has a countersink or beveled edge we need to check."
            )

    outside = loops(list(outer_edges.values()))
    inside = loops(list(inner_edges.values()))
    if outside is None or inside is None:
        raise Unsupported(
            "low_confidence", "Some cut lines meet at a point, so we need to check this tube."
        )
    ends = [loop for loop in outside if _goes_around(profile, loop)]
    if len(ends) != 2 or sum(_goes_around(profile, loop) for loop in inside) != 2:
        raise Unsupported(
            "unsupported_tube_profile", "This profile is open along its length, so it isn't a tube."
        )
    if len(outside) != len(inside):
        raise Unsupported(
            "low_confidence",
            "The cuts inside and outside this tube don't match, so we need to check it.",
        )

    skin_area = sum(f.area for f in profile.outer.values())
    lining_area = sum(f.area for f in profile.inner.values())
    if abs((skin_area + lining_area) / 2 * profile.wall - solid.volume) > 0.03 * solid.volume:
        raise Unsupported(
            "low_confidence", "This tube's volume doesn't match its walls, so we need to check it."
        )

    _check_ends(profile, ends, [loop for loop in inside if _goes_around(profile, loop)])
    holes = [loop for loop in outside if loop not in ends]
    for loop in holes:
        _check_square(profile, loop)
    along = profile.along(solid.outline_points)
    length = float(np.ptp(along))
    wide, narrow = max(profile.width, profile.height), min(profile.width, profile.height)
    same = wide - narrow < max(0.002 * wide, NEAR)
    shape = "round" if profile.round else "square" if same else "rect"
    return TubeReading(
        profile=profile,
        tube=Tube(
            profile=shape,
            width=wide,
            height=wide if same else narrow,
            wall=profile.wall,
            corner_radius=profile.corner_radius,
            length=length,
            angled_ends=sum(bool(np.ptp(profile.along(_points(end))) > ANGLED_END) for end in ends),
        ),
        cut_length=sum(e.length for e in outer_edges.values()),
        cut_starts=len(outside),
        holes=[_hole(profile, loop) for loop in holes],
    )


def _points(loop: list[Edge]) -> np.ndarray:
    return np.vstack([e.points for e in loop])


def _in_order(loop: list[Edge]) -> np.ndarray:
    """The loop's points end to end."""
    remaining = loop[1:]
    points, here = [loop[0].points], loop[0].vertices[1]
    while remaining:
        edge = next(e for e in remaining if here in e.vertices)
        remaining.remove(edge)
        forward = edge.vertices[0] == here
        points.append(edge.points if forward else edge.points[::-1])
        here = edge.vertices[1] if forward else edge.vertices[0]
    return np.vstack(points)


def _turns(profile: Profile, points: np.ndarray) -> np.ndarray:
    across = profile.across(points)
    return np.unwrap(np.arctan2(across[:, 1], across[:, 0]))


def _goes_around(profile: Profile, loop: list[Edge]) -> bool:
    turns = _turns(profile, _in_order(loop))
    return abs(turns[-1] - turns[0]) > math.pi


def _check_ends(profile: Profile, outside: list[list[Edge]], inside: list[list[Edge]]) -> None:
    """A straight or angled cut leaves both edges of the wall on one plane. A bevel doesn't."""

    def middle(loop: list[Edge]) -> float:
        return float(profile.along(_points(loop)).mean())

    for outer, inner in zip(sorted(outside, key=middle), sorted(inside, key=middle), strict=True):
        rim, lip = _points(outer), _points(inner)
        center = rim.mean(axis=0)
        normal = np.linalg.svd(rim - center, full_matrices=False)[2][2]
        if np.abs((rim - center) @ normal).max() > NEAR:
            continue  # Shaped to fit against another tube, so there is no plane to compare.
        if np.abs((lip - center) @ normal).max() > 2 * NEAR:
            raise Unsupported(
                "beveled_edge", "This tube has a beveled end, which needs a custom quote."
            )


def _check_square(profile: Profile, loop: list[Edge]) -> None:
    for edge in loop:
        skin = next(f for f in edge.faces if f.index in profile.outer)
        cut = edge.other(skin)
        if skin.kind != "plane":
            continue
        normal = cut.normal_on(edge)
        if normal is None or abs(normal @ skin.normal) > SQUARE_TO_SKIN:
            raise Unsupported("beveled_edge", "This tube has a hole that isn't square to its wall.")


def _hole(profile: Profile, loop: list[Edge]) -> Hole:
    cuts = {f.index: f for e in loop for f in e.faces if f.index not in profile.outer}.values()
    arcs = [f for f in cuts if f.kind == "cylinder" and not f.convex]
    # A drilled hole isn't a circle on a curved wall, so use the drill's own size.
    if len(arcs) == len(cuts) == 1 and arcs[0].full_circle:
        return Hole("round", 2 * arcs[0].radius)
    points = _in_order(loop)
    if profile.round:
        around = _turns(profile, points) * profile.width / 2
    else:
        around = _distance_around(profile, points)
    outline = Polygon(np.c_[profile.along(points), around])
    if len(cuts) == 4 and len(arcs) == 2 and abs(arcs[0].radius - arcs[1].radius) < NEAR:
        if all(abs(f.sweep - math.pi) < 1e-3 for f in arcs):
            return Hole("slot", 2 * arcs[0].radius)
    if not outline.is_valid:
        outline = shapely.convex_hull(outline)
    return classify_holes([outline])[0]


def _distance_around(profile: Profile, points: np.ndarray) -> np.ndarray:
    """Distance around a rectangular tube's outside, treating its corners as sharp.

    Zero is the middle of the right-hand wall, counting up counterclockwise.
    """
    x, y = profile.across(points).T
    w, h = profile.width, profile.height
    angle = np.arctan2(y, x)
    right, top, left, bottom = w / 2 - x, h / 2 - y, w / 2 + x, h / 2 + y
    side = np.argmin(np.abs(np.c_[right, top, left, bottom]), axis=1)
    distance = np.choose(side, [y, h / 2 + right, h / 2 + w + top, 1.5 * h + w + left])
    # The lower half counts down from zero, so nothing jumps where the angle passes -180.
    distance = np.where((angle < 0) & (side != 0), distance - 2 * (w + h), distance)
    laps = np.round((_turns(profile, points) - angle) / (2 * math.pi))
    return distance + laps * 2 * (w + h)
