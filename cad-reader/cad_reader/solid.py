"""A thin, numpy-friendly view of an OpenCascade solid. Units are inches throughout."""

import math
from dataclasses import dataclass, field
from functools import cached_property

import numpy as np
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Curve2d, BRepAdaptor_Surface
from OCP.BRepGProp import BRepGProp
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.BRepTools import BRepTools, BRepTools_WireExplorer
from OCP.collections import IndexedMap_TopoDS_Shape_TopTools_ShapeMapHasher as ShapeMap
from OCP.GCPnts import GCPnts_AbscissaPoint, GCPnts_TangentialDeflection
from OCP.GeomAbs import GeomAbs_Cone, GeomAbs_Cylinder, GeomAbs_Plane
from OCP.gp import gp_Dir, gp_Lin, gp_Pnt, gp_Vec
from OCP.GProp import GProp_GProps
from OCP.IntCurvesFace import IntCurvesFace_ShapeIntersector
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_REVERSED, TopAbs_VERTEX, TopAbs_WIRE
from OCP.TopExp import TopExp, TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Face, TopoDS_Shape

TANGENT = math.cos(math.radians(1.0))


def vec(p) -> np.ndarray:
    return np.array([p.X(), p.Y(), p.Z()])


def unit(v: np.ndarray) -> np.ndarray:
    return v / np.linalg.norm(v)


@dataclass(eq=False)
class Edge:
    index: int
    shape: object
    faces: list["Face"] = field(default_factory=list)
    vertices: tuple[int, int] = (0, 0)

    @cached_property
    def curve(self) -> BRepAdaptor_Curve:
        return BRepAdaptor_Curve(self.shape)

    @cached_property
    def length(self) -> float:
        return GCPnts_AbscissaPoint.Length_s(self.curve)

    @cached_property
    def points(self) -> np.ndarray:
        """Points along the edge, close enough together for outlines and area checks."""
        sampler = GCPnts_TangentialDeflection(self.curve, math.radians(3), 5e-4, 2)
        return np.array([vec(sampler.Value(i + 1)) for i in range(sampler.NbPoints())])

    @cached_property
    def middle(self) -> np.ndarray:
        curve = self.curve
        return vec(curve.Value((curve.FirstParameter() + curve.LastParameter()) / 2))

    @cached_property
    def direction(self) -> np.ndarray:
        """Direction at the middle of the edge."""
        curve, point, tangent = self.curve, gp_Pnt(), gp_Vec()
        curve.D1((curve.FirstParameter() + curve.LastParameter()) / 2, point, tangent)
        return unit(vec(tangent))

    def other(self, face: "Face") -> "Face | None":
        for candidate in self.faces:
            if candidate is not face:
                return candidate
        return None


@dataclass(eq=False)
class Face:
    index: int
    shape: TopoDS_Face
    kind: str
    edges: list[Edge] = field(default_factory=list)
    # Planes: a point and the outward normal.
    origin: np.ndarray | None = None
    normal: np.ndarray | None = None
    # Cylinders: axis through `origin`, and whether the metal is inside the radius.
    axis: np.ndarray | None = None
    x_axis: np.ndarray | None = None
    y_axis: np.ndarray | None = None
    radius: float = 0.0
    convex: bool = False
    sweep: float = 0.0
    middle_angle: float = 0.0

    @cached_property
    def surface(self) -> BRepAdaptor_Surface:
        return BRepAdaptor_Surface(self.shape)

    @cached_property
    def area(self) -> float:
        props = GProp_GProps()
        BRepGProp.SurfaceProperties_s(self.shape, props)
        return abs(props.Mass())

    @cached_property
    def full_circle(self) -> bool:
        return self.kind == "cylinder" and self.sweep > 2 * math.pi - 1e-3

    def normal_uv(self, u: float, v: float) -> np.ndarray | None:
        point, du, dv = gp_Pnt(), gp_Vec(), gp_Vec()
        self.surface.D1(u, v, point, du, dv)
        normal = np.cross(vec(du), vec(dv))
        size = np.linalg.norm(normal)
        if size < 1e-12:
            return None
        flip = -1 if self.shape.Orientation() == TopAbs_REVERSED else 1
        return flip * normal / size

    def normal_on(self, edge: Edge) -> np.ndarray | None:
        """Outward normal at the middle of one of this face's edges."""
        if self.kind == "plane":
            return self.normal
        curve = BRepAdaptor_Curve2d(edge.shape, self.shape)
        uv = curve.Value((curve.FirstParameter() + curve.LastParameter()) / 2)
        return self.normal_uv(uv.X(), uv.Y())

    def angle(self, points: np.ndarray) -> np.ndarray:
        """Angle around a cylinder, measured from the middle of the face."""
        offset = np.atleast_2d(points) - self.origin
        turn = np.arctan2(offset @ self.y_axis, offset @ self.x_axis) - self.middle_angle
        return (turn + math.pi) % (2 * math.pi) - math.pi

    def rings(self) -> list[np.ndarray]:
        """Boundary loops as closed point lists, outer loop first."""
        outer = BRepTools.OuterWire_s(self.shape)
        rings = []
        explorer = TopExp_Explorer(self.shape, TopAbs_WIRE)
        while explorer.More():
            wire = TopoDS.Wire(explorer.Current())
            points: list[np.ndarray] = []
            walk = BRepTools_WireExplorer(wire, self.shape)
            while walk.More():
                edge = walk.Current()
                if not BRep_Tool.Degenerated_s(edge):
                    line = Edge(0, edge).points
                    points.append(line[::-1] if edge.Orientation() == TopAbs_REVERSED else line)
                walk.Next()
            if points:
                loop = np.vstack(points)
                rings.insert(0, loop) if wire.IsSame(outer) else rings.append(loop)
            explorer.Next()
        return rings


class Solid:
    def __init__(self, shape: TopoDS_Shape):
        self.shape = shape
        face_map, edge_map, vertex_map = ShapeMap(), ShapeMap(), ShapeMap()
        TopExp.MapShapes_s(shape, TopAbs_FACE, face_map)
        TopExp.MapShapes_s(shape, TopAbs_EDGE, edge_map)
        TopExp.MapShapes_s(shape, TopAbs_VERTEX, vertex_map)
        self._face_map = face_map
        self.edges: list[Edge] = []
        for i in range(1, edge_map.Extent() + 1):
            shape_edge = TopoDS.Edge(edge_map.FindKey(i))
            edge = Edge(i, shape_edge)
            first = TopExp.FirstVertex_s(shape_edge)
            last = TopExp.LastVertex_s(shape_edge)
            edge.vertices = (vertex_map.FindIndex(first), vertex_map.FindIndex(last))
            self.edges.append(edge)
        self.faces = [
            _read_face(i, TopoDS.Face(face_map.FindKey(i))) for i in range(1, face_map.Extent() + 1)
        ]
        for face in self.faces:
            explorer = TopExp_Explorer(face.shape, TopAbs_EDGE)
            seen = set()
            while explorer.More():
                index = edge_map.FindIndex(explorer.Current())
                edge = self.edges[index - 1]
                if index not in seen and not BRep_Tool.Degenerated_s(edge.shape):
                    seen.add(index)
                    face.edges.append(edge)
                    edge.faces.append(face)
                explorer.Next()
        self.edges = [e for e in self.edges if e.faces]

    @cached_property
    def volume(self) -> float:
        props = GProp_GProps()
        BRepGProp.VolumeProperties_s(self.shape, props)
        return props.Mass()

    @cached_property
    def outline_points(self) -> np.ndarray:
        """Points on every edge. A sheet or tube never bulges past its edges."""
        return np.vstack([e.points for e in self.edges])

    def face_hit(self, start: np.ndarray, direction: np.ndarray) -> tuple[Face, float] | None:
        """First face a ray meets, and how far away it is."""
        finder = IntCurvesFace_ShapeIntersector()
        finder.Load(self.shape, 1e-6)
        finder.Perform(
            gp_Lin(gp_Pnt(*map(float, start)), gp_Dir(*map(float, direction))), 1e-5, 1e6
        )
        hits = [(finder.WParameter(i), finder.Face(i)) for i in range(1, finder.NbPnt() + 1)]
        if not hits:
            return None
        distance, shape = min(hits, key=lambda hit: hit[0])
        return self.faces[self._face_map.FindIndex(shape) - 1], distance

    @cached_property
    def triangles(self) -> dict[int, tuple[np.ndarray, np.ndarray]]:
        """Preview mesh by face index: points, and outward-facing triangles."""
        span = np.ptp(self.outline_points, axis=0).max()
        BRepMesh_IncrementalMesh(self.shape, float(max(span * 5e-4, 1e-4)), False, 0.35, False)
        result = {}
        for face in self.faces:
            location = TopLoc_Location()
            mesh = BRep_Tool.Triangulation_s(face.shape, location)
            if mesh is None or mesh.NbTriangles() == 0:
                continue
            move = location.Transformation()
            points = np.array(
                [vec(mesh.Node(i).Transformed(move)) for i in range(1, mesh.NbNodes() + 1)]
            )
            corners = np.array([mesh.Triangle(i).Get() for i in range(1, mesh.NbTriangles() + 1)])
            corners -= 1
            if face.shape.Orientation() == TopAbs_REVERSED:
                corners = corners[:, ::-1]
            result[face.index] = (points, corners)
        return result

    @cached_property
    def mesh_points(self) -> np.ndarray:
        return np.vstack([points for points, _ in self.triangles.values()])

    def inside_point(self, face: Face) -> np.ndarray | None:
        """A point well inside a flat face: the middle of its largest triangle."""
        if face.index not in self.triangles:
            return None
        points, corners = self.triangles[face.index]
        a, b, c = (points[corners[:, i]] for i in range(3))
        largest = np.linalg.norm(np.cross(b - a, c - a), axis=1).argmax()
        return (a[largest] + b[largest] + c[largest]) / 3

    def preview(self, rotation: np.ndarray, move: np.ndarray) -> bytes:
        from .mesh import glb

        positions, normals, triangles, count = [], [], [], 0
        for points, corners in self.triangles.values():
            a, b, c = (points[corners[:, i]] for i in range(3))
            facing = np.cross(b - a, c - a)
            shade = np.zeros_like(points)
            for i in range(3):
                np.add.at(shade, corners[:, i], facing)
            size = np.linalg.norm(shade, axis=1)
            shade[size == 0] = (0, 0, 1)
            shade /= np.where(size == 0, 1, size)[:, None]
            positions.append(points @ rotation.T + move)
            normals.append(shade @ rotation.T)
            triangles.append(corners + count)
            count += len(points)
        return glb(np.vstack(positions), np.vstack(normals), np.vstack(triangles))


def _read_face(index: int, shape: TopoDS_Face) -> Face:
    surface = BRepAdaptor_Surface(shape)
    kind = surface.GetType()
    outward = -1 if shape.Orientation() == TopAbs_REVERSED else 1
    if kind == GeomAbs_Plane:
        plane = surface.Plane()
        axes = plane.Position()
        normal = np.cross(vec(axes.XDirection()), vec(axes.YDirection())) * outward
        return Face(index, shape, "plane", origin=vec(plane.Location()), normal=normal)
    if kind == GeomAbs_Cylinder:
        cylinder = surface.Cylinder()
        axes = cylinder.Position()
        x_axis, y_axis = vec(axes.XDirection()), vec(axes.YDirection())
        u0, u1 = surface.FirstUParameter(), surface.LastUParameter()
        face = Face(
            index,
            shape,
            "cylinder",
            origin=vec(cylinder.Location()),
            axis=np.cross(x_axis, y_axis),
            x_axis=x_axis,
            y_axis=y_axis,
            radius=cylinder.Radius(),
            sweep=u1 - u0,
            middle_angle=(u0 + u1) / 2,
        )
        v = (surface.FirstVParameter() + surface.LastVParameter()) / 2
        middle = face.middle_angle
        radial = math.cos(middle) * x_axis + math.sin(middle) * y_axis
        face.convex = bool(face.normal_uv(middle, v) @ radial > 0)
        return face
    return Face(index, shape, "cone" if kind == GeomAbs_Cone else "other")


def smooth(edge: Edge, a: Face, b: Face) -> bool:
    """Whether two faces run into each other without a corner."""
    normal_a, normal_b = a.normal_on(edge), b.normal_on(edge)
    if normal_a is None or normal_b is None:
        return False
    return bool(normal_a @ normal_b > TANGENT)


def loops(edges: list[Edge]) -> list[list[Edge]] | None:
    """Group edges into closed loops, or None if they don't form clean loops."""
    at_vertex: dict[int, list[Edge]] = {}
    for edge in edges:
        for vertex in edge.vertices:
            at_vertex.setdefault(vertex, []).append(edge)
    if any(len(meeting) != 2 for meeting in at_vertex.values()):
        return None
    result, seen = [], set()
    for start in edges:
        if start.index in seen:
            continue
        group, stack = [], [start]
        seen.add(start.index)
        while stack:
            edge = stack.pop()
            group.append(edge)
            for vertex in edge.vertices:
                for neighbor in at_vertex[vertex]:
                    if neighbor.index not in seen:
                        seen.add(neighbor.index)
                        stack.append(neighbor)
        result.append(group)
    return result
