import math

import numpy as np

from .forms import ACCENT_YELLOW, GLASS, STEEL, STEEL_LIGHT, WOOD


def scene_bus_stop():
    p = []
    ink, steel, navy, blue = "#273e57", "#647e96", "#13547e", "#2a88af"
    water, mist, pearl, warm = "#78d3df", "#bcdde6", "#ebfaf2", "#fff8de"
    jade, leaf, amber, coral = "#34c6b6", "#7ec86c", "#ffbf51", "#ef7765"
    oak, cedar, bark = "#df995a", "#b66c48", "#80524b"

    def mesh(vertices, indices, color, name):
        p.append({"shape": "mesh", "vertices": vertices, "indices": indices,
                  "color": color, "name": name})

    def face(points, color, name):
        mesh(points, [(0, i, i + 1) for i in range(1, len(points) - 1)], color, name)

    def block(x, y, z, w, h, d, color, name):
        # 타일, 나무 널과 유리 패널은 평면 여섯 개로 마감한다.
        corners = [(x + u * w / 2, y + v * h / 2, z + t * d / 2)
                   for t in (-1, 1) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        mesh(corners, [(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7),
                       (0, 1, 5), (0, 5, 4), (1, 2, 6), (1, 6, 5),
                       (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)], color, name)

    def front(x, y, z, w, h, color, name="trim", skew=0):
        face([(x + u * w / 2 + v * skew / 2, y + v * h / 2, z)
              for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))], color, name)

    def tube(a, b, radius, color, name, sides=8, *, elbow=None):
        axis = np.subtract(elbow if elbow is not None else b, a).astype(float)
        axis /= np.linalg.norm(axis)
        u = np.cross(axis, (0, 1, 0) if abs(axis[1]) < 0.9 else (0, 0, 1))
        u /= np.linalg.norm(u)
        v = np.cross(axis, u)
        ring = [radius * (math.cos(i * math.tau / sides) * u + math.sin(i * math.tau / sides) * v)
                for i in range(sides)]
        vertices = [a + offset for offset in ring]
        if elbow is not None:
            # 두 축의 이등분면에 단면을 하나만 만들고, 팔걸이의 양 끝만 막는다.
            end_axis = np.subtract(b, elbow).astype(float)
            end_axis /= np.linalg.norm(end_axis)
            bisector = axis + end_axis
            cut = [offset - axis * (offset @ bisector) / (axis @ bisector) for offset in ring]
            vertices.extend(elbow + offset for offset in cut)
            ring = [offset - end_axis * (offset @ end_axis) for offset in cut]
        last = len(vertices)
        vertices.extend(b + offset for offset in ring)
        triangles = []
        for start in range(0, last, sides):
            for i in range(sides):
                j, k = start + i, start + (i + 1) % sides
                triangles.extend(((j, k, k + sides), (j, k + sides, j + sides)))
        for i in range(1, sides - 1):
            triangles.extend(((0, i + 1, i), (last, last + i, last + i + 1)))
        mesh(vertices, triangles, color, name)

    def oval(x, y, z, w, h, color, name, sides=12):
        face([(x + w * math.cos(i * math.tau / sides) / 2,
               y + h * math.sin(i * math.tau / sides) / 2, z) for i in range(sides)], color, name)

    def stroke(x1, y1, x2, y2, z, width, color, name):
        angle = math.atan2(y2 - y1, x2 - x1)
        dx, dy = width * math.cos(angle) / 2, width * math.sin(angle) / 2
        face([(x + dx * t + dy * s, y + dy * t - dx * s, z)
              for x, y, t, s in ((x1, y1, -1, 1), (x2, y2, 1, 1), (x2, y2, 1, -1), (x1, y1, -1, -1))],
             color, name)

    # 가상의 정류장 이름과 소요 시간을 획으로 그린다. 작은 표지판도 같은 자형을 쓴다.
    bieup = ((1.8, 11.5, 1.8, 7.85), (9.2, 11.5, 9.2, 7.85), (1.8, 9.71, 9.2, 9.71),
             (1.8, 7.85, 9.2, 7.85))
    oh = ((0.55, 5.26, 10.45, 5.26), (5.5, 6.63, 5.5, 5.26))
    letters = {
        "봄": bieup + oh + ((1.92, 3.28, 9.08, 3.28), (1.92, 0.61, 9.08, 0.61),
                            (1.92, 0.61, 1.92, 3.28), (9.08, 0.61, 9.08, 3.28)),
        "길": ((0.83, 11.11, 6.01, 11.11), (6.01, 11.11, 6.01, 7.11), (9.64, 11.62, 9.64, 6.96),
              (1.81, 5.04, 9.64, 5.04), (9.64, 5.04, 9.64, 2.86), (9.64, 2.86, 1.81, 2.86),
              (1.81, 2.86, 1.81, 0.65), (1.81, 0.65, 9.92, 0.65)),
        "공": ((1.82, 11.15, 9.19, 11.15), (9.19, 11.15, 9.19, 7.71), (0.55, 6.2, 10.45, 6.2),
              (5.13, 8.7, 5.13, 6.2)),
        "원": ((0.52, 6.43, 7.12, 6.43), (3.65, 6.32, 3.65, 4.59), (9.65, 11.53, 9.65, 3.36),
              (6.77, 4.66, 9.65, 4.66), (1.94, 2.96, 1.94, 0.76), (1.94, 0.76, 9.85, 0.76)),
        "분": bieup + ((0.57, 5.95, 10.43, 5.95), (5.65, 5.95, 5.65, 3.34),
                       (1.74, 3.68, 1.74, 0.77), (1.74, 0.77, 9.72, 0.77)),
    }
    loops = {"공": (5.5, 2.54, 3.48, 1.91), "원": (3.8, 9.66, 2.53, 1.98)}

    def caption(text, x, y, z, height, color):
        unit = height / 12.7
        for i, char in enumerate(text):
            left = x + (i + 0.5 - len(text) / 2) * 13.5 * unit - 5.5 * unit
            base = y - 6 * unit
            for u, v, a, b in letters[char]:
                stroke(left + u * unit, base + v * unit, left + a * unit, base + b * unit,
                       z, 1.29 * unit, color, "stop lettering")
            if char in loops:
                u, v, r, h = loops[char]
                ring = [(left + (u + r * math.cos(j * math.pi / 7)) * unit,
                         base + (v + h * math.sin(j * math.pi / 7)) * unit) for j in range(14)]
                for a, b in zip(ring, ring[1:] + ring[:1]):
                    stroke(*a, *b, z, 1.27 * unit, color, "stop lettering")

    def digits(text, x, y, z, height, color):
        bars = ((-0.27, 0.44, 0.27, 0.44), (0.27, 0.44, 0.27, 0), (0.27, 0, 0.27, -0.44),
                (-0.27, -0.44, 0.27, -0.44), (-0.27, -0.44, -0.27, 0), (-0.27, 0, -0.27, 0.44),
                (-0.27, 0, 0.27, 0))
        segments = ("012345", "12", "01643", "01623", "5612", "05623", "056234", "012", "0123456", "012356")
        for i, char in enumerate(text):
            cx = x + (i + 0.5 - len(text) / 2) * height * 0.83
            if char == "1":
                cx -= 0.16 * height
            for key in segments[int(char)]:
                a, b, c, d = bars[int(key)]
                stroke(cx + a * height, y + b * height, cx + c * height, y + d * height,
                       z, 0.127 * height, color, "route number")

    def bus_icon(x, y, z, h, color, inset):
        front(x, y, z, 0.806 * h, 0.776 * h, color, "bus")
        front(x, y + 0.087 * h, z + 0.002, 0.638 * h, 0.307 * h, inset)
        front(x, y + 0.308 * h, z + 0.002, 0.268 * h, 0.052 * h, inset)
        for side in (-1, 1):
            front(x + side * 0.267 * h, y - 0.427 * h, z, 0.138 * h, 0.153 * h, color)
            front(x + side * 0.257 * h, y - 0.23 * h, z + 0.002, 0.13 * h, 0.105 * h, inset)
            front(x + side * 0.438 * h, y + 0.075 * h, z, 0.079 * h, 0.185 * h, color)

    # 승강장 상단은 12cm, 점자블록 상단은 16.5cm로 유지한다.
    block(0, 0.055, -0.0015, 4.4, 0.11, 1.897, steel, "platform")
    block(0, 0.112, 0, 4.4, 0.008, 1.9, "#9baabb", "grout")
    for i in range(11):
        x = -2 + 0.4 * i
        for j in range(5):
            color = ("#c6cdd1", "#ccd1d2", "#c5cbd1", "#c3cacd")[(i * 7 + j) % 4]
            block(x, 0.118, -0.76 + j * 0.38, 0.395, 0.004, 0.375, color, "stone tile")
        block(x, 0.139, 0.72, 0.394, 0.038, 0.28, ACCENT_YELLOW, "tactile paving")
        for k in range(4):
            z = 0.621 + 0.066 * k
            if i in (0, 10):
                for j in range(5):
                    cx = x - 0.143 + j * 0.0715
                    tube((cx, 0.158, z), (cx, 0.165, z), 0.021, "#ffda70", "tactile stud")
            else:
                block(x, 0.161, z, 0.36, 0.008, 0.028, "#ffda70", "guidance strip")
        front(x, 0.054, 0.95, 0.386, 0.076, "#acb9c3", "curb")
    for x in (-2.35, 2.95):
        tube((x, 0, 0.85), (x, 0.798, 0.85), 0.059, ink, "bollard", 16)
        for y, h, color in ((0, 0.103, STEEL), (0.117, 0.05, steel), (0.482, 0.05, amber),
                            (0.586, 0.05, amber), (0.748, 0.052, STEEL_LIGHT)):
            tube((x, y, 0.85), (x, y + h, 0.85), 0.07 if y == 0 else 0.061, color, "safety band", 16)

    # 벤치는 바닥에서 45cm이며, 앞쪽 대화 지점과 왼쪽 추가 발판을 비운다.
    for x in (-1.38, -0.46, 0.46, 1.38):
        for z in (-0.551, -0.234):
            block(x, 0.139, z, 0.137, 0.038, 0.094, STEEL, "foot")
            block(x, 0.318, z, 0.068, 0.323, 0.055, ink, "bench support")
        block(x, 0.47, -0.389, 0.076, 0.06, 0.403, steel, "brace")
        block(x, 0.732, -0.606, 0.061, 0.576, 0.049, ink, "upright")
    block(0, 0.508, -0.386, 3.33, 0.032, 0.355, bark, "seat edge")
    for j in range(5):
        block(0, 0.547, -0.549 + j * 0.081, 3.4, 0.046, 0.074, (oak, WOOD, cedar)[j % 3], "seat slat")
    for j in range(4):
        y = 0.685 + 0.095 * j
        block(0, y, -0.555, 3.4, 0.085, 0.062, (cedar, oak)[j % 2], "back slat")
        front(0, y + 0.034, -0.523, 3.38, 0.009, "#f4b86d", "wood highlight")
        for x in (-1.38, -0.46, 0.46, 1.38):
            oval(x, y, -0.522, 0.021, 0.021, steel, "fixing", 8)

    for x in (-1.398, 1.398):
        tube((x, 0.72, -0.564), (x, 0.545, -0.25), 0.02, steel, "armrest", elbow=(x, 0.72, -0.292))
        block(x, 0.733, -0.407, 0.059, 0.033, 0.212, ink, "grip")
    for x in (-1.679, 1.679):
        block(x, 0.521, -0.392, 0.046, 0.063, 0.398, ink, "end band")
        block(x, 0.818, -0.595, 0.042, 0.389, 0.032, steel, "back trim")
    for i in range(4):
        for j in range(5):
            front(-1.245 + j * 0.642, 0.659 + 0.095 * i, -0.485, 0.146 + 0.051 * ((i + j) % 4),
                  0.005, "#ad5d43", "wood grain", 0.072)

    # 지붕 끝은 낮은 물끊기 턱으로 감싸고 안쪽 처마에는 간접등을 단다.
    for x in (-1.901, 0, 1.901):
        block(x, 1.319, -0.719, 0.093, 2.398, 0.103, ink, "column")
        block(x, 0.146, -0.719, 0.169, 0.052, 0.193, STEEL, "base plate")
        block(x, 0.458, -0.661, 0.053, 0.546, 0.017, steel, "edging")
        tube((x, 2.22, -0.678), (x, 2.503, 0.141), 0.032, STEEL, "cantilever bracket")
        block(x, 2.494, -0.365, 0.094, 0.076, 1.123, navy, "rafter")
    edges = [(-0.925 + 1.15 * i / 10, 2.593 + 0.062 * math.sin(math.pi * i / 10)) for i in range(11)]
    for (z, y), (tz, ty) in zip(edges, edges[1:]):
        face([(-2.15, y, z), (-2.15, ty, tz), (2.15, ty, tz), (2.15, y, z)], navy, "canopy")
        for k in range(11):
            x = -2.145 + 0.426 * k
            face([(x, y + 0.004, z), (x, ty + 0.004, tz), (x + 0.029, ty + 0.004, tz),
                  (x + 0.029, y + 0.004, z)], blue, "roof seams")
    for x in (-2.15, 2.15):
        panel = [(x, 2.499, -0.925), *((x, y, z) for z, y in edges), (x, 2.499, 0.225)]
        face(panel if x > 0 else panel[::-1], ink, "canopy end")
    block(0, 2.529, -0.35, 4.29, 0.06, 1.142, ink, "canopy lining")
    block(0, 2.633, -0.35, 4.293, 0.074, 0.057, steel, "ridge")
    for x in (-1.703, -0.8515, 0.8515, 1.703):
        block(x, 2.344, 0.108, 0.046, 0.251, 0.049, steel, "panel bracket")
    for z in (-0.912, 0.212):
        block(0, 2.563, z, 4.298, 0.079, 0.026, blue, "drip trim")
    for x in (-0.971, 0.971):
        block(x, 2.468, -0.378, 1.703, 0.048, 0.117, steel, "strip light")
        block(x, 2.436, -0.378, 1.57, 0.034, 0.105, warm, "light diffuser")
    block(0, 2.359, 0.16, 4.181, 0.316, 0.109, ink, "fascia")
    front(0, 2.362, 0.217, 4.156, 0.274, navy)
    front(0, 2.217, 0.218, 4.151, 0.017, jade)
    bus_icon(-0.441, 2.369, 0.219, 0.212, pearl, navy)
    caption("봄길공원", 0.135, 2.364, 0.219, 0.201, warm)
    for side in (-1, 1):
        front(side * 1.237, 2.335, 0.219, 1.166, 0.019, water)
        for j, color in enumerate((jade, water, pearl)):
            front(side * (1.803 + j * 0.097), 2.368, 0.219, 0.059, 0.18, color, "direction band", -0.084)
    for x, color in ((-1.48, jade), (-1.082, amber), (-0.723, coral), (0.84, water),
                     (1.321, pearl), (1.627, amber)):
        oval(x, 2.335, 0.221, 0.06, 0.06, color, "route tick")

    # 유리 인쇄의 채도와 높이를 나눠서 대화하는 인물의 얼굴 주변을 비운다.
    block(0, 0.683, -0.654, 4.073, 0.109, 0.084, steel, "lower rail")
    block(0, 2.22, -0.656, 4.068, 0.069, 0.082, steel, "upper rail")
    block(0, 1.455, -0.644, 4.052, 1.479, 0.043, GLASS, "shelter glass")
    for x in (-1.997, 1.997):
        block(x, 1.447, -0.624, 0.067, 1.475, 0.065, ink, "edge post")
        front(x, 1.461, -0.588, 0.015, 1.391, water)
    for x in (-1.887, -0.805, 0.805, 1.887):
        block(x, 1.449, -0.613, 0.034, 1.468, 0.021, blue, "mullion")
    for i, color in enumerate(("#d0edec", "#cbe9eb", "#c5e7ee", "#bee3ec", "#b5dce8", "#add7e7")):
        front(0, 1.162 + 0.188 * i, -0.62, 3.914, 0.188, color, "sky tint")
    for i in range(17):
        x = -0.74 + i * 0.094
        h = 0.147 + 0.027 * (i * 3 % 7)
        front(x, 1.076 + h / 2, -0.617, 0.089, h, "#92bed1", "city print")
        for j in range(2 + i % 2):
            front(x, 1.042 + h - 0.05 * j, -0.615, 0.047, 0.017, mist, "print window")
    for i, color in enumerate(("#9ad6dc", "#7bb5cf", "#6ca7bd")):
        front(0, 1.154 - 0.092 * i, -0.612, 3.927, 0.091, color, "river print")
    for x in (-0.49, 0.616):
        for j in range(3):
            oval(x + 0.099 * j, 1.906 - 0.333 * x, -0.617,
                 0.134, 0.059 if j != 1 else 0.104, "#dcf5f5", "cloud")
    for side in (-1, 1):
        for j, color in enumerate((pearl, mist)):
            front(0.647 * side + j * 0.073, 1.745, -0.593, 0.033 if j == 0 else 0.015, 0.508,
                  color, "glass reflection", 0.216)
        front(side * 0.506, 1.105, -0.591, 0.343, 0.019, mist)

    def blossom(x, y, z, radius, color):
        for i in range(5):
            a = i * math.tau / 5
            oval(x + 0.514 * radius * math.cos(a), y + 0.514 * radius * math.sin(a),
                 z, radius, 0.921 * radius, color, "cherry blossom", 7)
        oval(x, y, z + 0.0013, 0.51 * radius, 0.51 * radius, amber, "stamen", 8)

    for side in (-1, 1):
        for a, b in (((0.791, 2.15), (0.517, 2.127)), ((0.513, 2.13), (0.431, 2.105)),
                     ((0.728, 2.15), (0.573, 1.997)), ((0.662, 2.088), (0.762, 2.017))):
            stroke(a[0] * side, a[1], b[0] * side, b[1], -0.587, 0.014, bark, "flowering branch")
        for i in range(17):
            x = (0.728 - i * (0.022 if side < 0 else 0.016) + 0.043 * math.cos(i * 4)) * side
            y = 2.094 + 0.043 * math.sin(i * 4)
            blossom(x, y, -0.582 + i * 0.0015, 0.047 + 0.008 * math.cos(i),
                    ("#ffb8be", "#fde3de", "#ffc7c7", "#fff5ed")[i % 4])
        for i in range(6):
            x = (0.658 + 0.08 * math.cos(i * 1.7)) * side
            blossom(x, 2.018 - 0.056 * math.sin(i * 2), -0.545 + i * 0.002,
                    0.029, ("#fde3de", "#f09eaf")[i % 2])
        for i in range(5):
            front(side * (0.709 - 0.102 * math.sin(2.1 * i)), 1.856 - i * 0.127, -0.549,
                  0.026, 0.018, "#ffe1dd", "petal", 0.017 * math.cos(i))

    # 왼쪽에는 정거장 순서와 공원 안내도를, 오른쪽에는 노선별 도착 시간을 둔다.
    for side in (-1, 1):
        x = 1.344 * side
        block(x, 1.606, -0.571, 0.957, 1.103, 0.081, ink, "route display")
        front(x, 1.605, -0.529, 0.917, 1.064, warm if side < 0 else "#20374e", "board")
        front(x, 2.048, -0.526, 0.918, 0.173, blue if side < 0 else navy)
        bus_icon(x - 0.334, 2.051, -0.523, 0.114, warm, blue if side < 0 else navy)
        caption("봄길공원", x + 0.034, 2.05, -0.523, 0.109, warm)
    front(-1.344, 1.581, -0.526, 0.829, 0.687, "#d8e5d5", "park map")
    for j in range(4):
        front(-1.694 + 0.208 * j, 1.581, -0.523, 0.024, 0.642, pearl, "street", 0.081)
        front(-1.344, 1.344 + 0.168 * j, -0.523, 0.802, 0.028, pearl, "street")
    front(-1.121, 1.582, -0.518, 0.126, 0.684, water, "stream", -0.136)
    front(-1.482, 1.796, -0.518, 0.266, 0.172, "#90c99d", "park", 0.05)
    caption("공원", -1.48, 1.816, -0.515, 0.071, navy)
    path = [(-1.722, 1.318), (-1.563, 1.318), (-1.448, 1.433), (-1.448, 1.565),
            (-1.36, 1.652), (-1.181, 1.652), (-1.034, 1.798), (-1.034, 1.893)]
    for a, b in zip(path, path[1:]):
        stroke(*a, *b, -0.512, 0.034, navy, "route")
    for i, (x, y) in enumerate(path):
        oval(x, y, -0.51, 0.069, 0.069, coral if i == 3 else navy, "bus stop")
        oval(x, y, -0.508, 0.036, 0.036, warm, "stop center", 8)
    caption("봄길", -1.613, 1.555, -0.511, 0.073, navy)
    for i in range(3):
        x = -1.618 + i * 0.262
        front(x, 1.15, -0.516, 0.181, 0.017, (blue, jade, coral)[i])
        oval(x - 0.089, 1.15, -0.514, 0.043, 0.043, navy, "key", 8)

    routes = (("18", "3", "#5fccef"), ("52", "7", "#65dba4"), ("07", "9", "#ff956f"))
    for i, (number, minutes, color) in enumerate(routes):
        y = 1.807 - 0.253 * i
        front(1.339, y - 0.119, -0.524, 0.818, 0.009, steel)
        front(1.101, y, -0.523, 0.277, 0.171, color, "route badge")
        digits(number, 1.099, y, -0.52, 0.112, ink)
        for j in range(3):
            oval(1.309 + j * 0.047, y, -0.523, 0.024, 0.024, color if j >= i else steel, "progress", 8)
        digits(minutes, 1.543, y, -0.521, 0.137, amber)
        caption("분", 1.694, y, -0.521, 0.117, warm)
    for j in range(5):
        front(1.019 + 0.162 * j, 1.13, -0.525, 0.135, 0.013, (jade, steel)[j % 2])

    # 독립 표지판과 운행 노선. 기둥은 기존 지면에서 시작한다.
    tube((2.45, 0, 0.55), (2.45, 2.31, 0.55), 0.046, STEEL, "route pole", 12)
    tube((2.45, 0, 0.55), (2.45, 0.098, 0.55), 0.126, steel, "pole foot", 16)
    tube((2.45, 0.098, 0.55), (2.45, 0.304, 0.55), 0.074, ink, "collar", 12)
    for y in (0.542, 0.657):
        tube((2.45, y, 0.55), (2.45, y + 0.064, 0.55), 0.05, amber, "pole reflectors", 12)
    block(2.45, 2.16, 0.596, 0.72, 0.554, 0.083, navy, "stop sign")
    front(2.45, 2.016, 0.64, 0.677, 0.206, pearl)
    caption("봄길공원", 2.45, 2.016, 0.644, 0.123, navy)
    bus_icon(2.45, 2.274, 0.64, 0.238, warm, navy)
    for x in (2.236, 2.664):
        front(x, 2.274, 0.641, 0.1, 0.021, jade)
    block(2.45, 1.424, 0.608, 0.546, 0.793, 0.058, ink, "timetable")
    front(2.45, 1.424, 0.641, 0.504, 0.752, pearl)
    for i, (number, _, color) in enumerate(routes):
        y = 1.672 - 0.244 * i
        front(2.45, y, 0.643, 0.457, 0.216, color)
        digits(number, 2.425, y, 0.645, 0.128, ink)
        for sign in (-1, 1):
            stroke(2.577, y + 0.039 * sign, 2.623, y, 0.645, 0.018, ink, "direction arrow")
    # 도로 반대쪽에는 공원 산책길과 강변을 그린 두 장의 안내 패널을 단다.
    # 각 패널을 정면 기준으로 그린 뒤 묶어서 180도 돌려, 글자와 법선이 함께 뒤를 향한다.
    def landscape(x, evening):
        sky, far, near = (("#665787", "#997399", "#3d4977") if evening else
                          ("#a7dbe5", "#76b8ac", "#4b958a"))
        front(x, 1.461, 0.669, 1.711, 1.336, ink, "poster frame")
        front(x, 1.461, 0.672, 1.666, 1.29, pearl, "paper")
        front(x, 1.465, 0.675, 1.592, 1.21, sky, "sky")
        for j in range(5):
            color = (("#ecae9d", "#e69392", "#c67fa1", "#a17499", "#825f90") if evening else
                     ("#ffeed6", "#fcedd9", "#d8f0e5", "#c6ece7", "#bce6ea"))[j]
            front(x, 1.38 + 0.092 * j, 0.677, 1.59, 0.092, color)
        oval(x + 0.294, 1.681, 0.679, 0.332, 0.332, amber if evening else warm, "sun", 24)
        for j in range(9):
            h = 0.142 + 0.064 * (1 + math.sin(j * 1.58))
            cx = x - 0.69 + j * 0.173
            front(cx, 1.331 + h / 2, 0.681, 0.154, h, far, "skyline")
            for k in range(3):
                front(cx, 1.339 + k * 0.043, 0.683, 0.073, 0.016, warm if evening else mist, "window")
        front(x, 1.081, 0.687, 1.592, 0.439, near, "riverbank")
        for side in (-1, 1):
            face([(x + 0.226 * side - 0.543, 1.214, 0.689), (x + 0.226 * side + 0.543, 1.214, 0.689),
                  (x + 0.487 * side, 1.53, 0.689)], near, "hill")
        if evening:
            for j in range(11):
                front(x + 0.304 + 0.097 * math.cos(j * 2), 0.902 + 0.029 * j, 0.691,
                      0.079 + 0.013 * j, 0.013, "#ffcb99", "reflection")
            for j in range(6):
                front(x - 0.614 + j * 0.245, 1.199, 0.693, 0.041, 0.142, ink, "bridge pier")
            front(x, 1.26, 0.696, 1.59, 0.043, ink, "bridge")
            front(x, 1.285, 0.697, 1.59, 0.014, amber, "bridge lights")
        else:
            face([(x - 0.492, 0.869, 0.691), (x + 0.446, 0.869, 0.691),
                  (x + 0.141, 1.35, 0.691), (x + 0.016, 1.35, 0.691)], "#ffe1bb", "park path")
            for side in (-1, 1):
                for j in range(3):
                    cx = x + side * (0.228 + j * 0.174)
                    stroke(cx, 1.284 - 0.107 * j, cx + side * 0.031, 1.468 + 0.041 * j,
                           0.697, 0.027 + j * 0.019, bark, "tree")
                    for k in range(5):
                        blossom(cx + (k - 2) * 0.069, 1.502 + 0.037 * j + 0.047 * math.sin(k),
                                0.701 + (k + j * 5) * 0.002, 0.067 + 0.012 * j,
                                ("#ffb6c1", "#ffdacd", "#fff4ee")[(j + k) % 3])
        caption("봄길공원", x, 1.937, 0.703, 0.164, warm if evening else ink)

    block(2.45, 2.16, 0.528, 0.71, 0.525, 0.058, navy, "rear sign")
    block(2.45, 1.424, 0.541, 0.536, 0.778, 0.081, ink, "rear timetable")
    back = len(p)
    landscape(-0.956, False)
    landscape(0.956, True)
    front(-2.45, 2.157, -0.498, 0.677, 0.485, navy)
    bus_icon(-2.45, 2.267, -0.496, 0.209, pearl, navy)
    caption("봄길공원", -2.45, 2.022, -0.494, 0.118, pearl)
    for i, (number, _, color) in enumerate(routes):
        front(-2.45, 1.672 - 0.244 * i, -0.499, 0.492, 0.203, color)
        digits(number, -2.45, 1.672 - 0.244 * i, -0.497, 0.13, ink)
    for part in p[back:]:
        part["vertices"] = [(-x, y, -z) for x, y, z in part["vertices"]]
    return p
