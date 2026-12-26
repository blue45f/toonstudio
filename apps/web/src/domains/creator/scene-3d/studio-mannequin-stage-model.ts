import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

import { drawingFigureExtras, type DrawingFigure } from "./studio-mannequin-stage-descriptor";
import type { StudioMannequinMaterialPalette } from "./studio-mannequin-scene-materials";

type Point = readonly [number, number, number];
const FLOATS_PER_VERTEX = 9; // 위치, 법선, 선형 RGB
const STRIDE = FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT;

function bodyGeometry(mesh: THREE.Mesh): THREE.BufferGeometry {
  const geometry = mesh.geometry;
  if (geometry.index || mesh instanceof THREE.SkinnedMesh) return geometry;
  // 발처럼 인덱스가 없는 형상만 정리한다. UV 경계는 사라지지만 서로 다른 면 법선은 유지한다.
  const surface = new THREE.BufferGeometry()
    .setAttribute("position", geometry.getAttribute("position"))
    .setAttribute("normal", geometry.getAttribute("normal"));
  return mergeVertices(surface, 1e-6);
}

function bakeBody(
  mesh: THREE.Mesh,
  color: THREE.Color,
  vertices: Float32Array,
  indices: Uint32Array,
  bounds: THREE.Box3,
  counts: { vertices: number; indices: number },
): void {
  const geometry = bodyGeometry(mesh);
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const mirrored = mesh.matrixWorld.determinant() < 0;
  const point = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const boneNormal = new THREE.Vector4();
  const remap = new Int32Array(position.count).fill(-1);

  function vertex(i: number): number {
    if (remap[i] >= 0) return remap[i];
    point.fromBufferAttribute(position, i);
    direction.fromBufferAttribute(normal, i);
    if (mesh instanceof THREE.SkinnedMesh) {
      mesh.applyBoneTransform(i, point);
      // 셰이더와 같은 뼈 변형을 적용하되 법선에는 뼈의 이동량을 더하지 않는다.
      boneNormal.set(direction.x, direction.y, direction.z, 0);
      mesh.applyBoneTransform(i, boneNormal);
      direction.set(boneNormal.x, boneNormal.y, boneNormal.z);
    }
    point.applyMatrix4(mesh.matrixWorld);
    direction.applyNormalMatrix(normalMatrix);
    if (!Number.isFinite(point.lengthSq()) || !(direction.lengthSq() > 0)) {
      throw new Error("데생 인형의 위치 또는 법선을 확인할 수 없습니다.");
    }
    const index = counts.vertices++;
    const offset = index * FLOATS_PER_VERTEX;
    point.toArray(vertices, offset);
    direction.toArray(vertices, offset + 3);
    color.toArray(vertices, offset + 6);
    // GLB에 기록되는 float32 좌표를 기준으로 경계를 맞춘다.
    bounds.expandByPoint(point.fromArray(vertices, offset));
    remap[i] = index;
    return index;
  }

  function samePoint(a: number, b: number): boolean {
    return position.getX(a) === position.getX(b)
      && position.getY(a) === position.getY(b)
      && position.getZ(a) === position.getZ(b);
  }

  const index = geometry.index;
  const count = index?.count ?? position.count;
  for (let i = 0; i < count; i += 3) {
    const a = index?.getX(i) ?? i;
    const b = index?.getX(i + 1) ?? i + 1;
    const c = index?.getX(i + 2) ?? i + 2;
    // 손끝을 둥글게 좁히며 한 점에 포개진 덮개는 면적과 법선이 모두 0이다.
    if (samePoint(a, b) || samePoint(b, c) || samePoint(c, a)) continue;
    indices[counts.indices++] = vertex(a);
    indices[counts.indices++] = vertex(mirrored ? c : b);
    indices[counts.indices++] = vertex(mirrored ? b : c);
  }
}

/** GLB는 인형의 바닥 중심을 기준으로 만들고, 배치와 카메라에는 원래 월드 경계(미터)를 돌려준다. */
export async function buildMannequinStageModel(
  meshes: readonly THREE.Mesh[],
  palette: StudioMannequinMaterialPalette,
  drawing: DrawingFigure,
): Promise<{ readonly bytes: ArrayBuffer; readonly min: Point; readonly max: Point }> {
  const parts = meshes.filter((mesh) => mesh.visible && mesh.renderOrder >= 0
    && mesh.userData.studioMannequinMaterialRole !== undefined);
  const figureId: unknown = parts[0]?.userData.studioMannequinFigureId;
  if (parts.length && (figureId !== drawing.id
    || parts.some(mesh => mesh.userData.studioMannequinFigureId !== figureId))) {
    throw new Error("한 명의 데생 인형만 장면 모델로 만들 수 있습니다.");
  }
  const maxVertices = parts.reduce((sum, { geometry }) => sum + geometry.getAttribute("position").count, 0);
  const maxIndices = parts.reduce((sum, { geometry }) => sum + (geometry.index?.count ?? geometry.getAttribute("position").count), 0);
  const vertices = new Float32Array(maxVertices * FLOATS_PER_VERTEX);
  const indices = new Uint32Array(maxIndices);
  const counts = { vertices: 0, indices: 0 };
  const bounds = new THREE.Box3();

  for (const mesh of parts) {
    const role: unknown = mesh.userData.studioMannequinMaterialRole;
    if (role !== "body" && role !== "joint" && role !== "landmark" && role !== "eye") continue;
    // 선택 중인 부위의 mesh.material은 강조색이므로 팔레트에서 원색을 읽는다.
    const material = palette[role];
    if (!("color" in material) || !(material.color instanceof THREE.Color)) {
      throw new Error("데생 인형의 재질 색상을 읽을 수 없습니다.");
    }
    bakeBody(mesh, material.color, vertices, indices, bounds, counts);
  }
  if (counts.indices === 0) throw new Error("장면에 넣을 데생 인형의 표면이 없습니다.");

  // 원점과 바닥 중심이 일치해야 장면에서 몸을 돌리거나 다음 배역을 놓을 때 실제 자리를 기준으로 삼는다.
  const origin = bounds.getCenter(new THREE.Vector3()).setY(bounds.min.y);
  for (let i = 0; i < counts.vertices * FLOATS_PER_VERTEX; i += FLOATS_PER_VERTEX) {
    vertices[i] -= origin.x;
    vertices[i + 1] -= origin.y;
    vertices[i + 2] -= origin.z;
  }
  const min = bounds.min.clone().sub(origin).toArray().map(Math.fround);
  const max = bounds.max.clone().sub(origin).toArray().map(Math.fround);
  const vertexBytes = counts.vertices * STRIDE;
  const shortIndices = counts.vertices <= 65535;
  const IndexArray = shortIndices ? Uint16Array : Uint32Array;
  const binary = new Uint8Array(vertexBytes + counts.indices * IndexArray.BYTES_PER_ELEMENT);
  binary.set(new Uint8Array(vertices.buffer, 0, vertexBytes));
  new IndexArray(binary.buffer, vertexBytes).set(indices.subarray(0, counts.indices));

  const body = palette.body;
  const pbrMetallicRoughness = body instanceof THREE.MeshStandardMaterial
    ? { metallicFactor: body.metalness, roughnessFactor: body.roughness }
    : { metallicFactor: 0, roughnessFactor: 1 };
  const vector = { bufferView: 0, componentType: 5126, count: counts.vertices, type: "VEC3" };
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    // 자세와 체형이 같은 두 배역도 보관함에서 각자의 모델로 식별한다.
    nodes: [{ mesh: 0, extras: drawingFigureExtras(drawing, origin) }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness }],
    buffers: [{ byteLength: binary.byteLength }],
    bufferViews: [
      { buffer: 0, byteLength: vertexBytes, byteStride: STRIDE, target: 34962 },
      { buffer: 0, byteOffset: vertexBytes, byteLength: binary.byteLength - vertexBytes, target: 34963 },
    ],
    accessors: [
      { ...vector, byteOffset: 0, min, max },
      { ...vector, byteOffset: 12 },
      { ...vector, byteOffset: 24 },
      { bufferView: 1, componentType: shortIndices ? 5123 : 5125, count: counts.indices, type: "SCALAR" },
    ],
  };
  const { writeStudioVrmExportGlb } = await import("../vrm/studio-vrm-export-glb-container");
  return {
    bytes: writeStudioVrmExportGlb({ json, binary }).buffer,
    min: bounds.min.toArray(),
    max: bounds.max.toArray(),
  };
}
