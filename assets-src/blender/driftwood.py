"""Two driftwood pieces with leaf-attachment empties (Blender 5.2 headless).

Authored from scratch; shares noise / baking / export / render helpers with stones.py.

Build:    blender -b --factory-startup -P driftwood.py -- build   --out driftwood.raw.glb [--seed 90]
Contact:  blender -b --factory-startup -P driftwood.py -- contact --glb driftwood.glb --out driftwood-contact.png

Output nodes (1 unit = 1 cm, +y up, origin at the footprint centre, lowest point y = 0):
  wood_fern      18-22 cm twisted branch with two side branches, children attach_fern_00..15
  wood_anubias    8-12 cm gnarled stub with one side branch,       children attach_anubias_00..09
Each attach_* empty sits on the upward-facing surface; its local +Y is the surface normal.
"""
import argparse
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True  # importing stones.py must not leave a __pycache__ in the repo
sys.path.insert(0, HERE)
import stones as lib  # noqa: E402  (shared helpers)

bpy = lib.bpy
if bpy is not None:
    from mathutils import Vector

DEFAULT_SEED = 90
ATLAS = 1024


# --------------------------------------------------------------------------- #
# centre lines
# --------------------------------------------------------------------------- #
def catmull_rom(ctrl, n=1500):
    P = np.asarray(ctrl, dtype=np.float64)
    ext = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    segs = len(P) - 1
    ts = np.linspace(0, segs, n)
    out = np.empty((n, 3))
    for k, t in enumerate(ts):
        i = min(int(t), segs - 1)
        u = t - i
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        out[k] = 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3)
    return out


def resample(path, S):
    seg = np.linalg.norm(np.diff(path, axis=0), axis=1)
    arc = np.concatenate([[0], np.cumsum(seg)])
    target = np.linspace(0, arc[-1], S)
    pts = np.stack([np.interp(target, arc, path[:, k]) for k in range(3)], axis=1)
    return pts, target


def frames(pts):
    T = np.gradient(pts, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    N = np.empty_like(T)
    ref = np.array([0.0, 0.0, 1.0])
    n0 = np.cross(T[0], ref)
    if np.linalg.norm(n0) < 1e-3:
        n0 = np.cross(T[0], [0.0, 1.0, 0.0])
    N[0] = n0 / np.linalg.norm(n0)
    for k in range(1, len(T)):  # parallel transport
        n = N[k - 1] - np.dot(N[k - 1], T[k]) * T[k]
        N[k] = n / np.linalg.norm(n)
    B = np.cross(T, N)
    return T, N, B


# --------------------------------------------------------------------------- #
# one branch tube
# --------------------------------------------------------------------------- #
class Tube:
    def __init__(self, ctrl, r0, r1, flare, ellipse, twist_turns, seed, name, knots=0, buried=0.0):
        self.dense = catmull_rom(ctrl)
        self.r0, self.r1, self.flare = r0, r1, flare
        self.ell, self.twist, self.seed, self.name = ellipse, twist_turns, seed, name
        self.buried = buried  # cm of the start that lies inside the parent (no attachments there)
        rng = np.random.default_rng(seed)
        length = float(np.linalg.norm(np.diff(self.dense, axis=0), axis=1).sum())
        self.length = length
        self.knots = [(rng.uniform(0.15, 0.85) * length, rng.uniform(0, 2 * math.pi), rng.uniform(0.35, 0.7), rng.uniform(0.12, 0.25)) for _ in range(knots)]

    def radius_profile(self, s):
        base = self.r0 + (self.r1 - self.r0) * s
        base = base * (1.0 + self.flare * np.exp(-((s / 0.14) ** 2)))
        e = 0.05  # rounded, worn ends
        for t in (s, 1.0 - s):
            base = base * np.where(t < e, 0.28 + 0.72 * np.sqrt(np.clip(1 - ((e - t) / e) ** 2, 0, 1)), 1.0)
        return base

    def surface(self, S, M, detail):
        """Ring grid (S, M, 3) of surface points plus per-ring info."""
        pts, a = resample(self.dense, S)
        T, N, B = frames(pts)
        s = a / a[-1]
        th = np.arange(M) * (2 * math.pi / M)
        phi = self.twist * 2 * math.pi * s
        R = self.radius_profile(s)
        aa = np.repeat(a[:, None], M, axis=1)
        tt = np.repeat(th[None, :], S, axis=0)
        # ring-local coordinates (cm) used by all noise so grain follows the branch
        ang = tt + 2 * math.pi * aa / 20.0 * 1.3  # spiral: grain winds ~0.9 turn per 23 cm
        rr = np.repeat(R[:, None], M, axis=1)
        x, y = rr * np.cos(ang), rr * np.sin(ang)
        flat = lambda q: q.reshape(-1)
        sd = self.seed
        # broad lumps (low-poly too): swelling and a little ovality drift
        lump = 1.0 + 0.11 * lib.fbm(np.stack([flat(aa) * 0.16, flat(np.cos(tt)) * 0.8, flat(np.sin(tt)) * 0.8], axis=1) + sd, sd + 3, 3).reshape(S, M)
        for ka, kt, kr, kh in self.knots:
            d_arc = (aa - ka)
            d_th = np.arctan2(np.sin(tt - kt), np.cos(tt - kt)) * rr
            d = np.sqrt(d_arc ** 2 + d_th ** 2)
            lump = lump + (kh / np.maximum(rr, 0.3)) * np.exp(-((d / kr) ** 2))
        e1, e2 = 1.0, self.ell
        cph, sph = np.cos(phi)[:, None], np.sin(phi)[:, None]
        ox = R[:, None] * (e1 * np.cos(tt) * cph - e2 * np.sin(tt) * sph)
        oy = R[:, None] * (e1 * np.cos(tt) * sph + e2 * np.sin(tt) * cph)
        off = N[:, None, :] * ox[..., None] + B[:, None, :] * oy[..., None]  # (S, M, 3)
        off = off * lump[..., None]
        er = off / np.maximum(np.linalg.norm(off, axis=2, keepdims=True), 1e-9)
        info = dict(pts=pts, T=T, a=a, s=s, R=R)
        albedo = None
        if detail:
            q = lambda ax, ay, az: np.stack([flat(ax), flat(ay), flat(az)], axis=1)
            # wide grooves, fine fibres, deep cracks, undulation (all stretched along the branch)
            n1 = 1.0 - np.abs(lib.gradient_noise(q(aa * 0.085, x * 0.75, y * 0.75) + 5.0, sd + 11))
            groove = lib.smoothstep(0.70, 0.93, n1).reshape(S, M)
            n4 = 1.0 - np.abs(lib.gradient_noise(q(aa * 0.14, x * 1.5, y * 1.5) + 41.0, sd + 19))
            fine = lib.smoothstep(0.84, 0.95, n4).reshape(S, M)
            n2 = lib.fbm(q(aa * 0.30, x * 1.7, y * 1.7) + 9.0, sd + 12, 2).reshape(S, M)
            warp = lib.fbm(q(aa * 0.1, x * 0.4, y * 0.4) + 2.0, sd + 13, 2)
            n3 = 1.0 - np.abs(lib.gradient_noise(q(aa * 0.05, x * 1.15, y * 1.15) + warp[:, None] * 0.8 + 17.0, sd + 14))
            crack = lib.smoothstep(0.88, 0.96, n3).reshape(S, M)
            undul = lib.fbm(q(aa * 0.32, x * 0.55, y * 0.55) + 3.0, sd + 15, 3).reshape(S, M)
            ridge = lib.smoothstep(-0.2, 0.6, lib.fbm(q(aa * 0.2, x * 1.4, y * 1.4) + 4.0, sd + 16, 2).reshape(S, M))
            fade = (lib.smoothstep(0.0, 0.09, s) * lib.smoothstep(0.0, 0.09, 1.0 - s))[:, None]
            # +0.5 lifts the bake source outside the low-poly shell (see Shape.high in stones.py)
            disp = fade * (-0.12 * groove - 0.03 * (0.5 - n2) - 0.15 * crack - 0.05 * fine + 0.13 * undul + 0.04 * ridge + 0.5)
            # knots: concentric dimples on top of the bump
            for ka, kt, kr, kh in self.knots:
                d_arc = aa - ka
                d_th = np.arctan2(np.sin(tt - kt), np.cos(tt - kt)) * rr
                d = np.sqrt(d_arc ** 2 + d_th ** 2)
                disp = disp - 0.07 * np.exp(-(((d - 0.55 * kr) / (0.16 * kr)) ** 2)) + 0.05 * np.exp(-((d / (0.4 * kr)) ** 2))
            off = off + er * disp[..., None]
            wob = lib.fbm(q(aa * 0.12, x * 0.3, y * 0.3) + 31.0, sd + 17, 3).reshape(S, M)
            base = np.array([0.40, 0.335, 0.275])
            col = base[None, None, :] * (1.0 + 0.16 * wob[..., None])
            grey = lib.smoothstep(0.0, 0.7, lib.fbm(q(aa * 0.07, x * 0.3, y * 0.3) + 61.0, sd + 18, 2).reshape(S, M))
            col = col * (1 - 0.35 * grey[..., None]) + np.array([0.46, 0.43, 0.40])[None, None, :] * 0.35 * grey[..., None]
            col = col * (1.0 - 0.22 * groove[..., None] - 0.1 * fine[..., None] - 0.42 * crack[..., None]) * (1.0 + 0.18 * ridge[..., None])
            albedo = np.clip(col, 0.03, 0.9)
        verts = pts[:, None, :] + off
        return verts, info, albedo

    def mesh(self, S, M, detail):
        """Returns verts (N,3), tris (F,3), uv per tri corner (F,3,2), albedo per vert (N,3) or None, plus ring metadata."""
        grid, info, albedo = self.surface(S, M, detail)
        pts = info["pts"]
        tip0 = pts[0] - (pts[1] - pts[0]) / np.linalg.norm(pts[1] - pts[0]) * 0.12 * info["R"][0]
        tip1 = pts[-1] + (pts[-1] - pts[-2]) / np.linalg.norm(pts[-1] - pts[-2]) * 0.12 * info["R"][-1]
        verts = np.concatenate([grid.reshape(-1, 3), tip0[None], tip1[None]], axis=0)
        i_tip0, i_tip1 = S * M, S * M + 1
        idx = lambda k, j: k * M + (j % M)
        tris, uvs = [], []
        circ = 2 * math.pi * float(info["R"].mean())
        a = info["a"]
        for k in range(S - 1):
            for j in range(M):
                a0, a1, b0, b1 = idx(k, j), idx(k, j + 1), idx(k + 1, j), idx(k + 1, j + 1)
                tris.append((a0, a1, b1))
                tris.append((a0, b1, b0))
                u0, u1 = j / M * circ, (j + 1) / M * circ
                v0, v1 = a[k], a[k + 1]
                uvs.append(((u0, v0), (u1, v0), (u1, v1)))
                uvs.append(((u0, v0), (u1, v1), (u0, v1)))
        # caps: fans around the end points, in their own small UV discs
        for ring, tip, sign, ox in ((0, i_tip0, -1, -6.0), (S - 1, i_tip1, 1, -3.0)):
            r = float(info["R"][ring])
            for j in range(M):
                p, q_ = idx(ring, j), idx(ring, j + 1)
                ang0, ang1 = 2 * math.pi * j / M, 2 * math.pi * (j + 1) / M
                c = (ox - circ, 0.0)
                pa = (c[0] + r * math.cos(ang0), c[1] + r * math.sin(ang0))
                pb = (c[0] + r * math.cos(ang1), c[1] + r * math.sin(ang1))
                if sign < 0:
                    tris.append((p, tip, q_))
                    uvs.append((pa, c, pb))
                else:
                    tris.append((p, q_, tip))
                    uvs.append((pa, pb, c))
        alb = None
        if albedo is not None:
            alb = np.concatenate([albedo.reshape(-1, 3), albedo[0].mean(0, keepdims=True), albedo[-1].mean(0, keepdims=True)], axis=0)
        return verts, np.array(tris, dtype=np.int64), np.array(uvs, dtype=np.float64), alb, dict(S=S, M=M, info=info, grid_shape=(S, M))


class Piece:
    """A set of tubes making one driftwood node."""

    def __init__(self, name, tubes, target_len, n_attach, seed, prefix):
        self.name, self.tubes, self.target_len, self.n_attach, self.seed, self.prefix = name, tubes, target_len, n_attach, seed, prefix

    def build(self, low_res, high_res):
        """Build low and high meshes, apply one common placement (uniform scale, ground, footprint centre)."""
        out = {}
        for tag, (S_main, M_main, S_br, M_br, detail) in (("low", low_res), ("high", high_res)):
            vs, ts, us, cs, off = [], [], [], [], 0
            owners, tips = [], []
            for ti, tube in enumerate(self.tubes):
                S, M = (S_main, M_main) if ti == 0 else (S_br, M_br)
                if tube.length < 3.0:
                    S, M = max(S_br // 3, 8), (M_br if tag == "high" else 10)
                v, t, u, c, meta = tube.mesh(S, M, detail)
                vs.append(v)
                ts.append(t + off)
                us.append(u)
                if c is not None:
                    cs.append(c)
                owners.append(np.full(len(v), ti))
                tips += [off + len(v) - 2, off + len(v) - 1]
                off += len(v)
            out[tag] = dict(
                verts=np.concatenate(vs), tris=np.concatenate(ts), uv=np.concatenate(us),
                albedo=np.concatenate(cs) if cs else None, owner=np.concatenate(owners), tips=tips,
            )
        low = out["low"]["verts"]
        ext = low.max(axis=0) - low.min(axis=0)
        k = self.target_len / float(ext.max())
        zmin = float((low * k)[:, 2].min())
        foot = (low * k)[(low * k)[:, 2] < zmin + 0.12 * float((low * k)[:, 2].max() - zmin)]
        cx, cy = float(foot[:, 0].mean()), float(foot[:, 1].mean())
        for tag in out:
            v = out[tag]["verts"] * k
            v[:, 0] -= cx
            v[:, 1] -= cy
            v[:, 2] -= zmin
            out[tag]["verts"] = v
            out[tag]["uv"] = out[tag]["uv"] * k
        # outward winding (positive volume)
        if lib.signed_volume_cm3(out["low"]["verts"], out["low"]["tris"]) < 0:
            for tag in out:
                out[tag]["tris"] = out[tag]["tris"][:, ::-1].copy()
                out[tag]["uv"] = out[tag]["uv"][:, ::-1, :].copy()
        self.scale = k
        self.shift = (cx, cy, zmin)
        return out

    def envelopes(self):
        """(centre line, radius) per tube in final coordinates, to tell which surface is covered by another tube."""
        out = []
        cx, cy, zmin = self.shift
        for tube in self.tubes:
            pts, a = resample(tube.dense, 240)
            r = tube.radius_profile(a / a[-1]) * 1.12 * self.scale
            c = pts * self.scale
            c[:, 0] -= cx
            c[:, 1] -= cy
            c[:, 2] -= zmin
            out.append((c, r))
        return out


# --------------------------------------------------------------------------- #
# the two pieces
# --------------------------------------------------------------------------- #
def branch_from(trunk, t, direction, length, bend, r0, r1, seed, name, sink=0.45):
    """A side branch leaving the trunk centre line at fraction t, starting a little inside the trunk."""
    pts, _ = resample(trunk.dense, 200)
    i = int(t * (len(pts) - 1))
    p0 = pts[i]
    d = np.asarray(direction, float)
    d /= np.linalg.norm(d)
    side = np.cross(d, [0, 0, 1.0])
    side = side / max(np.linalg.norm(side), 1e-6)
    ctrl = [p0 - d * sink * trunk.r0]
    for f in (0.0, 0.33, 0.66, 1.0):
        ctrl.append(p0 + d * length * f + side * bend * math.sin(f * math.pi * 0.9) + np.array([0, 0, 1.0]) * 0.18 * bend * f * f * length * 0.2)
    return Tube(ctrl, r0, r1, 0.55, 0.82, 0.4, seed, name, knots=1, buried=sink * trunk.r0 * 2)


def piece_fern(seed):
    s = seed * 10 + 1
    trunk = Tube(
        [(0, 0, 1.2), (3.6, 1.9, 2.1), (8.2, -1.8, 3.1), (13.2, 1.7, 2.2), (19.8, -0.4, 3.6)],
        r0=1.65, r1=0.95, flare=0.4, ellipse=0.8, twist_turns=1.6, seed=s, name="trunk", knots=3,
    )
    b1 = branch_from(trunk, 0.34, (0.4, -0.55, 0.85), 7.0, 1.6, 0.9, 0.34, s + 1, "branch_a")
    b2 = branch_from(trunk, 0.63, (0.35, 0.55, 0.8), 5.6, -1.4, 0.75, 0.3, s + 2, "branch_b")
    b3 = branch_from(trunk, 0.15, (-0.2, 0.9, -0.15), 1.9, 0.2, 0.55, 0.35, s + 3, "stub_a", sink=0.6)
    b4 = branch_from(trunk, 0.82, (0.3, -0.9, 0.2), 1.5, 0.1, 0.45, 0.3, s + 4, "stub_b", sink=0.6)
    return Piece("wood_fern", [trunk, b1, b2, b3, b4], 20.4, 16, s, "attach_fern")


def piece_anubias(seed):
    s = seed * 10 + 5
    trunk = Tube(
        [(0, 0, 1.0), (2.8, 1.1, 1.8), (6.0, -1.0, 2.3), (9.6, 0.5, 1.6)],
        r0=1.45, r1=1.0, flare=0.5, ellipse=0.78, twist_turns=1.0, seed=s, name="trunk", knots=2,
    )
    b1 = branch_from(trunk, 0.48, (0.3, 0.6, 0.78), 4.4, 0.9, 0.8, 0.32, s + 1, "branch_a")
    b2 = branch_from(trunk, 0.2, (-0.2, -0.9, 0.1), 1.4, 0.1, 0.45, 0.3, s + 2, "stub_a", sink=0.6)
    return Piece("wood_anubias", [trunk, b1, b2], 10.2, 10, s, "attach_anubias")


# --------------------------------------------------------------------------- #
# Blender mesh creation and attachment points
# --------------------------------------------------------------------------- #
def mesh_with_uv(name, verts, tris, uv):
    mesh = lib.make_mesh(name, verts, tris)
    layer = mesh.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", np.asarray(uv, dtype=np.float32).reshape(-1))
    return mesh


def pick_attachments(verts, normals, owner, envelopes, tips, n, seed):
    """Farthest-point samples over upward-facing surface vertices.

    Skips the tube tips and the part of a branch that is buried in the trunk, so every
    point is real, visible wood surface where a leaf base can sit.
    """
    rng = np.random.default_rng(seed)
    cand = np.where(normals[:, 2] > 0.35)[0]
    trunk_pts = verts[owner == 0][::5]
    keep = []
    for i in cand:
        if min(np.linalg.norm(t - verts[i]) for t in tips) < 1.1:
            continue
        if owner[i] != 0 and np.min(np.linalg.norm(trunk_pts - verts[i], axis=1)) < 0.6:
            continue
        # covered by a different tube (the flare of a branch or stub sitting on this surface)?
        covered = False
        for ti, (c, r) in enumerate(envelopes):
            if ti == owner[i]:
                continue
            d = np.linalg.norm(c - verts[i], axis=1)
            j = int(np.argmin(d))
            if d[j] < r[j] * 1.1 + 0.1:
                covered = True
                break
        if covered:
            continue
        keep.append(i)
    cand = np.array(keep)
    pts = verts[cand]
    chosen = [int(rng.integers(len(cand)))]
    dist = np.linalg.norm(pts - pts[chosen[0]], axis=1)
    for _ in range(n - 1):
        j = int(np.argmax(dist + rng.uniform(0, 0.15, size=len(dist))))
        chosen.append(j)
        dist = np.minimum(dist, np.linalg.norm(pts - pts[j], axis=1))
    return cand[np.array(chosen)]


def build_wood(out_glb, seed, stage, atlas=ATLAS):
    lib.reset_scene()
    pieces = [piece_fern(seed), piece_anubias(seed)]
    parts, report, empties_plan = [], [], []
    low_res = (64, 24, 34, 16, False)
    high_res = (560, 160, 240, 96, True)
    for pc in pieces:
        built = pc.build(low_res, high_res)
        lo = built["low"]
        mesh = mesh_with_uv(pc.name + "_mesh", lo["verts"], lo["tris"], lo["uv"])
        obj = lib.new_object(pc.name, mesh)
        ext = lo["verts"].max(axis=0) - lo["verts"].min(axis=0)
        obj["volumeL"] = lib.signed_volume_cm3(lo["verts"], lo["tris"]) / 1000.0
        obj["heightCm"] = float(ext[2])
        obj["lengthCm"] = float(ext.max())
        report.append(dict(name=pc.name, lengthCm=float(ext.max()), heightCm=float(ext[2]), widthCm=float(ext[0]), depthCm=float(ext[1])))
        normals = np.array([v.normal[:] for v in mesh.vertices])
        tips = [lo["verts"][i] for i in lo["tips"]]
        picks = pick_attachments(lo["verts"], normals, lo["owner"], pc.envelopes(), tips, pc.n_attach, pc.seed)
        empties_plan.append((pc, obj, lo["verts"][picks], normals[picks]))

        def make_high(pc=pc, hi=built["high"]):
            hm = mesh_with_uv(pc.name + "_high", hi["verts"], hi["tris"], hi["uv"])
            ca = hm.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
            lin = lib.srgb_to_linear(hi["albedo"])
            rgba = np.concatenate([lin, np.ones((len(lin), 1))], axis=1).astype(np.float32)
            ca.data.foreach_set("color", rgba.ravel())
            hm.materials.append(lib.high_material("Col"))
            ho = lib.new_object(pc.name + "_high", hm)

            def cleanup():
                bpy.data.objects.remove(ho, do_unlink=True)
                bpy.data.meshes.remove(hm)

            return ho, cleanup

        parts.append(dict(low=obj, make_high=make_high))
    lib.pack_uvs([p["low"] for p in parts], unwrap=False)
    normal, ao, color = lib.bake_atlas(parts, stage, "driftwood", atlas=atlas, ao_samples=32)
    mat = lib.finalize_material("driftwood", normal, ao, color)
    for p in parts:
        p["low"].data.materials.clear()
        p["low"].data.materials.append(mat)
    empties = []
    for pc, obj, pts, nrm in empties_plan:
        for i, (p, n) in enumerate(zip(pts, nrm)):
            e = bpy.data.objects.new(f"{pc.prefix}_{i:02d}", None)
            e.empty_display_type = "ARROWS"
            e.empty_display_size = 0.6
            bpy.context.scene.collection.objects.link(e)
            e.parent = obj
            e.location = Vector(p.tolist())
            nv = Vector(n.tolist()).normalized()
            up = "X" if abs(nv.y) > 0.98 else "Y"
            e.rotation_mode = "QUATERNION"
            e.rotation_quaternion = nv.to_track_quat("Z", up)  # Blender +Z -> glTF +Y after export
            empties.append(e)
    lib.export_glb(out_glb, [p["low"] for p in parts], empties)
    return report


# --------------------------------------------------------------------------- #
def contact_wood(glb, out_png):
    lib.reset_scene()
    bpy.ops.import_scene.gltf(filepath=glb)
    objs = {o.name: o for o in bpy.context.scene.objects}
    lib.tint_imported_materials((1.0, 1.0, 1.0, 1.0), 0.6)
    meshes = {n: o for n, o in objs.items() if o.type == "MESH"}
    gap = 30.0
    for row, name in enumerate(["wood_fern", "wood_anubias"]):
        o = meshes[name]
        o.location = (-gap / 2, -row * 20.0, 0)
        # marker twin: same mesh plus small leaf-base markers where each attach empty sits
        twin = o.copy()
        twin.data = o.data
        bpy.context.scene.collection.objects.link(twin)
        twin.location = (gap / 2, -row * 20.0, 0)
        mark = bpy.data.materials.new(f"marker{row}")
        mark.use_nodes = True
        mark.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.1, 0.9, 0.2, 1)
        bpy.context.view_layer.update()
        for e in [c for c in o.children if c.name.startswith("attach_")]:
            # the importer maps glTF local +Y to Blender local +Z, so the stalk follows local +Z
            base = e.matrix_world.translation + Vector((gap, 0, 0))
            axis = (e.matrix_world.to_3x3() @ Vector((0, 0, 1))).normalized()
            bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.16, radius2=0.0, depth=1.6, location=base + axis * 0.8)
            c = bpy.context.object
            c.rotation_mode = "QUATERNION"
            c.rotation_quaternion = axis.to_track_quat("Z", "Y")
            c.data.materials.append(mark)
    # hide the imported empties' own display (they never render anyway)
    lib.floor_plane(400, color=(0.62, 0.62, 0.63, 1))
    lib.render_scene(out_png, size=(2200, 1400), elevation_deg=28, margin=1.1)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["build", "contact"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--glb")
    ap.add_argument("--seed", type=int, default=DEFAULT_SEED)
    ap.add_argument("--stage", default=None)
    ap.add_argument("--atlas", type=int, default=ATLAS)
    ap.add_argument("--report", default=None)
    args = ap.parse_args(argv)
    if args.mode == "build":
        stage = args.stage or os.path.dirname(os.path.abspath(args.out))
        os.makedirs(stage, exist_ok=True)
        rep = build_wood(args.out, args.seed, stage, atlas=args.atlas)
        if args.report:
            import json
            with open(args.report, "w") as fh:
                json.dump(rep, fh, indent=2)
        for r in rep:
            print("WOOD", r)
    else:
        contact_wood(args.glb, args.out)


if __name__ == "__main__":
    main()
