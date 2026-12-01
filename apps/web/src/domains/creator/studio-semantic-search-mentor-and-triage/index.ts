/**
 * Track-12: 초성 시맨틱 ⌘K 검색 · 실시간 Whisper Coach · 자율 매크로 진화 ·
 * 근육 기억 미러 · 마감 트리아지 · 독자 현실성 점검 · 비의료 작업 리듬 가드 ·
 * 씬 소품 수확기 · 창작자 보호 댓글 요약 · 웹소설 라이브 바인더 공개 배럴.
 */

import {
  buildCreatorSafeCommentDigest,
  evaluateCreatorErgonomicsGuard,
  harvestRecurringSceneProps,
  parseAndBindNovelToToon,
} from "./ergonomics-props-digest-and-binder";
import {
  buildDeadlineTriagePlan,
  buildInteractiveDirectorsCutPackage,
  buildMuscleMemoryKeymap,
  evaluateReaderRealityAndScroll,
} from "./muscle-memory-triage-and-reader-check";
import { searchStudioCommands } from "./semantic-chosung-command-search";
import {
  detectRepeatingWorkflowMacros,
  evaluateWhisperCoach,
} from "./whisper-coach-and-macro-evolution";

export {
  DEFAULT_SEARCH_RESULT_LIMIT,
  DEFAULT_STUDIO_SEMANTIC_COMMANDS,
  HANGUL_CHOSUNG_LIST,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_SEARCH_RESULT_LIMIT,
  extractHangulChosung,
  isChosungOnlyQuery,
  normalizeSemanticQuery,
  sanitizeBoundedText,
  searchStudioCommands,
  type NormalizedSearchQuery,
  type StudioSemanticCommandCategory,
  type StudioSemanticCommandEntry,
  type StudioSemanticMatchKind,
  type StudioSemanticSearchMatch,
  type StudioSemanticSearchResponse,
} from "./semantic-chosung-command-search";

export {
  DEFAULT_WHISPER_COOLDOWN_MS,
  MACRO_MAX_NGRAM_LEN,
  MACRO_MIN_NGRAM_LEN,
  MACRO_MIN_REPEATS,
  MAX_MACRO_LOG_ENTRIES,
  MAX_WHISPER_HINTS_PER_PASS,
  detectRepeatingWorkflowMacros,
  deterministicFnv1aHex,
  deterministicSha256Hex,
  evaluateWhisperCoach,
  resolveMacroProposalApproval,
  type CommandLogEntry,
  type CutWorkflowStage,
  type EvolvedMacroProposal,
  type EvolvedMacroStep,
  type MacroApprovalStatus,
  type MacroEvolutionOptions,
  type MacroEvolutionReport,
  type NextBestStepCompass,
  type WhisperCoachCooldownState,
  type WhisperCoachHint,
  type WhisperCoachInput,
  type WhisperCoachResult,
  type WhisperCutCanvasSnapshot,
  type WhisperHintSeverity,
} from "./whisper-coach-and-macro-evolution";

export {
  buildDeadlineTriagePlan,
  buildInteractiveDirectorsCutPackage,
  buildMuscleMemoryKeymap,
  evaluateReaderRealityAndScroll,
  getResolvedDisplayChord,
  listMuscleMemoryProfiles,
  normalizeChord,
  oklchToRelativeLuminance,
  type CutTriageImportance,
  type DeadlineTriagePlan,
  type DeadlineTriageStatus,
  type DirectorsCutCommentaryPin,
  type DirectorsCutLayerToggle,
  type InteractiveDirectorsCutInput,
  type InteractiveDirectorsCutPackage,
  type KeyConflictResolution,
  type MuscleMemoryActionSpec,
  type MuscleMemoryKeymapExport,
  type MuscleMemoryProfileId,
  type OklchColor,
  type OsModifierDifference,
  type PanelRealityReport,
  type ReaderPacingVerdict,
  type ReaderPanelContrastInput,
  type ReaderRealityAndScrollReport,
  type ReaderScreenProfileId,
  type ResolvedKeymapBinding,
  type RightsBomAssetRecord,
  type RightsBomItemStatus,
  type SafeFinishShortcutId,
  type ScreenContrastCheck,
  type StudioOperatingSystem,
  type TouchGestureTranslation,
  type TriageCutAction,
  type TriageCutInput,
} from "./muscle-memory-triage-and-reader-check";

export {
  MAX_NOVEL_BLOCKS,
  MAX_NOVEL_INPUT_CHARS,
  buildCreatorSafeCommentDigest,
  evaluateCreatorErgonomicsGuard,
  harvestRecurringSceneProps,
  parseAndBindNovelToToon,
  safeTruncateCodeUnits,
  type BalloonDraftStyle,
  type CommentDigestCategory,
  type ConstructiveInsightItem,
  type CreatorErgonomicsGuardReport,
  type CreatorSafeCommentDigest,
  type ErgonomicsCanvasTelemetry,
  type ErgonomicsSuggestion,
  type ErgonomicsWorkloadLevel,
  type HarvestedPropEntry,
  type NovelBlockKind,
  type NovelCutBinding,
  type NovelCutShiftItem,
  type NovelSyncDriftItem,
  type NovelSyncDriftStatus,
  type NovelToToonBindResult,
  type ReaderCommentInput,
  type SceneCutPropInput,
  type SceneObjectDescriptor,
  type ScenePropHarvestReport,
  type WarmEncouragementItem,
} from "./ergonomics-props-digest-and-binder";

export {
  StudioSemanticMentorTriagePanel,
  type StudioSemanticMentorTriagePanelProps,
} from "./StudioSemanticMentorTriagePanel";

export interface SemanticMentorTriageSelfCheckReport {
  readonly chosungMatched: boolean;
  readonly symptomMatched: boolean;
  readonly whisperMaxHintsRespected: boolean;
  readonly macroApprovalGateEnforced: boolean;
  readonly keymapZeroConflicts: boolean;
  readonly deadlineTriageFeasible: boolean;
  readonly readerContrastChecked: boolean;
  readonly directorsCutRightsBomFailClosed: boolean;
  readonly ergonomicsNonMedical: boolean;
  readonly recurringPropHarvested: boolean;
  readonly hostileCommentsRedacted: boolean;
  readonly novelSyncDriftDetected: boolean;
  readonly allPassed: boolean;
}

/** Track-12 전체 핵심 불변식을 결정론적 인메모리 시나리오로 자가 검증한다. */
export function runSemanticMentorTriageSelfCheck(): SemanticMentorTriageSelfCheckReport {
  const chosungRes = searchStudioCommands("ㅅㅎ ㅊㅅ");
  const symptomRes = searchStudioCommands("선이 자꾸 떨려요");

  const whisperRes = evaluateWhisperCoach({
    cutState: {
      cutId: "self-check-cut",
      stage: "lineart",
      lineartOpenGapCount: 3,
      hasFillAttempted: true,
      minOledContrastRatio: 2.1,
      speechBalloonCount: 2,
      balloonPaddingPx: 6,
      ungroupedLayerCount: 20,
      bgCharLightnessDelta: 0.04,
    },
    maxHintsPerPass: 5,
  });

  const repeatedLog = Array.from({ length: 3 }, (_, round) => [
    { commandId: "studio.layer.new", labelKo: "새 레이어", timestampMs: round * 4000 + 100, durationMs: 600 },
    { commandId: "studio.layer.clip-shadow-multiply", labelKo: "그림자 클리핑", timestampMs: round * 4000 + 900, durationMs: 1100 },
    { commandId: "studio.fill.lineart-colorize", labelKo: "선화 채색", timestampMs: round * 4000 + 2100, durationMs: 1500 },
  ]).flat();
  const macroRes = detectRepeatingWorkflowMacros(repeatedLog);

  const keymapRes = buildMuscleMemoryKeymap({
    profileId: "clip-studio",
    targetOs: "macos",
    customBindings: { "studio.tool.fill": "P" },
  });

  const triageRes = buildDeadlineTriagePlan({
    remainingMinutes: 45,
    cuts: [
      { cutId: "c1", cutNumber: 1, importance: "hero", completionPct: 20, estimatedFullFinishMin: 25, hasDialogue: true, balloonCount: 1 },
      { cutId: "c2", cutNumber: 2, importance: "transition", completionPct: 0, estimatedFullFinishMin: 30, hasDialogue: false, balloonCount: 0 },
    ],
  });

  const readerRes = evaluateReaderRealityAndScroll([
    {
      cutId: "c1",
      cutNumber: 1,
      foreground: { l: 0.95, c: 0.01, h: 90 },
      background: { l: 0.16, c: 0.02, h: 220 },
      hasTextOverlay: true,
      heightPx: 1400,
      syllableCount: 20,
      emotionalBeatWeight: 1.5,
    },
  ]);

  const blockedCut = buildInteractiveDirectorsCutPackage({
    episodeId: "ep-check",
    episodeTitleKo: "점검 에피소드",
    usedAssetIds: ["f1", "missing-brush"],
    layerToggles: [],
    commentaryPins: [],
    rightsBomItems: [{ assetId: "f1", assetNameKo: "검증 폰트", assetKind: "font", licenseStatus: "cleared" }],
  });

  const ergoRes = evaluateCreatorErgonomicsGuard(
    {
      sessionDurationMin: 60,
      strokesPerMin: 45,
      pinchZoomCountLast10Min: 20,
      undoBurstCountLast10Min: 5,
      continuousDrawingMinWithoutBreak: 50,
    },
    keymapRes,
  );

  const propRes = harvestRecurringSceneProps([
    { cutId: "c1", cutNumber: 1, objects: [{ objectId: "p1", nameKo: "은빛 열쇠", category: "prop", layerId: "L1", colorAnchor: { l: 0.8, c: 0.02, h: 200 } }] },
    { cutId: "c2", cutNumber: 2, objects: [{ objectId: "p2", nameKo: "은빛 열쇠", category: "prop", layerId: "L2", colorAnchor: { l: 0.79, c: 0.02, h: 200 } }] },
  ]);

  const hostileToken = "작화 씨발 좆같네 죽어라";
  const digestRes = buildCreatorSafeCommentDigest([
    { commentId: "c1", body: hostileToken },
    { commentId: "c2", body: "다음 화도 응원해요!" },
  ]);

  const novelA = parseAndBindNovelToToon('# 1장\n민수: "출발하자."');
  const novelB = parseAndBindNovelToToon('# 1장\n민수: "지금 당장 출발하자!"', novelA.bindings);

  const checks = {
    chosungMatched: chosungRes.results[0]?.commandId === "studio.fill.lineart-colorize",
    symptomMatched: symptomRes.results[0]?.commandId === "studio.brush.stabilizer",
    whisperMaxHintsRespected: whisperRes.hints.length > 0 && whisperRes.hints.length <= 2,
    macroApprovalGateEnforced:
      macroRes.proposals.length > 0 &&
      macroRes.proposals.every((p) => p.requiresExplicitApproval && !p.autoExecuteAllowed),
    keymapZeroConflicts:
      keymapRes.conflictResolutions.length >= 1 && keymapRes.conflictCountAfterResolution === 0,
    deadlineTriageFeasible:
      triageRes.status !== "invalid-budget" && triageRes.totalPlannedMinutes <= 45.1,
    readerContrastChecked: readerRes.panels.length === 1 && readerRes.panels[0].screens.length === 3,
    directorsCutRightsBomFailClosed:
      blockedCut.requiresRightsBomCheck && !blockedCut.exportAllowed,
    ergonomicsNonMedical: ergoRes.isBiometricOrMedical === false,
    recurringPropHarvested: propRes.recurringProps.length === 1,
    hostileCommentsRedacted:
      digestRes.filteredHostileCount === 1 && !JSON.stringify(digestRes).includes("씨발"),
    novelSyncDriftDetected: novelB.hasSyncDrift && novelB.driftItems.length === 1,
  };

  return {
    ...checks,
    allPassed: Object.values(checks).every(Boolean),
  };
}
