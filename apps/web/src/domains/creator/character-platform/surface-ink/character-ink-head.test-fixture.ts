/**
 * 펜선 파츠 범위 · 프리셋 펜선 옮기기(G12) 시험용 합성 두상. 실제 모델 파일은 쓰지 않는다.
 *
 * 얼굴 피부(살짝 볼록한 격자), 두 눈 흰자, 위 아이라인, 입, 눈썹, 앞머리를 VRoid 계열 이름으로 만든다. 얼굴 기준점 측정기
 * (`studio-vrm-adaptive-face-landmarks.ts`)가 눈 흰자 메시로 두 눈을 잡는다. 격자 수를 바꾸면 토폴로지가
 * 달라지고, 같은 격자 수로 비율만 바꾸면 같은 토폴로지 계열이다.
 */
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, Raycaster, Scene, Vector3 } from "three";

import { characterSurfaceAnchorFromIntersection } from "./character-surface-ink-pointer";

import type { CharacterSurfaceInkAnchor, CharacterSurfaceInkStroke, CharacterSurfaceInkStyle } from "./character-surface-ink";
import type { StudioVrmHeadMeasureTarget } from "../../vrm/studio-vrm-head-measure";

export interface SyntheticInkHeadOptions {
  readonly name: string;
  /** 두 눈 중심의 x 절댓값(눈 간격의 절반). */
  readonly eyeX: number;
  readonly eyeY: number;
  readonly eyeHalfWidth: number;
  readonly eyeHalfHeight: number;
  readonly mouthY: number;
  /** 얼굴 피부 격자 수. 다르면 다른 토폴로지다. */
  readonly grid: number;
  /** 1 = VRM1(+z 정면), −1 = VRM0(−z 정면). */
  readonly frontSign?: 1 | -1;
  /** 앞머리 판을 눈 앞에 둔다(다른 두상에 다시 놓을 때 헤어를 건너뛰는지 본다). */
  readonly bangs?: boolean;
  /** 눈 흰자 앞에 눈 폭의 60% 를 덮는 홍채 판을 둔다(한 획이 여러 눈 메시에 걸칠 때). */
  readonly iris?: boolean;
  /** 눈 흰자 격자의 세로 칸 수(기본 8). 다르면 눈 메시 토폴로지가 다르다. */
  readonly eyeRows?: number;
}

export const HEAD_A: SyntheticInkHeadOptions = Object.freeze({ name: "HeadA", eyeX: 0.032, eyeY: 1.5, eyeHalfWidth: 0.012, eyeHalfHeight: 0.006, mouthY: 1.43, grid: 48 });
/** 눈이 크고 간격이 넓으며 입이 낮은 다른 두상(다른 토폴로지). */
export const HEAD_C: SyntheticInkHeadOptions = Object.freeze({ name: "HeadC", eyeX: 0.036, eyeY: 1.52, eyeHalfWidth: 0.014, eyeHalfHeight: 0.009, mouthY: 1.44, grid: 40, bangs: true });

const FACE_Z = 0.05;

function grid(width: number, height: number, columns: number, rows: number, place: (x: number, y: number) => readonly [number, number, number]) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      positions.push(...place((column / columns - 0.5) * width, (row / rows - 0.5) * height));
    }
  }
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const a = row * (columns + 1) + column;
      const b = a + 1;
      const c = a + columns + 1;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }
  return { positions, indices };
}

function meshFrom(name: string, material: string, parts: readonly { positions: number[]; indices: number[] }[]): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const part of parts) {
    const offset = positions.length / 3;
    positions.push(...part.positions);
    indices.push(...part.indices.map((index) => index + offset));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ name: material }));
  mesh.name = name;
  return mesh;
}

export interface SyntheticInkHead {
  readonly scene: Scene;
  readonly root: Group;
  readonly vrm: StudioVrmHeadMeasureTarget;
  readonly face: Mesh;
  readonly options: SyntheticInkHeadOptions;
}

/** 합성 두상을 장면에 만든다. 정면 쪽으로 볼록한 얼굴이라 앞에서 쏜 광선이 한 번만 맞는다. */
export function createSyntheticInkHead(options: SyntheticInkHeadOptions): SyntheticInkHead {
  const sign = options.frontSign ?? 1;
  const centerY = (options.eyeY + options.mouthY) / 2;
  const surfaceZ = (x: number, y: number) => sign * (FACE_Z - 0.6 * (x * x + (y - centerY) * (y - centerY)));
  const face = meshFrom("Face", "N00_000_00_Face_00_SKIN", [grid(0.22, 0.3, options.grid, options.grid, (x, y) => [x, centerY + y, surfaceZ(x, centerY + y)])]);
  // 세로 간격이 가로 폭의 15% 보다 촘촘해야 기준점 측정기가 한 눈을 한 덩어리로 본다.
  const eye = (side: -1 | 1) => grid(options.eyeHalfWidth * 2, options.eyeHalfHeight * 2, 4, options.eyeRows ?? 8, (x, y) => {
    const px = side * options.eyeX + x;
    const py = options.eyeY + y;
    return [px, py, surfaceZ(px, py) + sign * 0.0015];
  });
  const eyes = meshFrom("EyeWhite", "N00_000_00_EyeWhite_00_EYE", [eye(-1), eye(1)]);
  const mouth = meshFrom("FaceMouth", "N00_000_00_FaceMouth_00_FACE", [grid(0.03, 0.006, 3, 3, (x, y) => [x, options.mouthY + y, surfaceZ(x, options.mouthY + y) + sign * 0.001])]);
  const brow = (side: -1 | 1) => grid(options.eyeHalfWidth * 2.2, 0.004, 3, 3, (x, y) => {
    const px = side * options.eyeX + x;
    const py = options.eyeY + options.eyeHalfHeight * 4 + y;
    return [px, py, surfaceZ(px, py) + sign * 0.001];
  });
  const brows = meshFrom("FaceBrow", "N00_000_00_FaceBrow_00_FACE", [brow(-1), brow(1)]);
  // 위 아이라인: 눈 반높이의 0.9~1.1배 높이의 띠.
  const line = (side: -1 | 1) => grid(options.eyeHalfWidth * 2, options.eyeHalfHeight * 0.2, 4, 2, (x, y) => {
    const px = side * options.eyeX + x;
    const py = options.eyeY + options.eyeHalfHeight + y;
    return [px, py, surfaceZ(px, py) + sign * 0.002];
  });
  const eyeline = meshFrom("FaceEyeline", "N00_000_00_FaceEyeline_00_FACE", [line(-1), line(1)]);
  const root = new Group();
  root.name = options.name;
  root.add(face, eyes, mouth, brows, eyeline);
  if (options.iris) {
    const disk = (side: -1 | 1) => grid(options.eyeHalfWidth * 1.2, options.eyeHalfHeight * 1.6, 4, 4, (x, y) => {
      const px = side * options.eyeX + x;
      const py = options.eyeY + y;
      return [px, py, surfaceZ(px, py) + sign * 0.003];
    });
    root.add(meshFrom("EyeIris", "N00_000_00_EyeIris_00_EYE", [disk(-1), disk(1)]));
  }
  if (options.bangs) {
    const bangs = meshFrom("HairBangs", "N00_000_Hair_00_HAIR", [grid(0.2, 0.08, 8, 4, (x, y) => [x, options.eyeY + 0.01 + y, sign * (FACE_Z + 0.03)])]);
    bangs.userData.toonstudioComponent = "hair";
    root.add(bangs);
  }
  const scene = new Scene();
  scene.add(root);
  scene.updateMatrixWorld(true);
  return { scene, root, face, options, vrm: { scene: root, meta: { metaVersion: sign > 0 ? "1" : "0" }, humanoid: null } };
}

/** 모델 좌표 (x, y) 앞에서 쏜 광선의 표면점(실제 포인터 → 표면점 변환을 쓴다). 기본은 얼굴 피부 메시. */
export function syntheticInkAnchorAt(head: SyntheticInkHead, x: number, y: number, modelKey: string, meshName = "Face"): CharacterSurfaceInkAnchor {
  const sign = head.options.frontSign ?? 1;
  const target = head.root.getObjectByName(meshName);
  if (!target) throw new Error(`합성 두상에 ${meshName} 메시가 없어요.`);
  const raycaster = new Raycaster(new Vector3(x, y, sign * 1), new Vector3(0, 0, -sign));
  const hit = raycaster.intersectObject(target, false)[0];
  if (!hit) throw new Error(`합성 얼굴에 맞지 않았어요: ${x}, ${y}`);
  const anchor = characterSurfaceAnchorFromIntersection(hit, modelKey, 0.5);
  if (!anchor) throw new Error("표면점을 만들지 못했어요.");
  return anchor;
}

export const SYNTHETIC_INK_STYLE: CharacterSurfaceInkStyle = Object.freeze({
  color: "#171717", widthMode: "surface", baseWidth: 0.008, opacity: 1, taperStart: 0.08, taperEnd: 0.12,
  pressureWidth: 0.65, pressureOpacity: 0, smoothing: 0.35, surfaceOffset: 0.0008, cap: "round", join: "round", frontFacesOnly: true,
});

/** (x, y) 점들을 잇는 얼굴 피부 위 획. */
export function syntheticInkStroke(
  head: SyntheticInkHead,
  strokeId: string,
  points: readonly (readonly [number, number])[],
  modelKey: string,
  meshName = "Face",
): CharacterSurfaceInkStroke {
  const anchors = points.map(([x, y]) => syntheticInkAnchorAt(head, x, y, modelKey, meshName));
  return Object.freeze({
    strokeId,
    meshAssetId: anchors[0]!.meshAssetId,
    topologyRevision: anchors[0]!.topologyRevision,
    anchors: Object.freeze(anchors),
    style: SYNTHETIC_INK_STYLE,
    status: "valid",
  });
}

/** 왼눈(캐릭터 기준) 위 쌍꺼풀 띠를 가로지르는 점들. 눈 반높이의 1.6배 위. */
export function leftCreasePoints(options: SyntheticInkHeadOptions, count = 6): readonly (readonly [number, number])[] {
  const sign = options.frontSign ?? 1;
  return Array.from({ length: count }, (_, index) => {
    const t = count === 1 ? 0 : index / (count - 1);
    return [sign * (options.eyeX - options.eyeHalfWidth * 0.8 + t * options.eyeHalfWidth * 1.6), options.eyeY + options.eyeHalfHeight * 1.6] as const;
  });
}
