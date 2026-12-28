"""Build the hollow cork and coconut hides in centimetres with baked vertex colours."""
import argparse
import math
import sys
import bpy

TAU = math.tau

def grid(name, columns, rows, sample, shaded, reverse=False):
    points, faces, colors = [], [], []
    for j in range(rows + 1):
        for i in range(columns + 1):
            u, v = i / columns, j / rows
            points.append(sample(u, v))
            colors.append(shaded(u, v))
            if i < columns and j < rows:
                a = j * (columns + 1) + i
                b = a + columns + 1
                face = (a, a + 1, b + 1, b)
                faces.append(face[::-1] if reverse else face)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    layer = mesh.color_attributes.new(name="Bark", type='FLOAT_COLOR', domain='POINT')
    for entry, color in zip(layer.data, colors):
        entry.color = (*color, 1)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj

def shade(u, v, inner=False, coconut=False):
    ridges = math.sin(v * 61 + 2 * math.sin(u * 8)) * math.cos(u * 19 + v * 5)
    grain = math.sin(u * 328 + math.sin(v * 193) * 4) * math.sin(v * 297)
    tone = (0.36 if inner else 0.61) + 0.13 * ridges + 0.07 * grain
    base = (0.15, 0.069, 0.026) if coconut else (0.37, 0.20, 0.091)
    return tuple(value * tone for value in base)

def bark(u, v):
    return (0.25 * math.sin(u * 17 + 2 * math.sin(v * 36))
            + 0.13 * math.cos(u * 47 - v * 22)
            + 0.09 * math.sin(u * 89 + v * 61)
            + 0.12 * abs(math.sin(v * 83 + u * 5)))

def log(u, v, inside=False):
    a = math.pi * v
    radius = 4.95 + bark(u, v) - (0.75 if inside else 0)
    return (25 * (u - 0.5) + math.sin(v * 23) * 0.22,
            radius * math.cos(a), radius * 0.84 * math.sin(a))

def fissure(u, v):
    sweep = v + 0.021 * math.sin(7 * u + v * 14) + 0.048 * math.sin(u * 3 + 8 * v)
    longitudinal = (0.5 + 0.5 * math.cos(sweep * 168 + math.sin(u * 28))) ** 6
    crosscut = (0.5 + 0.5 * math.sin(u * 95 + math.sin(v * 26) * 2.6)) ** 8
    return min(1, 0.78 * longitudinal + 0.36 * crosscut)

def flat(u, v, underside=False):
    across = v * 2 - 1
    length = 30 + 0.22 * math.sin(v * 33)
    edge = 5.95 + 0.24 * math.sin(u * 17) + 0.08 * math.sin(u * 75)
    curve = 0.56 - 0.43 * across ** 2 + 0.13 * math.sin(u * 8)
    cut = fissure(u, v)
    h = (curve - 1.12 - cut * 0.37) if underside else (curve - cut * 0.22)
    return (length * (u - 0.5), across * edge, h)

def cork_flat_color(u, v, underside=False):
    cut = fissure(u, v)
    blotch = math.sin(u * 27 + v * 19) * math.cos(u * 14 - v * 64)
    flecks = math.cos(v * 363 + u * 85) * math.sin(u * 301 + v * 12)
    base = (0.31, 0.186, 0.106) if underside else (0.59, 0.365, 0.184)
    weight = 0.84 - (0.63 if underside else 0.46) * cut + 0.12 * blotch + 0.10 * flecks
    return tuple(channel * weight for channel in base)

def hut(u, v, inside=False):
    a = TAU * u
    # Extend down to the floor everywhere except the circular portal facing +z after export.
    door = max(0, 1 - ((a - 1.5 * math.pi) / 0.44) ** 2) ** 0.53
    lift = door * 0.67
    elev = (lift + v * (math.pi / 2 - lift))
    radius = 5.3 - (0.48 if inside else 0) + bark(u, v) * 0.37
    return (radius * math.cos(elev) * math.cos(a), radius * math.cos(elev) * math.sin(a),
            radius * 0.80 * math.sin(elev))

def add_rim(name, section, columns, from_inner):
    return grid(name, columns, 3, lambda u, v: tuple(a + v * (b - a) for a, b in
        zip(section(u, from_inner), section(u, not from_inner))),
        lambda u, v: (0.16 + v * 0.055, 0.086 + v * 0.028, 0.031 + v * 0.015), True)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', required=True)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    grid('CorkLog', 120, 70, log, shade)
    grid('CorkLogInner', 85, 50, lambda u, v: log(u, v, True), lambda u, v: shade(u, v, True), True)
    for end in (0, 1):
        add_rim(f'CorkLogEnd{end}', lambda u, inside: log(end, u, inside), 70, end == 0)
        add_rim(f'CorkLogSide{end}', lambda u, inside: log(u, end, inside), 120, end != 0)
    grid('CorkFlat', 156, 82, flat, cork_flat_color)
    grid('CorkFlatUnderside', 156, 82, lambda u, v: flat(u, v, True),
         lambda u, v: cork_flat_color(u, v, True), True)
    for edge in (0, 1):
        for along in (True, False):
            def section(u, inside):
                return flat(u, edge, inside) if along else flat(edge, u, inside)
            def cross_section(u, v):
                top = section(u, False)
                lower = section(u, True)
                return tuple(a * (1 - v) + b * v for a, b in zip(top, lower))
            grid(f'CorkFlatEdge{edge}{along}', 156 if along else 82, 3, cross_section,
                 lambda u, v: cork_flat_color(u, 0.88 + v * 0.1, True))

    grid('Coconut', 150, 56, hut, lambda u, v: shade(v, u, coconut=True))
    grid('CoconutInner', 120, 43, lambda u, v: hut(u, v, True), lambda u, v: shade(v, u, True, True), True)
    add_rim('CoconutRim', lambda u, inside: hut(u, 0, inside), 150, True)
    bpy.ops.export_scene.gltf(filepath=args.out, export_format='GLB', export_all_vertex_colors=True)

if __name__ == '__main__':
    main()
