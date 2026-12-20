"""유적 안뜰의 별빛 분수와 화단. 좌표는 Blender의 Z축 위, 미터 단위다.

기둥과 아치의 원래 위치를 따르며 물과 광석은 불투명한 정점색으로 그린다.
손으로 고른 면의 밝기 차이가 환경맵이 없는 뷰어에서도 보이게 한다.
"""
from __future__ import annotations

from contextlib import contextmanager
from functools import cache
from math import cos, sin, sqrt, tau
from typing import NamedTuple


class Point(NamedTuple):
    x: float
    y: float
    z: float

    def __add__(self, other):
        return Point(self.x + other.x, self.y + other.y, self.z + other.z)

    def __sub__(self, other):
        return Point(self.x - other.x, self.y - other.y, self.z - other.z)

    def __mul__(self, k):
        return Point(self.x * k, self.y * k, self.z * k)

    def cross(self, v):
        return Point(self.y*v.z - self.z*v.y, self.z*v.x - self.x*v.z, self.x*v.y - self.y*v.x)

    def unit(self):
        return self * (1 / sqrt(self.x**2 + self.y**2 + self.z**2))


ORIGIN = Point(0, 0, 0)
UP = Point(0, 0, 1)
FRONT = -0.845
FOUNTAIN_MESH = "Rune fountain and garlands"
GOLD = ("A75E3A", "FFE493", "FFF0B8", "BD763E", "77403C")
SPRAY = ("2F85A8", "85E6E5", "F0FFFB", "72DBE7", "267399")
BRANCH = ("254739", "6F9052", "496F49", "163A35")
ENAMEL = ("FFE59E", "FFFCEC", "FDD588", "FFFAEB")


def radial(angle, radius=1, z=0):
    return Point(radius * cos(angle), radius * sin(angle), z)


@cache
def linear(hex_color):
    values = [int(hex_color[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x < 0.04045 else ((x + 0.055) / 1.055)**2.4 for x in values) + (1.,)


class Surface:
    """같은 광택과 방출색을 가진 닫힌 곡면을 모은다."""

    def __init__(self, name, roughness, metallic=0., emission=(0., 0., 0.)):
        self.name = name
        self.vertices = []
        self.colors = []
        self.facets = {}
        self.faces = []
        self.roughness, self.metallic = roughness, metallic
        self.emission = emission

    def rows(self, rows, loop=False, tips=None):
        """이웃한 단면을 꿰맨다. 고리 모양은 양 끝을 잇고 나머지는 마개를 붙인다."""
        start = len(self.vertices)
        n = len(rows[0])
        for row in rows:
            if len(row) != n:
                raise ValueError(f"{self.name}의 단면마다 같은 수의 점이 필요합니다.")
            for point, color in row:
                self.vertices.append(point)
                self.colors.append(linear(color))
        end = len(self.vertices) - n
        for i in range(start, end + int(loop), n):
            next_row = start if i == end else i + n
            for j in range(n):
                k = (j+1) % n
                self.faces.append((i+j, i+k, next_row+k))
                self.faces.append((i+j, next_row+k, next_row+j))
        if tips:
            # 잎의 앞뒤를 한 점으로 모아 잎끝에서 거의 겹치는 삼각형을 없앤다.
            first = len(self.vertices)
            for point, color in tips:
                self.vertices.append(point)
                self.colors.append(linear(color))
            for i in range(n):
                j = (i+1) % n
                self.faces.append((first, start+j, start+i))
                self.faces.append((first+1, end+i, end+j))
        elif not loop:
            for i in range(1, n-1):
                self.faces.append((start, start+i+1, start+i))
                self.faces.append((end, end+i, end+i+1))

    def lathe(self, profile, sides=48, center=ORIGIN, loop=False):
        self.rows([[(center + radial(tau*i/sides, r, z), color) for i in range(sides)]
                   for r, z, color in profile], loop)

    def cord(self, path, radius, palette=GOLD):
        """직전 단면의 축을 새 접선에 수직으로 옮겨 줄기의 밝은 면이 뒤집히지 않게 한다."""
        rows = []
        loop = path[0] == path[-1]
        if loop:
            path = path[:-1]
        prior = None
        for i, p in enumerate(path):
            prev = path[i-1] if i or loop else p
            after = path[(i+1) % len(path)] if i+1 < len(path) or loop else p
            tangent = (after-prev).unit()
            if prior is None:
                ref = UP if abs(tangent.z) < .9 else Point(0, 1, 0)
                u = ref.cross(tangent).unit()
            else:
                # 90도 모서리에서도 축이 접선에 포개지지 않게 두 접선 사이의 최단 회전을 적용한다.
                axis = prior.cross(tangent)
                turn = axis.cross(u)
                u = (u + turn + axis.cross(turn)*(1/(1+sum(a*b for a, b in zip(prior, tangent))))).unit()
            cross = tangent.cross(u)
            prior = tangent
            r = radius[i] if isinstance(radius, list) else radius
            rows.append([(p + u*(r*cos(j*tau/len(palette))) + cross*(r*sin(j*tau/len(palette))), c)
                         for j, c in enumerate(palette)])
        self.rows(rows, loop)


class glTF2ExportUserExtension:
    """석재의 노멀 맵에만 탄젠트가 필요하다. 분수의 칸별 고정 UV에는 접선이 없다."""
    is_critical = True

    def gather_mesh_hook(self, mesh, *args):
        if mesh.name != FOUNTAIN_MESH:
            return
        for primitive in mesh.primitives:
            if primitive.material.normal_texture is None:
                primitive.attributes.pop("TANGENT", None)


@contextmanager
def fountain_export():
    """Blender가 glTF 확장을 찾는 메모리상의 모듈 목록에 내보낼 때만 참여한다."""
    import bpy
    preferences = bpy.context.preferences
    if __name__ in preferences.addons:
        yield
        return
    dirty = preferences.is_dirty
    entry = preferences.addons.new()
    try:
        entry.module = __name__
        yield
    finally:
        preferences.addons.remove(entry)
        preferences.is_dirty = dirty


def palette_data(groups):
    """중심을 정확히 표현할 수 있는 2의 거듭제곱 너비로 한 줄 팔레트를 만든다."""
    width = 1 << (len(groups) - 1).bit_length()
    pbr = []
    glow = []
    for i in range(width):
        part = groups[min(i, len(groups)-1)]
        pbr.extend((1., part.roughness, part.metallic, 1.))
        # 8비트 이미지의 pixels는 저장할 sRGB 값, 재질의 방출색은 선형 RGB다.
        glow.extend(12.92*v if v <= .0031308 else 1.055*v**(1/2.4) - .055 for v in part.emission)
        glow.append(1.)
    return width, pbr, glow


def palette_geometry(groups, width):
    # 면의 세 꼭짓점이 같은 칸의 중앙을 가리킨다. 실제 색은 면 모서리마다 독립적으로 유지한다.
    points, faces, colors, uv = [], [], [], []
    for i, group in enumerate(groups):
        offset = len(points)
        points.extend(group.vertices)
        uv.extend([(i + .5)/width, .5] * (3*len(group.faces)))
        for face_index, (a, b, c) in enumerate(group.faces):
            faces.append((a+offset, b+offset, c+offset))
            colors.extend(group.facets.get(face_index) or (group.colors[a], group.colors[b], group.colors[c]))
    return points, faces, colors, uv


def palette_texture(tree, name, pixels, space):
    import bpy
    image = bpy.data.images.new(name, len(pixels)//4, 1, alpha=False)
    image.colorspace_settings.name = space
    image.pixels.foreach_set(pixels)
    image.update()
    image.file_format = "PNG"
    image.pack()
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = image
    node.interpolation = "Closest"
    node.extension = "EXTEND"
    return node.outputs["Color"]


def fountain_object(groups):
    import bpy
    width, pbr, glow = palette_data(groups)
    points, faces, colors, uv = palette_geometry(groups, width)
    mesh = bpy.data.meshes.new(FOUNTAIN_MESH)
    mesh.from_pydata(points, [], faces)
    mesh.polygons.foreach_set("use_smooth", [True] * len(faces))
    tint = mesh.color_attributes.new(name="Tint", type="BYTE_COLOR", domain="CORNER")
    tint.data.foreach_set("color", [v for rgba in colors for v in rgba])
    mesh.uv_layers.new(name="Palette").data.foreach_set("uv", uv)
    mesh.update()
    material = bpy.data.materials.new(FOUNTAIN_MESH)
    material.use_nodes = True
    tree = material.node_tree
    shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    vertex = tree.nodes.new("ShaderNodeVertexColor")
    vertex.layer_name = "Tint"
    tree.links.new(vertex.outputs["Color"], shader.inputs["Base Color"])
    channels = tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(palette_texture(tree, "Rune surface", pbr, "Non-Color"), channels.inputs["Color"])
    tree.links.new(channels.outputs["Green"], shader.inputs["Roughness"])
    tree.links.new(channels.outputs["Blue"], shader.inputs["Metallic"])
    tree.links.new(palette_texture(tree, "Rune light", glow, "sRGB"), shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value = 1.
    mesh.materials.append(material)
    obj = bpy.data.objects.new(FOUNTAIN_MESH, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def trim(gold, radius, height, thickness, center=ORIGIN, sides=48):
    gold.lathe([(radius, height-thickness, "854536"), (radius+thickness, height, "EBB760"),
                (radius, height+thickness, "FFF0B2"), (radius-thickness, height, "AA673F")],
               sides, center, loop=True)


def droplet(surface, center, r, h, colors=("2C95C9", "90E8F0", "F2FFEF")):
    surface.lathe([(r*0.43, -h, colors[0]), (r, -h*0.13, colors[1]), (r*0.25, h, colors[2])],
                  5, center)


def pool(stone, gold):
    # 회청색 대리석의 단을 밝은 턱과 그 아래 어두운 홈으로 분리한다.
    stone.lathe([(1.30, .145, "303649"), (1.36, .184, "515873"), (1.36, .263, "7B8298"),
                 (1.30, .317, "D9D7D4"), (1.20, .32, "A0ADBE"), (1.17, .35, "9496A9"),
                 (1.16, .41, "525770"), (1.06, .425, "363552"), (1.06, .48, "4A4665"),
                 (1.14, .545, "656A88"), (1.22, .575, "9DA8BE"), (1.224, .674, "D6D6DA"),
                 (1.235, .735, "FCEFD9"), (1.08, .74, "FFEDCC"), (1.06, .69, "97CCCD"),
                 (1.02, .528, "2D5F78")], 64)
    for radius, z, width in ((1.36, .26, .014), (1.166, .371, .021), (1.21, .573, .017),
                             (1.234, .72, .021), (1.078, .736, .014)):
        trim(gold, radius, z, width, sides=64)
    # 줄기는 연꽃처럼 벌어져 위쪽 물받이를 떠받친다.
    stone.lathe([(.53, .52, "4E4967"), (.52, .697, "675779"), (.465, .77, "EDE6D7"),
                 (.37, .78, "E4DBD8"), (.324, .857, "847A9D"), (.293, .956, "3B425F"),
                 (.213, 1.245, "585884"), (.239, 1.336, "A2C2CA"), (.34, 1.412, "FFF2DD"),
                 (.354, 1.46, "CAC0BA"), (.468, 1.53, "4E4B79"), (.566, 1.662, "48608A"),
                 (.576, 1.723, "A9CCE2"), (.507, 1.74, "E4D9E9"), (.492, 1.646, "86CAD6")], 32)
    for r, z, thickness in ((.466, .767, .024), (.318, .865, .017), (.253, 1.35, .023),
                            (.359, 1.441, .029), (.57, 1.672, .021), (.57, 1.727, .022)):
        trim(gold, r, z, thickness, sides=32)


def prism(gem, center, width, height, phase, small=False):
    # 중앙의 평평한 면에 음각 무늬를 올리고, 위아래는 반 칸씩 엇갈려 깎는다.
    n = 6 if small else 8
    profile = [(.06, 0., 0.), (.86, .21, -.5), (1., .64, -.5), (.62, .8, 0.), (.041, 1., .5)]
    colors = ("5441AC", "9455EA", "472A94", "A077EF", "2E438E", "5077DA", "BA7EF7", "6632AB")
    ice = ("2274AA", "6BEEE6", "2EAAF3", "BAF7FF", "486ED7", "B9FFFC")
    rows = []
    for j, (r, z, shift) in enumerate(profile):
        row = []
        for i in range(n):
            color = ice[(i+j) % len(ice)] if small else colors[(i+j*3) % n]
            row.append((center + radial(phase + tau*(i+shift)/n, width*r, height*z), color))
        rows.append(row)
    first = len(gem.faces)
    gem.rows(rows)
    if small:
        return
    # 공유하는 꼭짓점도 면마다 반사색이 달라야 한다. 삼각면 안에서만 아래쪽 물빛과
    # 윗부분의 하이라이트를 보간해 회전할 때도 컷이 선명하게 남는다.
    for j in range(4):
        for i, dark in enumerate(colors):
            light = colors[(i+3) % n]
            reflection = ice[i % len(ice)]
            gradients = (
                ((reflection, "DAFFFF", light), (reflection, dark, "38D6EC")),
                ((dark, reflection, light), (reflection, dark, colors[(i+1) % n])),
                ((dark, light, "FEC5FF"), (light, "CFA6FF", dark)),
                ((light, dark, "DDEAFF"), (light, "FFF7FF", "FFF4D5")),
            )
            for k, tint in enumerate(gradients[j]):
                gem.facets[first + 2*(j*n+i) + k] = tuple(map(linear, tint))


def inscription(gold, gem, z, width, height):
    # 네 방위의 보석면에 맞춰 별 모양 각인과 작은 빛점을 배치한다.
    for i in range(4):
        a = FRONT + i*tau/4
        side = radial(a+tau/4)
        def mark(x, t):
            r = width*(.86 + .14*t)*cos(tau/16)
            return radial(a, r+.008, z + height*(.21 + .43*t)) + side*x
        gold.cord([mark(x, t) for x, t in ((0, .13), (.12, .48), (0, .87), (-.12, .48), (0, .13))],
                  .01, ("C16442", "FFF3C8", "FFCC64", "BA7439"))
        gem.cord([mark(0, t) for t in (.30, .48, .70)], [.006, .037, .006], ENAMEL)
        gem.cord([mark(x, .48) for x in (-.08, 0., .08)], [.005, .026, .005], ENAMEL)
        for t in (.06, .94):
            droplet(gem, mark(0, t), .021, .024, ("FFA752", "FFFFC0", "FFFFF4"))


def star_crown(gold, gem):
    prism(gem, UP * 1.725, .43, 1.51, FRONT)
    inscription(gold, gem, 1.725, .43, 1.51)
    # 이중 아치와 작은 마름모 장식 사이로 보석 전체의 실루엣이 보인다.
    side = radial(FRONT+tau/4)
    back = radial(FRONT, -.15)
    for sign in (-1, 1):
        for span, thickness in ((.83, .029), (.748, .013)):
            points = []
            for j in range(25):
                t = j / 24
                x = span * (sin(tau*t/2) + .085*sin(tau*t))
                points.append(back + side*(sign*x) + UP*(1.43+2.13*t))
            gold.cord(points, thickness)
        for j in (5, 8, 12, 16, 19):
            t = j/24
            x = .79 * (sin(tau*t/2) + .085*sin(tau*t))
            bead = back + side*(x*sign) + UP*(1.43+2.13*t)
            droplet(gold, bead, .048, .052, GOLD)
            if j == 12:
                prism(gem, bead + side*(.061*sign) - UP*.114, .051, .228, FRONT, True)
    summit = back + UP*3.536
    prism(gem, summit, .106, .321, FRONT, True)
    gold.cord([summit + side*t + UP*z for t, z in ((0, -.056), (.155, .117), (0, .342),
                                                 (-.155, .117), (0, -.056))], .017)
    for i in range(8):
        a = FRONT + tau*i/8
        stem = [radial(a, r, z) for r, z in ((.335, 1.419), (.47, 1.526), (.556, 1.703),
                                               (.447, 1.865), (.367, 1.983))]
        gold.cord(stem, [.032, .054, .042, .025, .017])
        droplet(gold, stem[-1], .039, .057, GOLD)
        # 물받이 아래쪽에는 열리는 꽃봉오리처럼 금선을 이어 준다.
        path = [radial(a+offset, radius, z) for offset, radius, z in (
            (.0, .314, .86), (.27, .303, .966), (.29, .248, 1.164), (0., .254, 1.353))]
        gold.cord(path, .014)
        if i % 2:
            prism(gem, radial(a, .475, 1.69), .094, .39, a, True)


def waterways(water):
    water.lathe([(1.05, .586, "243974"), (1.054, .69, "305887"), (1.016, .694, "75E8EB"),
                 (.974, .692, "4EBCCD"), (.889, .694, "4A99BD"), (.795, .697, "83F9E6"),
                 (.638, .694, "469BCD"), (.488, .692, "3959AE"), (.361, .689, "193465")], 56)
    water.lathe([(.49, 1.65, "1B4491"), (.504, 1.713, "4599D5"), (.43, 1.719, "78E4F3"),
                 (.30, 1.721, "739ACE"), (.062, 1.742, "606AD7")], 32)
    for i in range(6):
        a = FRONT + tau*(i+.5)/6
        reach = .355+.054*sin(4.19*i)
        t_max = 1. if i % 2 == 0 else .936
        # 탕구마다 약간씩 다른 포물선을 따른다. 낙차가 커지며 가늘어진 물줄기 끝은 방울로 나뉜다.
        def arc(t):
            return radial(a+.021*sin(t*7+i)*t, .498+reach*t, 1.705+.514*t-1.532*t*t)
        times = [t_max*j/16 for j in range(17)]
        water.cord([arc(t) for t in times], [.037-.023*t+.004*cos(t*24+i) for t in times], SPRAY)
        if t_max < 1.:
            for t in (.956, .986):
                droplet(water, arc(t), .019, .029)
        offset = radial(a+tau/4)
        water.cord([arc(t)+offset*(.025+.012*sin(8*t)) for t in times[4:12]], .006, SPRAY)
        landing = arc(1.) + UP*.014
        for k in range(2):
            # 빛나는 물결을 완전한 원으로 닫지 않아 반사광의 단절을 남긴다.
            radius = .076+.071*k
            start = i*1.31+2.4*k
            water.cord([landing + radial(start+tau*j/20, radius, .003*sin(j)) for j in range(15)],
                      .006 if k else .009, SPRAY[:4])
        for j in range(6):
            t = j/6
            point = landing + radial(i*1.42 + j*2.3, .036+.103*t, .018+.113*sin(11*t+i)**2)
            droplet(water, point, .017+.007*cos(j), .037-.016*t)
        for t in (.3, .62, .96):
            droplet(water, radial(a+.073, .54+.3*t, 1.65+.3*t-1.25*t*t), .017, .046)


def inlays(gold, gem):
    # 안뜰 바닥의 높이 16cm에 금선을 묻고 겹친 별자리의 꼭짓점에 터키석을 둔다.
    for r in (1.54, 1.82, 3.45, 5.25):
        trim(gold, r, .162, .015 if r < 2 else .021, sides=80)
    for i in range(16):
        a = FRONT + tau*i/16
        radius = 1.894 if i % 4 == 0 else 1.79
        path = [radial(a+da, r, .18) for r, da in ((1.56, 0), (1.685, .11), (radius, 0),
                                                   (1.685, -.11), (1.56, 0))]
        gold.cord(path, .011)
        droplet(gem, radial(a, 1.687, .176), .063, .024)
        # 물받이 바깥을 따라 금빛 마름모에 작은 광석을 심는다.
        center = radial(a, 1.229, .642)
        tangent = radial(a+tau/4)
        gold.cord([center + tangent*x + UP*z for x, z in
                   ((-.13, 0), (0, -.052), (.13, 0), (0, .052), (-.13, 0))], .012)
        droplet(gem, center, .049, .042)


def blade(plants, start, axis, lateral, width, palette, petal=False):
    """중앙의 접힘과 바깥 가장자리의 높이 차이로 꽃잎과 잎맥에 음영을 만든다."""
    top = axis.cross(lateral).unit()
    rim = lateral.unit()
    dark, mid, bright, edge = palette
    spread = ((.37, .56), (.8, 1.)) if petal else ((.28, 1.), (.66, .76))
    rows = []
    for t, scale in spread:
        r = width * scale
        bow = width * (.31 if petal else .58) * sin(t*tau/2)
        p = start + axis*t + top*bow + rim*(width*.16*t*t)
        rows.append([(p + rim*r, edge), (p + top*(.38*r), bright),
                     (p - rim*r, mid), (p - top*(.16*r), dark)])
    tip = start + axis + rim*(width*.19)
    plants.rows(rows, tips=((start, dark), (tip, bright)))


LEAVES = (
    ("153E40", "236454", "7CA85E", "498F66"),
    ("153C46", "296258", "8DC0A0", "489E85"),
    ("203B39", "526A44", "BFCD71", "769A55"),
)
FLOWERS = (
    ("A43E68", "E56483", "FFE8D6", "FFAFA4"),
    ("943A67", "EE7999", "FFF2EA", "F7B1D3"),
    ("50377E", "A579E0", "F4DCFF", "C8ACFC"),
    ("9C613D", "F7AE68", "FFFBDF", "FFE9A4"),
)


def bloom(plants, center, angle, size, tone):
    petals = FLOWERS[tone % len(FLOWERS)]
    axis = (UP + radial(angle, .56)).unit()
    u = radial(angle+tau/4)
    v = axis.cross(u)
    for j in range(5):
        a = angle + tau * j/5
        ray = u*cos(a) + v*sin(a)
        reach = size * (.92 + .13*cos(3*a))
        blade(plants, center, ray*reach + axis*(size*(.27+.16*sin(a*2))),
              axis.cross(ray), reach*.48, petals, True)
    droplet(plants, center + axis*(size*.24), .29*size, size*.33, ("B16024", "FFC756", "FFF8BE"))


def flower_beds(plants):
    # 같은 간격의 개별 꽃 대신 틈이 있는 낮은 군락을 놓아 인물의 동선을 남긴다.
    beds = ((.33, 3.08), (.83, 3.55), (1.79, 3.15), (2.66, 3.12), (2.97, 3.56),
            (3.83, 3.37), (4.33, 3.52), (5.53, 3.82), (6.12, 3.18),
            (.09, 1.42), (2.09, 1.44), (3.98, 1.43), (5.95, 1.43))
    for i, (a, r) in enumerate(beds):
        root = radial(a, r, .146)
        scale = .76 if r < 2 else 1.
        for j in range(10):
            t = i + j*2.398
            length = scale * (.267+.17*cos(t*1.37))
            height = scale * (.11+.18*sin(t)**2)
            blade(plants, root, radial(t, length, height), radial(t+tau/4), .071*scale, LEAVES[j % 3])
        for k in range(2 + i % 2):
            t = i*.773 + 2.6*k
            height = scale*(.39+.18*cos(a+k*.72)**2+.043*sin(8*t))
            reach = scale*(.195+.11*sin(1.73*t))
            stem = [root + radial(t+.29*sin(4*f), reach*(1-(1-f)**2), height*f)
                    for f in (0., .18, .41, .64, .82, 1.)]
            plants.cord(stem, [.021, .015, .013, .012, .01, .009], BRANCH)
            for j in (1, 2, 3):
                direction = t + (1 if j % 2 else -1)*1.16
                blade(plants, stem[j], radial(direction, .159*scale, .087),
                      radial(direction+tau/4), .046, LEAVES[j % 3])
            bloom(plants, stem[-1], t, scale*(.129+.033*cos(3*t)), i + k//2)


def tendril(plants, path, angle, curled, flavor):
    plants.cord(path, [.027-.019*i/(len(path)-1) for i in range(len(path))], BRANCH)
    for i, start in enumerate(path[1:-1]):
        a = angle + (i*.18 + .21*sin(.59*i) if curled else .24*sin(i)) + (1.12 if i%2 else -1.12)
        length = .152 + .152*cos(3.4*a+i)**2
        blade(plants, start, radial(a, length, -.04-.12*sin(2*a)**2),
              radial(a + tau/4), length*.38, LEAVES[(i+flavor)%3])
        if (i+flavor) % 11 == 3:
            bloom(plants, start, a, .135, flavor)
        if (i+2*flavor) % 10 == 1:
            # 줄기가 꺾일 때 반대편에 돋는 어린잎은 넓은 잎의 빈 곳을 채운다.
            blade(plants, start, radial(a+2.12, .124, -.023),
                  radial(a+2.12+tau/4), .064, LEAVES[(flavor+1)%3])
    tip = path[-1]
    blade(plants, tip, radial(angle, .063, -.13), radial(angle+tau/4), .055, LEAVES[1])


def garlands(plants, gold, columns):
    for i, (base, h) in enumerate(columns):
        # 각 기둥의 원래 높이에 맞춰 석재를 감고, 두 번째 가지는 주두를 넘어 내려온다.
        for dz in (.49, h-.14):
            trim(gold, .425, dz, .025, base, 24)
        start = i*1.63
        helix = [base + radial(start + f*5.76 + .22*sin(18*f), .399+.065*sin(tau*f/2), f*(h-.12))
                 for f in (j/32 for j in range(33))]
        tendril(plants, helix, start, True, i)
        for j in range(3):
            a = start + j*1.724
            drop = .56 + .89*cos(4.13*a)**2
            path = [base + radial(a+.24*sin(t*6), .59+.087*sin(8*t), h-.34*t-drop*t*t)
                    for t in (k/10 for k in range(11))]
            tendril(plants, path, a, False, i+j)
    for i, a in enumerate((0., 2.1, 4.2)):
        for j in range(6):
            t = .54 + .316*j
            top = radial(a, 4.37, 3.09+sin(t)*1.35) + radial(a+tau/4, cos(t)*1.35)
            length = .47 + .88*cos(j*4.2+i)**2
            path = [top + radial(a+tau/4, .108*sin(6*f+j), -length*f) - radial(a, .09*f)
                    for f in (k/9 for k in range(10))]
            tendril(plants, path, a+tau/2, False, i+j)


def fountain_surfaces(columns):
    stone = Surface("Rune moonstone", .57)
    gold = Surface("Rune gilt", .32, .55, (.026, .011, .002))
    gem = Surface("Rune twilight", .17, .12, (.026, .02, .127))
    water = Surface("Rune cascade", .18, .08, (.01, .038, .069))
    plants = Surface("Rune courtyard garlands", .76)
    pool(stone, gold)
    star_crown(gold, gem)
    waterways(water)
    inlays(gold, gem)
    garlands(plants, gold, columns)
    flower_beds(plants)
    return stone, gold, gem, water, plants


def courtyard_parts(objects):
    """정해진 원본 장식만 교체한다. 같은 접두사의 다른 오브젝트는 보존한다."""
    shafts = [f"Column_{i}_Shaft" for i in range(1, 7)]
    names = {"Fountain_Base", "Fountain_Basin", "Fountain_Pedestal", "Fountain_RuneCrystal", "Fountain_Water"}
    names.update(f"Fountain_SatelliteCrystal_{i}" for i in range(1, 7))
    names.update(f"Vine_{i}" for i in range(1, 15))
    names.update(f"Vine_{i}_Leaf_{j}" for i in range(1, 15) for j in range(1, 4))
    names.update(f"Wildflower{part}_{i}" for i in range(1, 13) for part in ("Stem", "Bloom"))
    names.update(f"Courtyard_Inlay_{i}" for i in range(1, 4))
    names.update(f"Column_{i}_FluteBand_{j}" for i in range(1, 7) for j in range(1, 6))
    by_name = {obj.name: obj for obj in objects}
    missing = (names | set(shafts)) - by_name.keys()
    if missing:
        raise ValueError(f"유적 안뜰에서 {min(missing)}을 찾지 못했습니다. 원본 GLB를 확인하세요.")
    return [by_name[label] for label in shafts], [by_name[label] for label in sorted(names)]


def stone_signature(material):
    """석재에 쓰인 기본 PBR 노드에 한해서만 연결과 입력값이 모두 같은지 비교한다."""
    def socket_value(socket):
        if socket.is_linked:
            link = socket.links[0]
            return link.from_node.name, link.from_socket.identifier
        value = getattr(socket, "default_value", None)
        return tuple(value) if hasattr(value, "__len__") else value

    if material is None or not material.node_tree or not material.node_tree.nodes:
        return None
    graph = []
    attrs = ("image", "interpolation", "extension", "projection", "space", "uv_map", "mute",
             "distribution", "subsurface_method", "is_active_output")
    for node in material.node_tree.nodes:
        if node.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL", "NORMAL_MAP", "TEX_IMAGE"):
            return None
        if node.type == "TEX_IMAGE" and node.image is None:
            return None
        graph.append((node.type, node.name, tuple(getattr(node, key, None) for key in attrs),
                      tuple(socket_value(s) for s in node.inputs)))
    return material.use_backface_culling, material.surface_render_method, graph


def merge_stone_materials(objects):
    # 투영이 끝난 뒤 같은 석회암만 통합한다. 이끼 낀 돌의 컬러·노멀·거칠기 맵은 별개다.
    materials = {mat.name: mat for obj in objects for mat in obj.data.materials if mat}
    dark, limestone = materials.get("Ruin_DarkStone"), materials.get("Ruin_Limestone")
    signature = stone_signature(dark)
    if not signature or signature != stone_signature(limestone):
        return
    for obj in objects:
        for index, mat in enumerate(obj.data.materials):
            if mat == dark:
                obj.data.materials[index] = limestone


def refine_ruin_courtyard(objects, report):
    import bpy
    shafts, replaced = courtyard_parts(objects)
    columns = []
    for shaft in shafts:
        x, y, z = shaft.matrix_world.translation
        h = shaft.dimensions.z
        columns.append((Point(x, y, z-h/2), h))
    groups = fountain_surfaces(columns)
    addition = fountain_object(groups)
    for obj in replaced:
        objects.remove(obj)
        bpy.data.objects.remove(obj, do_unlink=True)
    merge_stone_materials(objects)
    objects.append(addition)
    report["structuralImprovements"].append({"kind": "rune-fountain", "removedNodes": len(replaced),
                                             "materialGroups": 1, "paletteEntries": len(groups)})
