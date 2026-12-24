/**
 * 스토리 에디터 양방향 역동기화(Live 2D Canvas -> 대본 · 페이스 보드 · Living Spec Diff 게이트)
 * 및 예약 콘티 시드 다국어 리플로우·사선 프레임·전환 브리지 보존 헬퍼.
 */
import { publishStoryboardToPaceBoard } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import { enqueuePendingAiProposal } from "../planning/studio-story-living-spec-store";
import { isScopedStudioProjectRecord } from "../planning/studio-local-project-record-guard";
import {
  STUDIO_STORY_LIVING_SPEC_UPDATED_EVENT,
  writeProjectStoryLivingSpecRecord,
  type StoryLivingSpecPersistedRecord,
} from "../studio-cuttoon-editor/studio-expanded-tool-live-adapters";
import {
  LOCALE_TYPOGRAPHY_PROFILES,
  type BubbleReflowLocale,
} from "./multilingual-bubble-reflow-solver";
import { reflowAndSnapPagesForLocale } from "./studio-bubble-multitail-reflow-sync";
import type { AutoApplyGutterTransitionsResult } from "./studio-cut-gutter-transition-seed";
import type { AutoApplyPanelSlantAndGutterResult } from "./studio-cut-panel-slant-gutter-seed";
import type { DialoguePageLike } from "./studio-dialogue-batch";
import type { PendingStudioScriptSeedPayload } from "./studio-pending-script-seed";
import {
  seedPanelsFromScript,
  syncCanvasDialoguesBackToScript,
  type BidirectionalSyncReport,
  type ScriptPanelSeedBinding,
  type SeededScriptCanvasResult,
  type StoryDialogueMatch,
} from "./studio-script-to-panels-seed";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export type SeededVisualStyleOptions = Pick<
  PendingStudioScriptSeedPayload,
  | "sfxPresetByCut"
  | "sfxShapeByCut"
  | "kineticPresetByCut"
  | "autoKineticLines"
  | "lightingPresetByCut"
  | "autoLightingAtmosphere"
  | "slantPresetByCut"
  | "autoPanelSlantGutter"
  | "gutterTransitionByCut"
  | "autoGutterTransition"
>;

export function extractSeededVisualStyleOptions(
  consumed: PendingStudioScriptSeedPayload,
): SeededVisualStyleOptions {
  return {
    sfxPresetByCut: consumed.sfxPresetByCut,
    sfxShapeByCut: consumed.sfxShapeByCut,
    kineticPresetByCut: consumed.kineticPresetByCut,
    autoKineticLines: consumed.autoKineticLines,
    lightingPresetByCut: consumed.lightingPresetByCut,
    autoLightingAtmosphere: consumed.autoLightingAtmosphere,
    slantPresetByCut: consumed.slantPresetByCut,
    autoPanelSlantGutter: consumed.autoPanelSlantGutter,
    gutterTransitionByCut: consumed.gutterTransitionByCut,
    autoGutterTransition: consumed.autoGutterTransition,
  };
}

export function formatAutoSlantGutterStatusKo(
  result: AutoApplyPanelSlantAndGutterResult,
): string {
  if (result.cutCount === 0) {
    return translateBilingualPair("studio.storyEditor", "사선과 여백을 맞출 컷 프레임이 없어요.", "There are no cuts to slant or space out.");
  }
  const heldNote = result.heldPageCount > 0
    ? translateBilingualPair(
      "studio.storyEditor",
      "여러 컷에 걸친 그림이 있는 {count}쪽은 컷을 옮기지 않았어요. 그림을 컷마다 다른 레이어로 나누면 함께 옮길 수 있어요.",
      "Cuts stayed in place on pages with a picture that spans several cuts: {count}. Split that picture into one layer per cut to move them together.",
    ).replace("{count}", String(result.heldPageCount))
    : null;
  if (result.slantedFrameCount + result.gutterAdjustedCount + result.insetClampedCount === 0) {
    const lockedCuts = result.lockedSkipped > 0
      ? translateBilingualPair(
        "studio.storyEditor",
        "잠긴 컷 {count}개는 그대로 두었어요. 잠금을 풀면 사선과 여백을 맞출 수 있어요.",
        "Locked cuts stayed as they are: {count}. Unlock them to slant and space them out.",
      ).replace("{count}", String(result.lockedSkipped))
      : null;
    return [heldNote, lockedCuts].filter((note) => note !== null).join(" ")
      || translateBilingualPair("studio.storyEditor", "컷의 사선과 여백이 이미 맞춰져 있어요.", "The cuts are already slanted and spaced out.");
  }
  const counted = (count: number, ko: string, en: string): string[] =>
    count > 0 ? [translateBilingualPair("studio.storyEditor", ko, en).replace("{count}", String(count))] : [];
  const done = [
    translateBilingualPair("studio.storyEditor", "사선 폴리곤 프레임 {slanted}건 · 호흡 여백 정렬 {moved}건을 반영했어요", "Cuts slanted: {slanted} · Cuts moved: {moved}")
      .replace("{slanted}", String(result.slantedFrameCount)).replace("{moved}", String(result.gutterAdjustedCount)),
    ...counted(result.insetClampedCount, "예각 경계 보정 {count}건", "Speech moved clear of slanted corners: {count}"),
    ...counted(result.lockedSkipped, "잠김 제외 {count}건", "Locked cuts left as they are: {count}"),
  ].join(" · ");
  return heldNote ? `${done}. ${heldNote}` : `${done}.`;
}

export function formatAutoGutterTransitionStatusKo(
  result: AutoApplyGutterTransitionsResult,
): string {
  const rmNote = result.removedCount > 0 ? ` · 정리 ${result.removedCount}건` : "";
  const lockNote = result.lockedSkipped > 0 ? ` · 잠김 제외 ${result.lockedSkipped}건` : "";
  if (result.injectedCount + result.updatedCount + result.removedCount === 0) {
    return translateBilingualPair("studio.storyEditor", "컷 사이 전환 {count}건이 이미 제자리에 있어요.", "Cut transitions already in place: {count}.")
      .replace("{count}", String(result.unchangedCount));
  }
  return `컷 간 스크롤 전환 브리지 신규 ${result.injectedCount}건 · 갱신 ${result.updatedCount}건을 반영했어요${rmNote}${lockNote}.`;
}

function livingSpecStorageKey(projectId: string): string {
  return `toonstudio:story-living-spec:v1:${encodeURIComponent(projectId.trim())}`;
}

export interface CanvasReverseSyncDispatchResult {
  readonly syncReport: BidirectionalSyncReport;
  readonly paceBoardPublished: boolean;
  readonly livingSpecProposalEnqueued: boolean;
  readonly statusMessageKo: string;
}

export function renderExcerptSegments(match: StoryDialogueMatch): {
  readonly before: string;
  readonly hit: string;
  readonly after: string;
} {
  const windowStart = Math.max(0, match.start - 14);
  const windowEnd = Math.min(match.fullText.length, match.end + 18);
  const prefix = windowStart > 0 ? "…" : "";
  const suffix = windowEnd < match.fullText.length ? "…" : "";
  return {
    before: `${prefix}${match.fullText.slice(windowStart, match.start)}`,
    hit: match.fullText.slice(match.start, match.end),
    after: `${match.fullText.slice(match.end, windowEnd)}${suffix}`,
  };
}

/**
 * 예약 콘티 시드(`PendingStudioScriptSeedPayload`)를 720px Konva 프레임·말풍선으로 시드하며,
 * 다국어(`en | ja | es`) 또는 일본어 세로쓰기(`jaTategaki`) 설정이 있으면 리플로우·꼬리 재스냅까지 보존한다.
 */
export function seedPendingScriptWithLocaleReflow(
  consumed: PendingStudioScriptSeedPayload,
): {
  readonly seeded: SeededScriptCanvasResult;
  readonly appliedLocale: BubbleReflowLocale | null;
  readonly statusMessageKo: string;
} {
  const baseSeeded = seedPanelsFromScript(consumed.scriptText, {
    speakerAnchorPresetByCut: consumed.speakerAnchorPresetByCut,
    ...extractSeededVisualStyleOptions(consumed),
    cutsPerPage: consumed.cutCountOption,
  });

  const needsLocaleReflow =
    (consumed.locale !== undefined && consumed.locale !== "ko") || consumed.jaTategaki === true;

  if (!needsLocaleReflow) {
    return {
      seeded: baseSeeded,
      appliedLocale: consumed.locale ?? null,
      statusMessageKo: `${consumed.sourceLabelKo}에서 ${baseSeeded.totalCutCount}컷 프레임과 Konva 꼬리 스냅 말풍선 레이어 ${baseSeeded.totalDialogueCount}개를 주입했어요.`,
    };
  }

  const targetLocale: BubbleReflowLocale = consumed.locale ?? "ja";
  const jaTategaki = consumed.jaTategaki ?? targetLocale === "ja";
  const reflowed = reflowAndSnapPagesForLocale(baseSeeded.pages, {
    locale: targetLocale,
    jaTategaki,
    canvasWidth: 720,
    simulateExpansionWhenUntranslated: false,
  });

  const mergedPages = reflowed.pages.map((page, idx) => ({
    ...page,
    canvasH: baseSeeded.pages[idx]?.canvasH ?? 1280,
  }));

  const seeded: SeededScriptCanvasResult = {
    ...baseSeeded,
    pages: mergedPages,
  };
  const labelKo = LOCALE_TYPOGRAPHY_PROFILES[targetLocale].labelKo;
  return {
    seeded,
    appliedLocale: targetLocale,
    statusMessageKo: `${consumed.sourceLabelKo}에서 ${seeded.totalCutCount}컷 프레임·말풍선 ${seeded.totalDialogueCount}개를 ${labelKo}${jaTategaki ? "(세로쓰기)" : ""} 리플로우로 주입했어요.`,
  };
}

function enqueueCanvasReverseSyncLivingSpecProposal(params: {
  readonly projectId: string;
  readonly sourceLabelKo: string;
  readonly updatedScript: string;
  readonly updatedLineCount: number;
  readonly cutCount: number;
  readonly storage: Storage | null;
}): boolean {
  const { storage, projectId } = params;
  if (!storage || !projectId.trim()) return false;
  const key = livingSpecStorageKey(projectId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<StoryLivingSpecPersistedRecord> | null;
    if (!parsed?.state || !isScopedStudioProjectRecord(parsed, projectId, "story")) return false;

    const now = new Date().toISOString();
    const targetNode = parsed.state.nodes[0];
    const dialogueLines = params.updatedScript
      .split(/\n+/u)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("[컷"))
      .slice(0, 8);
    const nextState = enqueuePendingAiProposal(parsed.state, {
      targetEntityId: targetNode?.key ?? "EP-01",
      op: targetNode ? "update" : "create",
      source: "cross_doc_sync",
      title: `2D 캔버스 대사 역동기화 (${params.updatedLineCount}건 수정)`,
      rationale: `${params.sourceLabelKo}의 캔버스 말풍선 수정 ${params.updatedLineCount}건(${params.cutCount}컷)을 리빙 스펙 검토 큐에 비파괴 제안으로 올렸어요.`,
      proposedSnapshot: {
        title: targetNode?.title ?? params.sourceLabelKo,
        summary: params.updatedScript.slice(0, 600),
        dialogueLines,
      },
      createdAt: now,
    });
    const nextRecord: StoryLivingSpecPersistedRecord = {
      schemaVersion: 1,
      projectId,
      state: nextState,
      cutApprovals: parsed.cutApprovals ?? {},
      updatedAt: now,
    };
    const saved = writeProjectStoryLivingSpecRecord(projectId, nextRecord, { storage, target: null });
    if (storage.getItem(key) !== JSON.stringify(saved)) return false;
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent(STUDIO_STORY_LIVING_SPEC_UPDATED_EVENT, { detail: saved }));
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * 2D 캔버스 말풍선 수정 내용을 대본으로 역동기화하고, 선택 시 페이스 보드·리빙 스펙 Diff 큐에도 비파괴 스냅샷을 발행한다.
 */
export function runCanvasToScriptReverseSync(params: {
  readonly scriptDraft: string;
  readonly pages: readonly DialoguePageLike[];
  readonly bindings: readonly ScriptPanelSeedBinding[];
  readonly publishToPlanningSpec: boolean;
  readonly projectId?: string;
  readonly sourceLabelKo?: string;
  readonly packetId?: string;
  readonly storage?: Storage | null;
}): CanvasReverseSyncDispatchResult {
  const syncReport = syncCanvasDialoguesBackToScript(
    params.scriptDraft,
    params.pages,
    params.bindings,
  );

  let paceBoardPublished = false;
  let livingSpecProposalEnqueued = false;

  if (params.publishToPlanningSpec) {
    const cutOption: 3 | 4 = params.bindings.length >= 4 ? 4 : 3;
    const sourceTitle = params.sourceLabelKo?.trim() || "열린 2D 캔버스 역동기화";
    publishStoryboardToPaceBoard({
      packetId: params.packetId?.trim() || `canvas-sync-${Date.now().toString(36)}`,
      sourceTitle,
      cutCount: cutOption,
      lensIndexTag: "SYNC",
      lensLabelKo: "캔버스 대사 역동기화",
      lensLabelEn: "Canvas Dialogue Reverse Sync",
      applied: false,
      createdAtIso: new Date().toISOString(),
    });
    paceBoardPublished = true;

    const targetStorage =
      params.storage !== undefined
        ? params.storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    if (params.projectId) {
      livingSpecProposalEnqueued = enqueueCanvasReverseSyncLivingSpecProposal({
        projectId: params.projectId,
        sourceLabelKo: sourceTitle,
        updatedScript: syncReport.updatedScript,
        updatedLineCount: syncReport.updatedLineCount,
        cutCount: params.bindings.length,
        storage: targetStorage,
      });
    }
  }

  const extraNotes: string[] = [];
  if (paceBoardPublished) extraNotes.push("페이스 보드 동기화");
  if (livingSpecProposalEnqueued) extraNotes.push("리빙 스펙 Diff 제안 등록");
  const suffix = extraNotes.length > 0 ? ` · ${extraNotes.join(" + ")}` : "";

  return {
    syncReport,
    paceBoardPublished,
    livingSpecProposalEnqueued,
    statusMessageKo: `캔버스 대사 변경 ${syncReport.updatedLineCount}건을 대본에 역동기화했어요 (유지 ${syncReport.preservedUnchangedCount}건${suffix}).`,
  };
}
