import { Buffer } from "node:buffer";

type Vec3 = readonly [number, number, number];
interface Joint { readonly name: string; readonly parent: string | null; readonly position: Vec3 }
interface Geometry { readonly positions: number[]; readonly normals: number[]; readonly joints: number[]; readonly weights: number[]; readonly indices: number[] }

// 이 저장소에서 직접 만든 기하와 스킨이다. 외부 모델·텍스처·동작 데이터는 포함하지 않는다.
// 두 형식 모두 실제 19개 뼈, 역 bind 행렬, 정점 가중치가 있는 같은 T 자세를 사용한다.
export const HUMANOID_FIXTURE_JOINTS: readonly Joint[] = [
  { name: "pelvis", parent: null, position: [0, 1.05, 0] },
  { name: "spine", parent: "pelvis", position: [0, 1.22, 0] },
  { name: "chest", parent: "spine", position: [0, 1.42, 0] },
  { name: "neck", parent: "chest", position: [0, 1.62, 0] },
  { name: "head", parent: "neck", position: [0, 1.75, 0] },
  { name: "leftShoulder", parent: "chest", position: [0.12, 1.49, 0] },
  { name: "leftUpperArm", parent: "leftShoulder", position: [0.25, 1.49, 0] },
  { name: "leftLowerArm", parent: "leftUpperArm", position: [0.59, 1.49, 0] },
  { name: "leftHand", parent: "leftLowerArm", position: [0.88, 1.49, 0] },
  { name: "rightShoulder", parent: "chest", position: [-0.12, 1.49, 0] },
  { name: "rightUpperArm", parent: "rightShoulder", position: [-0.25, 1.49, 0] },
  { name: "rightLowerArm", parent: "rightUpperArm", position: [-0.59, 1.49, 0] },
  { name: "rightHand", parent: "rightLowerArm", position: [-0.88, 1.49, 0] },
  { name: "leftUpperLeg", parent: "pelvis", position: [0.11, 1, 0] },
  { name: "leftLowerLeg", parent: "leftUpperLeg", position: [0.11, 0.55, 0] },
  { name: "leftFoot", parent: "leftLowerLeg", position: [0.11, 0.1, 0] },
  { name: "rightUpperLeg", parent: "pelvis", position: [-0.11, 1, 0] },
  { name: "rightLowerLeg", parent: "rightUpperLeg", position: [-0.11, 0.55, 0] },
  { name: "rightFoot", parent: "rightLowerLeg", position: [-0.11, 0.1, 0] },
];

function jointAt(index: number): Joint {
  const joint = HUMANOID_FIXTURE_JOINTS[index];
  if (!joint) throw new Error("직접 만든 사람형 fixture의 관절이 없습니다.");
  return joint;
}
function parentIndex(joint: Joint): number {
  const index = HUMANOID_FIXTURE_JOINTS.findIndex(candidate => candidate.name === joint.parent);
  if (joint.parent && index < 0) throw new Error("fixture의 부모 관절이 없습니다.");
  return index;
}
function localPosition(joint: Joint): Vec3 {
  const index = parentIndex(joint), parent: Vec3 = index < 0 ? [0, 0, 0] : jointAt(index).position;
  return [joint.position[0] - parent[0], joint.position[1] - parent[1], joint.position[2] - parent[2]];
}
function translationMatrix([x, y, z]: Vec3): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
}

function bodyBox(joint: Joint): { center: Vec3; size: Vec3 } {
  const [x, y, z] = joint.position;
  if (joint.name === "head") return { center: [x, y + 0.08, z], size: [0.24, 0.3, 0.22] };
  if (joint.name.endsWith("Foot")) return { center: [x, y - 0.015, z + 0.07], size: [0.13, 0.12, 0.28] };
  if (joint.name.endsWith("Hand")) return { center: [x + (x > 0 ? 0.045 : -0.045), y, z], size: [0.12, 0.09, 0.07] };
  if (joint.name === "pelvis") return { center: [x, y + 0.025, z], size: [0.28, 0.2, 0.2] };
  const child = HUMANOID_FIXTURE_JOINTS.find(candidate => candidate.parent === joint.name);
  if (!child) throw new Error("fixture 몸통의 말단이 없습니다.");
  const center: Vec3 = [(x + child.position[0]) / 2, (y + child.position[1]) / 2, (z + child.position[2]) / 2];
  const arm = /Arm|Shoulder/u.test(joint.name), leg = /Leg/u.test(joint.name);
  const thickness = arm ? 0.075 : leg ? 0.105 : joint.name === "neck" ? 0.09 : 0.24;
  return { center, size: [Math.max(Math.abs(child.position[0] - x), thickness),
    Math.max(Math.abs(child.position[1] - y), thickness), arm ? 0.075 : leg ? 0.11 : 0.18] };
}

function geometry(): Geometry {
  const result: Geometry = { positions: [], normals: [], joints: [], weights: [], indices: [] };
  const faces: readonly { normal: Vec3; corners: readonly Vec3[] }[] = [
    { normal: [1, 0, 0], corners: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
    { normal: [-1, 0, 0], corners: [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]] },
    { normal: [0, 1, 0], corners: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]] },
    { normal: [0, -1, 0], corners: [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]] },
    { normal: [0, 0, 1], corners: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
    { normal: [0, 0, -1], corners: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
  ];
  for (const [index, joint] of HUMANOID_FIXTURE_JOINTS.entries()) {
    const box = bodyBox(joint);
    for (const face of faces) {
      const first = result.positions.length / 3;
      for (const corner of face.corners) {
        result.positions.push(box.center[0] + corner[0] * box.size[0] / 2,
          box.center[1] + corner[1] * box.size[1] / 2, box.center[2] + corner[2] * box.size[2] / 2);
        result.normals.push(...face.normal); result.joints.push(index, 0, 0, 0); result.weights.push(1, 0, 0, 0);
      }
      result.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  return result;
}

function floats(values: readonly number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => bytes.writeFloatLE(value, index * 4));
  return bytes;
}
function uint16s(values: readonly number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 2);
  values.forEach((value, index) => bytes.writeUInt16LE(value, index * 2));
  return bytes;
}
function align(bytes: Buffer, fill = 0): Buffer {
  return Buffer.concat([bytes, Buffer.alloc((4 - bytes.length % 4) % 4, fill)]);
}

export function createHumanoidGlbFixture(): Buffer {
  const mesh = geometry(), chunks: Buffer[] = [], views: { buffer: number; byteOffset: number; byteLength: number; target?: number }[] = [];
  const accessors: { bufferView: number; componentType: number; count: number; type: string; min?: number[]; max?: number[] }[] = [];
  let byteOffset = 0;
  function accessor(bytes: Buffer, componentType: number, count: number, type: string, target?: number, bounds?: { min: number[]; max: number[] }) {
    const bufferView = views.length;
    views.push({ buffer: 0, byteOffset, byteLength: bytes.length, ...(target ? { target } : {}) });
    const padded = align(bytes); chunks.push(padded); byteOffset += padded.length;
    accessors.push({ bufferView, componentType, count, type, ...bounds });
    return accessors.length - 1;
  }
  const count = mesh.positions.length / 3;
  const bounds = { min: [0, 1, 2].map(axis => Math.fround(Math.min(...mesh.positions.filter((_, index) => index % 3 === axis)))),
    max: [0, 1, 2].map(axis => Math.fround(Math.max(...mesh.positions.filter((_, index) => index % 3 === axis)))) };
  const position = accessor(floats(mesh.positions), 5126, count, "VEC3", 34962, bounds);
  const normal = accessor(floats(mesh.normals), 5126, count, "VEC3", 34962);
  const joints = accessor(Buffer.from(mesh.joints), 5121, count, "VEC4", 34962);
  const weights = accessor(floats(mesh.weights), 5126, count, "VEC4", 34962);
  const indices = accessor(uint16s(mesh.indices), 5123, mesh.indices.length, "SCALAR", 34963);
  const inverse = accessor(floats(HUMANOID_FIXTURE_JOINTS.flatMap(joint => translationMatrix([
    -joint.position[0], -joint.position[1], -joint.position[2],
  ]))), 5126, HUMANOID_FIXTURE_JOINTS.length, "MAT4");
  const nodes = [{ name: "ToonStudioSyntheticHumanoid", children: [1, 2] }, { name: "SyntheticSkin", mesh: 0, skin: 0 },
    ...HUMANOID_FIXTURE_JOINTS.map(joint => {
      const children = HUMANOID_FIXTURE_JOINTS.flatMap((candidate, index) => candidate.parent === joint.name ? [index + 2] : []);
      return { name: joint.name, translation: localPosition(joint), ...(children.length ? { children } : {}) };
    })];
  const document = {
    asset: { version: "2.0", generator: "ToonStudio repository-owned synthetic E2E fixture", copyright: "Original test geometry; no external assets." },
    scene: 0, scenes: [{ nodes: [0] }], nodes,
    meshes: [{ name: "JointWeightedBoxes", primitives: [{ attributes: { POSITION: position, NORMAL: normal, JOINTS_0: joints, WEIGHTS_0: weights }, indices, material: 0 }] }],
    materials: [{ name: "SyntheticMagenta", pbrMetallicRoughness: { baseColorFactor: [0.82, 0.05, 0.55, 1], metallicFactor: 0, roughnessFactor: 1 }, doubleSided: true }],
    skins: [{ name: "RealNineteenBoneSkin", inverseBindMatrices: inverse, skeleton: 2, joints: HUMANOID_FIXTURE_JOINTS.map((_, index) => index + 2) }],
    buffers: [{ byteLength: byteOffset }], bufferViews: views, accessors,
  };
  const json = align(Buffer.from(JSON.stringify(document)), 0x20), binary = Buffer.concat(chunks);
  const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + json.length + 8 + binary.length, 8);
  const jsonHeader = Buffer.alloc(8); jsonHeader.writeUInt32LE(json.length); jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8); binHeader.writeUInt32LE(binary.length); binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHeader, json, binHeader, binary]);
}

function fbxArray(name: string, values: readonly number[], indent: number): string[] {
  const prefix = "\t".repeat(indent);
  return [prefix + name + ": *" + values.length + " {", prefix + "\ta: " + values.join(","), prefix + "}"];
}
function fbxTransform(position: Vec3, indent: number): string[] {
  const prefix = "\t".repeat(indent);
  return [prefix + "Properties70: {", prefix + '\tP: "Lcl Translation", "Lcl Translation", "", "A",' + position.join(","),
    prefix + '\tP: "Lcl Rotation", "Lcl Rotation", "", "A",0,0,0',
    prefix + '\tP: "Lcl Scaling", "Lcl Scaling", "", "A",1,1,1', prefix + '\tP: "InheritType", "enum", "", "",0', prefix + "}"];
}

/** FBX 7.4 ASCII도 모델→cluster→skin→geometry 연결과 실제 bind pose를 가진다. */
export function createHumanoidFbxFixture(): Buffer {
  const mesh = geometry(), identity = translationMatrix([0, 0, 0]);
  // 유효한 ASCII 주석 구분선은 희소 문자 위치를 읽는 로더의 바이너리 서명 판별과 겹치지 않는다.
  const lines = ["; " + "-".repeat(200), "; FBX 7.4.0 project file", "; Original ToonStudio synthetic test geometry; no external assets.",
    "FBXHeaderExtension: {", "\tFBXHeaderVersion: 1003", "\tFBXVersion: 7400", '\tCreator: "ToonStudio E2E fixture"', "}",
    "GlobalSettings: {", "\tVersion: 1000", "\tProperties70: {", '\t\tP: "UpAxis", "int", "Integer", "",1',
    '\t\tP: "UpAxisSign", "int", "Integer", "",1', '\t\tP: "FrontAxis", "int", "Integer", "",2',
    '\t\tP: "FrontAxisSign", "int", "Integer", "",1', '\t\tP: "CoordAxis", "int", "Integer", "",0',
    '\t\tP: "CoordAxisSign", "int", "Integer", "",1', '\t\tP: "UnitScaleFactor", "double", "Number", "",100', "\t}", "}",
    "Objects: {", '\tGeometry: 100, "Geometry::JointWeightedBoxes", "Mesh" {',
    ...fbxArray("Vertices", mesh.positions, 2),
    ...fbxArray("PolygonVertexIndex", mesh.indices.map((value, index) => index % 3 === 2 ? -value - 1 : value), 2),
    "\t\tLayerElementNormal: 0 {", "\t\t\tVersion: 101", '\t\t\tName: ""',
    '\t\t\tMappingInformationType: "ByPolygonVertex"', '\t\t\tReferenceInformationType: "Direct"',
    ...fbxArray("Normals", mesh.indices.flatMap(index => mesh.normals.slice(index * 3, index * 3 + 3)), 3), "\t\t}",
    "\t\tLayerElementMaterial: 0 {", "\t\t\tVersion: 101", '\t\t\tName: ""',
    '\t\t\tMappingInformationType: "AllSame"', '\t\t\tReferenceInformationType: "IndexToDirect"',
    ...fbxArray("Materials", [0], 3), "\t\t}",
    "\t\tLayer: 0 {", "\t\t\tVersion: 100", "\t\t\tLayerElement: {", '\t\t\t\tType: "LayerElementNormal"', "\t\t\t\tTypedIndex: 0", "\t\t\t}",
    "\t\t\tLayerElement: {", '\t\t\t\tType: "LayerElementMaterial"', "\t\t\t\tTypedIndex: 0", "\t\t\t}", "\t\t}", "\t}",
    '\tModel: 200, "Model::SyntheticSkin", "Mesh" {', "\t\tVersion: 232", ...fbxTransform([0, 0, 0], 2), "\t\tShading: T", '\t\tCulling: "CullingOff"', "\t}",
    '\tMaterial: 300, "Material::SyntheticMagenta", "" {', "\t\tVersion: 102", '\t\tShadingModel: "phong"', "\t\tMultiLayer: 0", "\t\tProperties70: {",
    '\t\t\tP: "DiffuseColor", "Color", "", "A",0.82,0.05,0.55', '\t\t\tP: "DiffuseFactor", "Number", "", "A",1',
    '\t\t\tP: "SpecularColor", "Color", "", "A",0,0,0', '\t\t\tP: "Shininess", "Number", "", "A",0',
    '\t\t\tP: "Opacity", "Number", "", "A",1', "\t\t}", "\t}",
    '\tDeformer: 400, "Deformer::Skin", "Skin" {', "\t\tVersion: 101", "\t\tLink_DeformAcuracy: 50", '\t\tSkinningType: "Linear"', "\t}"];
  for (const [index, joint] of HUMANOID_FIXTURE_JOINTS.entries()) {
    lines.push('\tModel: ' + (1000 + index) + ', "Model::' + joint.name + '", "LimbNode" {', "\t\tVersion: 232",
      ...fbxTransform(localPosition(joint), 2), "\t\tShading: T", "\t}");
    const vertices = Array.from({ length: 24 }, (_, offset) => index * 24 + offset);
    lines.push('\tDeformer: ' + (500 + index) + ', "SubDeformer::' + joint.name + '", "Cluster" {', "\t\tVersion: 100", '\t\tUserData: "", ""',
      ...fbxArray("Indexes", vertices, 2), ...fbxArray("Weights", vertices.map(() => 1), 2),
      ...fbxArray("Transform", identity, 2), ...fbxArray("TransformLink", translationMatrix(joint.position), 2), '\t\tMode: "TotalOne"', "\t}");
  }
  lines.push('\tPose: 800, "Pose::BindPose", "BindPose" {', '\t\tType: "BindPose"', "\t\tVersion: 100", "\t\tNbPoseNodes: 20",
    "\t\tPoseNode: {", "\t\t\tNode: 200", ...fbxArray("Matrix", identity, 3), "\t\t}");
  for (const [index, joint] of HUMANOID_FIXTURE_JOINTS.entries()) {
    lines.push("\t\tPoseNode: {", "\t\t\tNode: " + (1000 + index), ...fbxArray("Matrix", translationMatrix(joint.position), 3), "\t\t}");
  }
  lines.push("\t}", "}", "Connections: {", '\tC: "OO",200,0', '\tC: "OO",100,200', '\tC: "OO",300,200', '\tC: "OO",400,100');
  for (const [index, joint] of HUMANOID_FIXTURE_JOINTS.entries()) {
    const parent = parentIndex(joint);
    lines.push('\tC: "OO",' + (500 + index) + ",400", '\tC: "OO",' + (1000 + index) + "," + (500 + index),
      '\tC: "OO",' + (1000 + index) + "," + (parent < 0 ? 0 : 1000 + parent));
  }
  lines.push("}", "Takes: {", '\tCurrent: ""', "}");
  return Buffer.from(lines.join("\n") + "\n");
}
