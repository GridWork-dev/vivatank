"""River stones and pebbles for the 90 cm rimless tank viewer (Blender 5.2 headless).

Everything here is authored from scratch (numpy noise, no third-party assets).
This file doubles as the shared library for driftwood.py (noise, atlas baking,
GLB export, contact-sheet rendering), so keep the top-level functions importable.

Build:    blender -b --factory-startup -P stones.py -- build   --out stones.raw.glb [--seed 90]
Contact:  blender -b --factory-startup -P stones.py -- contact --glb stones.glb --out stones-contact.png

Conventions
  * 1 Blender unit = 1 cm, Z up. The glTF exporter does not scale units, so the
    exported numbers are cm, and Y up after the exporter's axis conversion.
  * Every node's mesh carries its own placement: lowest point at y = 0, origin at
    the footprint centre. Node transforms are identity.
  * volumeL / heightCm are computed from the exact mesh that is exported.
"""
import argparse
import math
import os
import sys
import time

import numpy as np

try:
    import bpy
    import bmesh
    from mathutils import Matrix, Vector
except ImportError:  # pragma: no cover - lets the file be syntax-checked outside Blender
    bpy = None

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_SEED = 90
TARGET_TOTAL_L = 6.0  # about 15.9 kg of stone at 2.65 g/cm3
ATLAS = 2048  # bake atlas edge in px (normal map is lossless PNG, the rest JPEG)


# --------------------------------------------------------------------------- #
# numpy noise (vectorised, deterministic, no dependency on mathutils.noise)
# --------------------------------------------------------------------------- #
_M32 = np.uint64(0xFFFFFFFF)


def _hash(ix, iy, iz, seed):
    """Integer lattice hash -> float in [0, 1)."""
    with np.errstate(over="ignore"):
        h = (
            ix.astype(np.int64).astype(np.uint64) * np.uint64(0x9E3779B1)
            + iy.astype(np.int64).astype(np.uint64) * np.uint64(0x85EBCA77)
            + iz.astype(np.int64).astype(np.uint64) * np.uint64(0xC2B2AE3D)
            + np.uint64((int(seed) * 0x27D4EB2F) & 0xFFFFFFFF)
        )
        h &= _M32
        h ^= h >> np.uint64(15)
        h = (h * np.uint64(0x2C1B3C6D)) & _M32
        h ^= h >> np.uint64(12)
        h = (h * np.uint64(0x297A2D39)) & _M32
        h ^= h >> np.uint64(15)
    return h.astype(np.float64) / 4294967296.0


def gradient_noise(p, seed):
    """Smooth 3D gradient noise, roughly in [-1, 1]. p is (N, 3)."""
    i0 = np.floor(p)
    f = p - i0
    u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0)
    out = 0.0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                ix, iy, iz = i0[:, 0] + dx, i0[:, 1] + dy, i0[:, 2] + dz
                gx = _hash(ix, iy, iz, seed * 3 + 1) * 2.0 - 1.0
                gy = _hash(ix, iy, iz, seed * 3 + 2) * 2.0 - 1.0
                gz = _hash(ix, iy, iz, seed * 3 + 3) * 2.0 - 1.0
                d = gx * (f[:, 0] - dx) + gy * (f[:, 1] - dy) + gz * (f[:, 2] - dz)
                w = (u[:, 0] if dx else 1 - u[:, 0]) * (u[:, 1] if dy else 1 - u[:, 1]) * (u[:, 2] if dz else 1 - u[:, 2])
                out = out + w * d
    return out * 1.9


def fbm(p, seed, octaves=4, lacunarity=2.03, gain=0.5):
    total, amp, norm = 0.0, 1.0, 0.0
    for o in range(octaves):
        # a fixed rotation per octave hides the lattice axes
        q = p * (lacunarity ** o)
        q = np.stack([q[:, 0] * 0.8 + q[:, 2] * 0.6, q[:, 1], q[:, 2] * 0.8 - q[:, 0] * 0.6], axis=1) + o * 17.3
        total = total + amp * gradient_noise(q, seed + o * 11)
        norm += amp
        amp *= gain
    return total / norm


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def pits(p, seed, cell_cm, density, r_range, depth_range):
    """Shallow worley dimples. Returns depth in cm (>= 0)."""
    q = p / cell_cm
    base = np.floor(q)
    best = np.zeros(len(p))
    for ox in (-1, 0, 1):
        for oy in (-1, 0, 1):
            for oz in (-1, 0, 1):
                c = base + np.array([ox, oy, oz])
                ix, iy, iz = c[:, 0], c[:, 1], c[:, 2]
                active = _hash(ix, iy, iz, seed + 91) < density
                fp = np.stack(
                    [ix + _hash(ix, iy, iz, seed + 7), iy + _hash(ix, iy, iz, seed + 13), iz + _hash(ix, iy, iz, seed + 29)],
                    axis=1,
                )
                dist = np.linalg.norm(q - fp, axis=1) * cell_cm
                rad = r_range[0] + (r_range[1] - r_range[0]) * _hash(ix, iy, iz, seed + 41)
                dep = depth_range[0] + (depth_range[1] - depth_range[0]) * _hash(ix, iy, iz, seed + 53)
                t = np.clip(1.0 - (dist / rad) ** 2, 0.0, 1.0)
                best = np.maximum(best, np.where(active, dep * t * t, 0.0))
    return best


# --------------------------------------------------------------------------- #
# mesh helpers
# --------------------------------------------------------------------------- #
_ICO_CACHE = {}


def ico_template(level):
    """(unit directions (N,3), triangle indices (F,3)) of a Blender icosphere."""
    if level not in _ICO_CACHE:
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=level, radius=1.0)
        bm.verts.ensure_lookup_table()
        dirs = np.array([v.co[:] for v in bm.verts], dtype=np.float64)
        faces = np.array([[v.index for v in f.verts] for f in bm.faces], dtype=np.int64)
        bm.free()
        _ICO_CACHE[level] = (dirs, faces)
    return _ICO_CACHE[level]


def signed_volume_cm3(verts, faces):
    a, b, c = verts[faces[:, 0]], verts[faces[:, 1]], verts[faces[:, 2]]
    return float(np.einsum("ij,ij->i", a, np.cross(b, c)).sum() / 6.0)


def make_mesh(name, verts, faces, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(verts))
    mesh.vertices.foreach_set("co", np.asarray(verts, dtype=np.float32).ravel())
    mesh.loops.add(len(faces) * 3)
    mesh.polygons.add(len(faces))
    mesh.loops.foreach_set("vertex_index", np.asarray(faces, dtype=np.int32).ravel())
    mesh.polygons.foreach_set("loop_start", np.arange(0, len(faces) * 3, 3, dtype=np.int32))
    mesh.polygons.foreach_set("loop_total", np.full(len(faces), 3, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.validate()
    if smooth:
        mesh.shade_smooth()
    return mesh


def new_object(name, mesh, collection=None):
    obj = bpy.data.objects.new(name, mesh)
    (collection or bpy.context.scene.collection).objects.link(obj)
    return obj


def srgb_to_linear(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


# --------------------------------------------------------------------------- #
# stone shapes
# --------------------------------------------------------------------------- #
def _unit(v):
    v = np.asarray(v, dtype=np.float64)
    return v / np.linalg.norm(v)


class Shape:
    """A star-shaped rounded polytope r(d) plus the affine/taper finishing steps.

    low(d)   -> canonical points of the exported (smooth) shape
    high(d)  -> the same shape plus pits, pores, grain and veins (bake source)
    finish() -> places a canonical point cloud: taper, lean, scale, ground.
    """

    def __init__(self, spec):
        self.spec = spec
        rng = np.random.default_rng(spec["seed"])
        self.rng = rng
        a, b, c = spec["axes"]  # half-extents x (width), y (depth), z (height)
        self.axes = (a, b, c)
        planes = []

        def add(n, h):
            planes.append((_unit(n), h))

        tilt = lambda s: rng.uniform(-s, s)
        # top: a ridge (two facets) on talls, one broad facet elsewhere
        if spec["cls"] == "tall":
            sx = rng.uniform(0.35, 0.7) * rng.choice([-1, 1])
            add([sx, tilt(0.12), 1.0], c * rng.uniform(0.80, 0.9))
            add([-sx * rng.uniform(0.6, 1.4), tilt(0.12), 1.0], c * rng.uniform(0.76, 0.9))
        else:
            add([tilt(0.3), tilt(0.2), 1.0], c * rng.uniform(0.82, 0.97))
        # base (stones are set into the substrate, so a roughly flat underside)
        add([tilt(0.12), tilt(0.12), -1.0], c * rng.uniform(0.84, 0.95))
        # four flanks
        add([1.0, tilt(0.18), tilt(0.2)], a * rng.uniform(0.86, 1.0))
        add([-1.0, tilt(0.18), tilt(0.2)], a * rng.uniform(0.86, 1.0))
        add([tilt(0.18), 1.0, tilt(0.2)], b * rng.uniform(0.86, 1.0))
        add([tilt(0.18), -1.0, tilt(0.2)], b * rng.uniform(0.86, 1.0))
        # corner facets: worn-off corners with lower flat faces
        for _ in range(spec["facets"]):
            n = _unit(rng.normal(size=3))
            reach = 1.0 / math.sqrt((n[0] / a) ** 2 + (n[1] / b) ** 2 + (n[2] / c) ** 2)
            add(n, reach * rng.uniform(0.74, 0.93))
        self.planes = planes
        self.p = spec["blend"]
        self.ell = (a * spec["ell"], b * spec["ell"], c * spec["ell"])
        self.seed = spec["seed"]

    def radius(self, d):
        a, b, c = self.ell
        t_e = 1.0 / np.sqrt((d[:, 0] / a) ** 2 + (d[:, 1] / b) ** 2 + (d[:, 2] / c) ** 2)
        acc = t_e ** (-self.p)
        for n, h in self.planes:
            dn = d @ n
            t = np.where(dn > 1e-3, h / np.maximum(dn, 1e-3), 1e9)
            acc = acc + t ** (-self.p)
        return acc ** (-1.0 / self.p)

    def low(self, d):
        r = self.radius(d)
        pts = d * r[:, None]
        # broad worn lumps so no stone is a perfect polytope
        amp = self.spec["lump"]
        lump = 1.0 + amp * fbm(pts * 0.16 + self.seed, self.seed, 3) + 0.4 * amp * fbm(pts * 0.42 + 9.1, self.seed + 5, 2)
        return d * (r * lump)[:, None]

    def high(self, d):
        """Returns (points, albedo_srgb (N,3), height-field pieces)."""
        p0 = self.low(d)
        sd = self.seed
        scale = self.spec["detail"]  # pebbles use a finer, shallower relief
        # mid-frequency relief (the "river-worn" undulation) and fine grain
        relief = 0.105 * scale * fbm(p0 * 0.5 + 3.0, sd + 21, 3) + 0.012 * scale * fbm(p0 * 2.1 + 7.0, sd + 22, 2)
        big_pits = pits(p0, sd + 100, 1.7 * scale ** 0.5, 0.6, (0.4 * scale ** 0.5, 0.95 * scale ** 0.5), (0.08 * scale, 0.24 * scale))
        pores = pits(p0, sd + 200, 0.62, 0.55, (0.10, 0.22), (0.035 * scale, 0.09 * scale))
        # mineral veins: long, gently wandering, roughly parallel bands (anisotropic |noise| ~ 0)
        rng_v = np.random.default_rng(sd + 777)
        u = _unit(rng_v.normal(size=3))
        v = _unit(np.cross(u, rng_v.normal(size=3)))
        w = np.cross(u, v)
        warp = fbm(p0 * 0.22 + 5.0, sd + 31, 2)
        along, across1, across2 = p0 @ u, p0 @ v, p0 @ w
        q1 = np.stack([along * 0.045, across1 * 0.26 + warp * 0.35, across2 * 0.26 + warp * 0.25], axis=1)
        vline = 1.0 - np.abs(gradient_noise(q1 + 11.0, sd + 32))
        veins = smoothstep(0.962, 0.99, vline) * (0.55 + 0.45 * _smooth_rand(p0, sd + 33))
        q2 = np.stack([along * 0.08, across1 * 0.75 + warp * 0.3, across2 * 0.75], axis=1)
        vline2 = 1.0 - np.abs(gradient_noise(q2 + 21.0, sd + 34))
        hair = smoothstep(0.972, 0.994, vline2) * 0.4 * smoothstep(-0.15, 0.35, fbm(p0 * 0.3, sd + 35, 2))
        vein_mask = np.clip(veins + hair, 0.0, 1.0)

        # radial displacement in cm: positive = outward
        # The whole bake source is lifted by OFFSET so it lies outside the shipped low-poly shell everywhere;
        # otherwise the shell sits above the pits and shadows the AO bake black.
        disp = relief - big_pits - pores + 0.02 * vein_mask * scale + 0.45 * scale
        r0 = np.linalg.norm(p0, axis=1)
        pts = p0 + d * disp[:, None]
        # albedo (sRGB, neutral grey with mottling; the runtime tints it)
        base = 0.50 + 0.06 * fbm(p0 * 0.2 + 2.0, sd + 41, 3) + 0.03 * fbm(p0 * 1.1, sd + 42, 3)
        base = base - 0.09 * smoothstep(0.03, 0.2, big_pits) - 0.06 * smoothstep(0.02, 0.07, pores) + 0.11 * vein_mask
        base = np.clip(base, 0.08, 0.95)
        return pts, base, r0


def _smooth_rand(p, seed):
    return 0.5 + 0.5 * gradient_noise(p * 0.15 + 40.0, seed)


class Placement:
    """Taper / lean / scale / grounding, solved on the low mesh and reused on the high."""

    def __init__(self, low_pts, spec):
        self.spec = spec
        z = low_pts[:, 2]
        self.zmin, self.zmax = float(z.min()), float(z.max())
        self.taper = spec["taper"]
        th = math.radians(spec["lean_deg"])
        self.rot = np.array([[math.cos(th), 0, math.sin(th)], [0, 1, 0], [-math.sin(th), 0, math.cos(th)]])
        self.low_c = low_pts
        self.sxy = self.sz = 1.0
        self.cx = self.cy = self.z0 = 0.0

    def _taper_rot(self, pts):
        t = (pts[:, 2] - self.zmin) / max(self.zmax - self.zmin, 1e-6)
        s = 1.0 - self.taper * t
        q = pts.copy()
        q[:, 0] *= s
        q[:, 1] *= s
        return q @ self.rot.T

    def _scale(self, pts):
        return pts * np.array([self.sxy, self.sxy, self.sz])

    def fit(self, faces):
        """Height first, then footprint scale so the volume lands exactly on budget."""
        spec = self.spec
        pts = self._taper_rot(self.low_c)
        if spec["mode"] == "volume":
            self.sz = spec["height"] / float(pts[:, 2].max() - pts[:, 2].min())
            v1 = signed_volume_cm3(pts * np.array([1.0, 1.0, self.sz]), faces) / 1000.0
            self.sxy = math.sqrt(spec["volume_l"] / v1)
        else:  # pebbles: the largest dimension equals the requested size
            ext = pts.max(axis=0) - pts.min(axis=0)
            self.sz = self.sxy = spec["max_dim"] / float(ext.max())
        pts = self._scale(pts)
        # ground: lowest point at z = 0, origin at the centre of the footprint
        self.z0 = float(pts[:, 2].min())
        foot = pts[pts[:, 2] < self.z0 + 0.12 * float(pts[:, 2].max() - self.z0)]
        self.cx, self.cy = float(foot[:, 0].mean()), float(foot[:, 1].mean())

    def finish(self, canonical):
        pts = self._scale(self._taper_rot(canonical))
        pts[:, 0] -= self.cx
        pts[:, 1] -= self.cy
        pts[:, 2] -= self.z0
        return pts


def build_specs(seed):
    """Seeded size/shape plan for all 36 pieces (see README for the budget)."""
    rng = np.random.default_rng(seed)
    specs = []
    tall = [
        # height cm, volume L, W:D (as fraction of height), lean deg, taper
        (16.4, 0.95, (0.62, 0.36), 6.0, 0.22),
        (15.3, 0.90, (0.66, 0.38), -8.0, 0.16),
        (14.6, 0.85, (0.70, 0.34), 4.5, 0.26),
    ]
    for i, (h, v, (w, d), lean, taper) in enumerate(tall, 1):
        specs.append(dict(
            name=f"stone_tall_{i}", cls="tall", mode="volume", height=h, volume_l=v,
            axes=(h * w / 2, h * d / 2, h / 2), lean_deg=lean, taper=taper, facets=6,
            blend=14.0, ell=1.3, lump=0.03, detail=1.0, seed=seed * 1000 + 10 + i, vs=6, hs=7,
        ))
    mid_h = [9.8, 8.4, 10.4, 7.6, 9.0, 8.0, 10.0, 7.2]
    mid_w = [1.05, 1.5, 0.85, 1.35, 1.1, 1.25, 0.95, 1.55]
    mid_d = [0.75, 0.8, 0.62, 0.95, 0.7, 0.85, 0.72, 0.9]
    lean = [5, -7, 9, -4, 6, -10, 3.5, 8]
    for i in range(8):
        specs.append(dict(
            name=f"stone_mid_{i + 1}", cls="mid", mode="volume", height=mid_h[i], volume_l=0.30,
            axes=(mid_h[i] * mid_w[i] / 2, mid_h[i] * mid_d[i] / 2, mid_h[i] / 2), lean_deg=lean[i],
            taper=float(rng.uniform(0.05, 0.2)), facets=8, blend=12.0, ell=1.3, lump=0.03, detail=1.0,
            seed=seed * 1000 + 100 + i, vs=5, hs=7,
        ))
    for i in range(25):
        big = rng.choice([3.2, 4.1, 4.5, 4.8], p=[0.2, 0.3, 0.3, 0.2]) if i % 5 else rng.uniform(2.1, 2.9)
        L = float(np.clip(big + rng.uniform(-0.25, 0.2), 2.0, 4.9))
        w, hh = rng.uniform(0.62, 0.92), rng.uniform(0.42, 0.66)
        specs.append(dict(
            name=f"pebble_{i + 1:02d}", cls="pebble", mode="maxdim", max_dim=L,
            axes=(L / 2, L * w / 2, L * hh / 2), lean_deg=float(rng.uniform(-9, 9)), taper=float(rng.uniform(0.0, 0.1)),
            facets=6, blend=7.0, ell=1.15, lump=0.035, detail=0.32, seed=seed * 1000 + 200 + i, vs=4, hs=6,
        ))
    return specs


# --------------------------------------------------------------------------- #
# materials / baking
# --------------------------------------------------------------------------- #
def new_image(name, size, color, colorspace):
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    img.generated_color = color
    img.colorspace_settings.name = colorspace
    return img


def bake_material(imgs):
    """One material whose tree holds the target images (active node = bake target)."""
    mat = bpy.data.materials.new("stones_bake")
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = {}
    for key, img in imgs.items():
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = img
        n.name = key
        nodes[key] = n
    return mat, nodes


def set_bake_target(mat_nodes, key):
    for k, n in mat_nodes.items():
        n.select = k == key
    mat_nodes[key].id_data.nodes.active = mat_nodes[key]


def high_material(color_attr_name):
    mat = bpy.data.materials.new("stones_high")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = color_attr_name
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 1.0
    return mat


def setup_bake_scene(ao_distance=1.2):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = False
    scene.cycles.samples = 1
    scene.cycles.use_adaptive_sampling = False
    world = bpy.data.worlds.new("bakeworld")
    scene.world = world
    try:
        world.light_settings.distance = ao_distance
    except Exception as exc:  # pragma: no cover
        print("WARN cannot set AO distance:", exc)
    b = scene.render.bake
    b.use_selected_to_active = True
    b.cage_extrusion = 1.0
    b.max_ray_distance = 2.0
    b.margin = 10
    b.margin_type = "EXTEND"
    b.use_clear = False
    b.normal_space = "TANGENT"
    b.normal_r, b.normal_g, b.normal_b = "POS_X", "POS_Y", "POS_Z"
    return scene


def run_bake(kind, samples, **kw):
    scene = bpy.context.scene
    scene.cycles.samples = samples
    bpy.ops.object.bake(type=kind, **kw)


def pack_uvs(objs, unwrap=True):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    if unwrap:
        bpy.ops.uv.smart_project(angle_limit=math.radians(86), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin=0.005)
    bpy.ops.object.mode_set(mode="OBJECT")


def finalize_material(name, normal_img, ao_img, color_img, tint=None):
    """Export material: baseColor + normal + occlusion (glTF Material Output group)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    bsdf.inputs["Roughness"].default_value = 0.62
    bsdf.inputs["Metallic"].default_value = 0.0
    mat.use_backface_culling = True  # closed meshes: exports doubleSided = false
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = color_img
    nt.links.new(tc.outputs["Color"], bsdf.inputs["Base Color"])
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = normal_img
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.space = "TANGENT"
    nm.uv_map = "UVMap"
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    ta = nt.nodes.new("ShaderNodeTexImage")
    ta.image = ao_img
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(ta.outputs["Color"], sep.inputs["Color"])
    grp = bpy.data.node_groups.get("glTF Material Output")
    if grp is None:
        grp = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        grp.interface.new_socket("Occlusion", socket_type="NodeSocketFloat", in_out="INPUT")
    gn = nt.nodes.new("ShaderNodeGroup")
    gn.node_tree = grp
    nt.links.new(sep.outputs["Red"], gn.inputs["Occlusion"])
    return mat


def export_glb(path, objs, extra_objs=()):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in list(objs) + list(extra_objs):
        o.select_set(True)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=True,
        export_yup=True, export_extras=True, export_tangents=True, export_texcoords=True,
        export_normals=True, export_materials="EXPORT", export_image_format="AUTO",
        export_jpeg_quality=90, export_cameras=False, export_lights=False,
        export_animations=False, export_skins=False, export_morph=False,
    )


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def save_image(img, path, fmt):
    scene = bpy.context.scene
    s = scene.render.image_settings
    s.file_format = fmt
    s.color_mode = "RGB"
    if fmt == "JPEG":
        s.quality = 92
    if fmt == "PNG":
        s.compression = 15
    img.save_render(path, scene=scene)
    s.file_format = "PNG"


def bake_atlas(parts, stage, tag, atlas=ATLAS, ao_samples=48, ao_gain=1.0):
    """Bake normal / AO / albedo of high-poly sources onto packed low-poly UVs.

    parts: list of dicts with 'low' (Blender object) and 'make_high' (callable
    returning (high_object, cleanup_callable)).
    Returns (normal_img, ao_img, color_img) re-loaded from disk.
    """
    imgs = {
        "normal": new_image(f"{tag}_normal", atlas, (0.5, 0.5, 1.0, 1.0), "Non-Color"),
        "ao": new_image(f"{tag}_ao", atlas, (1.0, 1.0, 1.0, 1.0), "Non-Color"),
        "color": new_image(f"{tag}_color", atlas, (0.5, 0.5, 0.5, 1.0), "sRGB"),
    }
    bmat, bnodes = bake_material(imgs)
    for p in parts:
        p["low"].data.materials.clear()
        p["low"].data.materials.append(bmat)
    setup_bake_scene()
    # Every piece is authored at the origin, so for baking park each one in its own cell far from the
    # others (AO rays would otherwise hit the 35 neighbouring shells); they all go back to the origin below.
    for i, p in enumerate(parts):
        p["low"].location = (i * 500.0, 0.0, 0.0)
    t0 = time.time()
    for i, p in enumerate(parts):
        low = p["low"]
        high, cleanup = p["make_high"]()
        high.location = low.location
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        high.select_set(True)
        low.select_set(True)
        bpy.context.view_layer.objects.active = low
        set_bake_target(bnodes, "normal")
        run_bake("NORMAL", 1)
        set_bake_target(bnodes, "ao")
        run_bake("AO", ao_samples)
        set_bake_target(bnodes, "color")
        run_bake("DIFFUSE", 1, pass_filter={"COLOR"})
        cleanup()
        print(f"  baked {low.name} ({i + 1}/{len(parts)}) t={time.time() - t0:.0f}s", flush=True)
    for p in parts:
        p["low"].location = (0.0, 0.0, 0.0)
    if ao_gain != 1.0:
        # Shallow pits only occlude a few percent; stretch the contrast so the map is worth shipping.
        px = np.empty(len(imgs["ao"].pixels), dtype=np.float32)
        imgs["ao"].pixels.foreach_get(px)
        rgb = px.reshape(-1, 4)
        rgb[:, :3] = 1.0 - np.clip((1.0 - rgb[:, :3]) * ao_gain, 0.0, 1.0)
        imgs["ao"].pixels.foreach_set(px)
        imgs["ao"].update()
    paths = {
        "normal": os.path.join(stage, f"{tag}_normal.png"),
        "ao": os.path.join(stage, f"{tag}_ao.jpg"),
        "color": os.path.join(stage, f"{tag}_color.jpg"),
    }
    save_image(imgs["normal"], paths["normal"], "PNG")
    save_image(imgs["ao"], paths["ao"], "JPEG")
    save_image(imgs["color"], paths["color"], "JPEG")
    loaded = {}
    for k, pth in paths.items():
        img = bpy.data.images.load(pth)
        img.colorspace_settings.name = "sRGB" if k == "color" else "Non-Color"
        loaded[k] = img
    return loaded["normal"], loaded["ao"], loaded["color"]


# --------------------------------------------------------------------------- #
# build: stones
# --------------------------------------------------------------------------- #
def build_stones(out_glb, seed, stage, atlas=ATLAS, only=None):
    reset_scene()
    specs = build_specs(seed)
    if only:
        specs = [s for s in specs if s["name"] in only]
    # pebbles and tall stones fix their own size; the mid stones then take up the rest of the 6.0 L budget
    order = [s for s in specs if s["cls"] == "pebble"] + [s for s in specs if s["cls"] == "tall"] + [s for s in specs if s["cls"] == "mid"]
    parts, report = [], []
    fixed_l = 0.0
    mids = [s for s in specs if s["cls"] == "mid"]
    weights = np.array([m["axes"][0] * m["axes"][1] * m["axes"][2] for m in mids])
    for spec in order:
        shape = Shape(spec)
        d_low, f_low = ico_template(spec["vs"])
        low_c = shape.low(d_low)
        pl = Placement(low_c, spec)
        if spec["cls"] == "mid" and not only:
            spec["volume_l"] = (TARGET_TOTAL_L - fixed_l) * float(weights[mids.index(spec)] / weights.sum())
        pl.fit(f_low)
        low_pts = pl.finish(low_c)
        vol_l = signed_volume_cm3(low_pts, f_low) / 1000.0
        if spec["cls"] != "mid":
            fixed_l += vol_l
        ext = low_pts.max(axis=0) - low_pts.min(axis=0)
        mesh = make_mesh(spec["name"] + "_mesh", low_pts, f_low)
        obj = new_object(spec["name"], mesh)
        obj["volumeL"] = vol_l
        obj["heightCm"] = float(ext[2])
        obj["maxDimCm"] = float(ext.max())
        report.append(dict(name=spec["name"], volumeL=vol_l, heightCm=float(ext[2]), widthCm=float(ext[0]), depthCm=float(ext[1])))

        def make_high(shape=shape, pl=pl, spec=spec):
            d_hi, f_hi = ico_template(spec["hs"])
            pts_c, albedo, _ = shape.high(d_hi)
            pts = pl.finish(pts_c)
            hm = make_mesh(spec["name"] + "_high", pts, f_hi)
            ca = hm.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
            lin = srgb_to_linear(np.repeat(albedo[:, None], 3, axis=1))
            rgba = np.concatenate([lin, np.ones((len(lin), 1))], axis=1).astype(np.float32)
            ca.data.foreach_set("color", rgba.ravel())
            hm.materials.append(high_material("Col"))
            ho = new_object(spec["name"] + "_high", hm)

            def cleanup():
                bpy.data.objects.remove(ho, do_unlink=True)
                bpy.data.meshes.remove(hm)

            return ho, cleanup

        parts.append(dict(low=obj, make_high=make_high, spec=spec))
    total = sum(r["volumeL"] for r in report)
    print(f"low meshes built: {len(parts)} pieces, total volume {total:.3f} L")
    pack_uvs([p["low"] for p in parts])
    normal, ao, color = bake_atlas(parts, stage, "stones", atlas=atlas, ao_gain=6.0)
    mat = finalize_material("stones", normal, ao, color)
    for p in parts:
        p["low"].data.materials.clear()
        p["low"].data.materials.append(mat)
    export_glb(out_glb, [p["low"] for p in parts])
    return sorted(report, key=lambda r: r["name"])


# --------------------------------------------------------------------------- #
# contact sheet (renders the shipped GLB, tinted like the runtime will)
# --------------------------------------------------------------------------- #
def render_scene(out_png, size=(2400, 1425), elevation_deg=32.0, samples=64, margin=1.08, key_energy=60000):
    """Orthographic render of every mesh in the scene, camera auto-fitted to their bounds."""
    scene = bpy.context.scene
    for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES"):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    if scene.render.engine == "CYCLES":
        scene.cycles.device = "CPU"
        scene.cycles.samples = samples
    else:
        try:
            scene.eevee.taa_render_samples = samples
        except Exception:
            pass
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.compression = 80
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("sheet")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.5, 0.5, 0.51, 1)
    bg.inputs["Strength"].default_value = 0.7
    scene.world = world

    el = math.radians(elevation_deg)
    right = Vector((1, 0, 0))
    up = Vector((0, math.sin(el), math.cos(el)))
    bpy.context.view_layer.update()
    pts = []
    for o in scene.objects:
        if o.type == "MESH" and o.name != "floor":
            pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
    xs = [p.dot(right) for p in pts]
    ys = [p.dot(up) for p in pts]
    center = sum(pts, Vector()) / len(pts)
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    aspect = size[0] / size[1]
    scale = max(max(xs) - min(xs), (max(ys) - min(ys)) * aspect) * margin

    cam = bpy.data.cameras.new("cam")
    cam.type = "ORTHO"
    cam.ortho_scale = scale
    cam.clip_end = 2000
    cobj = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(cobj)
    fwd = Vector((0, math.cos(el), -math.sin(el)))
    target = right * cx + up * cy
    cobj.location = target - fwd * 600
    cobj.rotation_euler = (math.radians(90) - el, 0, 0)
    scene.camera = cobj
    # soft key from front-left above (sun, slightly wide for soft shadow edges) + broad fill from the right
    sun = bpy.data.lights.new("key", "SUN")
    sun.energy = 3.2
    sun.angle = math.radians(14)
    so = bpy.data.objects.new("key", sun)
    scene.collection.objects.link(so)
    so.rotation_euler = (math.radians(48), 0, math.radians(32))
    fill = bpy.data.lights.new("fill", "AREA")
    fill.energy = key_energy * 0.5
    fill.size = 220
    fo = bpy.data.objects.new("fill", fill)
    scene.collection.objects.link(fo)
    fo.location = (center[0] + 170, center[1] - 110, 90)
    fo.rotation_euler = (Vector(center) - fo.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    print("rendered", out_png, "engine", scene.render.engine)


def tint_imported_materials(tint, roughness):
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            continue
        bsdf.inputs["Roughness"].default_value = roughness
        link = bsdf.inputs["Base Color"].links[0] if bsdf.inputs["Base Color"].is_linked else None
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["B"].default_value = tint
        if link:
            nt.links.new(link.from_socket, mix.inputs["A"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])


def floor_plane(size, z=0.0, color=(0.5, 0.5, 0.5, 1), center=(0, 0)):
    mesh = bpy.data.meshes.new("floor")
    h = size / 2
    mesh.from_pydata([(-h, -h, 0), (h, -h, 0), (h, h, 0), (-h, h, 0)], [], [(0, 1, 2, 3)])
    obj = new_object("floor", mesh)
    obj.location = (center[0], center[1], z)
    mat = bpy.data.materials.new("floor")
    mat.use_nodes = True
    mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = color
    mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
    obj.data.materials.append(mat)
    return obj


def contact_stones(glb, out_png, tint=(0.33, 0.44, 0.46, 1.0)):
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=glb)
    objs = {o.name: o for o in bpy.context.scene.objects if o.type == "MESH"}
    tint_imported_materials(tint, 0.46)
    # layout: talls back, mids middle, pebbles front (cm)
    talls = sorted(n for n in objs if n.startswith("stone_tall"))
    mids = sorted(n for n in objs if n.startswith("stone_mid"))
    pebs = sorted(n for n in objs if n.startswith("pebble"))
    for i, n in enumerate(talls):
        objs[n].location = ((i - 1) * 24, 36, 0)
    for i, n in enumerate(mids):
        objs[n].location = ((i - 3.5) * 14, 12, 0)
    for i, n in enumerate(pebs):
        row, col = divmod(i, 9)
        objs[n].location = ((col - 4) * 9, -12 - row * 9, 0)
    floor_plane(400, color=(0.62, 0.62, 0.63, 1))
    render_scene(out_png, size=(2400, 1425), elevation_deg=34)


# --------------------------------------------------------------------------- #
def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["build", "contact"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--glb")
    ap.add_argument("--seed", type=int, default=DEFAULT_SEED)
    ap.add_argument("--stage", default=None)
    ap.add_argument("--atlas", type=int, default=ATLAS)
    ap.add_argument("--only", default=None, help="comma-separated names (debug)")
    ap.add_argument("--report", default=None)
    args = ap.parse_args(argv)
    if args.mode == "build":
        stage = args.stage or os.path.dirname(os.path.abspath(args.out))
        os.makedirs(stage, exist_ok=True)
        rep = build_stones(args.out, args.seed, stage, atlas=args.atlas, only=args.only.split(",") if args.only else None)
        if args.report:
            import json
            with open(args.report, "w") as fh:
                json.dump(rep, fh, indent=2)
        print("TOTAL_VOLUME_L", round(sum(r["volumeL"] for r in rep), 4))
    else:
        contact_stones(args.glb, args.out)


if __name__ == "__main__":
    main()
