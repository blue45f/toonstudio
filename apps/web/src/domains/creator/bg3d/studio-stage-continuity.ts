/** Local Stage composition helpers: eyeline geometry, suggested balloon positions and joint poses. */
import type { ProjectedComicActorOverlay } from "./studio-stage-comic-cut-director";
import {
  resolveStagePackSelection, type StagePackSelection, type StudioStageVerifiedMcpAssetEntry,
} from "./studio-stage-mcp-asset-packs";
import {
  resolveStageHumanoidJointMap,
  stageEulerDegreesToQuaternion,
  type StageHumanoidBoneSlot,
  type StageJointDescriptorLike,
} from "./studio-stage-pose-presets";

export type StageAxisSideSign = -1 | 0 | 1;

export interface TwoShot180DegreeContinuityInput {
  readonly actorAWorld: readonly [number, number, number];
  readonly actorBWorld: readonly [number, number, number];
  readonly actorAHeightMeters?: number;
  readonly actorBHeightMeters?: number;
  readonly actorAEyeWorld?: readonly [number, number, number];
  readonly actorBEyeWorld?: readonly [number, number, number];
  readonly cameraPosition: readonly [number, number, number];
  readonly referenceSideSign?: StageAxisSideSign | null;
}

export interface TwoShot180DegreeContinuityReport {
  readonly currentSideSign: StageAxisSideSign;
  readonly crossedAxis: boolean;
  readonly actorDistanceMeters: number;
  readonly eyelinePitchAToBDeg: number;
  readonly statusKo: string;
  readonly statusEn: string;
}

/**
 * 두 인물 A→B 대화 축에 대한 카메라 평면 외적 부호를 판정하여 연속 컷 사이의 180도 시선축 침범 여부와
 * 두 눈의 월드 좌표로 올려다보거나 내려다볼 각도를 계산한다. 눈 정보가 없으면 신장을 사용한다.
 */
export function evaluateTwoShot180DegreeContinuity(
  input: TwoShot180DegreeContinuityInput,
): TwoShot180DegreeContinuityReport {
  const ax = input.actorAWorld[0];
  const az = input.actorAWorld[2];
  const bx = input.actorBWorld[0];
  const bz = input.actorBWorld[2];
  const cx = input.cameraPosition[0];
  const cz = input.cameraPosition[2];

  const abx = bx - ax;
  const abz = bz - az;
  const actorDistanceMeters = Number(Math.hypot(abx, abz).toFixed(2));

  // 2D XZ 평면 외적: (B - A) x (Cam - A)
  const cross = abx * (cz - az) - abz * (cx - ax);
  const eps = Math.max(0.02, actorDistanceMeters * 0.04);
  const currentSideSign: StageAxisSideSign = actorDistanceMeters < 0.04 ? 0 : cross > eps ? 1 : cross < -eps ? -1 : 0;

  const ref = input.referenceSideSign ?? null;
  const crossedAxis =
    ref !== null && ref !== 0 && currentSideSign !== 0 && currentSideSign !== ref;

  // 180도 기준은 인물의 자리로 유지한다. 고개를 내밀거나 숙인 경우의 각도만 두 눈 중심 사이로 구한다.
  const a = input.actorAEyeWorld, b = input.actorBEyeWorld;
  const measured = a && b && a.every(Number.isFinite) && b.every(Number.isFinite) ? { a, b } : null;
  const eyeAY = measured?.a[1] ?? input.actorAWorld[1] + (input.actorAHeightMeters ?? 1.7) * 0.91;
  const eyeBY = measured?.b[1] ?? input.actorBWorld[1] + (input.actorBHeightMeters ?? 1.7) * 0.91;
  const horiz = measured ? Math.hypot(measured.b[0] - measured.a[0], measured.b[2] - measured.a[2])
    : Math.max(0.25, actorDistanceMeters);
  const eyelinePitchAToBDeg = Number(((Math.atan2(eyeBY - eyeAY, horiz) * 180) / Math.PI).toFixed(1));

  const levelLabel = measured ? `거의 수평 · ${eyelinePitchAToBDeg.toFixed(1)}°` : "눈높이 수평";
  const pitchLabelKo =
    Math.abs(eyelinePitchAToBDeg) < 1.5
      ? levelLabel
      : eyelinePitchAToBDeg > 0
        ? `시선 +${eyelinePitchAToBDeg.toFixed(1)}° 올려보기`
        : `시선 ${eyelinePitchAToBDeg.toFixed(1)}° 내려보기`;

  const statusKo = crossedAxis
    ? `180도 시선축 침범 주의 · 좌우 인물 위치 반전됨 (${pitchLabelKo})`
    : ref !== null && ref !== 0
      ? currentSideSign === 0 ? "카메라가 시선축 부근에 있어 방향을 판별할 수 없어요." : `180도 시선축 유지 · 거리 ${actorDistanceMeters.toFixed(1)}m (${pitchLabelKo})`
      : `대화 거리 ${actorDistanceMeters.toFixed(1)}m · ${pitchLabelKo}`;

  const statusEn = crossedAxis
    ? `180° axis crossed · screen left/right flipped (${eyelinePitchAToBDeg.toFixed(1)}° eyeline)`
    : ref !== null && ref !== 0
      ? currentSideSign === 0 ? "Camera is too close to the axis to determine a side." : `180° axis preserved · ${actorDistanceMeters.toFixed(1)}m (${eyelinePitchAToBDeg.toFixed(1)}° eyeline)`
      : `2-shot ${actorDistanceMeters.toFixed(1)}m · ${eyelinePitchAToBDeg.toFixed(1)}° eyeline`;

  return Object.freeze({
    currentSideSign,
    crossedAxis,
    actorDistanceMeters,
    eyelinePitchAToBDeg,
    statusKo,
    statusEn,
  });
}

export interface ScrollOrderedComicActorOverlay extends ProjectedComicActorOverlay {
  /** 세로 스크롤 읽기 순서 (1 = 선창 상단, 2 = 후창 하단) */
  readonly readingOrder: number;
}

/**
 * 한국 세로 스크롤 웹툰 읽기 호흡(좌상단 선창 → 우하단 후창)에 맞춰 말풍선 순번을 부여하고,
 * 인접 말풍선의 추천 중심 간격을 가능한 범위에서 벌린다. 실제 말풍선 경계 겹침 검사는 하지 않는다.
 */
export function suggestScrollBalloonOrder(
  overlays: readonly ProjectedComicActorOverlay[],
  minSeparationUV = 0.22,
): readonly ScrollOrderedComicActorOverlay[] {
  if (overlays.length === 0) return [];
  const indexed = overlays.map((ov, idx) => ({ ov, idx }));
  // 화면 좌상단(작은 v 우선, 동률 시 작은 u 우선) 순으로 선창/후창 정렬
  indexed.sort((a, b) => {
    const row = (v: number) => Math.floor(v / 0.08);
    return row(a.ov.headScreenUV[1]) - row(b.ov.headScreenUV[1])
      || a.ov.headScreenUV[0] - b.ov.headScreenUV[0]
      || a.idx - b.idx;
  });

  const placed: ScrollOrderedComicActorOverlay[] = [];
  for (let orderIdx = 0; orderIdx < indexed.length; orderIdx += 1) {
    const current = indexed[orderIdx]!.ov;
    let [bu, bv] = current.balloonCenterUV;

    const clamp = (v: number) => Math.min(0.86, Math.max(0.14, v));
    const score = (u: number, v: number) => Math.min(
      Infinity, ...placed.map((prev) => Math.hypot(u - prev.balloonCenterUV[0], v - prev.balloonCenterUV[1])),
    );
    if (score(bu, bv) < minSeparationUV) {
      let bestDistance = score(bu, bv);
      const [u, v] = [bu, bv];
      for (const [du, dv] of [[0, 0.22], [0.22, 0], [-0.22, 0], [0, -0.22], [0.22, 0.22], [-0.22, 0.22], [0.22, -0.22], [-0.22, -0.22]] as const) {
        const [candidateU, candidateV] = [clamp(u + du), clamp(v + dv)];
        const distance = score(candidateU, candidateV);
        if (distance <= bestDistance) continue;
        [bu, bv] = [candidateU, candidateV];
        bestDistance = distance;
        if (distance >= minSeparationUV) break;
      }
    }

    placed.push(
      Object.freeze({
        ...current,
        balloonCenterUV: [Number(bu.toFixed(3)), Number(bv.toFixed(3))] as const,
        readingOrder: orderIdx + 1,
      }),
    );
  }
  return Object.freeze(placed);
}

export interface StudioStagePropGripPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly rotationsDeg: Partial<Record<StageHumanoidBoneSlot, readonly [number, number, number]>>;
}

export const STUDIO_STAGE_PROP_GRIP_PRESETS: readonly StudioStagePropGripPreset[] = Object.freeze([
  Object.freeze({
    id: "grip-right-sword-wand",
    labelKo: "오른손 검·스태프 파지",
    labelEn: "Right Sword / Wand Grip",
    rotationsDeg: {
      rightUpperArm: [34, -12, 44] as const,
      rightLowerArm: [52, -24, 14] as const,
      rightHand: [-18, -8, 12] as const,
    },
  }),
  Object.freeze({
    id: "grip-left-heater-shield",
    labelKo: "왼팔 방패 전면 가드",
    labelEn: "Left Shield Guard",
    rotationsDeg: {
      leftUpperArm: [42, 24, -38] as const,
      leftLowerArm: [68, 42, -16] as const,
      leftHand: [6, 14, -8] as const,
    },
  }),
  Object.freeze({
    id: "grip-both-desk-laptop",
    labelKo: "양손 책상·노트북 타이핑",
    labelEn: "Both Hands Laptop Typing",
    rotationsDeg: {
      leftUpperArm: [32, 14, -52] as const,
      leftLowerArm: [62, 22, -12] as const,
      leftHand: [-12, 8, -6] as const,
      rightUpperArm: [32, -14, 52] as const,
      rightLowerArm: [62, -22, 12] as const,
      rightHand: [-12, -8, 6] as const,
    },
  }),
]);

/** 기존 하체·척추 자세를 유지한 채 선택한 소품 파지용 상지(팔·손목) 관절 회전만 생성한다. */
export function buildStagePropGripJointOverrides(
  joints: readonly StageJointDescriptorLike[],
  preset: StudioStagePropGripPreset,
): readonly { readonly jointKey: string; readonly rotationOffset: readonly [number, number, number, number] }[] {
  const slotMap = resolveStageHumanoidJointMap(joints);
  const overrides: { readonly jointKey: string; readonly rotationOffset: readonly [number, number, number, number] }[] = [];
  for (const [slot, euler] of Object.entries(preset.rotationsDeg) as ReadonlyArray<
    readonly [StageHumanoidBoneSlot, readonly [number, number, number] | undefined]
  >) {
    if (!euler) continue;
    const joint = slotMap.get(slot);
    if (!joint) return [];
    overrides.push({
      jointKey: joint.key,
      rotationOffset: stageEulerDegreesToQuaternion(euler[0], euler[1], euler[2]),
    });
  }
  return Object.freeze(overrides);
}

export interface StudioStageRightsBomRecord {
  readonly assetId: string;
  readonly labelKo: string;
  readonly providerId: StudioStageVerifiedMcpAssetEntry["providerId"];
  readonly licenseTier: StudioStageVerifiedMcpAssetEntry["rightsLicenseTier"];
  readonly attribution?: string;
  readonly sourceUrl?: string;
  readonly licenseUrl?: string;
  readonly sha256Short: string;
  readonly sourceTaskId: string | null;
}

export interface StudioStageRightsBomManifest {
  readonly uniqueAssetCount: number;
  readonly uncataloguedCount: number;
  readonly records: readonly StudioStageRightsBomRecord[];
  readonly summaryKo: string;
  readonly summaryEn: string;
}

/** 입력에 포함된 카탈로그 에셋의 출처 정보만 요약한다. 장면의 권리나 내보내기 적합성은 판정하지 않는다. */
export function buildStudioStageMcpRightsBomManifest(
  spawnedIds: readonly StagePackSelection[],
): StudioStageRightsBomManifest {
  const uniqueIds = new Map(spawnedIds.map(item => {
    const entry = resolveStagePackSelection(item);
    const key = entry?.sha256 ?? (typeof item === "string" ? item : item.id + ":" + item.sha256);
    return [key, entry];
  }));
  const records: StudioStageRightsBomRecord[] = [];

  for (const found of uniqueIds.values()) {
    if (!found) continue;
    records.push(
      Object.freeze({
        assetId: found.id,
        labelKo: found.labelKo,
        providerId: found.providerId,
        licenseTier: found.rightsLicenseTier,
        sha256Short: found.sha256.slice(0, 12),
        sourceTaskId: found.varcoTaskId ?? found.tripoTaskId ?? found.meshyTaskId ?? null,
        ...(found.attribution && { attribution: found.attribution, sourceUrl: found.sourceUrl, licenseUrl: found.licenseUrl }),
      }),
    );
  }

  const uniqueAssetCount = records.length;
  const uncataloguedCount = uniqueIds.size - uniqueAssetCount;
  const unmatchedKo = uncataloguedCount > 0 ? ` · 카탈로그에 없는 항목 ${uncataloguedCount}종` : "";
  const unmatchedEn = uncataloguedCount > 0 ? ` · ${uncataloguedCount} not in catalog` : "";
  return Object.freeze({
    uniqueAssetCount,
    uncataloguedCount,
    records: Object.freeze(records),
    summaryKo: `카탈로그 출처 기록 ${uniqueAssetCount}종${unmatchedKo} · 원본이 일치하는 소재만 표시`,
    summaryEn: `${uniqueAssetCount} catalog source records${unmatchedEn} · matching files only`,
  });
}
