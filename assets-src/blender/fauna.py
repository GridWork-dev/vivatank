"""Generate public/assets/fauna.glb: the five creatures of the "Midnight community".

Build (Blender 5.2.3, headless, from the repo root):

    Blender -b --factory-startup -P assets-src/blender/fauna.py -- --out public/assets/fauna.glb

Contact sheet of an exported GLB (re-imported, Eevee, mid-grey studio):

    Blender -b --factory-startup -P assets-src/blender/fauna.py -- \
        --contact docs/assets/fauna-contact.png --glb public/assets/fauna.glb

Model conventions used by the renderer:
- 1 unit = 1 cm. Geometry is authored in the glTF frame (x = head, y = back, z = the
  creature's right side) and converted to Blender's Z-up frame only when a mesh is created,
  so the exporter's Y-up conversion gives back exactly these coordinates.
- Each creature is a root node at the origin, its total x-extent centred on 0 and its body's
  mid-height on y = 0. Fish children: <id>_body (opaque, textured, eyes and barbels merged in)
  and <id>_fins (one double-sided, alpha-blended mesh). Amano children: amano_body plus one
  mesh per leg and antenna, each with its node origin at its root joint.
- Bodies are lofted rings along x (uniform pitch, extra rings only in the stiff nose cap),
  so the runtime can bend them along the spine by x.
- Textures are painted procedurally with numpy straight into UV space (u along the body,
  v around it, seam on the belly), saved as JPEG (opaque) or PNG (alpha) and packed.
"""
import argparse
import math
import os
import sys
import tempfile

import bmesh
import bpy
import numpy as np

TAU = 2.0 * math.pi

# --------------------------------------------------------------------------------------
# small maths helpers
# --------------------------------------------------------------------------------------


def pchip(points):
    """Monotone cubic (Fritsch-Carlson) interpolant through (x, y) points; vectorised."""
    xs = np.array([p[0] for p in points], float)
    ys = np.array([p[1] for p in points], float)
    n = len(xs)
    h = np.diff(xs)
    d = np.diff(ys) / h
    m = np.zeros(n)
    if n == 2:
        m[:] = d[0]
    else:
        for k in range(1, n - 1):
            if d[k - 1] * d[k] > 0:
                w1 = 2 * h[k] + h[k - 1]
                w2 = h[k] + 2 * h[k - 1]
                m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k])

        def end(h0, h1, d0, d1):
            mm = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1)
            if np.sign(mm) != np.sign(d0):
                return 0.0
            if np.sign(d0) != np.sign(d1) and abs(mm) > abs(3 * d0):
                return 3 * d0
            return mm

        m[0] = end(h[0], h[1], d[0], d[1])
        m[-1] = end(h[-1], h[-2], d[-1], d[-2])

    def f(t):
        t = np.clip(np.asarray(t, float), xs[0], xs[-1])
        k = np.clip(np.searchsorted(xs, t, side="right") - 1, 0, n - 2)
        s = (t - xs[k]) / h[k]
        s2, s3 = s * s, s * s * s
        return ((2 * s3 - 3 * s2 + 1) * ys[k] + (s3 - 2 * s2 + s) * h[k] * m[k]
                + (-2 * s3 + 3 * s2) * ys[k + 1] + (s3 - s2) * h[k] * m[k + 1])

    return f


def sstep(e0, e1, x):
    t = np.clip((np.asarray(x, float) - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def frac(x):
    return x - np.floor(x)


def srgb_to_lin(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(np.asarray(c, float), 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1.0 / 2.4) - 0.055)


def hexc(h):
    h = h.lstrip("#")
    return srgb_to_lin(np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]))


def mixc(a, b, t):
    """Blend colours (..., 3) by a scalar field t (...)."""
    t = np.asarray(t, float)[..., None]
    return np.asarray(a, float) + (np.asarray(b, float) - np.asarray(a, float)) * t


def norm(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def _hash3(ix, iy, iz, seed):
    h = (ix.astype(np.int64).astype(np.uint64) * np.uint64(73856093)) \
        ^ (iy.astype(np.int64).astype(np.uint64) * np.uint64(19349663)) \
        ^ (iz.astype(np.int64).astype(np.uint64) * np.uint64(83492791)) \
        ^ np.uint64((seed * 2654435761) & 0xFFFFFFFF)
    h = (h ^ (h >> np.uint64(13))) * np.uint64(1274126177)
    h = h ^ (h >> np.uint64(16))
    return (h & np.uint64(0xFFFFFF)).astype(np.float64) / float(0xFFFFFF)


def vnoise3(x, y, z, seed=0):
    """Smooth value noise in [0, 1]."""
    xi, yi, zi = np.floor(x), np.floor(y), np.floor(z)
    xf, yf, zf = x - xi, y - yi, z - zi
    u, v, w = xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf), zf * zf * (3 - 2 * zf)
    out = 0.0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                wgt = (u if dx else 1 - u) * (v if dy else 1 - v) * (w if dz else 1 - w)
                out = out + wgt * _hash3(xi + dx, yi + dy, zi + dz, seed)
    return out


def fbm3(x, y, z, octaves=4, seed=0):
    total, amp, norm_ = 0.0, 1.0, 0.0
    for o in range(octaves):
        f = 2.0 ** o
        total = total + amp * vnoise3(x * f, y * f, z * f, seed + 17 * o)
        norm_ += amp
        amp *= 0.5
    return total / norm_


def ellipse_perimeter(a, b):
    a, b = np.abs(a), np.abs(b)
    return math.pi * (3 * (a + b) - np.sqrt(np.maximum((3 * a + b) * (a + 3 * b), 0.0)))


# --------------------------------------------------------------------------------------
# geometry containers (glTF frame)
# --------------------------------------------------------------------------------------


class Part:
    """Polygons with per-corner UVs, in the glTF frame."""

    def __init__(self):
        self.verts = []   # list of (x, y, z)
        self.faces = []   # list of vertex-index tuples
        self.uvs = []     # list (per face) of tuples of (u, v)

    def add(self, other):
        off = len(self.verts)
        self.verts.extend(other.verts)
        self.faces.extend(tuple(i + off for i in f) for f in other.faces)
        self.uvs.extend(other.uvs)
        return self

    def array(self):
        return np.asarray(self.verts, float).reshape(-1, 3)

    def transform(self, scale=1.0, offset=(0.0, 0.0, 0.0)):
        v = self.array() * scale + np.asarray(offset, float)
        self.verts = [tuple(p) for p in v]
        return self

    def mirrored_z(self):
        p = Part()
        p.verts = [(x, y, -z) for (x, y, z) in self.verts]
        p.faces = [tuple(reversed(f)) for f in self.faces]
        p.uvs = [tuple(reversed(uv)) for uv in self.uvs]
        return p


def grid_part(P, uv_of):
    """Quad grid from a (na+1, nb+1, 3) array of points; uv_of(a, b) maps grid params to UV."""
    na, nb = P.shape[0] - 1, P.shape[1] - 1
    part = Part()
    part.verts = [tuple(P[i, j]) for i in range(na + 1) for j in range(nb + 1)]

    def idx(i, j):
        return i * (nb + 1) + j

    for i in range(na):
        for j in range(nb):
            corners = ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))
            part.faces.append(tuple(idx(a, b) for a, b in corners))
            part.uvs.append(tuple(uv_of(a / na, b / nb) for a, b in corners))
    return part


def cell_mapper(cell, size, inset_px=2.0):
    """Map (a, b) in [0, 1]^2 into a pixel rectangle (x0, y0, x1, y1) of a size=(W, H) texture."""
    x0, y0, x1, y1 = cell
    W, H = size
    ix, iy = inset_px / W, inset_px / H
    u0, v0, u1, v1 = x0 / W + ix, y0 / H + iy, x1 / W - ix, y1 / H - iy
    return lambda a, b: (u0 + (u1 - u0) * a, v0 + (v1 - v0) * b)


def cell_grid(cell, inset_px=2.0):
    """(a, b) coordinates of every texel centre of a cell, matching cell_mapper."""
    x0, y0, x1, y1 = cell
    xs = (np.arange(x0, x1) + 0.5 - x0 - inset_px) / (x1 - x0 - 2 * inset_px)
    ys = (np.arange(y0, y1) + 0.5 - y0 - inset_px) / (y1 - y0 - 2 * inset_px)
    A, B = np.meshgrid(np.clip(xs, 0, 1), np.clip(ys, 0, 1))
    return A, B


def tube_along(points, radii, sides, uv_of, cap_start=True, cap_end=True):
    """Tube along a polyline with parallel-transport frames. uv_of(t, k) with t along, k around."""
    P = np.asarray(points, float)
    n = len(P)
    T = np.zeros_like(P)
    T[1:-1] = P[2:] - P[:-2]
    T[0] = P[1] - P[0]
    T[-1] = P[-1] - P[-2]
    T /= np.linalg.norm(T, axis=1)[:, None]
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    arc = np.concatenate([[0.0], np.cumsum(seg)])
    arc /= arc[-1]
    ref = np.array([0.0, 1.0, 0.0]) if abs(T[0][1]) < 0.9 else np.array([1.0, 0.0, 0.0])
    N = np.cross(ref, T[0])
    N /= np.linalg.norm(N)
    frames = []
    for i in range(n):
        N = N - np.dot(N, T[i]) * T[i]
        N /= np.linalg.norm(N)
        frames.append((N.copy(), np.cross(T[i], N)))
    part = Part()
    for i in range(n):
        Ni, Bi = frames[i]
        for k in range(sides):
            ang = TAU * k / sides
            part.verts.append(tuple(P[i] + radii[i] * (math.cos(ang) * Ni + math.sin(ang) * Bi)))
    for i in range(n - 1):
        for k in range(sides):
            k2 = (k + 1) % sides
            part.faces.append((i * sides + k, i * sides + k2, (i + 1) * sides + k2, (i + 1) * sides + k))
            part.uvs.append((uv_of(arc[i], k / sides), uv_of(arc[i], (k + 1) / sides),
                             uv_of(arc[i + 1], (k + 1) / sides), uv_of(arc[i + 1], k / sides)))
    if cap_start:
        c = len(part.verts)
        part.verts.append(tuple(P[0] - T[0] * radii[0] * 0.6))
        for k in range(sides):
            k2 = (k + 1) % sides
            part.faces.append((c, k2, k))
            part.uvs.append((uv_of(0.0, (k + 0.5) / sides), uv_of(0.0, (k + 1) / sides), uv_of(0.0, k / sides)))
    if cap_end:
        c = len(part.verts)
        part.verts.append(tuple(P[-1] + T[-1] * radii[-1] * 0.8))
        base = (n - 1) * sides
        for k in range(sides):
            k2 = (k + 1) % sides
            part.faces.append((base + k, base + k2, c))
            part.uvs.append((uv_of(1.0, k / sides), uv_of(1.0, (k + 1) / sides), uv_of(1.0, (k + 0.5) / sides)))
    return part


def catmull(points, samples_per_seg=8):
    """Centripetal-ish Catmull-Rom resampling of a polyline (keeps end points)."""
    P = np.asarray(points, float)
    ext = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for k in range(samples_per_seg):
            t = k / samples_per_seg
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-1])
    return np.asarray(out)


def ellipsoid_part(center, radii, side, uv_of, rings=10, segs=16):
    """Ellipsoid whose pole axis is the creature's side axis (z * side); uv_of(px, py) gets the
    projection onto the x/y plane in [-1, 1] (x = forward, y = up)."""
    cx, cy, cz = center
    rx, ry, rz = radii
    part = Part()
    part.verts.append((cx, cy, cz + side * rz))
    for i in range(1, rings):
        al = math.pi * i / rings
        for j in range(segs):
            be = TAU * j / segs
            part.verts.append((cx + rx * math.sin(al) * math.cos(be), cy + ry * math.sin(al) * math.sin(be),
                               cz + side * rz * math.cos(al)))
    part.verts.append((cx, cy, cz - side * rz))
    last = len(part.verts) - 1

    def vid(i, j):
        return 1 + (i - 1) * segs + (j % segs)

    def uv_v(i, j):
        al = math.pi * i / rings
        be = TAU * j / segs
        return uv_of(math.sin(al) * math.cos(be), math.sin(al) * math.sin(be))

    for j in range(segs):
        part.faces.append((0, vid(1, j), vid(1, j + 1)))
        part.uvs.append((uv_of(0.0, 0.0), uv_v(1, j), uv_v(1, j + 1)))
    for i in range(1, rings - 1):
        for j in range(segs):
            part.faces.append((vid(i, j), vid(i + 1, j), vid(i + 1, j + 1), vid(i, j + 1)))
            part.uvs.append((uv_v(i, j), uv_v(i + 1, j), uv_v(i + 1, j + 1), uv_v(i, j + 1)))
    for j in range(segs):
        part.faces.append((vid(rings - 1, j), last, vid(rings - 1, j + 1)))
        part.uvs.append((uv_v(rings - 1, j), uv_of(0.0, 0.0), uv_v(rings - 1, j + 1)))
    return part


# --------------------------------------------------------------------------------------
# lofted bodies
# --------------------------------------------------------------------------------------


class Body:
    """A body lofted along x. s = 0 at the snout, s = 1 at the tail end of the tube.

    top/bot are the dorsal and ventral outlines (cm), wid the half-width (cm). Rings are
    vertical planes x = const (fish) so a spine bend by x keeps every ring rigid."""

    def __init__(self, length, top, bot, wid, nose_cap, tail_cap, e_top=2.0, e_bot=2.0):
        self.L = length
        self.top, self.bot, self.wid = pchip(top), pchip(bot), pchip(wid)
        self.nose_cap, self.tail_cap = nose_cap, tail_cap
        self.e_top, self.e_bot = e_top, e_bot

    def cap(self, s):
        s = np.asarray(s, float)
        r = np.ones_like(s)
        a = np.clip(s / self.nose_cap, 0, 1)
        r = r * np.sqrt(np.clip(1 - (1 - a) ** 2, 0, 1))
        b = np.clip((1 - s) / self.tail_cap, 0, 1)
        r = r * np.sqrt(np.clip(1 - (1 - b) ** 2, 0, 1))
        return r

    def ring(self, s):
        top, bot = self.top(s), self.bot(s)
        r = self.cap(s)
        c = 0.5 * (top + bot)
        return c, 0.5 * (top - bot) * r, self.wid(s) * r

    def x(self, s):
        return -np.asarray(s, float) * self.L

    def point(self, s, phi):
        """phi = 0 at the belly, pi/2 on the right side (+z), pi on the back."""
        s = np.asarray(s, float)
        phi = np.asarray(phi, float)
        c, hh, w = self.ring(s)
        cy, sz = -np.cos(phi), np.sin(phi)
        e = np.where(cy >= 0, self.e_top, self.e_bot)
        py = np.sign(cy) * np.abs(cy) ** (2.0 / e)
        pz = np.sign(sz) * np.abs(sz) ** (2.0 / e)
        return self.x(s) + 0 * phi, c + hh * py, w * pz

    def surface_z(self, s, y):
        """Half-width of the body at height y on ring s (for placing eyes and paired fins)."""
        c, hh, w = self.ring(s)
        q = np.clip(np.abs((y - c) / hh), 0, 1)
        e = self.e_top if y >= c else self.e_bot
        return float(w * (1 - q ** e) ** (1.0 / e))


def ring_positions(n_uniform, nose_cap, tail_cap, extra_nose=6, extra_tail=3):
    s = list(np.linspace(0, 1, n_uniform + 1)[1:-1])
    for k in range(1, extra_nose + 1):
        s.append(nose_cap * (1 - math.cos(0.5 * math.pi * k / (extra_nose + 1))))
    for k in range(1, extra_tail + 1):
        s.append(1 - tail_cap * (1 - math.cos(0.5 * math.pi * k / (extra_tail + 1))))
    s = sorted(set(round(v, 6) for v in s))
    pitch = 1.0 / n_uniform
    out = []
    for v in s:
        if out and v - out[-1] < 0.2 * pitch:
            continue
        out.append(v)
    return np.array(out)


def loft_part(body, s_rings, n_around, u_of_s, v0, v1):
    """Closed tube with a pole at the snout and at the tail end. UV: u = u_of_s(s),
    v = v0..v1 around (seam on the belly)."""
    n = n_around
    part = Part()
    S = np.repeat(s_rings, n)
    PHI = np.tile(np.arange(n) * TAU / n, len(s_rings))
    X, Y, Z = body.point(S, PHI)
    part.verts = list(zip(X.tolist(), Y.tolist(), Z.tolist()))
    c0, _, _ = body.ring(np.array([0.0]))
    c1, _, _ = body.ring(np.array([1.0]))
    nose = len(part.verts)
    part.verts.append((float(body.x(0.0)), float(c0[0]), 0.0))
    tail = len(part.verts)
    part.verts.append((float(body.x(1.0)), float(c1[0]), 0.0))

    def v_of(j):
        return v0 + (v1 - v0) * j / n

    for i in range(len(s_rings) - 1):
        ua, ub = u_of_s(s_rings[i]), u_of_s(s_rings[i + 1])
        for j in range(n):
            j2 = (j + 1) % n
            part.faces.append((i * n + j, i * n + j2, (i + 1) * n + j2, (i + 1) * n + j))
            part.uvs.append(((ua, v_of(j)), (ua, v_of(j + 1)), (ub, v_of(j + 1)), (ub, v_of(j))))
    u_nose, u_first = u_of_s(0.0), u_of_s(s_rings[0])
    u_tail, u_last = u_of_s(1.0), u_of_s(s_rings[-1])
    last = (len(s_rings) - 1) * n
    for j in range(n):
        j2 = (j + 1) % n
        part.faces.append((nose, j2, j))
        part.uvs.append(((u_nose, v_of(j + 0.5)), (u_first, v_of(j + 1)), (u_first, v_of(j))))
        part.faces.append((last + j, last + j2, tail))
        part.uvs.append(((u_last, v_of(j)), (u_last, v_of(j + 1)), (u_tail, v_of(j + 0.5))))
    return part


# --------------------------------------------------------------------------------------
# textures: painting contexts
# --------------------------------------------------------------------------------------


class TubeCtx:
    """Per-texel body coordinates for the tube region of a body texture."""

    def __init__(self, body, W, H, v0, v1):
        self.row0, self.row1 = int(round(v0 * H)), int(round(v1 * H))
        u = (np.arange(W) + 0.5) / W
        v = (np.arange(self.row0, self.row1) + 0.5) / H
        U, V = np.meshgrid(u, v)
        self.s = 1.0 - U
        self.phi = (V - v0) / (v1 - v0) * TAU
        self.yn = -np.cos(self.phi)
        self.side = np.sin(self.phi)
        self.X, self.Y, self.Z = body.point(self.s, self.phi)
        c, hh, w = body.ring(self.s)
        self.c, self.hh, self.w = c, np.maximum(hh, 1e-4), np.maximum(w, 1e-4)
        self.arc = (self.phi - math.pi) * 0.5 * (self.hh + self.w)  # signed, from the dorsal line
        s_col = 1.0 - u
        _, hh_c, w_c = body.ring(s_col)
        self.du_cm = body.L / W
        self.dv_cm = np.maximum(ellipse_perimeter(hh_c, w_c) / (self.row1 - self.row0), 2e-4)[None, :]
        self.shape = self.s.shape


def scales_field(ctx, size, seed, row_ratio=0.8, jitter=0.12):
    """Overlapping cycloid scales: height (rises toward each free posterior margin) and margin mask."""
    j = jitter * (vnoise3(ctx.X * 6, ctx.Y * 6, ctx.Z * 6, seed) - 0.5)
    a = ctx.X / size + j
    b = ctx.arc / (size * row_ratio)
    row = np.floor(b)
    a2 = a + 0.5 * (np.mod(row, 2))
    fb = b - row - 0.5
    q = -a2 + 1.3 * fb * fb
    f = frac(q)
    h = sstep(0.0, 0.8, f) * (1 - sstep(0.86, 1.0, f))
    edge = sstep(0.74, 0.93, f) * (1 - sstep(0.96, 1.0, f))
    return h, edge


def normal_from_height(h, du_cm, dv_cm, amp_cm):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * du_cm) * amp_cm
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * dv_cm) * amp_cm
    gx[:, 0] = gx[:, -1] = 0
    gy[0, :] = gy[-1, :] = 0
    gx, gy = np.clip(gx, -1.5, 1.5), np.clip(gy, -1.5, 1.5)
    n = np.stack([-gx, -gy, np.ones_like(h)], axis=-1)
    n /= np.linalg.norm(n, axis=-1)[..., None]
    return n * 0.5 + 0.5


def paint_eye(cell, img_rgb, img_orm, P, body_rgb):
    """Fish eye in a square cell: pupil, two-tone iris (upper/lower), dark rim, glossy."""
    A, B = cell_grid(cell)
    px, py = 2 * A - 1, 2 * B - 1
    rho = np.hypot(px, py)
    ang = np.arctan2(py, px)
    pr = P.get("pupil_r", 0.44)
    streak = 0.85 + 0.3 * (vnoise3(np.cos(ang) * 9 + 3, np.sin(ang) * 9, rho * 4, 7) - 0.5)
    upper = sstep(P.get("split", -0.02) - 0.06, P.get("split", -0.02) + 0.06, py) * P.get("hi_amount", 1.0)
    iris = mixc(hexc(P["iris_lo"]), hexc(P["iris_hi"]), upper) * streak[..., None]
    iris = mixc(iris, hexc(P["rim"]), sstep(0.78, 0.96, rho))
    col = mixc(iris, hexc(P.get("pupil", "#030303")), 1 - sstep(pr - 0.03, pr + 0.02, rho))
    col = mixc(col, col * 0.55, sstep(pr + 0.02, pr + 0.08, rho) * (1 - sstep(pr + 0.08, pr + 0.16, rho)))
    if "haze" in P:
        col = mixc(col, hexc(P["haze"]), P["haze_amount"])
    col = mixc(col, body_rgb, sstep(0.93, 1.0, rho))
    x0, y0, x1, y1 = cell
    img_rgb[y0:y1, x0:x1] = col
    img_orm[y0:y1, x0:x1, 0] = 1.0
    img_orm[y0:y1, x0:x1, 1] = 0.07
    img_orm[y0:y1, x0:x1, 2] = np.where(rho > pr, 0.35, 0.0)


# --------------------------------------------------------------------------------------
# fish painters (return linear rgb, roughness, metallic, height on the tube region)
# --------------------------------------------------------------------------------------


def gill_line(ctx, s_edge, width=0.010, y_lo=-0.8, y_hi=0.55):
    """Thin operculum margin: a curve convex toward the tail."""
    curve = s_edge - 0.035 * (ctx.yn - 0.0) ** 2
    d = np.abs(ctx.s - curve)
    return (1 - sstep(width * 0.5, width, d)) * sstep(y_lo - 0.1, y_lo, ctx.yn) * (1 - sstep(y_hi, y_hi + 0.1, ctx.yn))


def paint_black_neon(ctx, seed):
    s, yn = ctx.s, ctx.yn
    n1 = fbm3(ctx.X * 5, ctx.Y * 5, ctx.Z * 5, 3, seed)
    n2 = fbm3(ctx.X * 22, ctx.Y * 22, ctx.Z * 22, 2, seed + 5)
    hsc, edge = scales_field(ctx, 0.085, seed)
    # olive-tan back, darker brown along the dorsal ridge, reticulated scale margins
    back = mixc(hexc("#8a8152"), hexc("#4a442a"), sstep(0.45, 0.97, yn))
    back = back * (0.88 + 0.24 * n1)[..., None]
    back = mixc(back, back * 0.55, edge * 0.65)
    # the stripe: bright silver-white core, green iridescent edges, behind the gill cover to the tail
    yc = pchip([(0.2, 0.34), (0.45, 0.30), (0.75, 0.22), (1.0, 0.10)])(s)
    hw_cm = pchip([(0.2, 0.032), (0.45, 0.042), (0.8, 0.034), (1.0, 0.024)])(s)
    d = (yn - yc) * ctx.hh / hw_cm
    along = sstep(0.235, 0.29, s) * (1 - sstep(0.975, 1.0, s))
    core = (1 - sstep(0.35, 1.0, np.abs(d))) * along
    halo = (1 - sstep(0.9, 1.9, np.abs(d))) * along
    stripe_col = mixc(hexc("#45c993"), hexc("#e9fff4"), sstep(0.15, 0.85, core) * (0.8 + 0.2 * n2))
    # black lower half: from just under the stripe to the belly; front belly stays dark silver-grey
    under = sstep(-0.9, -1.8, d) * sstep(0.22, 0.30, s)
    black = mixc(hexc("#0c0c0f"), hexc("#16161c"), n2)
    belly = (sstep(-0.62, -0.88, yn) * sstep(0.24, 0.32, s) * (1 - sstep(0.52, 0.66, s)))
    lower = mixc(black, hexc("#3b3d40"), belly * 0.85)
    col = mixc(back, lower, under)
    col = mixc(col, stripe_col, np.maximum(core, halo * 0.35))
    # head: silver gill cover (dark above), olive-dark snout, dark mouth
    head = 1 - sstep(0.225, 0.255, s - 0.035 * yn ** 2)
    oper = mixc(hexc("#5f6058"), hexc("#9d9d90"), sstep(0.2, -0.6, yn))
    oper = mixc(oper, hexc("#3a3826"), sstep(0.25, 0.65, yn))
    oper = mixc(oper, hexc("#0e0e10"), sstep(-0.05, -0.35, yn) * sstep(0.16, 0.24, s) * 0.7)
    snout = 1 - sstep(0.05, 0.11, s)
    oper = mixc(oper, mixc(hexc("#3a3826"), hexc("#55524a"), sstep(0.2, -0.6, yn)), snout)
    col = mixc(col, oper * (0.9 + 0.2 * n2)[..., None], head)
    col = mixc(col, hexc("#141410"), gill_line(ctx, 0.245) * 0.8)
    mouth = (1 - sstep(0.012, 0.03, s)) * (1 - sstep(0.12, 0.3, np.abs(yn + 0.05)))
    col = mixc(col, hexc("#0a0a08"), mouth)
    rough = 0.42 - 0.24 * core - 0.12 * head * sstep(0.2, -0.5, yn) + 0.06 * under
    metal = 0.03 + 0.45 * core + 0.2 * head * sstep(0.25, -0.5, yn)
    height = hsc * (1 - head) * sstep(0.02, 0.1, s)
    return col, rough, metal, height


def paint_black_emperor(ctx, seed):
    s, yn = ctx.s, ctx.yn
    n1 = fbm3(ctx.X * 4, ctx.Y * 4, ctx.Z * 4, 3, seed)
    n2 = fbm3(ctx.X * 20, ctx.Y * 20, ctx.Z * 20, 2, seed + 3)
    hsc, edge = scales_field(ctx, 0.1, seed)
    # black lateral band, snout through the eye to the caudal base, centred a bit below the midline
    yc = pchip([(0.0, 0.05), (0.12, 0.0), (0.4, -0.06), (0.8, -0.04), (1.0, 0.0)])(s)
    hw_cm = pchip([(0.0, 0.06), (0.12, 0.11), (0.35, 0.15), (0.75, 0.12), (1.0, 0.1)])(s)
    d = (yn - yc) * ctx.hh / hw_cm
    band = 1 - sstep(0.75, 1.15, np.abs(d))
    # blue-violet iridescent sheen just above the band, fading up into the blue-black back
    above = (d > 0)
    sheen_w = sstep(1.0, 1.3, d) * (1 - sstep(1.9, 3.0, d)) * above
    back = mixc(hexc("#151a2b"), hexc("#0a0c14"), sstep(0.5, 1.0, yn))
    sheen = mixc(hexc("#383d86"), hexc("#5249a0"), n1)
    col = mixc(back, sheen, sheen_w * (0.6 + 0.4 * n2) * sstep(0.18, 0.3, s))
    # lower flank: blue-black, a slightly lighter steel-blue belly line for rim contrast
    lower = mixc(hexc("#11162a"), hexc("#2c3550"), sstep(-0.6, -0.97, yn))
    col = np.where((d < 0)[..., None], lower, col)
    # faint iridescent scale rims on the flanks
    col = col + (edge * 0.12 * sstep(-0.7, 0.8, yn))[..., None] * hexc("#3c4482")
    col = mixc(col, mixc(hexc("#050507"), hexc("#0b0b12"), n2), band)
    # head: blue sheen on the gill cover, the band through the eye
    head = 1 - sstep(0.215, 0.245, s - 0.035 * yn ** 2)
    oper = mixc(hexc("#10142a"), hexc("#222b54"), sstep(0.2, -0.5, yn) * (0.7 + 0.4 * n1))
    col = mixc(col, mixc(oper, hexc("#060608"), band), head)
    col = mixc(col, hexc("#05060a"), gill_line(ctx, 0.235) * 0.9)
    mouth = (1 - sstep(0.01, 0.028, s)) * (1 - sstep(0.1, 0.3, np.abs(yn - 0.05)))
    col = mixc(col, hexc("#020203"), mouth)
    rough = 0.4 - 0.16 * sheen_w - 0.06 * head + 0.08 * band
    metal = 0.04 + 0.3 * sheen_w + 0.06 * sstep(-0.4, -0.9, yn) + 0.06 * head * sstep(0.2, -0.5, yn)
    height = hsc * (1 - head) * sstep(0.02, 0.1, s)
    return col, rough, metal, height


def paint_midnight_medaka(ctx, seed):
    s, yn = ctx.s, ctx.yn
    n1 = fbm3(ctx.X * 5, ctx.Y * 5, ctx.Z * 5, 3, seed)
    hsc, edge = scales_field(ctx, 0.075, seed, row_ratio=0.85)
    base = mixc(hexc("#45484e"), hexc("#222428"), sstep(-0.95, -0.2, yn))
    base = mixc(base, hexc("#252a36"), sstep(-0.1, 0.3, yn) * (1 - sstep(0.5, 0.8, yn)) * 0.7)
    base = mixc(base, hexc("#141518"), sstep(0.35, 0.95, yn))
    col = base * (0.88 + 0.24 * n1)[..., None]
    col = mixc(col, col * 0.7, edge * 0.5)
    # faint mid-lateral line
    lat = (1 - sstep(0.012, 0.03, np.abs((yn - 0.02) * ctx.hh))) * sstep(0.25, 0.35, s) * (1 - sstep(0.93, 1.0, s))
    col = mixc(col, hexc("#0e0f11"), lat * 0.6)
    # faint metallic flecks: a jittered grid of small specks, denser on the back and upper flank
    cs = 0.11
    gx, gy = ctx.X / cs, ctx.arc / cs
    ix, iy = np.floor(gx), np.floor(gy)
    jx = _hash3(ix, iy, np.zeros_like(ix), seed + 1)
    jy = _hash3(ix, iy, np.ones_like(ix), seed + 1)
    keep = _hash3(ix, iy, np.full_like(ix, 2), seed + 1)
    hue = _hash3(ix, iy, np.full_like(ix, 3), seed + 1)
    dist = np.hypot(gx - ix - (0.2 + 0.6 * jx), gy - iy - (0.2 + 0.6 * jy)) * cs
    dens = 0.16 + 0.22 * sstep(-0.4, 0.6, yn)
    fleck = (keep < dens) * (1 - sstep(0.012, 0.026, dist)) * sstep(0.08, 0.2, s) * (1 - sstep(0.94, 1.0, s))
    fleck_col = mixc(hexc("#7f97ab"), hexc("#9aa476"), (hue > 0.7).astype(float))
    col = mixc(col, fleck_col, fleck * 0.55)
    # head: flat dark crown, slightly lighter gill cover, upturned mouth at the top of the snout
    head = 1 - sstep(0.2, 0.235, s - 0.03 * yn ** 2)
    col = mixc(col, mixc(hexc("#2b2e33"), hexc("#16171a"), sstep(0.1, 0.8, yn)), head * 0.6)
    col = mixc(col, hexc("#0b0b0d"), gill_line(ctx, 0.225) * 0.7)
    mouth = (1 - sstep(0.01, 0.03, s)) * sstep(0.2, 0.45, yn)
    col = mixc(col, hexc("#060607"), mouth)
    rough = 0.4 - 0.2 * fleck - 0.08 * head
    metal = 0.08 + 0.6 * fleck
    height = hsc * (1 - head) * sstep(0.02, 0.1, s)
    return col, rough, metal, height


KUHLI_BANDS = 14


def kuhli_bands(seed):
    rng = np.random.default_rng(seed)
    centres = np.linspace(0.13, 0.95, KUHLI_BANDS - 1) + rng.uniform(-0.012, 0.012, KUHLI_BANDS - 1)
    widths = rng.uniform(0.031, 0.043, KUHLI_BANDS - 1)
    lows = rng.uniform(-0.62, -0.32, KUHLI_BANDS - 1)
    forks = rng.uniform(0, 1, KUHLI_BANDS - 1) < 0.3
    return centres, widths, lows, forks


def paint_kuhli(ctx, seed):
    s, yn = ctx.s, ctx.yn
    n1 = fbm3(ctx.X * 3, ctx.Y * 3, ctx.Z * 3, 3, seed)
    n2 = fbm3(ctx.X * 14, ctx.Y * 14, ctx.Z * 14, 3, seed + 9)
    belly = hexc("#f3dcc8")
    flank = mixc(hexc("#eea58e"), hexc("#e9a052"), sstep(-0.3, 0.55, yn) * (0.7 + 0.5 * n1))
    col = mixc(belly, flank, sstep(-0.92, -0.5, yn))
    col = col * (0.92 + 0.14 * n1)[..., None]
    band_col = mixc(hexc("#1b100a"), hexc("#3a2214"), n2)
    dark = np.zeros(ctx.shape)
    centres, widths, lows, forks = kuhli_bands(seed)
    # saddles: widest over the back, narrowing to ragged rounded ends on the flank, a little
    # slanted and wobbly, a few forked at the bottom
    wob = 0.011 * (fbm3(ctx.X * 2.5, ctx.Y * 10, ctx.Z * 10, 2, seed + 4) - 0.5)
    rag = fbm3(ctx.X * 22, ctx.Y * 22, ctx.Z * 22, 2, seed + 6) - 0.5
    rng = np.random.default_rng(seed + 1)
    for c, w, lo, fork in zip(centres, widths, lows, forks):
        slant = rng.uniform(-0.012, 0.012)
        lo_edge = lo + 0.28 * (fbm3(ctx.X * 7, ctx.Y * 3, ctx.Z * 7, 2, seed + int(c * 1000)) - 0.5)
        t = np.clip((yn - lo_edge) / 0.5, 0, 1)
        hw = 0.5 * w * (0.3 + 0.7 * np.sqrt(t)) * (1 + 0.45 * rag)
        d = np.abs(s - c + wob + slant * (yn - 0.6))
        m = (1 - sstep(hw * 0.86, hw * 1.08, d)) * sstep(lo_edge - 0.02, lo_edge + 0.04, yn)
        if fork:
            notch = (1 - sstep(hw * 0.15, hw * 0.32, d)) * (1 - sstep(lo_edge + 0.22, lo_edge + 0.36, yn))
            m = m * (1 - notch)
        dark = np.maximum(dark, m)
    # head band: over the crown and through the eye, descending down the cheek; pale snout tip
    lo_h = -0.1 - 0.35 * sstep(0.03, 0.08, s) + 0.12 * rag
    head_band = (sstep(0.014, 0.03, s) * (1 - sstep(0.082, 0.097, s + 0.01 * rag))
                 * sstep(lo_h - 0.03, lo_h + 0.05, yn))
    dark = np.maximum(dark, head_band)
    col = mixc(col, band_col, dark * (0.9 + 0.1 * n2))
    # melanophore speckles in the light areas
    sp = (vnoise3(ctx.X * 60, ctx.Y * 60, ctx.Z * 60, seed + 11) > 0.83) * sstep(-0.7, -0.2, yn)
    col = mixc(col, hexc("#5a3420"), sp * 0.5 * (1 - dark))
    # gill slit, underslung mouth
    col = mixc(col, hexc("#7a4a34"), gill_line(ctx, 0.11, 0.006, -0.75, 0.1) * 0.6 * (1 - dark))
    mouth = (1 - sstep(0.01, 0.02, np.abs(s - 0.028))) * sstep(-0.75, -0.9, yn)
    col = mixc(col, hexc("#5a2c1c"), mouth)
    rough = 0.3 + 0.06 * n2
    metal = np.zeros(ctx.shape)
    height = 0.25 * n2 + 0.15 * dark
    return col, rough, metal, height


# --------------------------------------------------------------------------------------
# fins
# --------------------------------------------------------------------------------------


def median_fin(body, s0, s1, height, sweep, up, na, nb, inset=0.03, ripple=0.006, rays=10):
    hf, sw = pchip(height), pchip(sweep)
    P = np.zeros((na + 1, nb + 1, 3))
    for i in range(na + 1):
        a = i / na
        s = s0 + (s1 - s0) * a
        x = float(body.x(s))
        yb = float(body.top(s) - inset) if up > 0 else float(body.bot(s) + inset)
        ox, oy = x - float(sw(a)), yb + up * float(hf(a))
        for j in range(nb + 1):
            b = j / nb
            P[i, j] = (x + (ox - x) * b, yb + (oy - yb) * b,
                       ripple * math.sin(TAU * a * rays * 0.5) * b ** 1.5)
    return P


def caudal_fin(body, s_base, hp, outline, na, nb, ripple=0.008, rays=18):
    xs, dx, dy = [o[0] for o in outline], [o[1] for o in outline], [o[2] for o in outline]
    fx, fy = pchip(list(zip(xs, dx))), pchip(list(zip(xs, dy)))
    xb = float(body.x(s_base))
    cb = float(body.ring(np.array([s_base]))[0][0])
    P = np.zeros((na + 1, nb + 1, 3))
    for i in range(na + 1):
        a = i / na
        B = np.array([xb, cb + hp * (2 * a - 1), 0.0])
        O = np.array([xb + float(fx(a)), cb + float(fy(a)), 0.0])
        for j in range(nb + 1):
            b = j / nb
            P[i, j] = B + (O - B) * b + np.array([0, 0, ripple * math.sin(TAU * a * rays * 0.5) * b ** 1.5])
    return P


def paired_fin(attach, base_dir, ray_dir, base_len, length, profile, spread, na, nb, cup=0.02):
    D = norm(base_dir)
    R = np.asarray(ray_dir, float)
    R = norm(R - D * np.dot(R, D))
    N = np.cross(D, R)
    lf = pchip(profile)
    A = np.asarray(attach, float)
    P = np.zeros((na + 1, nb + 1, 3))
    for i in range(na + 1):
        a = i / na
        th = spread * (a - 0.5)
        Ra = math.cos(th) * R + math.sin(th) * D
        B = A + D * (a - 0.5) * base_len
        O = B + Ra * length * float(lf(a))
        for j in range(nb + 1):
            b = j / nb
            P[i, j] = B + (O - B) * b + N * cup * b * b
    return P


def paint_fin(A, B, F):
    """RGBA (straight alpha, linear rgb) for a fin cell given (a, b) texel coordinates."""
    rays = F.get("rays", 0)
    col = np.broadcast_to(hexc(F["mem"]), A.shape + (3,)).copy()
    alpha = np.full(A.shape, F["mem_a"])
    n = vnoise3(A * 40, B * 12, np.zeros_like(A), F.get("seed", 1))
    alpha = alpha * (0.85 + 0.3 * n)
    if rays:
        q = A * rays
        dist = np.abs(frac(q) - 0.5)
        # rays branch toward the tip: a second, finer set fades in
        ray = 1 - sstep(F.get("ray_w", 0.12), F.get("ray_w", 0.12) * 2.2, dist)
        q2 = A * rays * 2
        ray2 = (1 - sstep(0.1, 0.25, np.abs(frac(q2) - 0.5))) * sstep(0.55, 0.8, B)
        r = np.maximum(ray, ray2 * 0.7) * (1 - sstep(0.96, 1.0, B) * 0.5)
        col = mixc(col, hexc(F["ray"]), r)
        alpha = alpha + (F["ray_a"] - alpha) * r
    if F.get("sub_a"):
        lo, hi = F["sub_band"]
        sub = sstep(lo - 0.04, lo, B) * (1 - sstep(hi, hi + 0.04, B))
        col = mixc(col, hexc(F["sub"]), sub)
        alpha = alpha + (F["sub_a"] - alpha) * sub
    if F.get("edge_a"):
        ew = F.get("edge_w", 0.1)
        e = sstep(1 - ew, 1 - ew * 0.4, B)
        if F.get("lead_w"):
            e = np.maximum(e, (1 - sstep(F["lead_w"] * 0.5, F["lead_w"], A)) * sstep(0.1, 0.3, B))
        if F.get("trail_w"):
            e = np.maximum(e, sstep(1 - F["trail_w"], 1 - F["trail_w"] * 0.5, A) * sstep(0.1, 0.3, B))
        col = mixc(col, hexc(F["edge"]), e)
        alpha = alpha + (F["edge_a"] - alpha) * e
    if F.get("mid_a"):
        lo, hi = F["mid_band"]
        m = sstep(lo - 0.03, lo, A) * (1 - sstep(hi, hi + 0.03, A))
        col = mixc(col, hexc(F["mid"]), m)
        alpha = alpha + (F["mid_a"] - alpha) * m
    if F.get("base_a"):
        bm = 1 - sstep(F["base_w"] * 0.6, F["base_w"], B)
        col = mixc(col, hexc(F["base"]), bm)
        alpha = alpha + (F["base_a"] - alpha) * bm
    if F.get("fringe"):
        tips = (1 - sstep(0.15, 0.3, np.abs(frac(A * rays) - 0.5))) if rays else 0
        alpha = alpha * (1 - 0.55 * sstep(0.88, 0.98, B) * (1 - tips))
    alpha = alpha * (1 - sstep(0.985, 1.0, B) * 0.6)
    return col, np.clip(alpha, 0, 1)


# --------------------------------------------------------------------------------------
# species
# --------------------------------------------------------------------------------------

NEON_FINS = dict(mem="#e4e8dc", mem_a=0.10, ray="#d6dacb", ray_a=0.30, ray_w=0.1)
EMPEROR_FINS = dict(mem="#1e2336", mem_a=0.55, ray="#0e1120", ray_a=0.72, ray_w=0.12,
                    edge="#030304", edge_a=0.95, edge_w=0.14, lead_w=0.08)
MEDAKA_FINS = dict(mem="#2c2e33", mem_a=0.38, ray="#1f2024", ray_a=0.5, ray_w=0.1,
                   edge="#66727e", edge_a=0.42, edge_w=0.07)
KUHLI_FINS = dict(mem="#ebb593", mem_a=0.30, ray="#cf8e62", ray_a=0.52, ray_w=0.14)

FISH = {
    "black_neon": dict(
        latin="Hyphessobrycon herbertaxelrodi", length=4.0, sl=3.08, seed=11, tex=(1024, 1024),
        rings=48, around=24, nose_cap=0.075, tail_cap=0.03, e_top=2.1, e_bot=1.9,
        top=[(0, 0.11), (0.04, 0.19), (0.10, 0.28), (0.20, 0.375), (0.32, 0.45), (0.42, 0.485),
             (0.50, 0.475), (0.62, 0.40), (0.74, 0.30), (0.84, 0.215), (0.92, 0.175), (1.0, 0.16)],
        bot=[(0, -0.05), (0.04, -0.13), (0.10, -0.225), (0.20, -0.33), (0.32, -0.42), (0.42, -0.46),
             (0.52, -0.45), (0.60, -0.40), (0.72, -0.30), (0.84, -0.205), (0.92, -0.165), (1.0, -0.15)],
        wid=[(0, 0.08), (0.05, 0.135), (0.15, 0.19), (0.30, 0.225), (0.45, 0.23), (0.60, 0.195),
             (0.75, 0.14), (0.90, 0.085), (1.0, 0.07)],
        # The eye of a black neon is silver with a thin red-orange crescent over the pupil,
        # about a third of the head's depth. Larger, or orange through its upper half, it
        # reads as a toy's.
        eye=dict(s=0.115, y=0.22, r=0.125, depth=0.6, pupil_r=0.5,
                 iris_lo="#b9bab0", iris_hi="#c9532a", rim="#2e2a20", split=0.34, hi_amount=0.85),
        paint=paint_black_neon,
        dorsal=dict(s=(0.45, 0.57), height=[(0, 0.50), (0.25, 0.48), (1, 0.18)],
                    sweep=[(0, 0.22), (1, 0.12)], paint=dict(NEON_FINS, rays=10)),
        adipose=dict(s=(0.80, 0.865), height=[(0, 0.05), (0.4, 0.11), (1, 0.08)],
                     sweep=[(0, 0.02), (1, 0.09)], paint=dict(NEON_FINS, rays=0, mem_a=0.2)),
        anal=dict(s=(0.55, 0.83), height=[(0, 0.36), (0.2, 0.32), (1, 0.12)],
                  sweep=[(0, 0.14), (1, 0.10)], paint=dict(NEON_FINS, rays=18)),
        caudal=dict(s=0.985, hp=0.15, outline=[(0, -0.92, -0.46), (0.18, -0.80, -0.36), (0.38, -0.52, -0.10),
                                               (0.5, -0.46, 0.0), (0.62, -0.52, 0.10), (0.82, -0.80, 0.36),
                                               (1, -0.92, 0.46)],
                    paint=dict(NEON_FINS, rays=19)),
        pectoral=dict(s=0.255, y=-0.45, base=(0.35, 1, 0), ray=(-1, -0.25, 0.5), base_len=0.10, length=0.42,
                      profile=[(0, 0.7), (0.4, 1.0), (1, 0.55)], spread=0.6, paint=dict(NEON_FINS, rays=10)),
        pelvic=dict(s=0.47, base=(0.2, 0, 1), ray=(-1, -0.45, 0.2), base_len=0.08, length=0.30,
                    profile=[(0, 1.0), (0.5, 0.85), (1, 0.55)], spread=0.4, paint=dict(NEON_FINS, rays=7)),
    ),
    "black_emperor": dict(
        latin="Nematobrycon palmeri (black trade form)", length=5.0, sl=3.55, seed=23, tex=(1024, 1024),
        rings=48, around=24, nose_cap=0.075, tail_cap=0.03, e_top=2.1, e_bot=1.9,
        top=[(0, 0.16), (0.04, 0.27), (0.10, 0.40), (0.20, 0.545), (0.32, 0.64), (0.42, 0.685),
             (0.50, 0.67), (0.62, 0.56), (0.74, 0.42), (0.85, 0.29), (0.93, 0.24), (1.0, 0.225)],
        bot=[(0, -0.05), (0.04, -0.16), (0.10, -0.29), (0.20, -0.44), (0.32, -0.56), (0.42, -0.62),
             (0.52, -0.61), (0.62, -0.53), (0.74, -0.40), (0.85, -0.28), (0.93, -0.225), (1.0, -0.21)],
        wid=[(0, 0.09), (0.05, 0.16), (0.15, 0.235), (0.30, 0.28), (0.45, 0.285), (0.60, 0.24),
             (0.75, 0.17), (0.90, 0.10), (1.0, 0.085)],
        eye=dict(s=0.105, y=0.2, r=0.17, depth=0.6, pupil_r=0.44,
                 iris_lo="#2f6a52", iris_hi="#6ff0b0", rim="#0c1018"),
        paint=paint_black_emperor,
        dorsal=dict(s=(0.44, 0.58), height=[(0, 0.72), (0.15, 0.82), (0.5, 0.52), (1, 0.24)],
                    sweep=[(0, 0.46), (0.15, 0.56), (1, 0.18)], paint=dict(EMPEROR_FINS, rays=10)),
        anal=dict(s=(0.50, 0.90), height=[(0, 0.55), (0.15, 0.5), (0.6, 0.32), (1, 0.2)],
                  sweep=[(0, 0.22), (1, 0.12)],
                  paint=dict(EMPEROR_FINS, rays=24, sub="#56618a", sub_a=0.6, sub_band=(0.62, 0.8))),
        caudal=dict(s=0.985, hp=0.2, outline=[(0, -1.02, -0.62), (0.2, -0.86, -0.42), (0.36, -0.62, -0.17),
                                              (0.44, -0.74, -0.05), (0.5, -1.47, 0.0), (0.56, -0.74, 0.05),
                                              (0.64, -0.62, 0.17), (0.8, -0.86, 0.42), (1, -1.02, 0.62)],
                    paint=dict(EMPEROR_FINS, rays=21, lead_w=0.05, trail_w=0.05, edge_w=0.1,
                               mid="#030305", mid_a=0.9, mid_band=(0.44, 0.56))),
        pectoral=dict(s=0.245, y=-0.45, base=(0.35, 1, 0), ray=(-1, -0.25, 0.5), base_len=0.12, length=0.5,
                      profile=[(0, 0.7), (0.4, 1.0), (1, 0.55)], spread=0.6,
                      paint=dict(EMPEROR_FINS, rays=10, mem_a=0.25, edge_a=0.0)),
        pelvic=dict(s=0.43, base=(0.2, 0, 1), ray=(-1, -0.45, 0.2), base_len=0.1, length=0.4,
                    profile=[(0, 1.0), (0.5, 0.85), (1, 0.55)], spread=0.4,
                    paint=dict(EMPEROR_FINS, rays=7, edge_w=0.2)),
    ),
    "midnight_medaka": dict(
        latin="Oryzias latipes (dark variety)", length=3.75, sl=3.05, seed=37, tex=(1024, 1024),
        rings=48, around=24, nose_cap=0.05, tail_cap=0.03, e_top=2.8, e_bot=2.0,
        top=[(0, 0.225), (0.03, 0.25), (0.10, 0.275), (0.25, 0.30), (0.45, 0.315), (0.62, 0.31),
             (0.72, 0.295), (0.82, 0.25), (0.92, 0.21), (1.0, 0.195)],
        bot=[(0, 0.09), (0.025, -0.01), (0.06, -0.11), (0.14, -0.23), (0.28, -0.36), (0.42, -0.41),
             (0.55, -0.40), (0.66, -0.34), (0.80, -0.24), (0.92, -0.19), (1.0, -0.18)],
        wid=[(0, 0.09), (0.05, 0.16), (0.15, 0.24), (0.30, 0.26), (0.45, 0.25), (0.60, 0.21),
             (0.75, 0.15), (0.90, 0.10), (1.0, 0.085)],
        eye=dict(s=0.10, y=0.42, r=0.17, depth=0.62, pupil_r=0.5,
                 iris_lo="#2e3236", iris_hi="#93aabb", rim="#151618", hi_amount=0.8),
        paint=paint_midnight_medaka,
        dorsal=dict(s=(0.72, 0.82), height=[(0, 0.28), (0.4, 0.31), (1, 0.2)],
                    sweep=[(0, 0.10), (1, 0.12)], paint=dict(MEDAKA_FINS, rays=7)),
        anal=dict(s=(0.44, 0.90), height=[(0, 0.22), (0.3, 0.29), (0.8, 0.29), (1, 0.2)],
                  sweep=[(0, 0.10), (1, 0.10)], paint=dict(MEDAKA_FINS, rays=19, fringe=True)),
        caudal=dict(s=0.985, hp=0.17, outline=[(0, -0.55, -0.34), (0.25, -0.68, -0.22), (0.5, -0.72, 0.0),
                                               (0.75, -0.68, 0.22), (1, -0.55, 0.34)],
                    paint=dict(MEDAKA_FINS, rays=18)),
        pectoral=dict(s=0.2, y=0.15, base=(0.3, 1, 0), ray=(-1, 0.05, 0.55), base_len=0.12, length=0.38,
                      profile=[(0, 0.75), (0.4, 1.0), (1, 0.6)], spread=0.6,
                      paint=dict(MEDAKA_FINS, rays=10, mem_a=0.22)),
        pelvic=dict(s=0.4, base=(0.2, 0, 1), ray=(-1, -0.45, 0.2), base_len=0.07, length=0.25,
                    profile=[(0, 1.0), (0.5, 0.85), (1, 0.55)], spread=0.4, paint=dict(MEDAKA_FINS, rays=6)),
    ),
    "kuhli": dict(
        latin="Pangio kuhlii", length=9.0, sl=8.35, seed=41, tex=(1024, 512),
        rings=120, around=20, nose_cap=0.035, tail_cap=0.012, e_top=2.2, e_bot=2.4,
        top=[(0, 0.05), (0.01, 0.15), (0.03, 0.27), (0.06, 0.35), (0.12, 0.40), (0.30, 0.43),
             (0.60, 0.43), (0.80, 0.40), (0.92, 0.35), (1.0, 0.32)],
        bot=[(0, -0.07), (0.01, -0.16), (0.03, -0.25), (0.06, -0.32), (0.12, -0.38), (0.30, -0.42),
             (0.60, -0.41), (0.80, -0.36), (0.92, -0.31), (1.0, -0.29)],
        wid=[(0, 0.06), (0.02, 0.18), (0.06, 0.29), (0.15, 0.335), (0.40, 0.33), (0.65, 0.28),
             (0.85, 0.20), (1.0, 0.14)],
        eye=dict(s=0.045, y=0.42, r=0.07, depth=0.55, pupil_r=0.5,
                 iris_lo="#3a2418", iris_hi="#6a4428", rim="#2a1a10", haze="#a86c4a", haze_amount=0.22),
        paint=paint_kuhli,
        dorsal=dict(s=(0.70, 0.75), height=[(0, 0.32), (0.3, 0.3), (1, 0.13)],
                    sweep=[(0, 0.16), (1, 0.1)],
                    paint=dict(KUHLI_FINS, rays=8, base="#2a160c", base_a=0.7, base_w=0.3)),
        anal=dict(s=(0.80, 0.85), height=[(0, 0.26), (0.3, 0.24), (1, 0.1)],
                  sweep=[(0, 0.12), (1, 0.08)], paint=dict(KUHLI_FINS, rays=8)),
        caudal=dict(s=0.99, hp=0.27, outline=[(0, -0.55, -0.40), (0.3, -0.66, -0.2), (0.5, -0.6, 0.0),
                                              (0.7, -0.66, 0.2), (1, -0.55, 0.40)],
                    paint=dict(KUHLI_FINS, rays=16, base="#24130a", base_a=0.85, base_w=0.28)),
        pectoral=dict(s=0.08, y=-0.62, base=(0.3, 1, 0), ray=(-1, -0.3, 0.6), base_len=0.08, length=0.30,
                      profile=[(0, 0.8), (0.4, 1.0), (1, 0.65)], spread=0.7, paint=dict(KUHLI_FINS, rays=9)),
        pelvic=dict(s=0.56, base=(0.2, 0, 1), ray=(-1, -0.45, 0.25), base_len=0.06, length=0.2,
                    profile=[(0, 1.0), (0.5, 0.85), (1, 0.55)], spread=0.4, paint=dict(KUHLI_FINS, rays=6)),
        barbels=True,
    ),
}

# fin atlas cells (pixels) in a 512 x 512 RGBA texture
FIN_TEX = (512, 512)
FIN_CELLS = {
    "caudal": (0, 256, 256, 512),
    "dorsal": (256, 384, 512, 512),
    "anal": (256, 256, 512, 384),
    "pectoral": (0, 128, 128, 256),
    "pelvic": (128, 128, 256, 256),
    "adipose": (256, 128, 384, 256),
}


def build_fish(fid, F, workdir):
    body = Body(F["sl"], F["top"], F["bot"], F["wid"], F["nose_cap"], F["tail_cap"], F["e_top"], F["e_bot"])
    W, H = F["tex"]
    v0, v1 = 0.25, 1.0
    cell = int(0.25 * H)
    eye_cell = (0, 0, cell, cell)
    aux_cell = (cell, 0, 2 * cell, cell)
    s_rings = ring_positions(F["rings"], F["nose_cap"], F["tail_cap"])
    body_part = loft_part(body, s_rings, F["around"], lambda s: 1.0 - s, v0, v1)

    # eyes (merged into the body mesh, own texture cell)
    E = F["eye"]
    s_e = E["s"]
    c, hh, w = (float(q[0]) for q in body.ring(np.array([s_e])))
    y_e = c + E["y"] * hh
    z_s = body.surface_z(s_e, y_e)
    x_e = float(body.x(s_e))
    eye_uv = cell_mapper(eye_cell, (W, H))
    r = E["r"]
    rz = r * E["depth"]
    for side in (1, -1):
        cz = side * (z_s - 0.45 * rz)
        body_part.add(ellipsoid_part((x_e, y_e, cz), (r, r, rz), side,
                                     lambda px, py: eye_uv(0.5 + 0.5 * px, 0.5 + 0.5 * py)))

    if F.get("barbels"):
        aux_uv = cell_mapper(aux_cell, (W, H))
        x0 = float(body.x(0.0))
        c0 = float(body.ring(np.array([0.004]))[0][0])
        for side in (1, -1):
            for (dx, dy, dz, ex, ey, ez, ln) in ((-0.04, -0.06, 0.05, 0.55, -0.55, 0.6, 0.15),
                                                  (-0.09, -0.09, 0.08, 0.35, -0.7, 0.65, 0.16),
                                                  (-0.2, -0.15, 0.11, 0.1, -0.75, 0.65, 0.14)):
                base = np.array([x0 + dx, c0 + dy, side * dz])
                d = norm((ex, ey, side * ez))
                pts = [base - d * 0.03, base + d * ln * 0.5 + np.array([0, -0.01, 0]), base + d * ln]
                body_part.add(tube_along(catmull(pts, 3), np.linspace(0.016, 0.006, 7), 5,
                                         lambda t, k: aux_uv(0.2 + 0.6 * t, k)))

    # fins
    fin_parts = Part()
    fin_rgba = np.zeros((FIN_TEX[1], FIN_TEX[0], 4))
    fin_rgba[..., :3] = hexc("#808080")

    def add_fin(kind, P, paint, mirror=False):
        cellp = FIN_CELLS[kind]
        part = grid_part(P, cell_mapper(cellp, FIN_TEX))
        fin_parts.add(part)
        if mirror:
            fin_parts.add(part.mirrored_z())
        A, B = cell_grid(cellp)
        col, alpha = paint_fin(A, B, dict(paint, seed=F["seed"]))
        x0, y0, x1, y1 = cellp
        fin_rgba[y0:y1, x0:x1, :3] = col
        fin_rgba[y0:y1, x0:x1, 3] = alpha

    D = F["dorsal"]
    add_fin("dorsal", median_fin(body, *D["s"], D["height"], D["sweep"], +1, 16, 6, rays=D["paint"]["rays"]),
            D["paint"])
    if "adipose" in F:
        D = F["adipose"]
        add_fin("adipose", median_fin(body, *D["s"], D["height"], D["sweep"], +1, 6, 3, ripple=0.0), D["paint"])
    D = F["anal"]
    add_fin("anal", median_fin(body, *D["s"], D["height"], D["sweep"], -1, 24, 6, rays=D["paint"]["rays"]),
            D["paint"])
    D = F["caudal"]
    add_fin("caudal", caudal_fin(body, D["s"], D["hp"], D["outline"], 64, 12, rays=D["paint"]["rays"]), D["paint"])
    D = F["pectoral"]
    s_p = D["s"]
    cp, hp_, wp = (float(q[0]) for q in body.ring(np.array([s_p])))
    y_p = cp + D["y"] * hp_
    att = (float(body.x(s_p)), y_p, body.surface_z(s_p, y_p) - 0.015)
    add_fin("pectoral", paired_fin(att, D["base"], D["ray"], D["base_len"], D["length"], D["profile"],
                                   D["spread"], 8, 6), D["paint"], mirror=True)
    D = F["pelvic"]
    s_p = D["s"]
    cp, hp_, wp = (float(q[0]) for q in body.ring(np.array([s_p])))
    att = (float(body.x(s_p)), cp - 0.9 * hp_, 0.3 * wp)
    add_fin("pelvic", paired_fin(att, D["base"], D["ray"], D["base_len"], D["length"], D["profile"],
                                 D["spread"], 6, 5), D["paint"], mirror=True)

    # body textures
    ctx = TubeCtx(body, W, H, v0, v1)
    col, rough, metal, height = F["paint"](ctx, F["seed"])
    rgb = np.zeros((H, W, 3))
    orm = np.zeros((H, W, 3))
    orm[..., 0] = 1.0
    nrm = np.zeros((H, W, 3))
    nrm[...] = (0.5, 0.5, 1.0)
    rgb[ctx.row0:ctx.row1] = col
    orm[ctx.row0:ctx.row1, :, 1] = np.clip(rough, 0.04, 1)
    orm[ctx.row0:ctx.row1, :, 2] = np.clip(metal, 0, 1)
    nrm[ctx.row0:ctx.row1] = normal_from_height(height, ctx.du_cm, ctx.dv_cm, 0.002)
    # below the tube: fill with the belly colour so filtering never pulls in black
    belly_rgb = col[0].mean(axis=0)
    rgb[:ctx.row0] = belly_rgb
    paint_eye(eye_cell, rgb, orm, E, belly_rgb)
    if F.get("barbels"):
        x0, y0, x1, y1 = aux_cell
        rgb[y0:y1, x0:x1] = hexc("#e2a58a")
        orm[y0:y1, x0:x1, 1] = 0.35
    dims = dict(body=body)
    return body_part, fin_parts, dict(rgb=rgb, orm=orm, nrm=nrm, fin=fin_rgba), dims


# --------------------------------------------------------------------------------------
# amano shrimp
# --------------------------------------------------------------------------------------

AMANO_TEX = (1024, 1024)
AMANO_TUBE_V = (0.375, 1.0)
AMANO_EYE_CELL = (0, 0, 128, 128)
AMANO_LIMB_CELL = (128, 0, 1024, 128)
AMANO_TAIL_CELL = (0, 128, 512, 384)
AMANO_PLATE_CELL = (512, 128, 1024, 384)

# abdominal segment boundaries (x, cm, before final scaling): carapace ends at 0.60
AMANO_SEGMENTS = [0.60, 0.25, -0.15, -0.55, -0.88, -1.18, -1.70]
AMANO_X0, AMANO_X1 = -1.70, 1.98  # tube extent


class SpineBody:
    """Shrimp body lofted along a curved spine in the x-y plane; rings perpendicular to it."""

    def __init__(self):
        self.yc = pchip([(-1.70, -0.30), (-1.40, -0.17), (-1.05, -0.02), (-0.70, 0.14), (-0.30, 0.23),
                         (0.10, 0.17), (0.45, 0.09), (0.70, 0.06), (1.20, 0.07), (1.70, 0.05), (1.98, 0.02)])
        self.rv = pchip([(-1.70, 0.10), (-1.45, 0.14), (-1.05, 0.20), (-0.70, 0.25), (-0.30, 0.30),
                         (0.10, 0.33), (0.45, 0.34), (0.70, 0.36), (1.20, 0.37), (1.70, 0.29), (1.98, 0.15)])
        self.rw = pchip([(-1.70, 0.08), (-1.45, 0.12), (-1.05, 0.15), (-0.70, 0.18), (-0.30, 0.22),
                         (0.10, 0.25), (0.45, 0.27), (0.70, 0.30), (1.20, 0.31), (1.70, 0.27), (1.98, 0.12)])
        self.e_top, self.e_bot = 2.2, 2.8

    def seg_mod(self, x):
        """Overlapping abdominal segments: each one flares slightly at its rear margin."""
        x = np.asarray(x, float)
        m = np.ones_like(x)
        for a, b in zip(AMANO_SEGMENTS[:-1], AMANO_SEGMENTS[1:]):
            inside = (x <= a) & (x > b)
            p = (a - x) / (a - b)
            m = np.where(inside, 1.0 + 0.07 * p ** 2 - 0.03 * (1 - sstep(0.0, 0.25, p)), m)
        return m

    def cap(self, x):
        a = np.clip((AMANO_X1 - x) / 0.12, 0, 1)
        b = np.clip((x - AMANO_X0) / 0.06, 0, 1)
        return np.sqrt(np.clip(1 - (1 - a) ** 2, 0, 1)) * np.sqrt(np.clip(1 - (1 - b) ** 2, 0, 1))

    def frame(self, x):
        x = np.asarray(x, float)
        dy = (self.yc(x + 1e-3) - self.yc(x - 1e-3)) / 2e-3
        th = np.arctan(dy)
        return np.cos(th), np.sin(th)

    def point(self, x, phi):
        x = np.asarray(x, float)
        phi = np.asarray(phi, float)
        k = self.cap(x) * self.seg_mod(x)
        rv, rw = self.rv(x) * k, self.rw(x) * k
        ct, st = self.frame(x)
        cy, sz = -np.cos(phi), np.sin(phi)
        e = np.where(cy >= 0, self.e_top, self.e_bot)
        py = np.sign(cy) * np.abs(cy) ** (2.0 / e)
        pz = np.sign(sz) * np.abs(sz) ** (2.0 / e)
        # up vector of the ring = normal of the spine in the x-y plane
        X = x - st * rv * py
        Y = self.yc(x) + ct * rv * py
        Z = rw * pz
        return X, Y, Z


def amano_tube(sb, n_rings, n_around):
    xs = np.linspace(AMANO_X0, AMANO_X1, n_rings + 2)[1:-1]
    W, H = AMANO_TEX
    v0, v1 = AMANO_TUBE_V
    n = n_around
    part = Part()
    X, Y, Z = sb.point(np.repeat(xs, n), np.tile(np.arange(n) * TAU / n, len(xs)))
    part.verts = list(zip(X.tolist(), Y.tolist(), Z.tolist()))
    front = len(part.verts)
    part.verts.append((AMANO_X1, float(sb.yc(AMANO_X1)), 0.0))
    back = len(part.verts)
    part.verts.append((AMANO_X0, float(sb.yc(AMANO_X0)), 0.0))

    def u_of(x):
        return (x - AMANO_X0) / (AMANO_X1 - AMANO_X0)

    def v_of(j):
        return v0 + (v1 - v0) * j / n

    for i in range(len(xs) - 1):
        ua, ub = u_of(xs[i]), u_of(xs[i + 1])
        for j in range(n):
            j2 = (j + 1) % n
            # rings run tail -> head here, so reverse the corner order to keep normals outward
            part.faces.append((i * n + j, (i + 1) * n + j, (i + 1) * n + j2, i * n + j2))
            part.uvs.append(((ua, v_of(j)), (ub, v_of(j)), (ub, v_of(j + 1)), (ua, v_of(j + 1))))
    last = (len(xs) - 1) * n
    for j in range(n):
        j2 = (j + 1) % n
        part.faces.append((back, j, j2))
        part.uvs.append(((0.0, v_of(j + 0.5)), (u_of(xs[0]), v_of(j)), (u_of(xs[0]), v_of(j + 1))))
        part.faces.append((last + j2, last + j, front))
        part.uvs.append(((u_of(xs[-1]), v_of(j + 1)), (u_of(xs[-1]), v_of(j)), (1.0, v_of(j + 0.5))))
    return part


def plate(base, tip, width_fn, normal, na, nb, camber, uv_of, curl=0.0):
    """Flat plate (tail-fan blade, swimmeret, scale) from base to tip; width across it."""
    base, tip = np.asarray(base, float), np.asarray(tip, float)
    axis = tip - base
    L = np.linalg.norm(axis)
    ax = axis / L
    nrm = norm(np.asarray(normal, float) - ax * np.dot(normal, ax))
    across = np.cross(nrm, ax)
    wf = pchip(width_fn)
    P = np.zeros((na + 1, nb + 1, 3))
    for i in range(na + 1):
        a = i / na
        w = float(wf(a))
        for j in range(nb + 1):
            b = j / nb - 0.5
            P[i, j] = base + axis * a + across * w * b + nrm * (camber * (0.25 - b * b) + curl * a * a)
    return grid_part(P, lambda a, b: uv_of(a, b))


def limb_uv(slot, n_slots):
    x0, y0, x1, y1 = AMANO_LIMB_CELL
    W, H = AMANO_TEX
    sw = (y1 - y0) / n_slots
    ya, yb = y0 + slot * sw, y0 + (slot + 1) * sw
    return lambda t, k: ((x0 + 2 + (x1 - x0 - 4) * t) / W, (ya + 1 + (yb - ya - 2) * k) / H)


def build_amano(workdir):
    sb = SpineBody()
    W, H = AMANO_TEX
    body = amano_tube(sb, 72, 20)
    plate_uv_cell = cell_mapper(AMANO_PLATE_CELL, AMANO_TEX)
    tail_uv_cell = cell_mapper(AMANO_TAIL_CELL, AMANO_TEX)

    def sub_uv(mapper, a0, a1, b0, b1):
        return lambda a, b: mapper(a0 + (a1 - a0) * a, b0 + (b1 - b0) * b)

    # tail fan: telson + two uropods per side, cupped, angled down with the last segment
    yt = float(sb.yc(-1.62))
    body.add(plate((-1.62, yt + 0.02, 0.0), (-2.38, yt - 0.15, 0.0), [(0, 0.17), (0.6, 0.12), (1, 0.05)],
                   (0, 1, 0), 8, 3, 0.015, sub_uv(tail_uv_cell, 0.0, 1.0, 0.4, 0.6)))
    for side in (1, -1):
        body.add(plate((-1.64, yt + 0.0, side * 0.05), (-2.30, yt - 0.15, side * 0.20),
                       [(0, 0.08), (0.4, 0.15), (0.85, 0.13), (1, 0.04)], (0, 1, 0), 8, 3, 0.012,
                       sub_uv(tail_uv_cell, 0.0, 1.0, 0.2 if side > 0 else 0.6, 0.4 if side > 0 else 0.8)))
        body.add(plate((-1.64, yt - 0.02, side * 0.08), (-2.32, yt - 0.17, side * 0.36),
                       [(0, 0.08), (0.4, 0.18), (0.85, 0.16), (1, 0.05)], (0, 1, 0), 8, 3, 0.012,
                       sub_uv(tail_uv_cell, 0.0, 1.0, 0.0 if side > 0 else 0.8, 0.2 if side > 0 else 1.0)))
    # rostrum: short toothed blade between the eyes
    body.add(plate((1.70, 0.24, 0.0), (2.38, 0.16, 0.0), [(0, 0.12), (0.5, 0.08), (1, 0.0)], (0, 0, 1), 8, 2,
                   0.0, sub_uv(plate_uv_cell, 0.0, 0.5, 0.0, 0.25)))
    # eyes on short stalks
    eye_uv = cell_mapper(AMANO_EYE_CELL, AMANO_TEX)
    for side in (1, -1):
        body.add(tube_along([(1.86, 0.14, side * 0.08), (1.96, 0.17, side * 0.18), (2.02, 0.19, side * 0.24)],
                            [0.05, 0.045, 0.04], 6, lambda t, k: plate_uv_cell(0.6 + 0.3 * t, 0.3 + 0.1 * k)))
        body.add(ellipsoid_part((2.04, 0.20, side * 0.27), (0.085, 0.085, 0.08), side,
                                lambda px, py: eye_uv(0.5 + 0.5 * px, 0.5 + 0.5 * py), 8, 12))
        # antennal scale (scaphocerite)
        body.add(plate((1.88, -0.02, side * 0.15), (2.30, 0.02, side * 0.22), [(0, 0.06), (0.4, 0.11), (1, 0.03)],
                       (0, 1, 0.2 * side), 6, 2, 0.01, sub_uv(plate_uv_cell, 0.0, 0.5, 0.3, 0.55)))
        # antennules: peduncle and two short flagella curving up
        ped = [(1.90, 0.04, side * 0.06), (2.08, 0.07, side * 0.08), (2.24, 0.10, side * 0.10)]
        body.add(tube_along(catmull(ped, 3), np.linspace(0.035, 0.025, 7), 6,
                            lambda t, k: plate_uv_cell(0.55 + 0.4 * t, 0.6 + 0.1 * k)))
        for (ex, ey, ez) in ((0.10, 0.30, 0.10), (0.16, 0.22, 0.22)):
            fl = [ped[-1], (2.24 + ex * 0.5, 0.10 + ey * 0.5, side * (0.10 + ez * 0.5)),
                  (2.24 + ex * 0.8, 0.10 + ey * 1.2, side * (0.10 + ez)), (2.22 + ex * 0.6, 0.10 + ey * 1.9,
                                                                           side * (0.12 + ez * 1.3))]
            body.add(tube_along(catmull(fl, 4), np.linspace(0.014, 0.005, 13), 5,
                                lambda t, k: plate_uv_cell(0.55 + 0.4 * t, 0.75 + 0.1 * k)))
        # swimmerets under abdominal segments 1-5
        for k, (a, b) in enumerate(zip(AMANO_SEGMENTS[:5], AMANO_SEGMENTS[1:6])):
            xm = 0.5 * (a + b)
            yb = float(sb.yc(xm) - sb.rv(xm) * 0.85)
            ln = 0.30 - 0.03 * k
            body.add(plate((xm + 0.02, yb, side * 0.09), (xm - ln * 0.55, yb - ln * 0.8, side * 0.13),
                           [(0, 0.05), (0.3, 0.09), (1, 0.05)], (0, 0, 1), 4, 2, 0.0,
                           sub_uv(plate_uv_cell, 0.55, 1.0, 0.0, 0.25)))

    # limbs: (name, joint, points relative to the joint for the right side, radii)
    legs = {
        1: (1.55, [(0, 0, 0), (0.06, -0.08, 0.06), (0.22, -0.16, 0.12), (0.40, -0.14, 0.13), (0.53, -0.08, 0.11)]),
        2: (1.38, [(0, 0, 0), (0.05, -0.09, 0.08), (0.18, -0.25, 0.20), (0.38, -0.30, 0.24), (0.56, -0.25, 0.22)]),
        3: (1.18, [(0, 0, 0), (0.03, -0.07, 0.10), (0.20, 0.04, 0.45), (0.32, -0.30, 0.66), (0.42, -0.56, 0.74)]),
        4: (0.97, [(0, 0, 0), (0.0, -0.07, 0.10), (0.02, 0.04, 0.48), (0.02, -0.30, 0.70), (0.0, -0.56, 0.80)]),
        5: (0.76, [(0, 0, 0), (-0.03, -0.07, 0.10), (-0.20, 0.03, 0.44), (-0.38, -0.28, 0.62), (-0.55, -0.56, 0.68)]),
    }
    limbs = []
    for i, (xj, pts) in legs.items():
        yj = float(sb.yc(xj) - sb.rv(xj) * 0.72)
        for side, tag in ((1, "R"), (-1, "L")):
            joint = np.array([xj, yj, side * 0.13])
            P = np.array([(x, y, side * z) for (x, y, z) in pts]) + joint
            dense = []
            for a, b in zip(P[:-1], P[1:]):
                for t in np.linspace(0, 1, 4, endpoint=False):
                    dense.append(a + (b - a) * t)
            dense.append(P[-1])
            dense = np.array(dense)
            r = np.linspace(0.034, 0.013, len(dense))
            r[::4] *= 1.18  # knobbly joints
            part = tube_along(dense, r, 6, limb_uv(i - 1 if side > 0 else i + 4, 12))
            if i <= 2:  # chelae with a brush of bristles (the picking "fans")
                tip, d = P[-1], norm(P[-1] - P[-2])
                for k in range(6):
                    ang = (k - 2.5) * 0.28
                    dd = norm(d + np.array([0, 0.5 * math.sin(ang), side * 0.6 * math.cos(ang) - side * 0.4]))
                    part.add(tube_along([tip, tip + dd * 0.07, tip + dd * 0.13], [0.008, 0.006, 0.003], 4,
                                        limb_uv(i - 1 if side > 0 else i + 4, 12), cap_start=False))
            limbs.append((f"amano_leg_{tag}{i}", joint, part))
    for side, tag in ((1, "R"), (-1, "L")):
        joint = np.array([1.96, -0.03, side * 0.15])
        rel = [(0, 0, 0), (0.12, 0.02, 0.05), (0.32, 0.10, 0.18), (0.42, 0.25, 0.42), (0.30, 0.38, 0.72),
               (-0.10, 0.42, 0.95), (-0.80, 0.38, 1.06), (-1.60, 0.30, 1.08), (-2.40, 0.22, 1.03),
               (-3.00, 0.15, 0.96)]
        P = catmull([(x, y, side * z) for (x, y, z) in rel], 7) + joint
        r = np.concatenate([np.linspace(0.034, 0.024, 8), np.geomspace(0.022, 0.0055, len(P) - 8)])
        limbs.append((f"amano_antenna_{tag}", joint, tube_along(P, r, 5, limb_uv(10 if side > 0 else 11, 12))))

    # texture
    rgba = np.zeros((H, W, 4))
    rgba[..., :3] = hexc("#9aa8ae")
    rgba[..., 3] = 0.5
    paint_amano(sb, rgba, 61)
    return body, limbs, rgba


def paint_amano(sb, rgba, seed):
    W, H = AMANO_TEX
    v0, v1 = AMANO_TUBE_V
    r0, r1 = int(v0 * H), int(v1 * H)
    u = (np.arange(W) + 0.5) / W
    v = (np.arange(r0, r1) + 0.5) / H
    U, V = np.meshgrid(u, v)
    x = AMANO_X0 + U * (AMANO_X1 - AMANO_X0)
    phi = (V - v0) / (v1 - v0) * TAU
    yn = -np.cos(phi)
    X, Y, Z = sb.point(x, phi)
    rv = sb.rv(x)
    rw = sb.rw(x)
    arc = (phi - math.pi) * 0.5 * (rv + rw)
    n1 = fbm3(X * 4, Y * 4, Z * 4, 3, seed)
    n2 = fbm3(X * 18, Y * 18, Z * 18, 2, seed + 2)
    col = mixc(hexc("#738890"), hexc("#8c9fa3"), n1)
    col = mixc(col, hexc("#a9b6b6"), sstep(-0.6, -0.95, yn) * 0.5)
    alpha = 0.3 + 0.08 * n1 + 0.06 * sstep(0.6, 1.6, x)
    # internal organs seen through the carapace and the gut along the back of the abdomen
    od = np.hypot((x - 1.18) / 0.4, (yn - 0.05) / 0.62) + 0.35 * (n1 - 0.5)
    organ = 1 - sstep(0.55, 1.0, od)
    col = mixc(col, hexc("#5e5b42"), organ * 0.55)
    alpha = alpha + 0.16 * organ
    gut = (1 - sstep(0.018, 0.035, np.abs((yn - 0.62) * rv))) * sstep(-1.55, -1.4, x) * (1 - sstep(0.7, 0.9, x))
    col = mixc(col, hexc("#4c4434"), gut * 0.6)
    alpha = alpha + 0.2 * gut
    # light dorsal stripe from the carapace to the tail
    stripe = (1 - sstep(0.03, 0.05, np.abs(arc))) * sstep(-1.62, -1.45, x) * (1 - sstep(1.55, 1.75, x))
    col = mixc(col, hexc("#f2ecd8"), stripe)
    alpha = alpha + (0.88 - alpha) * stripe
    # reddish-brown dashes in lines along the sides; dots on the carapace
    rng = np.random.default_rng(seed)
    dash = np.zeros(U.shape)
    # rows of thin dashes of varying length; the rows run along the body and continue, as
    # shorter dashes and dots, onto the carapace
    rows = [(0.50, 0.0), (0.26, 0.37), (0.02, 0.71), (-0.22, 0.19), (-0.46, 0.53), (-0.68, 0.83)]
    for k, (yr, ph) in enumerate(rows):
        period = 0.2
        q = (x / period) + ph + 0.2 * (n2 - 0.5)
        idx = np.floor(q)
        h1 = _hash3(idx, np.full_like(idx, k), np.zeros_like(idx), seed)
        h2 = _hash3(idx, np.full_like(idx, k), np.ones_like(idx), seed)
        keep = h1 > 0.18
        carapace = x >= 0.6
        # capsules: long thin dashes on the abdomen, round dots on the carapace
        half = np.where(carapace, 0.0, (0.035 + 0.045 * h2))
        rad = np.where(carapace, 0.016, 0.011)
        da = np.abs(frac(q) - 0.5) * period
        db = np.abs((yn - yr) * rv + 0.012 * (h1 - 0.5))
        dist = np.hypot(np.maximum(da - half, 0.0), db)
        mark = (1 - sstep(rad * 0.75, rad * 1.25, dist)) * keep * (x > -1.62) * (x < 1.8)
        dash = np.maximum(dash, mark)
    marks = dash
    col = mixc(col, mixc(hexc("#6e2f16"), hexc("#94451f"), n2), marks)
    alpha = alpha + (0.92 - alpha) * marks
    # segment margins
    seg = np.zeros(U.shape)
    for b in AMANO_SEGMENTS[1:-1]:
        seg = np.maximum(seg, 1 - sstep(0.008, 0.02, np.abs(x - b)))
    col = mixc(col, hexc("#6f7c80"), seg * 0.5)
    alpha = alpha + 0.15 * seg
    rgba[r0:r1, :, :3] = col
    rgba[r0:r1, :, 3] = np.clip(alpha, 0, 1)
    # tail fan, plates, limbs, eyes
    for cellp, base, edge, a_base in ((AMANO_TAIL_CELL, "#9aa7ab", "#5d4a3e", 0.42),
                                      (AMANO_PLATE_CELL, "#a3afb1", "#6b7478", 0.45)):
        A, B = cell_grid(cellp)
        nn = vnoise3(A * 30, B * 30, np.zeros_like(A), seed + 3)
        c = mixc(hexc(base), hexc(edge), sstep(0.8, 0.98, A) * 0.8)
        c = mixc(c, hexc("#7a2f16"), (nn > 0.78) * 0.7)
        x0, y0, x1, y1 = cellp
        rgba[y0:y1, x0:x1, :3] = c
        rgba[y0:y1, x0:x1, 3] = a_base + 0.3 * sstep(0.8, 0.98, A) + 0.4 * (nn > 0.78)
    x0, y0, x1, y1 = AMANO_LIMB_CELL
    A, B = cell_grid(AMANO_LIMB_CELL)
    band = 1 - sstep(0.15, 0.3, np.abs(frac(A * 7) - 0.5))
    rgba[y0:y1, x0:x1, :3] = mixc(hexc("#a9b3b5"), hexc("#8a5a46"), band * 0.35)
    rgba[y0:y1, x0:x1, 3] = 0.5 + 0.12 * band
    x0, y0, x1, y1 = AMANO_EYE_CELL
    A, B = cell_grid(AMANO_EYE_CELL)
    rho = np.hypot(2 * A - 1, 2 * B - 1)
    rgba[y0:y1, x0:x1, :3] = mixc(hexc("#120e0b"), hexc("#3b2e22"), sstep(0.7, 1.0, rho))
    rgba[y0:y1, x0:x1, 3] = 1.0


# --------------------------------------------------------------------------------------
# Blender objects, images, materials
# --------------------------------------------------------------------------------------


def save_image(name, data, workdir, fmt, non_color=False, quality=90):
    """data: (H, W, 3|4) floats already in the stored encoding (sRGB for colour)."""
    Hh, Ww = data.shape[:2]
    rgba = np.ones((Hh, Ww, 4), np.float32)
    rgba[..., :data.shape[2]] = np.clip(data, 0, 1)
    img = bpy.data.images.new(name, Ww, Hh, alpha=(fmt == "PNG"))
    img.pixels.foreach_set(rgba.ravel())
    img.file_format = fmt
    path = os.path.join(workdir, name + (".png" if fmt == "PNG" else ".jpg"))
    img.filepath_raw = path
    img.save(filepath=path, quality=quality)
    img.pack()
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def use_nodes(idblock):
    """Blender 5 creates node trees by default (use_nodes is deprecated); older versions need it."""
    if getattr(idblock, "node_tree", None) is None:
        idblock.use_nodes = True


def new_material(name, base_img, orm_img=None, nrm_img=None, alpha=False, double_sided=False,
                 roughness=0.4, normal_strength=1.0):
    m = bpy.data.materials.new(name)
    use_nodes(m)
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = base_img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if alpha:
        nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        m.surface_render_method = "BLENDED"
    if orm_img is not None:
        t2 = nt.nodes.new("ShaderNodeTexImage")
        t2.image = orm_img
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t2.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Roughness"].default_value = roughness
    if nrm_img is not None:
        t3 = nt.nodes.new("ShaderNodeTexImage")
        t3.image = nrm_img
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(t3.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    m.use_backface_culling = not double_sided
    return m


def mesh_object(name, part, material, parent, origin=(0.0, 0.0, 0.0), recalc=True):
    V = part.array() - np.asarray(origin, float)
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.column_stack((V[:, 0], -V[:, 2], V[:, 1])).tolist(), [], part.faces)
    n_loops = sum(len(f) for f in part.faces)
    if len(me.loops) != n_loops:
        raise RuntimeError(f"{name}: loop count changed ({len(me.loops)} != {n_loops})")
    uv = me.uv_layers.new(name="UVMap")
    uv.data.foreach_set("uv", np.asarray([c for f in part.uvs for c in f], float).ravel())
    me.materials.append(material)
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    if recalc:
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    o = np.asarray(origin, float)
    ob.location = (o[0], -o[2], o[1])
    return ob


def root_empty(name, length, latin):
    ob = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(ob)
    ob["lengthCm"] = float(length)
    ob["headDir"] = "+x"
    ob["species"] = latin
    return ob


def fit(parts_and_offsets, target_length, centre_parts):
    """Uniform scale so the total x-extent equals target_length; centre x on the extent and y on
    the mid-height of centre_parts. parts_and_offsets: list of (Part, joint or None)."""
    pts = []
    for part, joint in parts_and_offsets:
        a = part.array()
        pts.append(a)
    allp = np.vstack(pts)
    extent = allp[:, 0].max() - allp[:, 0].min()
    k = target_length / extent
    cp = np.vstack([p.array() for p in centre_parts])
    cx = 0.5 * (allp[:, 0].max() + allp[:, 0].min()) * k
    cy = 0.5 * (cp[:, 1].max() + cp[:, 1].min()) * k
    off = np.array([-cx, -cy, 0.0])
    for part, _ in parts_and_offsets:
        part.transform(k, off)
    return k, off


def clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.cameras, bpy.data.lights,
                 bpy.data.curves):
        for item in list(coll):
            coll.remove(item)


def build(out_path):
    clear_scene()
    report = {}
    with tempfile.TemporaryDirectory() as workdir:
        for fid, F in FISH.items():
            body_part, fin_part, tex, dims = build_fish(fid, F, workdir)
            k, off = fit([(body_part, None), (fin_part, None)], F["length"], [body_part])
            if not 0.93 < k < 1.07:
                raise RuntimeError(f"{fid}: designed length is off by a factor {k:.3f}")
            img_rgb = save_image(f"{fid}_basecolor", lin_to_srgb(tex["rgb"]), workdir, "JPEG", quality=90)
            img_orm = save_image(f"{fid}_orm", tex["orm"][::2, ::2], workdir, "JPEG", non_color=True, quality=90)
            img_nrm = save_image(f"{fid}_normal", tex["nrm"], workdir, "JPEG", non_color=True, quality=92)
            fin_rgba = tex["fin"].copy()
            fin_rgba[..., :3] = lin_to_srgb(fin_rgba[..., :3])
            img_fin = save_image(f"{fid}_fins", fin_rgba, workdir, "PNG")
            mat_body = new_material(f"{fid}_body", img_rgb, img_orm, img_nrm)
            mat_fin = new_material(f"{fid}_fins", img_fin, alpha=True, double_sided=True, roughness=0.35)
            root = root_empty(fid, F["length"], F["latin"])
            mesh_object(f"{fid}_body", body_part, mat_body, root)
            mesh_object(f"{fid}_fins", fin_part, mat_fin, root, recalc=False)
            allp = np.vstack([body_part.array(), fin_part.array()])
            report[fid] = (k, allp.min(axis=0), allp.max(axis=0), len(body_part.verts) + len(fin_part.verts))

        body_part, limbs, rgba = build_amano(workdir)
        # limbs are authored in body coordinates; fit everything together, then re-root each limb
        limb_parts = []
        for name, joint, part in limbs:
            j = Part()
            j.verts = [tuple(joint)]
            limb_parts.append((name, j, part))
        k, off = fit([(body_part, None)] + [(p, None) for _, _, p in limb_parts]
                     + [(j, None) for _, j, _ in limb_parts], 4.75, [body_part])
        if not 0.93 < k < 1.07:
            raise RuntimeError(f"amano: designed length is off by a factor {k:.3f}")
        rgba[..., :3] = lin_to_srgb(rgba[..., :3])
        img = save_image("amano_basecolor", rgba, workdir, "PNG")
        mat = new_material("amano_body", img, alpha=True, double_sided=True, roughness=0.22)
        root = root_empty("amano", 4.75, "Caridina multidentata")
        mesh_object("amano_body", body_part, mat, root)
        allp = [body_part.array()]
        for name, j, part in limb_parts:
            mesh_object(name, part, mat, root, origin=j.verts[0])
            allp.append(part.array())
        allp = np.vstack(allp)
        report["amano"] = (k, allp.min(axis=0), allp.max(axis=0), len(allp))

        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        bpy.ops.export_scene.gltf(
            filepath=os.path.abspath(out_path), export_format="GLB", use_selection=False,
            export_extras=True, export_yup=True, export_apply=False, export_texcoords=True,
            export_normals=True, export_tangents=False, export_materials="EXPORT",
            export_image_format="AUTO", export_vertex_color="NONE", export_cameras=False,
            export_lights=False, export_animations=False, export_skins=False, export_morph=False,
            export_draco_mesh_compression_enable=False)
    for fid, (k, mn, mx, nv) in report.items():
        print(f"[fauna] {fid}: scale {k:.3f}  x [{mn[0]:.2f}, {mx[0]:.2f}] = {mx[0] - mn[0]:.2f} cm  "
              f"y [{mn[1]:.2f}, {mx[1]:.2f}]  z [{mn[2]:.2f}, {mx[2]:.2f}]  verts {nv}")
    print(f"[fauna] wrote {out_path} ({os.path.getsize(out_path) / 1e6:.2f} MB)")


# --------------------------------------------------------------------------------------
# contact sheet
# --------------------------------------------------------------------------------------

IDS = ["black_neon", "black_emperor", "midnight_medaka", "kuhli", "amano"]
BASE_PX_PER_CM = 64
SIDE_W, SIDE_H = 704, 224          # 11 cm x 3.5 cm at 64 px/cm
HEAD_PX = 448                      # 1.75 cm at 4 x 64 px/cm
STRIP_PX_PER_CM = 15               # about catalog-front.png scale (60-90 px per fish)
STRIP_W, STRIP_H = SIDE_W + HEAD_PX, 96


def hierarchy(ob):
    out = [ob]
    for c in ob.children:
        out.extend(hierarchy(c))
    return out


def world_bounds(root):
    pts = []
    for ob in hierarchy(root):
        if ob.type == "MESH":
            M = ob.matrix_world
            pts.extend((M @ v.co)[:] for v in ob.data.vertices)
    a = np.asarray(pts)
    return a.min(axis=0), a.max(axis=0)


def look(cam, direction):
    from mathutils import Vector
    cam.rotation_euler = Vector(direction).to_track_quat("-Z", "Y").to_euler()


def render_tile(scene, cam, path, w, h, ortho, center, view):
    scene.render.resolution_x, scene.render.resolution_y = w, h
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = ortho
    cx, cy, cz = center
    if view == "side":       # from the creature's right side (Blender -Y), head to the image right
        cam.location = (cx, -60.0, cz)
        cam.rotation_euler = (math.pi / 2, 0.0, 0.0)
    else:                    # from above, head to the right, right side at the bottom
        cam.location = (cx, cy, 60.0)
        cam.rotation_euler = (0.0, 0.0, 0.0)
    cam.data.clip_end = 200.0
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def make_text(scene, body, size, loc, rot, color=(0.02, 0.02, 0.02)):
    cu = bpy.data.curves.new("label", "FONT")
    cu.body = body
    cu.size = size
    ob = bpy.data.objects.new("label", cu)
    scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = rot
    m = bpy.data.materials.new("label")
    use_nodes(m)
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type != "OUTPUT_MATERIAL":
            nt.nodes.remove(n)
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1.0)
    nt.links.new(em.outputs["Emission"], next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL").inputs["Surface"])
    cu.materials.append(m)
    return ob


def make_bar(scene, loc, length, thick, color=(0.02, 0.02, 0.02)):
    me = bpy.data.meshes.new("bar")
    x, y, z = loc
    me.from_pydata([(x, y, z), (x + length, y, z), (x + length, y, z + thick), (x, y, z + thick)], [], [(0, 1, 2, 3)])
    ob = bpy.data.objects.new("bar", me)
    scene.collection.objects.link(ob)
    m = bpy.data.materials.new("bar")
    use_nodes(m)
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = 1.0
    me.materials.append(m)
    return ob


def set_visible(roots, visible):
    for name, root in roots.items():
        for ob in hierarchy(root):
            ob.hide_render = name not in visible


def load_png(path):
    img = bpy.data.images.load(path)
    a = np.array(img.pixels[:], np.float32).reshape(img.size[1], img.size[0], 4)
    bpy.data.images.remove(img)
    return a


def render_contact(glb, out_png, tiles_dir):
    clear_scene()
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(glb))
    roots = {i: bpy.data.objects[i] for i in IDS}
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 48
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    world = bpy.data.worlds.new("grey") if scene.world is None else scene.world
    scene.world = world
    use_nodes(world)
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")

    def set_bg(rgb, strength=1.0):
        bg.inputs["Color"].default_value = (*rgb, 1.0)
        bg.inputs["Strength"].default_value = strength

    def sun(name, direction, strength, angle_deg, color=(1, 1, 1)):
        ld = bpy.data.lights.new(name, "SUN")
        ld.energy = strength
        ld.angle = math.radians(angle_deg)
        ld.color = color
        ob = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(ob)
        look(ob, direction)
        return ld

    # sun strength 1 lights a white diffuse surface to 1.0; the grey world adds ~0.2 ambient
    key = sun("key", (0.45, 0.55, -0.7), 1.15, 35)
    fill = sun("fill", (-0.6, 0.5, -0.3), 0.3, 60)
    sun("rim", (0.1, -0.7, -0.5), 0.7, 30)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    os.makedirs(tiles_dir, exist_ok=True)
    rows = []
    extents = {}
    for fid in IDS:
        set_visible(roots, {fid})
        mn, mx = world_bounds(roots[fid])
        extents[fid] = (mn, mx)
        cz = 0.5 * (mn[2] + mx[2])
        set_bg((0.214, 0.214, 0.214))
        ortho = SIDE_W / BASE_PX_PER_CM
        # labels and a 1 cm bar in the side view
        lab = make_text(scene, f"{fid}   x-extent {mx[0] - mn[0]:.2f} cm", 0.32, (-5.3, 2.0, 1.3),
                        (math.pi / 2, 0, 0))
        bar = make_bar(scene, (-5.3, 2.0, -1.55), 1.0, 0.06)
        side = os.path.join(tiles_dir, f"{fid}_side.png")
        render_tile(scene, cam, side, SIDE_W, SIDE_H, ortho, (0.0, 0.0, 0.0), "side")
        for ob in (lab, bar):
            bpy.data.objects.remove(ob, do_unlink=True)
        lab = make_text(scene, "top", 0.32, (-5.3, 1.3, 3.0), (0, 0, 0))
        top = os.path.join(tiles_dir, f"{fid}_top.png")
        render_tile(scene, cam, top, SIDE_W, SIDE_H, ortho, (0.0, 0.0, 0.0), "top")
        bpy.data.objects.remove(lab, do_unlink=True)
        head_w = HEAD_PX / (4 * BASE_PX_PER_CM)
        head = os.path.join(tiles_dir, f"{fid}_head.png")
        render_tile(scene, cam, head, HEAD_PX, HEAD_PX, head_w,
                    (mx[0] - 0.5 * head_w + 0.1, 0.0, cz if fid != "amano" else cz + 0.1), "side")
        rows.append((side, top, head))
    # catalog-scale strips: all five side by side, light studio and dark night backgrounds
    slot = STRIP_W / STRIP_PX_PER_CM / 5.0
    for i, fid in enumerate(IDS):
        roots[fid].location = (-2 * slot + i * slot, 0.0, 0.0)
    set_visible(roots, set(IDS))
    strips = []
    for tag, bgc, k_strength in (("light", (0.55, 0.55, 0.56), 1.15), ("dark", (0.006, 0.008, 0.016), 1.0)):
        set_bg(bgc)
        key.energy = k_strength
        fill.energy = 0.3 if tag == "light" else 0.06
        p = os.path.join(tiles_dir, f"strip_{tag}.png")
        render_tile(scene, cam, p, STRIP_W, STRIP_H, STRIP_W / STRIP_PX_PER_CM, (0.0, 0.0, 0.0), "side")
        strips.append(p)
    for fid in IDS:
        roots[fid].location = (0.0, 0.0, 0.0)

    gap = 4
    width = SIDE_W + HEAD_PX + gap
    height = 5 * (HEAD_PX + gap) + 2 * (STRIP_H + gap)
    canvas = np.ones((height, width, 4), np.float32)
    canvas[..., :3] = 0.2
    y = height
    for side, top, head in rows:
        y -= HEAD_PX
        canvas[y + SIDE_H + (HEAD_PX - 2 * SIDE_H):y + HEAD_PX, 0:SIDE_W] = load_png(side)
        canvas[y:y + SIDE_H, 0:SIDE_W] = load_png(top)
        canvas[y:y + HEAD_PX, SIDE_W + gap:SIDE_W + gap + HEAD_PX] = load_png(head)
        y -= gap
    for p in strips:
        y -= STRIP_H
        canvas[y:y + STRIP_H, 0:STRIP_W] = load_png(p)
        y -= gap
    img = bpy.data.images.new("contact", width, height, alpha=True)
    img.pixels.foreach_set(canvas.ravel())
    img.file_format = "PNG"
    os.makedirs(os.path.dirname(os.path.abspath(out_png)), exist_ok=True)
    img.filepath_raw = os.path.abspath(out_png)
    img.save()
    for fid, (mn, mx) in extents.items():
        print(f"[contact] {fid}: x [{mn[0]:.2f}, {mx[0]:.2f}] extent {mx[0] - mn[0]:.2f} cm, "
              f"height {mx[2] - mn[2]:.2f} cm, width {mx[1] - mn[1]:.2f} cm")
    print(f"[contact] wrote {out_png} ({width}x{height})")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(prog="fauna.py")
    ap.add_argument("--out", help="write the fauna GLB here")
    ap.add_argument("--contact", help="render a contact sheet PNG of --glb (or --out)")
    ap.add_argument("--glb", help="GLB to render for --contact")
    ap.add_argument("--tiles", help="directory for the individual contact-sheet tiles")
    args = ap.parse_args(argv)
    if not args.out and not args.contact:
        ap.error("nothing to do: pass --out and/or --contact")
    if args.out:
        build(args.out)
    if args.contact:
        glb = args.glb or args.out
        if not glb:
            ap.error("--contact needs --glb or --out")
        if args.tiles:
            render_contact(glb, args.contact, args.tiles)
        else:
            with tempfile.TemporaryDirectory() as tiles:
                render_contact(glb, args.contact, tiles)


if __name__ == "__main__":
    main()
