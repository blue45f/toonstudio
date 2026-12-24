/**
 * Track-12: 근육 기억 미러(Muscle-Memory Mirror), 마감 트리아지(Deadline Triage),
 * 및 독자 현실성 점검·감독판 Rights BOM 게이트 재노출.
 */

import { resolveJosa } from "@/shared/lib/resolve-josa";

export {
  buildInteractiveDirectorsCutPackage,
  evaluateReaderRealityAndScroll,
  oklchToRelativeLuminance,
  type DirectorsCutCommentaryPin,
  type DirectorsCutLayerToggle,
  type InteractiveDirectorsCutInput,
  type InteractiveDirectorsCutPackage,
  type OklchColor,
  type PanelRealityReport,
  type ReaderPacingVerdict,
  type ReaderPanelContrastInput,
  type ReaderRealityAndScrollReport,
  type ReaderScreenProfileId,
  type RightsBomAssetRecord,
  type RightsBomItemStatus,
  type ScreenContrastCheck,
} from "./reader-reality-and-directors-cut";

export type MuscleMemoryProfileId = "toonstudio-default" | "clip-studio" | "photoshop" | "procreate";
export type StudioOperatingSystem = "macos" | "windows";
export type CutTriageImportance = "hero" | "dialogue" | "transition";
export type SafeFinishShortcutId = "none-full-polish" | "flat-cell-shadow" | "simplified-bg-blur" | "monochrome-speed-tone";
export type DeadlineTriageStatus =
  | "comfortable"
  | "tight-with-shortcuts"
  | "critical-shortfall"
  | "invalid-budget";

export interface MuscleMemoryActionSpec {
  readonly actionId: string;
  readonly labelKo: string;
  readonly priority: number;
  readonly chords: Readonly<Record<MuscleMemoryProfileId, string>>;
  readonly fallbackChord: string;
}

export interface KeyConflictResolution {
  readonly originalChord: string;
  readonly winnerActionId: string;
  readonly reassignedActionId: string;
  readonly resolvedChord: string;
  readonly reasonKo: string;
}

export interface OsModifierDifference {
  readonly actionId: string;
  readonly labelKo: string;
  readonly macChord: string;
  readonly windowsChord: string;
  readonly noteKo: string;
}

export interface ResolvedKeymapBinding {
  readonly actionId: string;
  readonly labelKo: string;
  readonly canonicalChord: string;
  readonly displayChord: string;
  readonly sourceProfile: MuscleMemoryProfileId;
  readonly wasConflictReassigned: boolean;
}

export interface TouchGestureTranslation {
  readonly gestureId: string;
  readonly gestureKo: string;
  readonly actionLabelKo: string;
}

export interface MuscleMemoryKeymapExport {
  readonly profileId: MuscleMemoryProfileId;
  readonly profileLabelKo: string;
  readonly targetOs: StudioOperatingSystem;
  readonly bindings: readonly ResolvedKeymapBinding[];
  readonly gestures: readonly TouchGestureTranslation[];
  readonly conflictResolutions: readonly KeyConflictResolution[];
  readonly conflictCountAfterResolution: number;
  readonly osModifierDifferences: readonly OsModifierDifference[];
}

export interface TriageCutInput {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly importance: CutTriageImportance;
  readonly completionPct: number;
  readonly estimatedFullFinishMin: number;
  readonly hasDialogue: boolean;
  readonly balloonCount: number;
}

export interface TriageCutAction {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly importance: CutTriageImportance;
  readonly priorityRank: number;
  readonly remainingFullWorkMin: number;
  readonly desiredMinutes: number;
  readonly dialogueReservedMinutes: number;
  readonly allocatedMinutes: number;
  readonly unfundedMinutes: number;
  readonly shortcutId: SafeFinishShortcutId;
  readonly shortcutLabelKo: string;
  readonly guidanceKo: string;
  readonly dialogueLegibilityProtected: boolean;
}

export interface DeadlineTriagePlan {
  readonly status: DeadlineTriageStatus;
  readonly remainingMinutes: number;
  readonly totalRemainingFullWorkMin: number;
  readonly totalPlannedMinutes: number;
  readonly savedMinutesByShortcuts: number;
  readonly unfundedMinutes: number;
  readonly dialogueReserveMinutes: number;
  readonly heroCutCount: number;
  readonly dialogueProtectedCount: number;
  readonly summaryKo: string;
  readonly actions: readonly TriageCutAction[];
}

const DIALOGUE_RESERVE_PER_BALLOON_MIN = 2.0;

const PROFILE_LABELS_KO: Readonly<Record<MuscleMemoryProfileId, string>> = {
  "toonstudio-default": "툰스튜디오 기본",
  "clip-studio": "클립 스튜디오 스타일",
  photoshop: "포토샵 스타일",
  procreate: "프로크리에이트 스타일",
};

/** P2-16: 크로스-모듈 단축키 충돌 0건을 보장하도록 검색·줌·바인더·보정 명령을 단일 진실 소스로 통합한다. */
const MUSCLE_MEMORY_ACTIONS: readonly MuscleMemoryActionSpec[] = [
  { actionId: "studio.history.undo", labelKo: "실행 취소", priority: 100, chords: { "toonstudio-default": "Mod+Z", "clip-studio": "Mod+Z", photoshop: "Mod+Z", procreate: "Mod+Z" }, fallbackChord: "Mod+Alt+Z" },
  { actionId: "studio.command.semantic-search", labelKo: "초성·증상 ⌘K 검색", priority: 99, chords: { "toonstudio-default": "Mod+K", "clip-studio": "Mod+K", photoshop: "Mod+K", procreate: "Mod+K" }, fallbackChord: "Mod+Shift+K" },
  { actionId: "studio.history.redo", labelKo: "다시 실행", priority: 98, chords: { "toonstudio-default": "Mod+Shift+Z", "clip-studio": "Mod+Y", photoshop: "Mod+Shift+Z", procreate: "Mod+Shift+Z" }, fallbackChord: "Mod+Shift+Y" },
  { actionId: "studio.tool.pen", labelKo: "펜 브러시", priority: 95, chords: { "toonstudio-default": "B", "clip-studio": "P", photoshop: "B", procreate: "B" }, fallbackChord: "Shift+B" },
  { actionId: "studio.tool.eraser", labelKo: "지우개", priority: 94, chords: { "toonstudio-default": "E", "clip-studio": "E", photoshop: "E", procreate: "E" }, fallbackChord: "Shift+E" },
  { actionId: "studio.tool.fill", labelKo: "선화 채색 통", priority: 90, chords: { "toonstudio-default": "G", "clip-studio": "G", photoshop: "G", procreate: "Shift+G" }, fallbackChord: "Alt+G" },
  { actionId: "studio.tool.eyedropper", labelKo: "스포이드", priority: 89, chords: { "toonstudio-default": "I", "clip-studio": "Alt+Click", photoshop: "I", procreate: "I" }, fallbackChord: "Alt+I" },
  { actionId: "studio.transform.free", labelKo: "자유 변형", priority: 86, chords: { "toonstudio-default": "Mod+T", "clip-studio": "Mod+T", photoshop: "Mod+T", procreate: "S" }, fallbackChord: "Mod+Alt+T" },
  { actionId: "studio.layer.new", labelKo: "새 레이어", priority: 84, chords: { "toonstudio-default": "Mod+Shift+N", "clip-studio": "Mod+Shift+N", photoshop: "Mod+Shift+N", procreate: "Mod+L" }, fallbackChord: "Mod+Alt+L" },
  { actionId: "studio.brush.stabilizer", labelKo: "손떨림 보정", priority: 82, chords: { "toonstudio-default": "Shift+S", "clip-studio": "Shift+S", photoshop: "Shift+S", procreate: "Shift+S" }, fallbackChord: "Alt+S" },
  { actionId: "studio.tone.screentone-quick", labelKo: "스크린톤 빠르게 얹기", priority: 81, chords: { "toonstudio-default": "Mod+Shift+T", "clip-studio": "Mod+Shift+T", photoshop: "Mod+Shift+T", procreate: "Mod+Shift+T" }, fallbackChord: "Mod+Alt+Shift+T" },
  { actionId: "studio.novel.live-binder-sync", labelKo: "웹소설 원고 컷 연결", priority: 81, chords: { "toonstudio-default": "Mod+Alt+N", "clip-studio": "Mod+Alt+N", photoshop: "Mod+Alt+N", procreate: "Mod+Alt+N" }, fallbackChord: "Mod+Shift+Alt+N" },
  { actionId: "studio.view.flip-horizontal", labelKo: "좌우 반전 확인", priority: 80, chords: { "toonstudio-default": "H", "clip-studio": "Shift+H", photoshop: "R", procreate: "H" }, fallbackChord: "Alt+H" },
  { actionId: "studio.view.zoom-fit", labelKo: "화면 맞춤", priority: 78, chords: { "toonstudio-default": "Mod+0", "clip-studio": "Mod+0", photoshop: "Mod+0", procreate: "Mod+0" }, fallbackChord: "Mod+Alt+0" },
  { actionId: "studio.view.zoom-100", labelKo: "100% 보기", priority: 77, chords: { "toonstudio-default": "Mod+1", "clip-studio": "Mod+1", photoshop: "Mod+1", procreate: "Mod+1" }, fallbackChord: "Mod+Alt+1" },
  { actionId: "studio.view.zoom-200", labelKo: "200% 펜선 보기", priority: 76, chords: { "toonstudio-default": "Mod+2", "clip-studio": "Mod+2", photoshop: "Mod+2", procreate: "Mod+2" }, fallbackChord: "Mod+Alt+2" },
];

const PROFILE_GESTURES: Readonly<Record<MuscleMemoryProfileId, readonly TouchGestureTranslation[]>> = {
  "toonstudio-default": [
    { gestureId: "two-finger-tap", gestureKo: "두 손가락 탭", actionLabelKo: "실행 취소" },
    { gestureId: "three-finger-tap", gestureKo: "세 손가락 탭", actionLabelKo: "다시 실행" },
    { gestureId: "pinch", gestureKo: "두 손가락 핀치", actionLabelKo: "확대·축소 및 회전" },
  ],
  "clip-studio": [
    { gestureId: "two-finger-tap", gestureKo: "두 손가락 탭", actionLabelKo: "실행 취소" },
    { gestureId: "three-finger-tap", gestureKo: "세 손가락 탭", actionLabelKo: "다시 실행" },
    { gestureId: "long-press", gestureKo: "손가락 길게 누르기", actionLabelKo: "스포이드 색 추출" },
  ],
  photoshop: [
    { gestureId: "two-finger-tap", gestureKo: "두 손가락 탭", actionLabelKo: "실행 취소" },
    { gestureId: "space-drag", gestureKo: "스페이스 + 드래그", actionLabelKo: "캔버스 손바닥 이동" },
    { gestureId: "alt-drag", gestureKo: "보조키 + 드래그", actionLabelKo: "브러시 크기 조절" },
  ],
  procreate: [
    { gestureId: "two-finger-tap", gestureKo: "두 손가락 탭", actionLabelKo: "실행 취소" },
    { gestureId: "three-finger-scrub", gestureKo: "세 손가락 문지르기", actionLabelKo: "현재 레이어 비우기" },
    { gestureId: "quick-pinch", gestureKo: "빠른 핀치", actionLabelKo: "화면에 딱 맞추기" },
  ],
};

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/**
 * P2-14: 단축키 정규화.
 * - 알 수 없는 보조키(예: Control+Z, Super+Z)는 "" 반환(조용히 버리지 않음)
 * - 다문자 키 대소문자 통일(Mod+f1 === Mod+F1, Alt+click === Alt+Click)
 * - 끝 '+' 키(Ctrl++, +) 보존
 */
export function normalizeChord(chord: string): string {
  if (typeof chord !== "string") return "";
  const trimmed = chord.trim();
  if (trimmed.length === 0) return "";
  if (trimmed === "+") return "+";

  let keyToken: string;
  let rawMods: string[];

  if (trimmed.endsWith("++")) {
    keyToken = "+";
    const prefix = trimmed.slice(0, -2);
    rawMods = prefix.length > 0 ? prefix.split("+").map((p) => p.trim()) : [];
  } else {
    const parts = trimmed.split("+").map((p) => p.trim());
    if (parts.some((p) => p.length === 0)) return "";
    keyToken = parts[parts.length - 1];
    rawMods = parts.slice(0, -1);
  }

  const mods = new Set<string>();
  for (const mod of rawMods) {
    const lower = mod.toLowerCase();
    if (lower === "mod" || lower === "cmd" || lower === "ctrl") mods.add("Mod");
    else if (lower === "shift") mods.add("Shift");
    else if (lower === "alt" || lower === "option") mods.add("Alt");
    else return "";
  }

  const canonicalKey =
    keyToken.length === 1
      ? keyToken.toUpperCase()
      : /^f([1-9]|1[0-9]|2[0-4])$/iu.test(keyToken)
        ? keyToken.toUpperCase()
        : `${keyToken[0].toUpperCase()}${keyToken.slice(1).toLowerCase()}`;

  const ordered: string[] = [];
  if (mods.has("Mod")) ordered.push("Mod");
  if (mods.has("Shift")) ordered.push("Shift");
  if (mods.has("Alt")) ordered.push("Alt");
  ordered.push(canonicalKey);
  return ordered.join("+");
}

function formatChordForOs(canonicalChord: string, os: StudioOperatingSystem): string {
  if (canonicalChord === "+") return "+";
  const hasTrailingPlus = canonicalChord.endsWith("++");
  const base = hasTrailingPlus ? canonicalChord.slice(0, -2) : canonicalChord;
  const tokens = base.split("+").map((t) =>
    t === "Mod" ? (os === "macos" ? "Cmd" : "Ctrl") : t === "Alt" ? (os === "macos" ? "Option" : "Alt") : t,
  );
  return hasTrailingPlus ? `${tokens.join("+")}++` : tokens.join("+");
}

export function listMuscleMemoryProfiles(): readonly { readonly profileId: MuscleMemoryProfileId; readonly labelKo: string }[] {
  return (Object.keys(PROFILE_LABELS_KO) as MuscleMemoryProfileId[]).map((profileId) => ({
    profileId,
    labelKo: PROFILE_LABELS_KO[profileId],
  }));
}

export function getResolvedDisplayChord(keymap: MuscleMemoryKeymapExport, actionId: string): string | null {
  const found = keymap.bindings.find((b) => b.actionId === actionId);
  return found ? found.displayChord : null;
}

/** 타 앱 단축키/제스처 프로필 변환 및 키 충돌 0건 결정론적 해소. */
export function buildMuscleMemoryKeymap(options: {
  readonly profileId: MuscleMemoryProfileId | string;
  readonly targetOs?: StudioOperatingSystem;
  readonly customBindings?: Readonly<Record<string, string>>;
}): MuscleMemoryKeymapExport {
  const safeProfileId: MuscleMemoryProfileId =
    typeof options.profileId === "string" && Object.prototype.hasOwnProperty.call(PROFILE_LABELS_KO, options.profileId)
      ? (options.profileId as MuscleMemoryProfileId)
      : "toonstudio-default";
  const targetOs = options.targetOs ?? "macos";
  const customBindings = options.customBindings ?? {};
  const sortedActions = [...MUSCLE_MEMORY_ACTIONS].sort((a, b) =>
    b.priority !== a.priority ? b.priority - a.priority : a.actionId.localeCompare(b.actionId),
  );

  const usedChords = new Map<string, string>();
  const conflictResolutions: KeyConflictResolution[] = [];
  const bindings: ResolvedKeymapBinding[] = [];

  for (const spec of sortedActions) {
    const rawCustom = Object.prototype.hasOwnProperty.call(customBindings, spec.actionId) ? customBindings[spec.actionId] : undefined;
    const normalizedCustom = typeof rawCustom === "string" ? normalizeChord(rawCustom) : "";
    const requested = normalizedCustom.length > 0 ? normalizedCustom : normalizeChord(spec.chords[safeProfileId]);
    let assigned = requested;
    let wasConflictReassigned = false;

    const existingWinner = usedChords.get(assigned);
    if (existingWinner !== undefined) {
      wasConflictReassigned = true;
      const fallbackKey = spec.fallbackChord.endsWith("++") ? "+" : (spec.fallbackChord.split("+").pop() ?? "X");
      const candidates = [
        normalizeChord(spec.fallbackChord),
        normalizeChord(`Mod+Alt+${fallbackKey}`),
        normalizeChord(`Shift+Alt+${spec.actionId.slice(-1).toUpperCase()}`),
      ].filter((c) => c.length > 0);
      let resolved = candidates[0] ?? "Mod+Shift+Alt+F1";
      let suffixIndex = 1;
      while (usedChords.has(resolved)) {
        resolved = candidates[suffixIndex] ?? normalizeChord(`Mod+Shift+Alt+F${suffixIndex}`);
        suffixIndex += 1;
      }
      conflictResolutions.push({
        originalChord: formatChordForOs(requested, targetOs),
        winnerActionId: existingWinner,
        reassignedActionId: spec.actionId,
        resolvedChord: formatChordForOs(resolved, targetOs),
        reasonKo: resolveJosa(`우선순위가 높은 작업과 키가 겹쳐 ${formatChordForOs(resolved, targetOs)}(으)로 안전하게 분리했습니다.`),
      });
      assigned = resolved;
    }

    usedChords.set(assigned, spec.actionId);
    bindings.push({
      actionId: spec.actionId,
      labelKo: spec.labelKo,
      canonicalChord: assigned,
      displayChord: formatChordForOs(assigned, targetOs),
      sourceProfile: safeProfileId,
      wasConflictReassigned,
    });
  }

  const osModifierDifferences: OsModifierDifference[] = bindings
    .filter((b) => b.canonicalChord.includes("Mod+") || b.canonicalChord.includes("Alt+"))
    .map((b) => ({
      actionId: b.actionId,
      labelKo: b.labelKo,
      macChord: formatChordForOs(b.canonicalChord, "macos"),
      windowsChord: formatChordForOs(b.canonicalChord, "windows"),
      noteKo: b.canonicalChord.includes("Mod+")
        ? "macOS는 Cmd, Windows는 Ctrl 보조키를 사용합니다."
        : "macOS는 Option, Windows는 Alt 보조키를 사용합니다.",
    }));

  return {
    profileId: safeProfileId,
    profileLabelKo: PROFILE_LABELS_KO[safeProfileId],
    targetOs,
    bindings,
    gestures: PROFILE_GESTURES[safeProfileId],
    conflictResolutions,
    conflictCountAfterResolution: bindings.length - new Set(bindings.map((b) => b.canonicalChord)).size,
    osModifierDifferences,
  };
}

function importanceRank(importance: CutTriageImportance): number {
  return importance === "hero" ? 3 : importance === "dialogue" ? 2 : 1;
}

/**
 * 마감 트리아지 계획 생성(P1-2 & P1-3 & P2-17: balloonCount 기반 대사 예치,
 * 단축 절감분과 미배정 부족분 분리, 부족 시 critical-shortfall 정직 보고).
 */
export function buildDeadlineTriagePlan(input: {
  readonly remainingMinutes: number;
  readonly cuts: readonly TriageCutInput[];
}): DeadlineTriagePlan {
  if (!Number.isFinite(input.remainingMinutes) || input.remainingMinutes <= 0) {
    return {
      status: "invalid-budget",
      remainingMinutes: 0,
      totalRemainingFullWorkMin: 0,
      totalPlannedMinutes: 0,
      savedMinutesByShortcuts: 0,
      unfundedMinutes: 0,
      dialogueReserveMinutes: 0,
      heroCutCount: 0,
      dialogueProtectedCount: 0,
      summaryKo: "남은 마감 시간은 0보다 큰 유한한 분(min) 단위로 입력해야 계획을 세울 수 있습니다.",
      actions: [],
    };
  }

  const remainingMinutes = clampFinite(input.remainingMinutes, 1, 10_080, 60);
  const sorted = input.cuts
    .map((cut, idx) => {
      const safeCutNumber = Number.isFinite(cut.cutNumber) ? Math.max(1, Math.floor(cut.cutNumber)) : idx + 1;
      const completionPct = clampFinite(cut.completionPct, 0, 100, 0);
      const fullMin = clampFinite(cut.estimatedFullFinishMin, 0.5, 600, 10);
      const safeBalloons = Number.isFinite(cut.balloonCount) ? Math.max(0, Math.floor(cut.balloonCount)) : 0;
      const remainingWork = Math.round(fullMin * (1 - completionPct / 100) * 10) / 10;
      return { ...cut, cutNumber: safeCutNumber, completionPct, estimatedFullFinishMin: fullMin, balloonCount: safeBalloons, remainingWork };
    })
    .sort((a, b) => {
      const diff = importanceRank(b.importance) - importanceRank(a.importance);
      if (diff !== 0) return diff;
      if (a.hasDialogue !== b.hasDialogue) return a.hasDialogue ? -1 : 1;
      return a.cutNumber - b.cutNumber;
    });

  const totalRemainingFullWorkMin = Math.round(sorted.reduce((sum, c) => sum + c.remainingWork, 0) * 10) / 10;
  const needsShortcuts = totalRemainingFullWorkMin > remainingMinutes;

  const staged = sorted.map((cut) => {
    let shortcutId: SafeFinishShortcutId = "none-full-polish";
    let shortcutLabelKo = "정석 풀 채색 마감";
    let factor = 1.0;
    let guidanceKo = "핵심 컷 품질을 유지하며 선화·명암·하이라이트를 정석대로 마감합니다.";

    if (needsShortcuts) {
      if (cut.importance === "transition") {
        shortcutId = cut.hasDialogue ? "simplified-bg-blur" : "monochrome-speed-tone";
        shortcutLabelKo = shortcutId === "monochrome-speed-tone" ? "단색 속도톤 마무리" : "배경 단순화·블러 처리";
        factor = shortcutId === "monochrome-speed-tone" ? 0.45 : 0.55;
        guidanceKo =
          shortcutId === "monochrome-speed-tone"
            ? "전환 컷은 단색 속도톤으로 호흡만 살려 핵심 컷에 시간을 양보합니다."
            : "배경을 단순 블러로 정리하고 말풍선 가독성만 선명하게 지킵니다.";
      } else if (cut.importance === "dialogue" && totalRemainingFullWorkMin > remainingMinutes * 1.25) {
        shortcutId = "flat-cell-shadow";
        shortcutLabelKo = "단순 셀 명암 마감";
        factor = 0.65;
        guidanceKo = "얼굴 표정과 대사 읽힘을 최우선으로 두고 배경 음영을 단순 셀 톤으로 마칩니다.";
      } else if (cut.importance === "hero") {
        guidanceKo = "에피소드 인상을 결정짓는 핵심 컷이므로 풀 퀄리티 마감을 우선 배정합니다.";
      }
    }

    const desiredMin = Math.round(cut.remainingWork * factor * 10) / 10;
    const shortcutSavedMin = Math.max(0, Math.round((cut.remainingWork - desiredMin) * 10) / 10);
    return { cut, shortcutId, shortcutLabelKo, guidanceKo, desiredMin, shortcutSavedMin };
  });

  let remainingBudget = remainingMinutes;
  const reservedByIdx = new Array<number>(staged.length).fill(0);
  let totalDialogueReserve = 0;

  for (let i = 0; i < staged.length; i += 1) {
    const item = staged[i];
    if (!item.cut.hasDialogue || item.desiredMin <= 0) continue;
    const targetReserve = Math.min(item.desiredMin, item.cut.remainingWork, DIALOGUE_RESERVE_PER_BALLOON_MIN * Math.max(1, item.cut.balloonCount));
    const granted = Math.round(Math.min(remainingBudget, targetReserve) * 10) / 10;
    reservedByIdx[i] = granted;
    remainingBudget = Math.max(0, Math.round((remainingBudget - granted) * 10) / 10);
    totalDialogueReserve += granted;
  }

  let savedMinutesByShortcuts = 0;
  let unfundedMinutes = 0;

  const actions: TriageCutAction[] = staged.map((item, idx) => {
    const reserved = reservedByIdx[idx];
    const remainingNeed = Math.max(0, Math.round((item.desiredMin - reserved) * 10) / 10);
    const extraGranted = Math.round(Math.min(remainingBudget, remainingNeed) * 10) / 10;
    remainingBudget = Math.max(0, Math.round((remainingBudget - extraGranted) * 10) / 10);

    const allocatedMinutes = Math.round((reserved + extraGranted) * 10) / 10;
    const cutUnfunded = Math.max(0, Math.round((item.desiredMin - allocatedMinutes) * 10) / 10);
    savedMinutesByShortcuts += item.shortcutSavedMin;
    unfundedMinutes += cutUnfunded;

    return {
      cutId: item.cut.cutId,
      cutNumber: item.cut.cutNumber,
      importance: item.cut.importance,
      priorityRank: idx + 1,
      remainingFullWorkMin: item.cut.remainingWork,
      desiredMinutes: item.desiredMin,
      dialogueReservedMinutes: reserved,
      allocatedMinutes,
      unfundedMinutes: cutUnfunded,
      shortcutId: item.shortcutId,
      shortcutLabelKo: item.shortcutLabelKo,
      guidanceKo: item.guidanceKo,
      dialogueLegibilityProtected: item.cut.hasDialogue && allocatedMinutes + 0.1 >= item.desiredMin,
    };
  });

  const totalPlannedMinutes = Math.round(actions.reduce((sum, a) => sum + a.allocatedMinutes, 0) * 10) / 10;
  savedMinutesByShortcuts = Math.round(savedMinutesByShortcuts * 10) / 10;
  unfundedMinutes = Math.round(unfundedMinutes * 10) / 10;
  const dialogueReserveMinutes = Math.round(totalDialogueReserve * 10) / 10;
  const heroCutCount = actions.filter((a) => a.importance === "hero").length;
  const dialogueProtectedCount = actions.filter((a) => a.dialogueLegibilityProtected).length;

  let status: DeadlineTriageStatus = "comfortable";
  let summaryKo = `남은 ${remainingMinutes}분 안에 모든 컷(${totalRemainingFullWorkMin}분)을 정석대로 마칠 수 있습니다.`;

  if (unfundedMinutes > 0.1) {
    status = "critical-shortfall";
    summaryKo = `시간 부족 경고: 단축법으로 ${savedMinutesByShortcuts}분을 줄여도 ${unfundedMinutes}분 분량이 미배정입니다. 컷 조정이나 마감 협의가 필요합니다.`;
  } else if (needsShortcuts) {
    status = "tight-with-shortcuts";
    summaryKo = `안전 마감 단축법으로 ${savedMinutesByShortcuts}분을 줄여 남은 ${remainingMinutes}분 예산에 맞춰 배정했습니다.`;
  }

  return {
    status,
    remainingMinutes,
    totalRemainingFullWorkMin,
    totalPlannedMinutes,
    savedMinutesByShortcuts,
    unfundedMinutes,
    dialogueReserveMinutes,
    heroCutCount,
    dialogueProtectedCount,
    summaryKo,
    actions,
  };
}
