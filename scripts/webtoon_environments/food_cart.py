import math

import numpy as np

from .forms import STEEL, STEEL_LIGHT, WOOD, WOOD_DARK


def scene_food_cart():
    """낮은 손수레와 접이식 차양. 앞줄과 오른쪽 뒤 통로는 인물 동선으로 비운다."""
    parts = []
    iron, jade, mint = "#303342", "#265459", "#4e9088"
    coffee, cherry, orange = "#673833", "#a62e31", "#ef633e"
    golden, sand, cream = "#ffb554", "#ffcf87", "#fff1cd"

    def mesh(color, vertices, faces, smooth=False):
        parts.append({"shape": "mesh", "name": label, "color": color, "vertices": vertices,
                      "indices": faces, "smooth": smooth})

    def panel(color, points):
        mesh(color, points, [(0, i, i + 1) for i in range(1, len(points) - 1)])

    def band(color, rows, smooth=False):
        n = len(rows[0])
        faces = []
        for i in range(len(rows) - 1):
            for j in range(n - 1):
                k = i * n + j
                faces.extend([(k, k + 1, k + n), (k + 1, k + n + 1, k + n)])
        mesh(color, [p for row in rows for p in row], faces, smooth)

    def block(color, x, y, z, w, h, d):
        vertices = [(x + a * w / 2, y + b * h / 2, z + c * d / 2)
                    for c in (-1, 1) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        quads = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 4, 7, 3),
                 (1, 2, 6, 5), (3, 7, 6, 2), (0, 1, 5, 4)]
        mesh(color, vertices, [(a, i, j) for a, b, c, last in quads for i, j in ((b, c), (c, last))])

    # 회전 단면의 축을 따라 그릇·손잡이·수레바퀴의 둥근 턱까지 한 번에 만든다.
    def turn(color, origin, profile, n=10, axis=(0, 1, 0), caps=False):
        up = np.array(axis, dtype=float)
        up /= np.linalg.norm(up)
        u = np.cross(up, (0, 0, 1) if abs(up[2]) < .9 else (1, 0, 0))
        u /= np.linalg.norm(u)
        angle = np.arange(n)[:, None] * (2 * math.pi / n)
        radial = np.cos(angle) * u + np.sin(angle) * np.cross(up, u)
        rings = [origin + h * up + r * radial for h, r in profile]
        faces = []
        for k in range(len(rings) - 1):
            for i in range(n):
                a, b = k * n + i, k * n + (i + 1) % n
                faces.extend([(a, b, a + n), (b, b + n, a + n)])
        mesh(color, np.concatenate(rings), faces, True)
        if caps:
            panel(color, rings[0][::-1])
            panel(color, rings[-1])

    def rod(color, a, b, r, n=6, caps=False):
        axis = np.subtract(b, a)
        turn(color, a, [(0, r), (np.linalg.norm(axis), r)], n, axis, caps)

    def wire(color, path, r, n=6, caps=True):
        for a, b in zip(path, path[1:]):
            rod(color, a, b, r, n, caps)

    label = "alley ground patch"
    block("#988b90", 0, .029, 0, 3, .058, 2.2)
    for j in range(5):
        for i in range(6):
            x, z = (i - 2.5) * .5, (j - 2) * .44
            color = ("#bfb2af", "#bcadad", "#c6bab4")[(2 * j + i + i // 2) % 3]
            block(color, x, .059, z, .495, .002, .435)

    label = "cart body"
    block(iron, 0, .33, -.055, 2.06, .095, .62)
    block(jade, 0, .625, -.055, 2.13, .49, .661)
    block(mint, 0, .405, -.055, 2.17, .058, .684)
    block("#dc9356", 0, .846, -.055, 2.2, .039, .698)
    for side in (-1, 1):
        for j in range(9):
            block(("#317073", "#35696e")[j % 2], (j - 4) * .226, .63, -.055 + side * .336,
                  .22, .366, .014)
        for x in (-1.033, 0, 1.033):
            block(mint, x, .619, -.055 + side * .346, .043, .423, .031)
        block(iron, side * 1.076, .642, -.062, .03, .274, .501)
        block("#508081", side * 1.095, .642, -.062, .018, .242, .472)
        for j in range(3):
            block(jade, side * 1.106, .56 + .052 * j, -.062, .013, .025, .348)
        wire(STEEL_LIGHT, [(side * 1.064, .803, -.23), (side * 1.167, .803, -.209),
                           (side * 1.167, .803, .094), (side * 1.064, .803, .116)], .017)
    # 조리하는 쪽에는 양쪽으로 미는 수납 문과 손잡이를 둔다.
    for side in (-1, 1):
        block("#35696e", side * .517, .624, -.416, .944, .346, .023)
        x = side * .113
        wire(STEEL_LIGHT, [(x, .571, -.424), (x, .571, -.468),
                           (x, .703, -.468), (x, .703, -.424)], .011)
        for j in range(5):
            block(jade, side * (.651 + .058 * j), .626, -.431, .019, .088, .007)

    label = "cart wheels"
    for x in (-.805, .805):
        for side in (-1, 1):
            origin, axis = (x, .261, -.055 + side * .258), (0, 0, side)
            turn(iron, origin, [(0, .181), (.016, .201), (.067, .201), (.079, .18)], 16, axis, True)
            turn(STEEL_LIGHT, origin, [(.0795, .152), (.09, .139), (.084, .114)], 12, axis)
            panel("#515666", [(x + .117 * math.cos(i * math.pi / 8), .261 + .117 * math.sin(i * math.pi / 8),
                               origin[2] + .085 * side) for i in range(16)][::side])
            for spoke in range(4):
                d = math.pi * spoke / 4
                v = np.array([math.cos(d), math.sin(d), 0]) * .12
                center = np.array(origin) + .091 * np.array(axis)
                rod(STEEL_LIGHT, center + v, center - v, .007, 4)
            turn("#e79f56", origin, [(.086, .049), (.114, .043)], 8, axis, True)

    label = "cooking counter"
    block(iron, 0, .884, -.052, 2.268, .056, .765)
    block("#c2cacf", 0, .924, -.052, 2.289, .032, .783)
    block(STEEL_LIGHT, 0, .902, .336, 2.278, .018, .012)
    for x in (-1.052, 1.052):
        for z in (-.394, .218):
            rod(STEEL, (x, .94, z), (x, 2.33, z), .023, 8)
            rod(STEEL_LIGHT, (x, .94, z), (x, 1.036, z), .034, 8, True)
        for y in (1.13, 2.23):
            rod(iron, (x, y, -.413), (x, y, .24), .022)
        for z, s in [(-.394, 1), (.218, -1)]:
            rod(STEEL, (x, 2.01, z), (x, 2.27, z + .281 * s), .017)
    for z in (-.394, .218):
        block(iron, 0, 2.292, z, 2.66, .051, .044)
    label = "red canopy"
    # 마루에서 재봉선까지 처지는 천과 둥근 금색 단. 바깥과 안쪽 면을 구분한다.
    for i in range(10):
        x0 = -1.43 + i * .286
        shade = (cherry, orange, "#ef5434", "#d43e30", "#fa7743")[min(i, 9 - i)]

        def tarp(t, v, inside=False):
            crown = math.sin(math.pi * v)
            y = 2.383 + .284 * (1 - abs(t)) - .032 * math.sin(math.pi * abs(t))
            return x0 + .286 * v, y + .019 * crown - .014 * inside, -.025 + .749 * t

        sections = [1, .57, .14, 0, -.14, -.57, -1]
        band(shade, [[tarp(t, v) for v in [0, .5, 1]] for t in sections])
        band("#ae3c2b", [[tarp(t, v, True) for v in [0, .5, 1]] for t in sections[::-1]])
        for side in (-1, 1):
            edge, stripe, top = [], [], []
            for j in range(7):
                u = .5 + side * (j / 6 - .5)
                x, y, z = tarp(side, u)
                drop = math.sin(math.pi * u)
                edge.append((x, 2.219 - .061 * drop, z + side * .015 * drop))
                stripe.append((x, 2.244 - .061 * drop, z + side * .015 * drop))
                top.append((x, y, z))
            band(sand, [edge, stripe])
            band(shade, [stripe, top])
            band(cherry, [top, edge])
        if i in (0, 9):
            side = 1 if i else -1
            # 겉감과 안감은 각자의 지붕 이음선에서 시작해 같은 금색 단의 양쪽에 물린다.
            for inside, tint in ((False, "#d54e35"), (True, cherry)):
                hem = side * (1.427 if inside else 1.43)
                vertices = [(hem, 2.216, -.774), (hem, 2.216, .724)]
                vertices += [tarp(t, int(i > 0), inside) for t in sections]
                panel(tint, vertices if (side < 0) != inside else vertices[::-1])
            block(sand, side * 1.431, 2.226, -.025, .009, .021, 1.498)
    rod(orange, (-1.438, 2.676, -.025), (1.438, 2.676, -.025), .019, 8, True)

    label = "enamel signs"

    def mark(x, y, z, scale, ink, side=1):
        def paint(points, color=ink):
            panel(color, [(x + a * scale, y + b * scale, z) for a, b in points[::side]])

        paint([(-.23, -.58), (.23, -.58), (.49, -.43), (.639, -.17), (-.639, -.17), (-.49, -.43)])
        paint([(-.72, -.12), (.72, -.12), (.72, -.036), (-.72, -.036)])
        paint([(-.265, -.7), (.265, -.7), (.23, -.625), (-.23, -.625)])
        for u in (-.279, 0, .279):
            rows = []
            for j in range(8):
                v = j / 7
                a = u + .061 * math.sin(2 * math.pi * v)
                width = .05 * math.sin(.18 + 2.79 * v)
                rows.append([(x + (a + d) * scale, y + (.056 + (.64 - abs(u) * .4) * v) * scale, z)
                             for d in (-side * width, side * width)])
            band(ink, rows)

    # 양철 원형 표지와 수레 앞면에 같은 김 나는 국그릇을 달았다.
    for x, y, z, r in ((1.423, 3.073, -.916, .187), (0, .632, .305, .221)):
        if y > 2:
            # 두 지지대가 공유하는 가로대는 한 번만 만든다.
            rod(iron, (1.129, 2.284, -.394), (x + .067, 2.284, -.394), .017, caps=True)
            for dx in (-.067, .067):
                wire(iron, [(x + dx, 2.284, -.394), (x + dx, 2.284, z), (x + dx, 2.957, z)], .017)
                rod(STEEL, (x + dx, 2.325, -.562), (x + dx, 2.555, z), .012)
        turn(iron, (x, y, z), [(-.043, r * .95), (-.027, r), (.026, r), (.039, r * .95)], 24, (0, 0, 1), True)
        for radius, front, tint in ((.897, .042, golden), (.787, .044, cream)):
            panel(tint, [(x + radius * r * math.cos(i * math.pi / 12),
                          y + radius * r * math.sin(i * math.pi / 12), z + front) for i in range(24)])
        mark(x, y, z + .047, r, cherry)
        if y > 2:
            panel(sand, [(x + .88 * r * math.cos(i * math.pi / 12),
                          y - .88 * r * math.sin(i * math.pi / 12), z - .045) for i in range(24)])
            mark(x, y, z - .049, r, cherry, -1)

    # 글꼴 파일 대신 가로·세로 획과 빗금으로 간판의 '분식' 두 글자를 새긴다.
    for dx in (-.43, .43):
        block(iron, dx, 2.314, .713, .036, .171, .122)
    for w, h, z, tint in ((.592, .191, .766, iron), (.58, .178, .773, sand), (.569, .163, .779, jade)):
        block(tint, 0, 2.387, z, 2 * w, 2 * h, .011)
    for x in (-.42, .42):
        for dy in [-.049, 0, .049]:
            block(sand, x, 2.387 + dy, .788, .19 - abs(dy), .016, .005)
    def letter(xs, ys, rows):
        # 간판 중심 기준 mm 단위. 맞닿은 획은 앞뒷면을 잇고 글자 외곽에만 옆면을 세운다.
        vertices = [(x / 1000, 2.387 + y / 1000, z)
                    for z in (.7855, .7925) for y in ys for x in xs]
        width = len(xs)
        layer = width * len(ys)
        cells = {(i, j) for j, row in enumerate(rows) for i, fill in enumerate(row) if fill == "#"}
        faces = []
        for i, j in sorted(cells):
            a = j * width + i
            b, c, d = a + 1, a + width + 1, a + width
            faces.extend([(a, d, c), (a, c, b), (a + layer, b + layer, c + layer),
                          (a + layer, c + layer, d + layer)])
            for u, v, neighbor in ((a, b, (i, j - 1)), (b, c, (i + 1, j)),
                                   (c, d, (i, j + 1)), (d, a, (i - 1, j))):
                if neighbor not in cells:
                    faces.extend([(u, v, v + layer), (u, v + layer, u + layer)])
        mesh(cream, vertices, faces)

    letter((-259, -231, -97, -69), (15, 43, 79, 107, 142), ("###", "#.#", "###", "#.#"))
    letter((-284, -171, -143, -44), (-86, -36, -8), (".#.", "###"))
    letter((-256, -228, -60), (-135, -107, -51), ("##", "#."))
    letter((221, 249), (-24, 139), ("#",))
    letter((47, 221, 249), (-136, -70, -42), (".#", "##"))
    # ㅅ의 안쪽 교점을 기준으로 두 빗금을 하나의 면으로 잇는다.
    panel(cream, [(x, y, .794) for x, y in [
        (.106, 2.391 + .121 * .055 / .068), (.161, 2.391), (.201, 2.391),
        (.119, 2.512), (.093, 2.512), (.011, 2.391), (.051, 2.391),
    ]])
    label = "tied curtains"
    # 드리운 천은 매듭에서 폭을 좁히고 끝단은 다시 펴 준다.
    for side in (-1, 1):
        cloth = []
        for y, mid, width, depth in [
            (1.018, 1.082, .242, .022), (1.235, 1.084, .212, .024),
            (1.452, 1.116, .114, .013), (1.515, 1.111, .11, .012),
            (1.683, 1.087, .215, .023), (1.94, 1.014, .356, .031),
            (2.173, .945, .497, .043), (2.353, .912, .554, .034),
        ]:
            row = []
            for j in range(14):
                u = .5 + side * (j / 13 - .5)
                fold = math.cos(math.pi * (u * 7.8 + .24 * y))
                row.append((side * (mid + width * (u - .5)), y + (.011 if y < 1.2 else .0017) * fold,
                            .233 + depth * fold + .038 * math.sin(u * math.pi)))
            cloth.append(row)
        band("#e65136", cloth, True)
        band(cherry, [[(x, y, z - .005) for x, y, z in row[::-1]] for row in cloth], True)
        band(sand, [[(x, y, z + .002) for x, y, z in (row[:2] if side > 0 else row[-2:])] for row in cloth])
        band(sand, [[(x, y + dy, z + .004) for x, y, z in cloth[0]] for dy in (.021, .041)])
        x = side * 1.114
        turn(golden, (x, 1.437, .252), [(0, .071), (.061, .07)], 12)
        for dx in (-.025, .021):
            wire(sand, [(x, 1.479, .314), (x + dx, 1.455, .335),
                        (x + 2 * dx, 1.35 - dx, .317)], .011)
        # 옆천은 뒤 기둥에 묶어 손님 쪽을 연다.
        drape = []
        for y, extent in [(1.031, .461), (1.491, .216), (1.927, .474), (2.352, .746)]:
            drape.append([(side * (1.082 + .026 * math.cos(j * math.pi * .54)), y,
                           -.416 + extent * (j / 9 if side < 0 else 1 - j / 9)) for j in range(10)])
        band("#f37145", drape, True)
        band("#b94330", [[(x - side * .005, y, z) for x, y, z in row[::-1]] for row in drape], True)
        block(sand, side * 1.082, 1.493, -.309, .066, .047, .238)

    label = "hanging lamp"

    def cable(t):
        return 1.058 * t, 2.269 - .105 * (1 - t * t), .221 + .019 * (1 - t * t)

    wire(iron, [cable(j / 8) for j in range(-8, 9)], .006, 5, False)
    for i, t in enumerate([-.652, -.335, -.06, .242, .635]):
        x, y, z = cable(t)
        drop = (.08, .06, .042, .069, .081)[i]
        rod(iron, (x, y, z), (x, y - drop, z), .006, 5)
        rod("#794238", (x, y - drop, z), (x, y - drop - .039, z), .024, 8, True)
        turn("#fff5c3" if i % 2 else "#ffdc89", (x, y - drop - .034, z),
             [(0, .017), (.025, .02), (.049, .041), (.082, .04), (.107, .015)], 8, (0, -1, 0), True)
    label = "fish cake skewers"

    def hotplate(x, z, w, d, h, broth):
        block("#77868c", x, .94 + h / 2, z, w, h, d)
        block(iron, x, .956, z, w + .012, .021, d + .012)
        block(broth, x, .939 + h, z, w - .012, .008, d - .012)
        for side in (-1, 1):
            block("#dce4df", x + side * w / 2, .943 + h, z, .015, .028, d)
            block("#dce4df", x, .943 + h, z + side * d / 2, w + .022, .028, .015)

    hotplate(-.662, .072, .496, .343, .151, "#ab5a36")
    for j in range(2):
        for i in range(4):
            start = np.array([-.819 + i * .107 + .019 * j, 1.087, .147 - .17 * j])
            stalk = np.array([(i - 1.5) * .068 + .013 * j, .345 + .076 * j - .036 * (i % 2), .05 - .116 * j])
            rod(sand, start, start + stalk, .0065, 5, True)
            # 어묵 한 장이 꼬치를 감싸며 앞뒤로 접히도록 가장자리 두께와 굴곡을 번갈아 준다.
            folds, lining = [], []
            angle = .36 * i - .65 + .18 * j
            across = np.array([math.cos(angle), 0, -math.sin(angle)])
            curve = np.cross(across, stalk)
            curve /= np.linalg.norm(curve)
            for k in range(17):
                t = k / 16
                wave = (6.63 + .22 * j) * math.pi * t
                mid = start + stalk * (.002 + .623 * t) + curve * (.032 * math.sin(wave))
                edge = across * (.034 + .003 * math.sin(2.7 * wave))
                edge[1] = .0015 * math.sin(wave)
                face = curve * .0035 - stalk * (.011 * math.cos(wave))
                folds.append([mid - edge + face, mid + edge + face])
                lining.append([mid - edge - face, mid + edge - face])
            band(("#ffbf52", "#ffda81", "#e29245")[(i + j) % 3], folds, True)
            band("#dd8840", [row[::-1] for row in lining], True)
            rim = list(zip(folds, lining))
            for side in (0, 1):
                band("#ffc66c", [[a[side], b[side]] for a, b in rim[::2 * side - 1]])
            band(sand, [folds[-1], lining[-1]])
            band("#da8138", [lining[0], folds[0]])

    label = "rice cake pan"
    hotplate(-.071, .142, .593, .329, .092, "#ac2921")
    for i in range(15):
        x, z = -.314 + .11 * (i % 5), .026 + .105 * (i // 5)
        angle = i * 2.3 + .33
        end = (.073 * math.cos(angle), .013 * (i % 3), .079 * math.sin(angle))
        base = np.array([x, 1.053, z]) - .45 * np.array(end)
        color = ("#fc7636", "#ee5327", "#ffa64a")[i % 3]
        if i % 2:
            length = np.linalg.norm(end)
            turn(color, base, [(0, .016), (.006, .022), (length - .007, .022), (length, .017)], 6, end, True)
            rod("#69a34f", (x - .017, 1.083, z), (x + .021, 1.089, z + .008), .008, 5)
        else:
            rod(color, base, base + end, .021, 7, True)
    for x, z in [(-.257, .104), (.067, .175)]:
        turn(cream, (x, 1.047, z), [(0, .041), (.017, .05), (.036, .046), (.045, .035)], 12, caps=True)
        turn("#ffb62d", (x, 1.092, z), [(0, .021), (.007, .019)], 8, caps=True)
    turn(STEEL_LIGHT, (.152, 1.014, .129), [(0, .029), (.039, .051), (.043, .047), (.016, .028)], 10)
    rod(STEEL_LIGHT, (.164, 1.03, .121), (.257, 1.227, .041), .009)
    rod(WOOD, (.25, 1.21, .046), (.296, 1.306, .007), .017, 8, True)

    label = "stock pot"
    pot = (-.014, .94, -.219)
    turn("#a8bec0", pot, [(0, .141), (.025, .176), (.255, .176)], 16, caps=True)
    turn(iron, pot, [(.236, .177), (.257, .186), (.271, .185)], 16)
    turn("#d2e0d8", pot, [(.271, .183), (.306, .15), (.325, .053)], 16, caps=True)
    turn(coffee, pot, [(.325, .027), (.352, .052), (.373, .05)], 10, caps=True)
    for side in (-1, 1):
        wire(iron, [(-.014 + side * x, 1.146, z) for x, z in
                    ((.161, -.278), (.231, -.275), (.231, -.158), (.161, -.158))], .014)

    label = "steam"
    for x, y, z, height in [(-.724, 1.506, .062, .177), (-.53, 1.49, .055, .111),
                              (-.122, 1.299, -.197, .159), (.071, 1.312, -.168, .218)]:
        steam = []
        for i in range(11):
            u = i / 10
            w = .014 * math.sin(.163 + 2.87 * u)
            steam.append([(x + .026 * math.sin(2.1 * math.pi * u) + dx, y + height * u, z) for dx in (-w, w)])
        band("#fff7dc", steam)

    label = "tableware"
    for i in range(3):
        origin = (.423, .94 + i * .031, .152)
        turn(cream, origin, [(0, .051), (.033, .089), (.072, .116), (.082, .122),
                              (.085, .113), (.023, .064)], 12)
        turn(jade, origin, [(.066, .114), (.074, .119)], 12)
    turn("#ead6ae", (.423, 1.004, .152), [(0, .067), (.022, .066)], 12, caps=True)
    for x, z, tint, layers in ((.4, -.198, orange, 5), (.566, -.141, mint, 3)):
        turn(cream, (x, .94, z), [(0, .043), (.114, .063)], 10, caps=True)
        turn(tint, (x, .94, z), [(.026, .049), (.085, .059)], 10)
        for j in range(layers):
            y = 1.048 + j * .028
            turn(cream, (x, y, z), [(0, .055), (.021, .063), (.029, .067), (.032, .06), (.008, .054)], 8)
    turn(jade, (.88, .94, -.124), [(0, .076), (.13, .079), (.146, .086)], 12, caps=True)
    turn(sand, (.88, 1.052, -.124), [(0, .08), (.012, .08)], 12)
    for i in range(11):
        dx, dz = math.cos(i * 2.3), math.sin(i * 2.3)
        rod((sand, "#c68954", "#fccd87")[i % 3], (.88 + .044 * dx, 1.083, -.124 + .044 * dz),
            (.88 + .091 * dx, 1.243 + .022 * (i % 4), -.124 + .087 * dz), .007, 5, True)
    label = "condiments"
    for x, z, shade, spout in [(.69, .206, "#e8392b", cherry), (.834, .183, golden, orange)]:
        turn(shade, (x, .94, z), [(0, .045), (.015, .053), (.16, .053), (.181, .039)], 10, caps=True)
        turn(cream, (x, .94, z), [(.043, .054), (.108, .054)], 10)
        turn(spout, (x, 1.119, z), [(0, .044), (.031, .043), (.037, .021), (.105, .007)], 10, caps=True)
        turn(shade, (x, 1.013, z + .053), [(0, .023), (.003, .024)], 8, (0, 0, 1), True)
    # 물수건을 모서리에 걸어 금속 조리대 윤곽을 끊는다.
    for i, shade in enumerate((cream, orange, cream, cream, cream, mint, cream)):
        l, r = (.601, .626, .646, .697, .752, .795, .82, .862)[i:i + 2]
        rows = []
        for y, z in ((.685, .363), (.797, .354), (.912, .365), (.946, .342), (.946, .273)):
            rows.append([(x, y + max(0, .81 - y) * .08 * math.sin(42 * x),
                          z + max(0, .926 - y) * .084 * math.cos(44 * x)) for x in (l, r)])
        band(shade, rows)

    label = "stools"
    for x, z, shade in ((-1.23, .92, "#e74431"), (-1.305, .412, "#319385")):
        turn(shade, (x, .386, z), [(0, .176), (.045, .177), (.061, .168), (.068, .148)], 16, caps=True)
        turn(iron, (x, .367, z), [(0, .154), (.018, .155)], 12, caps=True)
        legs = [(x + .116 * i, z + .116 * j) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for u, v in legs:
            rod(iron, (u, .06, v), (u, .096, v), .022, 8, True)
            rod(STEEL_LIGHT, (u, .09, v), (.68 * u + .32 * x, .376, .68 * v + .32 * z), .017, 7)
        wire(STEEL, [(.88 * u + .12 * x, .171, .88 * v + .12 * z) for u, v in legs + legs[:1]], .011, caps=False)
        turn(coffee, (x, .453, z), [(0, .035), (.003, .036)], 10, caps=True)

    label = "crates"
    for row in (0, 1):
        x, y, z = -1.306, .06 + .285 * row, -.17 - .027 * row
        block(WOOD_DARK, x, y + .024, z, .37, .048, .486)
        for side in (-1, 1):
            for d in (-.151, .151):
                block(WOOD, x + d, y + .154, z + side * .209, .037, .261, .035)
            for j in range(3):
                shade = ("#bb764a", "#d59152", "#da9c58")[(j + row) % 3]
                block(shade, x + side * .176, y + .072 + j * .089, z, .021, .071, .484)
                block(shade, x, y + .072 + j * .089, z + side * .235, .353, .071, .021)
    block("#785437", -1.306, .556, -.192, .318, .072, .414)
    for j in range(7):
        x = -1.396 + (j % 3) * .082
        z = -.305 + (j // 3) * .131
        turn("#f88b36" if j % 3 else "#f6e6bf", (x, .556, z), [(0, .03), (.084, .05), (.121, .027)],
             8, ((j % 3 - 1) * .13, 1, .03), True)
        for k in (-1, 0, 1):
            rod(("#80a953", "#558653", "#9ab751")[k], (x, .662, z),
                (x + k * .038, .728 + .025 * (k == 0) + .017 * (j % 2), z + .025 * k), .014, 5)
    wire(iron, [(-1.072, .856, -.388), (-1.68, .856, -.388),
                (-1.68, .856, .074), (-1.072, .856, .074)], .02, 8)

    label = "porch light"
    wire(iron, [(-1.305, 2.287, .218), (-1.305, 2.287, 1.104), (-1.305, 2.13, 1.104)], .012)
    rod(iron, (-1.305, 2.283, .942), (-1.305, 2.402, .562), .009)
    turn(iron, (-1.305, 2.083, 1.104), [(0, .078), (.058, .05)], 12, caps=True)
    turn("#ffdc89", (-1.305, 1.749, 1.104),
         [(0, .074), (.034, .118), (.079, .132), (.261, .132), (.314, .116), (.342, .071)], 12, caps=True)
    for j in range(6):
        edge = j in (0, 5)
        turn(cherry if edge else golden, (-1.305, 1.828 + .034 * j, 1.104),
             [(0, .136), (.017 if edge else .005, .136)], 12)
    turn(coffee, (-1.305, 1.721, 1.104), [(0, .085), (.029, .083)], 12, caps=True)
    return parts
