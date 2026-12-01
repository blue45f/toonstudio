/**
 * Track-12: 초성 시맨틱 ⌘K 검색 · 비침해 Whisper Coach · 자율 매크로 진화 ·
 * 근육 기억 미러 · 마감 트리아지 · 독자 기기 명암 · 웹소설 라이브 바인더 ·
 * 비의료 작업 리듬 가드 통합 Calm Atelier 스튜디오 패널.
 */

import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Compass,
  Eye,
  HeartHandshake,
  Keyboard,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import {
  buildCreatorSafeCommentDigest,
  evaluateCreatorErgonomicsGuard,
  harvestRecurringSceneProps,
  parseAndBindNovelToToon,
  type ErgonomicsCanvasTelemetry,
  type ReaderCommentInput,
  type SceneCutPropInput,
} from "./ergonomics-props-digest-and-binder";
import {
  buildDeadlineTriagePlan,
  buildInteractiveDirectorsCutPackage,
  buildMuscleMemoryKeymap,
  evaluateReaderRealityAndScroll,
  getResolvedDisplayChord,
  listMuscleMemoryProfiles,
  type MuscleMemoryProfileId,
  type ReaderPanelContrastInput,
  type RightsBomAssetRecord,
  type StudioOperatingSystem,
  type TriageCutInput,
} from "./muscle-memory-triage-and-reader-check";
import { searchStudioCommands } from "./semantic-chosung-command-search";
import {
  detectRepeatingWorkflowMacros,
  evaluateWhisperCoach,
  resolveMacroProposalApproval,
  type CommandLogEntry,
  type MacroApprovalStatus,
  type WhisperCutCanvasSnapshot,
} from "./whisper-coach-and-macro-evolution";

export interface StudioSemanticMentorTriagePanelProps {
  readonly initialQuery?: string;
  readonly initialProfileId?: MuscleMemoryProfileId;
  readonly initialRemainingMinutes?: number;
  readonly initialNowMs?: number;
  readonly className?: string;
  readonly onExecuteCommand?: (commandId: string) => void;
  readonly onMacroApprovalChange?: (macroId: string, status: MacroApprovalStatus) => void;
  readonly onProfileChange?: (profileId: MuscleMemoryProfileId) => void;
}

const DEFAULT_NOW_MS = 1_764_576_000_000;

/** 순수 OKLCH 의미 팔레트 (원시 16진·레거시 색 함수 0건, 보라색 휴 미사용). */
const OKLCH = {
  forestSoftBg: "oklch(0.94 0.025 158)",
  forestText: "oklch(0.28 0.06 160)",
  amberSoftBg: "oklch(0.95 0.04 82)",
  amberText: "oklch(0.42 0.11 68)",
  coralSoftBg: "oklch(0.94 0.035 28)",
  coralText: "oklch(0.45 0.14 26)",
  tealSoftBg: "oklch(0.94 0.025 198)",
  tealText: "oklch(0.36 0.09 198)",
  linenCard: "oklch(0.975 0.008 88)",
} as const;

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const BTN_BASE = `inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-semibold [word-break:keep-all] ${BTN_TRANSITION} ${FOCUS_RING}`;
const BTN_ACTIVE = `${BTN_BASE} border border-accent bg-accent px-3 py-2 text-on-accent`;
const BTN_OUTLINE = `${BTN_BASE} border border-line bg-card px-3 py-2 text-fg hover:border-line-strong hover:bg-raised`;
const BTN_CHIP = `${BTN_BASE} border border-line bg-canvas px-2.5 py-2 text-[11px] text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg`;

const QUICK_SEARCH_PRESETS: readonly string[] = ["ㅅㅎ ㅊㅅ", "선이 자꾸 떨려요", "마감 1시간 남았어요"];

const SAMPLE_CUT_STATE: WhisperCutCanvasSnapshot = {
  cutId: "cut-012", stage: "lineart", lineartOpenGapCount: 2, hasFillAttempted: true,
  minOledContrastRatio: 2.4, speechBalloonCount: 2, balloonPaddingPx: 7, ungroupedLayerCount: 12, bgCharLightnessDelta: 0.14,
};

const SAMPLE_COMMAND_LOG: readonly CommandLogEntry[] = [
  { commandId: "studio.layer.new", labelKo: "새 레이어", timestampMs: 1000, durationMs: 700 },
  { commandId: "studio.layer.clip-shadow-multiply", labelKo: "그림자 클리핑", timestampMs: 2000, durationMs: 1200 },
  { commandId: "studio.fill.lineart-colorize", labelKo: "선화 채색", timestampMs: 3500, durationMs: 1800 },
  { commandId: "studio.tool.eraser", labelKo: "실수 지우개", timestampMs: 4000, durationMs: 300 },
  { commandId: "studio.history.undo", labelKo: "실행 취소", timestampMs: 4200, durationMs: 200 },
  { commandId: "studio.layer.new", labelKo: "새 레이어", timestampMs: 6000, durationMs: 650 },
  { commandId: "studio.layer.clip-shadow-multiply", labelKo: "그림자 클리핑", timestampMs: 7100, durationMs: 1150 },
  { commandId: "studio.fill.lineart-colorize", labelKo: "선화 채색", timestampMs: 8800, durationMs: 1750 },
  { commandId: "studio.layer.new", labelKo: "새 레이어", timestampMs: 11000, durationMs: 680 },
  { commandId: "studio.layer.clip-shadow-multiply", labelKo: "그림자 클리핑", timestampMs: 12100, durationMs: 1100 },
  { commandId: "studio.fill.lineart-colorize", labelKo: "선화 채색", timestampMs: 13800, durationMs: 1700 },
];

const SAMPLE_TRIAGE_CUTS: readonly TriageCutInput[] = [
  { cutId: "cut-01", cutNumber: 1, importance: "hero", completionPct: 40, estimatedFullFinishMin: 30, hasDialogue: true, balloonCount: 1 },
  { cutId: "cut-02", cutNumber: 2, importance: "dialogue", completionPct: 30, estimatedFullFinishMin: 24, hasDialogue: true, balloonCount: 3 },
  { cutId: "cut-03", cutNumber: 3, importance: "transition", completionPct: 20, estimatedFullFinishMin: 20, hasDialogue: false, balloonCount: 0 },
  { cutId: "cut-04", cutNumber: 4, importance: "hero", completionPct: 50, estimatedFullFinishMin: 28, hasDialogue: true, balloonCount: 2 },
  { cutId: "cut-05", cutNumber: 5, importance: "transition", completionPct: 10, estimatedFullFinishMin: 18, hasDialogue: true, balloonCount: 1 },
];

const SAMPLE_READER_PANELS: readonly ReaderPanelContrastInput[] = [
  { cutId: "cut-01", cutNumber: 1, foreground: { l: 0.94, c: 0.02, h: 85 }, background: { l: 0.22, c: 0.03, h: 225 }, hasTextOverlay: true, heightPx: 1400, syllableCount: 24, emotionalBeatWeight: 2.0 },
  { cutId: "cut-02", cutNumber: 2, foreground: { l: 0.34, c: 0.04, h: 210 }, background: { l: 0.19, c: 0.02, h: 220 }, hasTextOverlay: true, heightPx: 1280, syllableCount: 18, emotionalBeatWeight: 1.4 },
];

const SAMPLE_RIGHTS_BOM: readonly RightsBomAssetRecord[] = [
  { assetId: "font-01", assetNameKo: "나눔스퀘어 네오 상업 폰트", assetKind: "font", licenseStatus: "cleared" },
  { assetId: "brush-02", assetNameKo: "아틀리에 먹선 펜 세트", assetKind: "brush", licenseStatus: "cleared" },
];

const SAMPLE_SCENE_PROPS: readonly SceneCutPropInput[] = [
  { cutId: "cut-01", cutNumber: 1, objects: [{ objectId: "o1", nameKo: "은빛 회중시계", category: "prop", layerId: "L-prop-1", colorAnchor: { l: 0.78, c: 0.03, h: 215 } }] },
  { cutId: "cut-04", cutNumber: 4, objects: [{ objectId: "o3", nameKo: "은빛 회중시계", category: "prop", layerId: "L-prop-4", colorAnchor: { l: 0.62, c: 0.03, h: 215 } }] },
];

const SAMPLE_COMMENTS: readonly ReaderCommentInput[] = [
  { commentId: "cm-1", cutNumber: 2, body: "밤 장면 대사가 조금 어두워서 글씨 대비가 높으면 더 좋겠어요." },
  { commentId: "cm-2", cutNumber: 4, body: "오늘 화 연출 정말 감동이에요! 다음 화도 응원합니다." },
  { commentId: "cm-3", cutNumber: 3, body: "그리지 마 최악 노답" },
];

const SAMPLE_ERGONOMICS: ErgonomicsCanvasTelemetry = {
  sessionDurationMin: 68, strokesPerMin: 42, pinchZoomCountLast10Min: 22, undoBurstCountLast10Min: 7, continuousDrawingMinWithoutBreak: 48,
};

const INITIAL_NOVEL_DRAFT = ['# 옥상 만남', '비가 멎은 옥상 난간 위로 젖은 바람이 스쳤다.', '서연: "지금 출발하지 않으면 늦어!"', '***', '민수: "알았어, 회중시계만 챙길게."'].join("\n");

export function StudioSemanticMentorTriagePanel(props: StudioSemanticMentorTriagePanelProps): ReactElement {
  const nowMs = props.initialNowMs ?? DEFAULT_NOW_MS;
  const searchInputId = useId();
  const minutesInputId = useId();
  const novelInputId = useId();

  const [query, setQuery] = useState<string>(props.initialQuery ?? "");
  const [lastExecutedId, setLastExecutedId] = useState<string | null>(null);
  const [dismissedRuleIds, setDismissedRuleIds] = useState<readonly string[]>([]);
  const [macroDecisions, setMacroDecisions] = useState<Readonly<Record<string, "approved" | "rejected">>>({});
  const [profileId, setProfileId] = useState<MuscleMemoryProfileId>(props.initialProfileId ?? "clip-studio");
  const [targetOs, setTargetOs] = useState<StudioOperatingSystem>("macos");
  const [remainingMinutes, setRemainingMinutes] = useState<number>(props.initialRemainingMinutes ?? 60);
  const [novelDraft, setNovelDraft] = useState<string>(INITIAL_NOVEL_DRAFT);

  const searchResult = useMemo(() => searchStudioCommands(query, { limit: 5 }), [query]);
  const whisperResult = useMemo(
    () => evaluateWhisperCoach({ cutState: SAMPLE_CUT_STATE, recentCommands: SAMPLE_COMMAND_LOG, cooldownState: { nowMs, dismissedRuleIds }, maxHintsPerPass: 2 }),
    [dismissedRuleIds, nowMs],
  );
  const macroReport = useMemo(() => {
    const raw = detectRepeatingWorkflowMacros(SAMPLE_COMMAND_LOG);
    const updated = raw.proposals.map((proposal) => {
      const decision = Object.prototype.hasOwnProperty.call(macroDecisions, proposal.macroId) ? macroDecisions[proposal.macroId] : undefined;
      return decision ? resolveMacroProposalApproval(proposal, decision, nowMs) : proposal;
    });
    return { ...raw, proposals: updated };
  }, [macroDecisions, nowMs]);

  const keymap = useMemo(() => buildMuscleMemoryKeymap({ profileId, targetOs }), [profileId, targetOs]);
  const triagePlan = useMemo(() => buildDeadlineTriagePlan({ remainingMinutes, cuts: SAMPLE_TRIAGE_CUTS }), [remainingMinutes]);
  const readerReport = useMemo(() => evaluateReaderRealityAndScroll(SAMPLE_READER_PANELS), []);
  const directorsCut = useMemo(
    () =>
      buildInteractiveDirectorsCutPackage({
        episodeId: "ep-12",
        episodeTitleKo: "12화 감독판",
        usedAssetIds: ["font-01", "brush-02"],
        layerToggles: [
          { layerId: "lineart", labelKo: "선화 레이어", defaultVisible: true },
          { layerId: "rough", labelKo: "러프 콘티 보기", defaultVisible: false },
        ],
        commentaryPins: [{ pinId: "pin-1", cutId: "cut-01", xNorm: 0.42, yNorm: 0.36, noteKo: "빗방울 하이라이트 강조" }],
        rightsBomItems: SAMPLE_RIGHTS_BOM,
      }),
    [],
  );
  const ergonomicsReport = useMemo(() => evaluateCreatorErgonomicsGuard(SAMPLE_ERGONOMICS, keymap), [keymap]);
  const propReport = useMemo(() => harvestRecurringSceneProps(SAMPLE_SCENE_PROPS), []);
  const commentDigest = useMemo(() => buildCreatorSafeCommentDigest(SAMPLE_COMMENTS), []);
  const baselineNovelBindings = useMemo(() => parseAndBindNovelToToon(INITIAL_NOVEL_DRAFT).bindings, []);
  const liveNovelReport = useMemo(() => parseAndBindNovelToToon(novelDraft, baselineNovelBindings), [baselineNovelBindings, novelDraft]);
  const profiles = useMemo(() => listMuscleMemoryProfiles(), []);

  function handleRunCommand(commandId: string): void {
    setLastExecutedId(commandId);
    props.onExecuteCommand?.(commandId);
  }
  function handleDismissHint(ruleId: string): void {
    setDismissedRuleIds((prev) => (prev.includes(ruleId) ? prev : [...prev, ruleId]));
  }
  function handleMacroDecision(macroId: string, decision: "approved" | "rejected"): void {
    setMacroDecisions((prev) => ({ ...prev, [macroId]: decision }));
    props.onMacroApprovalChange?.(macroId, decision === "approved" ? "approved-by-creator" : "rejected-by-creator");
  }
  function handleSelectProfile(nextProfile: MuscleMemoryProfileId): void {
    setProfileId(nextProfile);
    props.onProfileChange?.(nextProfile);
  }

  return (
    <section
      aria-label="시맨틱 검색·위스퍼 코치·마감 트리아지 허브"
      className={`rounded-2xl border border-line bg-canvas p-4 text-fg ${props.className ?? ""}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-fg [text-wrap:balance] [word-break:keep-all]">
            초성 검색 · 위스퍼 코치 · 마감 트리아지
          </h2>
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            어려운 용어 없이 초성이나 고민 그대로 찾고, 필요한 순간에만 조용히 돕습니다.
          </p>
        </div>
        <span
          data-testid="ergonomics-non-medical-badge"
          data-biometric={String(ergonomicsReport.isBiometricOrMedical)}
          style={{ backgroundColor: OKLCH.forestSoftBg, color: OKLCH.forestText }}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium tabular-nums [word-break:keep-all]"
        >
          <HeartHandshake className="h-4 w-4 shrink-0" aria-hidden="true" />
          비의료 리듬 참고 · 부하 {ergonomicsReport.loadScore}/100
        </span>
      </header>

      <div className="mt-3 rounded-xl border border-line bg-card p-3">
        <label htmlFor={searchInputId} className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          초성·증상 ⌘K 빠른 찾기
        </label>
        <input
          id={searchInputId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="예: ㅅㅎ ㅊㅅ, 선이 자꾸 떨려요, stabilizer"
          className={`min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-xs text-fg placeholder:text-fg-3 ${FOCUS_RING}`}
        />
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="빠른 검색 예시">
          {QUICK_SEARCH_PRESETS.map((preset) => (
            <button key={preset} type="button" onClick={() => setQuery(preset)} className={query === preset ? BTN_ACTIVE : BTN_CHIP}>
              {preset}
            </button>
          ))}
        </div>
        <ul className="mt-2.5 space-y-1.5" data-testid="semantic-search-results">
          {searchResult.results.length === 0 ? (
            <li className="rounded-lg border border-line bg-canvas p-2.5 text-xs text-fg-2 [word-break:keep-all]">
              일치하는 기능이 없습니다. 초성(예: ㅁㅍㅅ)이나 겪고 있는 상황을 짧게 적어 보세요.
            </li>
          ) : (
            searchResult.results.map((item) => (
              <li key={item.commandId} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-3 py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-fg [word-break:keep-all]">{item.actionLabelKo}</span>
                    <span className="rounded bg-raised px-1.5 py-0.5 text-[10px] text-fg-2 tabular-nums">
                      {getResolvedDisplayChord(keymap, item.commandId) ?? item.shortcutHint}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-fg-2 [word-break:keep-all]">{item.whyItHelpsKo}</p>
                </div>
                <button type="button" onClick={() => handleRunCommand(item.commandId)} aria-label={`${item.actionLabelKo} 실행`} className={BTN_OUTLINE}>
                  실행
                </button>
              </li>
            ))
          )}
        </ul>
        {lastExecutedId !== null && (
          <p className="mt-2 text-[11px] text-fg-2" data-testid="last-executed-command">최근 실행 명령: {lastExecutedId}</p>
        )}
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-line bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              위스퍼 코치 · 다음 한 걸음
            </h3>
            <span className="text-[11px] text-fg-2 tabular-nums" data-testid="whisper-hint-count">
              최대 {whisperResult.maxHintsBudget}건 · 표시 {whisperResult.hints.length}건
            </span>
          </div>
          <div style={{ backgroundColor: OKLCH.linenCard }} className="mt-2 rounded-lg border border-line p-2.5 text-xs">
            <p className="font-semibold text-fg [word-break:keep-all]">
              다음 추천: {whisperResult.nextBestStep.actionLabelKo} (약 {whisperResult.nextBestStep.estimatedMinutes}분)
            </p>
            <p className="mt-0.5 text-[11px] text-fg-2 [word-break:keep-all]">{whisperResult.nextBestStep.headlineKo}</p>
          </div>
          <div className="mt-2 space-y-2" data-testid="whisper-hints-list">
            {whisperResult.hints.map((hint) => (
              <div
                key={hint.ruleId}
                data-testid={`whisper-hint-${hint.ruleId}`}
                style={{ backgroundColor: OKLCH.amberSoftBg }}
                className="flex items-start justify-between gap-2 rounded-lg border border-line p-2.5"
              >
                <div className="min-w-0">
                  <p style={{ color: OKLCH.amberText }} className="text-xs font-semibold [word-break:keep-all]">{hint.titleKo}</p>
                  <p className="mt-0.5 text-[11px] text-fg-2 [word-break:keep-all]">{hint.detailKo}</p>
                </div>
                <button type="button" onClick={() => handleDismissHint(hint.ruleId)} aria-label={`${hint.titleKo} 힌트 닫기`} className={BTN_CHIP}>
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              반복 작업 매크로 제안
            </h3>
            <span className="text-[11px] text-fg-2 [word-break:keep-all]">{macroReport.estimateBasisLabelKo}</span>
          </div>
          <div className="mt-2 space-y-2" data-testid="macro-proposals-list">
            {macroReport.proposals.map((proposal) => (
              <div
                key={proposal.macroId}
                data-testid={`macro-proposal-${proposal.macroId}`}
                data-approval-status={proposal.approvalStatus}
                className="rounded-lg border border-line bg-canvas p-2.5"
              >
                <p className="text-xs font-semibold text-fg [word-break:keep-all]">{proposal.titleKo}</p>
                <p className="mt-0.5 text-[11px] text-fg-2 tabular-nums [word-break:keep-all]">
                  {proposal.repeatCount}회 반복 감지 · 회당 약 {proposal.estimatedSavedSecPerRun}초 절감 ({proposal.estimateBasisLabelKo})
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {proposal.approvalStatus === "approved-by-creator" ? (
                    <span
                      style={{ backgroundColor: OKLCH.forestSoftBg, color: OKLCH.forestText }}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-xs font-semibold"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      승인 완료 · 1클릭 등록됨
                    </span>
                  ) : (
                    <button type="button" onClick={() => handleMacroDecision(proposal.macroId, "approved")} className={BTN_ACTIVE}>
                      승인 후 1클릭 등록
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        <details className="rounded-xl border border-line bg-card p-3 overscroll-contain">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg [word-break:keep-all]">
            <span className="flex items-center gap-1.5">
              <Keyboard className="h-4 w-4" aria-hidden="true" />
              익숙한 앱 단축키 미러 ({keymap.profileLabelKo})
            </span>
            <span className="text-[11px] text-fg-2 tabular-nums" data-testid="keymap-summary-badge">
              충돌 {keymap.conflictCountAfterResolution}건 · OS 차이 {keymap.osModifierDifferences.length}건
            </span>
          </summary>
          <div className="mt-2.5 space-y-2.5">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="단축키 프로필 선택">
              {profiles.map((p) => (
                <button key={p.profileId} type="button" onClick={() => handleSelectProfile(p.profileId)} className={profileId === p.profileId ? BTN_ACTIVE : BTN_OUTLINE}>
                  {p.labelKo}
                </button>
              ))}
              <button type="button" onClick={() => setTargetOs((prev) => (prev === "macos" ? "windows" : "macos"))} className={BTN_CHIP}>
                OS 전환: {targetOs === "macos" ? "macOS (Cmd)" : "Windows (Ctrl)"}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-3">
              {keymap.bindings.slice(0, 6).map((b) => (
                <div key={b.actionId} className="flex items-center justify-between rounded-lg border border-line bg-canvas px-2.5 py-1.5">
                  <span className="text-fg-2 [word-break:keep-all]">{b.labelKo}</span>
                  <kbd className="font-mono text-[11px] font-semibold text-fg">{b.displayChord}</kbd>
                </div>
              ))}
            </div>
          </div>
        </details>

        <details className="rounded-xl border border-line bg-card p-3 overscroll-contain">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg [word-break:keep-all]">
            <span className="flex items-center gap-1.5">
              <Clock className="h-4 w-4" aria-hidden="true" />
              마감 트리아지 · 독자 화면 명암 · 감독판 BOM
            </span>
            <span className="text-[11px] text-fg-2 tabular-nums" data-testid="triage-summary-badge">
              예산 {triagePlan.remainingMinutes}분 · 절감 {triagePlan.savedMinutesByShortcuts}분 · 명암 주의 {readerReport.failingScreenChecksCount}건
            </span>
          </summary>
          <div className="mt-2.5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={minutesInputId} className="text-xs font-medium text-fg">남은 마감 시간(분)</label>
              <input
                id={minutesInputId}
                type="number"
                min={5}
                max={480}
                value={remainingMinutes}
                onChange={(e) => setRemainingMinutes(Number(e.target.value))}
                className={`min-h-11 w-24 rounded-lg border border-line bg-canvas px-2.5 text-xs tabular-nums text-fg ${FOCUS_RING}`}
              />
              <span className="text-xs text-fg-2 [word-break:keep-all]" data-testid="triage-plan-summary">{triagePlan.summaryKo}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-line bg-canvas p-2.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  독자 3종 화면 & 스크롤 속도계
                </p>
                <p className="mt-1 text-[11px] text-fg-2 tabular-nums [word-break:keep-all]">
                  평균 {readerReport.averageScrollPxPerSec} px/s · 예상 읽기 {readerReport.totalEstimatedReadingSec}초 · 분당 감정 비트 {readerReport.emotionalBeatDensityPerMin}회
                </p>
                <ul className="mt-1.5 space-y-1 text-[11px]">
                  {readerReport.panels[0]?.screens.map((sc) => (
                    <li key={sc.screenProfile} className="flex items-center justify-between gap-2">
                      <span className="text-fg-2">{sc.screenLabelKo}</span>
                      <span
                        style={{ backgroundColor: sc.passes ? OKLCH.forestSoftBg : OKLCH.coralSoftBg, color: sc.passes ? OKLCH.forestText : OKLCH.coralText }}
                        className="rounded px-1.5 py-0.5 font-semibold tabular-nums"
                      >
                        {sc.wcagContrastRatio}:1 {sc.passes ? "통과" : "보강 필요"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-line bg-canvas p-2.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  인터랙티브 감독판 Rights BOM
                </p>
                <p className="mt-1 text-[11px] text-fg-2 tabular-nums [word-break:keep-all]">
                  라이선스 확인 {directorsCut.clearedAssetCount}/{directorsCut.totalAssetCount} · {directorsCut.exportAllowed ? "내보내기 가능" : "검증 전 차단"}
                </p>
                <p className="mt-1 text-[11px] text-fg-2 [word-break:keep-all]">
                  레이어 토글 {directorsCut.layerToggles.length}종 · 작가 코멘터리 핀 {directorsCut.commentaryPins.length}개
                </p>
              </div>
            </div>
          </div>
        </details>

        <details className="rounded-xl border border-line bg-card p-3 overscroll-contain">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg [word-break:keep-all]">
            <span className="flex items-center gap-1.5">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              웹소설 라이브 바인더 · 반복 소품 · 댓글 보호 요약
            </span>
            <span className="text-[11px] text-fg-2 tabular-nums" data-testid="binder-summary-badge">
              컷 {liveNovelReport.cutCount}개 · 변경 감지 {liveNovelReport.driftItems.length}건 · 소품 {propReport.recurringProps.length}종
            </span>
          </summary>
          <div className="mt-2.5 space-y-2.5">
            <div>
              <label htmlFor={novelInputId} className="mb-1 block text-xs font-medium text-fg">웹소설 원고 실시간 바인딩</label>
              <textarea
                id={novelInputId}
                rows={4}
                value={novelDraft}
                onChange={(e) => setNovelDraft(e.target.value)}
                className={`w-full rounded-lg border border-line bg-canvas p-2.5 text-xs text-fg ${FOCUS_RING}`}
              />
              <p className="mt-1 text-[11px] text-fg-2 tabular-nums" data-testid="novel-sync-drift-status">
                {liveNovelReport.hasSyncDrift ? `원고 변경 ${liveNovelReport.driftItems.length}건 감지됨 — 말풍선 재동기화 필요` : "원고와 컷 말풍선이 모두 동기화되어 있습니다."}
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div style={{ backgroundColor: OKLCH.tealSoftBg }} className="rounded-lg border border-line p-2.5 text-[11px]">
                <p style={{ color: OKLCH.tealText }} className="font-semibold">댓글 창작자 보호 요약</p>
                <p className="mt-1 text-fg-2 [word-break:keep-all]" data-testid="comment-digest-notice">{commentDigest.filteredNoiseNoticeKo}</p>
              </div>
              <div className="rounded-lg border border-line bg-canvas p-2.5 text-[11px]">
                <p className="flex items-center gap-1 font-semibold text-fg">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  비의료 작업 리듬 참고
                </p>
                <p className="mt-1 text-fg-2 [word-break:keep-all]">{ergonomicsReport.disclaimerKo}</p>
              </div>
            </div>
          </div>
        </details>
      </div>
    </section>
  );
}
