import math

import numpy as np

from .forms import ACCENT_GREEN, GLASS, STEEL, STEEL_LIGHT, WOOD_DARK


def scene_police_box():
    p = []
    ink, navy, blue, sky = "#354461", "#21477f", "#3577af", "#8ecfe2"
    jade, granite, stone, cream = "#6bdad1", "#657691", "#b8c3cf", "#f5e9d1"
    warm, gold, amber, coral = "#fffcdf", "#ffda81", "#f5ab57", "#ec7160"
    wood, earth, fern, lime = "#c88c5b", "#704d4d", "#438976", "#a8ce6c"

    def mesh(vertices, indices, color, name):
        p.append({"shape": "mesh", "vertices": vertices, "indices": indices,
                  "color": color, "name": name})

    def face(points, color, name):
        mesh(points, [(0, i, i + 1) for i in range(1, len(points) - 1)], color, name)

    def block(x, y, z, w, h, d, color, name):
        # 창살, 얇은 타일, 서류철의 평평한 모서리는 여섯 면 그대로 둔다.
        corners = [(x + u * w / 2, y + v * h / 2, z + t * d / 2)
                   for t in (-1, 1) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        mesh(corners, [(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7),
                       (0, 1, 5), (0, 5, 4), (1, 2, 6), (1, 6, 5),
                       (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)], color, name)

    def front(x, y, z, w, h, color, name="trim", skew=0):
        face([(x + u * w / 2 + v * skew / 2, y + v * h / 2, z)
              for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))], color, name)

    def tube(a, b, radius, color, name, sides=8):
        # 양 끝점을 축으로 삼아 손잡이, 등기구, 렌즈의 방향을 맞춘다.
        axis = np.subtract(b, a).astype(float)
        axis /= np.linalg.norm(axis)
        u = np.cross(axis, (0, 1, 0) if abs(axis[1]) < 0.9 else (0, 0, 1))
        u /= np.linalg.norm(u)
        v = np.cross(axis, u)
        ring = [radius * (math.cos(i * math.tau / sides) * u + math.sin(i * math.tau / sides) * v)
                for i in range(sides)]
        triangles = []
        for i in range(sides):
            j = (i + 1) % sides
            triangles.extend(((i, j, sides + j), (i, sides + j, sides + i)))
        for i in range(1, sides - 1):
            triangles.extend(((0, i + 1, i), (sides, sides + i, sides + i + 1)))
        mesh([c + offset for c in (a, b) for offset in ring], triangles, color, name)

    def shell(pieces):
        # 맞닿은 직육면체의 각 축을 같은 경계에서 나눠 창틀 모서리까지 이어 준다.
        # 양쪽에 재료가 있는 면은 내부에 묻히므로 외곽만 남긴다.
        cuts = [sorted({v for piece in pieces for v in piece[a]}) for a in range(3)]
        cells = {}
        for x, y, z, color, name in pieces:
            spans = [range(axis.index(left), axis.index(right)) for axis, (left, right) in zip(cuts, (x, y, z))]
            for i in spans[0]:
                for j in spans[1]:
                    for k in spans[2]:
                        cells[i, j, k] = color, name
        for cell, (color, name) in cells.items():
            for a in range(3):
                u, v = (a + 1) % 3, (a + 2) % 3
                for step in (-1, 1):
                    adjacent = list(cell)
                    adjacent[a] += step
                    if tuple(adjacent) in cells:
                        continue
                    corners = []
                    for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        point = [0.0] * 3
                        point[a] = cuts[a][cell[a] + (step > 0)]
                        point[u] = cuts[u][cell[u] + du]
                        point[v] = cuts[v][cell[v] + dv]
                        corners.append(point)
                    face(corners if step > 0 else corners[::-1], color, name)

    # 앞마당은 10cm, 출입구 발판은 22cm로 유지한다.
    shell([
        ((-2.6, 2.6), (0, 0.094), (-1.7, 1.7), granite, "forecourt"),
        ((-2.6, 2.6), (0.094, 0.1), (-1.7, 0.5), stone, "floor"),
    ])
    for i in range(10):
        for j in range(3):
            color = ("#bbc6d1", "#c1ccd7", "#c7ced6", "#bac3cf")[(i * 3 + j) % 4]
            block(-2.34 + i * 0.52, 0.097, 0.7 + j * 0.4, 0.513, 0.006, 0.392, color, "paver")
    shell([
        ((-1.352, -0.048), (0.1, 0.22), (0.486, 0.6), granite, "door sill"),
        ((-1.4, 0), (0.1, 0.2), (0.6, 1.3), granite, "entrance step"),
        ((-1.4, 0), (0.2, 0.22), (0.6, 1.3), "#dbe1dd", "threshold"),
    ])
    for i in range(4):
        z = 1.335 + 0.094 * i
        face([(x, 0.222 - (t - 1.3) * 0.12 / 0.38, t) for x, t in
              ((-1.3, z), (-1.3, z + 0.016), (-0.1, z + 0.016), (-0.1, z))],
             gold if i == 0 else granite, "threshold marker")
    # 12cm 단차의 바깥쪽 경사면. 판의 끝은 기존 앞마당 경계 안에 있다.
    mesh([(x, y, z) for x in (-1.32, -0.08) for y, z in ((0.1, 1.3), (0.22, 1.3), (0.1, 1.68))],
         [(0, 2, 1), (3, 4, 5), (1, 2, 5), (1, 5, 4), (0, 1, 4), (0, 4, 3)], stone, "ramp")

    # 출입문과 양옆 창은 안쪽이 보이도록 틀과 유리 반사광만 층을 나눠 얹는다.
    block(0, 1.48, -1.625, 4.202, 2.76, 0.15, "#a9bdd2", "rear wall")
    block(0, 2.656, -0.55, 4.2, 0.412, 2.1, cream, "ceiling")
    walls = [
        ((x0, x1), (0.1, 2.45), (0.352, 0.5), cream, "facade")
        for x0, x1 in ((-1.96, -1.22), (-0.17, 0), (1.54, 1.96))
    ]
    for span in ((0.1, 0.722), (2.22, 2.45)):
        walls.append(((0, 1.54), span, (0.352, 0.5), cream, "front wall"))
    for span in ((-2.1, -1.96), (1.96, 2.1)):
        for z in ((-1.55, -1.21), (0.074, 0.5)):
            walls.append((span, (0.1, 2.45), z, cream, "corner post"))
        for y in ((0.1, 0.766), (2.114, 2.45)):
            walls.append((span, y, (-1.21, 0.074), cream, "side wall"))
    shell(walls)
    for side in (-1, 1):
        x = side * 2.03
        for y in (0.79, 1.804, 2.089):
            block(x, y, -0.568, 0.159, 0.055, 1.305, ink, "side window")
        for z in (-1.18, -0.564, 0.046):
            block(x, 1.444, z, 0.159, 1.26, 0.04, ink, "side mullion")
        for y, h, color in ((0.196, 0.192, granite), (0.756, 0.068, stone), (2.17, 0.052, wood)):
            block(x, y, -0.6, 0.217, h, 2.203, color, "side sill")
        for i in range(4):
            block(x, 1.816 + i * 0.07, -0.57, 0.186, 0.022, 1.255, GLASS, "side blind")
        for z in (-0.86, -0.27):
            block(x, 1.125, z, 0.04, 0.596, 0.554, "#b1d4df", "frosted glass")
        tube((2.159 * side, 0.115, -1.49), (2.159 * side, 2.86, -1.49), 0.044, STEEL_LIGHT, "downpipe")
        for y in (0.38, 1.265, 2.195):
            block(2.14 * side, y, -1.49, 0.151, 0.036, 0.117, granite, "pipe bracket")
    for x, w in ((-1.66, 0.88), (0.965, 2.27)):
        block(x, 0.196, 0.524, w, 0.192, 0.05, granite, "skirting")
        for i in range(4):
            front(x, 0.33 + i * 0.118, 0.504, w, 0.008, stone, "stone joints")
    for x in (-1.978, -1.837, -1.696, -1.555, -1.414):
        block(x, 1.389, 0.537, 0.108, 2.19, 0.075, wood, "vertical slat")
    for x, w in ((-0.695, 1.094), (0.77, 1.61)):
        bottom = 0.225 if x < 0 else 0.742
        top = 2.394 if x < 0 else 2.202
        for y in (bottom, top, 1.975):
            block(x, y, 0.51, w, 0.054, 0.15, ink, "lintel")
        for dx in (-w / 2 + 0.025, 0, w / 2 - 0.025):
            block(x + dx, (bottom + top) / 2, 0.513, 0.052, top - bottom, 0.151, navy, "jamb")
            front(x + dx - 0.008, (bottom + top) / 2, 0.591, 0.013, top - bottom, sky)
        for direction in (-1, 1):
            sx = x + direction * w / 4
            front(sx + 0.019, 1.566, 0.556, 0.023, 0.53, "#d7edf0", "glass reflection", 0.298)
            front(sx + 0.074, 1.536, 0.556, 0.012, 0.416, sky, "glass reflection", 0.237)
            block(sx, 1.079, 0.542, w / 2 - 0.063, 0.107, 0.012, GLASS, "frosted band")
            front(sx, 1.079, 0.55, w / 2 - 0.069, 0.03, blue, "window stripe")
            if x < 0:
                block(sx, 0.548, 0.525, 0.472, 0.59, 0.039, "#819eba", "door panel")
                hx = x + direction * 0.102
                tube((hx, 0.902, 0.621), (hx, 1.351, 0.621), 0.018, gold, "door pull")
                for y in (0.947, 1.31):
                    block(hx, y, 0.573, 0.028, 0.03, 0.103, STEEL, "mount")
        for i in range(4):
            block(x, top - 0.06 - i * 0.042, 0.542, w - 0.076, 0.015, 0.024, sky, "venetian blind")
    block(0.769, 0.717, 0.545, 1.721, 0.061, 0.235, stone, "sill")
    block(-0.7, 2.423, 0.689, 1.423, 0.068, 0.49, ink, "canopy")
    block(-0.7, 2.38, 0.817, 1.174, 0.022, 0.092, warm, "entry light")

    # 안내 데스크 뒤로 보이는 밝은 실내. 정면과 측면 창에서 깊이 차가 난다.
    block(0.625, 0.577, -0.079, 1.788, 0.95, 0.514, wood, "reception")
    block(0.625, 1.074, -0.079, 1.864, 0.053, 0.582, cream, "worktop")
    for x in (0.34, 1.147):
        block(x, 1.223, -0.085, 0.045, 0.247, 0.068, granite, "monitor arm")
        block(x, 1.388, -0.085, 0.42, 0.276, 0.068, ink, "monitor")
        front(x, 1.388, -0.049, 0.23, 0.017, granite, "vent")
        front(x + 0.167, 1.28, -0.049, 0.022, 0.013, jade, "indicator")
        block(x, 0.65, -0.701, 0.452, 0.091, 0.424, navy, "office chair")
        block(x, 0.892, -0.91, 0.453, 0.478, 0.089, blue, "chair back")
        tube((x, 0.105, -0.7), (x, 0.614, -0.7), 0.055, STEEL, "chair leg")
    for x in (-1.334, -0.041, 1.262):
        block(x, 1.077, -1.464, 1.241, 1.939, 0.189, "#7598b2", "files")
        for j in range(3):
            y = 0.872 + j * 0.404
            block(x, y, -1.341, 1.199, 0.04, 0.289, cream, "shelf")
            for k in range(7):
                sx = x - 0.475 + k * 0.087
                color = (blue, stone, "#8cc8c6", sky, "#d99483", gold)[(j + k // 3) % 6]
                block(sx, y + 0.156, -1.283, 0.079, 0.272, 0.209, color, "folder")
                front(sx, y + 0.223, -1.176, 0.045, 0.076, warm, "tab")
        block(x, 2.369, -0.416, 0.893, 0.067, 0.152, granite, "ceiling lamp")
        block(x, 2.318, -0.416, 0.795, 0.043, 0.107, warm, "fluorescent tube")
    block(-0.971, 1.39, -1.109, 0.969, 0.672, 0.052, navy, "notice board")
    front(-0.972, 1.391, -1.08, 0.913, 0.613, cream, "bulletin")
    for i, color in enumerate((coral, blue, jade)):
        x = -1.241 + 0.267 * i
        front(x, 1.39, -1.075, 0.23, 0.409, warm, "poster")
        front(x, 1.532, -1.072, 0.21, 0.081, color, "headline")
        for j in range(4):
            front(x, 1.439 - 0.048 * j, -1.072, 0.18, 0.013, granite, "notice")

    # 아연판 지붕은 앞뒤로 얕은 곡선을 그리고 두 끝을 남색 테두리로 마감한다.
    cuts = [(-1.9 + 0.27 * i, 3.36 - 0.397 * ((i - 5) / 5) ** 2) for i in range(11)]
    for x in (-2.27, 2.27):
        ends = [(x, 2.878, -1.9), *((x, y, z) for z, y in cuts), (x, 2.878, 0.8)]
        face(ends if x > 0 else ends[::-1], navy, "fascia")
    for (z, y), (tz, ty) in zip(cuts, cuts[1:]):
        face([(-2.27, y, z), (-2.27, ty, tz), (2.27, ty, tz), (2.27, y, z)], blue, "metal roof")
        for i in range(13):
            x = -2.262 + 0.377 * i
            face([(x, y + 0.004, z), (x, ty + 0.004, tz), (x + 0.019, ty + 0.004, tz),
                  (x + 0.019, y + 0.004, z)], sky if i % 12 == 0 else navy, "standing seam")
    for z in (-1.874, 0.774):
        block(0, 2.941, z, 4.563, 0.085, 0.052, navy, "eaves")
    block(0, 2.859, -0.55, 4.596, 0.086, 2.688, ink, "cornice")
    block(0, 2.855, -0.55, 4.6, 0.021, 2.7, sky, "drip edge")
    block(0, 3.367, -0.55, 4.57, 0.066, 0.086, navy, "ridge cap")
    for i in range(7):
        x = -1.867 + i * 0.626
        block(x, 2.156, -1.706, 0.576, 0.443, 0.019, GLASS, "rear transom")
        for j in range(4):
            block(x, 2.011 + j * 0.086, -1.736, 0.578, 0.021, 0.083, stone, "vent")
    for y in (0.251, 1.102, 1.925, 2.461):
        block(0, y, -1.718, 4.209, 0.068, 0.054, granite, "back trim")

    # 뒷골목 쪽 실외기와 전기함도 돌려서 보면 따로 보인다.
    for x in (-1.284, 1.284):
        block(x, 0.65, -1.767, 1.005, 0.66, 0.134, stone, "outdoor unit")
        for u in (x - 0.391, x + 0.391):
            block(u, 0.278, -1.781, 0.061, 0.1, 0.16, STEEL, "wall bracket")
        tube((x + 0.116, 0.65, -1.833), (x + 0.116, 0.65, -1.849), 0.269, ink, "fan", 24)
        tube((x + 0.116, 0.65, -1.848), (x + 0.116, 0.65, -1.863), 0.056, granite, "hub", 12)
        for j in range(10):
            y = 0.421 + j * 0.051
            w = 2 * math.sqrt(0.264 ** 2 - (y - 0.65) ** 2)
            block(x + 0.116, y, -1.87, w, 0.016, 0.018, STEEL_LIGHT, "grille")
            block(x - 0.313, y, -1.837, 0.178, 0.014, 0.007, granite, "intake")
        tube((x, 0.906, -1.751), (x, 1.353, -1.751), 0.025, STEEL, "conduit")
        block(x, 1.417, -1.742, 0.229, 0.19, 0.098, granite, "junction box")
    block(0, 1.354, -1.762, 0.658, 0.963, 0.125, "#8ca2ba", "service cabinet")
    for x in (-0.157, 0.157):
        block(x, 1.365, -1.833, 0.301, 0.876, 0.028, stone, "panel")
        for i in range(5):
            block(x, 1.588 + 0.036 * i, -1.854, 0.224, 0.016, 0.025, granite, "louvre")
        block(x * 0.262, 1.271, -1.857, 0.028, 0.169, 0.029, STEEL, "pull")

    # 간판 글자는 직접 그린 획을 얹는다. 표장·번호 없이 출입구를 찾을 수 있게 한다.
    block(0, 2.632, 0.583, 4.269, 0.439, 0.213, navy, "sign")
    front(0, 2.637, 0.692, 4.23, 0.375, "#21548c", "sign face")
    for side in (-1, 1):
        for j, color in enumerate((blue, sky, jade)):
            front((1.631 + 0.157 * j) * side, 2.637, 0.694, 0.147, 0.373, color, "stripe", -0.196)
    front(-0.152, 2.634, 0.698, 0.022, 0.217, gold, "pinstripe")
    letters = (
        ((0.12, 8.45, 6.35, 8.45), (3.29, 8.53, 3.14, 5.67), (3.34, 6.02, 0.39, 1.57),
         (3.04, 6.04, 6.27, 1.86), (8.22, 0.41, 8.22, 9.41)),
        ((0.82, 8.89, 8.77, 8.89), (8.09, 8.95, 8.09, 5.78), (0, 4.05, 9.46, 4.05),
         (4.72, 0.08, 4.72, 4.3)),
        ((0.32, 8.16, 4.26, 8.16), (1, 8.48, 1, 1.56), (0.35, 1.97, 4.28, 1.97),
         (5.86, 0.7, 5.86, 9.11), (5.87, 5.04, 8.83, 5.04), (8.83, 0.4, 8.83, 9.4)),
    )
    for i, strokes in enumerate(letters):
        for x1, y1, x2, y2 in strokes:
            a = math.atan2(y2 - y1, x2 - x1)
            dx, dy = 0.021 * math.sin(a), -0.021 * math.cos(a)
            face([(0.668 + (i - 1) * 0.41 + (x - 4.67) * 0.031 + shift * dx,
                   2.619 + (y - 4.9) * 0.03 + shift * dy, 0.698)
                  for x, y, shift in ((x1, y1, 1), (x2, y2, 1), (x2, y2, -1), (x1, y1, -1))],
                 warm, "station lettering")

    latin = (
        ((0, 0), (0, 6), (3.4, 6), (4, 5.4), (4, 3.8), (3.4, 3.2), (0, 3.2)),
        ((0.8, 0), (0, 0.8), (0, 5.2), (0.8, 6), (3.2, 6), (4, 5.2), (4, 0.8), (3.2, 0), (0.8, 0)),
        ((0, 6), (0, 0), (4, 0)),
        ((2, 6), (2, 0)),
        ((4, 5.23), (3.24, 6), (0.76, 6), (0, 5.23), (0, 0.77), (0.76, 0), (3.24, 0), (4, 0.77)),
        ((4, 6), (0, 6), (0, 0), (4, 0)),
    )
    for i, line in enumerate(latin):
        x = -1.302 + 0.178 * i
        for (a, b), (c, d) in zip(line, line[1:]):
            angle = math.atan2(d - b, c - a)
            u, v = 0.012 * math.cos(angle), 0.012 * math.sin(angle)
            face([(x + e * 0.025 + u * t + v * s, 2.557 + f * 0.025 + v * t - u * s, 0.698)
                  for e, f, t, s in ((a, b, -1, 1), (c, d, 1, 1), (c, d, 1, -1), (a, b, -1, -1))],
                 "#c5effa", "police lettering")
    front(-0.364, 2.632, 0.698, 0.082, 0.024, "#c5effa", "police lettering")

    # 현관등, 호출기와 처마 아래의 소형 방범 카메라.
    for x in (-1.668, 1.859):
        block(x, 1.901, 0.62, 0.146, 0.342, 0.12, ink, "sconce")
        block(x, 1.901, 0.652, 0.15, 0.253, 0.084, gold, "sconce glow")
        front(x, 1.9, 0.697, 0.106, 0.242, warm, "lamp diffuser")
        block(x, 1.901, 0.537, 0.076, 0.218, 0.112, granite, "sconce mount")
        for y in (1.769, 2.031):
            block(x, y, 0.664, 0.169, 0.031, 0.104, navy, "fixture")
    block(-1.417, 1.277, 0.611, 0.146, 0.258, 0.086, STEEL, "intercom")
    front(-1.417, 1.277, 0.657, 0.113, 0.224, stone)
    for y in (1.303, 1.326, 1.349):
        front(-1.417, y, 0.659, 0.083, 0.012, granite, "intercom grille")
    tube((-1.417, 1.225, 0.656), (-1.417, 1.225, 0.667), 0.034, coral, "button")
    tube((1.628, 2.428, 0.597), (1.628, 2.307, 0.597), 0.034, STEEL, "camera bracket")
    tube((1.667, 2.339, 0.553), (1.568, 2.253, 0.766), 0.074, cream, "camera barrel", 12)
    tube((1.569, 2.254, 0.766), (1.55, 2.24, 0.791), 0.062, ink, "lens hood", 12)
    tube((1.548, 2.24, 0.79), (1.542, 2.233, 0.808), 0.033, GLASS, "lens")
    block(1.828, 1.276, 0.532, 0.403, 0.467, 0.061, navy, "information panel")
    front(1.828, 1.276, 0.564, 0.364, 0.425, warm, "map")
    for i in range(3):
        front(1.828, 1.165 + 0.095 * i, 0.566, 0.356, 0.014, stone)
        front(1.707 + 0.096 * i, 1.225, 0.566, 0.017, 0.286, stone)
    front(1.792, 1.218, 0.568, 0.064, 0.281, sky, "river", 0.157)
    front(1.828, 1.429, 0.566, 0.364, 0.108, blue, "map heading")
    front(1.717, 1.425, 0.57, 0.081, 0.019, cream)
    front(1.89, 1.425, 0.57, 0.145, 0.019, jade)
    tube((1.885, 1.25, 0.569), (1.885, 1.25, 0.578), 0.034, coral, "location dot")

    # 기둥에서 윗대로 이어지는 굽힘을 따라 단면을 연결한다.
    rail = [(1.7, 0.11, 0, 1)]
    for x, direction in ((1.8, 1), (2.2, -1)):
        for j in range(8):
            angle = (j if direction > 0 else 7 - j) * math.pi / 14
            c, s = math.cos(angle), math.sin(angle)
            rail.append((x - direction * 0.1 * c, 0.753 + 0.1 * s, s, direction * c))
    rail.append((2.3, 0.11, 0, -1))
    rings, faces = [], []
    for k, (x, y, dx, dy) in enumerate(rail):
        for j in range(12):
            angle = j * math.pi / 6
            r = 0.035 * math.cos(angle)
            rings.append((x - r * dy, y + r * dx, 1.2 + 0.035 * math.sin(angle)))
            if k:
                a, b = (k - 1) * 12 + j, (k - 1) * 12 + (j + 1) % 12
                faces.extend(((a, b, b + 12), (a, b + 12, a + 12)))
    mesh(rings, faces, STEEL, "bike rack")
    for x in (1.7, 2.3):
        tube((x, 0.1, 1.2), (x, 0.134, 1.2), 0.075, STEEL_LIGHT, "anchor plate")
        for j in range(2):
            tube((x, 0.55 + j * 0.078, 1.2), (x, 0.595 + j * 0.078, 1.2), 0.038, gold, "reflector", 12)
    block(2, 0.755, 1.2, 0.328, 0.132, 0.064, blue, "cycle parking")
    front(1.876, 0.753, 1.234, 0.017, 0.089, warm)
    front(1.905, 0.79, 1.234, 0.061, 0.015, warm)
    front(1.905, 0.75, 1.234, 0.061, 0.015, warm)
    front(1.932, 0.77, 1.234, 0.015, 0.042, warm)
    for x in (2, 2.107):
        for r, z, color in ((0.035, 1.235, warm), (0.025, 1.237, blue)):
            face([(x + r * math.cos(i * math.pi / 6), 0.736 + r * math.sin(i * math.pi / 6), z)
                  for i in range(12)], color, "wheel")
    for x, skew in ((2.015, 0.03), (2.038, -0.023), (2.065, 0.034), (2.095, -0.024)):
        front(x, 0.756, 1.24, 0.012, 0.047, warm, "frame", skew)
    for x, y, w in ((2.053, 0.775, 0.061), (2.025, 0.736, 0.05), (2.029, 0.791, 0.026),
                    (2.087, 0.79, 0.015)):
        front(x, y, 1.24, w, 0.01, warm, "frame")

    # 화단에 잎이 겹치고 꽃이 앞쪽으로 피도록 높이와 각도를 조금씩 바꾼다.
    block(-1.9, 0.2945, 1.25, 0.848, 0.389, 0.466, earth, "planter")
    for i in range(10):
        block(-2.289 + i * 0.086, 0.309, 1.488, 0.08, 0.301, 0.023, wood, "planter slat")
    for y in (0.14, 0.47):
        block(-1.9, y, 1.25, 0.898, 0.051, 0.502, WOOD_DARK, "rim")
    block(-1.9, 0.494, 1.249, 0.839, 0.017, 0.463, earth, "soil")

    def leaf(x, y, z, angle, length, height, width, color):
        dx, dz = math.cos(angle), math.sin(angle)
        points = [(x + dx * t * length - dz * s, y + h * height, z + dz * t * length + dx * s)
                  for t, h, s in ((0, 0, 0), (0.51, 0.77, width), (1, 1, 0),
                                  (0.51, 0.77, -width), (0.54, 0.91, 0))]
        # 가장자리는 한 선으로 닫고, 잎맥에는 0.7mm 두께를 줘 뒷면이 앞면과 겹치지 않게 한다.
        top_x, top_y, top_z = points[4]
        points.append((top_x, top_y - 0.0007, top_z))
        mesh(points, [(i, (i + 1) % 4, 4) for i in range(4)] +
             [(5, (i + 1) % 4, i) for i in range(4)], color, "leaf")

    for i, x in enumerate((-2.214, -2.114, -1.93, -1.774, -1.589)):
        for j in range(33):
            angle = (i * 47 + j * 137.5) * math.pi / 180
            color = ("#2f695e", fern, ACCENT_GREEN, "#74bb7d", lime)[(j + i) % 5]
            leaf(x, 0.496, 1.229 + 0.087 * math.sin(j), angle, 0.134 + 0.019 * (j % 6),
                 0.129 + (j * 53 % 214) * 0.0013, 0.032 + 0.006 * (j % 7), color)
    for i in range(16):
        x, y = -2.296 + 0.052 * i, 0.673 + 0.023 * (i * 5 % 9)
        z = 1.408 + 0.018 * (i % 3)
        tube((x, 0.506, 1.245), (x, y, z), 0.006, fern, "stem", 5)
        for j in range(5):
            a = i + j * math.tau / 5
            cx, cy = x + 0.024 * math.cos(a), y + 0.024 * math.sin(a)
            face([(cx + 0.024 * math.cos(j * math.tau / 6), cy + 0.023 * math.sin(j * math.tau / 6),
                   z + 0.005 * math.sin(j * math.tau / 6)) for j in range(6)],
                 (coral, "#fff3c0", "#ffaba1")[i % 3], "petal")
        tube((x, y, z - 0.002), (x, y, z + 0.009), 0.017, gold, "pollen", 6)
    tube((0.74, 1.099, 0.032), (0.74, 1.243, 0.032), 0.093, amber, "desk planter")
    for i in range(15):
        leaf(0.74, 1.231, 0.032, i * 2.392, 0.103 + 0.013 * (i % 4),
             0.091 + 0.061 * (i % 3), 0.032, (fern, lime, ACCENT_GREEN)[i % 3])
    return p
