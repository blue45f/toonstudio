/**
 * 스토리 에디터 전 페이지 대사 일괄 검색·치환 + `[컷 N]` 대본 시드 +
 * Konva 꼬리 스냅 · 이중 로브(`double`) 병합/분할 · S-커브 스태거 · 연출선 · 조명 분위기 · 사선 프레임 · 다국어 리플로우 패널.
 */
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Lock,
  Replace,
  ReplaceAll,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import {
  LOCALE_TYPOGRAPHY_PROFILES,
  type BubbleReflowLocale,
} from "./multilingual-bubble-reflow-solver";
import {
  mergeConsecutiveSpeakerBubblesInPages,
  optimizePageEyeFlowStagger,
  splitDoubleLobeBubblesInPages,
} from "./studio-bubble-double-lobe-flow";
import {
  autoSnapMultiSpeakerPageBubbles,
  reflowAndSnapPagesForLocale,
} from "./studio-bubble-multitail-reflow-sync";
import type { SpeakerAnchorPreset } from "./studio-bubble-viewport-tail-snap";
import {
  planDialogueReplace,
  type DialoguePageLike,
  type DialogueReplacePlan,
  type DialogueReplaceScope,
} from "./studio-dialogue-batch";
import {
  consumePendingStudioScriptSeedForWork,
  peekPendingStudioScriptSeedForWork,
  STUDIO_PENDING_SCRIPT_SEED_EVENT,
  type PendingStudioScriptSeedPayload,
} from "./studio-pending-script-seed";
import {
  extractSeededVisualStyleOptions,
  formatAutoGutterTransitionStatusKo,
  renderExcerptSegments,
  runCanvasToScriptReverseSync,
  seedPendingScriptWithLocaleReflow,
  type CanvasReverseSyncDispatchResult,
  type SeededVisualStyleOptions,
} from "./studio-canvas-script-reverse-sync";
import {
  collectStoryDialogueMatches,
  reconcileScriptWithCanvasEdits,
  replaceSingleStoryMatch,
  runStoryBatchFindReplace,
  seedPanelsFromScript,
  type SeededScriptCanvasResult,
} from "./studio-script-to-panels-seed";
import { autoApplyGutterTransitionsInPages } from "./studio-cut-gutter-transition-seed";
import { autoApplyLightingAtmosphereInPages } from "./studio-cut-lighting-atmosphere-seed";
import { autoInjectKineticLinesInPages } from "./studio-kinetic-lines-seed";
import { autoStyleSfxElementsInPages } from "./studio-sfx-shot-curve-seed";
import { StudioStoryEditorBalloonActionBar } from "./StudioStoryEditorBalloonActionBar";
import { StudioStoryScriptSeedSection } from "./StudioStoryScriptSeedSection";
import { useSlantGutterTool } from "./useSlantGutterTool";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface StudioStoryEditorFindReplaceProps {
  readonly pages: readonly DialoguePageLike[];
  readonly currentPageId: string;
  readonly projectId?: string;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly onApplyPages: (
    nextPages: readonly DialoguePageLike[],
    summary: { readonly replacedCount: number; readonly plan?: DialogueReplacePlan },
  ) => void;
  readonly captureExactUndo?: () => () => boolean;
  /** 지금 원고. 적용을 기다리는 채우기를 먼저 넣은 뒤에 읽는다. 없으면 `pages`를 쓴다. */
  readonly readLatestPages?: () => readonly DialoguePageLike[];
  readonly onNavigateMatch?: (pageId: string, elementId: string) => void;
  readonly onSeedFromScript?: (result: SeededScriptCanvasResult) => void;
  readonly onCanvasReverseSync?: (result: CanvasReverseSyncDispatchResult) => void;
}

const INTERACTIVE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function StudioStoryEditorFindReplace({
  pages,
  currentPageId,
  projectId,
  disabled = false,
  className,
  onApplyPages,
  onNavigateMatch,
  captureExactUndo,
  readLatestPages,
  onSeedFromScript,
  onCanvasReverseSync,
}: StudioStoryEditorFindReplaceProps): ReactElement {
  const [findQuery, setFindQuery] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [scope, setScope] = useState<DialogueReplaceScope>("all");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [lastUndo, setLastUndo] = useState<{
    readonly projectId?: string;
    readonly pages: readonly DialoguePageLike[];
    readonly restore?: () => boolean;
  } | null>(null);
  const lastUndoPages = lastUndo?.projectId === projectId ? lastUndo?.pages : undefined;
  const captureUndo = useCallback(() => {
    setLastUndo({ projectId, pages, restore: captureExactUndo?.() });
  }, [captureExactUndo, pages, projectId]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [scriptDraft, setScriptDraft] = useState("");
  const [scriptDrawerOpen, setScriptDrawerOpen] = useState(false);
  const [lastSeedResult, setLastSeedResult] = useState<SeededScriptCanvasResult | null>(null);
  const [lastSeedPresets, setLastSeedPresets] = useState<
    Readonly<Record<number, SpeakerAnchorPreset>> | undefined
  >(undefined);
  const [lastSeedMeta, setLastSeedMeta] = useState<{
    readonly packetId?: string;
    readonly sourceLabelKo?: string;
  }>({});
  const [syncToPlanningSpec, setSyncToPlanningSpec] = useState(true);
  const [lastSeedSfx, setLastSeedSfx] = useState<SeededVisualStyleOptions>({});
  const [pendingSeed, setPendingSeed] = useState<PendingStudioScriptSeedPayload | null>(() =>
    peekPendingStudioScriptSeedForWork(projectId),
  );

  useEffect(() => {
    setPendingSeed(peekPendingStudioScriptSeedForWork(projectId));
    const handleSeedUpdate = () => setPendingSeed(peekPendingStudioScriptSeedForWork(projectId));
    window.addEventListener(STUDIO_PENDING_SCRIPT_SEED_EVENT, handleSeedUpdate);
    return () => window.removeEventListener(STUDIO_PENDING_SCRIPT_SEED_EVENT, handleSeedUpdate);
  }, [projectId]);

  const matches = useMemo(
    () => collectStoryDialogueMatches(pages, findQuery, { caseSensitive, scope, currentPageId }),
    [caseSensitive, currentPageId, findQuery, pages, scope],
  );

  const replacePlan = useMemo(
    () =>
      planDialogueReplace(pages, findQuery, replaceText, {
        caseSensitive,
        scope,
        currentPageId,
        includeLocked: false,
      }),
    [caseSensitive, currentPageId, findQuery, pages, replaceText, scope],
  );

  const clampedActiveIndex = matches.length === 0 ? 0 : Math.min(activeIndex, matches.length - 1);
  const activeMatch = matches[clampedActiveIndex] ?? null;

  const jumpToIndex = useCallback(
    (nextIndex: number) => {
      if (matches.length === 0) return;
      const wrapped = ((nextIndex % matches.length) + matches.length) % matches.length;
      setActiveIndex(wrapped);
      const target = matches[wrapped];
      if (target) onNavigateMatch?.(target.pageId, target.elementId);
    },
    [matches, onNavigateMatch],
  );

  const handleFindKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      jumpToIndex(clampedActiveIndex + (event.shiftKey ? -1 : 1));
    },
    [clampedActiveIndex, jumpToIndex],
  );

  const handleReplaceCurrent = useCallback(() => {
    if (disabled || !activeMatch || activeMatch.locked) return;
    const nextPages = replaceSingleStoryMatch(pages, activeMatch, replaceText);
    if (nextPages === pages) return;
    captureUndo();
    setStatusMessage(resolveJosa`${activeMatch.pageIndex + 1}페이지 대사 1건을 "${replaceText}"(으)로 바꿨어요.`);
    onApplyPages(nextPages, { replacedCount: 1 });
  }, [captureUndo, activeMatch, disabled, onApplyPages, pages, replaceText]);

  const handleReplaceAll = useCallback(() => {
    if (disabled || replacePlan.totalCount === 0) return;
    const { pages: nextPages, plan } = runStoryBatchFindReplace(pages, findQuery, replaceText, {
      caseSensitive,
      scope,
      currentPageId,
      includeLocked: false,
    });
    if (nextPages === pages) return;
    captureUndo();
    setStatusMessage(`${plan.pageCount}페이지에서 총 ${plan.totalCount}건을 일괄 치환했어요.`);
    onApplyPages(nextPages, { replacedCount: plan.totalCount, plan });
  }, [
    captureUndo,
    caseSensitive,
    currentPageId,
    disabled,
    findQuery,
    onApplyPages,
    pages,
    replacePlan.totalCount,
    replaceText,
    scope,
  ]);

  const handleAutoSnapTails = useCallback(() => {
    if (disabled) return;
    const snapResult = autoSnapMultiSpeakerPageBubbles(pages, { scope, currentPageId });
    if (snapResult.pages === pages || snapResult.snappedCount === 0) {
      setStatusMessage("모든 말풍선 꼬리가 이미 화자 안전 구역에 정렬돼 있어요.");
      return;
    }
    captureUndo();
    onApplyPages(snapResult.pages, { replacedCount: snapResult.snappedCount });
    const chorusNote =
      snapResult.multiTailBubbleCount > 0 ? ` · 합창 다중 꼬리 ${snapResult.multiTailBubbleCount}건` : "";
    const clampNote =
      snapResult.frameClampedCount > 0 ? ` · 프레임 경계 보정 ${snapResult.frameClampedCount}건` : "";
    const lockNote = snapResult.lockedSkipped > 0 ? ` · 잠김 제외 ${snapResult.lockedSkipped}건` : "";
    setStatusMessage(
      `말풍선 꼬리 ${snapResult.snappedCount}건을 화자 방향으로 자동 스냅했어요${chorusNote}${clampNote}${lockNote}.`,
    );
  }, [captureUndo, currentPageId, disabled, onApplyPages, pages, scope]);

  const handleMergeDoubleLobe = useCallback(() => {
    if (disabled) return;
    const result = mergeConsecutiveSpeakerBubblesInPages(pages, { scope, currentPageId });
    const totalChanged = result.mergedPairCount + result.beatUpgradedCount;
    if (result.pages === pages || totalChanged === 0) {
      setStatusMessage("병합할 연속 동일 화자 대사나 호흡 분절(//) 대사가 없어요.");
      return;
    }
    captureUndo();
    onApplyPages(result.pages, { replacedCount: totalChanged });
    setStatusMessage(
      `연속 대사 쌍 ${result.mergedPairCount}건 병합 · 호흡 분절 ${result.beatUpgradedCount}건을 이중 로브(double) 말풍선으로 연결했어요.`,
    );
  }, [captureUndo, currentPageId, disabled, onApplyPages, pages, scope]);

  const handleSplitDoubleLobe = useCallback(() => {
    if (disabled) return;
    const result = splitDoubleLobeBubblesInPages(pages, { scope, currentPageId });
    if (result.pages === pages || result.splitCount === 0) {
      setStatusMessage("분할할 이중 로브(double) 말풍선이 없어요.");
      return;
    }
    captureUndo();
    onApplyPages(result.pages, { replacedCount: result.splitCount });
    setStatusMessage(`이중 로브 말풍선 ${result.splitCount}건을 개별 연속 말풍선으로 분할했어요.`);
  }, [captureUndo, currentPageId, disabled, onApplyPages, pages, scope]);

  const handleStaggerEyeFlow = useCallback(() => {
    if (disabled) return;
    const result = optimizePageEyeFlowStagger(pages, { scope, currentPageId });
    if (result.pages === pages || result.adjustedBubbleCount === 0) {
      setStatusMessage(`이미 S-커브 시선 흐름(${result.afterReport.score}점)에 맞춰 배치돼 있어요.`);
      return;
    }
    captureUndo();
    onApplyPages(result.pages, { replacedCount: result.adjustedBubbleCount });
    setStatusMessage(
      `말풍선 ${result.adjustedBubbleCount}건을 S-커브 리듬으로 교차 스태거 배치하고 꼬리를 재스냅했어요 (시선 점수 ${result.afterReport.score}점).`,
    );
  }, [captureUndo, currentPageId, disabled, onApplyPages, pages, scope]);

  const handleAutoStyleSfx = useCallback(() => {
    if (disabled) return;
    const result = autoStyleSfxElementsInPages(pages, {
      scope,
      currentPageId,
      injectMissingPerCut: true,
    });
    const total = result.styledCount + result.injectedCount;
    if (result.pages === pages || total === 0) {
      setStatusMessage("곡선 연출할 효과음이나 대상 컷 프레임이 없어요.");
      return;
    }
    captureUndo();
    onApplyPages(result.pages, { replacedCount: total });
    setStatusMessage(
      `효과음 곡선 타이포 ${result.styledCount}건 보정 · 카메라 샷 추천 효과음 ${result.injectedCount}건을 말풍선 비충돌 위치에 자동 배치했어요.`,
    );
  }, [captureUndo, currentPageId, disabled, onApplyPages, pages, scope]);

  const handleAutoStyleKineticLines = useCallback(() => {
    if (disabled) return;
    const result = autoInjectKineticLinesInPages(pages, { scope, currentPageId });
    const total = result.injectedCount + result.updatedCount;
    if (result.pages === pages || total === 0) {
      setStatusMessage("연출선을 배치할 대상 컷 프레임이나 대사가 없어요.");
      return;
    }
    captureUndo();
    onApplyPages(result.pages, { replacedCount: total });
    setStatusMessage(
      `카메라 샷 맞춤 집중선·스피드선 신규 ${result.injectedCount}건 · 재정렬 ${result.updatedCount}건을 말풍선 아래 레이어에 비충돌 배치했어요.`,
    );
  }, [captureUndo, currentPageId, disabled, onApplyPages, pages, scope]);

  const handleAutoStyleLighting = useCallback(() => {
    if (disabled) return;
    const result = autoApplyLightingAtmosphereInPages(pages, { scope, currentPageId });
    const total = result.injectedCount + result.updatedCount + result.contrastAdjustedCount;
    if (result.pages === pages || total === 0) {
      setStatusMessage("조명 분위기를 적용할 대상 컷 프레임이 없어요.");
      return;
    }
    captureUndo();
    onApplyPages(result.pages, { replacedCount: Math.max(1, total) });
    setStatusMessage(
      `조명 분위기 그라데이션 신규 ${result.injectedCount}건 · 갱신 ${result.updatedCount}건 적용 및 WCAG AA 명도비 보정 ${result.contrastAdjustedCount}건을 반영했어요.`,
    );
  }, [captureUndo, currentPageId, disabled, onApplyPages, pages, scope]);

  const handleAutoStyleSlantGutter = useSlantGutterTool({
    readPages: readLatestPages ?? (() => pages), scope, currentPageId, disabled, onStatus: setStatusMessage,
    onApply: (nextPages, replacedCount) => {
      captureUndo();
      onApplyPages(nextPages, { replacedCount });
    },
  });

  const handleAutoStyleGutterTransitions = useCallback(() => {
    if (disabled) return;
    const result = autoApplyGutterTransitionsInPages(pages, { scope, currentPageId });
    const total = result.injectedCount + result.updatedCount + result.removedCount;
    if (result.pages === pages || total === 0) {
      setStatusMessage(result.unchangedCount > 0 ? formatAutoGutterTransitionStatusKo(result) : "전환 브리지를 배치할 대상 컷 여백이 없어요.");
      return;
    }
    captureUndo();
    onApplyPages(result.pages, { replacedCount: Math.max(1, total) });
    setStatusMessage(formatAutoGutterTransitionStatusKo(result));
  }, [captureUndo, currentPageId, disabled, onApplyPages, pages, scope]);

  const handleLocaleReflowSnap = useCallback(
    (targetLocale: BubbleReflowLocale) => {
      if (disabled) return;
      const result = reflowAndSnapPagesForLocale(pages, {
        locale: targetLocale,
        jaTategaki: targetLocale === "ja",
        scope,
        currentPageId,
      });
      const say = (ko: string, en: string) => translateBilingualPair("studio.storyEditor.reflow", ko, en);
      const kept = result.keptOutlineCount > 0 ? formatI18nTemplate(say(
        "모양을 직접 만든 말풍선 {count}개는 글자가 테두리에 맞춰 줄어들므로 크기를 그대로 두었어요.",
        "Balloons with your own outline kept their size ({count}); their text shrinks to fit.",
      ), { count: String(result.keptOutlineCount) }) : "";
      if (result.pages === pages || result.updatedBubbleCount === 0) {
        setStatusMessage(kept || say("리플로우할 대사 말풍선이 없어요.", "There are no dialogue balloons to fit."));
        return;
      }
      captureUndo();
      onApplyPages(result.pages, { replacedCount: result.updatedBubbleCount });
      const labelKo = LOCALE_TYPOGRAPHY_PROFILES[targetLocale].labelKo;
      setStatusMessage(
        `${labelKo}${targetLocale === "ja" ? "(세로쓰기)" : ""} 기준 말풍선 ${result.updatedBubbleCount}건 리플로우 · 크기 조정 ${result.resizedBubbleCount}건 · 꼬리 재스냅을 반영했어요.${kept && ` ${kept}`}`,
      );
    },
    [captureUndo, currentPageId, disabled, onApplyPages, pages, scope],
  );

  const handleUndoLastReplace = useCallback(() => {
    if (disabled || !lastUndoPages) return;
    if (lastUndo?.restore) {
      if (!lastUndo.restore()) return;
    } else {
      onApplyPages(lastUndoPages, { replacedCount: 0 });
    }
    setLastUndo(null);
    setStatusMessage("직전 작업을 되돌렸어요.");
  }, [disabled, lastUndo, lastUndoPages, onApplyPages]);

  const handleSeedScript = useCallback(() => {
    if (disabled || !scriptDraft.trim()) return;
    const seeded = seedPanelsFromScript(scriptDraft, {
      speakerAnchorPresetByCut: lastSeedPresets,
      ...lastSeedSfx,
    });
    captureUndo();
    setLastSeedResult(seeded);
    if (onSeedFromScript) onSeedFromScript(seeded);
    else onApplyPages(seeded.pages, { replacedCount: seeded.totalDialogueCount });
    setStatusMessage(`대본에서 ${seeded.totalCutCount}컷 · 대사 ${seeded.totalDialogueCount}개를 시드했어요.`);
  }, [captureUndo, disabled, lastSeedSfx, lastSeedPresets, onApplyPages, onSeedFromScript, scriptDraft]);

  const handleApplyPendingSeed = useCallback(() => {
    if (disabled) return;
    const consumed = consumePendingStudioScriptSeedForWork(projectId);
    setPendingSeed(null);
    if (!consumed) return;
    setScriptDraft(consumed.scriptText);
    setLastSeedPresets(consumed.speakerAnchorPresetByCut);
    setLastSeedMeta({ packetId: consumed.packetId, sourceLabelKo: consumed.sourceLabelKo });
    setLastSeedSfx(extractSeededVisualStyleOptions(consumed));
    setScriptDrawerOpen(true);
    const { seeded, statusMessageKo } = seedPendingScriptWithLocaleReflow(consumed);
    captureUndo();
    setLastSeedResult(seeded);
    if (onSeedFromScript) onSeedFromScript(seeded);
    else onApplyPages(seeded.pages, { replacedCount: seeded.totalDialogueCount });
    setStatusMessage(statusMessageKo);
  }, [captureUndo, disabled, onApplyPages, onSeedFromScript, projectId]);

  const handleSyncCanvasBackToScript = useCallback(() => {
    if (disabled || !lastSeedResult) return;
    const result = runCanvasToScriptReverseSync({
      scriptDraft,
      pages,
      bindings: lastSeedResult.bindings,
      publishToPlanningSpec: syncToPlanningSpec,
      projectId,
      packetId: lastSeedMeta.packetId,
      sourceLabelKo: lastSeedMeta.sourceLabelKo,
    });
    setScriptDraft(result.syncReport.updatedScript);
    setStatusMessage(result.statusMessageKo);
    onCanvasReverseSync?.(result);
  }, [
    disabled,
    lastSeedMeta.packetId,
    lastSeedMeta.sourceLabelKo,
    lastSeedResult,
    onCanvasReverseSync,
    pages,
    projectId,
    scriptDraft,
    syncToPlanningSpec,
  ]);

  const handleReconcileSeedWithCanvasEdits = useCallback(() => {
    if (disabled || !lastSeedResult || !scriptDraft.trim()) return;
    const reconciled = reconcileScriptWithCanvasEdits(lastSeedResult, scriptDraft, pages, {
      speakerAnchorPresetByCut: lastSeedPresets,
      ...lastSeedSfx,
    });
    captureUndo();
    onApplyPages(reconciled.pages, { replacedCount: reconciled.addedElementIds.length });
    setLastSeedResult({
      parsed: seedPanelsFromScript(scriptDraft, {
        speakerAnchorPresetByCut: lastSeedPresets,
        ...lastSeedSfx,
      }).parsed,
      pages: reconciled.pages,
      bindings: reconciled.bindings,
      totalCutCount: reconciled.bindings.length,
      totalDialogueCount: reconciled.bindings.reduce((acc, item) => acc + item.dialogueBindings.length, 0),
    });
    setStatusMessage(
      `캔버스 수동 수정 ${reconciled.preservedCanvasEditIds.length}건을 보존하며 신규 말풍선 ${reconciled.addedElementIds.length}건을 병합했어요.`,
    );
  }, [captureUndo, disabled, lastSeedSfx, lastSeedPresets, lastSeedResult, onApplyPages, pages, scriptDraft]);

  return (
    <section
      aria-label="스토리 에디터 대사 검색 및 치환"
      className={cn(
        "flex w-full flex-col gap-2.5 rounded-2xl border border-line bg-panel p-3 text-fg [word-break:keep-all]",
        className,
      )}
    >
      {pendingSeed ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="story-editor-pending-script-seed-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-raised px-3 py-2 text-xs text-fg"
        >
          <span className="inline-flex items-center gap-1.5">
            <Layers size={14} aria-hidden className="shrink-0 text-accent" />
            <span>
              <strong>{pendingSeed.sourceLabelKo}</strong> · {pendingSeed.cutCount}컷 프레임 · 말풍선{" "}
              {pendingSeed.dialogueCount}개 주입 대기 중
            </span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              data-testid="story-editor-apply-pending-seed-btn"
              onClick={handleApplyPendingSeed}
              className={cn(
                "inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent",
                INTERACTIVE_TRANSITION,
                FOCUS_RING,
              )}
            >
              <Layers size={13} aria-hidden />
              <span>캔버스 말풍선 레이어 즉시 주입</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              aria-label="대기 중인 콘티 시드 닫기"
              onClick={() => {
                consumePendingStudioScriptSeedForWork(projectId);
                setPendingSeed(null);
              }}
              className={cn(
                "grid min-h-11 min-w-11 place-items-center rounded-lg border border-line bg-card text-fg-2 hover:bg-panel",
                INTERACTIVE_TRANSITION,
                FOCUS_RING,
              )}
            >
              <X size={14} aria-hidden />
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-1.5">
        <Search size={15} aria-hidden className="text-accent" />
        <h2 className="text-sm font-bold text-fg">전 페이지 대사 검색 · 치환 · 말풍선 정렬</h2>
      </div>

      <StudioStoryEditorBalloonActionBar
        scope={scope}
        disabled={disabled}
        onChangeScope={(next) => {
          setScope(next);
          setActiveIndex(0);
        }}
        onAutoSnapTails={handleAutoSnapTails}
        onMergeDoubleLobe={handleMergeDoubleLobe}
        onSplitDoubleLobe={handleSplitDoubleLobe}
        onStaggerEyeFlow={handleStaggerEyeFlow}
        onAutoStyleSfx={handleAutoStyleSfx}
        onAutoStyleKineticLines={handleAutoStyleKineticLines}
        onAutoStyleLighting={handleAutoStyleLighting}
        onAutoStyleSlantGutter={handleAutoStyleSlantGutter}
        onAutoStyleGutterTransitions={handleAutoStyleGutterTransitions}
        onLocaleReflowSnap={handleLocaleReflowSnap}
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <label className="sr-only" htmlFor="story-find-input">
          찾을 대사
        </label>
        <input
          id="story-find-input"
          type="text"
          value={findQuery}
          disabled={disabled}
          onChange={(event) => {
            setFindQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleFindKeyDown}
          placeholder="찾을 대사나 인물 이름 입력"
          className={cn(
            "min-h-11 min-w-44 flex-1 rounded-lg border border-line bg-card px-3 text-xs text-fg placeholder:text-fg-3",
            FOCUS_RING,
          )}
        />
        <span aria-live="polite" className="min-w-16 text-center text-xs font-semibold tabular-nums text-fg-2">
          {matches.length > 0 ? `${clampedActiveIndex + 1} / ${matches.length}건` : "0건"}
        </span>
        <button
          type="button"
          disabled={disabled || matches.length === 0}
          onClick={() => jumpToIndex(clampedActiveIndex - 1)}
          aria-label="이전 일치 항목"
          className={cn(
            "grid min-h-11 min-w-11 place-items-center rounded-lg border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-40",
            INTERACTIVE_TRANSITION,
            FOCUS_RING,
          )}
        >
          <ChevronUp size={15} aria-hidden />
        </button>
        <button
          type="button"
          disabled={disabled || matches.length === 0}
          onClick={() => jumpToIndex(clampedActiveIndex + 1)}
          aria-label="다음 일치 항목"
          className={cn(
            "grid min-h-11 min-w-11 place-items-center rounded-lg border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-40",
            INTERACTIVE_TRANSITION,
            FOCUS_RING,
          )}
        >
          <ChevronDown size={15} aria-hidden />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <label className="sr-only" htmlFor="story-replace-input">
          바꿀 대사
        </label>
        <input
          id="story-replace-input"
          type="text"
          value={replaceText}
          disabled={disabled}
          onChange={(event) => setReplaceText(event.target.value)}
          placeholder="바꿀 내용 입력"
          className={cn(
            "min-h-11 min-w-44 flex-1 rounded-lg border border-line bg-card px-3 text-xs text-fg placeholder:text-fg-3",
            FOCUS_RING,
          )}
        />
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2">
          <input
            type="checkbox"
            checked={caseSensitive}
            disabled={disabled}
            onChange={(event) => {
              setCaseSensitive(event.target.checked);
              setActiveIndex(0);
            }}
            className="size-4 accent-accent"
          />
          <span>대소문자 구분</span>
        </label>
        <button
          type="button"
          disabled={disabled || !activeMatch || activeMatch.locked}
          onClick={handleReplaceCurrent}
          className={cn(
            "inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised disabled:cursor-not-allowed disabled:opacity-40",
            INTERACTIVE_TRANSITION,
            FOCUS_RING,
          )}
        >
          <Replace size={14} aria-hidden />
          <span>이 항목 바꾸기</span>
        </button>
        <button
          type="button"
          disabled={disabled || replacePlan.totalCount === 0}
          onClick={handleReplaceAll}
          className={cn(
            "inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-bold tabular-nums text-on-accent enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40",
            INTERACTIVE_TRANSITION,
            FOCUS_RING,
          )}
        >
          <ReplaceAll size={14} aria-hidden />
          <span>모두 바꾸기 ({replacePlan.totalCount}건)</span>
        </button>
      </div>

      {replacePlan.lockedSkipped > 0 ? (
        <p className="flex items-center gap-1.5 text-xs font-medium text-warn tabular-nums">
          <Lock size={13} aria-hidden />
          잠긴 대사 {replacePlan.lockedSkipped}건은 보호되어 일괄 치환에서 제외돼요.
        </p>
      ) : null}

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="story-editor-find-replace-status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent-soft px-3 py-1.5 text-xs text-fg"
        >
          <span>{statusMessage}</span>
          {lastUndoPages ? (
            <button
              type="button"
              disabled={disabled}
              onClick={handleUndoLastReplace}
              className={cn(
                "inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent/50 bg-panel px-2.5 text-xs font-bold text-accent hover:bg-raised",
                INTERACTIVE_TRANSITION,
                FOCUS_RING,
              )}
            >
              <RotateCcw size={13} aria-hidden />
              치환 되돌리기
            </button>
          ) : null}
        </div>
      ) : null}

      {findQuery.length > 0 && matches.length > 0 ? (
        <ul
          aria-label="일치하는 대사 목록"
          className="max-h-48 space-y-1 overflow-y-auto overscroll-contain rounded-xl border border-line bg-card p-1.5"
        >
          {matches.slice(0, 50).map((match, index) => {
            const excerpt = renderExcerptSegments(match);
            const isCurrent = index === clampedActiveIndex;
            return (
              <li key={match.matchId}>
                <button
                  type="button"
                  onClick={() => jumpToIndex(index)}
                  className={cn(
                    "flex min-h-11 w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs",
                    INTERACTIVE_TRANSITION,
                    FOCUS_RING,
                    isCurrent
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-transparent bg-panel text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <span className="shrink-0 rounded bg-raised px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-fg-2">
                    {match.pageIndex + 1}p
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {excerpt.before}
                    <mark className="rounded bg-accent px-0.5 text-on-accent">{excerpt.hit}</mark>
                    {excerpt.after}
                  </span>
                  {match.locked ? (
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-warn">
                      <Lock size={11} aria-hidden /> 잠김
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <StudioStoryScriptSeedSection
        open={scriptDrawerOpen}
        onToggleOpen={setScriptDrawerOpen}
        scriptDraft={scriptDraft}
        onChangeScriptDraft={setScriptDraft}
        disabled={disabled}
        hasSeedResult={Boolean(lastSeedResult)}
        syncToPlanningSpec={syncToPlanningSpec}
        onToggleSyncToPlanningSpec={setSyncToPlanningSpec}
        onSeedScript={handleSeedScript}
        onSyncCanvasBackToScript={handleSyncCanvasBackToScript}
        onReconcileSeedWithCanvasEdits={handleReconcileSeedWithCanvasEdits}
      />
    </section>
  );
}

export default StudioStoryEditorFindReplace;
