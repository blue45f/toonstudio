import math

import numpy as np

from .forms import STEEL, STEEL_LIGHT, WOOD_DARK, box, triangulate_faces


def scene_one_room():
    """침대와 낮은 책상 사이의 러그를 중심으로 한 원룸. 앞·오른쪽은 촬영을 위해 연다."""
    parts = []
    oak, edge, walnut = "#c3875d", "#e4b581", "#754839"
    ivory, shade, linen = "#fff2da", "#d1aea0", "#f6e0c1"
    teal, ink, brass = "#548b89", "#364657", "#d6a059"

    def mesh(name, color, vertices, triangles, smooth=False):
        parts.append(dict(shape="mesh", vertices=vertices, indices=triangles, color=color,
                          name=name, smooth=smooth))

    def block(name, color, x, y, z, w, h, d, bevel=False):
        if bevel:
            parts.append(box(x, y, z, w, h, d, color, name=name))
            return
        # 작은 부품은 모따기를 생략해 직육면체당 12면만 쓴다.
        points = [(x + u * w / 2, y + v * h / 2, z + q * d / 2)
                  for q in (-1, 1) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4),
                 (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5)]
        mesh(name, color, points, triangulate_faces(faces))

    def quad(name, color, a, b, c, d):
        mesh(name, color, [a, b, c, d], [(0, 1, 2), (0, 2, 3)])

    def strip(name, color, first, second):
        # 두 윤곽선 사이를 잇는다. 첫 선의 진행 방향과 다음 선으로 향하는 방향이 면을 정한다.
        n = len(first)
        faces = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]
        mesh(name, color, first + second, triangulate_faces(faces), True)

    def rod(name, color, base, end, radius, tip=None, n=8):
        p, q = np.array(base), np.array(end)
        axis = (q - p) / np.linalg.norm(q - p)
        side = np.cross(axis, (0, 0, 1) if abs(axis[2]) < 0.9 else (0, 1, 0))
        side /= np.linalg.norm(side)
        across = np.cross(axis, side)
        dirs = [side * math.cos(i * math.tau / n) + across * math.sin(i * math.tau / n)
                for i in range(n)]
        bottom = [p + v * radius for v in dirs]
        top = [q + v * (radius if tip is None else tip) for v in dirs]
        faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        mesh(name, color, bottom + top, triangulate_faces(faces), True)
        caps = [(0, i + 1, i) for i in range(1, n - 1)]
        caps.extend((n, n + i, n + i + 1) for i in range(1, n - 1))
        mesh(name, color, bottom + top, caps)

    def pillow(name, color, pos, size, tilt=0.0, n=16):
        # 네 모서리만 살짝 각지게 부풀린 타원체를 만든다.
        def curve(value):
            return math.copysign(abs(value) ** 0.55, value)
        tilt = math.radians(tilt)
        c, s = math.cos(tilt), math.sin(tilt)
        vertices, faces = [], []
        for j, (height, scale) in enumerate(((-0.98, 0.64), (-0.74, 0.92), (0, 1),
                                             (0.74, 0.92), (0.98, 0.64))):
            for i in range(n):
                angle = math.tau * i / n
                x = size[0] * scale * curve(math.cos(angle)) / 2
                y = size[1] * height / 2
                z = -size[2] * scale * curve(math.sin(angle)) / 2
                vertices.append((pos[0] + x, pos[1] + c * y - s * z, pos[2] + s * y + c * z))
                a, b = j * n + i, j * n + (i + 1) % n
                if j:
                    faces.append((a - n, b - n, b, a))
        faces.extend([tuple(reversed(range(n))), tuple(range(4 * n, 5 * n))])
        mesh(name, color, vertices, triangulate_faces(faces), True)

    def plant(x, y, z, scale=1.0, pot="#eb9d72"):
        def pos(dx, dy, dz):
            return x + dx * scale, y + dy * scale, z + dz * scale
        rod("earthenware", pot, pos(0, 0, 0), pos(0, .15, 0), .065 * scale, .089 * scale, 12)
        rod("pot rim", ivory, pos(0, .13, 0), pos(0, .158, 0), .094 * scale, n=12)
        rod("soil", walnut, pos(0, .157, 0), pos(0, .163, 0), .082 * scale)
        for i in range(8):
            a = i * 2.4
            u, v = math.cos(a), math.sin(a)
            width, reach = .045, .09 + (i % 3) * .027
            h = .33 + ((i * 3) % 7) * .027
            stem = pos(.37 * reach * u, h - .098, .37 * reach * v)
            rod("stem", "#618466", pos(0, .156, 0), stem, .004 * scale, n=5)
            mid = pos(.76 * reach * u, h, .76 * reach * v)
            tip = pos(1.32 * reach * u, h + .032, 1.32 * reach * v)
            vein = pos(.76 * reach * u, h - .028, .76 * reach * v)
            for sign, color in ((1, "#99bb7c"), (-1, "#498b76")):
                point = pos(.8 * reach * u + width * sign * v, h - .032,
                            .8 * reach * v - width * sign * u)
                edges = [(0, 1, 2), (2, 1, 3), (0, 2, 4), (2, 3, 4)]
                mesh("curled leaf", color, [stem, mid, point, tip, vein],
                     edges if sign == 1 else [face[::-1] for face in edges])

    # 삽입점은 바닥 중심 (0, 0, -0.125)이다. 판재와 직물 문양은 접지 높이 안에 넣는다.
    # 문턱까지 이어지는 바닥의 옆 단면이다. 문턱 아래에는 맞닿은 두 면이 남지 않는다.
    floor = ((0, -1.95), (.076, -1.95), (.076, 1.65), (.08, 1.65),
             (.08, 1.7), (.076, 1.7), (0, 1.7))
    vertices = [(x, y, z) for x in (-1.8, 1.8) for y, z in floor]
    n = len(floor)
    for name, color, sides, cap in (
        ("floor", walnut, (0, 1, 5, 6), ((0, 1, 2), (0, 2, 5), (0, 5, 6))),
        ("threshold", oak, (2, 3, 4), ((2, 3, 4), (2, 4, 5))),
    ):
        faces = []
        for i in sides:
            j = (i + 1) % n
            faces.append((i, j, n + j, n + i))
        faces.extend((c, b, a) for a, b, c in cap)
        faces.extend((a + n, b + n, c + n) for a, b, c in cap)
        mesh(name, color, vertices, triangulate_faces(faces))
    for i in range(18):
        z = -1.95 + i * .2
        seams = [-1.8, -.8 + .25 * (i % 3), .45 + .25 * (i % 3), 1.8]
        for j, (x, end) in enumerate(zip(seams, seams[1:])):
            stain = ("#d6a179", "#e2b88b", "#deaf81", "#daa578", "#e1b285")[(i * 3 + j) % 5]
            block("floor board", stain, (x + end) / 2, .078, z + .1, end - x - .002, .004, .198)
    block("rug", "#739e95", .2, .099, .3, 2.2, .032, 1.6, True)
    for inset, color in ((.055, "#dfc59d"), (.116, "#8fb6a3")):
        for sign in (-1, 1):
            block("woven border", color, .2 + sign * (1.1 - inset), .114, .3,
                  .021, .0024, 1.6 - 2 * inset)
            block("woven border", color, .2, .114, .3 + sign * (.8 - inset),
                  2.2 - 2 * inset, .0024, .021)
    for side in (-1, 1):
        for i in range(32):
            block("fringe", linen, .2 + side * 1.115, .096, -.448 + i * .048,
                  .055, .008, .014)

    for z in (-.299, .899):
        for i in range(10):
            x = -.619 + .182 * i
            for size, color, y in ((.059, "#c4c4a0", .1153), (.036, "#71928b", .1156)):
                quad("woven diamonds", color, (x, y, z - size), (x - size, y, z),
                     (x, y, z + size), (x + size, y, z))

    # 두 벽의 몰딩을 45도 맞이음으로 잇는다. 각 단의 윗높이와 벽지에서 튀어나온 깊이이다.
    back, left = "#faeada", "#f3ddcf"
    levels = ((.216, .046, oak), (.852, .018, "#cfb199"), (.9, .048, edge), (.936, .068, ivory),
              (2.791, 0, None), (2.822, .045, shade), (2.9, .07, linen), (2.958, .105, ivory),
              (3.54, 0, None), (3.62, .055, ivory))

    def wall_band(y0, d0, y1, d1, trim=None):
        # 바깥 모서리는 벽체 두께를 반영한다. 안쪽 두 면은 한 모서리를 공유한다.
        x0, z0 = (-1.8, -1.95) if d0 is None else (-1.74 + d0, -1.9 + d0)
        x1, z1 = (-1.8, -1.95) if d1 is None else (-1.74 + d1, -1.9 + d1)
        name = "wall moulding" if trim else "wallpaper"
        a, b = (x0, y0, z0), (x1, y1, z1)
        quad(name, trim or back, a, (1.8, y0, z0), (1.8, y1, z1), b)
        quad(name, trim or left, (x0, y0, 1.7), a, b, (x1, y1, 1.7))

    def wall_end(y0, y1, d, below, above, color):
        # 촬영을 위해 열어 놓은 두 절단면에서도 인접한 단의 꼭짓점을 정확히 맞춘다.
        quad("wallpaper", back, (1.8, y0, -1.95), (1.8, y1, -1.95),
             (1.8, y1, -1.9), (1.8, y0, -1.9))
        quad("wallpaper", left, (-1.8, y0, 1.7), (-1.74, y0, 1.7),
             (-1.74, y1, 1.7), (-1.8, y1, 1.7))
        if not d:
            return
        rim = [(y0, 0), (y1, 0)]
        if 0 < above < d:
            rim.append((y1, above))
        rim.extend(((y1, d), (y0, d)))
        if 0 < below < d:
            rim.append((y0, below))
        points = [((y0 + y1) / 2, d / 2), *rim]
        faces = [(0, i + 1, (i + 1) % len(rim) + 1) for i in range(len(rim))]
        mesh("wall moulding", color, [(1.8, y, -1.9 + t) for y, t in points], faces)
        mesh("wall moulding", color, [(-1.74 + t, y, 1.7) for y, t in points],
             [face[::-1] for face in faces])

    y, depth, trim = .08, 0, None
    wall_band(y, None, y, 0)
    for i, (top, d, color) in enumerate(levels):
        above = levels[i + 1][1] if i + 1 < len(levels) else 0
        wall_band(y, depth, y, d, color if d > depth else trim)
        wall_band(y, d, top, d, color)
        wall_band(top, None, y, None)
        wall_end(y, top, d, depth, above, color)
        y, depth, trim = top, d, color
    wall_band(y, depth, y, 0, trim)
    wall_band(y, 0, y, None)

    block("corner trim", edge, 1.755, 1.84, -1.84, .089, 3.517, .118)
    block("corner trim", ivory, 1.72, 1.84, -1.771, .019, 3.518, .022)
    for j in range(10):
        block("wainscot", linen, -1.712, .544, -1.65 + j * .35, .026, .623, .024)

    def window(x, w, accent, side):
        y0, y1 = 1.01, 2.49
        left, right = x - w / 2, x + w / 2
        block("reveal", walnut, x, 1.75, -1.885, w + .11, 1.59, .038)
        # 유리 뒤 원경은 깊이를 다르게 잡아 시선이 옆으로 움직여도 창틀과 분리된다.

        def paint(color, start, y, width, h, depth):
            a, b, z = left + start * w, left + (start + width) * w, -1.865 + depth
            quad("daylight", color, (a, y, z), (b, y, z), (b, y + h, z), (a, y + h, z))

        for i, color in enumerate(("#ffedcd", "#fceace", "#f4e5d6", "#e8e3de",
                                   "#d8e1e4", "#c9dfeb", "#b4d6e7", "#a4cde4")):
            paint(color, 0, y0 + i * .185, 1, .185, 0)
        for i in range(6):
            a = i / 6
            h = .33 + ((3 * i + side) % 5) * .09
            paint(("#b2c2d0", "#c8d0d7", "#a5bbcb")[i % 3], a, y0, 1 / 6, h, .005)
            paint("#ebdfd5", a + .016, y0 + h, .126, .019, .005)
            for j in range(3):
                paint("#f1e8de", a + .04, y0 + h - .115 - j * .086, .05, .038, .008)
        for i in range(4):
            start, height = i / 4, .115 + ((i + side) % 3) * .097
            paint(("#708fa8", "#8ea8b3")[i % 2], start, y0, .25, height, .012)
        for a, y, span in ((.258, 2.24 - side * .053, .179), (.736, 2.268 + side * .052, .119)):
            us = [a + span * i / 14 for i in range(-14, 15)]
            strip("light cloud", "#fff5e1",
                  [(left + w * u, y, -1.86) for u in us],
                  [(left + w * u, y + .011 + .056 * math.sin(i * math.pi / 28)
                    * (.81 - .27 * math.cos(i * .57)), -1.86) for i, u in enumerate(us)])
        for i in range(5):
            a = i / 6 + .035
            h = .342 + ((3 * i + side) % 5) * .09
            paint("#b8c4c7", a, y0 + h, .036, .05, .004)
        for a in (left, x + side * .065, right):
            block("window frame", ivory, a, 1.75, -1.817, .046, 1.5, .043)
        for y in (y0, 2.096, y1):
            block("window frame", ivory, x, y, -1.809, w + .08, .049, .051)
        block("sill", edge, x, .965, -1.798, w + .128, .057, .178, True)
        rod("curtain rail", brass, (left - .06, 2.598, -1.72), (right + .06, 2.598, -1.72), .012)
        for end in (left - .045, right + .045):
            block("curtain bracket", oak, end, 2.581, -1.805, .026, .05, .185)
        outer = left if side == 1 else right
        for i in range(5):
            block("curtain tab", ivory, outer + side * (.016 + .056 * i),
                  2.591, -1.706, .031, .054, .018)

        # 윗주름은 넓게, 끈이 닿는 곳은 좁게 잡는다.
        def seam(t):
            vertices = []
            for height, width, z in ((2.592, .28, 0), (2.16, .241, .023),
                                     (1.62, .167, .037), (1.44, .129, .043),
                                     (.92 + .018 * math.cos(t * math.pi), .237, .073)):
                a = outer + side * (width * t / 5 - .012)
                vertices.append((a, height, -1.729 + z + .017 * math.cos(t * math.tau)))
            return vertices

        for fold in range(5):
            for j, color in enumerate((ivory, accent)):
                a, b = seam(fold + .5 * j), seam(fold + .5 * (j + 1))
                if side < 0:
                    a, b = b, a
                strip("curtain", color, a, b)
        block("ribbon", brass, outer + .054 * side,
              1.44, -1.66, .143, .039, .016, True)

    window(-1.109, 1.051, "#e6c8aa", 1)
    window(.754, .95, "#dcc0ab", -1)

    # 프레임 안의 산과 해. 옆벽을 따라 따뜻한 색을 두고 침구 쪽으로 시선을 잇는다.
    def print_frame(z, y, w, h, botanical=False):
        block("oak frame", walnut, -1.709, y, z, .058, h + .1, w + .1, True)
        block("mat", ivory, -1.672, y, z, .02, h + .046, w + .046)

        def point(u, v, d):
            return -1.66 + d, y + h * (v - .5), z + w * (.5 - u)

        if botanical:
            quad("ink blue", ink, point(0, 0, 0), point(1, 0, 0), point(1, 1, 0), point(0, 1, 0))
            for i in range(4):
                for sign in (-1, 1):
                    u, v = .46 + .03 * i, .152 + .172 * i + .043 * sign
                    outline = []
                    for j in range(20):
                        a = j * math.tau / 20
                        t = .5 - .5 * math.cos(a)
                        bow = math.sin(a) * math.sin(math.pi * t)
                        outline.append(point(u + sign * (.274 * t + .04 * bow),
                                             v + .122 * t - .064 * bow, .004))
                    color = linen if sign == -1 else "#9dc5b1"
                    mesh("print leaf", color, outline[::sign], triangulate_faces([range(len(outline))]))
            strip("print stem", edge, [point(.414, 0, .006), point(.563, .81, .006)],
                  [point(.392, 0, .006), point(.54, .81, .006)])
            return
        quad("print", "#ffd9b8", point(0, 0, 0), point(1, 0, 0), point(1, 1, 0), point(0, 1, 0))
        points = [point(.674 + .145 * math.cos(i * math.tau / 30),
                        .73 + .145 * w / h * math.sin(i * math.tau / 30), .003) for i in range(30)]
        mesh("sun", "#e17952", points, triangulate_faces([range(30)]))
        for i, color in enumerate(("#b6887c", "#698f8b", "#406269")):
            xs = [j / 20 for j in range(21)]
            d = .005 + .002 * i
            strip("hill", color, [point(t, 0, d) for t in xs],
                  [point(t, .45 - i * .132 + .089 * math.sin(7 * t + i * 2), d) for t in xs])

    print_frame(-.99, 1.951, .824, .867)
    print_frame(.051, 1.775, .615, .572, botanical=True)

    # 두 창 사이의 시계는 배우 머리보다 높은 곳에 둔다.
    cx, cy = -.19, 2.579
    rod("clock frame", walnut, (cx, cy, -1.898), (cx, cy, -1.849), .155, n=32)
    rod("clock face", ivory, (cx, cy, -1.85), (cx, cy, -1.843), .141, n=32)
    for i in range(12):
        a = math.tau * i / 12
        x, y = cx + .119 * math.cos(a), cy + .119 * math.sin(a)
        block("clock tick", walnut, x, y, -1.842, .012, .012, .003)
    for u, v in ((-.067, .048), (.041, .089)):
        rod("clock hand", ink, (cx, cy, -1.837), (cx + u, cy + v, -1.837), .006, n=6)

    # 침대 프레임의 수납 서랍과 옆 등판은 원래 침대 바깥으로 돌출시키지 않는다.
    block("bed plinth", walnut, -1.05, .144, -.9, 1.004, .128, 1.713)
    block("bed base", edge, -1.05, .299, -.9, 1.084, .291, 1.855, True)
    block("drawer", "#f6d8b1", -1.05, .292, .032, .933, .206, .033, True)
    block("drawer pull", brass, -1.05, .324, .057, .196, .035, .032, True)
    block("headboard", oak, -1.60, .695, -.90, .08, 1.23, 1.89, True)
    block("headboard rail", edge, -1.60, 1.285, -.90, .126, .066, 1.911, True)
    for i in range(5):
        pillow("padded panel", "#e7b592", (-1.567, .874, -1.633 + i * .367), (.095, .705, .361), n=10)
    block("mattress", ivory, -1.05, .48, -.917, 1.021, .132, 1.834, True)
    pillow("pillow", linen, (-1.052, .642, -1.588), (.891, .23, .392), -9)
    pillow("pillowcase", ivory, (-1.26, .74, -1.538), (.485, .431, .24), -24)
    pillow("cushion", "#d88d72", (-.888, .747, -1.514), (.386, .394, .207), -17)
    pillow("cushion button", "#f0b08e", (-.888, .744, -1.409), (.05, .05, .014), n=8)

    # 가장자리로 갈수록 솜 높이를 낮추고 발치의 짠 담요를 여러 색으로 접는다.
    def hem(z, height, sag):
        line = []
        for u in (-1, -.983, -.921, -.81, -.681, -.54, -.417, -.29, -.158, 0,
                  .136, .27, .385, .5, .622, .73, .811, .897, .964, 1):
            fold = .007 * math.sin(14 * u + z) + .004 * math.cos(11 * u - 3 * z)
            x = -1.05 + .54 * u
            y = height + fold * min(1, sag / .18) - sag * abs(u) ** 18
            line.append((x, y, z + .008 * math.sin(7 * u) + .013 * abs(u) ** 6))
        return line

    blanket = [
        (-1.361, .51, .061, teal), (-1.347, .659, .088, linen),
        (-1.293, .686, .102, ivory), (-1.166, .669, .103, linen),
        (-1.149, .637, .130, "#427b7f"), (-1.132, .606, .148, teal),
        (-.851, .632, .172, teal), (-.692, .620, .175, teal),
        (-.391, .628, .182, "#3e7478"), (-.371, .656, .194, "#dfaa69"),
        (-.351, .659, .194, "#fff0cd"), (-.324, .658, .194, "#bf7356"),
        (-.302, .652, .193, "#dfaa69"), (-.183, .639, .19, "#bf7356"),
        (-.164, .642, .189, "#fff0cd"), (-.134, .641, .188, "#dfaa69"),
        (-.112, .638, .187, "#4b7b78"), (-.106, .615, .164, teal),
        (-.052, .61, .155, teal), (.017, .567, .134, "#467775"),
        (.022, .463, .04, teal), (.018, .449, .032, teal),
    ]
    for start, end in zip(blanket, blanket[1:]):
        strip("quilt", start[3], hem(*end[:3]), hem(*start[:3]))
    for sign in (-1, 1):
        band = [hem(*point[:3])[0 if sign == -1 else -1] for point in blanket]
        inside = [(x - .037 * sign, y + .008, z) for x, y, z in band]
        if sign == -1:
            strip("binding", "#457a76", inside, band)
        else:
            strip("binding", "#457a76", band, inside)

    def books(x, y, z, count, offset=0):
        colors = (ink, "#e5be76", "#a0554c", ivory, "#819c90", "#abc2bf", WOOD_DARK)
        for i in range(count):
            h = .166 + ((i + offset) * 5 % 7) * .013
            w = .037 + .01 * ((i + offset) % 3)
            front = z + .099 - (i % 3) * .006
            tint = colors[(i + offset) % len(colors)]
            block("book", tint, x + w / 2, y + h / 2, front - .093, w - .003, h, .186)
            block("title", edge if tint == ivory else ivory, x + w / 2, y + h * .74,
                  front + .001, .46 * w, .019 if i % 2 else .042, .002)
            block("foil", brass, x + w / 2, y + .024, front + .001, w - .005, .006, .002)
            x += w

    # 붙박이 책장은 침대와 책상이 겹치던 부분을 비우고 선반마다 다른 물건을 놓는다.
    for x in (-.478, .078):
        block("bookshelf", oak, x, .972, -1.5, .036, 1.785, .306, True)
    block("shelf back", "#875940", -.2, .97, -1.639, .534, 1.78, .022)
    for y in (.108, .511, .832, 1.142, 1.485, 1.837):
        block("shelf board", edge, -.2, y, -1.482, .548, .036, .29, True)
    block("drawer", linen, -.2, .309, -1.376, .502, .341, .047, True)
    block("drawer pull", walnut, -.2, .368, -1.34, .13, .032, .029, True)
    books(-.454, .529, -1.462, 9)
    books(-.449, .85, -1.45, 4, 3)
    books(-.199, 1.16, -1.459, 5, 1)
    books(-.449, 1.503, -1.455, 5, 3)
    for i, color in enumerate((ink, ivory, "#d8906f", linen)):
        block("journal", color, -.091, .869 + .038 * i, -1.482 + (i % 2) * .012,
              .254 - .013 * i, .038, .17)
    plant(-.336, 1.16, -1.483, .594)
    block("archive box", "#79a39d", -.077, 1.599, -1.48, .215, .192, .224, True)
    block("archive label", ivory, -.077, 1.625, -1.364, .086, .049, .011)

    # 책상 오른쪽 뒤 모서리를 비워 옷장과 맞물리게 한다.
    block("desk top", edge, .75, .45, -1.253, 1.10, .06, .65, True)
    block("desk extension", edge, 1.492, .45, -1.076, .397, .06, .296, True)
    block("desk leg", walnut, .295, .25, -1.25, .06, .34, .543, True)
    block("desk leg", walnut, 1.6, .25, -1.063, .06, .34, .211, True)
    block("desk drawer", oak, .944, .356, -.98, 1.236, .123, .075, True)
    for x in (.632, 1.25):
        block("drawer pull", brass, x, .362, -.935, .122, .022, .026, True)
    block("desk mat", "#6b8c87", .793, .484, -1.234, .753, .008, .463)
    block("screen", ink, .849, .678, -1.413, .553, .346, .026, True)
    block("screen reflection", "#88aec3", .849, .683, -1.398, .51, .295, .008)
    sky = [.59 + i * .032 for i in range(16)]
    for i, color in enumerate(("#718ca3", "#526e88")):
        strip("screen hills", color, [(x, .539, -1.392 + .002 * i) for x in sky],
              [(x, .681 + .052 * math.sin(x * 11 + i * 2) - i * .077, -1.392 + .002 * i) for x in sky])
    block("keyboard", "#8d9ea6", .849, .498, -1.26, .552, .018, .319, True)
    for i in range(4):
        block("keys", ink, .849, .511, -1.355 + i * .039, .472, .008, .03)
    block("trackpad", "#c4ced0", .849, .51, -1.154, .18, .006, .074)
    rod("pen cup", "#df8f68", (.361, .48, -1.296), (.361, .633, -1.296), .071, .079, 12)
    rod("ink", walnut, (.361, .632, -1.296), (.361, .635, -1.296), .07)
    for i, color in enumerate((ink, "#e2b568", "#99b5bf", ivory)):
        direction = i - 1.5
        top = .729 + i % 3 * .031
        z = -1.303 + .014 * (i % 2)
        x = .361 + .046 * direction
        rod("pencil", color, (.361 + .021 * direction, .63, z), (x, top, z), .011, n=6)
        rod("sharpened tip", edge, (x, top, z), (x + .006 * direction, top + .024, z), .011, .002, 6)
    rod("cup", ivory, (1.202, .48, -1.166), (1.202, .612, -1.166), .054, .066, 12)
    rod("coffee", walnut, (1.202, .611, -1.166), (1.202, .614, -1.166), .056, n=12)
    handle = [(1.255 + .042 * math.sin(i * math.pi / 5), .553 + .032 * math.cos(i * math.pi / 5),
               -1.166) for i in range(6)]
    for first, second in zip(handle, handle[1:]):
        rod("cup handle", ivory, first, second, .009, n=5)

    for dx in (-1, 1):
        for dz in (-1, 1):
            rod("chair leg", oak, (.95 + dx * .192, .08, -.55 + dz * .181),
                (.95 + dx * .14, .303, -.55 + dz * .125), .023, .032)
        rod("back support", walnut, (.95 + dx * .171, .28, -.414),
            (.95 + dx * .171, .78, -.368), .022, .019)
    pillow("chair seat", "#698d85", (.95, .31, -.55), (.441, .105, .425))
    pillow("chair back", "#50817c", (.95, .753, -.37), (.454, .324, .092), 5.6)
    block("chair rail", oak, .95, .603, -.352, .397, .072, .044, True)

    block("wardrobe", "#8e5e46", 1.55, 1.065, -1.45, .50, 1.97, .45, True)
    block("cornice", edge, 1.545, 2.037, -1.438, .508, .057, .508, True)
    for x in (1.431, 1.668):
        block("door", "#dba878", x, 1.23, -1.211, .228, 1.53, .036, True)
        block("raised panel", "#ebba87", x, 1.234, -1.187, .185, 1.406, .013)
        block("knob", WOOD_DARK, (x + 1.55) / 2, 1.06, -1.159, .022, .131, .046, True)
    block("storage", "#8aafaa", 1.535, 2.165, -1.44, .418, .2, .306, True)
    block("lid", "#547777", 1.535, 2.249, -1.44, .427, .04, .31, True)
    block("label", linen, 1.535, 2.15, -1.283, .167, .059, .011)

    block("mini fridge", "#adc8c0", -1.30, .355, 1.25, .696, .55, .497, True)
    block("gasket", ink, -1.304, .352, 1.492, .667, .502, .027)
    block("fridge door", "#e7ebdb", -1.304, .352, 1.516, .663, .493, .043, True)
    block("handle", STEEL_LIGHT, -1.075, .483, 1.557, .244, .032, .038, True)
    plant(-1.29, .63, 1.228, .874)
    block("note", "#f5c667", -1.409, .385, 1.541, .161, .172, .005)
    rod("magnet", "#d9665c", (-1.405, .449, 1.543), (-1.405, .449, 1.56), .019)

    # 조명 받침은 원래 자리에 두고, 전경에서 다리를 가리지 않도록 갓은 뒤로 휜다.
    def lamp(color, y, top, r, r2=None, z=.9):
        rod("floor lamp", color, (1.55, y, z), (1.55, top, z), r, r2, 20)

    lamp(STEEL, .08, .121, .162, .158)
    lamp(brass, .121, .149, .135, .093)
    lamp(ink, .149, .756, .017)
    lamp(brass, .695, .751, .023)
    arm = []
    for i in range(13):
        t = i / 12
        y = .75 + .55 * t
        z = .9 - .214 * t * t * (3 - 2 * t)
        angle = math.atan2(-1.284 * t * (1 - t), .55)
        for j in range(10):
            a = j * math.tau / 10
            r = .017 * math.sin(a)
            arm.append((1.55 + .017 * math.cos(a), y + r * math.sin(angle), z - r * math.cos(angle)))
    faces = []
    for i in range(12):
        for j in range(10):
            a, b = i * 10 + j, i * 10 + (j + 1) % 10
            faces.append((a, b, b + 10, a + 10))
    mesh("lamp arm", ink, arm, triangulate_faces(faces), True)
    lamp(brass, 1.238, 1.313, .026, z=.686)

    def rim(k, y, r):
        a = -math.tau * k / 48
        size = r + .008 * (k % 2)
        return 1.55 + size * math.cos(a), y, .686 + size * math.sin(a)

    for i in range(48):
        quad("pleated shade", "#ffe8ac" if i % 2 else "#edc085",
             rim(i, 1.297, .18), rim(i + 1, 1.297, .18),
             rim(i + 1, 1.583, .119), rim(i, 1.583, .119))
    lamp("#b97744", 1.287, 1.302, .19, z=.686)
    lamp("#ffe2b1", 1.583, 1.589, .13, z=.686)
    rod("switch", brass, (1.449, 1.109, .675), (1.449, 1.291, .675), .004, n=5)
    rod("pull", walnut, (1.449, 1.074, .675), (1.449, 1.109, .675), .012)
    return parts
