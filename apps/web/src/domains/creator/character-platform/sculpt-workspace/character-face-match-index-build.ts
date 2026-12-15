/**
 * 얼굴 파츠 추천(G05) — 카탈로그 기술자 색인 만들기.
 *
 * 외부 에셋 없이 ToonStudio 자체 생성기가 만든 중립 두상(`buildStudioVrmHumanoidMesh(createAvatarForgeState())`)에
 * 프리셋을 런타임과 같은 경로로 적용하고, 정면 직교로 투영한 점에서 사진과 같은 추출기로 기술자를 뽑는다.
 *  - 얼굴형: 얼굴 컨트롤러의 머리 본 배율(`deriveStudioVrmAvatarForgeFaceScale`)을 머리 본 기준으로 건다.
 *  - 눈 · 코 · 입: 적응형 얼굴 조형의 장(`displaceStudioVrmAdaptiveFacePoint`, 정점 변형과 같은 식).
 *  - 입 표정 하한: 생성 얼굴의 VRM 표정 모프 타깃 델타 × 하한 가중치.
 * 렌더는 래스터가 아니라 메시 정점 · 삼각형 변의 정면 투영이다(윤곽 폭은 삼각형 변의 가로 주사선). 결과는 결정적이라
 * 커밋한 `character-face-match-index.json` 과 시험이 비교한다. 이 모듈은 제품 번들에 들어가지 않는다(시험 전용).
 */
import * as THREE from "three";

import { displaceStudioVrmAdaptiveFacePoint, inspectStudioVrmAdaptiveFaceLandmarks } from "../../vrm/studio-vrm-adaptive-face-deformer";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { deriveStudioVrmAvatarForgeFaceScale } from "../../vrm/studio-vrm-avatar-forge-face-controller";
import { buildStudioVrmHumanoidMesh, STUDIO_VRM_HUMANOID_MESH_VERSION } from "../../vrm/studio-vrm-humanoid-mesh";

import { listCharacterSlotEntries } from "./character-sculpt-catalog";
import {
  FACE_MATCH_CATEGORIES,
  FACE_MATCH_DESCRIPTOR_IDS,
  FACE_MATCH_DESCRIPTORS,
  FACE_MATCH_EXTRACTOR_VERSION,
  extractFaceMatchDescriptors,
  faceMatchDescriptorsOf,
  type FaceMatchCategory,
  type FaceMatchDescriptorValues,
  type FaceMatchKeypoints,
  type FaceMatchPoint,
  type FaceMatchSegment,
} from "./character-face-match-descriptors";
import { FACE_MATCH_INDEX_SCHEMA, type CharacterFaceMatchIndex } from "./character-face-match-rank";

import type { CharacterSlotEntry } from "./character-sculpt-contract";
import type { AvatarForgeSemanticFaceMorphState } from "../../vrm/studio-vrm-avatar-forge";
import type { StudioVrmAdaptiveFaceLandmarks } from "../../vrm/studio-vrm-adaptive-face-landmarks";

/** 콧방울 표식점의 정중선 거리(눈 사이 거리 비). 중립 두상에는 코 메시가 없어 조형 장의 코 기준점 둘레에 둔다. */
const NOSE_WING_OFFSET = 0.12;

interface NeutralHead {
  readonly headPivot: THREE.Vector3;
  readonly landmarks: StudioVrmAdaptiveFaceLandmarks;
  /** 머리 본에 붙은 살갗 정점과 그 삼각형(정점 번호 셋). */
  readonly skin: Float32Array;
  readonly skinTriangles: readonly (readonly [number, number, number])[];
  readonly eyeWhite: Float32Array;
  readonly mouth: Float32Array;
  readonly mouthTargets: Readonly<Record<string, Float32Array>>;
}

function toFloat(source: ArrayLike<number>): Float32Array {
  return Float32Array.from(source as ArrayLike<number>);
}

/** 자체 생성기의 중립 두상. 외부 에셋은 쓰지 않는다. */
export function buildCharacterFaceMatchNeutralHead(): NeutralHead {
  const mesh = buildStudioVrmHumanoidMesh(createAvatarForgeState());
  const scene = new THREE.Group();
  const headNode = new THREE.Object3D();
  const pivot = mesh.rig.worldRest.head;
  headNode.position.set(pivot[0], pivot[1], pivot[2]);
  scene.add(headNode);
  let skin: Float32Array | null = null;
  let skinTriangles: (readonly [number, number, number])[] = [];
  let eyeWhite: Float32Array | null = null;
  let mouth: Float32Array | null = null;
  const mouthTargets: Record<string, Float32Array> = {};
  const headJoint = mesh.rig.jointIndex.head;
  for (const part of mesh.parts) {
    if (part.nodeName !== "Body" && part.nodeName !== "Face") continue;
    for (const primitive of part.primitives) {
      const materialName = mesh.materials[primitive.material ?? 0]?.name ?? "";
      const positions = toFloat(primitive.positions);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      if (primitive.indices) geometry.setIndex(Array.from(primitive.indices as ArrayLike<number>));
      const material = new THREE.MeshBasicMaterial();
      material.name = materialName;
      const object = new THREE.Mesh(geometry, material);
      object.name = part.meshName;
      scene.add(object);
      if (materialName === "Skin" && primitive.joints && primitive.weights && primitive.indices) {
        const joints = primitive.joints;
        const weights = toFloat(primitive.weights);
        const head = (vertex: number) => {
          let weight = 0;
          for (let slot = 0; slot < 4; slot += 1) if (joints[vertex * 4 + slot] === headJoint) weight += weights[vertex * 4 + slot]!;
          return weight >= 0.5;
        };
        const indices = Array.from(primitive.indices as ArrayLike<number>);
        for (let index = 0; index + 2 < indices.length; index += 3) {
          const tri = [indices[index]!, indices[index + 1]!, indices[index + 2]!] as const;
          if (tri.every(head)) skinTriangles.push(tri);
        }
        skin = positions;
      } else if (materialName === "Face_EyeWhite") {
        eyeWhite = positions;
      } else if (materialName === "Face_Mouth") {
        mouth = positions;
        primitive.targets?.forEach((target, index) => {
          const name = mesh.morphTargetNames[index];
          if (name && target.positions) mouthTargets[name] = toFloat(target.positions);
        });
      }
    }
  }
  const target = {
    scene,
    humanoid: {
      getNormalizedBoneNode: (name: string) => (name === "head" ? headNode : null),
      getRawBoneNode: (name: string) => (name === "head" ? headNode : null),
    },
  };
  const landmarks = inspectStudioVrmAdaptiveFaceLandmarks(target);
  if (!skin || !eyeWhite || !mouth || !landmarks || skinTriangles.length === 0) {
    throw new Error("중립 두상에서 얼굴 메시나 조형 기준점을 찾지 못했어요.");
  }
  skinTriangles = skinTriangles.filter(Boolean);
  return Object.freeze({
    headPivot: new THREE.Vector3(pivot[0], pivot[1], pivot[2]),
    landmarks,
    skin,
    skinTriangles: Object.freeze(skinTriangles),
    eyeWhite,
    mouth,
    mouthTargets: Object.freeze(mouthTargets),
  });
}

/** 프리셋 한 장을 중립 두상에 거는 값. 다른 슬롯은 중립이다. */
export interface FaceMatchHeadPose {
  readonly scale: readonly [number, number, number];
  readonly morphs: AvatarForgeSemanticFaceMorphState;
  readonly expressionFloor: Readonly<Record<string, number>>;
}

export function faceMatchHeadPoseForEntry(entry: CharacterSlotEntry | null): FaceMatchHeadPose {
  const neutral = createAvatarForgeState().face;
  const apply = entry?.apply;
  const face = apply?.kind === "forge-face" ? { ...neutral, ...apply.face } : neutral;
  const morphs = apply && (apply.kind === "semantic-morph" || apply.kind === "mouth") ? apply.morphs : {};
  const expressionFloor = apply?.kind === "mouth" ? apply.expressionFloor : {};
  return { scale: deriveStudioVrmAvatarForgeFaceScale(face), morphs, expressionFloor };
}

/** 중립 두상에 포즈를 걸어 정면(+Z 얼굴이면 +X 가 화면 오른쪽)으로 투영한 표식점. */
export function renderFaceMatchKeypoints(head: NeutralHead, pose: FaceMatchHeadPose): FaceMatchKeypoints {
  const { landmarks } = head;
  const scratch = new THREE.Vector3();
  const place = (x: number, y: number, z: number, extra?: THREE.Vector3): FaceMatchPoint => {
    scratch.set(x, y, z);
    const moved = displaceStudioVrmAdaptiveFacePoint(landmarks, pose.morphs, scratch);
    if (extra) moved.add(extra);
    moved.sub(head.headPivot);
    moved.set(moved.x * pose.scale[0], moved.y * pose.scale[1], moved.z * pose.scale[2]).add(head.headPivot);
    return { x: moved.x * landmarks.frontSign, y: -moved.y };
  };
  const project = (positions: Float32Array, targets?: readonly (readonly [Float32Array, number])[]): FaceMatchPoint[] => {
    const out: FaceMatchPoint[] = [];
    const extra = new THREE.Vector3();
    for (let vertex = 0; vertex * 3 + 2 < positions.length; vertex += 1) {
      extra.set(0, 0, 0);
      for (const [delta, weight] of targets ?? []) {
        extra.x += (delta[vertex * 3] ?? 0) * weight;
        extra.y += (delta[vertex * 3 + 1] ?? 0) * weight;
        extra.z += (delta[vertex * 3 + 2] ?? 0) * weight;
      }
      out.push(place(positions[vertex * 3]!, positions[vertex * 3 + 1]!, positions[vertex * 3 + 2]!, extra));
    }
    return out;
  };

  const eyePoints = project(head.eyeWhite);
  const midX = landmarks.midX * landmarks.frontSign;
  const eyeOf = (side: -1 | 1) => {
    const points = eyePoints.filter((point) => Math.sign(point.x - midX) === side);
    const byX = [...points].sort((a, b) => a.x - b.x);
    const byY = [...points].sort((a, b) => a.y - b.y);
    const left = byX[0]!;
    const right = byX[byX.length - 1]!;
    const top = byY[0]!;
    const bottom = byY[byY.length - 1]!;
    return {
      center: { x: (left.x + right.x) / 2, y: (top.y + bottom.y) / 2 },
      corners: [left, right] as const,
      upper: top,
      lower: bottom,
    };
  };

  const floor = Object.entries(pose.expressionFloor)
    .flatMap(([name, weight]) => (head.mouthTargets[name] && weight > 0 ? [[head.mouthTargets[name]!, weight] as const] : []));
  const mouthPoints = project(head.mouth, floor);
  const mouthByX = [...mouthPoints].sort((a, b) => a.x - b.x);
  const mouthByY = [...mouthPoints].sort((a, b) => a.y - b.y);

  const skin = project(head.skin);
  const contour: FaceMatchSegment[] = [];
  let chin = skin[head.skinTriangles[0]![0]]!;
  for (const [a, b, c] of head.skinTriangles) {
    const pa = skin[a]!;
    const pb = skin[b]!;
    const pc = skin[c]!;
    contour.push([pa, pb], [pb, pc], [pc, pa]);
    for (const point of [pa, pb, pc]) if (point.y > chin.y) chin = point;
  }

  const nose = landmarks.nose;
  const wing = landmarks.unit * NOSE_WING_OFFSET;
  return {
    eyes: [eyeOf(-1), eyeOf(1)],
    noseTip: place(landmarks.midX, nose.y, nose.z),
    noseWings: [place(landmarks.midX - wing, nose.y, nose.z), place(landmarks.midX + wing, nose.y, nose.z)],
    mouthCorners: [mouthByX[0]!, mouthByX[mouthByX.length - 1]!],
    lipTop: mouthByY[0]!,
    lipBottom: mouthByY[mouthByY.length - 1]!,
    chin,
    contour,
  };
}

const ROUND = 1e4;

function rounded(values: FaceMatchDescriptorValues, ids: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of ids) {
    const value = values[id as keyof FaceMatchDescriptorValues];
    if (typeof value === "number") out[id] = Math.round(value * ROUND) / ROUND;
  }
  return out;
}

function spreadOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

/** 색인이 기대는 카탈로그 값(범주 · id · 적용값)의 정규 문자열. 해시는 시험이 SHA-256 으로 잰다. */
export function characterFaceMatchCatalogSignature(): string {
  const entries = FACE_MATCH_CATEGORIES.flatMap((category) =>
    listCharacterSlotEntries(category).map((entry) => ({ id: entry.id, apply: entry.apply })));
  return JSON.stringify({ extractor: FACE_MATCH_EXTRACTOR_VERSION, head: STUDIO_VRM_HUMANOID_MESH_VERSION, entries });
}

export function buildCharacterFaceMatchIndex(catalogHash: string): CharacterFaceMatchIndex {
  const head = buildCharacterFaceMatchNeutralHead();
  const describe = (entry: CharacterSlotEntry | null) => {
    const values = extractFaceMatchDescriptors(renderFaceMatchKeypoints(head, faceMatchHeadPoseForEntry(entry)));
    if (!values) throw new Error(`중립 두상 렌더에서 기술자를 얻지 못했어요: ${entry?.id ?? "neutral"}`);
    return values;
  };
  const neutral = describe(null);
  const categories = {} as Record<FaceMatchCategory, CharacterFaceMatchIndex["categories"][FaceMatchCategory]>;
  for (const category of FACE_MATCH_CATEGORIES) {
    const ids = faceMatchDescriptorsOf(category);
    const entries = listCharacterSlotEntries(category).map((entry) => ({ id: entry.id, d: rounded(describe(entry), ids) }));
    const spread: Record<string, number> = {};
    for (const id of ids) {
      const values = entries.flatMap((entry) => (typeof entry.d[id] === "number" ? [entry.d[id]!] : []));
      spread[id] = Math.round(spreadOf(values) * ROUND) / ROUND;
    }
    categories[category] = { spread, entries };
  }
  return {
    schema: FACE_MATCH_INDEX_SCHEMA,
    version: 1,
    extractorVersion: FACE_MATCH_EXTRACTOR_VERSION,
    neutralHead: `studio-vrm-humanoid-mesh v${STUDIO_VRM_HUMANOID_MESH_VERSION} · createAvatarForgeState() · 정면 직교 투영`,
    catalogHash,
    neutral: rounded(neutral, FACE_MATCH_DESCRIPTOR_IDS),
    categories,
  };
}

/** 시험 · 문서용: 이 범주의 기술자가 카탈로그 안에서 얼마나 변하는지와 구분력 판정. */
export function characterFaceMatchInformativeDescriptors(index: CharacterFaceMatchIndex, category: FaceMatchCategory): readonly string[] {
  return faceMatchDescriptorsOf(category).filter((id) => (index.categories[category].spread[id] ?? 0) >= FACE_MATCH_DESCRIPTORS[id].minSpread);
}
