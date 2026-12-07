/**
 * Blender 5.3 Geometry Nodes 대규모 군중 배치 `.py` 스크립트 생성기.
 * - Blender 5.3 렌더 엔진 고정 (`BLENDER_EEVEE`, `BLENDER_EEVEE_NEXT` 금지)
 * - Metric 단위(`1.0 = 1m`) 및 바닥 접지(`Z = 0.0`), 비파괴 컬렉션 추가
 * - `GeometryNodeTree` + `tree.interface.new_socket` + `GeometryNodeInstanceOnPoints`
 * - 원시 HEX 대신 0..1 float RGBA 벡터만 사용
 */

import type {
  Crowd3dAgentInstance,
  Crowd3dInstancingPlan,
  CrowdBehaviorVariant,
} from "../auto-bg-crowd/auto-bg-crowd-3d-instancer";

export interface BlenderGeoNodesCrowdExportOptions {
  readonly collectionName?: string;
  readonly nodeGroupName?: string;
  readonly realizeInstances?: boolean;
  readonly nprShading?: boolean;
  readonly eeveeSamples?: number;
}

export interface BlenderGeoNodesCrowdExportResult {
  readonly fileName: string;
  readonly script: string;
  readonly agentCount: number;
  readonly drawCallBatches: number;
  readonly triangleReductionPercent: number;
  readonly renderEngine: "BLENDER_EEVEE";
  readonly blenderVersionTarget: "5.3";
}

const BEHAVIOR_TO_INDEX: Readonly<Record<CrowdBehaviorVariant, number>> = Object.freeze({
  walking: 0,
  conversing: 1,
  idle: 2,
  spectating: 3,
});

function sanitizePythonName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]+/gu, "_").replace(/^_+|_+$/gu, "");
  return cleaned.length > 0 ? cleaned.slice(0, 48) : fallback;
}

function serializeAgentRecord(agent: Crowd3dAgentInstance): readonly unknown[] {
  // 웹툰/Three 오른손 좌표 (x, y=0, z) → Blender Z-up (x, -z, 0.0) 바닥 접지 변환
  const blenderX = agent.positionM[0];
  const blenderY = Number((-agent.positionM[2]).toFixed(3));
  return [
    blenderX,
    blenderY,
    0.0,
    agent.yawRad,
    agent.heightScale,
    BEHAVIOR_TO_INDEX[agent.behavior],
    agent.lodTier === "LOD0_HIGH" ? 0 : agent.lodTier === "LOD1_MEDIUM" ? 1 : 2,
    agent.rgba01[0],
    agent.rgba01[1],
    agent.rgba01[2],
  ];
}

/** `Crowd3dInstancingPlan`으로 실행 가능한 Blender 5.3 Geometry Nodes `.py` 스크립트를 생성한다. */
export function buildBlender53GeoNodesCrowdScript(
  plan: Crowd3dInstancingPlan,
  options: BlenderGeoNodesCrowdExportOptions = {},
): BlenderGeoNodesCrowdExportResult {
  const collectionName = sanitizePythonName(
    options.collectionName ?? `ToonStudio_Crowd_${plan.theme}`,
    "ToonStudio_Crowd",
  );
  const nodeGroupName = sanitizePythonName(
    options.nodeGroupName ?? "ToonStudio_CrowdGeoNodes",
    "ToonStudio_CrowdGeoNodes",
  );
  const realizeInstances = Boolean(options.realizeInstances);
  const nprShading = options.nprShading ?? true;
  const eeveeSamples = Math.max(8, Math.min(128, Math.round(options.eeveeSamples ?? 24)));
  const serializedAgents = JSON.stringify(plan.agents.map(serializeAgentRecord));

  const lines: string[] = [
    '"""',
    `ToonStudio 3D 대규모 군중 Geometry Nodes 배치 스크립트 (Blender 5.3)`,
    `테마: ${plan.theme} | 시간대: ${plan.timeOfDay} | 개체수: ${plan.agents.length}`,
    `절감률: ${plan.metrics.triangleReductionPercent}% (${plan.metrics.instancedTriangles} tris)`,
    '"""',
    "",
    "import bmesh",
    "import bpy",
    "from mathutils import Vector",
    "",
    `CROWD_COLLECTION_NAME = ${JSON.stringify(collectionName)}`,
    `PROTO_COLLECTION_NAME = ${JSON.stringify(`${collectionName}_Prototypes`)}`,
    `NODE_GROUP_NAME = ${JSON.stringify(nodeGroupName)}`,
    `REALIZE_INSTANCES = ${realizeInstances ? "True" : "False"}`,
    `ENABLE_NPR_SHADING = ${nprShading ? "True" : "False"}`,
    `EEVEE_SAMPLES = ${eeveeSamples}`,
    `CROWD_POINTS = ${serializedAgents}`,
    "",
    "def ensure_collection(name, parent=bpy.context.scene.collection):",
    "    col = bpy.data.collections.get(name)",
    "    if col is None:",
    "        col = bpy.data.collections.new(name)",
    "        parent.children.link(col)",
    "    return col",
    "",
    "def configure_scene_metric_and_eevee():",
    "    scene = bpy.context.scene",
    "    scene.unit_settings.system = 'METRIC'",
    "    scene.unit_settings.scale_length = 1.0",
    "    scene.render.engine = 'BLENDER_EEVEE'",
    "    if hasattr(scene, 'eevee'):",
    "        scene.eevee.taa_render_samples = EEVEE_SAMPLES",
    "",
    "def create_npr_crowd_material(name):",
    "    mat = bpy.data.materials.get(name)",
    "    if mat is None:",
    "        mat = bpy.data.materials.new(name=name)",
    "    mat.use_nodes = True",
    "    nodes = mat.node_tree.nodes",
    "    links = mat.node_tree.links",
    "    nodes.clear()",
    "    out = nodes.new('ShaderNodeOutputMaterial')",
    "    bsdf = nodes.new('ShaderNodeBsdfPrincipled')",
    "    attr = nodes.new('ShaderNodeAttribute')",
    "    attr.attribute_name = 'crowd_tint'",
    "    attr.attribute_type = 'INSTANCER'",
    "    ramp = nodes.new('ShaderNodeValToRGB')",
    "    ramp.color_ramp.interpolation = 'CONSTANT'",
    "    ramp.color_ramp.elements[0].position = 0.0",
    "    ramp.color_ramp.elements[0].color = (0.28, 0.30, 0.36, 1.0)",
    "    ramp.color_ramp.elements[1].position = 0.45",
    "    ramp.color_ramp.elements[1].color = (0.86, 0.87, 0.90, 1.0)",
    "    mix_col = nodes.new('ShaderNodeMix')",
    "    mix_col.data_type = 'RGBA'",
    "    mix_col.blend_type = 'MULTIPLY'",
    "    mix_col.inputs['Factor'].default_value = 0.85 if ENABLE_NPR_SHADING else 0.0",
    "    bsdf.inputs['Roughness'].default_value = 0.82",
    "    links.new(attr.outputs['Color'], mix_col.inputs['A'])",
    "    links.new(ramp.outputs['Color'], mix_col.inputs['B'])",
    "    links.new(mix_col.outputs['Result'], bsdf.inputs['Base Color'])",
    "    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])",
    "    return mat",
    "",
    "def build_prototype_silhouette(col, name, lean_x, arm_spread, material):",
    "    mesh = bpy.data.meshes.get(name) or bpy.data.meshes.new(name)",
    "    bm = bmesh.new()",
    "    bmesh.ops.create_cube(bm, size=1.0)",
    "    bmesh.ops.scale(bm, vec=(0.44, 0.24, 1.44), verts=bm.verts)",
    "    bmesh.ops.translate(bm, vec=(0.0, 0.0, 0.72), verts=bm.verts)",
    "    head = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.14)",
    "    bmesh.ops.translate(bm, vec=(lean_x, 0.0, 1.56), verts=head['verts'])",
    "    for side in (-1.0, 1.0):",
    "        arm = bmesh.ops.create_cube(bm, size=1.0)",
    "        bmesh.ops.scale(bm, vec=(0.11, 0.12, 0.56), verts=arm['verts'])",
    "        bmesh.ops.translate(bm, vec=(side * (0.28 + arm_spread), 0.0, 1.06), verts=arm['verts'])",
    "    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)",
    "    bm.to_mesh(mesh)",
    "    bm.free()",
    "    if len(mesh.materials) == 0:",
    "        mesh.materials.append(material)",
    "    obj = bpy.data.objects.get(name)",
    "    if obj is None:",
    "        obj = bpy.data.objects.new(name, mesh)",
    "        col.objects.link(obj)",
    "    obj.hide_viewport = True",
    "    obj.hide_render = True",
    "    return obj",
    "",
    "def build_crowd_emitter_mesh(col, name):",
    "    mesh = bpy.data.meshes.get(name) or bpy.data.meshes.new(name)",
    "    mesh.clear_geometry()",
    "    verts = [(p[0], p[1], 0.0) for p in CROWD_POINTS]",
    "    mesh.from_pydata(verts, [], [])",
    "    attrs = (",
    "        ('crowd_yaw', 'FLOAT', 3),",
    "        ('crowd_scale', 'FLOAT', 4),",
    "        ('crowd_behavior', 'INT', 5),",
    "        ('crowd_lod', 'INT', 6),",
    "    )",
    "    for attr_name, data_type, idx in attrs:",
    "        attr = mesh.attributes.get(attr_name) or mesh.attributes.new(name=attr_name, type=data_type, domain='POINT')",
    "        attr.data.foreach_set('value', [p[idx] for p in CROWD_POINTS])",
    "    tint_attr = mesh.attributes.get('crowd_tint') or mesh.attributes.new(name='crowd_tint', type='FLOAT_COLOR', domain='POINT')",
    "    flat_rgba = [c for p in CROWD_POINTS for c in (p[7], p[8], p[9], 1.0)]",
    "    tint_attr.data.foreach_set('color', flat_rgba)",
    "    mesh.update()",
    "    obj = bpy.data.objects.get(name)",
    "    if obj is None:",
    "        obj = bpy.data.objects.new(name, mesh)",
    "        col.objects.link(obj)",
    "    return obj",
    "",
    "def build_geometry_nodes_tree(proto_collection):",
    "    existing = bpy.data.node_groups.get(NODE_GROUP_NAME)",
    "    if existing is not None:",
    "        bpy.data.node_groups.remove(existing)",
    "    tree = bpy.data.node_groups.new(NODE_GROUP_NAME, 'GeometryNodeTree')",
    "    tree.interface.new_socket(name='Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')",
    "    tree.interface.new_socket(name='Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')",
    "    nodes = tree.nodes",
    "    links = tree.links",
    "    group_in = nodes.new('NodeGroupInput')",
    "    group_out = nodes.new('NodeGroupOutput')",
    "    col_info = nodes.new('GeometryNodeCollectionInfo')",
    "    col_info.inputs['Collection'].default_value = proto_collection",
    "    col_info.inputs['Separate Children'].default_value = True",
    "    col_info.inputs['Reset Children'].default_value = True",
    "    attr_behavior = nodes.new('GeometryNodeInputNamedAttribute')",
    "    attr_behavior.data_type = 'INT'",
    "    attr_behavior.inputs['Name'].default_value = 'crowd_behavior'",
    "    attr_yaw = nodes.new('GeometryNodeInputNamedAttribute')",
    "    attr_yaw.data_type = 'FLOAT'",
    "    attr_yaw.inputs['Name'].default_value = 'crowd_yaw'",
    "    attr_scale = nodes.new('GeometryNodeInputNamedAttribute')",
    "    attr_scale.data_type = 'FLOAT'",
    "    attr_scale.inputs['Name'].default_value = 'crowd_scale'",
    "    rot_xyz = nodes.new('ShaderNodeCombineXYZ')",
    "    scale_xyz = nodes.new('ShaderNodeCombineXYZ')",
    "    links.new(attr_yaw.outputs['Attribute'], rot_xyz.inputs['Z'])",
    "    for axis in ('X', 'Y', 'Z'):",
    "        links.new(attr_scale.outputs['Attribute'], scale_xyz.inputs[axis])",
    "    inst = nodes.new('GeometryNodeInstanceOnPoints')",
    "    inst.inputs['Pick Instance'].default_value = True",
    "    links.new(group_in.outputs['Geometry'], inst.inputs['Points'])",
    "    links.new(col_info.outputs['Instances'], inst.inputs['Instance'])",
    "    links.new(attr_behavior.outputs['Attribute'], inst.inputs['Instance Index'])",
    "    links.new(rot_xyz.outputs['Vector'], inst.inputs['Rotation'])",
    "    links.new(scale_xyz.outputs['Vector'], inst.inputs['Scale'])",
    "    if REALIZE_INSTANCES:",
    "        realize = nodes.new('GeometryNodeRealizeInstances')",
    "        links.new(inst.outputs['Instances'], realize.inputs['Geometry'])",
    "        links.new(realize.outputs['Geometry'], group_out.inputs['Geometry'])",
    "    else:",
    "        links.new(inst.outputs['Instances'], group_out.inputs['Geometry'])",
    "    return tree",
    "",
    "def apply_toonstudio_crowd_geonodes():",
    "    configure_scene_metric_and_eevee()",
    "    crowd_col = ensure_collection(CROWD_COLLECTION_NAME)",
    "    proto_col = ensure_collection(PROTO_COLLECTION_NAME, crowd_col)",
    "    npr_mat = create_npr_crowd_material(f'{CROWD_COLLECTION_NAME}_Material')",
    "    variants = (",
    "        ('CrowdProto_01_Walking', 0.04, 0.05),",
    "        ('CrowdProto_02_Conversing', 0.03, 0.02),",
    "        ('CrowdProto_03_Idle', 0.0, 0.0),",
    "        ('CrowdProto_04_Spectating', -0.02, 0.08),",
    "    )",
    "    for proto_name, lean_x, arm_spread in variants:",
    "        build_prototype_silhouette(proto_col, proto_name, lean_x, arm_spread, npr_mat)",
    "    emitter = build_crowd_emitter_mesh(crowd_col, f'{CROWD_COLLECTION_NAME}_Emitter')",
    "    tree = build_geometry_nodes_tree(proto_col)",
    "    mod = emitter.modifiers.get('CrowdInstancer') or emitter.modifiers.new(name='CrowdInstancer', type='NODES')",
    "    mod.node_group = tree",
    "    return {'collection': CROWD_COLLECTION_NAME, 'agent_count': len(CROWD_POINTS)}",
    "",
    "if __name__ == '__main__':",
    "    apply_toonstudio_crowd_geonodes()",
    "",
  ];

  return {
    fileName: `toonstudio-crowd-${plan.theme}-${plan.agents.length}.py`,
    script: lines.join("\n"),
    agentCount: plan.agents.length,
    drawCallBatches: plan.metrics.drawCallBatches,
    triangleReductionPercent: plan.metrics.triangleReductionPercent,
    renderEngine: "BLENDER_EEVEE",
    blenderVersionTarget: "5.3",
  };
}
