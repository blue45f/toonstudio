import math

from .forms import ACCENT_RED, GLASS, STEEL, STEEL_LIGHT, box


def scene_convenience_fixtures():
    # -Z 쪽 진열대와 +X 쪽 밤거리 창을 기준으로 잡는다. 통로 반대편에서는 벽 너머로 상품을 볼 수 있다.
    ink, tile, ivory = "#344562", "#bcd1da", "#fff7de"
    teal, mint, coral, gold = "#218c90", "#66e4c9", "#ff785d", "#ffcc70"
    oak, cocoa, cool = "#d79661", "#85506a", "#85cef6"
    p = []

    def block(x, y, z, width, height, depth, color, name):
        p.append(box(x, y, z, width, height, depth, color, name=name))

    def mesh(vertices, indices, color, name):
        p.append({"shape": "mesh", "vertices": vertices, "indices": indices,
                  "color": color, "name": name})

    def plaque(x, y, z, contour, color, name, along_z=False, reverse=False):
        # 볼록한 윤곽을 단면으로 만든다. 벽과 유리의 앞면은 매장 안쪽만 향한다.
        vertices = [(x, y + v, z + u) if along_z else (x + u, y + v, z) for u, v in contour]
        if reverse:
            vertices.reverse()
        mesh(vertices, [(0, j, j + 1) for j in range(1, len(vertices) - 1)], color, name)

    def rect(w, h):
        return [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]

    def side(x, y, z, depth, height, color, name="side label", reverse=False):
        plaque(x, y, z, rect(depth, height), color, name, along_z=True, reverse=reverse)

    def front(x, y, z, width, height, color, name="front label", reverse=False):
        plaque(x, y, z, rect(width, height), color, name, reverse=reverse)

    def disk(radius):
        return [(radius * math.cos(i * math.pi / 5), radius * math.sin(i * math.pi / 5)) for i in range(10)]

    def motif(x, y, z, scale, kind, *, along_z=False, reverse=False):
        # 포스터와 상품의 그림을 대응시켜 통로 양쪽에서 매대 종류를 구분한다.
        def layer(contour, color, order, du=0, dv=0):
            offset = 0.0012 * order * (-1 if reverse else 1)
            points = [((a + du) * scale, (b + dv) * scale) for a, b in contour]
            plaque(x - offset if along_z else x, y, z if along_z else z + offset,
                   points, color, "food illustration", along_z, reverse)

        if kind == 0:
            layer([(-0.46, 0.57), (-0.33, -0.69), (0.33, -0.69), (0.46, 0.57)], ivory, 1)
            layer(rect(0.82, 0.47), coral, 2)
            layer(rect(1.06, 0.18), ink, 2, dv=0.62)
            layer(disk(0.13), gold, 3)
        elif kind == 1:
            layer([(-0.73, -0.46), (0.73, -0.46), (0.09, 0.66)], ivory, 1)
            layer([(-0.62, -0.46), (0.62, -0.46), (0.09, 0.43)], "#ffb24a", 2)
            layer(rect(1.38, 0.18), teal, 3, dv=-0.28)
            layer(rect(1.42, 0.14), coral, 3, dv=-0.46)
        elif kind == 2:
            layer(disk(0.69), ivory, 1)
            layer(disk(0.58), "#ffad42", 2)
            layer(rect(1.12, 0.064), ivory, 3)
            layer(rect(0.064, 1.12), ivory, 3)
            layer([(0, 0.64), (0.34, 0.55), (0.65, 0.87), (0.28, 0.88)], teal, 4)
        else:
            layer(disk(0.71), cocoa, 1)
            layer(disk(0.67), "#ff9bad", 2, dv=0.06)
            layer(disk(0.24), cocoa, 3)
            for u, v in ((-0.41, 0.2), (-0.23, -0.36), (0.11, 0.48), (0.4, -0.146)):
                layer(rect(0.158, 0.082), ivory, 3, u, v)

    def vessel(x, z, profile, color, name):
        # 높이마다 반지름을 달리해 생수병 어깨나 종이컵의 경사를 만든다.
        vertices = [(x + r * math.cos(i * math.pi / 4), y, z + r * math.sin(i * math.pi / 4))
                    for y, r in profile for i in range(8)]
        indices = [(0, i, i + 1) for i in range(1, 7)]
        for base in range(0, len(vertices) - 8, 8):
            for i in range(8):
                a, b = base + i, base + (i + 1) % 8
                indices.extend(((a, a + 8, b), (b, a + 8, b + 8)))
        top = len(vertices) - 8
        indices.extend((top, top + i + 1, top + i) for i in range(1, 7))
        mesh(vertices, indices, color, name)

    # 매장 타일 윗면은 기존과 같은 8cm다. 매대 밑 음영도 타일 색으로 표현해 발판을 겹치지 않는다.
    block(0, 0.038, 0, 4.2, 0.076, 3, "#949cba", "store floor")
    for i in range(7):
        for j in range(5):
            x, z = (i - 3) * 0.6, (j - 2) * 0.6
            tones = ("#e9dfe2", "#ede7df") if j == 2 else ("#b7c8da", "#c9d2e3")
            shade = tones[(i + j) % 2]
            block(x, 0.078, z, 0.596, 0.004, 0.596, shade, "porcelain tile")

    # 창밖으로 멀리 보이는 도심과 유리 위 형광등 반사를 서로 다른 깊이에 둔다.
    side(2.20, 1.84, 0, 2.99, 3.52, "#293765", "night window")
    side(2.174, 1.25, 0, 2.91, 1.6, "#d99b99", "dusk horizon")
    side(2.171, 2.246, 0, 2.91, 0.488, "#505f9d", "dusk")
    for j, shade in enumerate(("#5562a0", "#6066a6", "#6c6ca9", "#7871ad", "#8678b1", "#947bb1",
                               "#a07fb1", "#ab84b2", "#b78ab1", "#c48eae", "#cd94a5", "#d598a0")):
        side(2.166, 1.986 - j * 0.05, 0, 2.91, 0.05, shade, "twilight")
    for i, height in enumerate((1.5, 1.93, 1.42, 1.65, 1.05, 1.27, 1.69, 1.44, 2.01, 1.41)):
        z = (i - 4.5) * 0.288
        side(2.154, 0.1 + height / 2, z, 0.271, height, ("#55639a", "#495281", "#586398")[i % 3], "skyline")
        for level in range(3):
            for j in range(2):
                if (level + j * 3 + i) % 5:
                    tint = (gold, "#a8c4f5", "#929ce9", ivory)[(level + 2 * j + i) % 4]
                    side(2.149, height - level * 0.152, z + (j - 0.5) * 0.109, 0.065, 0.058, tint, "lit room")
    for i, z in enumerate((-1.254, -0.833, -0.412, 0.009, 0.43, 0.851, 1.272)):
        roof = 0.82 + 0.066 * (i * 3 % 5)
        side(2.146, 0.09 + roof / 2, z, 0.417, roof, "#344970", "near skyline")
        side(2.143, roof + 0.128, z, 0.237, 0.084, "#344970", "rooftop")
        for j in range(3):
            side(2.139, roof - 0.063 - 0.134 * j, z, 0.28, 0.033,
                 (cool, coral, "#6278b6")[(j + i) % 3], "street light")
    plaque(2.145, 2.095, -0.12, disk(0.121), gold, "moon", along_z=True)
    plaque(2.141, 2.139, -0.082, disk(0.102), "#505f9d", "moon shade", along_z=True)
    for z, y in ((-0.51, 2.18), (0.246, 2.155), (0.076, 1.84), (-0.344, 1.86)):
        side(2.138, y, z, 0.037, 0.012, ivory, "star")
        side(2.136, y, z, 0.011, 0.058, ivory, "star")
    for z in (-1.44, -0.91, 0.94, 1.44):
        side(2.132, 1.755, z, 0.056, 3.35, ink, "window jamb")
        side(2.13, 1.755, z - 0.022, 0.009, 3.35, "#9babc8", "window glint")
    for y in (0.78, 2.48):
        side(2.126, y, 0, 2.92, 0.064, "#5e7096", "window rail")
    side(2.119, 3.075, 0, 2.98, 1.05, ink, "fascia")
    side(2.113, 2.616, 0, 2.971, 0.079, "#3e788c", "cove glow")
    for y, h, color in ((2.65, 0.045, mint), (3.16, 0.035, coral), (3.26, 0.134, teal),
                        (3.47, 0.021, mint)):
        side(2.08, y, 0, 2.92, h, color, "lit fascia")
    side(2.06, 2.89, 0, 1.58, 0.567, "#192e52", "sign shadow")
    side(2.03, 2.914, 0, 1.53, 0.532, teal, "night service sign")
    side(1.966, 2.914, 0, 1.466, 0.461, "#134867", "sign face")
    for z, glyph in ((-0.138, "abged"), (0.138, "fgbc")):
        for mark, dx, dy in (("a", 0, 0.15), ("d", 0, -0.15), ("g", 0, 0),
                             ("b", 0.088, 0.075), ("c", 0.088, -0.075),
                             ("e", -0.088, -0.075), ("f", -0.088, 0.075)):
            if mark in glyph:
                side(1.96 if dx else 1.963, 2.914 + dy, z + dx, 0.211 if not dx else 0.043,
                     0.145 if dx else 0.044, ivory if z < 0 else gold, "24 hours")
    for sign in (-1, 1):
        for i in range(3):
            side(1.96, 2.914, sign * (0.41 + i * 0.096), 0.042, 0.16 - i * 0.034, (mint, coral, gold)[i])

    # 광각에서 보이는 맞은편 출입창. 통로 시점에서는 창을 등지므로 시야를 막지 않는다.
    side(-2.10, 1.84, 0, 2.982, 3.52, tile, "entrance wall", reverse=True)
    side(-2.098, 1.34, 0, 2.857, 2.32, ink, "entrance frame", reverse=True)
    side(-2.096, 1.34, 0, 2.741, 2.16, "#6572ab", "entrance glass", reverse=True)
    for j, height in enumerate((0.88, 1.24, 1.61, 0.96, 1.45, 1.09, 1.36, 1.55)):
        z = (j - 3.5) * 0.34
        side(-2.094, height / 2 + 0.26, z, 0.338, height, "#485c91", "street", reverse=True)
        for r in range(4):
            side(-2.092, height + 0.155 - r * 0.182, z, 0.196, 0.066,
                 (gold, cool, "#8592bb")[(r + j) % 3], "window light", reverse=True)
    for z in (-0.46, 0.46):
        side(-2.088, 1.344, z, 0.046, 2.173, ink, "mullion", reverse=True)
    for y, h, shade in ((1.063, 0.084, mint), (1.145, 0.028, coral), (2.61, 0.125, mint),
                        (2.75, 0.085, coral), (2.942, 0.30, teal), (3.327, 0.47, "#7189ad")):
        side(-2.086, y, 0, 2.955, h, shade, "entrance stripe", reverse=True)

    # 진열대와 계산대 위로 내민 간접등과 세로형 메뉴판도 바깥에서 볼 때는 투영되지 않는다.
    for sign in (-1, 1):
        z, reverse = sign * 1.49, sign > 0
        front(0.03, 1.84, z, 4.24, 3.52, tile, "tiled wall", reverse)
        for y, h, color in ((0.29, 0.42, ink), (2.12, 0.84, "#fff3d0"),
                            (2.623, 0.165, mint), (2.75, 0.085, coral), (2.942, 0.30, teal),
                            (3.327, 0.47, "#7189ad")):
            front(0.03, y, z - sign * 0.014, 4.24, h, color, "wall stripe", reverse)
        for y, h, color in ((2.447, 0.113, ink), (2.459, 0.047, ivory)):
            front(0.03, y, z - sign * (0.08 if color == ink else 0.091), 4.24, h, color, "aisle light", reverse)
        for j in range(6):
            x = -1.68 + 0.676 * j
            front(x, 1.199, z - sign * 0.007, 0.009, 1.36, "#8ba8ba", "wall joint", reverse)

    for sign, x, color, kind in ((1, -1.207, cocoa, 0), (1, 0.083, teal, 2),
                                  (-1, -1.359, teal, 1), (-1, -0.686, coral, 3),
                                  (-1, 0.03, cocoa, 0), (-1, 0.713, teal, 2)):
        y, scale, reverse = (1.885, 0.96, True) if sign > 0 else (2.034, 0.56, False)
        for i, (u, v, w, h, shade) in enumerate(((0.021, -0.029, 0.814, 0.952, "#a4a2b6"),
                                                  (0, 0, 0.812, 0.95, ivory), (0, 0, 0.747, 0.884, color),
                                                  (0, -0.292, 0.51, 0.044, gold), (0, -0.367, 0.302, 0.018, ivory))):
            front(x + u * scale, y + v * scale, sign * (1.461 - 0.003 * i),
                  w * scale, h * scale, shade, "menu", reverse)
        plaque(x, y + 0.082 * scale, sign * 1.452, disk(0.282 * scale), gold, "menu sun", reverse=reverse)
        motif(x, y + 0.082 * scale, sign * 1.451, scale * 0.33, kind, reverse=reverse)


    # 선반을 비우고 네 단의 상품을 실제 깊이로 진열한다. 선반 끝에는 작은 행사 매대를 둔다.
    wraps = (coral, "#6f87d9", "#9ac66a", "#ef9ec0", gold, "#41bdba", "#d46652", "#8468af")
    for unit, x in enumerate((-1.35, 0.0)):
        block(x, 0.866, -1.026, 1.1, 1.57, 0.048, ink, "shelf back")
        block(x, 0.157, -0.8, 1.08, 0.154, 0.5, teal, "kick plate")
        for dx in (-0.529, 0.529):
            block(x + dx, 0.866, -0.8, 0.042, 1.57, 0.5, "#e2eef1", "shelf upright")
        for row in range(4):
            y = 0.227 + row * 0.343
            block(x, y, -0.765, 1.05, 0.045, 0.53, ivory, "stock shelf")
            front(x, y, -0.495, 1.045, 0.038, (teal, ink)[row % 2], "shelf rail")
            for j in range(5):
                px = x - 0.396 + j * 0.198
                h = (0.276, 0.234, 0.244, 0.269)[(j + row) % 4]
                color = wraps[(3 * row + j // 2 + unit * 2) % len(wraps)]
                block(px, y + 0.023 + h / 2, -0.737, 0.179, h, 0.331, color, "product box")
                motif(px, y + h * 0.64, -0.569, 0.075, (row + unit + j // 3) % 4)
                front(px, y + h, -0.569, 0.157, 0.013, gold)
                front(px, y + 0.078, -0.569, 0.117, 0.013, gold if j % 2 else ink)
                front(px, y, -0.492, 0.084, 0.024, ivory if j % 2 else gold, "price tag")
        block(x, 1.601, -0.78, 1.1, 0.1, 0.544, (teal, coral)[unit], "canopy")
        front(x, 1.614, -0.503, 1.04, 0.025, ivory)
    for row in range(4):
        y = 0.273 + 0.332 * row
        block(-1.986, y, -0.79, 0.179, 0.036, 0.51, ink, "end rack")
        for j in range(3):
            z = -0.947 + j * 0.155
            wrap = wraps[(row * 3 + j // 2) % 8]
            if row in (1, 2):
                vessel(-1.98, z, [(y + 0.018, 0.061), (y + 0.038, 0.069), (y + 0.225, 0.069),
                                   (y + 0.241, 0.061)], wrap, "drink can")
                vessel(-1.98, z, [(y + 0.241, 0.063), (y + 0.25, 0.063)], STEEL_LIGHT, "can lid")
                for dy, label in ((0.059, gold), (0.201, ivory)):
                    vessel(-1.98, z, [(y + dy, 0.07), (y + dy + 0.014, 0.07)], label, "can stripe")
                motif(-2.05, y + 0.141, z + 0.016, 0.055, (row + j // 2) % 4, along_z=True)
            else:
                block(-1.979, y + 0.141, z, 0.137, 0.244, 0.142, wrap, "snack pouch")
                motif(-2.05, y + 0.143, z, 0.073, (row + j // 2) % 4, along_z=True)
                side(-2.053, y + 0.218, z, 0.117, 0.011, ivory)
                side(-2.05, y + 0.064, z, 0.121, 0.019, gold)
            side(-2.078, y, z, 0.072, 0.022, gold, "price tag")
    block(-1.992, 1.612, -0.79, 0.194, 0.105, 0.516, coral, "end sign")
    side(-2.092, 1.612, -0.79, 0.458, 0.026, ivory)

    # 음료 냉장고. 유리색 안쪽 면과 손잡이, 선반 사이로 병의 색을 드러낸다.
    block(1.45, 1.014, -1.052, 0.9, 1.868, 0.096, GLASS, "cold case")
    for x in (1.035, 1.865):
        block(x, 1.014, -0.8, 0.07, 1.868, 0.6, STEEL, "refrigerator frame")
        front(x, 1.015, -0.496, 0.037, 1.682, "#bcffff", "cold light")
    for row in range(4):
        y = 0.207 + row * 0.402
        block(1.45, y, -0.76, 0.796, 0.048, 0.496, STEEL_LIGHT, "cooler shelf")
        for j in range(5):
            x = 1.148 + j * 0.151
            vessel(x, -0.676, [(y + 0.024, 0.058), (y + 0.253, 0.062), (y + 0.293, 0.03)],
                   wraps[(row + j // 2) % 8], "iced tea")
            vessel(x, -0.676, [(y + 0.293, 0.033), (y + 0.34, 0.033)], ivory, "bottle cap")
            front(x, y + 0.159, -0.608, 0.079, 0.083, "#e8ffff")
            front(x, y + 0.161, -0.606, 0.04, 0.014, teal)
            front(x, y + 0.026, -0.508, 0.079, 0.03, gold, "price tag")
    block(1.45, 1.877, -0.8, 0.9, 0.146, 0.603, ink, "cooler hood")
    front(1.45, 1.878, -0.493, 0.71, 0.069, mint, "cooler light")
    for x in (1.276, 1.652):
        plaque(x, 1.399, -0.491, [(-0.147, -0.407), (0.139, 0.29), (0.139, 0.382), (-0.147, -0.315)],
               "#c4fbfd", "glass highlight")
        front(x, 0.525, -0.491, 0.293, 0.014, ivory, "glass highlight")
    block(1.447, 0.991, -0.48, 0.026, 1.645, 0.039, STEEL, "door gasket")
    block(1.499, 1.057, -0.45, 0.033, 0.424, 0.041, STEEL_LIGHT, "handle")

    # 바깥쪽 결제대와 통로 끝 전자레인지. 단독·대화 구도에서 볼 수 있는 면에도 소품을 둔다.
    block(0.9, 0.177, 0.95, 2.12, 0.194, 0.65, ink, "counter plinth")
    block(0.9, 0.655, 0.95, 2.2, 0.81, 0.7, teal, "checkout counter")
    block(0.9, 1.1, 0.95, 2.2, 0.08, 0.7, ink, "counter top")
    front(0.91, 0.594, 1.303, 2.132, 0.604, oak, "oak cladding")
    for i in range(17):
        front(-0.081 + i * 0.124, 0.593, 1.306, 0.011, 0.59, "#a66e57", "slat")
    for y, h, color in ((0.981, 0.039, mint), (0.246, 0.032, gold), (1.093, 0.029, ivory)):
        front(0.9, y, 1.308, 2.18, h, color)
        side(-0.204, y, 0.95, 0.687, h, color)
    block(1.7, 1.183, 0.85, 0.398, 0.086, 0.313, STEEL, "register base")
    block(1.7, 1.359, 0.85, 0.45, 0.278, 0.095, ink, "register")
    front(1.7, 1.36, 0.901, 0.386, 0.213, "#77d6e2", "payment screen")
    front(1.635, 1.355, 0.904, 0.183, 0.159, ivory, "transaction")
    for j in range(3):
        front(1.62, 1.309 + 0.045 * j, 0.907, 0.11 - 0.023 * j, 0.013, ink)
    for j in range(2):
        front(1.80, 1.324 + 0.072 * j, 0.907, 0.089, 0.047, (coral, teal)[j])
    block(1.276, 1.171, 1.17, 0.269, 0.061, 0.205, ink, "card reader")
    block(1.276, 1.205, 1.124, 0.218, 0.008, 0.078, mint, "reader light")
    for j in range(3):
        block(1.195 + j * 0.081, 1.208, 1.219, 0.062, 0.013, 0.044, (coral, ivory, teal)[j], "payment key")
    front(0.911, 0.611, 1.311, 0.779, 0.423, ink, "counter sign")
    front(0.911, 0.611, 1.314, 0.742, 0.385, teal, "counter sign")
    motif(0.74, 0.611, 1.317, 0.195, 0)
    motif(1.086, 0.611, 1.317, 0.195, 3)
    side(1.471, 1.355, 0.85, 0.057, 0.108, mint)
    block(0.52, 1.204, 1.145, 0.62, 0.126, 0.23, coral, "snack tray")
    for j in range(5):
        block(0.292 + 0.114 * j, 1.339, 1.145, 0.096, 0.151, 0.091, wraps[j + 1], "snack")
        motif(0.292 + 0.114 * j, 1.34, 1.194, 0.054, (j + 2) % 4)
    block(-1.5, 0.421, 0.9, 0.8, 0.682, 0.4, oak, "microwave cabinet")
    block(-1.5, 0.77, 0.9, 0.8, 0.044, 0.4, ink, "microwave shelf")
    block(-1.5, 0.969, 0.9, 0.6, 0.35, 0.32, STEEL_LIGHT, "microwave")
    front(-1.54, 0.969, 1.063, 0.453, 0.261, ink, "door")
    front(-1.54, 0.969, 1.066, 0.399, 0.201, "#62738e", "door glass")
    front(-1.5, 0.415, 1.103, 0.747, 0.595, cocoa)
    for j in range(2):
        front(-1.671 + j * 0.344, 0.416, 1.106, 0.33, 0.565, oak)
        front(-1.561 + j * 0.122, 0.555, 1.11, 0.026, 0.105, ink)
    for j in range(3):
        front(-1.257, 0.882 + j * 0.08, 1.064, 0.046, 0.037, (coral, ivory, mint)[j])
    for j in range(6):
        side(-1.804, 0.986, 0.802 + j * 0.038, 0.015, 0.103, ink, "vents")
    side(-1.904, 0.452, 0.9, 0.357, 0.502, cocoa, "hot drinks")
    side(-1.907, 0.422, 0.9, 0.171, 0.194, ivory, "cup")
    side(-1.91, 0.446, 0.9, 0.177, 0.072, coral)
    side(-1.91, 0.535, 0.9, 0.201, 0.027, gold)
    for j in range(3):
        side(-1.911, 0.594, 0.839 + 0.061 * j, 0.013, 0.058, ivory)
    block(-1.5, 1.181, 0.9, 0.788, 0.05, 0.398, ink, "cup tray")
    for x in (-1.748, -1.522, -1.296):
        vessel(x, 0.915, [(1.206, 0.058), (1.373, 0.08)], ivory, "paper cup")
        vessel(x, 0.915, [(1.264, 0.068), (1.327, 0.079)], coral, "sleeve")
        vessel(x, 0.915, [(1.372, 0.086), (1.39, 0.086)], ink, "lid")
    block(-0.337, 0.369, 1.15, 0.25, 0.574, 0.35, "#4dafa0", "recycle bin")
    block(-0.337, 0.67, 1.15, 0.26, 0.05, 0.363, ink, "bin lid")
    front(-0.337, 0.428, 1.329, 0.178, 0.22, ivory, "recycling sign")
    front(-0.337, 0.428, 1.332, 0.134, 0.057, teal, "recycling sign")
    block(2.096, 0.281, 1.1, 0.168, 0.402, 0.358, ACCENT_RED, "basket stack")
    block(2.096, 0.484, 1.1, 0.147, 0.009, 0.34, cocoa, "basket recess")
    for j in range(4):
        front(2.096, 0.182 + j * 0.083, 1.283, 0.166, 0.014, gold, "basket lip")
        side(2.183, 0.182 + j * 0.083, 1.1, 0.349, 0.014, gold, "basket lip", reverse=True)
    return p
