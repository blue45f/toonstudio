/**
 * fresh-ideas-cel-beat-plan.ts
 *
 * 경량 셀 애니메이션 사운드트랙 박자 플랜 계산기 및 모션 타임라인 시드 세션 리더.
 * 무거운 모션 웹툰 에피소드 빌더(샘플 아트·자막·SFX 자동 합성)를 Studio 초기 진입 그래프에서 분리한다.
 */

import {
  getGutterTransitionLabelKo,
  isValidGutterTransitionPresetId,
  recommendCutGutterTransition,
  type CutGutterTransitionPresetId,
} from "../../lettering/studio-cut-gutter-transition-seed";
import {
  isValidSlantPresetId,
  recommendCutPanelSlantAndGutter,
  type CutPanelSlantPresetId,
} from "../../lettering/studio-cut-panel-slant-gutter-seed";
import type { MotionAspectRatioId } from "../../motion-webtoon/motion-webtoon-aspect-safezone";
import type { CutTransition, MotionEpisode } from "../../motion-webtoon/motion-webtoon-model";
import type { StudioMotionSfxKind } from "../../motion-webtoon/motion-webtoon-sfx-auto";
import type { TargetChannelId } from "../contracts";
import type {
  FreshIdeasThreeCutStoryboardPacket,
  StoryboardCameraShotCode,
  StoryboardCutCountOption,
} from "./cut-seed-packet";
import { evaluateStoryboardScrollPreflight } from "./eye-flow-preflight";

export const STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY = "toonstudio:pending-motion-timeline-seed";
export const STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT =
  "toonstudio:pending-motion-timeline-seed-updated";

export interface MotionTimelineVisualBridgeOptions {
  readonly slantPresetByCut?: Readonly<Record<number, CutPanelSlantPresetId>>;
  readonly autoPanelSlantGutter?: boolean;
  readonly gutterTransitionByCut?: Readonly<Record<number, CutGutterTransitionPresetId>>;
  readonly autoGutterTransition?: boolean;
}

export interface CelFrameBeatMarker {
  readonly cutNumber: number;
  readonly beatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly frameIndex: number;
  readonly atMs: number;
  readonly holdMs: number;
  readonly gutterAfterPx?: number;
  readonly gutterTransitionPresetId?: CutGutterTransitionPresetId;
  readonly bgmDuckingDb?: number;
  readonly sfxKind?: StudioMotionSfxKind;
}

export interface CelFrameSoundtrackBeatPlan {
  readonly packetId: string;
  readonly sourceTitleKo: string;
  readonly lensIndexTag: string;
  readonly lensAngleKo: string;
  readonly soundtrackDurationMs: number;
  readonly frameCount: number;
  readonly recommendedFrameDurationsMs: readonly number[];
  readonly beatMarkers: readonly CelFrameBeatMarker[];
  readonly averageHoldMs: number;
  readonly transitionCueSummaryKo?: string;
  readonly summaryKo: string;
}

export interface MotionSeedCutMeta {
  readonly cutNumber: number;
  readonly beatRoleKo: string;
  readonly cameraShotCode: StoryboardCameraShotCode;
  readonly dwellSeconds: number;
  readonly slantPresetId?: CutPanelSlantPresetId;
  readonly gutterAfterPx?: number;
  readonly gutterTransitionPresetId?: CutGutterTransitionPresetId;
  readonly bgmDuckingDb?: number;
  readonly sfxKind?: StudioMotionSfxKind;
}

export interface PendingMotionTimelineSeedPayload {
  readonly seedId: string;
  readonly packetId: string;
  readonly sourceTitleKo: string;
  readonly lensIndexTag: string;
  readonly lensAngleKo: string;
  readonly cutCountOption: StoryboardCutCountOption;
  readonly episode: MotionEpisode;
  readonly srtCaptionsKo: string;
  readonly totalDurationSeconds: number;
  readonly transitionBridgeCount: number;
  readonly sfxCueCount: number;
  readonly cutMetas: readonly MotionSeedCutMeta[];
  readonly stagedAtIso: string;
  readonly recommendedAspectRatio?: MotionAspectRatioId;
  readonly sourceChannelId?: TargetChannelId;
  readonly sourceChannelLabelKo?: string;
}

export interface TransitionAudioVisualSpec {
  readonly transitionIn: CutTransition;
  readonly crossfadeSeconds: number;
  readonly bgmDuckingDb: number;
  readonly sfxKind: StudioMotionSfxKind;
}

let memoryMotionSeedFallback: PendingMotionTimelineSeedPayload | null = null;

export function mapGutterBridgeToAudioVisualSpec(
  presetId: CutGutterTransitionPresetId,
): TransitionAudioVisualSpec | null {
  switch (presetId) {
    case "none":
      return null;
    case "fade-black":
      return {
        transitionIn: "fade",
        crossfadeSeconds: 2.8,
        bgmDuckingDb: -9,
        sfxKind: "dark",
      };
    case "flash-white":
      return {
        transitionIn: "flash",
        crossfadeSeconds: 0.6,
        bgmDuckingDb: -3,
        sfxKind: "impact",
      };
    case "flashback-mist":
      return {
        transitionIn: "blur",
        crossfadeSeconds: 2.4,
        bgmDuckingDb: -6,
        sfxKind: "soft",
      };
    case "time-dusk":
      return {
        transitionIn: "wipe-right",
        crossfadeSeconds: 2.2,
        bgmDuckingDb: -5,
        sfxKind: "bright",
      };
    case "crimson-tension":
      return {
        transitionIn: "flash",
        crossfadeSeconds: 1.0,
        bgmDuckingDb: -4,
        sfxKind: "heartbeat",
      };
  }
}

export function gutterRhythmMultiplier(gutterAfterPx: number | undefined): number {
  if (typeof gutterAfterPx !== "number" || !Number.isFinite(gutterAfterPx)) return 1;
  if (gutterAfterPx <= 175) return 0.82;
  if (gutterAfterPx >= 285) return 1.28;
  return 1;
}

function shotRhythmWeight(
  shotCode: StoryboardCameraShotCode,
  isFinalCut: boolean,
  gutterAfterPx?: number,
): number {
  let weight = gutterRhythmMultiplier(gutterAfterPx);
  if (shotCode === "ECU" || shotCode === "CU") weight *= 1.18;
  else if (shotCode === "WS" || shotCode === "EWS" || shotCode === "HIGH") weight *= 0.94;
  if (isFinalCut) weight *= 1.15;
  return weight;
}

export function resolveCutBridgeMetaList(
  packet: FreshIdeasThreeCutStoryboardPacket,
  options: MotionTimelineVisualBridgeOptions = {},
): MotionSeedCutMeta[] {
  const preflight = evaluateStoryboardScrollPreflight(packet);
  const hasSlantOpts =
    options.autoPanelSlantGutter === true ||
    Boolean(options.slantPresetByCut && Object.keys(options.slantPresetByCut).length > 0);
  const hasTransitionOpts =
    options.autoGutterTransition === true ||
    Boolean(options.gutterTransitionByCut && Object.keys(options.gutterTransitionByCut).length > 0);

  return packet.cuts.map((cut, idx) => {
    const baseDwell = preflight.items[idx]?.dwellSeconds ?? 3.5;
    const nextCut = packet.cuts[idx + 1];

    let slantPresetId: CutPanelSlantPresetId | undefined;
    let gutterAfterPx: number | undefined;
    if (hasSlantOpts) {
      const slantRec = recommendCutPanelSlantAndGutter({
        cutNumber: cut.cutNumber,
        totalCuts: packet.cuts.length,
        cameraShotCode: cut.cameraShotCode,
        compositionKo: cut.compositionKo,
        beatRoleKo: cut.beatRoleKo,
        dialogueText: cut.dialogueDraftKo,
      });
      const explicitSlant = options.slantPresetByCut?.[cut.cutNumber];
      slantPresetId =
        explicitSlant && isValidSlantPresetId(explicitSlant)
          ? explicitSlant
          : options.autoPanelSlantGutter
            ? slantRec.presetId
            : "rect";
      gutterAfterPx = options.autoPanelSlantGutter ? slantRec.gutterAfterPx : 220;
    }

    let gutterTransitionPresetId: CutGutterTransitionPresetId | undefined;
    let bgmDuckingDb: number | undefined;
    let sfxKind: StudioMotionSfxKind | undefined;
    if (hasTransitionOpts) {
      const transRec = recommendCutGutterTransition({
        cutNumber: cut.cutNumber,
        totalCuts: packet.cuts.length,
        beatRoleKo: cut.beatRoleKo,
        lightingHintKo: cut.lightingHintKo,
        directionNote: cut.compositionKo,
        dialogueText: cut.dialogueDraftKo,
        nextDirectionNote: nextCut?.compositionKo,
      });
      const explicitTrans = options.gutterTransitionByCut?.[cut.cutNumber];
      gutterTransitionPresetId =
        explicitTrans && isValidGutterTransitionPresetId(explicitTrans)
          ? explicitTrans
          : options.autoGutterTransition
            ? transRec.presetId
            : "none";
      const spec = mapGutterBridgeToAudioVisualSpec(gutterTransitionPresetId);
      if (spec) {
        bgmDuckingDb = spec.bgmDuckingDb;
        sfxKind = spec.sfxKind;
      }
    }

    const calibratedDwell =
      gutterAfterPx !== undefined
        ? Math.max(2, Math.round(baseDwell * gutterRhythmMultiplier(gutterAfterPx) * 10) / 10)
        : baseDwell;

    return Object.freeze({
      cutNumber: cut.cutNumber,
      beatRoleKo: cut.beatRoleKo,
      cameraShotCode: cut.cameraShotCode,
      dwellSeconds: calibratedDwell,
      ...(slantPresetId ? { slantPresetId } : {}),
      ...(gutterAfterPx !== undefined ? { gutterAfterPx } : {}),
      ...(gutterTransitionPresetId ? { gutterTransitionPresetId } : {}),
      ...(bgmDuckingDb !== undefined ? { bgmDuckingDb } : {}),
      ...(sfxKind ? { sfxKind } : {}),
    });
  });
}

function buildTransitionCueSummary(markers: readonly CelFrameBeatMarker[]): string | undefined {
  const parts: string[] = [];
  for (let i = 0; i < markers.length; i += 1) {
    const m = markers[i]!;
    if (!m.gutterTransitionPresetId || m.gutterTransitionPresetId === "none") continue;
    const label = getGutterTransitionLabelKo(m.gutterTransitionPresetId);
    const duck = m.bgmDuckingDb !== undefined ? `${m.bgmDuckingDb}dB` : "";
    const sfx = m.sfxKind ? `·${m.sfxKind}` : "";
    parts.push(`컷${m.cutNumber} ${label}${duck ? `(${duck}${sfx})` : ""}`);
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function distributeBeatPlanCore(params: {
  readonly packetId: string;
  readonly sourceTitleKo: string;
  readonly lensIndexTag: string;
  readonly lensAngleKo: string;
  readonly cutMetas: readonly MotionSeedCutMeta[];
  readonly soundtrackDurationMs: number;
  readonly frameCount: number;
}): CelFrameSoundtrackBeatPlan {
  const safeFrameCount = Math.max(
    1,
    Math.floor(Number.isFinite(params.frameCount) ? params.frameCount : 1),
  );
  let dwellSum = 0;
  for (let i = 0; i < params.cutMetas.length; i += 1) {
    dwellSum += Math.max(1, params.cutMetas[i]!.dwellSeconds);
  }
  const fallbackTotalMs = Math.max(400, Math.round(dwellSum * 1000));
  const safeDurationMs =
    Number.isFinite(params.soundtrackDurationMs) && params.soundtrackDurationMs >= 16
      ? Math.round(params.soundtrackDurationMs)
      : fallbackTotalMs;

  const safeCuts: readonly MotionSeedCutMeta[] =
    params.cutMetas.length > 0
      ? params.cutMetas
      : [{ cutNumber: 1, beatRoleKo: "오프닝", cameraShotCode: "WS", dwellSeconds: 3 }];

  const cutWeights = new Array<number>(safeCuts.length);
  let totalCutWeight = 0;
  for (let index = 0; index < safeCuts.length; index += 1) {
    const cut = safeCuts[index]!;
    const baseDwell = Math.max(1, Number.isFinite(cut.dwellSeconds) ? cut.dwellSeconds : 3);
    const w =
      baseDwell *
      shotRhythmWeight(cut.cameraShotCode, index === safeCuts.length - 1, cut.gutterAfterPx);
    cutWeights[index] = w;
    totalCutWeight += w;
  }
  if (!totalCutWeight) totalCutWeight = 1;

  const frameWeights = new Array<number>(safeFrameCount);
  let totalFrameWeight = 0;
  for (let frameIdx = 0; frameIdx < safeFrameCount; frameIdx += 1) {
    const cutIdx = Math.min(
      safeCuts.length - 1,
      Math.floor((frameIdx * safeCuts.length) / safeFrameCount),
    );
    const w = cutWeights[cutIdx] ?? 1;
    frameWeights[frameIdx] = w;
    totalFrameWeight += w;
  }
  if (!totalFrameWeight) totalFrameWeight = 1;

  const minFloorMs =
    safeDurationMs >= safeFrameCount * 40
      ? 40
      : Math.max(16, Math.floor(safeDurationMs / safeFrameCount));

  const durations = new Array<number>(safeFrameCount);
  let durationSum = 0;
  for (let i = 0; i < safeFrameCount; i += 1) {
    const ms = Math.max(minFloorMs, Math.round((safeDurationMs * frameWeights[i]!) / totalFrameWeight));
    durations[i] = ms;
    durationSum += ms;
  }
  const diffMs = safeDurationMs - durationSum;
  if (durations.length > 0 && diffMs !== 0) {
    const lastIdx = durations.length - 1;
    const prevLast = durations[lastIdx]!;
    const nextLast = Math.max(minFloorMs, prevLast + diffMs);
    durations[lastIdx] = nextLast;
    durationSum += nextLast - prevLast;
  }

  const beatMarkers: CelFrameBeatMarker[] = new Array(safeCuts.length);
  let cursorMs = 0;
  for (let cutIdx = 0; cutIdx < safeCuts.length; cutIdx += 1) {
    const cut = safeCuts[cutIdx]!;
    const frameIndex = Math.min(
      safeFrameCount - 1,
      Math.floor((cutIdx * safeFrameCount) / safeCuts.length),
    );
    const holdMs =
      cutIdx === safeCuts.length - 1
        ? Math.max(minFloorMs, safeDurationMs - cursorMs)
        : Math.max(minFloorMs, Math.round((safeDurationMs * cutWeights[cutIdx]!) / totalCutWeight));
    beatMarkers[cutIdx] = Object.freeze({
      cutNumber: cut.cutNumber,
      beatRoleKo: cut.beatRoleKo,
      cameraShotCode: cut.cameraShotCode,
      frameIndex,
      atMs: Math.min(safeDurationMs, cursorMs),
      holdMs,
      ...(cut.gutterAfterPx !== undefined ? { gutterAfterPx: cut.gutterAfterPx } : {}),
      ...(cut.gutterTransitionPresetId
        ? { gutterTransitionPresetId: cut.gutterTransitionPresetId }
        : {}),
      ...(cut.bgmDuckingDb !== undefined ? { bgmDuckingDb: cut.bgmDuckingDb } : {}),
      ...(cut.sfxKind ? { sfxKind: cut.sfxKind } : {}),
    });
    cursorMs += holdMs;
  }

  const averageHoldMs = Math.round(durationSum / Math.max(1, durations.length));
  const transitionCueSummaryKo = buildTransitionCueSummary(beatMarkers);

  return Object.freeze({
    packetId: params.packetId,
    sourceTitleKo: params.sourceTitleKo,
    lensIndexTag: params.lensIndexTag,
    lensAngleKo: params.lensAngleKo,
    soundtrackDurationMs: safeDurationMs,
    frameCount: safeFrameCount,
    recommendedFrameDurationsMs: Object.freeze(durations),
    beatMarkers: Object.freeze(beatMarkers),
    averageHoldMs,
    ...(transitionCueSummaryKo ? { transitionCueSummaryKo } : {}),
    summaryKo: `${params.lensIndexTag} ${safeCuts.length}컷 리듬 · ${safeFrameCount}셀 (평균 ${averageHoldMs}ms)`,
  });
}

export function buildCelFrameSoundtrackBeatPlan(
  packet: FreshIdeasThreeCutStoryboardPacket,
  soundtrackDurationMs: number,
  frameCount: number,
  options: MotionTimelineVisualBridgeOptions = {},
): CelFrameSoundtrackBeatPlan {
  const cutMetas = resolveCutBridgeMetaList(packet, options);
  return distributeBeatPlanCore({
    packetId: packet.packetId,
    sourceTitleKo: packet.sourceTitleKo,
    lensIndexTag: packet.lensIndexTag,
    lensAngleKo: packet.v3LensAngleKo,
    cutMetas,
    soundtrackDurationMs,
    frameCount,
  });
}

export function buildCelFrameBeatPlanFromMotionSeed(
  seed: PendingMotionTimelineSeedPayload,
  soundtrackDurationMs: number,
  frameCount: number,
): CelFrameSoundtrackBeatPlan {
  return distributeBeatPlanCore({
    packetId: seed.packetId,
    sourceTitleKo: seed.sourceTitleKo,
    lensIndexTag: seed.lensIndexTag,
    lensAngleKo: seed.lensAngleKo,
    cutMetas: seed.cutMetas,
    soundtrackDurationMs,
    frameCount,
  });
}

function isValidMotionTimelineSeed(value: unknown): value is PendingMotionTimelineSeedPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  const episode = rec.episode as Record<string, unknown> | undefined;
  return (
    typeof rec.seedId === "string" &&
    typeof rec.packetId === "string" &&
    typeof rec.sourceTitleKo === "string" &&
    typeof rec.lensIndexTag === "string" &&
    typeof rec.lensAngleKo === "string" &&
    (rec.cutCountOption === 3 || rec.cutCountOption === 4) &&
    typeof rec.srtCaptionsKo === "string" &&
    typeof rec.totalDurationSeconds === "number" &&
    Array.isArray(rec.cutMetas) &&
    typeof rec.stagedAtIso === "string" &&
    Boolean(episode) &&
    typeof episode?.id === "string" &&
    Array.isArray(episode?.cuts) &&
    episode.cuts.length > 0 &&
    Array.isArray(episode?.characters)
  );
}

export function writePendingMotionTimelineSeed(
  payload: PendingMotionTimelineSeedPayload,
): PendingMotionTimelineSeedPayload {
  memoryMotionSeedFallback = payload;
  try {
    window.sessionStorage.setItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY, JSON.stringify(payload));
  } catch {
    // 저장 용량 제한 시 메모리 폴백 유지
  }

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      new CustomEvent(STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT, { detail: payload }),
    );
  }

  return payload;
}

export function peekPendingMotionTimelineSeed(): PendingMotionTimelineSeedPayload | null {
  try {
    const raw = window.sessionStorage.getItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidMotionTimelineSeed(parsed)) {
        const rec = parsed as Partial<PendingMotionTimelineSeedPayload>;
        return {
          ...parsed,
          transitionBridgeCount:
            typeof rec.transitionBridgeCount === "number" ? rec.transitionBridgeCount : 0,
          sfxCueCount: typeof rec.sfxCueCount === "number" ? rec.sfxCueCount : 0,
        };
      }
    }
  } catch {
    // 손상된 세션 항목은 무시하고 메모리 폴백 확인
  }
  return memoryMotionSeedFallback;
}

export function clearPendingMotionTimelineSeed(): void {
  memoryMotionSeedFallback = null;
  try {
    window.sessionStorage.removeItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY);
  } catch {
    // 무시
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      new CustomEvent(STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT, { detail: null }),
    );
  }
}

export function consumePendingMotionTimelineSeed(): PendingMotionTimelineSeedPayload | null {
  const current = peekPendingMotionTimelineSeed();
  if (current) {
    clearPendingMotionTimelineSeed();
  }
  return current;
}
