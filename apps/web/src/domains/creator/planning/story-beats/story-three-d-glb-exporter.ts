/**
 * 3D 블로킹 무대 · 마네킹 · 핀홀 원근 카메라 · KHR_lights_punctual 주광원을
 * Khronos glTF 2.0 표준 바이너리(`.glb`, magic 0x46546C67, version 2)로 직렬화·검증하는 엔진.
 *
 * - 미터법 정규화(`1.0 = 1m`, 바닥 `Y = 0.0m`, 컷어웨이 숨김 벽 반영) 규약을 준수하여
 *   Blender · Clip Studio 3D · Unreal · ToonStudio `/studio/bg3d`에서 즉시 열 수 있다.
 */
import type { PlotrLightingMoodId, StoryThreeDBlockingState } from "./story-beat-types";
import { solveThreeDStageLightingRig } from "./story-three-d-lighting-rig";

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_VERSION = 2;
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"
const UNITS_PER_METER = 60;
const STAGE_CENTER_X = 180;
const STAGE_CENTER_Z = 90;

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

type Quat4 = readonly [number, number, number, number];

const BOX_FACES: ReadonlyArray<{
  readonly corners: readonly [
    readonly [0 | 1, 0 | 1, 0 | 1],
    readonly [0 | 1, 0 | 1, 0 | 1],
    readonly [0 | 1, 0 | 1, 0 | 1],
    readonly [0 | 1, 0 | 1, 0 | 1],
  ];
  readonly normal: readonly [number, number, number];
}> = Object.freeze([
  { corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], normal: [0, 0, 1] },
  { corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], normal: [0, 0, -1] },
  { corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], normal: [0, 1, 0] },
  { corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], normal: [0, -1, 0] },
  { corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], normal: [1, 0, 0] },
  { corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], normal: [-1, 0, 0] },
]);

class MeshBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly indices: number[] = [];

  addBox(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): void {
    const xs = [minX, maxX] as const;
    const ys = [minY, maxY] as const;
    const zs = [minZ, maxZ] as const;
    for (const face of BOX_FACES) {
      const base = this.positions.length / 3;
      for (const [cx, cy, cz] of face.corners) {
        this.positions.push(xs[cx], ys[cy], zs[cz]);
        this.normals.push(face.normal[0], face.normal[1], face.normal[2]);
      }
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
}

function stageToMetric(stageX: number, stageZ: number): { readonly mx: number; readonly mz: number } {
  return {
    mx: Number(((stageX - STAGE_CENTER_X) / UNITS_PER_METER).toFixed(4)),
    mz: Number(((stageZ - STAGE_CENTER_Z) / UNITS_PER_METER).toFixed(4)),
  };
}

/** 오른손 좌표계 glTF 카메라/광원(-Z 전방)을 `eye -> target` 방향으로 회전시키는 단위 사원수 `[x, y, z, w]`. */
function lookAtNegativeZQuaternion(eye: Vec3, target: Vec3): Quat4 {
  const dx = target.x - eye.x;
  const dy = target.y - eye.y;
  const dz = target.z - eye.z;
  const fLen = Math.hypot(dx, dy, dz) || 1;
  const zx = -dx / fLen;
  const zy = -dy / fLen;
  const zz = -dz / fLen;

  let rx = zz;
  let ry = 0;
  let rz = -zx;
  const rLen = Math.hypot(rx, ry, rz);
  if (rLen < 1e-5) {
    rx = 1;
    ry = 0;
    rz = 0;
  } else {
    rx /= rLen;
    ry /= rLen;
    rz /= rLen;
  }
  const ux = zy * rz - zz * ry;
  const uy = zz * rx - zx * rz;
  const uz = zx * ry - zy * rx;

  const trace = rx + uy + zz;
  let qx: number;
  let qy: number;
  let qz: number;
  let qw: number;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    qw = 0.25 / s;
    qx = (uz - zy) * s;
    qy = (zx - rz) * s;
    qz = (ry - ux) * s;
  } else if (rx > uy && rx > zz) {
    const s = 2.0 * Math.sqrt(1.0 + rx - uy - zz);
    qw = (uz - zy) / s;
    qx = 0.25 * s;
    qy = (ux + ry) / s;
    qz = (zx + rz) / s;
  } else if (uy > zz) {
    const s = 2.0 * Math.sqrt(1.0 + uy - rx - zz);
    qw = (zx - rz) / s;
    qx = (ux + ry) / s;
    qy = 0.25 * s;
    qz = (zy + uz) / s;
  } else {
    const s = 2.0 * Math.sqrt(1.0 + zz - rx - uy);
    qw = (ry - ux) / s;
    qx = (zx + rz) / s;
    qy = (zy + uz) / s;
    qz = 0.25 * s;
  }
  const n = Math.hypot(qx, qy, qz, qw) || 1;
  return [
    Number((qx / n).toFixed(6)),
    Number((qy / n).toFixed(6)),
    Number((qz / n).toFixed(6)),
    Number((qw / n).toFixed(6)),
  ];
}

function yawQuaternionY(yawRad: number): Quat4 {
  const half = yawRad * 0.5;
  return [0, Number(Math.sin(half).toFixed(6)), 0, Number(Math.cos(half).toFixed(6))];
}

function buildStageArchitectureMesh(state: StoryThreeDBlockingState): MeshBuilder {
  const mb = new MeshBuilder();
  const hidden = new Set(state.hiddenSurfaces ?? []);
  const room = state.roomPreset ?? "none";
  const halfW = room === "corridor" ? 2.24 : 2.44;
  const halfD = room === "corridor" ? 0.78 : 1.18;
  const wallH = room === "rooftop" ? 1.05 : 2.6;
  const thick = 0.08;

  mb.addBox(-halfW, -0.06, -halfD, halfW, 0, halfD);
  if (room !== "none") {
    if (!hidden.has("north")) mb.addBox(-halfW, 0, -halfD - thick, halfW, wallH, -halfD);
    if (!hidden.has("south")) mb.addBox(-halfW, 0, halfD, halfW, wallH, halfD + thick);
    if (!hidden.has("west")) mb.addBox(-halfW - thick, 0, -halfD, -halfW, wallH, halfD);
    if (!hidden.has("east")) mb.addBox(halfW, 0, -halfD, halfW + thick, wallH, halfD);
    if (room !== "rooftop" && !hidden.has("ceiling")) mb.addBox(-halfW, wallH, -halfD, halfW, wallH + thick, halfD);
  }
  return mb;
}

function buildMannequinMesh(): MeshBuilder {
  const mb = new MeshBuilder();
  mb.addBox(-0.14, 0, -0.09, 0.14, 0.88, 0.09);
  mb.addBox(-0.21, 0.88, -0.11, 0.21, 1.44, 0.11);
  mb.addBox(-0.11, 1.48, -0.11, 0.11, 1.72, 0.11);
  return mb;
}

function computePositionBounds(positions: readonly number[]) {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return { min: [minX, minY, minZ] as const, max: [maxX, maxY, maxZ] as const };
}

/** 3D 블로킹 상태를 표준 Khronos glTF 2.0 바이너리(`.glb`) 바이트로 직렬화한다. */
export function exportThreeDBlockingStageGlbBytes(
  state: StoryThreeDBlockingState,
  options?: { readonly sceneName?: string; readonly lightingMood?: PlotrLightingMoodId },
): Uint8Array {
  const stageMesh = buildStageArchitectureMesh(state);
  const mannequinMesh = buildMannequinMesh();
  const meshesRaw = [
    { name: "StageArchitecture", builder: stageMesh, material: 0 },
    { name: "ActorMannequin", builder: mannequinMesh, material: 1 },
    { name: "PartnerMannequin", builder: mannequinMesh, material: 2 },
  ] as const;

  const bufferViews: Array<{ buffer: 0; byteOffset: number; byteLength: number; target: number }> = [];
  const accessors: Array<Record<string, unknown>> = [];
  const gltfMeshes: Array<Record<string, unknown>> = [];
  const binChunks: Uint8Array[] = [];
  let binOffset = 0;

  const pushChunk = (bytes: Uint8Array, target: number): number => {
    const pad = (4 - (bytes.byteLength % 4)) % 4;
    const aligned = new Uint8Array(bytes.byteLength + pad);
    aligned.set(bytes);
    const viewIndex = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: binOffset, byteLength: bytes.byteLength, target });
    binChunks.push(aligned);
    binOffset += aligned.byteLength;
    return viewIndex;
  };

  for (const m of meshesRaw) {
    const idxArr = new Uint16Array(m.builder.indices);
    const posArr = new Float32Array(m.builder.positions);
    const nrmArr = new Float32Array(m.builder.normals);
    const bounds = computePositionBounds(m.builder.positions);

    const idxView = pushChunk(new Uint8Array(idxArr.buffer), 34963);
    const posView = pushChunk(new Uint8Array(posArr.buffer), 34962);
    const nrmView = pushChunk(new Uint8Array(nrmArr.buffer), 34962);

    const idxAcc = accessors.length;
    accessors.push({ bufferView: idxView, componentType: 5123, count: idxArr.length, type: "SCALAR" });
    const posAcc = accessors.length;
    accessors.push({ bufferView: posView, componentType: 5126, count: posArr.length / 3, type: "VEC3", min: bounds.min, max: bounds.max });
    const nrmAcc = accessors.length;
    accessors.push({ bufferView: nrmView, componentType: 5126, count: nrmArr.length / 3, type: "VEC3" });

    gltfMeshes.push({
      name: m.name,
      primitives: [{ attributes: { POSITION: posAcc, NORMAL: nrmAcc }, indices: idxAcc, material: m.material }],
    });
  }

  const [actorA, actorB] = state.actors;
  const posA = stageToMetric(actorA.x, actorA.z);
  const posB = stageToMetric(actorB.x, actorB.z);
  const yawA = Math.atan2(posB.mx - posA.mx, posB.mz - posA.mz);
  const yawB = Math.atan2(posA.mx - posB.mx, posA.mz - posB.mz);

  const midX = (posA.mx + posB.mx) * 0.5;
  const midZ = (posA.mz + posB.mz) * 0.5;
  const lookTarget: Vec3 = { x: midX, y: 1.25, z: midZ };

  const azRad = (state.cameraAzimuthDeg * Math.PI) / 180;
  const elRad = (Math.max(-28, Math.min(58, state.cameraElevationDeg)) * Math.PI) / 180;
  const orbitM = 2.35;
  const camEye: Vec3 = {
    x: Number((midX + Math.sin(azRad) * Math.cos(elRad) * orbitM).toFixed(4)),
    y: Number(Math.max(0.18, 1.25 + Math.sin(elRad) * orbitM).toFixed(4)),
    z: Number((midZ + Math.cos(azRad) * Math.cos(elRad) * orbitM).toFixed(4)),
  };
  const safeFocalMm = Math.max(18, Math.min(120, state.focalLengthMm));
  const yfov = Number((2 * Math.atan(24 / (2 * safeFocalMm))).toFixed(6));

  const lightRig = solveThreeDStageLightingRig(state, options?.lightingMood ?? "sunset");
  const lAz = (lightRig.lightAzimuthDeg * Math.PI) / 180;
  const lEl = (Math.max(8, lightRig.lightElevationDeg) * Math.PI) / 180;
  const lightOrigin: Vec3 = { x: Math.sin(lAz) * Math.cos(lEl) * 5, y: Math.sin(lEl) * 5, z: Math.cos(lAz) * Math.cos(lEl) * 5 };

  const gltfDoc = {
    asset: { version: "2.0", generator: "ToonStudio Story Atelier 3D Stage Exporter" },
    extensionsUsed: ["KHR_lights_punctual"],
    extensions: {
      KHR_lights_punctual: {
        lights: [{ name: lightRig.patternLabelKo, type: "directional", color: [1.0, 0.96, 0.9], intensity: 2.2 }],
      },
    },
    scene: 0,
    scenes: [{ name: options?.sceneName ?? "StoryBlockingStage", nodes: [0, 1, 2, 3, 4] }],
    nodes: [
      { name: "StageArchitecture", mesh: 0, translation: [0, 0, 0] },
      { name: actorA.labelKo || "ActorA", mesh: 1, translation: [posA.mx, 0, posA.mz], rotation: yawQuaternionY(yawA) },
      { name: actorB.labelKo || "ActorB", mesh: 2, translation: [posB.mx, 0, posB.mz], rotation: yawQuaternionY(yawB) },
      { name: "StoryShotCamera", camera: 0, translation: [camEye.x, camEye.y, camEye.z], rotation: lookAtNegativeZQuaternion(camEye, lookTarget) },
      {
        name: "KeyDirectionalLight",
        translation: [Number(lightOrigin.x.toFixed(4)), Number(lightOrigin.y.toFixed(4)), Number(lightOrigin.z.toFixed(4))],
        rotation: lookAtNegativeZQuaternion(lightOrigin, { x: 0, y: 0, z: 0 }),
        extensions: { KHR_lights_punctual: { light: 0 } },
      },
    ],
    cameras: [{ name: `${safeFocalMm}mm Pinhole Camera`, type: "perspective", perspective: { aspectRatio: 1.5, yfov, znear: 0.1, zfar: 100.0 } }],
    materials: [
      { name: "StageNeutralMat", pbrMetallicRoughness: { baseColorFactor: [0.84, 0.85, 0.88, 1], metallicFactor: 0.04, roughnessFactor: 0.88 } },
      { name: "ActorAMat", pbrMetallicRoughness: { baseColorFactor: [0.86, 0.34, 0.56, 1], metallicFactor: 0.05, roughnessFactor: 0.62 } },
      { name: "ActorBMat", pbrMetallicRoughness: { baseColorFactor: [0.28, 0.52, 0.88, 1], metallicFactor: 0.05, roughnessFactor: 0.62 } },
    ],
    meshes: gltfMeshes,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binOffset }],
  };

  const rawJsonBytes = new TextEncoder().encode(JSON.stringify(gltfDoc));
  const jsonPad = (4 - (rawJsonBytes.byteLength % 4)) % 4;
  const jsonChunkLen = rawJsonBytes.byteLength + jsonPad;
  const totalGlbLen = 12 + 8 + jsonChunkLen + 8 + binOffset;

  const glb = new Uint8Array(totalGlbLen);
  const view = new DataView(glb.buffer);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, GLB_VERSION, true);
  view.setUint32(8, totalGlbLen, true);
  view.setUint32(12, jsonChunkLen, true);
  view.setUint32(16, CHUNK_JSON, true);
  glb.set(rawJsonBytes, 20);
  for (let p = 0; p < jsonPad; p += 1) glb[20 + rawJsonBytes.byteLength + p] = 0x20;

  const binHeaderOffset = 20 + jsonChunkLen;
  view.setUint32(binHeaderOffset, binOffset, true);
  view.setUint32(binHeaderOffset + 4, CHUNK_BIN, true);
  let cursor = binHeaderOffset + 8;
  for (const chunk of binChunks) {
    glb.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return glb;
}

export interface InspectedGlbSummary {
  readonly version: number;
  readonly totalByteLength: number;
  readonly jsonChunkByteLength: number;
  readonly binChunkByteLength: number;
  readonly nodeCount: number;
  readonly meshCount: number;
  readonly cameraCount: number;
  readonly cameraYFovRad: number;
}

/** 생성된 `.glb` 바이너리 헤더·청크 4바이트 정렬·JSON 스키마·카메라 사원수 정규성을 역파싱해 검증한다. */
export function inspectGlbBinaryHeaderAndScene(glbBytes: Uint8Array): InspectedGlbSummary {
  if (glbBytes.byteLength < 28) throw new Error("GLB 파일 크기가 최소 헤더보다 작아요.");
  const view = new DataView(glbBytes.buffer, glbBytes.byteOffset, glbBytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error("유효한 glTF 2.0(0x46546C67) 시그니처가 아니에요.");
  const version = view.getUint32(4, true);
  const totalLen = view.getUint32(8, true);
  if (version !== 2 || totalLen !== glbBytes.byteLength) {
    throw new Error(`GLB 버전(${version}) 또는 길이(${totalLen} vs ${glbBytes.byteLength}) 불일치`);
  }
  const jsonLen = view.getUint32(12, true);
  if (view.getUint32(16, true) !== CHUNK_JSON || jsonLen % 4 !== 0) throw new Error("GLB JSON 청크 정렬 오류");
  const jsonText = new TextDecoder().decode(glbBytes.subarray(20, 20 + jsonLen)).trim();
  const parsed = JSON.parse(jsonText) as {
    nodes?: Array<{ rotation?: number[] }>;
    meshes?: unknown[];
    cameras?: Array<{ perspective?: { yfov?: number } }>;
    buffers?: Array<{ byteLength?: number }>;
  };

  const binHeaderOffset = 20 + jsonLen;
  const binLen = view.getUint32(binHeaderOffset, true);
  if (view.getUint32(binHeaderOffset + 4, true) !== CHUNK_BIN || binLen % 4 !== 0) throw new Error("GLB BIN 청크 정렬 오류");
  if ((parsed.buffers?.[0]?.byteLength ?? -1) !== binLen) throw new Error("GLB BIN 버퍼 크기 불일치");
  for (const nd of parsed.nodes ?? []) {
    if (nd.rotation) {
      const qNorm = Math.hypot(nd.rotation[0] ?? 0, nd.rotation[1] ?? 0, nd.rotation[2] ?? 0, nd.rotation[3] ?? 0);
      if (Math.abs(qNorm - 1) > 1e-3) throw new Error("노드 회전 사원수가 단위 벡터가 아니에요.");
    }
  }
  return {
    version,
    totalByteLength: totalLen,
    jsonChunkByteLength: jsonLen,
    binChunkByteLength: binLen,
    nodeCount: parsed.nodes?.length ?? 0,
    meshCount: parsed.meshes?.length ?? 0,
    cameraCount: parsed.cameras?.length ?? 0,
    cameraYFovRad: parsed.cameras?.[0]?.perspective?.yfov ?? 0,
  };
}

export function triggerStoryGlbDownload(filename: string, glbBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const copy = new Uint8Array(glbBytes.byteLength);
    copy.set(glbBytes);
    const blob = new Blob([copy.buffer], { type: "model/gltf-binary" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
