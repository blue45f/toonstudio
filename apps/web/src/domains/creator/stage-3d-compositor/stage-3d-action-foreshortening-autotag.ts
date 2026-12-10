/**
 * 3D 스테이지 신체 부위별 연출적 원근 과장(액션 주먹·다리 배율) & 프롬프트 난이도를 낮춘 3D 자동 태깅·직군 협업 사인오프 모듈.
 *
 * - 외부 상용 서비스 코드·상표 의존 없는 100% 클린룸 순수 도메인 모듈.
 * - `StageCompositeState`와 `harmony`에서 카메라 화각·인물 등신·원근 과장 배율·조명 켈빈·단일 잉크 굵기를 읽어
 *   작가가 복잡한 프롬프트를 직접 작성하지 않아도 되는 구조화 태그 패킷을 결정론적으로 생성한다.
 */

import type {
  StageBackgroundSlot,
  StageCompositeState,
  StageLightingAndInkHarmony,
  WebtoonCompositeFramingPreset,
} from "./stage-3d-bg-character-compositor";

export type ActionForeshorteningPresetId =
  | "neutral-proportion"
  | "foreground-fist-punch"
  | "low-angle-kick-thrust"
  | "over-shoulder-tension";

export type CollaborativePipelineRoleId =
  | "story-writer"
  | "stage-3d-director"
  | "line-color-artist"
  | "editorial-pd";

export interface ActionForeshorteningRig {
  readonly presetId: ActionForeshorteningPresetId;
  readonly leadFistScale: number;
  readonly kickLegScale: number;
  readonly torsoTwistDeg: number;
  readonly lensPerspectiveBoostPct: number;
}

export interface CollaborativeRoleSignoffState {
  readonly "story-writer": boolean;
  readonly "stage-3d-director": boolean;
  readonly "line-color-artist": boolean;
  readonly "editorial-pd": boolean;
}

export interface Stage3dAutoTaggedPromptPacket {
  readonly tagsKo: readonly string[];
  readonly tagsEn: readonly string[];
  readonly structuredPromptKo: string;
  readonly foreshorteningSummaryKo: string;
  readonly signoffProgressLabelKo: string;
  readonly readyForEditorHandoff: boolean;
}

export const ACTION_FORESHORTENING_PRESETS: readonly {
  readonly id: ActionForeshorteningPresetId;
  readonly labelKo: string;
  readonly summaryKo: string;
  readonly rig: ActionForeshorteningRig;
}[] = Object.freeze([
  {
    id: "neutral-proportion",
    labelKo: "표준 등신 비례 유지",
    summaryKo: "과장 왜곡 없이 드라마·일상 대화 컷의 안정적인 인체 비례를 유지해요.",
    rig: {
      presetId: "neutral-proportion",
      leadFistScale: 1.0,
      kickLegScale: 1.0,
      torsoTwistDeg: 0,
      lensPerspectiveBoostPct: 0,
    },
  },
  {
    id: "foreground-fist-punch",
    labelKo: "전면 주먹 타격 원근 과장",
    summaryKo: "카메라 앞 주먹을 1.85배 확대하고 상체 회전을 더해 액션 타격감을 극대화해요.",
    rig: {
      presetId: "foreground-fist-punch",
      leadFistScale: 1.85,
      kickLegScale: 1.05,
      torsoTwistDeg: 28,
      lensPerspectiveBoostPct: 45,
    },
  },
  {
    id: "low-angle-kick-thrust",
    labelKo: "로우앵글 발차기·도약 과장",
    summaryKo: "전경 다리·발끝을 1.75배 강조해 역동적인 공중전·추격 컷을 연출해요.",
    rig: {
      presetId: "low-angle-kick-thrust",
      leadFistScale: 1.15,
      kickLegScale: 1.75,
      torsoTwistDeg: -22,
      lensPerspectiveBoostPct: 40,
    },
  },
  {
    id: "over-shoulder-tension",
    labelKo: "어깨 너머 대치 압축",
    summaryKo: "전경 어깨 실루엣을 1.35배 키워 두 인물의 심리적 거리와 압박감을 강조해요.",
    rig: {
      presetId: "over-shoulder-tension",
      leadFistScale: 1.35,
      kickLegScale: 1.0,
      torsoTwistDeg: 14,
      lensPerspectiveBoostPct: 20,
    },
  },
]);

export const COLLABORATIVE_PIPELINE_ROLES: readonly {
  readonly id: CollaborativePipelineRoleId;
  readonly labelKo: string;
}[] = Object.freeze([
  { id: "story-writer", labelKo: "스토리·콘티 작가" },
  { id: "stage-3d-director", labelKo: "3D 배치·구도 연출" },
  { id: "line-color-artist", labelKo: "작화·후보정 담당" },
  { id: "editorial-pd", labelKo: "담당 PD 검수" },
]);

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
}

export function normalizeForeshorteningRig(
  rig: ActionForeshorteningRig,
): ActionForeshorteningRig {
  return Object.freeze({
    presetId: rig.presetId,
    leadFistScale: clamp(rig.leadFistScale, 0.85, 2.4),
    kickLegScale: clamp(rig.kickLegScale, 0.85, 2.2),
    torsoTwistDeg: Math.round(clamp(rig.torsoTwistDeg, -45, 45)),
    lensPerspectiveBoostPct: Math.round(clamp(rig.lensPerspectiveBoostPct, 0, 65)),
  });
}

export function buildStage3dAutoTaggedPacket(input: {
  readonly state: StageCompositeState;
  readonly background: StageBackgroundSlot;
  readonly framing: WebtoonCompositeFramingPreset;
  readonly harmony: StageLightingAndInkHarmony;
  readonly rig: ActionForeshorteningRig;
  readonly signoff: CollaborativeRoleSignoffState;
}): Stage3dAutoTaggedPromptPacket {
  const safeRig = normalizeForeshorteningRig(input.rig);
  const effectiveFocalMm = Math.max(
    14,
    Math.round(input.framing.focalLengthMm * (1 - safeRig.lensPerspectiveBoostPct / 160)),
  );

  const actorTagKo = input.state.characters
    .map(
      (c, idx) =>
        `인물${idx + 1}:${c.displayNameKo}(${c.sourceKind === "vrm-avatar" ? "3D아바타" : "웹툰원형"}·접지${(c.positionM[1] + c.footSoleLocalY).toFixed(2)}m)`,
    )
    .join(", ");

  const hasExaggeration =
    safeRig.leadFistScale > 1.05 ||
    safeRig.kickLegScale > 1.05 ||
    Math.abs(safeRig.torsoTwistDeg) >= 8;

  const foreshorteningSummaryKo = hasExaggeration
    ? `주먹 ${safeRig.leadFistScale.toFixed(2)}x · 다리 ${safeRig.kickLegScale.toFixed(2)}x · 상체 회전 ${safeRig.torsoTwistDeg}° · 실효 화각 ${effectiveFocalMm}mm`
    : `표준 인체 비례(1.00x) · 화각 ${effectiveFocalMm}mm`;

  const tagsKo: string[] = [
    `#${input.background.genreKo.replace(/\s+/gu, "")}`,
    `#${input.background.titleKo.replace(/\s+/gu, "_")}`,
    `#${input.framing.labelKo.replace(/\s+/gu, "_")}`,
    `#화각_${effectiveFocalMm}mm`,
    `#주광_${input.harmony.kelvin}K`,
    `#단일잉크_${input.harmony.inkContract.inkPx.toFixed(1)}px`,
  ];

  const tagsEn: string[] = [
    `focal_${effectiveFocalMm}mm`,
    `aspect_${input.state.aspectRatio}`,
    `kelvin_${input.harmony.kelvin}K`,
    `rim_${Math.round(input.harmony.rimIntensity * 100)}pct`,
    `cel_ink_${input.harmony.inkContract.inkPx.toFixed(1)}px`,
  ];

  if (safeRig.leadFistScale > 1.1) {
    tagsKo.push(`#주먹원근강조_${safeRig.leadFistScale.toFixed(2)}x`);
    tagsEn.push(`exaggerated_foreground_fist_${safeRig.leadFistScale.toFixed(2)}x`);
  }
  if (safeRig.kickLegScale > 1.1) {
    tagsKo.push(`#다리원근강조_${safeRig.kickLegScale.toFixed(2)}x`);
    tagsEn.push(`dynamic_leg_foreshortening_${safeRig.kickLegScale.toFixed(2)}x`);
  }
  if (Math.abs(safeRig.torsoTwistDeg) >= 8) {
    tagsKo.push(`#상체비틀림_${safeRig.torsoTwistDeg}deg`);
    tagsEn.push(`torso_twist_${safeRig.torsoTwistDeg}deg`);
  }

  const approvedCount = COLLABORATIVE_PIPELINE_ROLES.filter(
    (role) => input.signoff[role.id],
  ).length;
  const signoffProgressLabelKo = `협업 공정 승인 ${approvedCount}/${COLLABORATIVE_PIPELINE_ROLES.length}`;

  const structuredPromptKo = [
    `[3D 자동 태깅] 배경: ${input.background.titleKo} (${input.background.genreKo})`,
    `구도·렌즈: ${input.framing.labelKo} · 실효 ${effectiveFocalMm}mm · ${input.state.aspectRatio}`,
    `캐릭터 배치: ${actorTagKo}`,
    `연출 원근: ${foreshorteningSummaryKo}`,
    `조명·선화: 주광 ${input.harmony.kelvin}K · 림라이트 ${Math.round(input.harmony.rimIntensity * 100)}% · 단일 잉크 ${input.harmony.inkContract.inkPx.toFixed(1)}px`,
    `태그: ${tagsKo.join(" ")}`,
  ].join("\n");

  return Object.freeze({
    tagsKo: Object.freeze(tagsKo),
    tagsEn: Object.freeze(tagsEn),
    structuredPromptKo,
    foreshorteningSummaryKo,
    signoffProgressLabelKo,
    readyForEditorHandoff:
      input.signoff["story-writer"] && input.signoff["stage-3d-director"],
  });
}
