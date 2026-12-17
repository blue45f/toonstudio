/**
 * 프리셋 펜선 옮기기(G12) — 묶음 프리셋에 펜선을 담고, 적용할 때 지금 모델 위에 다시 놓는다.
 *
 * 담기: 고른 파츠 범위의 획마다 원본 메시 경로 · 연결 서명 · 삼각형 + 무게중심 좌표를 적고, 얼굴 영역 획은
 * 얼굴 표준 좌표(u, v)도 함께 적는다.
 *
 * 다시 놓기(획마다 차례로 시도):
 *  1. 같은 토폴로지 계열: 같은 경로(없으면 장면에 하나뿐인 같은 연결 서명)의 메시가 있으면 삼각형 + 무게중심
 *     좌표를 그대로 쓴다. 같은 모델이면 그린 자리와 정확히 같다.
 *  2. 다른 두상: 지금 모델의 얼굴 기준점으로 (u, v) 를 모델 좌표 x · y 로 되돌리고, 얼굴 앞에서 −정면 방향으로 쏜
 *     광선이 헤어 · 의상 · 소품을 뺀 얼굴 메시에서 처음 만나는 삼각형에 놓는다. 표면점이 한 메시에 모여야 하므로
 *     가장 많이 맞은 메시 하나로 다시 쏜다.
 *  3. 둘 다 안 되면 원본 좌표를 그대로 둔 `needs-reprojection` 획이 된다(지우지 않고 표시만 멈춘다).
 *
 * 광선은 모델 좌표의 z 축과 나란하므로 삼각형마다 xy 경계 상자로 거르고 평면 무게중심으로 판정한다.
 * 좌표는 얼굴 기준점과 같은 바인드 모양이다(포즈 · 모프와 무관).
 */
import { Mesh, Vector3 } from "three";

import { studioVrmAuthoringIndex } from "../../vrm/studio-vrm-blazer-surface";
import { createSha256Portable } from "../../studio-sha256";
import {
  isCharacterSurfaceInkPairId,
  sanitizeCharacterSurfaceInkStyle,
} from "../../contracts/character-document/character-surface-ink-schema";
import {
  CHARACTER_PRESET_INK_MAX_ANCHORS,
  CHARACTER_PRESET_INK_MAX_STROKES,
  characterPresetInkCovers,
  roundCharacterPresetInk,
  type CharacterPartPresetInk,
  type CharacterPresetInkAnchor,
  type CharacterPresetInkStroke,
} from "../presets/character-part-preset-ink";

import {
  characterFaceDepthAcceptable,
  characterFaceFrameMeasured,
  characterFaceFromCanonical,
  characterFaceToCanonical,
  type CharacterFaceFrame,
} from "./character-face-canonical-frame";
import {
  characterInkAnchorModelPoint,
  classifyCharacterInkMeshPart,
  createCharacterInkPartContext,
  type CharacterInkPartContext,
} from "./character-surface-ink-part-classifier";
import { characterSurfaceSourceMap, characterSurfaceTopologyRevision } from "./character-surface-ink-three-mesh";

import type {
  CharacterInkVector3,
  CharacterSurfaceInkAnchor,
  CharacterSurfaceInkDocument,
  CharacterSurfaceInkStroke,
} from "./character-surface-ink";
import type { StudioVrmHeadMeasureTarget } from "../../vrm/studio-vrm-head-measure";
import type { BufferAttribute, BufferGeometry, InterleavedBufferAttribute, Matrix4, Object3D, Scene } from "three";

/* -------------------------------------------------------------------------- */
/* 연결 서명                                                                   */
/* -------------------------------------------------------------------------- */

const connectivity = new WeakMap<BufferGeometry, { index: BufferAttribute | null; version: number; count: number; signature: string }>();

/** 정점 수와 삼각형 연결(인덱스)로만 만든 서명. 위치 · 모프가 달라도 같은 기본 메시면 같다. */
export function characterMeshConnectivitySignature(mesh: Mesh): string {
  const geometry = mesh.geometry;
  const position: BufferAttribute | InterleavedBufferAttribute | undefined = geometry.getAttribute("position");
  const index = studioVrmAuthoringIndex(geometry);
  const count = position?.count ?? 0;
  const version = index ? index.version : -1;
  const cached = connectivity.get(geometry);
  if (cached && cached.index === index && cached.version === version && cached.count === count) return cached.signature;
  if (!index) {
    // 인덱스가 없으면 정점 순서가 곧 연결이라 위치 없이 구별할 수 없다. 같은 경로일 때만 믿는다.
    const signature = `conn:${count}:none`;
    connectivity.set(geometry, { index, version, count, signature });
    return signature;
  }
  const hash = createSha256Portable();
  const bytes = new Uint8Array(8192);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const write = (value: number) => {
    view.setUint32(offset, value >>> 0, true);
    offset += 4;
    if (offset === bytes.length) { hash.update(bytes); offset = 0; }
  };
  write(count);
  write(index.count);
  for (let item = 0; item < index.count; item += 1) write(index.getX(item));
  if (offset) hash.update(bytes.subarray(0, offset));
  const signature = `conn:${count}:${index.count}:${hash.finalizeHex().slice(0, 32)}`;
  connectivity.set(geometry, { index, version, count, signature });
  return signature;
}

/* -------------------------------------------------------------------------- */
/* 담기                                                                        */
/* -------------------------------------------------------------------------- */

interface CaptureCharacterPresetInkInput {
  readonly document: CharacterSurfaceInkDocument;
  /** 담을 펜선 파츠 키(`characterPresetInkKeysForParts`). */
  readonly parts: readonly string[];
  readonly scene: Scene;
  readonly vrm: StudioVrmHeadMeasureTarget | null | undefined;
}

interface CaptureCharacterPresetInkResult {
  /** 담은 획이 없으면 null. */
  readonly ink: CharacterPartPresetInk | null;
  /** 고른 파츠 위에 있었지만 담지 못한 획 수(표시 중이 아님 · 메시 없음 · 한도 초과). */
  readonly skipped: number;
}

function compactAnchor(anchor: CharacterSurfaceInkAnchor): CharacterPresetInkAnchor {
  const [b0, b1] = anchor.barycentric;
  return Object.freeze([
    anchor.triangleIndex,
    roundCharacterPresetInk(b0, 6),
    roundCharacterPresetInk(b1, 6),
    roundCharacterPresetInk(anchor.pressure, 4),
    roundCharacterPresetInk(anchor.width, 4),
  ] as const);
}

interface CapturedPresetInkStroke {
  readonly stroke: CharacterPresetInkStroke;
  /** 문서에서의 대칭 짝 식별자. 블록에는 짝의 두 획을 모두 담았을 때만 블록 안 번호로 바꿔 적는다. */
  readonly sourcePairId: string | undefined;
}

/** 짝의 두 획을 함께 담았으면 `pair:<번호>` 로, 한쪽만 담았으면 짝을 빼고 적는다(문서 식별자는 블록에 남기지 않는다). */
function withBlockPairIds(captured: readonly CapturedPresetInkStroke[]): CharacterPresetInkStroke[] {
  const counts = new Map<string, number>();
  for (const { sourcePairId } of captured) {
    if (sourcePairId !== undefined) counts.set(sourcePairId, (counts.get(sourcePairId) ?? 0) + 1);
  }
  const numbers = new Map<string, string>();
  for (const [pairId, count] of counts) if (count === 2) numbers.set(pairId, `pair:${numbers.size}`);
  return captured.map(({ stroke, sourcePairId }) => {
    const pairId = sourcePairId === undefined ? undefined : numbers.get(sourcePairId);
    return pairId === undefined ? stroke : Object.freeze({ ...stroke, pairId });
  });
}

/** 고른 파츠 위의 표시 중인 획을 프리셋 펜선 블록으로 담는다. */
export function captureCharacterPresetInk(input: CaptureCharacterPresetInkInput): CaptureCharacterPresetInkResult {
  const covered = new Set(input.parts);
  const sources = characterSurfaceSourceMap(input.scene);
  const context = createCharacterInkPartContext(input.vrm);
  const captured: CapturedPresetInkStroke[] = [];
  let skipped = 0;
  let anchors = 0;
  for (const layer of input.document.layers) {
    for (const stroke of layer.strokes) {
      const scope = stroke.partScope;
      if (!scope || !characterPresetInkCovers(covered, scope)) continue;
      const mesh = sources.get(stroke.meshAssetId);
      if (!layer.visible || stroke.status !== "valid" || !mesh || captured.length >= CHARACTER_PRESET_INK_MAX_STROKES
        || anchors + stroke.anchors.length > CHARACTER_PRESET_INK_MAX_ANCHORS) {
        skipped += 1;
        continue;
      }
      anchors += stroke.anchors.length;
      let canonical: (readonly [number, number])[] | undefined;
      if (scope.kind === "face" && context.frame && characterFaceFrameMeasured(context.frame)) {
        const frame = context.frame;
        const toModel = context.modelMatrix(mesh);
        const points = stroke.anchors.map((anchor) => characterInkAnchorModelPoint(mesh, anchor, toModel));
        const known = points.filter((point): point is NonNullable<typeof point> => point !== null);
        if (known.length === points.length) {
          canonical = known.map((point) => {
            const [u, v] = characterFaceToCanonical(frame, scope.region, scope.side, point);
            return Object.freeze([roundCharacterPresetInk(u, 5), roundCharacterPresetInk(v, 5)] as const);
          });
        }
      }
      captured.push({
        stroke: Object.freeze({
          partScope: scope,
          style: sanitizeCharacterSurfaceInkStyle(stroke.style),
          mesh: Object.freeze({ path: stroke.meshAssetId, topology: characterMeshConnectivitySignature(mesh) }),
          anchors: Object.freeze(stroke.anchors.map(compactAnchor)),
          ...(canonical ? { canonical: Object.freeze(canonical) } : {}),
        }),
        sourcePairId: isCharacterSurfaceInkPairId(stroke.pairId) ? stroke.pairId : undefined,
      });
    }
  }
  if (captured.length === 0) return Object.freeze({ ink: null, skipped });
  const strokes = withBlockPairIds(captured);
  return Object.freeze({ ink: Object.freeze({ parts: Object.freeze([...covered]), strokes: Object.freeze(strokes) }), skipped });
}

/* -------------------------------------------------------------------------- */
/* 다시 놓기                                                                   */
/* -------------------------------------------------------------------------- */

interface ReprojectCharacterPresetInkInput {
  readonly ink: CharacterPartPresetInk;
  readonly scene: Scene;
  readonly vrm: StudioVrmHeadMeasureTarget | null | undefined;
  /** 펜선 런타임과 같은 모델 키(토폴로지 개정 문자열에 들어간다). */
  readonly modelKey: string;
  /** 새 획 ID 접두사. 같은 프리셋을 여러 번 적용해도 ID 가 겹치지 않게 적용마다 새로 만든다. */
  readonly idPrefix: string;
}

interface ReprojectCharacterPresetInkResult {
  readonly strokes: readonly CharacterSurfaceInkStroke[];
  /** 같은 토폴로지로 그대로 옮긴 획. */
  readonly exact: number;
  /** 얼굴 표준 좌표로 다시 놓은 획. */
  readonly canonical: number;
  /** 다시 놓지 못해 `needs-reprojection` 으로 둔 획. */
  readonly failed: number;
}

interface FlatMesh {
  readonly mesh: Mesh;
  readonly path: string;
  /** 삼각형마다 모델 좌표 9개. */
  readonly corners: Float32Array;
  /** 삼각형마다 xy 경계 상자 [minX, maxX, minY, maxY]. */
  readonly boxes: Float32Array;
  readonly triangles: number;
}

interface RayHit {
  readonly flat: FlatMesh;
  readonly triangle: number;
  readonly barycentric: CharacterInkVector3;
  readonly depth: number;
}

function triangleCount(mesh: Mesh): number {
  const position = mesh.geometry.getAttribute("position");
  return Math.floor((mesh.geometry.index?.count ?? position?.count ?? 0) / 3);
}

function flatten(mesh: Mesh, path: string, toModel: Matrix4): FlatMesh | null {
  const position = mesh.geometry.getAttribute("position");
  if (!position) return null;
  const index = studioVrmAuthoringIndex(mesh.geometry);
  const triangles = triangleCount(mesh);
  const corners = new Float32Array(triangles * 9);
  const boxes = new Float32Array(triangles * 4);
  const point = new Vector3();
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let corner = 0; corner < 3; corner += 1) {
      const offset = triangle * 3 + corner;
      point.fromBufferAttribute(position, index ? index.getX(offset) : offset).applyMatrix4(toModel);
      corners.set([point.x, point.y, point.z], triangle * 9 + corner * 3);
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
    }
    boxes.set([minX, maxX, minY, maxY], triangle * 4);
  }
  return { mesh, path, corners, boxes, triangles };
}

/** 평탄화한 배열의 값. 범위 밖은 NaN 이라 아래 판정에서 걸러진다. */
function flatValue(values: Float32Array, offset: number): number {
  return values[offset] ?? Number.NaN;
}

/** 모델 좌표 (x, y) 에서 −정면 방향 광선이 처음 만나는 삼각형(받아들일 깊이 안에서). */
function castFaceRay(meshes: readonly FlatMesh[], frame: CharacterFaceFrame, x: number, y: number): RayHit | null {
  let best: RayHit | null = null;
  for (const flat of meshes) {
    const { corners, boxes } = flat;
    for (let triangle = 0; triangle < flat.triangles; triangle += 1) {
      const box = triangle * 4;
      // NaN 과의 비교는 거짓이므로 「상자 안」을 확인하는 형태로 쓴다.
      const inside = x >= flatValue(boxes, box) && x <= flatValue(boxes, box + 1)
        && y >= flatValue(boxes, box + 2) && y <= flatValue(boxes, box + 3);
      if (!inside) continue;
      const base = triangle * 9;
      const ax = flatValue(corners, base), ay = flatValue(corners, base + 1), az = flatValue(corners, base + 2);
      const bx = flatValue(corners, base + 3), by = flatValue(corners, base + 4), bz = flatValue(corners, base + 5);
      const cx = flatValue(corners, base + 6), cy = flatValue(corners, base + 7), cz = flatValue(corners, base + 8);
      const denominator = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (!Number.isFinite(denominator) || Math.abs(denominator) < 1e-14) continue;
      const wa = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / denominator;
      const wb = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / denominator;
      const wc = 1 - wa - wb;
      if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
      const z = wa * az + wb * bz + wc * cz;
      if (!Number.isFinite(z) || !characterFaceDepthAcceptable(frame, z)) continue;
      const depth = z * frame.frontSign;
      if (!best || depth > best.depth) {
        best = { flat, triangle, barycentric: [Math.max(0, wa), Math.max(0, wb), Math.max(0, wc)], depth };
      }
    }
  }
  return best;
}

function faceNormal(mesh: Mesh, triangle: number): CharacterInkVector3 {
  const position = mesh.geometry.getAttribute("position");
  if (!position) return [0, 0, 1];
  const index = studioVrmAuthoringIndex(mesh.geometry);
  const corner = (item: number) => new Vector3().fromBufferAttribute(position, index ? index.getX(triangle * 3 + item) : triangle * 3 + item);
  const a = corner(0);
  const normal = corner(1).sub(a).cross(corner(2).sub(a)).normalize();
  return [normal.x, normal.y, normal.z].every(Number.isFinite) && normal.lengthSq() > 0 ? [normal.x, normal.y, normal.z] : [0, 0, 1];
}

function anchorFor(
  mesh: Mesh,
  path: string,
  revision: string,
  triangle: number,
  barycentric: CharacterInkVector3,
  pressure: number,
  width: number,
): CharacterSurfaceInkAnchor {
  const total = barycentric[0] + barycentric[1] + barycentric[2];
  const normalized: CharacterInkVector3 = total > 1e-9
    ? [barycentric[0] / total, barycentric[1] / total, barycentric[2] / total]
    : [1, 0, 0];
  return Object.freeze({
    meshAssetId: path,
    topologyRevision: revision,
    primitiveIndex: 0,
    triangleIndex: triangle,
    barycentric: Object.freeze(normalized),
    localNormal: Object.freeze(faceNormal(mesh, triangle)),
    localTangent: Object.freeze([1, 0, 0] as const),
    skinIndices: Object.freeze([0, 0, 0, 0] as const),
    skinWeights: Object.freeze([1, 0, 0, 0] as const),
    pressure: Math.min(1, Math.max(0, pressure)),
    width: width > 0 ? width : 1,
  });
}

function storedBarycentric(anchor: CharacterPresetInkAnchor): CharacterInkVector3 {
  return [Math.max(0, anchor[1]), Math.max(0, anchor[2]), Math.max(0, 1 - anchor[1] - anchor[2])];
}

/** 같은 연결 서명의 메시. 같은 경로를 먼저 보고, 없으면 장면에 하나뿐일 때만 쓴다. */
function sameTopologyMesh(stroke: CharacterPresetInkStroke, sources: ReadonlyMap<string, Mesh>): { mesh: Mesh; path: string } | null {
  const direct = sources.get(stroke.mesh.path);
  if (direct && characterMeshConnectivitySignature(direct) === stroke.mesh.topology) return { mesh: direct, path: stroke.mesh.path };
  if (stroke.mesh.topology.endsWith(":none")) return null;
  const matches = [...sources.entries()].filter(([, mesh]) => characterMeshConnectivitySignature(mesh) === stroke.mesh.topology);
  const only = matches.length === 1 ? matches[0] : undefined;
  return only ? { mesh: only[1], path: only[0] } : null;
}

/** 다른 두상에 놓을 후보: 보이는 얼굴 · 피부 메시(헤어 · 의상 · 소품 제외). */
function faceCandidates(sources: ReadonlyMap<string, Mesh>, context: CharacterInkPartContext): FlatMesh[] {
  const result: FlatMesh[] = [];
  for (const [path, mesh] of sources) {
    let visible = true;
    for (let node: Object3D | null = mesh; node; node = node.parent) if (!node.visible) visible = false;
    if (!visible) continue;
    const part = classifyCharacterInkMeshPart(mesh);
    if (part.kind !== "head" && part.kind !== "skin" && part.kind !== "unknown") continue;
    const flat = flatten(mesh, path, context.modelMatrix(mesh));
    if (flat && flat.triangles > 0) result.push(flat);
  }
  return result;
}

/** 성공한 표면점이 가장 길게 이어진 구간 [start, end). */
function longestRun(placed: readonly (RayHit | null)[]): readonly [number, number] {
  let best: readonly [number, number] = [0, 0];
  let start = -1;
  placed.forEach((hit, index) => {
    if (hit && start < 0) start = index;
    const end = !hit ? index : index === placed.length - 1 ? index + 1 : -1;
    if (start >= 0 && end >= 0) {
      if (end - start > best[1] - best[0]) best = [start, end];
      start = -1;
    }
  });
  return best;
}

/** 얼굴 메시 후보를 맨 앞에서 맞은 횟수가 많은 순서로 둘러보며 시도할 최대 수. */
const FACE_MESH_TRIES = 6;

function reprojectByFace(
  stroke: CharacterPresetInkStroke,
  frame: CharacterFaceFrame,
  candidates: readonly FlatMesh[],
  modelKey: string,
): CharacterSurfaceInkAnchor[] | null {
  const scope = stroke.partScope;
  if (scope.kind !== "face" || !stroke.canonical || candidates.length === 0) return null;
  const targets = stroke.canonical.map((point) => characterFaceFromCanonical(frame, scope.region, scope.side, point));
  const hits = targets.map(([x, y]) => castFaceRay(candidates, frame, x, y));
  const counts = new Map<FlatMesh, number>();
  for (const hit of hits) if (hit) counts.set(hit.flat, (counts.get(hit.flat) ?? 0) + 1);
  if (counts.size === 0) return null;
  // 한 획의 표면점은 한 메시에 있어야 한다. 맨 앞에서 많이 맞은 메시부터 모든 점을 그 메시로 다시 쏘아 보고,
  // 가장 길게 이어서 놓이는 메시를 고른다(예: 홍채보다 눈 흰자가 눈 선 전체를 덮는다).
  const ordered = [...counts.keys()].sort((left, right) => (counts.get(right) ?? 0) - (counts.get(left) ?? 0)).slice(0, FACE_MESH_TRIES);
  let best: { readonly flat: FlatMesh; readonly placed: readonly (RayHit | null)[]; readonly run: readonly [number, number] } | null = null;
  for (const flat of ordered) {
    const placed = targets.map(([x, y], index) => {
      const hit = hits[index];
      return hit && hit.flat === flat ? hit : castFaceRay([flat], frame, x, y);
    });
    const run = longestRun(placed);
    if (!best || run[1] - run[0] > best.run[1] - best.run[0]) best = { flat, placed, run };
    if (run[1] - run[0] === targets.length) break;
  }
  // 획 끝 일부가 표면 밖이면 잘라 내되, 80% 넘게 남아야 받아들인다.
  if (!best || best.run[1] - best.run[0] < Math.max(2, Math.ceil(targets.length * 0.8))) return null;
  const owner = best.flat;
  const revision = characterSurfaceTopologyRevision(modelKey, owner.mesh);
  const anchors: CharacterSurfaceInkAnchor[] = [];
  for (let index = best.run[0]; index < best.run[1]; index += 1) {
    const hit = best.placed[index];
    const stored = stroke.anchors[index];
    if (!hit || !stored) return null;
    anchors.push(anchorFor(owner.mesh, owner.path, revision, hit.triangle, hit.barycentric, stored[3], stored[4]));
  }
  return anchors;
}

/**
 * 블록 안 짝 식별자 → 이번 적용의 새 짝 식별자. 획이 정확히 둘인 짝만 바꾸고(새 획 ID 처럼 적용마다 다른 접두사를
 * 쓴다), 한쪽만 있거나 셋 이상인 짝은 버린다. 라이브러리 원본은 형식 검사만 통과한 날값이라 여기서 다시 센다.
 */
function freshPresetInkPairIds(strokes: readonly CharacterPresetInkStroke[], idPrefix: string): ReadonlyMap<string, string> {
  const counts = new Map<string, number>();
  for (const stroke of strokes) {
    if (isCharacterSurfaceInkPairId(stroke.pairId)) counts.set(stroke.pairId, (counts.get(stroke.pairId) ?? 0) + 1);
  }
  const fresh = new Map<string, string>();
  for (const [pairId, count] of counts) {
    const next = `${idPrefix}:pair:${fresh.size}`;
    if (count === 2 && isCharacterSurfaceInkPairId(next)) fresh.set(pairId, next);
  }
  return fresh;
}

/** 프리셋 펜선을 지금 장면의 모델 위에 다시 놓는다. 놓지 못한 획은 원본 좌표로 `needs-reprojection`. */
export function reprojectCharacterPresetInk(input: ReprojectCharacterPresetInkInput): ReprojectCharacterPresetInkResult {
  const sources = characterSurfaceSourceMap(input.scene);
  const context = createCharacterInkPartContext(input.vrm);
  const pairIds = freshPresetInkPairIds(input.ink.strokes, input.idPrefix);
  let candidates: FlatMesh[] | null = null;
  let exact = 0;
  let canonical = 0;
  let failed = 0;
  const strokes = input.ink.strokes.map((stroke, index): CharacterSurfaceInkStroke => {
    const strokeId = `${input.idPrefix}:${index}`;
    const pairId = stroke.pairId === undefined ? undefined : pairIds.get(stroke.pairId);
    const base = {
      strokeId,
      style: sanitizeCharacterSurfaceInkStyle(stroke.style),
      partScope: stroke.partScope,
      ...(pairId === undefined ? {} : { pairId }),
    };
    const same = sameTopologyMesh(stroke, sources);
    if (same && stroke.anchors.every((anchor) => anchor[0] < triangleCount(same.mesh))) {
      const revision = characterSurfaceTopologyRevision(input.modelKey, same.mesh);
      exact += 1;
      return Object.freeze({
        ...base,
        meshAssetId: same.path,
        topologyRevision: revision,
        status: "valid",
        anchors: Object.freeze(stroke.anchors.map((anchor) =>
          anchorFor(same.mesh, same.path, revision, anchor[0], storedBarycentric(anchor), anchor[3], anchor[4]))),
      });
    }
    // 추정 얼굴(눈 메시 · 눈 본 없이 상자로 짐작한 기준점)에는 놓지 않는다. 엉뚱한 자리에 그리느니 보관한다.
    if (context.frame && characterFaceFrameMeasured(context.frame) && stroke.partScope.kind === "face" && stroke.canonical) {
      candidates ??= faceCandidates(sources, context);
      const anchors = reprojectByFace(stroke, context.frame, candidates, input.modelKey);
      const first = anchors && anchors.length >= 2 ? anchors[0] : undefined;
      if (anchors && first) {
        canonical += 1;
        return Object.freeze({ ...base, meshAssetId: first.meshAssetId, topologyRevision: first.topologyRevision, status: "valid", anchors: Object.freeze(anchors) });
      }
    }
    // 원본 좌표를 그대로 보존한다. 이 개정 문자열은 어떤 장면 메시와도 맞지 않아 표시되지 않는다.
    failed += 1;
    const revision = `preset-ink:${stroke.mesh.topology}`;
    return Object.freeze({
      ...base,
      meshAssetId: stroke.mesh.path,
      topologyRevision: revision,
      status: "needs-reprojection",
      anchors: Object.freeze(stroke.anchors.map((anchor) => Object.freeze({
        meshAssetId: stroke.mesh.path,
        topologyRevision: revision,
        primitiveIndex: 0,
        triangleIndex: anchor[0],
        barycentric: Object.freeze(storedBarycentric(anchor)),
        localNormal: Object.freeze([0, 0, 1] as const),
        localTangent: Object.freeze([1, 0, 0] as const),
        skinIndices: Object.freeze([0, 0, 0, 0] as const),
        skinWeights: Object.freeze([1, 0, 0, 0] as const),
        pressure: Math.min(1, Math.max(0, anchor[3])),
        width: anchor[4] > 0 ? anchor[4] : 1,
      }))),
    });
  });
  return Object.freeze({ strokes: Object.freeze(strokes), exact, canonical, failed });
}
