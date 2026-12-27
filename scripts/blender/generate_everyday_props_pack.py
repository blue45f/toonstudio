"""Generate ToonStudio's production everyday prop pack v4.

The six assets in this pack replace the primitive geometry behind the stable
``mug``, ``book``, ``cap``, ``glasses``, ``backpack`` and ``stethoscope`` IDs.
They are authored in metres for the existing Studio VRM attachment profiles.
Each semantic contact point has a named node. A merged mesh keeps its contact
marker at the original local transform.

Run with Blender 5.2 in an isolated background process::

    blender -b --python scripts/blender/generate_everyday_props_pack.py

The script never resets factory preferences and uses no external models,
textures or network resources. Every output is a self-contained CC0 GLB.
"""

from math import cos, pi, sin

import bpy
from mathutils import Vector


OUTPUT_DIRECTORY = (
    bpy.context.scene.get("toonspectrum_everyday_props_output_dir")
    or bpy.path.abspath("//apps/web/public/assets/3d")
)
GENERATOR = "scripts/blender/generate_everyday_props_pack.py"
CC0_LICENSE_URL = "https://creativecommons.org/publicdomain/zero/1.0/"

ASSETS = (
    ("everyday_mug_v4", "everyday_mug.glb"),
    ("everyday_book_v4", "everyday_book.glb"),
    ("everyday_cap_v4", "everyday_cap.glb"),
    ("everyday_glasses_v4", "everyday_glasses.glb"),
    ("everyday_backpack_v4", "everyday_backpack.glb"),
    ("medical_stethoscope_v4", "medical_stethoscope.glb"),
)


def clear_scene():
    """Remove generated datablocks without touching user preferences."""
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for collection in (
        bpy.data.meshes,
        bpy.data.curves,
        bpy.data.materials,
        bpy.data.cameras,
        bpy.data.lights,
    ):
        for datablock in list(collection):
            if datablock.users == 0:
                collection.remove(datablock)
    scene = bpy.context.scene
    for key in list(scene.keys()):
        del scene[key]
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.unit_settings.length_unit = "METERS"


def material(
    name,
    color,
    metallic=0.0,
    roughness=0.5,
    alpha=1.0,
    transmission=0.0,
    emission=None,
    emission_strength=0.0,
    tintable=False,
):
    mat = bpy.data.materials.new(name=name)
    mat.diffuse_color = (*color, alpha)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    if shader is not None:
        shader.inputs["Base Color"].default_value = (*color, alpha)
        shader.inputs["Metallic"].default_value = metallic
        shader.inputs["Roughness"].default_value = roughness
        if "Alpha" in shader.inputs:
            shader.inputs["Alpha"].default_value = alpha
        if "Transmission Weight" in shader.inputs:
            shader.inputs["Transmission Weight"].default_value = transmission
        if emission is not None and "Emission Color" in shader.inputs:
            shader.inputs["Emission Color"].default_value = (*emission, 1.0)
            shader.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0 and hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "DITHERED"
    mat["toonspectrum_pbr"] = True
    mat["toonspectrum_tintable"] = tintable
    return mat


def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def smooth(obj):
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return obj


def bevel(obj, width, segments=3):
    if width <= 0.0:
        return obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new(name="EdgeSoftening", type="BEVEL")
    modifier.width = width
    modifier.segments = segments
    modifier.limit_method = "ANGLE"
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    return obj


def box(name, dimensions, location, mat, edge=0.004, rotation=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler = rotation
    assign(obj, mat)
    return bevel(obj, min(edge, min(dimensions) * 0.42), segments=3)


def cylinder(
    name,
    radius,
    depth,
    location,
    mat,
    vertices=48,
    edge=0.002,
    rotation=(0.0, 0.0, 0.0),
    scale=(1.0, 1.0, 1.0),
):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices,
        radius=radius,
        depth=depth,
        location=location,
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler = rotation
    assign(obj, mat)
    bevel(obj, min(edge, radius * 0.28, depth * 0.18), segments=2)
    return smooth(obj)


def sphere(name, radius, location, mat, segments=48, rings=24, scale=(1.0, 1.0, 1.0)):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segments,
        ring_count=rings,
        radius=radius,
        location=location,
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    assign(obj, mat)
    return smooth(obj)


def torus(
    name,
    major_radius,
    minor_radius,
    location,
    mat,
    rotation=(0.0, 0.0, 0.0),
    major_segments=56,
    minor_segments=12,
):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_radius,
        minor_radius=minor_radius,
        major_segments=major_segments,
        minor_segments=minor_segments,
        location=location,
        rotation=rotation,
    )
    obj = bpy.context.active_object
    obj.name = name
    assign(obj, mat)
    return smooth(obj)


def rod(name, start, end, radius, mat, vertices=32, edge=0.0015):
    start_vector = Vector(start)
    end_vector = Vector(end)
    direction = end_vector - start_vector
    obj = cylinder(
        name,
        radius,
        direction.length,
        (start_vector + end_vector) * 0.5,
        mat,
        vertices=vertices,
        edge=edge,
    )
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = direction.to_track_quat("Z", "Y")
    return obj


def tube(name, points, radius, mat, resolution=3):
    """Create a smooth, capped mesh tube through Blender-space points."""
    curve = bpy.data.curves.new(f"{name}Curve", type="CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 2
    curve.bevel_depth = radius
    curve.bevel_resolution = resolution
    curve.resolution_u = 2
    curve.use_fill_caps = True
    spline = curve.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for point, coordinate in zip(spline.points, points):
        point.co = (*coordinate, 1.0)
    spline.order_u = min(3, len(points))
    spline.use_endpoint_u = True
    obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(obj)
    assign(obj, mat)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    obj.name = name
    return smooth(obj)


def ellipse_tube(name, radii, z, mat, tube_radius=0.0015, segments=64, start=0.0, sweep=2 * pi):
    points = [
        (radii[0] * cos(start + sweep * index / (segments - 1)),
         radii[1] * sin(start + sweep * index / (segments - 1)),
         z)
        for index in range(segments)
    ]
    return tube(name, points, tube_radius, mat, 2)


def dome(name, radius_x, radius_y, height, location, mat, segments=64, rings=24):
    """Create a clean UV hemisphere with a real open head-contact boundary."""
    vertices = [(0.0, 0.0, height)]
    for ring in range(1, rings + 1):
        theta = (pi * 0.5) * ring / rings
        for segment in range(segments):
            phi = 2 * pi * segment / segments
            vertices.append((
                radius_x * sin(theta) * cos(phi),
                radius_y * sin(theta) * sin(phi),
                height * cos(theta),
            ))
    faces = []
    for segment in range(segments):
        faces.append((0, 1 + segment, 1 + (segment + 1) % segments))
    for ring in range(1, rings):
        previous = 1 + (ring - 1) * segments
        current = 1 + ring * segments
        for segment in range(segments):
            next_segment = (segment + 1) % segments
            faces.append((
                previous + segment,
                current + segment,
                current + next_segment,
                previous + next_segment,
            ))
    mesh = bpy.data.meshes.new(f"{name}Mesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    bpy.context.scene.collection.objects.link(obj)
    assign(obj, mat)
    return smooth(obj)


def root_and_export(asset_id, filename, attachment_origin, dimensions, quality_class):
    root = bpy.data.objects.new(f"TS_{asset_id}_Root", None)
    root.empty_display_type = "PLAIN_AXES"
    root["asset_id"] = asset_id
    root["asset_author"] = "ToonStudio"
    root["asset_generator"] = GENERATOR
    root["asset_license"] = "CC0-1.0"
    root["asset_license_url"] = CC0_LICENSE_URL
    root["units"] = "metres"
    root["attachment_origin"] = attachment_origin
    root["nominal_dimensions_m"] = dimensions
    root["quality_class"] = quality_class
    root["forward_axis"] = "+Z"
    root["up_axis"] = "+Y"
    bpy.context.scene.collection.objects.link(root)
    for obj in tuple(bpy.context.scene.objects):
        if obj is not root and obj.parent is None:
            obj.parent = root
    bpy.context.scene["toonspectrum_asset_id"] = asset_id
    destination = f"{OUTPUT_DIRECTORY}/{filename}"
    bpy.ops.export_scene.gltf(
        filepath=destination,
        export_format="GLB",
        export_apply=True,
        export_extras=True,
        export_attributes=asset_id == "everyday_backpack_v4",
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_yup=True,
    )
    print(f"Exported {asset_id}: {destination}")


def build_everyday_mug():
    clear_scene()
    ceramic = material("MugV4_GlazedCeramic", (0.82, 0.76, 0.65), roughness=0.24, tintable=True)
    rim = material("MugV4_RimGlaze", (0.96, 0.93, 0.86), roughness=0.16)
    coffee = material("MugV4_Coffee", (0.12, 0.045, 0.018), roughness=0.20)
    accent = material("MugV4_StudioMark", (0.08, 0.30, 0.42), metallic=0.08, roughness=0.34)
    shadow = material("MugV4_BaseShadow", (0.20, 0.16, 0.13), roughness=0.66)

    # Blender Z becomes runtime +Y. Keep the serialized X=.07 handle contact fixed while
    # moving the vessel 18 mm away from the palm so the reference rig's full hand volume cannot graze it.
    vessel_x = -0.018
    cylinder("Mug_CeramicBody", 0.040, 0.082, (vessel_x, 0.0, 0.0), ceramic, 64, 0.004)
    torus("Mug_Rim", 0.0385, 0.0032, (vessel_x, 0.0, 0.041), rim, (0.0, 0.0, 0.0), 64, 14)
    cylinder("Mug_CoffeeSurface", 0.035, 0.0015, (vessel_x, 0.0, 0.0405), coffee, 64, 0.0003)
    torus("Mug_BaseRing", 0.032, 0.003, (vessel_x, 0.0, -0.040), shadow, (0.0, 0.0, 0.0), 56, 12)
    torus("Mug_HandleLoop", 0.026, 0.0065, (0.045, 0.0, 0.0), ceramic,
          (pi * 0.5, 0.0, 0.0), 64, 14)
    rod("Mug_HandleUpperBridge", (0.020, 0.0, 0.027), (0.049, 0.0, 0.025), 0.007, ceramic, 36)
    rod("Mug_HandleLowerBridge", (0.020, 0.0, -0.027), (0.049, 0.0, -0.025), 0.007, ceramic, 36)
    sphere("Mug_HandleContact", 0.0085, (0.071, 0.0, 0.0), accent, 32, 16, (0.75, 0.65, 1.0))
    box("Mug_StudioBadge", (0.028, 0.0018, 0.014), (vessel_x, -0.0405, 0.004), accent, 0.003)
    root_and_export("everyday_mug_v4", "everyday_mug.glb", "handle-contact", "0.12 x 0.09 x 0.09", "handheld")


def build_everyday_book():
    clear_scene()
    cover = material("BookV4_DyedLeather", (0.38, 0.075, 0.060), roughness=0.52, tintable=True)
    cover_edge = material("BookV4_LeatherEdge", (0.12, 0.025, 0.020), roughness=0.68)
    pages = material("BookV4_WarmPages", (0.92, 0.84, 0.68), roughness=0.78)
    foil = material("BookV4_GoldFoil", (0.72, 0.43, 0.10), metallic=0.82, roughness=0.22)
    ribbon = material("BookV4_Ribbon", (0.04, 0.20, 0.31), roughness=0.62)

    # Runtime dimensions X/Y/Z map to Blender X/Z/-Y.
    box("Book_PageBlock", (0.142, 0.027, 0.194), (0.004, 0.0, 0.0), pages, 0.006)
    box("Book_FrontCover", (0.158, 0.008, 0.214), (0.0, -0.018, 0.0), cover, 0.008)
    box("Book_BackCover", (0.158, 0.008, 0.214), (0.0, 0.018, 0.0), cover, 0.008)
    box("Book_Spine", (0.018, 0.044, 0.214), (-0.075, 0.0, 0.0), cover_edge, 0.007)
    box("Book_ForeEdge", (0.008, 0.029, 0.190), (0.075, 0.0, 0.0), foil, 0.002)
    for index, z_value in enumerate((-0.078, -0.045, -0.012, 0.021, 0.054, 0.087), start=1):
        box(f"Book_PageBand_{index}", (0.136, 0.0012, 0.0013), (0.004, -0.0143, z_value), cover_edge, 0.0004)
    for side, x_value in (("Left", -0.070), ("Right", 0.070)):
        box(f"Book_{side}GripEdge", (0.018, 0.040, 0.048), (x_value, 0.0, -0.045), cover_edge, 0.004)
        for end, z_value in (("Lower", -0.096), ("Upper", 0.096)):
            box(f"Book_{side}{end}Corner", (0.022, 0.046, 0.022), (x_value, 0.0, z_value), foil, 0.004)
    box("Book_FoilTitlePlate", (0.075, 0.002, 0.042), (0.018, -0.0225, 0.024), foil, 0.006)
    for index, z_value in enumerate((0.034, 0.024, 0.014), start=1):
        box(f"Book_TitleLine_{index}", (0.052 - index * 0.006, 0.001, 0.0024),
            (0.018, -0.024, z_value), cover_edge, 0.0005)
    box("Book_RibbonMarker", (0.012, 0.0018, 0.235), (0.030, 0.0188, -0.008), ribbon, 0.002)
    root_and_export("everyday_book_v4", "everyday_book.glb", "two-hand-cover-edges", "0.16 x 0.22 x 0.05", "handheld")


def build_everyday_cap():
    clear_scene()
    fabric = material("CapV4_CottonTwill", (0.055, 0.105, 0.19), roughness=0.82, tintable=True)
    underside = material("CapV4_BrimUnderside", (0.025, 0.037, 0.055), roughness=0.88)
    seam = material("CapV4_ContrastStitch", (0.66, 0.72, 0.76), roughness=0.76)
    hardware = material("CapV4_AdjusterMetal", (0.42, 0.47, 0.52), metallic=0.88, roughness=0.24)
    band = material("CapV4_Sweatband", (0.075, 0.065, 0.055), roughness=0.92)

    # The persisted cap socket is the head-bone forehead contact, not the crown base. A hidden
    # liner post keeps [0,0,0] on real geometry while lifting the visible cap over the reference rig's hair.
    cap_lift = 0.065
    dome("Cap_Crown", 0.105, 0.097, 0.096, (0.0, 0.0, cap_lift), fabric, 64, 24)
    cylinder("Cap_HeadContact", 0.028, cap_lift + 0.003,
             (0.0, 0.0, (cap_lift + 0.003) * 0.5), band, 48, 0.0005)
    ellipse_tube("Cap_Sweatband", (0.098, 0.091), cap_lift + 0.004, band, 0.0045, 72)
    sphere("Cap_Brim", 1.0, (0.0, -0.075, cap_lift + 0.006), fabric, 56, 24, (0.105, 0.090, 0.007))
    sphere("Cap_BrimUnderside", 1.0, (0.0, -0.075, cap_lift + 0.001), underside, 48, 20, (0.100, 0.086, 0.003))
    for index, radius_y in enumerate((0.060, 0.073), start=1):
        points = [
            (0.094 * cos(pi + pi * step / 31), -0.072 + radius_y * sin(pi + pi * step / 31), cap_lift + 0.013)
            for step in range(32)
        ]
        tube(f"Cap_BrimStitch_{index}", points, 0.0012, seam, 1)
    for index, phi in enumerate((-pi * 0.5, -pi * 0.15, pi * 0.15, pi * 0.5), start=1):
        points = []
        for step in range(18):
            theta = 0.10 + (pi * 0.5 - 0.10) * step / 17
            points.append((
                0.105 * sin(theta) * cos(phi),
                0.097 * sin(theta) * sin(phi),
                0.096 * cos(theta) + cap_lift + 0.001,
            ))
        tube(f"Cap_PanelSeam_{index}", points, 0.00125, seam, 1)
    sphere("Cap_TopButton", 0.009, (0.0, 0.0, cap_lift + 0.098), hardware, 32, 16, (1.0, 1.0, 0.55))
    box("Cap_RearAdjuster", (0.060, 0.008, 0.014), (0.0, 0.092, cap_lift + 0.018), band, 0.003)
    box("Cap_RearBuckle", (0.020, 0.010, 0.020), (0.0, 0.097, cap_lift + 0.018), hardware, 0.003)
    root_and_export("everyday_cap_v4", "everyday_cap.glb", "head-contact-centre", "0.22 x 0.27 x 0.17", "headwear")


def build_everyday_glasses():
    clear_scene()
    frame = material("GlassesV4_AcetateFrame", (0.035, 0.026, 0.024), roughness=0.34, tintable=True)
    lens = material("GlassesV4_ClearLens", (0.58, 0.78, 0.88), roughness=0.06, alpha=0.25, transmission=0.72)
    hinge = material("GlassesV4_HingeSteel", (0.42, 0.47, 0.52), metallic=0.92, roughness=0.20)
    grip = material("GlassesV4_TempleGrip", (0.10, 0.075, 0.060), roughness=0.72)
    highlight = material("GlassesV4_LensCoating", (0.10, 0.40, 0.55), metallic=0.10, roughness=0.10, alpha=0.44)

    # Rims lie in Blender XZ, which exports as the runtime XY face plane.
    for side, x_value, sign_value in (("Left", -0.036, -1), ("Right", 0.036, 1)):
        torus(f"Glasses_{side}Rim", 0.031, 0.0036, (x_value, 0.0, 0.0), frame,
              (pi * 0.5, 0.0, 0.0), 56, 12)
        sphere(f"Glasses_{side}Lens", 1.0, (x_value, -0.0015, 0.0), lens, 40, 20,
               (0.0285, 0.0015, 0.022))
        box(f"Glasses_{side}LensHighlight", (0.022, 0.001, 0.0025),
            (x_value - sign_value * 0.004, -0.0032, 0.009), highlight, 0.0006,
            (0.0, sign_value * 0.10, sign_value * 0.18))
        hinge_x = sign_value * 0.068
        cylinder(f"Glasses_{side}Hinge", 0.005, 0.014, (hinge_x, 0.004, 0.0), hinge, 32, 0.001,
                 (0.0, 0.0, 0.0))
        rod(f"Glasses_{side}TempleArm", (hinge_x, 0.003, 0.0),
            (sign_value * 0.073, 0.112, -0.004), 0.0032, frame, 28, 0.0009)
        tube(f"Glasses_{side}TempleGrip", [
            (sign_value * 0.073, 0.104, -0.004),
            (sign_value * 0.074, 0.125, -0.005),
            (sign_value * 0.071, 0.142, -0.013),
            (sign_value * 0.067, 0.148, -0.026),
        ], 0.0041, grip, 3)
        rod(f"Glasses_{side}NosePadArm", (sign_value * 0.015, -0.002, -0.003),
            (sign_value * 0.011, -0.014, -0.012), 0.0015, hinge, 20, 0.0004)
        sphere(f"Glasses_{side}NosePad", 0.0055, (sign_value * 0.011, -0.015, -0.014), grip,
               24, 12, (0.65, 0.38, 1.0))
    rod("Glasses_BridgeContact", (-0.008, 0.0, 0.0), (0.008, 0.0, 0.0), 0.0034, frame, 32, 0.0008)
    root_and_export("everyday_glasses_v4", "everyday_glasses.glb", "nose-bridge-centre", "0.15 x 0.18 x 0.07", "headwear")


def merge_backpack_parts(canvas, pocket, zipper, webbing):
    """착용 중 바뀌는 끈과 염색할 몸판을 분리하고 고정 부위의 색은 정점에 담는다."""
    bpy.context.view_layer.update()
    groups = {
        canvas: ("Backpack_MainShell", []),
        pocket: ("Backpack_FrontPocket", []),
        zipper: ("Backpack_MainZipper", []),
        webbing: ("Backpack_LeftShoulderStrap", []),
    }
    markers = {}
    for obj in bpy.context.scene.objects:
        mesh = obj.data
        source = mesh.materials[0]
        if obj.name.endswith(("ShoulderStrap", "StrapPad")):
            target = webbing
        elif source == zipper:
            target = zipper
            # 고정 금속은 0이다. 앱에서 각 조절구만 원래 소켓의 로컬 좌표로 되돌린다.
            side = {"Backpack_LeftAdjuster": 1, "Backpack_RightAdjuster": 2}.get(obj.name, 0)
            attr = mesh.attributes.new("_ADJUSTER", "FLOAT", "POINT")
            attr.data.foreach_set("value", [side] * len(mesh.vertices))
        elif source == canvas:
            target = canvas
        else:
            target = pocket
            colors = mesh.color_attributes.new(name="Fabric", type="FLOAT_COLOR", domain="POINT")
            colors.data.foreach_set("color", list(source.diffuse_color) * len(mesh.vertices))
        mesh.materials[0] = target
        name, members = groups[target]
        members.append(obj)
        if obj.name != name:
            markers[obj.name] = obj.matrix_world.copy()

    # 바탕색을 곱하지 않아야 황갈색 가죽과 짙은 천의 원래 선형 색상이 유지된다.
    tree = pocket.node_tree
    color = tree.nodes.new("ShaderNodeVertexColor")
    color.layer_name = "Fabric"
    tree.links.new(color.outputs["Color"], tree.nodes["Principled BSDF"].inputs["Base Color"])

    for mat, (name, members) in groups.items():
        # 위치와 회전을 정점에 굽고 네 메시가 가방 좌표계를 공유하게 한다.
        bpy.ops.object.select_all(action="DESELECT")
        merged = bpy.data.objects.new("Backpack", bpy.data.meshes.new(name))
        bpy.context.scene.collection.objects.link(merged)
        assign(merged, mat)
        bpy.context.view_layer.objects.active = merged
        merged.select_set(True)
        for obj in members:
            obj.select_set(True)
        bpy.ops.object.join()
        merged.name = name
        for uv in list(merged.data.uv_layers):
            merged.data.uv_layers.remove(uv)
    for name, transform in markers.items():
        marker = bpy.data.objects.new(name, None)
        bpy.context.scene.collection.objects.link(marker)
        marker.matrix_world = transform


def build_everyday_backpack():
    clear_scene()
    canvas = material("BackpackV4_WaxedCanvas", (0.095, 0.19, 0.13), roughness=0.82, tintable=True)
    pocket = material("BackpackV4_PocketCanvas", (0.065, 0.13, 0.095), roughness=0.86)
    webbing = material("BackpackV4_Webbing", (0.025, 0.035, 0.030), roughness=0.92)
    zipper = material("BackpackV4_ZipperMetal", (0.38, 0.42, 0.40), metallic=0.88, roughness=0.26)
    lining = material("BackpackV4_BackMesh", (0.12, 0.14, 0.13), roughness=0.94)
    label = material("BackpackV4_StudioLabel", (0.76, 0.34, 0.08), roughness=0.58)

    # 착용하면 반 바퀴 도는 가방이다. 봉제선의 치수는 mm로 정하고 앞면은 Blender -Y로 둔다.
    # 같은 재질의 작은 부품을 묶어 이빨이나 바늘땀마다 그리기 호출이 늘지 않게 한다.
    pieces = {}

    def add_part(name, mat, points, faces):
        vertices, polygons, _ = pieces.setdefault(name, ([], [], mat))
        base = len(vertices)
        vertices.extend(p * 0.001 for p in points)
        polygons.extend(tuple(base + i for i in face) for face in faces)

    def strip(name, mat, path, width, height, lift, loop=False):
        # 가방의 법선을 따라 모서리를 살짝 깎은 직사각 단면을 돌린다.
        a, b = width / 2, height / 2
        r = min(a, b) * 0.58
        section = [(-a + r, -b), (a - r, -b), (a, -b + r), (a, b - r),
                   (a - r, b), (-a + r, b), (-a, b - r), (-a, -b + r)]
        vertices, faces = [], []
        for i, (center, axis) in enumerate(path):
            prev = path[i - 1 if loop or i else 0][0]
            follow = path[(i + 1) % len(path) if loop else min(i + 1, len(path) - 1)][0]
            tangent = (follow - prev).normalized()
            across = axis.cross(tangent).normalized()
            normal = tangent.cross(across)
            vertices.extend(center + across * x + normal * (y + lift) for x, y in section)
            if i or loop:
                base, end = ((i - 1) % len(path)) * 8, i * 8
                for j in range(8):
                    k = (j + 1) % 8
                    faces.append((base + j, base + k, end + k, end + j))
        if not loop:
            faces.extend((tuple(reversed(range(8))), tuple(range(len(vertices) - 8, len(vertices)))))
        add_part(name, mat, vertices, faces)

    def eased_angle(t, power):
        return (abs(sin(t)) ** power + abs(cos(t)) ** power) ** (-1 / power)

    def shell_point(t, depth):
        # 윗단은 아치형, 바닥은 각진 곡면이다. 폭 290, 높이 384, 등 쪽 한계 -67을 유지한다.
        radius = max(0, 1 - abs((depth - 25) / 92) ** 2.85) ** (1 / 2.85)
        # 기존 등판의 위 모서리와 내부 패널의 아래 모서리를 모두 덮는다.
        radius *= eased_angle(t, 3.18 if cos(t) >= 0 else 5.2)
        return Vector((145 * radius * sin(t), -depth, 192 * radius * cos(t)))

    def shell(t, depth):
        around = shell_point(t + 0.001, depth) - shell_point(t - 0.001, depth)
        along = shell_point(t, depth + 0.05) - shell_point(t, depth - 0.05)
        return shell_point(t, depth), along.cross(around).normalized()

    def soft_box(name, dims, center, mat, radius):
        # 둥근 모서리만 부드럽게 잇고 평평한 앞판에는 그늘이 지지 않게 한다.
        obj = smooth(box(name, dims, center, mat, radius))
        inset = [size * 0.5 - radius for size in dims]
        normals = []
        for v in obj.data.vertices:
            offset = Vector([x - max(-edge, min(edge, x)) for x, edge in zip(v.co, inset)])
            normals.append(offset.normalized())
        obj.data.normals_split_custom_set_from_vertices(normals)
        return obj

    segments = 64
    depths = (-66.5, -64, -59, -51, -40, -26, -10, 8, 25, 42, 58, 72, 80, 87, 93, 99, 105, 110, 114, 116.5)
    points = [Vector((0, 67, 0))]
    points.extend(shell_point(2 * pi * i / segments, d) for d in depths for i in range(segments))
    pole = len(points)
    points.append(Vector((0, -117, 0)))
    faces = []
    for i in range(segments):
        j = (i + 1) % segments
        faces.append((0, 1 + i, 1 + j))
        for start in range(1, pole - segments, segments):
            faces.append((start + i, start + segments + i, start + segments + j, start + j))
        faces.append((pole - segments + i, pole, pole - segments + j))
    add_part("Backpack_MainShell", canvas, points, faces)

    # 등판 접점과 양쪽 어깨끈의 이름, 로컬 원점, 패드와 버클 치수는 착용 리그에서 그대로 사용한다.
    box("Backpack_BackContact", (0.225, 0.012, 0.305), (0.0, -0.060, 0.0), lining, 0.012)
    box("Backpack_MainPanel", (0.260, 0.130, 0.310), (0.0, -0.020, -0.015), canvas, 0.040)
    soft_box("Backpack_FrontPocket", (0.205, 0.070, 0.125), (0.0, -0.112, -0.070), pocket, 0.025)
    box("Backpack_LaptopDivider", (0.205, 0.008, 0.245), (0.0, -0.045, 0.010), lining, 0.008)
    trim = "Backpack_ZipperTape"
    for side, x_value in (("Left", -0.092), ("Right", 0.092)):
        tube(f"Backpack_{side}ShoulderStrap", [
            (x_value * 0.72, -0.055, 0.135),
            (x_value, 0.080, 0.080),
            (x_value * 1.15, 0.190, -0.015),
            (x_value, 0.250, -0.125),
        ], 0.018, webbing, 3)
        box(f"Backpack_{side}StrapPad", (0.042, 0.018, 0.150),
            (x_value, 0.200, 0.025), webbing, 0.015, (0.0, side == "Left" and -0.07 or 0.07, 0.0))
        box(f"Backpack_{side}Adjuster", (0.040, 0.016, 0.028),
            (x_value, 0.245, -0.090), zipper, 0.005)
        soft_box(f"Backpack_{side}SidePocket", (0.048, 0.105, 0.105),
            (x_value * 1.55, -0.030, -0.070), pocket, 0.018)
        # 옆주머니의 둥근 모서리를 따라 입구를 감싸되 원래 폭을 넘지 않는다.
        sign = -1 if side == "Left" else 1
        binding = []
        for corner, (x, d) in enumerate(((148.6, 64.5), (136.6, 64.5), (136.6, -4.5), (148.6, -4.5))):
            for i in range(4):
                angle = (3 * corner + i) * pi / 6
                point = Vector((sign * (x + 14.4 * cos(angle)), -d - 14.4 * sin(angle), -25.5))
                axis = Vector((sign * cos(angle), -sin(angle), 0.71)).normalized()
                binding.append((point, axis))
        strip(trim, webbing, binding, 5.4, 2.6, 0.45, loop=True)

        # 압축끈은 높은 쪽에서 몸판을 따라 내려와 옆주머니 윗단 안쪽에 물린다.
        strap = [shell(sign * (1.19 + 0.60 * i / 16), -29 + 85 * i / 16) for i in range(17)]
        strip(f"Backpack_{side}CompressionStrap", webbing, strap, 16, 2.8, 0.35)
        center, normal = strap[7]
        along = (strap[8][0] - strap[6][0]).normalized()
        across = normal.cross(along).normalized()
        rim = []
        for i in range(16):
            t = 2 * pi * i / 16
            offset = (across * (9.3 * cos(t)) + along * (7.4 * sin(t))) * eased_angle(t, 4)
            rim.append((center + offset, normal))
        strip("Backpack_SideBuckles", zipper, rim, 2.5, 2.8, 1.7, loop=True)
        strip("Backpack_SideBuckles", zipper, [(center + across * x, normal) for x in (-9.5, 9.5)], 2.7, 2.4, 1.8)
        for index in (2, 12):
            p, axis = strap[index]
            strip("Backpack_FasteningStitches", label, [(p + across * x, axis) for x in (-5, 5)], 1.45, 1, 1.8)
    tube("Backpack_TopHandle", [
        (-0.050, -0.030, 0.165),
        (-0.035, -0.045, 0.205),
        (0.035, -0.045, 0.205),
        (0.050, -0.030, 0.165),
    ], 0.008, webbing, 3)
    # 금속 이빨과 테이프를 같은 곡면에서 뽑는다. 등판을 향하는 끈과 겹치지 않게 앞 모서리를 따라간다.
    main = "Backpack_MainZipper"
    path = [shell(i * pi / 32, 87) for i in range(-15, 16)]
    strip(trim, webbing, path, 11.5, 2.5, 0.25)
    strip(main, zipper, path, 3.8, 1.9, 1.75)
    for sign in (-1, 1):
        strip(trim, webbing, [shell(sign * t * pi / 32, 87) for t in (14.82, 15.26)], 13, 4.3, 1.45)
    for i in range(-29, 30):
        angle = i * pi / 64
        if abs(angle - 0.74) > 0.06:
            strip(main, zipper, [shell(angle + delta, 87) for delta in (-0.006, 0.006)], 5.2, 1.4, 2.65)
    strip(main, zipper, [shell(0.74 + delta, 87) for delta in (-0.044, 0, 0.044)], 11.8, 4.8, 4.1)

    # 앞주머니의 윗단은 모서리가 둥글다. 지퍼는 그 아래 평평한 부분에 두고 손잡이는 고리로 만든다.
    def front(x, z):
        return Vector((x, -147, z)), Vector((0, -1, 0))

    pocket_zip = "Backpack_PocketZipper"
    front_path = [front(76 * sin(t * pi / 16), -39 + 2 * cos(t * pi / 16)) for t in range(-8, 9)]
    strip(trim, webbing, front_path, 9.0, 2.4, 0.3)
    strip(pocket_zip, zipper, front_path, 3.1, 1.9, 1.75)
    strip(pocket_zip, zipper, [front(-55, -37.6), front(-45, -37.4)], 9.0, 4.0, 3.5)
    main_loop, pocket_loop = [], []
    for i in range(24):
        t = 2 * pi * i / 24
        r = eased_angle(t, 3)
        u, v = r * cos(t), r * sin(t)
        main_loop.append(shell(0.74 + 0.038 * u, 95.2 + 7.6 * v))
        pocket_loop.append(front(-51.5 + 3.9 * u + 1.5 * v, -51.5 + 12 * v))
    strip(main, zipper, main_loop, 2.35, 2.4, 3.5, loop=True)
    strip(pocket_zip, zipper, pocket_loop, 2.2, 2.4, 3.5, loop=True)

    # 가죽 표찰과 손바느질. 앞주머니 면에서 뜨던 표찰 뒤에 얇은 받침을 덧댄다.
    strip(trim, webbing, [front(-33, -75), front(33, -75)], 38, 3.3, 0.7)
    soft_box("Backpack_StudioLabel", (0.060, 0.0048, 0.032), (0.0, -0.151, -0.075), label, 0.002)
    # 두 봉우리와 해를 새겨 넣은 표찰의 가장 높은 점까지 원래의 154 mm 안에 둔다.
    strip(trim, webbing, [front(-19, -82), front(-6, -67), front(7, -82)], 3.2, 1.6, 6.2)
    strip(trim, webbing, [front(0, -75), front(6, -70), front(17, -82)], 2.8, 1.6, 6.05)
    sun = [front(14 + 2.6 * cos(i * pi / 6), -68 + 2.6 * sin(i * pi / 6)) for i in range(12)]
    strip(trim, webbing, sun, 1.8, 1.5, 6.1, loop=True)
    for x in range(-70, 71, 10):
        strip("Backpack_FasteningStitches", label, [front(x - 2.9, -101), front(x + 2.9, -101)], 1.45, 1.55, 0.3)

    for name, (vertices, polygons, mat) in pieces.items():
        # 몸판의 원점은 기존 가방과 동일하게 등판 기준 앞쪽 25 mm에 둔다.
        origin = Vector((0, -0.025, 0)) if name == "Backpack_MainShell" else Vector()
        mesh = bpy.data.meshes.new(f"{name}Mesh")
        mesh.from_pydata([v - origin for v in vertices], [], polygons)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        obj.location = origin
        bpy.context.scene.collection.objects.link(obj)
        assign(obj, mat)
        for polygon in mesh.polygons:
            polygon.use_smooth = len(polygon.vertices) <= 4
    merge_backpack_parts(canvas, pocket, zipper, webbing)
    root_and_export("everyday_backpack_v4", "everyday_backpack.glb", "padded-back-contact", "0.33 x 0.42 x 0.40", "large-body")


def build_medical_stethoscope():
    clear_scene()
    tubing = material("StethoscopeV4_FlexibleTubing", (0.025, 0.060, 0.105), roughness=0.48, tintable=True)
    steel = material("StethoscopeV4_StainlessSteel", (0.52, 0.58, 0.62), metallic=0.94, roughness=0.18)
    diaphragm = material("StethoscopeV4_Diaphragm", (0.82, 0.86, 0.88), metallic=0.56, roughness=0.22)
    ear = material("StethoscopeV4_SoftEartips", (0.82, 0.78, 0.68), roughness=0.70)
    accent = material("StethoscopeV4_StudioAccent", (0.05, 0.42, 0.56), metallic=0.18, roughness=0.30)

    # The stable profile rotates this source +90 degrees around runtime X.
    # Authoring in runtime XZ at Y=0.105 therefore lands the loop flat on the
    # avatar's XY chest plane while preserving defaultRotationDeg exactly.
    def source_to_blender(x_value, y_value, z_value):
        return (x_value, -z_value, y_value)

    neck_y = 0.105
    wear_y = 0.180
    rod("Stethoscope_NeckContact", source_to_blender(-0.028, neck_y, 0.0),
        source_to_blender(0.028, neck_y, 0.0), 0.0055, tubing, 32, 0.001)
    loop_drop = 0.130
    left_loop = [
        source_to_blender(-0.028 - 0.074 * sin(pi * step / 34), wear_y, loop_drop * step / 34)
        for step in range(35)
    ]
    right_loop = [
        source_to_blender(0.028 + 0.074 * sin(pi * step / 34), wear_y, loop_drop * step / 34)
        for step in range(35)
    ]
    rod("Stethoscope_LeftNeckSpacer", source_to_blender(-0.028, neck_y, 0.0),
        source_to_blender(-0.028, wear_y, 0.0), 0.0055, tubing, 32, 0.001)
    rod("Stethoscope_RightNeckSpacer", source_to_blender(0.028, neck_y, 0.0),
        source_to_blender(0.028, wear_y, 0.0), 0.0055, tubing, 32, 0.001)
    tube("Stethoscope_LeftTubing", left_loop, 0.0055, tubing, 4)
    tube("Stethoscope_RightTubing", right_loop, 0.0055, tubing, 4)
    tube("Stethoscope_LeftYoke", [
        source_to_blender(-0.028, wear_y, loop_drop),
        source_to_blender(-0.014, wear_y, 0.127),
        source_to_blender(0.0, wear_y, 0.124),
    ], 0.0055, tubing, 4)
    tube("Stethoscope_RightYoke", [
        source_to_blender(0.028, wear_y, loop_drop),
        source_to_blender(0.014, wear_y, 0.127),
        source_to_blender(0.0, wear_y, 0.124),
    ], 0.0055, tubing, 4)
    rod("Stethoscope_LeftBinaural", source_to_blender(-0.028, wear_y, 0.0),
        source_to_blender(-0.053, wear_y, -0.082), 0.0034, steel, 32, 0.0008)
    rod("Stethoscope_RightBinaural", source_to_blender(0.028, wear_y, 0.0),
        source_to_blender(0.053, wear_y, -0.082), 0.0034, steel, 32, 0.0008)
    for side, x_value in (("Left", -0.056), ("Right", 0.056)):
        cylinder(f"Stethoscope_{side}Eartip", 0.0065, 0.018,
                 source_to_blender(x_value, wear_y, -0.092), ear, 36, 0.001,
                 (pi * 0.5, 0.0, 0.0))
    tube("Stethoscope_CentreTube", [
        source_to_blender(0.0, wear_y, 0.124),
        source_to_blender(0.020, wear_y, 0.145),
        source_to_blender(0.038, wear_y, 0.165),
    ], 0.005, tubing, 4)
    cylinder("Stethoscope_ChestpieceStem", 0.006, 0.034,
             source_to_blender(0.038, wear_y, 0.173), steel, 32, 0.001,
             (pi * 0.5, 0.0, 0.0))
    cylinder("Stethoscope_Chestpiece", 0.026, 0.010,
             source_to_blender(0.038, wear_y, 0.190), steel, 56, 0.0015,
             (pi * 0.5, 0.0, 0.0))
    cylinder("Stethoscope_Diaphragm", 0.021, 0.012,
             source_to_blender(0.038, wear_y - 0.007, 0.190), diaphragm, 56, 0.0012,
             (pi * 0.5, 0.0, 0.0))
    torus("Stethoscope_ChestpieceAccent", 0.022, 0.0024,
          source_to_blender(0.038, wear_y - 0.014, 0.190), accent,
          (pi * 0.5, 0.0, 0.0), 56, 10)
    root_and_export("medical_stethoscope_v4", "medical_stethoscope.glb", "neck-loop-contact", "0.22 x 0.18 x 0.29", "body-wearable")


def generate_everyday_props_pack_v4():
    builders = {
        "everyday_mug_v4": build_everyday_mug,
        "everyday_book_v4": build_everyday_book,
        "everyday_cap_v4": build_everyday_cap,
        "everyday_glasses_v4": build_everyday_glasses,
        "everyday_backpack_v4": build_everyday_backpack,
        "medical_stethoscope_v4": build_medical_stethoscope,
    }
    for asset_id, _filename in ASSETS:
        builders[asset_id]()
    print("Generated all 6 ToonStudio everyday prop v4 assets.")


if __name__ == "__main__":
    generate_everyday_props_pack_v4()
