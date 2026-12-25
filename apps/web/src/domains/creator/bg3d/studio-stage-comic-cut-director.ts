/**
 * 통합 3D 스테이지 원클릭 웹툰 컷 연출 감독 · 시선/고개 자동 추적 · 3D→2D 감정 기호/말풍선 투영 엔진.
 *
 * 3D 캐릭터의 머리·가슴 월드 좌표를 컷 카메라 평면으로 투영해 인물 얼굴을 가리지 않는 말풍선·감정 기호
 * 배치를 자동 산출하고, 카메라 또는 대화 상대를 향한 목·머리 자연 시선 추적을 계산한다.
 */

import {
  resolveStageHumanoidJointMap,
  type StageJointDescriptorLike,
} from "./studio-stage-pose-presets";

export type ComicEmotionSymbolId =
  | "none"
  | "sweat-drop"
  | "shock-burst"
  | "sparkle-bloom"
  | "anger-vein"
  | "gloom-lines"
  | "question-mark";

export interface ComicEmotionSymbolSpec {
  readonly id: ComicEmotionSymbolId;
  readonly labelKo: string;
  readonly labelEn: string;
  /** 머리 기준 상대 오프셋 `[dxMeters, dyMeters]` */
  readonly headOffsetMeters: readonly [number, number];
  readonly recommendedExpressionId: string;
}

export const STUDIO_STAGE_COMIC_EMOTION_SYMBOLS: readonly ComicEmotionSymbolSpec[] = Object.freeze([
  { id: "none", labelKo: "기호 없음", labelEn: "None", headOffsetMeters: [0, 0], recommendedExpressionId: "neutral" },
  { id: "sweat-drop", labelKo: "당황 땀방울", labelEn: "Sweat Drop", headOffsetMeters: [0.16, 0.12], recommendedExpressionId: "sorrow" },
  { id: "shock-burst", labelKo: "충격 섬광", labelEn: "Shock Flash", headOffsetMeters: [0, 0.26], recommendedExpressionId: "surprised" },
  { id: "sparkle-bloom", labelKo: "호감 반짝임", labelEn: "Starlight", headOffsetMeters: [-0.18, 0.16], recommendedExpressionId: "joy" },
  { id: "anger-vein", labelKo: "분노 스파크", labelEn: "Anger Spark", headOffsetMeters: [0.15, 0.18], recommendedExpressionId: "angry" },
  { id: "gloom-lines", labelKo: "침묵 다크라인", labelEn: "Gloom Lines", headOffsetMeters: [0.18, 0.08], recommendedExpressionId: "sorrow" },
  { id: "question-mark", labelKo: "의문 물음표", labelEn: "Question", headOffsetMeters: [0.18, 0.24], recommendedExpressionId: "neutral" },
]);

export interface ComicPanelBeatPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly badgeKo: string;
  readonly cameraPresetId: "front" | "overShoulder" | "low" | "side" | "top";
  readonly fovDegrees: number;
  readonly twoPointPerspective: boolean;
  readonly gazeTargetMode: "camera" | "partner" | "forward";
  readonly suggestedPoseId: string;
}

export const STUDIO_STAGE_COMIC_PANEL_BEATS: readonly ComicPanelBeatPreset[] = Object.freeze([
  {
    id: "beat-bust-monologue",
    labelKo: "바스트업 독백 컷",
    labelEn: "Bust-Up Monologue",
    badgeKo: "감정선 집중",
    cameraPresetId: "front",
    fovDegrees: 28,
    twoPointPerspective: true,
    gazeTargetMode: "camera",
    suggestedPoseId: "relaxed-stand",
  },
  {
    id: "beat-ots-dialogue",
    labelKo: "어깨너머 대화 컷 (OTS)",
    labelEn: "Over-The-Shoulder",
    badgeKo: "2인 대화 정석",
    cameraPresetId: "overShoulder",
    fovDegrees: 36,
    twoPointPerspective: true,
    gazeTargetMode: "partner",
    suggestedPoseId: "dialogue-explain",
  },
  {
    id: "beat-low-heroic",
    labelKo: "로우앵글 위압·등장",
    labelEn: "Low-Angle Reveal",
    badgeKo: "클라이맥스",
    cameraPresetId: "low",
    fovDegrees: 54,
    twoPointPerspective: false,
    gazeTargetMode: "camera",
    suggestedPoseId: "confident-crossed",
  },
  {
    id: "beat-high-isolation",
    labelKo: "하이앵글 고립·회상",
    labelEn: "High-Angle Isolation",
    badgeKo: "공간감 강조",
    cameraPresetId: "top",
    fovDegrees: 44,
    twoPointPerspective: false,
    gazeTargetMode: "forward",
    suggestedPoseId: "contrapposto-idle",
  },
  {
    id: "beat-action-callout",
    labelKo: "광각 정면 지목·선언",
    labelEn: "Wide Action Callout",
    badgeKo: "박력 연출",
    cameraPresetId: "front",
    fovDegrees: 64,
    twoPointPerspective: false,
    gazeTargetMode: "camera",
    suggestedPoseId: "dramatic-point",
  },
  {
    id: "beat-cafe-seated-talk",
    labelKo: "테이블 착석 대면 컷",
    labelEn: "Seated Table Talk",
    badgeKo: "실내 일상",
    cameraPresetId: "side",
    fovDegrees: 34,
    twoPointPerspective: true,
    gazeTargetMode: "partner",
    suggestedPoseId: "chair-seated",
  },
]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export interface GazeTrackingAngles {
  readonly neckYawDeg: number;
  readonly neckPitchDeg: number;
  readonly headYawDeg: number;
  readonly headPitchDeg: number;
}

/**
 * 캐릭터 머리 위치·몸통 회전 기준에서 목표 지점(카메라 또는 상대 인물)을 자연스럽게 바라보도록
 * 목(35%)과 머리(65%)의 해부학적 한계 내 회전각을 분배한다.
 */
export function solveCharacterGazeTrackingAngles(input: {
  readonly actorHeadWorld: readonly [number, number, number];
  readonly actorYawRadians: number;
  readonly targetWorld: readonly [number, number, number];
}): GazeTrackingAngles {
  const dx = input.targetWorld[0] - input.actorHeadWorld[0];
  const dy = input.targetWorld[1] - input.actorHeadWorld[1];
  const dz = input.targetWorld[2] - input.actorHeadWorld[2];
  const horizontalDist = Math.hypot(dx, dz);

  if (horizontalDist < 1e-4 || ![horizontalDist, dy, input.actorYawRadians].every(Number.isFinite)) {
    return { neckYawDeg: 0, neckPitchDeg: 0, headYawDeg: 0, headPitchDeg: 0 };
  }

  const offset = Math.atan2(dx, dz) - input.actorYawRadians;
  const deltaYawRad = Math.atan2(Math.sin(offset), Math.cos(offset));

  const totalYawDeg = clamp((deltaYawRad * 180) / Math.PI, -82, 82);
  const totalPitchDeg = clamp((-Math.atan2(dy, horizontalDist) * 180) / Math.PI, -42, 42);

  return {
    neckYawDeg: Math.round(totalYawDeg * 0.35 * 10) / 10,
    neckPitchDeg: Math.round(totalPitchDeg * 0.35 * 10) / 10,
    headYawDeg: Math.round(totalYawDeg * 0.65 * 10) / 10,
    headPitchDeg: Math.round(totalPitchDeg * 0.65 * 10) / 10,
  };
}

// 옆을 보며 고개를 숙일 때도 시선이 상대의 눈에 닿도록 좌우 회전 뒤에 상하 회전을 적용한다.
// 목의 기울기는 머리 좌표에서 먼저 되돌린다. X(-목) · Y(좌우) · X(목 + 상하) 순서다.
function gazeRotation(yaw: number, pitch: number, neckPitch = 0): readonly [number, number, number, number] {
  const halfYaw = yaw * Math.PI / 360;
  const halfPitch = pitch * Math.PI / 360;
  const tilt = halfPitch + neckPitch * Math.PI / 180;
  return [
    Math.cos(halfYaw) * Math.sin(halfPitch),
    Math.sin(halfYaw) * Math.cos(tilt),
    -Math.sin(halfYaw) * Math.sin(tilt),
    Math.cos(halfYaw) * Math.cos(halfPitch),
  ];
}

export function buildCharacterGazeJointOverrides(
  joints: readonly StageJointDescriptorLike[],
  gaze: GazeTrackingAngles,
): readonly { readonly jointKey: string; readonly rotation: readonly [number, number, number, number] }[] {
  const slotMap = resolveStageHumanoidJointMap(joints);
  const overrides: { jointKey: string; rotation: readonly [number, number, number, number] }[] = [];
  const neck = slotMap.get("neck");
  const head = slotMap.get("head");
  // 한 관절만 있는 리그도 작은 움직임은 목표까지 돌리고, 큰 회전은 해당 관절의 한계에서 멈춘다.
  const yaw = gaze.neckYawDeg + gaze.headYawDeg;
  const pitch = gaze.neckPitchDeg + gaze.headPitchDeg;
  if (neck) {
    overrides.push({
      jointKey: neck.key,
      rotation: head ? gazeRotation(gaze.neckYawDeg, gaze.neckPitchDeg)
        : gazeRotation(clamp(yaw, -29, 29), clamp(pitch, -15, 15)),
    });
  }
  if (head) {
    overrides.push({
      jointKey: head.key,
      rotation: neck ? gazeRotation(gaze.headYawDeg, gaze.headPitchDeg, gaze.neckPitchDeg)
        : gazeRotation(clamp(yaw, -53, 53), clamp(pitch, -27, 27)),
    });
  }
  return overrides;
}

export interface ProjectedComicActorOverlay {
  readonly actorId: string;
  /** 정규화 컷 좌표계 `(u, v)` (`[0..1]`, 좌상단 원점) */
  readonly headScreenUV: readonly [number, number];
  /** 얼굴을 가리지 않는 말풍선 중심 추천 좌표 `(u, v)` */
  readonly balloonCenterUV: readonly [number, number];
  /** 말풍선 꼬리가 가리킬 입 근처 좌표 `(u, v)` */
  readonly balloonTailUV: readonly [number, number];
  /** 감정 기호 배치 좌표 `(u, v)` */
  readonly emotionSymbolUV: readonly [number, number];
}

/**
 * 3D 인물 위치와 핀홀 카메라(위치·타깃·수직 FOV·종횡비)로부터
 * 인물 얼굴을 침범하지 않는 말풍선·꼬리·감정 기호 정규화 2D 컷 좌표를 산출한다.
 */
export function projectComicOverlayAnchorsToNormalizedCut(input: {
  readonly actors: ReadonlyArray<{
    readonly id: string;
    readonly basePositionMeters: readonly [number, number, number];
    readonly heightMeters?: number;
  }>;
  readonly cameraPosition: readonly [number, number, number];
  readonly cameraTarget: readonly [number, number, number];
  readonly verticalFovDeg: number;
  readonly aspectRatio?: number;
  readonly emotionSymbolId?: ComicEmotionSymbolId;
}): readonly ProjectedComicActorOverlay[] {
  const aspect = Math.max(0.3, input.aspectRatio ?? 0.72);
  const halfTanY = Math.tan((clamp(input.verticalFovDeg, 10, 100) * Math.PI) / 360);
  const halfTanX = halfTanY * aspect;

  // 카메라 로컬 기저 벡터(forward, right, up) 정규화
  let fx = input.cameraTarget[0] - input.cameraPosition[0];
  let fy = input.cameraTarget[1] - input.cameraPosition[1];
  let fz = input.cameraTarget[2] - input.cameraPosition[2];
  const fLen = Math.hypot(fx, fy, fz) || 1;
  fx /= fLen;
  fy /= fLen;
  fz /= fLen;

  // right = normalize(cross(forward, worldUp=[0,1,0])) = [-fz, 0, fx]
  let rx = -fz;
  let ry = 0;
  let rz = fx;
  const rLen = Math.hypot(rx, ry, rz) || 1;
  rx /= rLen;
  ry /= rLen;
  rz /= rLen;

  // up = cross(right, forward)
  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

  const symbolSpec =
    STUDIO_STAGE_COMIC_EMOTION_SYMBOLS.find((item) => item.id === (input.emotionSymbolId ?? "none"))
    ?? STUDIO_STAGE_COMIC_EMOTION_SYMBOLS[0]!;

  const projectPoint = (wx: number, wy: number, wz: number): readonly [number, number] => {
    const vx = wx - input.cameraPosition[0];
    const vy = wy - input.cameraPosition[1];
    const vz = wz - input.cameraPosition[2];
    const depth = Math.max(0.25, vx * fx + vy * fy + vz * fz);
    const ndcX = (vx * rx + vy * ry + vz * rz) / (depth * halfTanX);
    const ndcY = (vx * ux + vy * uy + vz * uz) / (depth * halfTanY);
    const u = clamp(0.5 + ndcX * 0.5, 0.06, 0.94);
    const v = clamp(0.5 - ndcY * 0.5, 0.06, 0.94);
    return [Math.round(u * 1000) / 1000, Math.round(v * 1000) / 1000];
  };

  return input.actors.map((actor, index) => {
    const h = actor.heightMeters ?? 1.7;
    const headX = actor.basePositionMeters[0];
    const headY = actor.basePositionMeters[1] + h * 0.91;
    const headZ = actor.basePositionMeters[2];

    const headScreenUV = projectPoint(headX, headY, headZ);
    const mouthUV = projectPoint(headX, actor.basePositionMeters[1] + h * 0.86, headZ);
    const symbolUV = projectPoint(
      headX + symbolSpec.headOffsetMeters[0],
      headY + symbolSpec.headOffsetMeters[1],
      headZ,
    );

    // 화면 좌측 인물은 좌상단 여백, 우측 인물은 우상단 여백으로 말풍선을 분산 배치해 얼굴 가림 방지
    const placeLeft = headScreenUV[0] <= 0.5 ? index % 2 === 0 : index % 2 !== 0;
    const balloonU = clamp(headScreenUV[0] + (placeLeft ? -0.22 : 0.22), 0.14, 0.86);
    const balloonV = clamp(headScreenUV[1] - 0.16, 0.1, 0.78);

    return {
      actorId: actor.id,
      headScreenUV,
      balloonCenterUV: [Math.round(balloonU * 1000) / 1000, Math.round(balloonV * 1000) / 1000],
      balloonTailUV: mouthUV,
      emotionSymbolUV: symbolUV,
    };
  });
}
