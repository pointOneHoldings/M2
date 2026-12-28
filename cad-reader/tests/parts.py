"""Builds sample parts with known measurements, using OpenCascade directly."""

import math

from OCP.BRepAlgoAPI import BRepAlgoAPI_Common, BRepAlgoAPI_Cut, BRepAlgoAPI_Fuse
from OCP.BRepBuilderAPI import (
    BRepBuilderAPI_MakeEdge,
    BRepBuilderAPI_MakeFace,
    BRepBuilderAPI_MakeWire,
    BRepBuilderAPI_Transform,
)
from OCP.BRepPrimAPI import (
    BRepPrimAPI_MakeBox,
    BRepPrimAPI_MakeCone,
    BRepPrimAPI_MakeCylinder,
    BRepPrimAPI_MakePrism,
    BRepPrimAPI_MakeSphere,
)
from OCP.GC import GC_MakeArcOfCircle
from OCP.gp import gp_Ax1, gp_Ax2, gp_Dir, gp_Pnt, gp_Trsf, gp_Vec
from OCP.Interface import Interface_Static
from OCP.STEPControl import STEPControl_AsIs, STEPControl_Writer


def box(x, y, z, at=(0, 0, 0)):
    return BRepPrimAPI_MakeBox(gp_Pnt(*map(float, at)), float(x), float(y), float(z)).Shape()


def cylinder(radius, height, at=(0, 0, 0), along=(0, 0, 1)):
    axes = gp_Ax2(gp_Pnt(*map(float, at)), gp_Dir(*map(float, along)))
    return BRepPrimAPI_MakeCylinder(axes, float(radius), float(height)).Shape()


def cone(bottom, top, height, at=(0, 0, 0)):
    axes = gp_Ax2(gp_Pnt(*map(float, at)), gp_Dir(0, 0, 1))
    return BRepPrimAPI_MakeCone(axes, float(bottom), float(top), float(height)).Shape()


def sphere(radius):
    return BRepPrimAPI_MakeSphere(float(radius)).Shape()


def cut(shape, *tools):
    for tool in tools:
        shape = BRepAlgoAPI_Cut(shape, tool).Shape()
    return shape


def fuse(shape, *others):
    for other in others:
        shape = BRepAlgoAPI_Fuse(shape, other).Shape()
    return shape


def common(a, b):
    return BRepAlgoAPI_Common(a, b).Shape()


def turn(shape, axis, degrees, move=(0, 0, 0)):
    spin, shift = gp_Trsf(), gp_Trsf()
    spin.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(*map(float, axis))), math.radians(degrees))
    shift.SetTranslation(gp_Vec(*map(float, move)))
    return BRepBuilderAPI_Transform(shape, shift.Multiplied(spin), True).Shape()


def strip(steps, width, thickness):
    """Bent strip. `steps` holds straight lengths and (degrees, inside radius) bends.

    Positive degrees bend up. Built from separate prisms, so it doesn't rely on unfolding code.
    """
    x, z, heading = 0.0, 0.0, 0.0
    lower, upper = [], []

    def offset(px, pz, h, d):
        return gp_Pnt(px - d * math.sin(h), 0.0, pz + d * math.cos(h))

    for step in steps:
        if isinstance(step, tuple):
            degrees, inside = step
            angle = math.radians(degrees)
            side = 1 if degrees > 0 else -1
            # Radius of the lower skin's own arc: outside of an up bend, inside of a down bend.
            radius = inside + thickness if side > 0 else inside
            cx, cz = x - side * radius * math.sin(heading), z + side * radius * math.cos(heading)

            def on_arc(h, r, cx=cx, cz=cz, side=side):
                return gp_Pnt(cx + side * r * math.sin(h), 0.0, cz - side * r * math.cos(h))

            other = inside if side > 0 else inside + thickness
            mid, end = heading + angle / 2, heading + angle
            lower.append((on_arc(heading, radius), on_arc(mid, radius), on_arc(end, radius)))
            upper.append((on_arc(heading, other), on_arc(mid, other), on_arc(end, other)))
            tip = on_arc(end, radius)
            x, z, heading = tip.X(), tip.Z(), end
        else:
            nx, nz = x + step * math.cos(heading), z + step * math.sin(heading)
            lower.append((gp_Pnt(x, 0, z), gp_Pnt(nx, 0, nz)))
            upper.append((offset(x, z, heading, thickness), offset(nx, nz, heading, thickness)))
            x, z = nx, nz

    def edge(points):
        if len(points) == 2:
            return BRepBuilderAPI_MakeEdge(*points).Edge()
        return BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(*points).Value()).Edge()

    wire = BRepBuilderAPI_MakeWire()
    for piece in lower:
        wire.Add(edge(piece))
    wire.Add(edge((lower[-1][-1], upper[-1][-1])))
    for piece in reversed(upper):
        wire.Add(edge(piece[::-1]))
    wire.Add(edge((upper[0][0], lower[0][0])))
    face = BRepBuilderAPI_MakeFace(wire.Wire()).Face()
    return BRepPrimAPI_MakePrism(face, gp_Vec(0, float(width), 0)).Shape()


def rounded_bar(width, height, length, radius, at=(0, 0, 0)):
    """Rectangular bar along X with rounded long edges."""
    x, y, z = at
    if radius == 0:
        return box(length, width, height, at)
    parts = [
        box(length, width - 2 * radius, height, (x, y + radius, z)),
        box(length, width, height - 2 * radius, (x, y, z + radius)),
    ]
    for cy in (y + radius, y + width - radius):
        for cz in (z + radius, z + height - radius):
            parts.append(cylinder(radius, length, (x, cy, cz), (1, 0, 0)))
    return fuse(*parts)


def rect_tube(width, height, length, wall, radius=0.0):
    """Rectangular tube along X with its section starting at the origin."""
    inner = max(radius - wall, 0.0)
    bore = rounded_bar(width - 2 * wall, height - 2 * wall, length + 2, inner, (-1, wall, wall))
    return cut(rounded_bar(width, height, length, radius), bore)


def round_tube(diameter, length, wall):
    return cut(
        cylinder(diameter / 2, length, along=(1, 0, 0)),
        cylinder(diameter / 2 - wall, length + 2, (-1, 0, 0), (1, 0, 0)),
    )


def write_step(shape, path, unit="INCH"):
    """Shapes are built in inches. OpenCascade takes millimeters and converts them to `unit`."""
    scale = gp_Trsf()
    scale.SetScale(gp_Pnt(0, 0, 0), 25.4)
    shape = BRepBuilderAPI_Transform(shape, scale, True).Shape()
    STEPControl_Writer()  # Loads the settings that the next line changes.
    assert Interface_Static.SetCVal_s("write.step.unit", unit)
    writer = STEPControl_Writer()
    writer.Transfer(shape, STEPControl_AsIs)
    writer.Write(str(path))
    return path
