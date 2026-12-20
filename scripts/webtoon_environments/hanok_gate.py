import math

from .forms import ACCENT_RED, CHARCOAL, WOOD_DARK, box, hex_rgb, triangulate_faces


def scene_hanok_gate():
    """두 사람이 서는 섬돌과 담장 선을 기준으로 한 솟을대문."""
    parts = []
    wood, ember, cedar = "#613940", "#864c43", "#ad7557"
    ink, pine, jade, jade_light = "#374353", "#2b474b", "#426d6a", "#87a99d"
    brass, ochre = "#bd975c", "#e8c780"

    def mesh(name, color, points, indices, smooth=False):
        parts.append(dict(shape="mesh", name=name, color=color, vertices=points,
                          indices=indices, smooth=smooth))

    def strip(name, color, a, b):
        n = len(a)
        faces = [(i, i + 1, i + n + 1, i + n) for i in range(n - 1)]
        mesh(name, color, a + b, triangulate_faces(faces), True)

    def block(name, color, x, y, z, w, h, d):
        # 살대처럼 폭이 좁은 부분은 모따기를 생략한다.
        points = [(x + a * w / 2, y + b * h / 2, z + c * d / 2)
                  for c in (-1, 1) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4),
                 (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5)]
        mesh(name, color, points, triangulate_faces(faces))

    def medallion(name, color, x, y, z, r, n=8, petal=1.0):
        # 막새와 꽃 모양 장석. 볼록한 중심으로 빛을 받는다.
        points = [(x, y, z + math.copysign(r * .21, z))]
        for i in range(n):
            angle = math.copysign(math.tau * i / n, z)
            radius = r * (petal if i % 2 else 1)
            points.append((x + radius * math.cos(angle), y + radius * math.sin(angle), z))
        mesh(name, color, points, [(0, i + 1, (i + 1) % n + 1) for i in range(n)], True)

    def turned(name, x, z, profile, n=12):
        # 항아리와 등롱은 수직 단면을 돌린다. 띠마다 빛을 받는 각도가 다르다.
        def ring(y, radius):
            return [(x + radius * math.cos(i * math.tau / n), y,
                     z - radius * math.sin(i * math.tau / n)) for i in range(n)]
        faces = [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
        low = ring(*profile[0][:2])
        mesh(name, profile[0][2], low, [(0, i + 1, i) for i in range(1, n - 1)])
        for y, r, color in profile[1:]:
            high = ring(y, r)
            mesh(name, color, low + high, triangulate_faces(faces), True)
            low = high
        mesh(name, profile[-1][2], low, [(0, i, i + 1) for i in range(1, n - 1)])

    def tiled_roof(cx, width, depth, eave, pitch, kick, bays, main=False):
        # 처마 끝은 치켜올리고 물매는 용마루에서 아래로 내려갈수록 완만하게 한다.
        def height(u, v):
            return eave + pitch * (1 - v) ** 1.78 + kick * (.40 + .60 * v) * abs(u) ** 3

        def course(u, v, dy=0):
            return (cx + width * u, height(u, v) + dy, depth * v)

        crests = [2 * i / bays - 1 for i in range(bays + 1)]
        rows = (1, .75, .48, .24, 0) if main else (1, .55, 0)
        scale = 1 if main else .72
        for side in (1, -1):
            def path(points):
                return [(x, y, z * side) for x, y, z in points[::side]]

            def hem(v, dy):
                return path([course(u, v, dy=dy) for u in crests])

            # 암키와의 골과 수키와의 등을 한 단면에 묶는다.
            sections = ((0, .064), (.095, .054), (.32, -.007), (.68, -.007), (.905, .054)) if main else (
                (0, .064), (.26, .002), (.74, .002))
            def tiles(v):
                pts = [course(2 * (i + u) / bays - 1, v, dy=h * scale)
                       for i in range(bays) for u, h in sections]
                return path(pts + [course(1, v, dy=.064 * scale)])

            for i, (a, b) in enumerate(zip(rows, rows[1:])):
                strip("glazed roof tiles", ("#515969", "#485367")[i % 2], tiles(a), tiles(b))
            lip = path([course(2 * (i + u) / bays - 1, 1, dy=-.03)
                        for i in range(bays) for u, _ in sections] + [course(1, 1, dy=-.03)])
            strip("tile lip", "#353d4e", lip, tiles(1))
            for u in crests:
                x, y, z = course(u, 1, dy=.021 * scale)
                if not main:
                    medallion("round eaves tile", "#78828a", x, y, side * (z - .001), .046 * scale)
                    continue
                # 지붕 끝 원형 막새는 마름모 문양과 바깥 테두리가 맞물리는 한 조각이다.
                rim = [(x + r * math.cos(side * math.tau * i / n),
                        y + r * math.sin(side * math.tau * i / n), side * (z + dz))
                       for n, r, dz in ((8, .046, -.001), (4, .029, .009)) for i in range(n)]
                faces = []
                for i in range(4):
                    a, b, c = i * 2, i * 2 + 1, (i * 2 + 2) % 8
                    p, q = 8 + i, 8 + (i + 1) % 4
                    faces.extend(((a, b, p), (b, q, p), (b, c, q)))
                mesh("round eaves tile", "#78828a", rim, faces, True)
                medallion("tile seal", "#434e5b", x, y, side * (z + .009), .029, 4)

            strip("painted eave", pine, hem(.968, -.14 * scale), hem(1, -.029))
            strip("eave line", jade_light, hem(.982, -.12 * scale), hem(.989, -.095 * scale))
            strip("soffit", "#553a35", path([(cx + width * u, height(u, 1) - .14 * scale, 0)
                                                for u in crests]), hem(.968, -.14 * scale))
            for end in (-1, 1):
                def gable_edge(h, flat=False):
                    return [(cx + end * width, (height(end, 1) if flat else height(end, v)) + h,
                             v * depth * side) for v in rows[::side * end]]
                strip("gable", "#d2ae89", gable_edge(-.14 * scale, True), gable_edge(-.055))
                strip("gable board", wood, gable_edge(-.055), gable_edge(.064 * scale))

        # 마루 양끝을 들어 올리되 가장 높은 점은 기존 대문과 같은 3.68m이다.
        radius = .105 if main else .072
        def ridge(angle):
            return [(cx + width * u, height(u, 0) + radius * math.sin(angle),
                     radius * math.cos(angle)) for u in crests]
        for side in (-1, 1):
            lip = [(cx + width * u, height(u, radius / depth) - .025, side * radius) for u in crests]
            strip("ridge skirt", "#323849", lip[::side], ridge(0 if side == 1 else math.pi)[::side])
        for i in range(6):
            strip("ridge cap", "#38404d" if i in (0, 5) else "#4f5665",
                  ridge(math.pi * i / 6), ridge(math.pi * (i + 1) / 6))
        for end in (-1, 1):
            # 박공의 경사진 끝과 둥근 용마루 사이를 마구리 기와로 막는다.
            x = cx + end * (width + .002)
            pts = [(x, height(end, 0) + radius * math.sin(math.pi * i / 6),
                    end * radius * math.cos(math.pi * i / 6)) for i in range(7)]
            pts += [(x, height(end, radius / depth) - .025, end * radius * s) for s in (-1, 1)]
            mesh("ridge end", "#2e3748", pts, [(0, i + 1, i) for i in range(1, 8)])

    tiled_roof(0, 2.11, .75 - .009 - .029 * .21, 2.784, .671, .30, 22, True)
    wing_start = len(parts)
    for side in (-1, 1):
        tiled_roof(side * 2.54, 1.11 - .046 * .72, .295, 1.69, .312, .062, 10)

    # 담장 끝의 낮은 처마는 기둥 앞에서 마주 보는 배우의 어깨보다 뒤에 걸친다.
    for piece in parts[wing_start:]:
        piece["c"] = (0, 0, -.106)

    # 치켜든 처마와 도리 사이 마구리, 서까래 끝.
    for side in (-1, 1):
        for i in range(-8, 9):
            x = .226 * i
            y = 2.644 + .30 * abs(x / 2.11) ** 3
            block("rafter", "#6c433c", x, y, side * .391, .083, .095, .496)
            medallion("rafter end", "#b7845d", x, y, side * .64, .04)
        for x in (-1.745, 1.745):
            block("purlin support", ember, x, 2.732, side * .086, .123, .205, .165)
    # 박공의 들보와 대공은 옆모습에서도 지붕의 물매를 따라간다.
    for end in (-1, 1):
        x = end * 2.11
        block("gable tie", wood, x, 2.988, 0, .048, .111, 1.452)
        block("king post", "#894535", x, 3.265, 0, .043, .547, .092)
        block("gable trim", "#d0a066", x, 3.019, 0, .056, .016, 1.42)
        for sign in (-1, 1):
            block("strut", "#925640", x, 3.141, sign * .221, .036, .229, .034)

    # 섬돌 윗면의 줄눈도 높이 0.18m로 잇는다. 중앙에 선 인물이 틈에 빠지지 않는다.
    cross_section = ((0, -.7), (.157, -.7), (.18, -.677), (.18, .677), (.157, .7), (0, .7))
    joins = [(i, (i + 1) % 6, (i + 1) % 6 + 6, i + 6) for i in range(6)]
    for i in range(15):
        a = -2.7 + ((i + 1) // 2) * .675 - (i % 2) * .008
        b = a + (.008 if i % 2 else .667)
        if i == 14:
            b = 2.7
        color = "#806f6a" if i % 2 else ("#ad9e90", "#ab9e95", "#b3a495")[(i // 2) % 3]
        points = [(x, y, z) for x in (a, b) for y, z in cross_section]
        faces = list(joins)
        if i == 0:
            faces.append((5, 4, 3, 2, 1, 0))
        if i == 14:
            faces.append((6, 7, 8, 9, 10, 11))
        mesh("stone threshold", color, points, triangulate_faces(faces))
    for i in range(5):
        parts.append(box((i - 2) * .644, .046, .853, .635, .092, .319, "#9a8980",
                         name="stone step"))

    # 회벽 아래 거친 돌의 줄눈은 단마다 엇갈리게 놓는다.
    stone = ("#8d807d", "#a39688", "#978b83", "#aea092", "#887f7c")
    for side in (-1, 1):
        x = side * 2.51
        block("plaster wall", "#d5c8b9", x, .835, 0, 2.1, 1.67, .225)
        block("wall plinth", "#645b59", x, .36, 0, 2.14, .72, .254)
        for row, ends in enumerate(((1.447, 1.891, 2.226, 2.737, 3.161, 3.57),
                                    (1.447, 1.702, 2.126, 2.553, 2.938, 3.373, 3.57),
                                    (1.447, 1.826, 2.326, 2.719, 3.116, 3.57))):
            for i, (a, b) in enumerate(zip(ends, ends[1:])):
                color = stone[(i * 3 + row + side) % len(stone)]
                block("coursed stone", color, side * (a + b) / 2, .318 + row * .162, 0,
                      b - a - .01, .15, .288 + .009 * ((i + row) % 3))
        block("plinth cap", "#b7a08a", x, .75, 0, 2.16, .06, .338)
        block("wall coping", wood, x, 1.55, 0, 2.18, .084, .287)
        block("wall cap", cedar, x, 1.604, 0, 2.18, .052, .325)
        for i in range(7):
            block("hanging corbel", "#845742", side * (1.69 + i * .287), 1.485, 0, .061, .078, .266)

    for side in (-1, 1):
        x = side * 1.35
        parts.append(box(x, 1.476, -.028, .284, 2.396, .281, wood, name="cedar column"))
        parts.append(box(x, .276, 0, .36, .21, .333, "#8c817b", name="column base"))
        block("stone plinth", "#b39e91", x, .409, 0, .334, .06, .322)
        block("column shoe", CHARCOAL, x, .463, 0, .3, .06, .301)
        block("arrises", ember, x, 1.474, .113, .227, 1.961, .008)
        for key in (-1, 1):
            block("pillar reveal", "#a8694c", x + key * .119, 1.461, .116, .013, 1.934, .008)

    # 문짝은 한 장의 어두운 속판과 결이 다른 판재로 짠다.
    door_start = len(parts)
    block("door core", "#381e24", 0, 1.165, 0, 2.448, 2.046, .068)
    plank = ("#7e5146", "#915f4d", "#81584c", "#906353", "#85574b", "#815144")
    for i in range(12):
        x = (i - 5.5) * .196
        color = plank[(i + i // 6 * 3) % len(plank)]
        block("pine board", color, x, 1.171, 0, .189, 2.01, .101)
        # 짙고 옅은 결을 번갈아 놓고, 옹이가 있는 부분은 잔물결처럼 휘게 한다.
        for k in range(3):
            start = .21 + ((i * 13 + k * 17) % 11) * .075
            length = 1.17 - ((17 * i + 3 * k) % 7) * .072
            mid = x + (k - 1) * .052 + .012 * math.cos(3 * i + k)
            a, b = [], []
            for j in range(6):
                shift = .009 * math.cos(i + j * 1.4 + 4 * k) + .012 * math.sin(j * .74 + i)
                w = .001 + .004 * math.sin(math.pi * j / 5)
                y = start + length * j / 5
                a.append((mid + shift + w, y, .052))
                b.append((mid + shift - w, y, .052))
            tint = 1.103 if k == 1 else .896
            grain = "#" + "".join(f"{int(255 * channel * tint):02x}" for channel in hex_rgb(color))
            strip("grain", grain, a, b)
    for side in (-1, 1):
        block("meeting stile", wood, side * .04, 1.154, 0, .071, 2.014, .129)
        block("bead", "#b88154", side * .059, 1.154, .066, .011, 2.014, .009)
        block("hinge stile", "#67413b", side * 1.143, 1.17, 0, .121, 2.02, .13)
        for h in (.36, 1.141, 2.02):
            parts.append(box(.604 * side, h, 0, 1.197, .116, .168, "#653c36", name="door rail"))
            block("rail bead", cedar, .604 * side, h + .032, .085, 1.17, .012, .008)
            block("hinge", ink, .984 * side, h, .088, .424, .082, .02)
            medallion("hinge leaf", ink, .76 * side, h, .091, .067, 12, .70)
            for u in (.762, .977, 1.149):
                medallion("hinge stud", brass, u * side, h, .106, .017, 8)
            for u in (.107, .39, .623):
                medallion("nail", "#3a2928", u * side, h, .087, .018, 8)

        # 국화 배목의 중심에 원형 문고리를 걸어 근접 구도에서도 고리 사이가 뚫려 보인다.
        x = side * .158
        medallion("chrysanthemum plate", ink, x, 1.148, .09, .113, 24, .81)
        medallion("boss", brass, x, 1.148, .115, .069, 16, .75)
        medallion("escutcheon", CHARCOAL, x, 1.148, .127, .037, 8)
        tube, faces = [], []
        n, m = 18, 5
        for i in range(n):
            for j in range(m):
                angle, t = math.tau * i / n, math.tau * j / m
                r = .072 + .011 * math.cos(t)
                tube.append((x + r * math.cos(angle), 1.081 + r * math.sin(angle),
                             .135 + .012 * math.sin(t)))
                a, b, j1 = i * m, ((i + 1) % n) * m, (j + 1) % m
                faces.append((a + j, b + j, b + j1, a + j1))
        mesh("door knocker", CHARCOAL, tube, triangulate_faces(faces), True)

    # 문짝을 안쪽에 걸어 배우의 손과 문고리 사이를 띄운다.
    for piece in parts[door_start:]:
        u, v, w = piece.get("c", (0, 0, 0))
        piece["c"] = (u, v, w - .154)

    # 살창, 기둥 머리의 익공, 처마 아래 채색 띠.
    block("transom frame", wood, 0, 2.297, -.082, 2.423, .326, .132)
    block("window paper", "#f6d4a1", 0, 2.295, -.082, 2.338, .203, .139)
    for i in range(19):
        block("window grille", "#7a4a3d", (i - 9) * .125, 2.295, -.082, .024, .216, .176)
    for sign in (-1, 1):
        block("lattice rail", "#935d49", 0, 2.294 + sign * .05, -.082, 2.354, .018, .181)
        block("grille trim", cedar, 0, 2.294 + sign * .12, -.082, 2.396, .021, .19)
    block("tie beam", wood, 0, 2.571, 0, 3.78, .255, .335)
    for h, z, w, t, color in ((2.477, .346, 3.66, .041, cedar), (2.561, .349, 3.762, .123, jade),
                               (2.568, .354, 3.75, .068, pine), (2.578, .36, 3.74, .015, brass),
                               (2.629, .413, 3.82, .041, WOOD_DARK)):
        block("dancheong", color, 0, h, 0, w, t, z)
    for side in (-1, 1):
        for h, w, d, color in ((2.328, .34, .379, pine), (2.399, .452, .413, ember),
                                (2.466, .535, .546, jade), (2.535, .335, .85, wood),
                                (2.596, .689, .462, jade_light), (2.658, .228, 1.2, pine)):
            block("bracket", color, 1.35 * side, h, 0, w, .071, d)
        for facing in (-1, 1):
            medallion("lotus", "#bb5741", 1.35 * side, 2.544, .428 * facing, .067, 16, .63)
            medallion("lotus seed", ochre, 1.35 * side, 2.544, .443 * facing, .025, 8)
    for i in range(-4, 5):
        x = i * .249
        medallion("painted plum", jade_light, x, 2.563, .181, .051, 10, .57)
        medallion("plum seed", brass, x, 2.563, .192, .016, 6)

    for side in (-1, 1):
        x, z = side * 1.765, .422
        block("lantern bracket", wood, x, 2.495, .30, .066, .068, .398)
        block("lantern cord", ink, x, 2.411, z, .016, .124, .016)
        # 붉은 비단 중앙의 밝은 띠와 푸른 아래단, 매듭과 술을 분리한다.
        turned("silk lantern", x, z, ((1.988, .055, ink), (2.01, .085, ink), (2.024, .094, ochre),
                                      (2.067, .121, "#364b70"), (2.129, .142, "#4c6284"),
                                      (2.201, .142, "#fcbd72"), (2.268, .126, "#e9664d"),
                                      (2.315, .096, ACCENT_RED), (2.332, .087, brass),
                                      (2.365, .073, ink)))
        for k in (-1, 1):
            profile = ((2.024, .094), (2.067, .121), (2.129, .142), (2.201, .142),
                       (2.268, .126), (2.315, .096))
            strip("lantern rib", "#9c4938",
                  [(x + k * r * .5 + .004, y, z + r * .87 + .003) for y, r in profile],
                  [(x + k * r * .5 - .004, y, z + r * .87 + .003) for y, r in profile])
        turned("silk tassel", x, z, ((1.758, .028, ember), (1.889, .016, ACCENT_RED),
                                      (1.924, .026, brass), (1.946, .016, ochre),
                                      (1.987, .009, wood), (2.002, .011, wood)), 7)

        for cx, cz, h, radius in ((3.35, .675, .71, .238), (2.93, .85, .534, .20)):
            glaze = "#6b423a" if cx > 3 else "#80503f"
            rim = "#452e30"
            profile = ((0, .66, rim), (.073, .72, rim), (.366, .975, "#5c3833"),
                       (.566, 1, glaze), (.598, 1, "#a56b4d"), (.732, .914, glaze),
                       (.823, .69, glaze), (.846, .74, rim), (.877, .87, "#af7858"),
                       (.911, .84, rim), (.971, .445, "#744c42"), (.985, .403, rim))
            turned("onggi", cx * side, cz, [(y * h, r * radius, c) for y, r, c in profile])

    def stem_line(name, points, size):
        verts = [(x + size * math.cos(a), y, z - size * math.sin(a)) for x, y, z in points
                 for a in (0, math.tau / 3, 2 * math.tau / 3)]
        quads = []
        for i in range(len(points) - 1):
            for j in range(3):
                a, b = 3 * i + j, 3 * i + (j + 1) % 3
                quads.append((a, b, b + 3, a + 3))
        mesh(name, "#5d673c", verts, triangulate_faces(quads))

    def blossom(x, y, z, radius, tilt, color):
        # 다섯 갈래의 꽃잎 끝이 앞뒤로 휘어지고, 송이마다 다른 쪽을 향한다.
        petals = [(x, y, z)]
        for i in range(20):
            angle = tilt + math.tau * i / 20
            r = radius * (.57, .92, 1.05, .92)[i % 4] * (1 + .12 * math.sin(i * .79))
            dx, dy = r * math.cos(angle), r * math.sin(angle)
            dz = (.64 * math.sin(tilt + x) * dx + .34 * math.cos(tilt) * dy
                  + (.17, .33, .46, .24)[i % 4] * r)
            petals.append((x + dx, y + dy, z + dz))
        mesh("azalea", color, petals, [(0, i + 1, (i + 1) % 20 + 1) for i in range(20)])
        medallion("pollen", "#f1bd58", x, y, z + .011, radius * .24, 5)

    # 석조 화단의 키 큰 가지와 낮은 잎이 겹치도록 배치한다. 좌우의 꽃송이 위치는 엇갈린다.
    foliage = ("#4c7252", "#6d8a4b", "#2e634b", "#81965a", "#638053", "#7f995c")
    flowers = ("#f4939e", "#e16574", "#ffd7be", "#d26178")
    for side in (-1, 1):
        cx = 2.196 if side < 0 else 2.318
        block("flower bed", "#807270", side * cx, .265, .418, .718, .17, .344)
        block("stone rim", "#b0a192", side * cx, .349, .418, .773, .061, .4)
        block("loam", "#443734", side * cx, .38, .418, .713, .018, .348)
        for j, (lean, h) in enumerate(((-.412, .633), (-.265, .819), (.046, .744),
                                      (.158, .451), (.355, .585), (-.107, .473))):
            if side > 0 and lean < 0:
                lean *= .73
            base = cx + lean * .49
            height = h * (1 + side * .143 * math.sin(j + .75))
            depth = .265 + (j * 5 % 7) * .039
            def branch(t):
                dx = (lean * .51 + .053 * math.sin(t * 5.2 + j)) * t
                return (side * (base + dx), .387 + height * t, depth + .07 * t)
            stem_line("twig", [branch(i / 4) for i in range(5)], .011)
            for i in range(10):
                x, y, z = branch(.085 + .09 * i)
                angle = .78 + .55 * math.sin(i * 6.8 + j) - .84 * (1 - i / 9)
                size = (.224 - i * .011) * (1 + .19 * math.cos(i * j + i))
                dx = (-1) ** i * size * math.cos(angle)
                if side > 0:
                    dx = max(1.972 - x, dx)
                dy = size * math.sin(angle)
                dz = .07 * math.cos(i * 3.67 + j)
                # 잎맥이 가운데에서 접혀 같은 가지에서도 빛의 방향이 다르게 보인다.
                mid = (x + dx * .55, y + dy * .55 + .02, z + dz * .55)
                leaf = [(x, y, z), (mid[0] + dy * .24, mid[1] - dx * .24, mid[2]),
                        (x + dx, y + dy, z + dz), (mid[0] - dy * .24, mid[1] + dx * .24, mid[2]),
                        (mid[0], mid[1], mid[2] + .028)]
                mesh("azalea leaf", foliage[(i + 3 * j) % 6], leaf,
                     [(4, 0, 1), (4, 1, 2), (4, 2, 3), (4, 3, 0)])
            if j != 3:
                for k, t in enumerate((1, .865, .759)):
                    x, y, z = branch(t)
                    # 작은 꽃은 옆가지 끝에 붙여 측면에서도 허공에 뜨지 않게 한다.
                    shift = (0, .056, -.047)[k]
                    bud = (x + shift, y + .037, z + .04)
                    stem_line("pedicel", [(x, y, z), bud], .006)
                    blossom(*bud, (.083, .057, .052)[k], j + k * 1.2, flowers[(j + k) % 4])
    return parts
