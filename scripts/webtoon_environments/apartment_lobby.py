import math

import numpy as np

from .forms import CHARCOAL, GLASS, STEEL_LIGHT, WOOD_DARK, box, triangulate_faces


def scene_apartment_lobby():
    """아파트 공동현관. 승강기와 유리문 앞, 두 사람의 대화 자리는 그대로 비워 둔다."""
    parts = []
    ink, steel, mint = "#354454", "#638184", "#8fafaa"
    brass, straw, glow = "#c89359", "#f1c586", "#fff1bf"
    oak, walnut, ivory = "#bb7d53", "#674839", "#f5e2c7"

    def mesh(name, color, vertices, faces, smooth=False):
        parts.append(dict(shape="mesh", color=color, name=name, vertices=vertices,
                          indices=triangulate_faces(faces), smooth=smooth))

    def relief(name, color, outline, level, depth=0, axis="z"):
        # 반시계 방향 단면을 앞면, 왼쪽 벽, 바닥에 각각 맞춰 돌린다.
        def point(u, v, w):
            if axis == "x":
                return w, v, -u
            if axis == "y":
                return u, w, -v
            return u, v, w
        n = len(outline)
        vertices = [point(u, v, level) for u, v in outline]
        faces = [tuple(range(n))]
        if depth:
            vertices.extend(point(u, v, level - depth) for u, v in outline)
            faces.append(tuple(reversed(range(n, 2 * n))))
            faces.extend((i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n))
        mesh(name, color, vertices, faces)

    def panel(name, color, x, y, z, width, height, depth=0, radius=0, axis="z", square_base=False):
        u, v, level = (-z, y, x) if axis == "x" else (x, -z, y) if axis == "y" else (x, y, z)
        a, b = width / 2, height / 2
        corners = ((1, -1), (1, 1), (-1, 1), (-1, -1))
        if radius:
            rim = []
            for i, (h, k) in enumerate(corners):
                if square_base and k < 0:
                    rim.append((u + h * a, v - b))
                    continue
                for j in range(4):
                    angle = (i - 1 + j / 3) * math.pi / 2
                    rim.append((u + h * (a - radius) + radius * math.cos(angle),
                                v + k * (b - radius) + radius * math.sin(angle)))
        else:
            rim = [(u + h * a, v + k * b) for h, k in corners]
        relief(name, color, rim, level, depth, axis)

    def disc(name, color, x, y, z, r, count=16):
        relief(name, color, [(x + r * math.cos(t * math.tau / count), y + r * math.sin(t * math.tau / count))
                             for t in range(count)], z)

    def rod(name, color, start, end, r, tip=None, count=8):
        p, q = np.array(start), np.array(end)
        along = (q - p) / np.linalg.norm(q - p)
        across = np.cross(along, (0, 0, 1) if abs(along[2]) < .9 else (0, 1, 0))
        across /= np.linalg.norm(across)
        up = np.cross(along, across)
        ring = [across * math.cos(t * math.tau / count) + up * math.sin(t * math.tau / count)
                for t in range(count)]
        points = [p + v * r for v in ring] + [q + v * (r if tip is None else tip) for v in ring]
        faces = [(i, (i + 1) % count, (i + 1) % count + count, i + count) for i in range(count)]
        mesh(name, color, points, faces, True)
        mesh(name, color, points, [tuple(reversed(range(count))), tuple(range(count, 2 * count))])

    def stroke(name, color, points, z, thickness):
        # 유리 문양처럼 곡선을 따라 두께가 일정한 가는 띠.
        vertices, faces = [], []
        for i, (u, v) in enumerate(points):
            a, b = points[max(i - 1, 0)], points[min(i + 1, len(points) - 1)]
            dx, dy = b[0] - a[0], b[1] - a[1]
            scale = thickness / (2 * math.hypot(dx, dy))
            vertices.extend([(u + dy * scale, v - dx * scale, z), (u - dy * scale, v + dx * scale, z)])
            if i:
                faces.append((2 * i - 2, 2 * i, 2 * i + 1, 2 * i - 1))
        mesh(name, color, vertices, faces)

    # 돌 바닥과 바탕벽. 바닥 윗면은 0.1m, 전체 경계의 중심은 (0.0125, 0.1325)다.
    panel("stone slab", "#95877d", 0, .096, 0, 4.6, 2.6, .096, axis="y")
    tiles = ("#d9cfc3", "#dee0d7", "#e4dacc", "#decfc0", "#ded5ca")
    for j in range(4):
        for i in range(6):
            color = tiles[(2 * i + 3 * j + i * j) % 5]
            panel("limestone", color, (i - 2.5) * 4.6 / 6, .1, (j - 1.5) * .65,
                  4.6 / 6 - .003, .647, .005, axis="y")
    for z, tone, width in ((1.148, ink, .038), (1.115, brass, .009), (-.704, brass, .017)):
        panel("inlaid border", tone, 0, .1002, z, 4.58, width, axis="y")
    panel("rear wall", "#ac9481", .0125, 1.713, -1.153, 4.625, 3.274, .113)
    panel("side wall", "#e4cdb6", -2.181, 1.713, .188, 2.754, 3.274, .119, axis="x")
    for x, width in ((-1.986, .588), (.687, .456), (2.209, .232)):
        panel("travertine pier", "#c5a58d", x, 1.661, -.979, width, 3.147, .202)
        for i in range(5):
            panel("cut stone", ("#efddc8", "#e9d4bc", "#f1e0cc")[i % 3],
                  x, .414 + i * .626, -.97, width - .003, .622, .012)
        panel("kick plate", steel, x, .173, -.957, width, .144, .026)
        panel("plinth", brass, x, .25, -.948, width, .014, .03)
    for y, h, z, color in ((3.103, .402, -.944, "#eddfcc"), (3.292, .116, -.833, walnut),
                            (3.223, .048, -.807, oak), (3.161, .086, -.89, "#eabc79"),
                            (3.123, .032, -.877, glow), (3.086, .057, -.914, "#fbe2ae")):
        panel("cove", color, .0125, y, z, 4.625, h, .276)
        panel("return cove", color, -2.181 + (z + .944), y, .317, 2.49, h, .112, axis="x")

    # 모서리가 둥근 승강기 석재 포털과 금빛 간접등.
    center = -.561
    for width, top, r, z, tone in ((2.236, 2.996, .239, -1.002, walnut),
                                    (2.217, 2.983, .222, -.959, "#ab835f"),
                                    (2.157, 2.949, .213, -.946, "#f5ca89"),
                                    (2.133, 2.932, .199, -.94, "#fff1c8"),
                                    (2.101, 2.918, .196, -.936, "#c1976a"),
                                    (2.049, 2.888, .174, -.929, "#485865"),
                                    (2.005, 2.865, .162, -.925, "#2a3d4b")):
        panel("lift arch", tone, center, (top + .103) / 2, z, width, top - .103, .173 if z == -1.002 else .05, r, square_base=True)
    panel("lift shadow", ink, center, 1.28, -.921, 1.989, 2.35, .02)
    for s in (-1, 1):
        x = center + .484 * s
        panel("brushed door", "#a6bac4", x, 1.253, -.914, .954, 2.254, .016)
        # 세로 반사광을 나누고, 문 중앙은 인물 뒤에서 명암이 급하게 바뀌지 않게 한다.
        for j in range(20):
            strength = math.sin(.47 * j + s * 1.75)
            rgb = (round(179 + strength * 13), round(193 + strength * 11), round(198 + strength * 7))
            panel("satin reflection", "#%02x%02x%02x" % rgb,
                  x + (j - 9.5) * .0475, 1.254, -.912, .0475, 2.249)
        for t, shade in ((-.465, "#dae2dd"), (.465, steel)):
            panel("door seam", shade, x + t, 1.254, -.909, .008, 2.246)
        panel("sill", steel, x, .15, -.904, .953, .045, .017)
        for j in range(3):
            line = [(x + (i / 24 - .5) * .903, .46 + .07 * j + .105 * math.sin(.147 * i + s * 2.1 + .4 * j))
                    for i in range(25)]
            stroke("water etching", ("#e9e1c9", "#879da8", "#f5d9a9")[j], line, -.901 + .001 * j, .012)
        panel("guide", "#f7ce98", center + s * .987, 1.314, -.899, .012, 2.328, .033)
    panel("lift lintel", "#596b71", center, 2.45, -.898, 1.941, .099, .043, .04)
    panel("lift light", glow, center, 2.426, -.887, 1.845, .029, .015, .012)
    panel("indicator frame", brass, center, 2.675, -.898, .621, .274, .044, .076)
    panel("smoked glass", "#142a39", center, 2.675, -.891, .597, .251, .016, .064)
    for i in range(2):
        x, y = center - .143, 2.625 + i * .056
        stroke("up", ("#d78f4d", "#ffe0a4")[i], [(x - .066, y), (x, y + .051), (x + .066, y)], -.884, .026)
    stroke("one", glow, [(center + .005, 2.713), (center + .054, 2.748), (center + .054, 2.602)], -.886, .023)
    for x, y, w, h in ((.136, 2.675, .019, .146), (.17, 2.745, .09, .02), (.165, 2.685, .069, .017)):
        panel("floor", straw, center + x, y, -.883, w, h)
    # 푸시 버튼은 출입구 옆 바닥 표시 뒤에 둔다.
    panel("call station", "#a07851", .69, 1.312, -.951, .183, .604, .038, .061)
    panel("call plate", ink, .69, 1.312, -.944, .163, .58, .016, .053)
    for j, y in enumerate((1.197, 1.39)):
        for radius, tint, z in ((.055, brass, -.936), (.044, "#f0dcb8", -.933), (.036, steel, -.929)):
            disc("call button", tint, .69, y, z, radius)
        stroke("arrow", glow, [(.669, y), (.69, y + (.018 if j else -.018)), (.711, y)], -.923, .009)

    for side in (-1, 1):
        for i in range(9):
            panel("lintel rib", "#415659", center + side * (.397 + i * .061), 2.667, -.916,
                  .018, .228 - max(i - 6, 0) * .012, .016)

    # 단지 산책로를 향해 열린 유리문. 하늘, 아파트, 조경과 유리 표식을 다른 깊이에 둔다.
    panel("door recess", ink, 1.506, 1.523, -1.109, 1.208, 2.846, .069)
    for i, tone in enumerate(("#ffe9ce", "#fce8d3", "#f9e9dc", "#eee2dc", "#e4e2de", "#d8e1e2",
                              "#cfe0e6", "#c2dbe5", "#b6d6e7", "#abcee3", "#a2cbe0", "#9ac6de")):
        panel("sky", tone, 1.507, 1.028 + i * .126, -1.099, 1.15, .126)
    for x, y, width in ((1.187, 2.132, .406), (1.28, 2.164, .227), (1.714, 1.956, .306)):
        panel("cloud", "#fff8e4", x, y, -1.095, width, .051, radius=.023)
    disc("evening sun", "#fff9d4", 1.303, 1.902, -1.094, .113, 32)
    for i, (x, w, top) in enumerate(((1.066, .236, 1.781), (1.289, .195, 1.287),
                                      (1.553, .297, 1.484), (1.887, .342, 1.81))):
        z = -1.087 + .004 * i
        panel("distant apartment", ("#9bb4c9", "#7799b6", "#c6c9ce", "#97b4c7")[i],
              x, (.895 + top) / 2, z, w, top - .895)
        panel("balcony sun", "#d9d3c9", x - .345 * w, (.89 + top) / 2, z + .001, .31 * w, top - .89)
        panel("rooftop", "#b8c5cf", x + .026, top + .022, z, .55 * w, .052)
        for j in range(int((top - .93) / .09)):
            for k in range(2):
                color = ("#fff2d6", "#869fb7", "#e6edf0", "#ebdbcb")[(j + k * 2 + i) % 4]
                panel("balcony", color, x + w * (.24 * k + .012), top - .067 - .09 * j,
                      z + .002, .15 * w, .044)
    panel("plaza", "#d3bca5", 1.509, .527, -1.067, 1.153, .846)
    for i in range(5):
        panel("paving", "#e8dcce", 1.507, .224 + i * .227 - .016 * i * i, -1.06, 1.144, .024 - .003 * i)
    for u, end, shade in ((.945, 1.37, "#8fa879"), (2.075, 1.61, "#668d77")):
        bank = [(u, .421), (end, .878), (u, .931)]
        relief("garden", shade, bank if end > u else bank[::-1], -1.051)
    for i in range(9):
        x = 1.021 + i * .119
        disc("canopy", ("#88aa8b", "#84a4a0", "#89afa3")[i % 3],
             x, .997 + .071 * math.cos(i * 1.58), -1.049 + .001 * i, .076 if i in (0, 8) else .12, 11)
    for i in range(6):
        x = 1.003 + i * .199
        panel("rail", "#6e8793", x, .927, -1.037, .011, .237)
    panel("rail", "#728895", 1.507, 1.026, -1.033, 1.128, .021)
    stroke("tree trunk", "#7c7172", [(1.938, .642), (1.852, 1.202), (1.863, 1.549),
                                     (1.777, 1.814), (1.757, 2.237)], -1.026, .047)
    for i, (y, x, top) in enumerate(((1.228, 1.627, 1.82), (1.417, 2.061, 1.791), (1.731, 1.47, 2.091),
                                     (1.802, 1.913, 2.193), (1.974, 1.617, 2.237))):
        base = 1.85 if i < 2 else 1.78
        stroke("flowering branch", "#827272", [(base, y), ((base + x) / 2, y + .182),
                                               (x, top - .096), (x, top)], -1.021 + .001 * i, .019)
    for i, (x, y, r) in enumerate(((1.928, 2.297, .137), (1.745, 2.258, .173), (1.58, 2.259, .141),
                                  (1.398, 2.178, .109), (1.568, 2.116, .152), (1.723, 2.091, .114),
                                  (1.892, 2.144, .139), (1.934, 1.943, .123), (1.643, 1.876, .11),
                                  (1.54, 1.802, .073), (1.724, 1.799, .063), (1.968, 1.78, .087))):
        for j, tone in enumerate((("#d99797", "#dfaaa4", "#dc9e9c")[i % 3], "#f6c1b5", "#ffdbca")):
            disc("cherry blossom", tone, x - .013 * j, y + .019 * j, -1.015 + .001 * i + .0003 * j,
                 r * (1 - .22 * j), 11)
        for j in range(5):
            t = i * 2.4 + j * 1.2
            u = x + .66 * r * math.cos(t)
            v = y + .71 * r * math.sin(t)
            disc("flowers", ("#fbc9b8", "#ffe2d5", "#f4b6ae")[j % 3], u, v,
                 -1.001 + .00025 * i + .00004 * j, r * (.18 + .045 * j), 9)
    for i in range(12):
        x, y = 1.502 + .425 * math.cos(i * 1.19), 1.155 + i * .052
        relief("petal", "#ffead7", [(x - .017, y + .012), (x + .006, y - .012),
                                    (x + .017, y - .009), (x, y + .013)], -.996)

    # 자동문 레일, 장식띠와 출입 통화 장치.
    for x in (.936, 2.071):
        panel("door frame", ink, x, 1.491, -.941, .071, 2.777, .167)
        panel("door glint", "#bbd5d7", x - .016, 1.49, -.938, .009, 2.724)
    for y, h in ((.158, .101), (2.46, .095), (2.858, .146)):
        panel("head rail", ink, 1.51, y, -.935, 1.212, h, .164)
        panel("stainless trim", STEEL_LIGHT, 1.51, y + h * .245, -.929, 1.13, .018, .01)
    panel("transom", "#3a6669", 1.505, 2.646, -.958, 1.07, .304, .136)
    for i in (-1, 1):
        panel("address rule", straw, 1.504 + i * .374, 2.645, -.951, .199, .01)
        x = 1.424 + i * .123
        stroke("building one", glow, [(x - .036, 2.681), (x, 2.722), (x, 2.565)], -.945, .022)
    panel("building zero", glow, 1.415, 2.645, -.95, .103, .167, radius=.046)
    panel("number counter", "#3a6669", 1.415, 2.645, -.943, .066, .13, radius=.031)
    for x, y in ((.999, 1.939), (1.63, .535), (1.778, 1.47)):
        for j, thickness in ((0, .026), (1, .009)):
            u = x + j * .049
            stroke("glass streak", "#f5edd9", [(u, y), (u + .177, y + .292)], -.975, thickness)
    # 단지 이름이나 로고 대신 동 번호만 새긴다.
    stroke("dong", glow, [(1.738, 2.727), (1.62, 2.727), (1.62, 2.692),
                           (1.738, 2.692)], -.949, .016)
    panel("dong", glow, 1.679, 2.644, -.944, .151, .014)
    panel("dong", glow, 1.679, 2.656, -.943, .015, .032)
    disc("dong", glow, 1.679, 2.592, -.946, .037)
    disc("dong counter", "#3a6669", 1.679, 2.592, -.943, .023)
    panel("door stile", "#587177", 1.481, 1.309, -.964, .035, 2.211, .042)
    panel("glass safety stripe", GLASS, 1.515, 1.068, -.952, 1.099, .064)
    for i in range(15):
        disc("safety dot", ivory, 1.007 + .07 * i, 1.131, -.95, .01, 8)
    for x in (1.435, 1.527):
        rod("brass pull", brass, (x, .862, -.841), (x, 1.467, -.841), .017, count=10)
        for y in (.909, 1.424):
            rod("pull bracket", steel, (x, y, -.978), (x, y, -.833), .022)
    panel("intercom", CHARCOAL, 2.21, 1.419, -.901, .193, .558, .077, .037)
    panel("reader", "#1b3645", 2.21, 1.419, -.892, .173, .53, .016, .025)
    disc("reader lens", steel, 2.21, 1.623, -.888, .035)
    disc("lens", "#151f29", 2.21, 1.624, -.886, .021)
    disc("lens reflection", ivory, 2.202, 1.63, -.884, .007, 8)
    panel("display", "#75cec7", 2.21, 1.528, -.886, .133, .052)
    for i in range(4):
        for j in range(3):
            disc("keypad", ivory if i < 3 else mint, 2.159 + j * .051, 1.449 - .055 * i, -.885, .013, 10)
    panel("speaker", brass, 2.21, 1.209, -.883, .094, .012)

    # 입구 안쪽 우편함. 실제 우편 투입구와 반송 편지, 아래쪽은 택배를 받는 칸이다.
    panel("parcel plinth", ink, -1.788, .104, .737, 1.656, .208, .512, axis="x")
    panel("cabinet sides", walnut, -1.757, 1.201, .737, 1.639, 2.018, .438, axis="x")
    panel("inset", ink, -1.745, 1.188, .737, 1.58, 1.956, .027, axis="x")
    panel("cap", oak, -1.688, 2.241, .74, 1.641, .081, .49, axis="x")
    panel("underlight", glow, -1.694, 2.197, .738, 1.569, .014, .032, axis="x")
    for i in range(4):
        for j in range(4):
            z = .16 + i * .385
            y = .925 + j * .343
            tint = ("#649187", "#73988f", "#99b9ac", "#aac2b5")[j]
            panel("mail door", tint, -1.721, y, z, .374, .331, .035, .018, "x")
            panel("lip", "#c6d4c0", -1.706, y + .113, z, .316, .013, .02, axis="x")
            panel("slot", "#263b43", -1.709, y + .076, z, .301, .035, .015, axis="x")
            panel("brass label", brass, -1.705, y - .016, z + .052, .163, .078, .02, axis="x")
            panel("label card", ivory, -1.701, y - .011, z + .052, .139, .056, axis="x")
            panel("address", steel, -1.699, y - .011, z + .067, .083, .01, axis="x")
            rod("mail lock", straw, (-1.736, y - .025, z - .118), (-1.691, y - .025, z - .118), .028)
            panel("keyway", ink, -1.689, y - .023, z - .118, .008, .026, axis="x")
            if (i, j) in ((1, 2), (2, 3), (3, 2)):
                relief("envelope", ivory, [(-z - .119, y + .074), (-z + .119, y + .074),
                                            (-z + .092, y + .179), (-z - .12, y + .156)], -1.69, axis="x")
                relief("stamp", "#bd846a", [(-z + .042, y + .133), (-z + .074, y + .136),
                                            (-z + .069, y + .165), (-z + .037, y + .162)], -1.688, axis="x")
    for i in range(2):
        z = .345 + .771 * i
        panel("parcel door", "#417672", -1.683, .483, z, .756, .515, .042, .029, "x")
        panel("pull", ink, -1.659, .61, z, .406, .057, .031, .018, "x")
        panel("pull trim", straw, -1.656, .622, z, .375, .009, axis="x")
        panel("locker panel", ink, -1.666, .462, z, .199, .11, .026, .018, "x")
        panel("locker light", "#a7d5bf", -1.66, .462, z, .14, .035, axis="x")
    # 입주자 게시판과 나무살 벽. 액자와 벽 사이를 띄워 그림자가 떨어진다.
    for i in range(15):
        panel("oak batten", "#ba845f", -2.159, 2.701, .006 + i * .104, .057, .842, .026, axis="x")
    panel("bulletin frame", walnut, -2.093, 1.605, -.52, .843, 1.278, .115, .043, "x")
    panel("bulletin", "#427774", -2.085, 1.605, -.52, .786, 1.214, .017, .031, "x")
    panel("notice header", straw, -2.079, 2.092, -.52, .372, .044, axis="x")
    for j, (y, z, color) in enumerate(((1.745, -.35, ivory), (1.745, -.702, "#e2eddc"),
                                        (1.295, -.35, "#f6dba4"), (1.295, -.702, "#f8ecdc"))):
        panel("flyer", color, -2.071, y, z, .298, .395, .01, axis="x")
        panel("pin", "#c86949", -2.066, y + .171, z, .027, .038, .01, axis="x")
        panel("subject", "#b67b56", -2.065, y + .105, z, .167, .03, axis="x")
        for i in range(4):
            width = .147 + .037 * ((i + j) % 3)
            panel("printed lines", "#8ea5a4", -2.065, y + .025 - .047 * i, z + .113 - width / 2,
                  width, .011, axis="x")
    panel("wainscot", steel, -2.149, .514, -.523, .866, .823, .064, axis="x")
    panel("chair rail", brass, -2.117, .919, -.516, .892, .041, .068, axis="x")
    # 승강기 옆에 담긴 산수화. 같은 유리문 너머의 해질녘 색을 이어 간다.
    panel("art frame", walnut, -1.91, 1.727, -.913, .376, .753, .07, .023)
    panel("picture mat", ivory, -1.91, 1.727, -.904, .347, .72, .013)
    panel("sunset", "#e5bb92", -1.91, 1.727, -.896, .303, .643)
    disc("sun", "#fff2c3", -1.864, 1.867, -.891, .067, 24)
    for j, color in enumerate(("#a47a68", "#728c84", "#315a5b")):
        for i in range(10):
            def edge(k):
                return 1.762 - .102 * j + .084 * math.sin(.53 * k + 1.941 * j)
            u = -2.061 + .0302 * i
            relief("hills", color, [(u, 1.406), (u + .0302, 1.406), (u + .0302, edge(i + 1)),
                                     (u, edge(i))], -.884 + .001 * j)
    rod("art lamp", brass, (-2.076, 2.179, -.827), (-1.751, 2.179, -.827), .024, count=10)
    for x in (-2.041, -1.78):
        rod("art bracket", brass, (x, 2.17, -.975), (x, 2.18, -.83), .012)

    # 집성목 좌판 아래로 다리를 꺾어 넣어 배우의 발끝까지 보이게 한다.
    for x in (.669, 1.78):
        for z, tilt in ((.773, -.036), (1.035, .036)):
            rod("rubber foot", ink, (x, .1, z + tilt), (x, .132, z + tilt), .032, count=10)
            rod("leg", "#496765", (x, .123, z + tilt), (x, .352, z), .026, count=10)
            rod("ferrule", brass, (x, .128, z + tilt), (x, .154, z + .9 * tilt), .03, count=10)
        rod("leg rail", ink, (x, .347, .747), (x, .347, 1.072), .029)
        rod("cross brace", steel, (x, .233, .769), (x, .233, 1.041), .016)
    for z in (.754, 1.055):
        panel("bench rail", WOOD_DARK, 1.227, .349, z, 1.354, .069, .034, .028)
    for i in range(6):
        z = .739 + i * .066
        panel("ash slat", ("#d89f69", "#cc8953", "#d69961")[i % 3],
              1.225, .424, z, 1.429, .061, .051, .018, "y")
        for x in (.67, 1.78):
            rod("inset screw", walnut, (x, .42, z), (x, .425, z), .007, count=6)
    parts.append(box(1.254, .519, .907, .389, .19, .321, "#bf8356", name="parcel"))
    panel("packing tape", "#ebbd80", 1.254, .6149, .907, .355, .063, axis="y")
    panel("tape end", "#e1b67a", 1.254, .564, 1.0685, .056, .087)
    panel("shipping label", ivory, 1.207, .6158, .894, .148, .123, axis="y")
    for i in range(8):
        panel("waybill", ink, 1.162 + .013 * i, .6166, .921, .004 + .002 * (i % 3), .036, axis="y")

    for x in (1.121, 1.166):
        panel("parcel mark", walnut, x, .499, 1.069, .008, .041)
        relief("upright", walnut, [(x - .015, .515), (x + .015, .515), (x, .533)], 1.0695)
    panel("parcel line", walnut, 1.143, .472, 1.069, .076, .006)
    panel("corner label", ivory, 1.366, .497, 1.069, .111, .077)
    for i in range(9):
        panel("bar", ink, 1.321 + .011 * i, .503, 1.07, .003 + .002 * (i % 3), .036)

    # 넓게 휘는 잎 한 장씩을 접는다. 왼쪽 인물의 실루엣 쪽은 낮고 짧게 잡는다.
    cx, cz = -.675, 1.015
    for low, high, r0, r1, color in ((.1, .153, .127, .127, "#55443d"),
                                    (.149, .186, .123, .144, "#b2845c"),
                                    (.175, .452, .139, .194, "#c98b6e"),
                                    (.199, .441, .149, .198, "#e9d8bb"),
                                    (.426, .466, .203, .201, "#b88167"),
                                    (.453, .496, .202, .205, ivory),
                                    (.491, .502, .181, .181, "#604638")):
        rod("ceramic pot", color, (cx, low, cz), (cx, high, cz), r0, r1, 28)
    for i in range(26):
        theta = math.tau * i / 26
        u, v = math.cos(theta), math.sin(theta)
        rod("flute", "#f0dfbc", (cx + .149 * u, .202, cz + .149 * v),
            (cx + .195 * u, .431, cz + .195 * v), .005, .008, 5)
    for i in range(16):
        a = i * 2.4
        d = .116 + .022 * (i % 3)
        x, z = cx + math.cos(a) * d, cz + math.sin(a) * d
        r = .008 + .003 * (i % 3)
        rod("gravel", ("#ab7252", "#8e654d", "#debc8d")[i % 3],
            (x, .499, z), (x, .51, z), r * 1.27, r * .68, 6)
    for i in range(15):
        theta = 2.4 * i
        u, v = math.cos(theta), math.sin(theta)
        reach = (.142 + (i * 5 % 7) * .026) * (1 - max(0, u) * .23)
        height = .317 + (i * 3 % 7) * .042
        bend = 1.88 + .086 * (i % 5)
        start = (cx + .077 * u, .606, cz + .077 * v)
        rod("petiole", "#63885e", (cx + .041 * u, .492, cz + .041 * v), start, .008, .005, 6)
        def leaf(t):
            along = reach * (t ** 1.34)
            return (start[0] + u * along, start[1] + height * math.sin(t * bend), start[2] + v * along)
        for sign, tint in ((1, ("#7fa369", "#90ad71", "#639578")[i % 3]),
                           (-1, ("#418068", "#336961", "#5f906e")[i % 3])):
            vertices, faces = [], []
            for j in range(9):
                t = j / 8
                x, y, z = leaf(t)
                span = (.047 + .007 * (i % 4)) * (.035 + math.sin(math.pi * t) ** .8)
                vertices.extend([(x, y, z), (x + sign * v * span, y - .46 * span, z - sign * u * span)])
                if j:
                    faces.append((2 * j - 2, 2 * j, 2 * j + 1, 2 * j - 1))
            front = faces if sign > 0 else [face[::-1] for face in faces]
            mesh("curved leaf", tint, vertices, front, True)
            underside = [(x, y - .002, z) for x, y, z in vertices]
            mesh("leaf underside", "#407766" if sign > 0 else "#568866",
                 underside, [face[::-1] for face in front], True)
    return parts
