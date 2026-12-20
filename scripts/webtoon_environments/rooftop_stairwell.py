import math

import numpy as np

from .forms import ACCENT_RED, GLASS, STEEL, STEEL_LIGHT, box, triangulate_faces


def scene_rooftop_stairwell():
    """학교 옥상. 계단실, 방화문 앞과 난간 사이의 동선, 방수층 높이 12cm를 유지한다."""
    parts = []
    dark, blue, edge, frost = "#344754", "#456875", "#90b6bd", "#e7efed"
    brick, chalk, putty = "#bb715b", "#f6e8cf", "#c3c0ad"
    deck, curb, gold = "#7da9a0", "#537c79", "#ffd07d"

    def surface(name, color, vertices, faces, smooth=False):
        parts.append(dict(shape="mesh", name=name, color=color, vertices=vertices,
                          indices=triangulate_faces(faces), smooth=smooth))

    def face(name, color, center, outline, depth=0, side="z"):
        # 반시계 단면을 지정한 벽면에 맞추고, 깊이가 있는 부품은 뒷면과 옆면도 막는다.
        def at(u, v, d):
            x, y, z = center
            if side == "y":
                return x + u, y - d, z - v
            if side == "-x":
                return x + d, y + v, z + u
            if side == "x":
                return x - d, y + v, z - u
            if side == "-z":
                return x - u, y + v, z + d
            return x + u, y + v, z - d
        n = len(outline)
        points = [at(u, v, 0) for u, v in outline]
        faces = [tuple(range(n))]
        if depth:
            points += [at(u, v, depth) for u, v in outline]
            faces.append(tuple(reversed(range(n, 2 * n))))
            for i in range(n):
                j = (i + 1) % n
                faces.append((i, i + n, j + n, j))
        surface(name, color, points, faces)

    def plate(name, color, center, w, h, depth=0, side="z", r=0):
        a, b = w / 2, h / 2
        if not r:
            corners = [(-a, -b), (a, -b), (a, b), (-a, b)]
        else:
            corners = []
            for i, (du, dv) in enumerate(((1, -1), (1, 1), (-1, 1), (-1, -1))):
                for t in range(4):
                    angle = (i - 1 + t / 3) * math.pi / 2
                    corners.append((du * (a - r) + r * math.cos(angle), dv * (b - r) + r * math.sin(angle)))
        face(name, color, center, corners, depth, side)

    def disk(name, color, center, r, side="z", steps=16):
        face(name, color, center, [(r * math.cos(j * math.tau / steps), r * math.sin(j * math.tau / steps))
                                  for j in range(steps)], side=side)

    def lathe(name, color, origin, axis, profile, steps=12, capped=True):
        # 회전축 방향을 따라 잰 높이와 반지름. 테두리와 평평한 마개는 법선을 분리한다.
        p = np.asarray(origin)
        n = np.asarray(axis) / np.linalg.norm(axis)
        u = np.cross(n, (0, 0, 1) if abs(n[2]) < .9 else (0, 1, 0))
        u /= np.linalg.norm(u)
        v = np.cross(n, u)
        ring = [u * math.cos(j * math.tau / steps) + v * math.sin(j * math.tau / steps) for j in range(steps)]
        points = [p + n * h + direction * r for h, r in profile for direction in ring]
        strips = []
        for k in range(0, len(points) - steps, steps):
            for i in range(steps):
                j = (i + 1) % steps
                strips.append((k + i, k + j, k + j + steps, k + i + steps))
        surface(name, color, points, strips, True)
        if capped:
            surface(name, color, points, [tuple(reversed(range(steps))), tuple(range(len(points) - steps, len(points)))])

    def rod(name, color, p, q, radius, steps=8):
        axis = np.subtract(q, p)
        lathe(name, color, p, axis, [(0, radius), (np.linalg.norm(axis), radius)], steps)

    # 녹색 우레탄 방수층과 양옆의 배수 홈. 배우가 서는 부분을 평평하게 둔다.
    parts.append(box(0, .06, 0, 5.6, .12, 4.6, deck, name="rooftop slab"))
    for z in (-2.141, 2.141):
        plate("drain channel", curb, (0, .1204, z), 5.53, .095, side="y")
        for offset in (-.036, .036):
            plate("channel lip", "#a0bfb0", (0, .1207, z + offset), 5.52, .006, side="y")
        for x in (-2.38, 2.38):
            plate("drain", dark, (x, .121, z), .222, .076, side="y")
            for i in range(-5, 6):
                plate("drain grate", edge, (x + .019 * i, .1216, z), .008, .076, side="y")
    # 연한 모래색 미장벽과 적벽돌 걸레받이.
    parts.append(box(-.9, 1.434, -.7, 2.6, 2.652, 2, "#efdfc6", name="stairwell block"))
    plate("roof trim", dark, (-.9, 2.721, -.7), 2.676, 2.089, .054, "y")
    plate("coping", "#afc1c2", (-.9, 2.8, -.7), 2.735, 2.124, .082, "y", .038)
    plate("roof membrane", "#8badac", (-.9, 2.801, -.7), 2.579, 1.962, side="y")
    for side, width, coord, sign, middle in (("z", 2.626, .30, 1, -.9), ("-z", 2.626, -1.7, -1, -.9),
                                             ("x", 2, .4, 1, -.7), ("-x", 2, -2.2, -1, -.7)):
        def wall(u, y, d):
            level = coord + sign * d
            return (level, y, u) if side.endswith("x") else (u, y, level)
        for row in range(5):
            left = middle - width / 2
            right = middle + width / 2
            stride = width / (9 if width > 2 else 7)
            for j in range(11):
                start = left + (j - (row % 2) * .5) * stride
                a, b = max(start, left), min(start + stride, right)
                if b - a < .01:
                    continue
                tone = (brick, "#cc846d", "#c98a70", "#b9725e", "#d09077", "#b77462")[(j * 7 + row * 5 + j * row) % 6]
                plate("brick", tone, wall((a + b) / 2, .209 + row * .096, .014), b - a - .008, .087, side=side)
    plate("mortar", "#b49a86", (-.9, .657, -.7), 2.626, 2.026, .511, "y")
    for y, h, d, tone in ((.155, .077, .024, curb), (.644, .013, .022, "#8d675c"),
                          (.682, .064, .031, putty), (.714, .008, .032, chalk),
                          (2.58, .071, .015, "#c99177"), (2.625, .015, .016, brick)):
        plate("wall course", tone, (-.9, y + h / 2, -.7), 2.6 + 2 * d, 2 + 2 * d, h, "y")

    # 계단실 유리창에 비친 구름과 하늘. 창틀과 창턱은 벽에서 조금만 내민다.
    for cx in (-1.805, -1.263):
        plate("window recess", dark, (cx, 1.936, .32), .574, .987, .042)
        plate("sash", putty, (cx, 1.936, .326), .529, .954, .011)
        plate("seal", blue, (cx, 1.936, .331), .503, .919, .009)
        plate("stairwell window", GLASS, (cx, 1.936, .334), .474, .888)
        for j in range(11):
            tone = "#%02x%02x%02x" % (85 + 9 * j, 163 + 6 * j, 213 + 4 * j)
            plate("reflected sky", tone, (cx, 2.336 - .08 * j, .3348), .472, .08)
        for j, (y, w) in enumerate(((1.99, .25), (2.018, .16), (2.039, .096))):
            plate("cloud", frost, (cx - .072 + j * .022, y + (cx + 1.8) * .38, .335 + .0005 * j),
                  w, .041, r=.019)
        for dx, width in ((.018, .092), (.143, .017)):
            face("sun streak", "#c8ebfa", (cx + dx, 1.936, .337),
                 [(-.15, -.43), (-.15 + width, -.43), (.071 + width, .43), (.071, .43)])
        for y in (1.69, 2.226):
            plate("glazing bar", "#477087", (cx, y, .34), .501, .029, .012)
            plate("bar cap", frost, (cx, y + .0085, .342), .501, .006)
    plate("window sill", "#a4b0af", (-1.534, 1.442, .361), 1.193, .043, .07)
    plate("sill rim", chalk, (-1.534, 1.457, .363), 1.196, .014, .018)

    # 비스듬한 대화 구도에서도 읽히도록 귀퉁이를 돌아오는 벽에 옥상 표지를 단다.
    for x, w, h, r, color in ((-2.215, .468, .264, .032, dark), (-2.222, .461, .256, .029, frost),
                                (-2.226, .441, .236, .023, "#367084")):
        plate("roof sign", color, (x, 1.81, .029), w, h, .025, "-x", r)
    for z in (-.169, .227):
        disk("sign fastener", edge, (-2.228, 1.81, z), .008, "-x", 8)
    for z, y in ((-.091, .04), (.069, -.042)):
        for x, u, v, color in ((-2.228, .045, .033, frost), (-2.229, .03, .019, "#367084")):
            face("sign ring", color, (x, y + 1.81, z + .041),
                 [(u * math.cos(j * math.pi / 10), v * math.sin(j * math.pi / 10)) for j in range(20)], side="-x")
    for i, (u, v, w, h) in enumerate(((-.091, -.006, .122, .014), (-.091, .003, .016, .015),
                                          (-.092, -.033, .094, .014), (-.053, -.05, .016, .047),
                                          (.103, .033, .016, .08), (.12, .035, .031, .015))):
        plate("sign stroke", frost, (-2.230 - .0002 * i, 1.81 + v, u + .041), w, h, side="-x")
    for i, glyph in enumerate((((.004, .009), (.037, .067), (.055, .067), (.017, .001)),
                                ((.036, .049), (.049, .058), (.084, .014), (.072, .004)))):
        face("sign stroke", frost, (-2.229 - .0009 * i, 1.81, .041), glyph[::-1], side="-x")

    # 계단실 쪽 학교 행사 안내지. 가장자리를 살짝 접고 두 귀에 종이테이프를 붙였다.
    x = -1.831
    plate("notice edge", "#b19b86", (x + .005, 1.123, .302), .274, .39)
    face("notice", "#fff9e6", (x, 1.13, .303),
         [(-.137, -.195), (.088, -.195), (.137, -.139), (.137, .195), (-.137, .195)])
    face("paper fold", "#d8cba4", (x, 1.13, .304), [(.088, -.195), (.137, -.139), (.088, -.139)])
    plate("school sky", "#86c1c2", (x, 1.152, .305), .23, .156)
    disk("sun motif", "#ffe495", (x + .055, 1.184, .306), .028)
    for i, (left, right, top, color) in enumerate(((-.115, .073, -.047, "#457e7b"), (-.04, .115, .049, "#639652"))):
        face("sports day", color, (x, 1.074, .307 + .001 * i), [(left, 0), (right, 0), (top, .099 - i * .04)])
    for i, w in enumerate((.194, .124, .207, .162, .104)):
        plate("notice print", blue, (x + w / 2 - .111, 1.29 - i * .025 - (.181 if i > 1 else 0), .309),
              w, .016 if i == 0 else .007)
    for s in (-1, 1):
        face("paper tape", "#e3bd7d", (x + s * .115, 1.306, .311),
             [(-.04, -.018 + s * .016), (.04, -.018 - s * .016), (.04, .018 - s * .016), (-.04, .018 + s * .016)])

    # 방화문의 붉은 분체 도장과 철망 유리, 레버와 도어 클로저.
    for w, h, z, tone in ((1.024, 2.064, .343, "#69544f"), (1.009, 2.051, .359, "#883f38"),
                          (.939, 2.016, .369, "#e08b70"), (.902, 1.993, .374, dark),
                          (.875, 1.977, .378, ACCENT_RED), (.846, 1.947, .38, "#c26351")):
        plate("fire door", tone, (-.35, .12 + h / 2, z), w, h, z - .293)
    for x in (-.744, .044):
        plate("door edge", "#d97b60", (x, 1.147, .381), .009, 1.827)
    for y in (.395, 1.121, 1.905):
        lathe("hinge", STEEL, (-.798, y, .392), (0, 1, 0), [(-.053, .016), (.053, .016)], 8)
        rod("hinge sleeve", edge, (-.798, y - .019, .392), (-.798, y + .019, .392), .018)
    plate("kick plate", edge, (-.35, .295, .389), .857, .231, .013)
    for y in (.197, .389):
        plate("kick plate lip", frost, (-.35, y, .39), .851, .009)
        for x in (-.755, .055):
            disk("fastener", dark, (x, y, .393), .009, steps=8)
    for z, w, h, r, tone in ((.386, .455, .573, .08, "#8f3f31"), (.391, .434, .546, .072, putty),
                              (.395, .398, .511, .051, dark), (.398, .36, .48, .04, GLASS)):
        plate("vision lite", tone, (-.326, 1.574, z), w, h, .015, r=r)
    face("frosted light", "#c5dbda", (-.326, 1.574, .399), [(-.163, -.21), (-.062, -.21), (.16, .208), (.059, .208)])
    for j in range(-3, 4):
        plate("safety wire", "#7c9da2", (-.326 + j * .048, 1.574, .4), .0031, .472 if abs(j) < 3 else .442)
    for j in range(-4, 5):
        plate("safety wire", "#7c9da2", (-.326, 1.574 + j * .048, .4004), .358, .0031)
    plate("escutcheon", "#6d4947", (-.033, 1.076, .394), .112, .287, .021, r=.024)
    plate("lock", "#c9d1cf", (-.033, 1.076, .399), .096, .27, .013, r=.019)
    disk("keyhole", dark, (-.033, 1.01, .401), .026)
    plate("key slot", frost, (-.033, 1.01, .402), .006, .032)
    lathe("handle pivot", STEEL_LIGHT, (-.033, 1.133, .397), (0, 0, 1),
          [(0, .04), (.016, .04), (.018, .021), (.08, .019)])
    lathe("handle", "#c2dadb", (-.033, 1.133, .472), (-1, 0, 0),
          [(-.017, .012), (-.009, .023), (.128, .02), (.139, .013)])
    plate("closer", blue, (-.641, 1.999, .426), .219, .054, .054)
    rod("closer arm", STEEL_LIGHT, (-.566, 2.036, .41), (-.433, 2.075, .505), .009)
    rod("closer arm", STEEL_LIGHT, (-.433, 2.075, .505), (-.262, 2.139, .369), .009)

    # 머리 위의 얇은 차양과 양쪽 지지대.
    for y, w, h, d, tone in ((2.307, 1.277, .049, .403, dark), (2.344, 1.31, .04, .455, blue),
                             (2.362, 1.337, .024, .47, edge), (2.371, 1.304, .009, .457, "#6f919e")):
        plate("door canopy", tone, (-.35, y, .494), w, d, h, "y", .033)
    for x in (-.89, .19):
        rod("canopy brace", blue, (x, 2.174, .325), (x, 2.276, .624), .016)
        plate("bracket", dark, (x, 2.204, .351), .05, .146, .061)
        disk("bracket bolt", edge, (x, 2.155, .354), .009, steps=8)
    for j in range(-5, 6):
        plate("standing seam", "#b4c6c6", (-.35 + .108 * j, 2.379, .491), .013, .408, .009, "y")
    plate("porch lamp", "#ecdcae", (-.35, 2.263, .57), .573, .023, .081)
    plate("lamp rim", "#607982", (-.35, 2.282, .579), .609, .02, .101)


    def bend(name, color, path, radius, ref=(0, 0, 1), steps=10):
        # 같은 평면에서 휘는 관. 굴곡마다 앞뒤 중심선의 평균 방향에 맞춰 단면을 놓는다.
        spine = np.asarray(path)
        points, quads = [], []
        for i, center in enumerate(spine):
            axis = spine[min(len(spine) - 1, i + 1)] - spine[max(0, i - 1)]
            u = np.cross(ref, axis)
            u /= np.linalg.norm(u)
            for j in range(steps):
                a = j * math.tau / steps
                points.append(center + radius * (u * math.cos(a) + np.multiply(ref, math.sin(a))))
                if i:
                    start = (i - 1) * steps
                    k, m = start + j, start + (j + 1) % steps
                    quads.append((k, m, m + steps, k + steps))
        surface(name, color, points, quads, True)

    # 앞쪽 난간은 옥상으로 나가는 통로에서 끝을 말아 발부터 머리까지 시야가 트이도록 한다.
    for z, posts in ((2.22, (-2.69, -1.43, -.28, .55)), (2.22, (2.09, 2.69)),
                     (-2.22, (-2.69, -1.35, 0, 1.35, 2.69))):
        left, right = posts[0], posts[-1]
        path = [(left, .144, z)]
        for center, shift in ((left + .119, math.pi), (right - .119, .5 * math.pi)):
            for j in range(6):
                a = shift - j * math.pi / 10
                path.append((center + .119 * math.cos(a), 1.061 + .119 * math.sin(a), z))
        path.append((right, .144, z))
        bend("safety railing", blue, path, .032)
        for y, r, shade in ((.664, .021, "#6e9299"), (.407, .010, edge)):
            rod("rail", shade, (left, y, z), (right, y, z), r)
        plate("kick board", curb, ((left + right) / 2, .209, z + .014), right - left, .115, .028)
        plate("board cap", edge, ((left + right) / 2, .266, z + .016), right - left, .013, .032)
        for x in posts:
            if left < x < right:
                rod("railing post", blue, (x, .145, z), (x, 1.175, z), .027)
            plate("foot plate", dark, (x, .143, z), .133, .135, .025, "y", .012)
            lathe("post collar", "#80a3a5", (x, .142, z), (0, 1, 0),
                  [(0, .056), (.012, .056), (.04, .039), (.077, .038)], 8)
            rod("post band", edge, (x, .642, z), (x, .691, z), .035)
            if x in (.55, 2.09):
                for y, h, tone in ((.81, .154, gold), (.846, .016, brick), (.921, .012, brick)):
                    rod("reflector", tone, (x, y, z), (x, y + h, z), .033 if tone == gold else .034, 10)
    for i in range(12):
        face("safety stripe", gold, (.666 + i * .113, .1206, 2.011),
             [(-.055, -.047), (.002, -.047), (.055, .047), (-.002, .047)], side="y")

    # 실외기의 방진 받침, 송풍 날개, 동심원 보호망과 측면 방열판.
    for x in (1.296, 2.104):
        for z in (.666, 1.125):
            plate("vibration pad", dark, (x, .193, z), .133, .153, .074, "y", .019)
        plate("runner", "#a8b7b9", (x, .223, .9), .168, .713, .031, "y", .024)
    plate("outdoor unit", "#a3b7b8", (1.7, .937, .9), 1.067, .627, .719, "y", .046)
    plate("housing", "#dae3df", (1.7, .586, 1.228), 1.04, .702, .089, r=.055)
    plate("lid shadow", blue, (1.7, .965, .9), 1.085, .671, .032, "y", .098)
    plate("unit cap", "#dde6df", (1.7, .991, .9), 1.106, .683, .035, "y", .105)
    for x in (1.241, 2.159):
        for z in (.633, 1.167):
            disk("lid screw", blue, (x, .992, z), .013, "y", 8)
    fx, fy = 1.566, .586
    lathe("fan rim", "#a1b6bc", (fx, fy, 1.227), (0, 0, 1),
          [(0, .329), (.019, .328), (.026, .312), (.023, .302), (.004, .293)], 36, False)
    disk("cowl", dark, (fx, fy, 1.231), .301, steps=36)
    for i in range(5):
        points, strips = [], []
        for j in range(7):
            t = j / 6
            a = i * math.tau / 5 + .48 * t
            for b in (a, a + .26 + .57 * math.sin(t * 2.28)):
                points.append((fx + (.051 + .231 * t) * math.cos(b),
                               fy + (.051 + .231 * t) * math.sin(b), 1.235))
            if j:
                strips.append((2 * j - 2, 2 * j, 2 * j + 1, 2 * j - 1))
        surface("fan blade", "#71929c", points, strips)
    for r in (.077, .119, .163, .207, .249, .292):
        ring = [(fx + offset * math.cos(a * math.tau / 36), fy + offset * math.sin(a * math.tau / 36), 1.246)
                for a in range(36) for offset in (r, r + .006)]
        surface("fan guard", "#c5cfcc", ring, [(j, j + 1, (j + 3) % 72, (j + 2) % 72) for j in range(0, 72, 2)])
    for i in range(9):
        t = i * math.tau / 9
        rod("radial guard", "#b8c1bf", (fx, fy, 1.247), (fx + .313 * math.cos(t), fy + .313 * math.sin(t), 1.247), .0045, 5)
    lathe("drive hub", blue, (fx, fy, 1.232), (0, 0, 1), [(0, .069), (.03, .069), (.041, .054)], 20)
    disk("drive cap", edge, (fx, fy, 1.274), .038)
    for x, side in ((1.154, "-x"), (2.246, "x")):
        d = -1 if side == "-x" else 1
        plate("intake", blue, (x, .6, .9), .471, .49, .027, side, .018)
        for j in range(12):
            plate("cooling fin", "#c2d0cc", (x + .009 * d, .39 + j * .039, .9), .468, .019, .013, side)
        plate("service panel", "#d9e0d9", (x, .295, .9), .475, .068, .022, side)
    plate("service seam", edge, (1.949, .586, 1.23), .01, .693)
    plate("utility label", blue, (2.077, .79, 1.23), .184, .072, r=.011)
    for j, color in enumerate((gold, frost, edge)):
        disk("power indicator", color, (2.029 + j * .049, .79, 1.231), .012, steps=8)
    plate("inspection sticker", "#f4f3de", (2.076, .593, 1.23), .161, .194)
    for j in range(6):
        plate("ratings", brick if j == 0 else blue, (2.073, .664 - j * .022, 1.232),
              .128 if j % 3 != 2 else .093, .013 if j == 0 else .006)
    for j in range(4):
        plate("cooling slit", blue, (2.076, .337 + .026 * j, 1.231), .138, .012, r=.005)


    # 연통과 배기통의 빗물 가림 모자. 큰 연통 끝은 기존 경계인 3.25m에 맞춘다.
    for x, z, start, radius, brim, top in ((.55, -1.2, .138, .114, 3.163, 3.25),
                                             (1.6, -1.5, .179, .278, .899, 1.014)):
        w = radius * 2.36
        plate("flashing", curb, (x, start, z), w, w, start - .118, "y", .039)
        axis = (0, 1, 0)
        lathe("vent stack", "#a4b5bd", (x, start, z), axis,
              [(0, 1.08 * radius), (.061, 1.08 * radius), (.101, radius),
               (brim - start - .224, radius), (brim - start - .204, radius * 1.035)], 20)
        for y in (start + .042, brim - .233):
            lathe("duct joint", blue, (x, y, z), axis, [(0, radius * 1.104), (.027, radius * 1.104)], 20, False)
        lathe("vent screen", dark, (x, brim - .216, z), axis, [(0, .876 * radius), (.245, .876 * radius)], 18)
        for j in range(4):
            lathe("weather louvre", "#8ca5b0", (x, brim + j * .051 - .194, z), axis,
                  [(0, 1.149 * radius), (.027, .865 * radius)], 20, False)
        lathe("rain hood", "#cfdbda", (x, brim, z), axis,
              [(0, 1.292 * radius), (.032, 1.292 * radius), (.043, 1.252 * radius),
               (top - brim - .004, .38 * radius), (top - brim, .27 * radius)], 20)
        lathe("hood rim", blue, (x, brim, z), axis, [(0, 1.303 * radius), (.023, 1.303 * radius)], 20, False)
    for y in (.68, 1.654, 2.63):
        plate("pipe clamp", blue, (.534, y, -1.2), .394, .056, .16, "x")
        lathe("steel strap", STEEL_LIGHT, (.55, y, -1.2), (0, 1, 0), [(-.025, .123), (.025, .123)], 16, False)

    # 광각에서 마주 보는 계단실 외벽의 층 표시와 배전반.
    for i, (u, v, w, h) in enumerate(((-.234, 0, .058, .355), (-.154, .148, .185, .059),
                                       (-.154, -.013, .185, .056), (-.063, .071, .053, .153),
                                       (.073, 0, .058, .355), (.164, .148, .191, .059),
                                       (.154, -.013, .168, .056))):
        plate("roof level", blue, (.402 + i * .0003, 2.056 + v, -.39 - u), w, h, side="x")
    face("roof level", blue, (.405, 2.056, -.39),
         [(-.04, -.177), (-.122, -.027), (-.182, -.031), (-.105, -.177)], side="x")
    for j in range(4):
        plate("level bar", brick, (.402, 1.811, -.159 - j * .118), .104, .024, side="x")
    plate("electrical cabinet", "#728e95", (.515, 1.211, -.524), .457, .508, .133, "x", .019)
    plate("cabinet door", "#ccd3c9", (.527, 1.211, -.524), .419, .472, .034, "x", .015)
    plate("panel lock", dark, (.539, 1.203, -.678), .035, .089, .014, "x")
    face("warning sign", gold, (.528, 1.285, -.501), [(-.087, -.061), (.087, -.061), (0, .084)], side="x")
    for j, corners in enumerate((((-.046, -.001), (-.001, .061), (.014, .061), (-.011, -.001)),
                                 ((-.021, -.055), (.002, .012), (.038, .012)))):
        face("voltage", dark, (.529 + .0004 * j, 1.285, -.501), corners[::-1], side="x")
    for i in range(4):
        plate("cabinet vent", blue, (.53, 1.063 + .023 * i, -.516), .203, .009, side="x")
    for j in range(2):
        z = -.463 - j * .111
        rod("conduit", edge, (.459, .147, z), (.459, .97, z), .016)
        for y in (.3, .774):
            plate("clip", blue, (.481, y, z), .087, .027, .081, "x")
    plate("side grille", dark, (.432, 1.151, -.048), .278, .494, .043, "x", .016)
    for j in range(9):
        plate("grille blade", edge, (.457, .954 + .049 * j, -.048), .234, .028, .04, "x")


    # 계단실의 빗물받이와 외벽 고정쇠. 입구 끝은 바닥 쪽으로 틀어 둔다.
    z = -.272
    bend("downpipe", "#8ca6ae", [(-2.454, .195, z), (-2.368, .195, z), (-2.327, .204, z),
                                 (-2.29, .228, z), (-2.272, .269, z), (-2.27, .31, z), (-2.27, 2.666, z)], .046)
    lathe("rain leader", blue, (-2.27, 2.607, z), (0, 1, 0), [(0, .05), (.056, .052), (.115, .088), (.143, .088)])
    plate("rain box", "#afc1c2", (-2.248, 2.798, z), .22, .211, .086, "y", .032)
    disk("rain inlet", blue, (-2.278, 2.799, z), .062, "y")
    lathe("spout", "#aec7c5", (-2.447, .195, z), (-1, 0, 0), [(0, .051), (.047, .051), (.047, .039)], 12, False)
    disk("outlet", dark, (-2.477, .195, z), .04, "-x")
    for y in (.389, .867, 1.928, 2.542):
        rod("band", blue, (-2.27, y, z), (-2.27, y + .035, z), .051, 10)
        plate("clamp", edge, (-2.262, y + .018, z), .15, .028, .076, "-x")
    for x in (-1.767, -.9, -.033):
        plate("roof rib", "#6d9298", (x, 2.803, -.7), .012, 1.977, .005, "y")
    for z in (-1.577, .177):
        plate("drip groove", "#71999a", (-.9, 2.804, z), 2.568, .023, side="y")
    for x in (-2.154, .354):
        for i in range(6):
            disk("coping pin", frost, (x, 2.807, -1.557 + .343 * i), .01, "y", 8)
    plate("rear vent", blue, (-.794, 1.897, -1.735), 1.12, .618, .063, "-z")
    for j in range(10):
        plate("rear louvre", edge, (-.794, 1.641 + .057 * j, -1.768), 1.041, .029, .047, "-z")

    # 학생들이 서는 자리 앞쪽에 공책 종이비행기를 접어 놓고 귀퉁이에 꽃잎을 흩뿌린다.
    for s in (-1, 1):
        def fold(u, v, y):
            return -1.66 + .48 * u + .877 * v * s, y, 1.292 + .877 * u - .48 * v * s
        tip = fold(.143, 0, .12)
        back = fold(-.064, .013, .164)
        tail = fold(-.122, .102, .151)
        spine = fold(-.064, 0, .12)
        corners = (0, 1, 2) if s > 0 else (0, 2, 1)
        surface("paper wing", "#d9e9f3" if s > 0 else "#fef8e7", [tip, tail, back], [corners])
        surface("paper keel", "#b8cdd2", [tip, back, spine], [corners])
        for j in range(4):
            t = .071 + .124 * j
            a = np.array(tail) * (1 - t) + np.array(back) * t + [0, .0007, 0]
            b = a * .68 + np.array(tip) * .32
            c = np.subtract(back, tail) * .019
            strip = [a, a + c, b + c, b]
            surface("notebook rule", "#b5cfdb" if j else "#da8a88", strip, [(0, 1, 2, 3) if s > 0 else (0, 3, 2, 1)])

    for k, (x, z, count) in enumerate(((-2.296, .556, 4), (-1.937, .968, 3), (-1.721, 1.568, 4),
                                         (-.711, 1.659, 6), (1.502, 1.73, 4), (2.503, -.661, 3))):
        for j in range(count):
            a = k + j * 2.4
            c, s = math.cos(a), math.sin(a)
            u, v = x + (.078 + j * .025) * c, z + (.033 + j * .031) * s
            petal = [(u + c * dx - s * dz, .1206 + h, v + c * dz + s * dx) for dx, dz, h in
                     ((-.017, 0, 0), (.003, .012, .003), (.014, .007, .006), (.01, 0, .004),
                      (.015, -.007, .007), (.003, -.012, .004))]
            color = ("#f4b3b0", "#f9dcc8", "#f2c3b6")[j % 3]
            surface("petal", color, petal, [(0, 1, 2, 3), (0, 3, 4, 5)], True)

    return parts
