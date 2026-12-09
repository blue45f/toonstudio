/**
 * fresh-ideas-spark-pace-bridge.ts — Bidirectional seed & progress bridge connecting
 * ChallengeSparkRemixBar, CreatorSerializationPaceBoard, MotionWebtoonEditor, and StudioFreshIdeasV2WorkbenchCard.
 */

import type { ChallengeSparkPlan, SparkMoodId } from "./challenge-spark-remix";
import type { CoreLensId, TargetChannelId } from "./fresh-ideas-contracts";
import type {
  FreshIdeaLensCardV2,
  FreshIdeasReviewFeedbackSignal,
} from "./fresh-ideas-lenses-engine";
import type {
  FreshIdeasThreeCutStoryboardPacket,
  StoryboardCutCountOption,
} from "./fresh-ideas-storyboard-seed-packet";
import {
  PACE_STAGES,
  type PaceCadencePresetId,
  type PaceStageId,
  type SerializationPaceState,
  type SerializationPaceSummary,
} from "./serialization-pace-model";

export const FRESH_IDEAS_BRIDGE_STORAGE_KEY = "toonstudio:fresh-ideas:spark-pace-bridge";
export const FRESH_IDEAS_BRIDGE_EVENT = "toonstudio:fresh-ideas-bridge-sync";

export interface SparkToFreshIdeasHandoffPacket {
  readonly handoffId: string;
  readonly challengeId: string;
  readonly challengeTitle: string;
  readonly challengeTheme: string;
  readonly moodId: SparkMoodId;
  readonly moodLabelKo: string;
  readonly moodLabelEn: string;
  readonly cameraLabelKo: string;
  readonly cameraLabelEn: string;
  readonly ratioLabelKo: string;
  readonly seed: number;
  readonly sourceTitleKo: string;
  readonly sourceContentKo: string;
  readonly recommendedCoreLensId: CoreLensId;
  readonly recommendedLensIndex: number;
  readonly recommendedCutCount: StoryboardCutCountOption;
  readonly createdAtIso: string;
}

export interface PaceToFreshIdeasHandoffPacket {
  readonly handoffId: string;
  readonly presetId: PaceCadencePresetId;
  readonly episodeLabel: string;
  readonly targetCuts: number;
  readonly daysRemaining: number;
  readonly dailyRequiredUnits: number;
  readonly overallPct: number;
  readonly paceStatus: "ahead" | "steady" | "tight";
  readonly bottleneckStageId: PaceStageId;
  readonly bottleneckStageLabelKo: string;
  readonly bottleneckStageLabelEn: string;
  readonly bottleneckPct: number;
  readonly recommendedCoreLensId: CoreLensId;
  readonly recommendedLensIndex: number;
  readonly recommendedCutCount: StoryboardCutCountOption;
  readonly prescriptionKo: string;
  readonly prescriptionEn: string;
  readonly sourceTitleKo: string;
  readonly sourceContentKo: string;
  readonly createdAtIso: string;
}

export interface MotionToFreshIdeasHandoffPacket {
  readonly handoffId: string;
  readonly episodeId: string;
  readonly episodeTitleKo: string;
  readonly cutCount: number;
  readonly characterCount: number;
  readonly totalDurationSeconds: number;
  readonly readinessScore: number;
  readonly openIssueCount: number;
  readonly budgetStatus:
    | "empty"
    | "all-platforms-ok"
    | "shorts-over-60s"
    | "longform-over-90s";
  readonly recommendedCoreLensId: CoreLensId;
  readonly recommendedLensIndex: number;
  readonly recommendedCutCount: StoryboardCutCountOption;
  readonly recommendedChannelId: TargetChannelId;
  readonly prescriptionKo: string;
  readonly prescriptionEn: string;
  readonly sourceTitleKo: string;
  readonly sourceContentKo: string;
  readonly reviewFeedback: FreshIdeasReviewFeedbackSignal | null;
  readonly createdAtIso: string;
}

export interface FreshIdeasToPaceStoryboardSyncPacket {
  readonly packetId: string;
  readonly sourceTitle: string;
  readonly cutCount: StoryboardCutCountOption;
  readonly lensIndexTag: string;
  readonly lensLabelKo: string;
  readonly lensLabelEn: string;
  readonly applied: boolean;
  readonly createdAtIso: string;
}

export interface FreshIdeasCrossSurfaceBridgeEnvelope {
  readonly sparkHandoff: SparkToFreshIdeasHandoffPacket | null;
  readonly paceHandoff: PaceToFreshIdeasHandoffPacket | null;
  readonly motionHandoff?: MotionToFreshIdeasHandoffPacket | null;
  readonly storyboardToPace: FreshIdeasToPaceStoryboardSyncPacket | null;
}

let memoryBridgeEnvelope: FreshIdeasCrossSurfaceBridgeEnvelope | null = null;

const EMPTY_ENVELOPE: FreshIdeasCrossSurfaceBridgeEnvelope = Object.freeze({
  sparkHandoff: null,
  paceHandoff: null,
  motionHandoff: null,
  storyboardToPace: null,
});

const MOOD_TO_LENS: Readonly<Record<SparkMoodId, { readonly lensId: CoreLensId; readonly index: number }>> = {
  flutter: { lensId: "personal-story-hook", index: 1 },
  tension: { lensId: "contrarian-take", index: 0 },
  humor: { lensId: "what-they-missed", index: 4 },
  afterglow: { lensId: "personal-story-hook", index: 1 },
};

function dispatchBridgeEvent(): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(FRESH_IDEAS_BRIDGE_EVENT));
  } catch {
    // CustomEvent 미지원 환경 무시
  }
}

export function loadFreshIdeasBridgeEnvelope(): FreshIdeasCrossSurfaceBridgeEnvelope {
  if (typeof window === "undefined") return memoryBridgeEnvelope ?? EMPTY_ENVELOPE;
  try {
    const raw = window.sessionStorage.getItem(FRESH_IDEAS_BRIDGE_STORAGE_KEY);
    if (!raw) return memoryBridgeEnvelope ?? EMPTY_ENVELOPE;
    const parsed = JSON.parse(raw) as Partial<FreshIdeasCrossSurfaceBridgeEnvelope> | null;
    if (!parsed || typeof parsed !== "object") return EMPTY_ENVELOPE;
    return Object.freeze({
      sparkHandoff:
        parsed.sparkHandoff && typeof parsed.sparkHandoff.handoffId === "string"
          ? parsed.sparkHandoff
          : null,
      paceHandoff:
        parsed.paceHandoff && typeof parsed.paceHandoff.handoffId === "string"
          ? parsed.paceHandoff
          : null,
      motionHandoff:
        parsed.motionHandoff && typeof parsed.motionHandoff.handoffId === "string"
          ? parsed.motionHandoff
          : null,
      storyboardToPace:
        parsed.storyboardToPace && typeof parsed.storyboardToPace.packetId === "string"
          ? parsed.storyboardToPace
          : null,
    });
  } catch {
    return EMPTY_ENVELOPE;
  }
}

function saveFreshIdeasBridgeEnvelope(next: FreshIdeasCrossSurfaceBridgeEnvelope): void {
  memoryBridgeEnvelope = next;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(FRESH_IDEAS_BRIDGE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 용량 초과 및 읽기 전용 환경 안전 무시
  }
  dispatchBridgeEvent();
}

export function resetFreshIdeasBridgeEnvelope(): void {
  memoryBridgeEnvelope = null;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(FRESH_IDEAS_BRIDGE_STORAGE_KEY);
    } catch {
      // 무시
    }
  }
}

export function subscribeFreshIdeasBridgeSync(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onSync = () => listener();
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === FRESH_IDEAS_BRIDGE_STORAGE_KEY) listener();
  };
  window.addEventListener(FRESH_IDEAS_BRIDGE_EVENT, onSync);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(FRESH_IDEAS_BRIDGE_EVENT, onSync);
    window.removeEventListener("storage", onStorage);
  };
}

export function buildSparkToFreshIdeasHandoff(
  plan: ChallengeSparkPlan,
  nowIso = new Date().toISOString(),
): SparkToFreshIdeasHandoffPacket {
  const mapped = MOOD_TO_LENS[plan.mood.id];
  const cutLines = plan.cuts
    .map(
      (cut) =>
        `${cut.stageLabelKo} (${cut.shotTagKo} · ${cut.frameRatio}): ${cut.visualDirectionKo} 대사 힌트: ${cut.dialogueHookKo}`,
    )
    .join("\n");
  return Object.freeze({
    handoffId: `spark-${plan.challengeId}-${plan.mood.id}-${plan.camera.id}-${plan.seed}`,
    challengeId: plan.challengeId,
    challengeTitle: plan.challengeTitle,
    challengeTheme: plan.challengeTheme,
    moodId: plan.mood.id,
    moodLabelKo: plan.mood.labelKo,
    moodLabelEn: plan.mood.labelEn,
    cameraLabelKo: plan.camera.labelKo,
    cameraLabelEn: plan.camera.labelEn,
    ratioLabelKo: plan.ratioLabelKo,
    seed: plan.seed,
    sourceTitleKo: `[챌린지 스파크] ${plan.challengeTitle} · ${plan.mood.labelKo}`,
    sourceContentKo: `주제: ${plan.challengeTheme}\n추천 비율: ${plan.ratioLabelKo}\n${cutLines}`,
    recommendedCoreLensId: mapped.lensId,
    recommendedLensIndex: mapped.index,
    recommendedCutCount: plan.cutCount ?? 3,
    createdAtIso: nowIso,
  });
}

export function diagnosePaceForFreshIdeasHandoff(
  state: SerializationPaceState,
  summary: SerializationPaceSummary,
  nowIso = new Date().toISOString(),
): PaceToFreshIdeasHandoffPacket {
  let bottleneck = PACE_STAGES[0]!;
  let lowestPct = summary.stagePercentages[bottleneck.id] ?? 0;
  for (const stage of PACE_STAGES) {
    const pct = summary.stagePercentages[stage.id] ?? 0;
    if (pct < lowestPct) {
      lowestPct = pct;
      bottleneck = stage;
    }
  }

  const routing: {
    readonly lensId: CoreLensId;
    readonly index: number;
    readonly cutCount: StoryboardCutCountOption;
    readonly prescriptionKo: string;
    readonly prescriptionEn: string;
  } =
    summary.status === "tight"
      ? {
          lensId: "practical-playbook",
          index: 3,
          cutCount: 3,
          prescriptionKo: `마감 주의(D-${state.daysRemaining} · 하루 ${summary.dailyRequiredUnits}컷): 병목 공정(${bottleneck.labelKo} ${lowestPct}%) 부담을 줄이는 04번 실전 플레이북·3컷 압축 콘티를 권장해요.`,
          prescriptionEn: `Tight pace (D-${state.daysRemaining} · ${summary.dailyRequiredUnits} cuts/day): Route "${bottleneck.labelEn}" (${lowestPct}%) to Lens 04 Playbook & compact 3-cut storyboard.`,
        }
      : summary.status === "ahead"
        ? {
            lensId: "contrarian-take",
            index: 0,
            cutCount: 4,
            prescriptionKo: `여유 리듬(D-${state.daysRemaining} · 진행률 ${summary.overallPct}%): 밀도를 높이는 01번 통념 뒤집기·4컷 기승전결 콘티 확장을 권장해요.`,
            prescriptionEn: `Ahead of pace (D-${state.daysRemaining} · ${summary.overallPct}% done): Expand craft with Lens 01 Contrarian Take & 4-cut storyboard.`,
          }
        : {
            lensId: "data-evidence-angle",
            index: 2,
            cutCount: 3,
            prescriptionKo: `안정 페이스(D-${state.daysRemaining} · 하루 ${summary.dailyRequiredUnits}컷): ${bottleneck.labelKo}(${lowestPct}%) 공정 균형을 점검하는 03번 데이터 검증 시드를 권장해요.`,
            prescriptionEn: `Steady pace (D-${state.daysRemaining} · ${summary.dailyRequiredUnits} cuts/day): Balance "${bottleneck.labelEn}" (${lowestPct}%) with Lens 03 Data & Evidence.`,
          };

  const stageBreakdownKo = PACE_STAGES.map(
    (st) => `${st.labelKo} ${state.completedByStage[st.id] ?? 0}/${state.targetCuts}컷(${summary.stagePercentages[st.id]}%)`,
  ).join(", ");

  return Object.freeze({
    handoffId: `pace-${state.presetId}-${state.daysRemaining}-${summary.overallPct}-${bottleneck.id}`,
    presetId: state.presetId,
    episodeLabel: state.episodeLabel,
    targetCuts: state.targetCuts,
    daysRemaining: state.daysRemaining,
    dailyRequiredUnits: summary.dailyRequiredUnits,
    overallPct: summary.overallPct,
    paceStatus: summary.status,
    bottleneckStageId: bottleneck.id,
    bottleneckStageLabelKo: bottleneck.labelKo,
    bottleneckStageLabelEn: bottleneck.labelEn,
    bottleneckPct: lowestPct,
    recommendedCoreLensId: routing.lensId,
    recommendedLensIndex: routing.index,
    recommendedCutCount: routing.cutCount,
    prescriptionKo: routing.prescriptionKo,
    prescriptionEn: routing.prescriptionEn,
    sourceTitleKo: `${state.episodeLabel} 마감 페이스 진단 (${bottleneck.labelKo} 병목 해소)`,
    sourceContentKo: `목표 ${state.targetCuts}컷 중 가중 완료 ${summary.weightedCompletedCuts}컷(${summary.overallPct}%), 남은 일정 D-${state.daysRemaining}, 일일 필요 ${summary.dailyRequiredUnits}컷. 공정 현황: ${stageBreakdownKo}. 하지만 ${bottleneck.labelKo}(${lowestPct}%) 구간에서 병목이 누적돼 재작업 방지 규칙이 필요하다.`,
    createdAtIso: nowIso,
  });
}

export function buildFreshIdeasToPaceStoryboardSync(
  packet: FreshIdeasThreeCutStoryboardPacket,
  lens: FreshIdeaLensCardV2,
  nowIso = new Date().toISOString(),
): FreshIdeasToPaceStoryboardSyncPacket {
  return Object.freeze({
    packetId: packet.packetId,
    sourceTitle: packet.sourceTitleKo,
    cutCount: packet.cutCountOption,
    lensIndexTag: lens.indexTag,
    lensLabelKo: lens.labelKo,
    lensLabelEn: lens.labelEn,
    applied: false,
    createdAtIso: nowIso,
  });
}

export function publishSparkHandoffToFreshIdeas(packet: SparkToFreshIdeasHandoffPacket): void {
  const current = loadFreshIdeasBridgeEnvelope();
  saveFreshIdeasBridgeEnvelope({ ...current, sparkHandoff: packet });
}

export function publishPaceHandoffToFreshIdeas(packet: PaceToFreshIdeasHandoffPacket): void {
  const current = loadFreshIdeasBridgeEnvelope();
  saveFreshIdeasBridgeEnvelope({ ...current, paceHandoff: packet });
}

export function publishMotionHandoffToFreshIdeas(
  packet: MotionToFreshIdeasHandoffPacket,
): void {
  const current = loadFreshIdeasBridgeEnvelope();
  saveFreshIdeasBridgeEnvelope({ ...current, motionHandoff: packet });
}

export function publishStoryboardToPaceBoard(packet: FreshIdeasToPaceStoryboardSyncPacket): void {
  const current = loadFreshIdeasBridgeEnvelope();
  saveFreshIdeasBridgeEnvelope({ ...current, storyboardToPace: packet });
}

export function acknowledgePaceStoryboardSync(packetId: string): void {
  const current = loadFreshIdeasBridgeEnvelope();
  if (!current.storyboardToPace || current.storyboardToPace.packetId !== packetId) return;
  saveFreshIdeasBridgeEnvelope({
    ...current,
    storyboardToPace: { ...current.storyboardToPace, applied: true },
  });
}

export function clearFreshIdeasInboundHandoff(
  kind: "spark" | "pace" | "motion",
): FreshIdeasCrossSurfaceBridgeEnvelope {
  const current = loadFreshIdeasBridgeEnvelope();
  const next: FreshIdeasCrossSurfaceBridgeEnvelope = {
    ...current,
    sparkHandoff: kind === "spark" ? null : current.sparkHandoff,
    paceHandoff: kind === "pace" ? null : current.paceHandoff,
    motionHandoff: kind === "motion" ? null : (current.motionHandoff ?? null),
  };
  saveFreshIdeasBridgeEnvelope(next);
  return next;
}
