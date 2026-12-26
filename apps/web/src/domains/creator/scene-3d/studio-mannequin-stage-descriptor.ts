import { InterleavedBufferAttribute, InstancedMesh, Mesh, SkinnedMesh, Vector3, type Object3D } from "three";
import type { QuickExpressionPresetId } from "./studio-3d-tactile-pose-controls";
import type { StudioMannequinHandState } from "./studio-mannequin-ecorche-anatomy";
import { studioMannequinPalmPoint } from "./studio-mannequin-hand-geometry";
import { canonicalizeStudioMannequinAngle, STUDIO_MANNEQUIN_PARAM_RANGES, type StudioMannequinVec3 } from "./studio-mannequin-model";
import { canonicalizeStudioMannequinHands, type StudioMannequinPose } from "./studio-mannequin-poses";
import type { StudioMannequinSceneFigure } from "./studio-mannequin-scene-figure";
import { readMannequinPoseAndHands } from "./studio-mannequin-sqlite-state-validation";

/** 접힌 자세의 외곽 높이와 실제 키를 구분한다. 바닥 기준점은 골반 바로 아래다. */
export interface DrawingFigure {
  readonly id: "lead" | "partner";
  readonly heightM: number;
  readonly yawRad: number;
  readonly floor: StudioMannequinVec3;
  readonly pose: StudioMannequinPose;
  readonly hands: StudioMannequinHandState;
  readonly palm?: DrawingPalmContact;
  readonly expression?: QuickExpressionPresetId;
}

export function captureDrawingFigure(figure: StudioMannequinSceneFigure): DrawingFigure {
  const { heightM, fingerPose } = figure.spec();
  const pose = figure.readPose();
  const state = figure.getEcorcheState();
  const hands = canonicalizeStudioMannequinHands({
    fingerPose: state.fingerPose ?? fingerPose ?? {},
    leftSplayDeg: state.leftSplayDeg, rightSplayDeg: state.rightSplayDeg,
  });
  if (!hands) throw new Error("장면에 옮길 손 모양을 읽지 못했습니다.");
  const floor = figure.root.localToWorld(new Vector3(...pose.pelvisOffset)).setY(0).toArray();
  return {
    id: figure.id, heightM, yawRad: canonicalizeStudioMannequinAngle(figure.root.rotation.y),
    floor, pose, hands, ...(state.expression ? { expression: state.expression } : {}),
  };
}

export interface DrawingPalmContact {
  readonly side: "left" | "right";
  readonly point: StudioMannequinVec3;
  readonly normal: StudioMannequinVec3;
}

function raisedPalm(figure: StudioMannequinSceneFigure, state: DrawingFigure, side: DrawingPalmContact["side"]) {
  const hand = state.hands.fingerPose[side];
  if (hand && Object.values(hand).some(curls => curls.some(curl => curl > 12))) return null;
  const wrist = figure.joints().get(`${side}Hand`);
  const shoulder = figure.joints().get(`${side}UpperArm`);
  if (!wrist || !shoulder || wrist.getWorldPosition(new Vector3()).y <= shoulder.getWorldPosition(new Vector3()).y) return null;
  const up = new Vector3(0, -1, 0).transformDirection(wrist.matrixWorld);
  const normal = new Vector3(0, 0, 1).transformDirection(wrist.matrixWorld);
  if (up.y < 0.5) return null;
  const point = wrist.localToWorld(new Vector3(...studioMannequinPalmPoint(figure.spec())));
  return { side, point, normal };
}

/** 활짝 편 두 손이 실제로 맞닿은 경우에만 각 인형에 독립적인 접점을 남긴다. */
export function captureDrawingPair(figures: readonly StudioMannequinSceneFigure[]): DrawingFigure[] {
  const states = figures.map(captureDrawingFigure);
  if (figures.length !== 2 || figures[0].id === figures[1].id) return states;
  for (const side of ["left", "right"] as const) {
    const a = raisedPalm(figures[0], states[0], side);
    const b = raisedPalm(figures[1], states[1], side === "left" ? "right" : "left");
    if (!a || !b || a.point.distanceTo(b.point) > 0.012 || a.normal.dot(b.normal) > -0.96) continue;
    const point = a.point.lerp(b.point, 0.5).toArray();
    const normal = a.normal.sub(b.normal).normalize();
    return [
      { ...states[0], palm: { side: a.side, point, normal: normal.toArray() } },
      { ...states[1], palm: { side: b.side, point: [...point], normal: normal.negate().toArray() } },
    ];
  }
  return states;
}

/** 정적 모델은 바닥 중심으로 다시 정렬되므로 골반도 그 좌표로 기록한다. */
export function drawingFigureExtras(figure: DrawingFigure, origin: Vector3) {
  const { id, floor, palm, ...settings } = figure;
  return {
    studioMannequinFigureId: id,
    studioMannequinPoseOrigin: origin.toArray(),
    studioDrawingPose: {
      ...settings, floor: [floor[0] - origin.x, 0, floor[2] - origin.z],
      ...(palm && { palm: { ...palm, point: new Vector3(...palm.point).sub(origin).toArray() } }),
    },
  };
}

function point(value: unknown): value is StudioMannequinVec3 {
  return Array.isArray(value) && value.length === 3
    && value.every(coordinate => Number.isFinite(coordinate) && Math.abs(coordinate) <= 10_000);
}

function readPalm(value: unknown, floor: StudioMannequinVec3, heightM: number): DrawingPalmContact | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { side, point: target, normal } = value as Record<string, unknown>;
  if ((side !== "left" && side !== "right") || !point(target) || !point(normal)
    || target[1] < 0 || target[1] > 1.6 * heightM || Math.hypot(target[0] - floor[0], target[2] - floor[2]) > heightM
    || Math.abs(Math.hypot(...normal) - 1) > 1e-5) return null;
  return { side, point: [...target], normal: [...normal] };
}

function expressionId(value: unknown): value is QuickExpressionPresetId {
  return value === "calm" || value === "smile" || value === "angry" || value === "sad" || value === "surprise";
}

/** 파일명이나 임의 extras만으로 일반 모델에 인형의 교체 도구를 열지 않는다. */
export function readDrawingFigure(root: Object3D): DrawingFigure | null {
  const node = root.children[0];
  if (root.children.length !== 1 || !(node instanceof Mesh) || node instanceof SkinnedMesh
    || node instanceof InstancedMesh || node.children.length || node.position.lengthSq()
    || node.quaternion.w !== 1 || node.scale.x !== 1 || node.scale.y !== 1 || node.scale.z !== 1) return null;
  const { studioMannequinFigureId: id, studioMannequinPoseOrigin, studioDrawingPose } = node.userData;
  const stored: unknown = studioDrawingPose;
  if ((id !== "lead" && id !== "partner") || !point(studioMannequinPoseOrigin)
    || !stored || typeof stored !== "object" || Array.isArray(stored)) return null;
  const { floor, heightM, yawRad, pose, hands, expression, palm: rawPalm } = stored as Record<string, unknown>;
  const [min, max] = STUDIO_MANNEQUIN_PARAM_RANGES.heightCm;
  if (typeof heightM !== "number" || !Number.isFinite(heightM) || heightM < min / 100 || heightM > max / 100
    || typeof yawRad !== "number" || !Number.isFinite(yawRad) || Math.abs(yawRad) > Math.PI
    || (expression !== undefined && !expressionId(expression))
    || !point(floor) || floor[1] !== 0) return null;

  const { geometry } = node;
  const { position, color, normal } = geometry.attributes;
  // 공급된 GLB에서 읽은 세 속성은 생성 시 사용한 한 버퍼를 공유한다.
  if (!geometry.index || geometry.index.count % 3 || !(position instanceof InterleavedBufferAttribute)
    || !(normal instanceof InterleavedBufferAttribute) || !(color instanceof InterleavedBufferAttribute)
    || position.data.stride !== 9 || position.data !== normal.data || color.data !== position.data
    || position.offset !== 0 || normal.offset !== 3 || color.offset !== 6) return null;
  const bounds = geometry.boundingBox;
  if (!bounds || bounds.isEmpty() || Math.abs(bounds.min.y) > 1e-5
    || Math.abs(bounds.min.x + bounds.max.x) > 1e-5 || Math.abs(bounds.min.z + bounds.max.z) > 1e-5
    || Math.abs(floor[0]) > heightM || Math.abs(floor[2]) > heightM) return null;
  const state = readMannequinPoseAndHands(pose, hands);
  const palm = readPalm(rawPalm, floor, heightM);
  if (!state || (rawPalm !== undefined && !palm)) return null;
  return { id, heightM, yawRad, floor: [...floor], ...state, ...(palm && { palm }), ...(expression ? { expression } : {}) };
}
