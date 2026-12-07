/**
 * Studio Host Surface Telemetry Adapters for Fresh Ideas v3 (Story Planning, Growth IP, BG3D Verify AI & Motion Webtoon).
 * Maps EpisodePlan beats, Growth IP adaptation/voice dialogue rows, BG3D Verify AI metrics, and MotionEpisode cuts into
 * EpisodeTelemetrySourceInput while preserving undefined (0-cut honest [측정 필요] fallback) when empty.
 */

import { stripEmotionMarkup } from "@/shared/voice/voice-emotion-markup";

import type { MotionEpisode } from "../motion-webtoon/motion-webtoon-model";
import type { EpisodeTelemetryCutLike, EpisodeTelemetrySourceInput } from "./fresh-ideas-episode-telemetry-adapter";

export interface GrowthIpTelemetryInput {
  readonly remixTitleKo: string;
  readonly hasWorldLore: boolean;
  readonly firstAdaptationEpisode?: {
    readonly title: string;
    readonly beats: readonly string[];
  };
  readonly voiceDialogues?: readonly {
    readonly episode: number;
    readonly panel: number;
    readonly text: string;
  }[];
}

export function buildGrowthIpEpisodeTelemetrySource(
  input: GrowthIpTelemetryInput,
): EpisodeTelemetrySourceInput | undefined {
  const firstAdapted = input.firstAdaptationEpisode;
  const epDialogues = (input.voiceDialogues ?? []).filter((d) => d.episode === 1);
  if (!firstAdapted && epDialogues.length === 0) return undefined;

  const maxPanel = epDialogues.reduce((max, d) => Math.max(max, d.panel), 0);
  const beatCount = Math.max(firstAdapted?.beats.length ?? 0, maxPanel);
  if (beatCount === 0) return undefined;

  const cuts: EpisodeTelemetryCutLike[] = Array.from({ length: beatCount }, (_, idx) => {
    const panelNum = idx + 1;
    const panelLines = epDialogues
      .filter((d) => d.panel === panelNum)
      .map((d) => d.text.trim())
      .filter(Boolean);
    const fallbackBeat = firstAdapted?.beats[idx]?.trim();
    const dialogueTexts = panelLines.length > 0 ? panelLines : fallbackBeat ? [fallbackBeat] : [];
    return Object.freeze({
      id: `growth-ep1-cut-${panelNum}`,
      cutNumber: panelNum,
      dialogueTexts,
      hasBg3d: input.hasWorldLore && idx === 0,
      hasVisualAction: true,
    });
  });

  return Object.freeze({
    episodeTitleKo: firstAdapted?.title?.trim() || input.remixTitleKo,
    episodeNumber: 1,
    cuts: Object.freeze(cuts),
  });
}

export interface StoryPlanningTelemetryPlanLike {
  readonly episodeNumber: number;
  readonly title: string;
  readonly logline: string;
  readonly synopsis?: string | null;
  readonly turningPoints: readonly string[];
}

export function buildStoryPlanningEpisodeTelemetrySource(params: {
  readonly plan?: StoryPlanningTelemetryPlanLike | null;
  readonly worldLoreCount: number;
}): EpisodeTelemetrySourceInput | undefined {
  const plan = params.plan;
  if (!plan) return undefined;

  const beats = plan.turningPoints.map((t) => t.trim()).filter(Boolean);
  const synopsisLines = (plan.synopsis ?? "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("[컷"));
  const rawLines =
    beats.length > 0
      ? beats
      : synopsisLines.length > 0
        ? synopsisLines.slice(0, 4)
        : plan.logline.trim()
          ? [plan.logline.trim()]
          : [];
  if (rawLines.length === 0) return undefined;

  const cuts: EpisodeTelemetryCutLike[] = rawLines.map((line, idx) =>
    Object.freeze({
      id: `plan-ep${plan.episodeNumber}-cut-${idx + 1}`,
      cutNumber: idx + 1,
      dialogueTexts: [line],
      hasBg3d: params.worldLoreCount > 0 && idx === 0,
      hasVisualAction: true,
    }),
  );

  return Object.freeze({
    episodeTitleKo: `${plan.episodeNumber}화 · ${plan.title.trim() || "회차 기획"}`,
    episodeNumber: plan.episodeNumber,
    cuts: Object.freeze(cuts),
  });
}

export interface Bg3dVerifyAiTelemetryInput {
  readonly episodeTitleKo: string;
  readonly activeRemixAngleKo: string;
  readonly actionableStepsKo?: readonly string[];
  readonly bg3dAdoptionRatioPct: number;
  readonly safeZoneScore100: number;
}

export function buildBg3dEpisodeTelemetrySource(
  input: Bg3dVerifyAiTelemetryInput,
): EpisodeTelemetrySourceInput | undefined {
  const steps = (input.actionableStepsKo ?? []).map((s) => s.trim()).filter(Boolean);
  const angle = input.activeRemixAngleKo.trim();
  const baseLines = steps.length > 0 ? steps.slice(0, 4) : angle ? [angle] : [];
  if (baseLines.length === 0) return undefined;

  const clampedRatio = Math.max(0, Math.min(100, input.bg3dAdoptionRatioPct)) / 100;
  const bg3dTargetCount = Math.max(1, Math.round(baseLines.length * clampedRatio));
  const includeSilentActionCut = input.safeZoneScore100 >= 85 && baseLines.length >= 3;

  const cuts: EpisodeTelemetryCutLike[] = baseLines.map((line, idx) =>
    Object.freeze({
      id: `bg3d-verify-cut-${idx + 1}`,
      cutNumber: idx + 1,
      dialogueTexts: includeSilentActionCut && idx === baseLines.length - 1 ? [] : [line],
      hasBg3d: idx < bg3dTargetCount,
      hasVisualAction: true,
    }),
  );

  return Object.freeze({
    episodeTitleKo: input.episodeTitleKo.trim() || "웹툰 3D 연출",
    episodeNumber: 1,
    cuts: Object.freeze(cuts),
  });
}

/**
 * 모션 웹툰 에디터의 라이브 `MotionEpisode`를 Fresh Ideas 텔레메트리 입력으로 무손실 변환한다.
 * 빈 회차(0컷)일 때는 `undefined`를 반환해 `[측정 필요]` 폴백 계약을 정직하게 유지한다.
 */
export function buildMotionWebtoonEpisodeTelemetrySource(
  episode?: MotionEpisode | null,
): EpisodeTelemetrySourceInput | undefined {
  if (!episode || episode.cuts.length === 0) return undefined;

  const cuts: EpisodeTelemetryCutLike[] = episode.cuts.map((cut, idx) => {
    const dialogueTexts = cut.dialogues
      .map((dlg) => stripEmotionMarkup(dlg.text).trim())
      .filter((line) => line.length > 0);
    return Object.freeze({
      id: cut.id || `motion-cut-${idx + 1}`,
      cutNumber: idx + 1,
      dialogueTexts,
      hasBg3d: false,
      hasVisualAction:
        cut.direction.cameraMove !== "static" || (cut.sfxCues?.length ?? 0) > 0,
    });
  });

  return Object.freeze({
    episodeTitleKo: episode.titleKo.trim() || "모션 웹툰 회차",
    episodeNumber: 1,
    cuts: Object.freeze(cuts),
  });
}
