/**
 * Track-12: 근육 기억 미러(Muscle-Memory Mirror), 마감 트리아지(Deadline Triage),
 * 독자 기기 현실성 점검(OLED/야외/보급형 LCD)·스크롤 속도계 & 인터랙티브 감독판 패키징.
 */

export type MuscleMemoryProfileId = "toonstudio-default" | "clip-studio" | "photoshop" | "procreate";
export type StudioOperatingSystem = "macos" | "windows";
export type CutTriageImportance = "hero" | "dialogue" | "transition";
export type SafeFinishShortcutId = "none-full-polish" | "flat-cell-shadow" | "simplified-bg-blur" | "monochrome-speed-tone";
export type DeadlineTriageStatus = "comfortable" | "tight-with-shortcuts" | "critical-hero-focus" | "invalid-budget";
export type ReaderScreenProfileId = "oled-dark" | "sunlight-mobile" | "budget-lcd";
export type RightsBomItemStatus = "cleared" | "unverified" | "blocked";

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
  readonly allocatedMinutes: number;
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
  readonly heroCutCount: number;
  readonly dialogueProtectedCount: number;
  readonly summaryKo: string;
  readonly actions: readonly TriageCutAction[];
}

export interface OklchColor {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

export interface ReaderPanelContrastInput {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly foreground: OklchColor;
  readonly background: OklchColor;
  readonly hasTextOverlay: boolean;
  readonly heightPx: number;
  readonly syllableCount: number;
  readonly emotionalBeatWeight: number;
}

export interface ScreenContrastCheck {
  readonly screenProfile: ReaderScreenProfileId;
  readonly screenLabelKo: string;
  readonly wcagContrastRatio: number;
  readonly oklchLightnessDelta: number;
  readonly requiredMinRatio: number;
  readonly passes: boolean;
  readonly fixHintKo: string | null;
}

export interface PanelRealityReport {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly screens: readonly ScreenContrastCheck[];
  readonly allScreensPass: boolean;
  readonly readingSec: number;
  readonly estimatedScrollPxPerSec: number;
}

export interface ReaderRealityAndScrollReport {
  readonly panels: readonly PanelRealityReport[];
  readonly failingScreenChecksCount: number;
  readonly averageScrollPxPerSec: number;
  readonly totalEstimatedReadingSec: number;
  readonly emotionalBeatDensityPerMin: number;
  readonly pacingVerdict: "too-dense" | "balanced" | "too-sparse";
  readonly pacingSummaryKo: string;
}

export interface RightsBomAssetRecord {
  readonly assetId: string;
  readonly assetNameKo: string;
  readonly assetKind: "font" | "brush" | "3d-prop" | "tone-pack";
  readonly licenseStatus: RightsBomItemStatus;
}

export interface DirectorsCutLayerToggle {
  readonly layerId: string;
  readonly labelKo: string;
  readonly defaultVisible: boolean;
}

export interface DirectorsCutCommentaryPin {
  readonly pinId: string;
  readonly cutId: string;
  readonly xNorm: number;
  readonly yNorm: number;
  readonly noteKo: string;
}

export interface InteractiveDirectorsCutInput {
  readonly episodeId: string;
  readonly episodeTitleKo: string;
  readonly layerToggles: readonly DirectorsCutLayerToggle[];
  readonly commentaryPins: readonly DirectorsCutCommentaryPin[];
  readonly rightsBomItems: readonly RightsBomAssetRecord[];
}

export interface InteractiveDirectorsCutPackage {
  readonly episodeId: string;
  readonly episodeTitleKo: string;
  readonly requiresRightsBomCheck: true;
  readonly exportAllowed: boolean;
  readonly clearedAssetCount: number;
  readonly totalAssetCount: number;
  readonly blockingReasonsKo: readonly string[];
  readonly layerToggles: readonly DirectorsCutLayerToggle[];
  readonly commentaryPins: readonly DirectorsCutCommentaryPin[];
}

const PROFILE_LABELS_KO: Readonly<Record<MuscleMemoryProfileId, string>> = {
  "toonstudio-default": "툰스튜디오 기본",
  "clip-studio": "클립 스튜디오 스타일",
  photoshop: "포토샵 스타일",
  procreate: "프로크리에이트 스타일",
};

const MUSCLE_MEMORY_ACTIONS: readonly MuscleMemoryActionSpec[] = [
  { actionId: "studio.history.undo", labelKo: "실행 취소", priority: 100, chords: { "toonstudio-default": "Mod+Z", "clip-studio": "Mod+Z", photoshop: "Mod+Z", procreate: "Mod+Z" }, fallbackChord: "Mod+Alt+Z" },
  { actionId: "studio.command.semantic-search", labelKo: "초성·증상 ⌘K 검색", priority: 99, chords: { "toonstudio-default": "Mod+K", "clip-studio": "Mod+K", photoshop: "Mod+K", procreate: "Mod+K" }, fallbackChord: "Mod+Shift+K" },
  { actionId: "studio.history.redo", labelKo: "다시 실행", priority: 98, chords: { "toonstudio-default": "Mod+Shift+Z", "clip-studio": "Mod+Y", photoshop: "Mod+Shift+Z", procreate: "Mod+Shift+Z" }, fallbackChord: "Mod+Shift+Y" },
  { actionId: "studio.tool.pen", labelKo: "펜 브러시", priority: 95, chords: { "toonstudio-default": "B", "clip-studio": "P", photoshop: "B", procreate: "B" }, fallbackChord: "Shift+B" },
  { actionId: "studio.tool.eraser", labelKo: "지우개", priority: 94, chords: { "toonstudio-default": "E", "clip-studio": "E", photoshop: "E", procreate: "E" }, fallbackChord: "Shift+E" },
  { actionId: "studio.tool.fill", labelKo: "선화 채색 통", priority: 90, chords: { "toonstudio-default": "G", "clip-studio": "G", photoshop: "G", procreate: "Shift+G" }, fallbackChord: "Alt+G" },
  { actionId: "studio.tool.eyedropper", labelKo: "스포이드", priority: 89, chords: { "toonstudio-default": "I", "clip-studio": "Alt+Click", photoshop: "I", procreate: "I" }, fallbackChord: "Alt+I" },
  { actionId: "studio.transform.free", labelKo: "자유 변형", priority: 86, chords: { "toonstudio-default": "Mod+T", "clip-studio": "Mod+T", photoshop: "Mod+T", procreate: "S" }, fallbackChord: "Mod+Alt+T" },
  { actionId: "studio.layer.new", labelKo: "새 레이어", priority: 84, chords: { "toonstudio-default": "Mod+Shift+N", "clip-studio": "Mod+Shift+N", photoshop: "Mod+Shift+N", procreate: "Mod+L" }, fallbackChord: "Mod+Alt+N" },
  { actionId: "studio.view.flip-horizontal", labelKo: "좌우 반전 확인", priority: 80, chords: { "toonstudio-default": "H", "clip-studio": "Shift+H", photoshop: "R", procreate: "H" }, fallbackChord: "Alt+H" },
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

function normalizeChord(chord: string): string {
  const parts = chord.split("+").map((p) => p.trim()).filter((p) => p.length > 0);
  if (parts.length === 0) return "";
  const key = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1).map((m) => m.toLowerCase()));
  const ordered: string[] = [];
  if (mods.has("mod") || mods.has("cmd") || mods.has("ctrl")) ordered.push("Mod");
  if (mods.has("shift")) ordered.push("Shift");
  if (mods.has("alt") || mods.has("option")) ordered.push("Alt");
  ordered.push(key.length === 1 ? key.toUpperCase() : key);
  return ordered.join("+");
}

function formatChordForOs(canonicalChord: string, os: StudioOperatingSystem): string {
  return canonicalChord
    .split("+")
    .map((t) => (t === "Mod" ? (os === "macos" ? "Cmd" : "Ctrl") : t === "Alt" ? (os === "macos" ? "Option" : "Alt") : t))
    .join("+");
}

export function listMuscleMemoryProfiles(): readonly { readonly profileId: MuscleMemoryProfileId; readonly labelKo: string }[] {
  return (Object.keys(PROFILE_LABELS_KO) as MuscleMemoryProfileId[]).map((profileId) => ({
    profileId,
    labelKo: PROFILE_LABELS_KO[profileId],
  }));
}

/** 타 앱 단축키/제스처 프로필 변환 및 키 충돌 0건 결정론적 해소. */
export function buildMuscleMemoryKeymap(options: {
  readonly profileId: MuscleMemoryProfileId;
  readonly targetOs?: StudioOperatingSystem;
  readonly customBindings?: Readonly<Record<string, string>>;
}): MuscleMemoryKeymapExport {
  const { profileId } = options;
  const targetOs = options.targetOs ?? "macos";
  const customBindings = options.customBindings ?? {};
  const sortedActions = [...MUSCLE_MEMORY_ACTIONS].sort((a, b) =>
    b.priority !== a.priority ? b.priority - a.priority : a.actionId.localeCompare(b.actionId),
  );

  const usedChords = new Map<string, string>();
  const conflictResolutions: KeyConflictResolution[] = [];
  const bindings: ResolvedKeymapBinding[] = [];

  for (const spec of sortedActions) {
    const rawCustom = Object.prototype.hasOwnProperty.call(customBindings, spec.actionId)
      ? customBindings[spec.actionId]
      : undefined;
    const requested = normalizeChord(
      typeof rawCustom === "string" && rawCustom.trim().length > 0 ? rawCustom : spec.chords[profileId],
    );
    let assigned = requested;
    let wasConflictReassigned = false;

    const existingWinner = usedChords.get(assigned);
    if (existingWinner !== undefined) {
      wasConflictReassigned = true;
      const candidates = [
        normalizeChord(spec.fallbackChord),
        normalizeChord(`Mod+Alt+${spec.fallbackChord.split("+").pop() ?? "X"}`),
        normalizeChord(`Shift+Alt+${spec.actionId.slice(-1).toUpperCase()}`),
      ];
      let resolved = candidates[0];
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
        reasonKo: `우선순위가 높은 작업과 키가 겹쳐 ${formatChordForOs(resolved, targetOs)}로 안전하게 분리했습니다.`,
      });
      assigned = resolved;
    }

    usedChords.set(assigned, spec.actionId);
    bindings.push({
      actionId: spec.actionId,
      labelKo: spec.labelKo,
      canonicalChord: assigned,
      displayChord: formatChordForOs(assigned, targetOs),
      sourceProfile: profileId,
      wasConflictReassigned,
    });
  }

  const osModifierDifferences: OsModifierDifference[] = bindings
    .filter((b) => b.canonicalChord.includes("Mod") || b.canonicalChord.includes("Alt"))
    .map((b) => ({
      actionId: b.actionId,
      labelKo: b.labelKo,
      macChord: formatChordForOs(b.canonicalChord, "macos"),
      windowsChord: formatChordForOs(b.canonicalChord, "windows"),
      noteKo: b.canonicalChord.includes("Mod")
        ? "macOS는 Cmd, Windows는 Ctrl 보조키를 사용합니다."
        : "macOS는 Option, Windows는 Alt 보조키를 사용합니다.",
    }));

  return {
    profileId,
    profileLabelKo: PROFILE_LABELS_KO[profileId],
    targetOs,
    bindings,
    gestures: PROFILE_GESTURES[profileId],
    conflictResolutions,
    conflictCountAfterResolution: bindings.length - new Set(bindings.map((b) => b.canonicalChord)).size,
    osModifierDifferences,
  };
}

function importanceRank(importance: CutTriageImportance): number {
  return importance === "hero" ? 3 : importance === "dialogue" ? 2 : 1;
}

/** 마감 트리아지 계획 생성(핵심 컷·대사 가독성 우선 보호, 잘못된 예산은 fail-closed 차단). */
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
      heroCutCount: 0,
      dialogueProtectedCount: 0,
      summaryKo: "남은 마감 시간은 0보다 큰 유한한 분(min) 단위로 입력해야 계획을 세울 수 있습니다.",
      actions: [],
    };
  }

  const remainingMinutes = clampFinite(input.remainingMinutes, 1, 10_080, 60);
  const sorted = input.cuts
    .map((cut) => {
      const completionPct = clampFinite(cut.completionPct, 0, 100, 0);
      const fullMin = clampFinite(cut.estimatedFullFinishMin, 0.5, 600, 10);
      return { ...cut, completionPct, estimatedFullFinishMin: fullMin, remainingWork: Math.round(fullMin * (1 - completionPct / 100) * 10) / 10 };
    })
    .sort((a, b) => {
      const diff = importanceRank(b.importance) - importanceRank(a.importance);
      if (diff !== 0) return diff;
      if (a.hasDialogue !== b.hasDialogue) return a.hasDialogue ? -1 : 1;
      return a.cutNumber - b.cutNumber;
    });

  const totalRemainingFullWorkMin = Math.round(sorted.reduce((sum, c) => sum + c.remainingWork, 0) * 10) / 10;
  const needsShortcuts = totalRemainingFullWorkMin > remainingMinutes;
  let remainingBudget = remainingMinutes;
  let savedMinutes = 0;

  const actions: TriageCutAction[] = sorted.map((cut, idx) => {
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
    const allocatedMinutes = remainingBudget >= desiredMin ? desiredMin : Math.max(0, Math.round(remainingBudget * 10) / 10);
    remainingBudget = Math.max(0, Math.round((remainingBudget - allocatedMinutes) * 10) / 10);
    savedMinutes += Math.max(0, cut.remainingWork - allocatedMinutes);

    return {
      cutId: cut.cutId,
      cutNumber: cut.cutNumber,
      importance: cut.importance,
      priorityRank: idx + 1,
      remainingFullWorkMin: cut.remainingWork,
      allocatedMinutes,
      shortcutId,
      shortcutLabelKo,
      guidanceKo,
      dialogueLegibilityProtected: cut.hasDialogue && allocatedMinutes > 0,
    };
  });

  const totalPlannedMinutes = Math.round(actions.reduce((sum, a) => sum + a.allocatedMinutes, 0) * 10) / 10;
  const savedMinutesByShortcuts = Math.round(savedMinutes * 10) / 10;
  const heroCutCount = actions.filter((a) => a.importance === "hero").length;
  const dialogueProtectedCount = actions.filter((a) => a.dialogueLegibilityProtected).length;

  let status: DeadlineTriageStatus = "comfortable";
  let summaryKo = `남은 ${remainingMinutes}분 안에 모든 컷(${totalRemainingFullWorkMin}분)을 정석대로 마칠 수 있습니다.`;
  if (needsShortcuts) {
    const heroShortfall = actions.some((a) => a.importance === "hero" && a.allocatedMinutes + 0.1 < a.remainingFullWorkMin);
    status = heroShortfall ? "critical-hero-focus" : "tight-with-shortcuts";
    summaryKo = heroShortfall
      ? `초긴급 마감 상태입니다. 핵심 컷 ${heroCutCount}개와 대사 가독성을 우선 확보하고 전환 컷을 단축해 ${savedMinutesByShortcuts}분을 절감했습니다.`
      : `전환 컷에 안전한 마감 단축법을 적용해 ${savedMinutesByShortcuts}분을 줄여 ${remainingMinutes}분 안에 완주하도록 맞췄습니다.`;
  }

  return { status, remainingMinutes, totalRemainingFullWorkMin, totalPlannedMinutes, savedMinutesByShortcuts, heroCutCount, dialogueProtectedCount, summaryKo, actions };
}

/** OKLCH 색상을 선형 sRGB를 거쳐 WCAG 2.1 상대 휘도(0..1)로 변환한다. */
export function oklchToRelativeLuminance(color: OklchColor): number {
  const l = clampFinite(color.l, 0, 1, 0.5);
  const c = clampFinite(color.c, 0, 0.4, 0);
  const hRad = (clampFinite(color.h, -3600, 3600, 0) * Math.PI) / 180;
  const a = c * Math.cos(hRad);
  const b = c * Math.sin(hRad);

  const lPrime = l + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = l - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = l - 0.0894841775 * a - 1.291485548 * b;
  const lCube = lPrime ** 3;
  const mCube = mPrime ** 3;
  const sCube = sPrime ** 3;

  const rLin = clampFinite(4.0767416621 * lCube - 3.3077115913 * mCube + 0.2309699292 * sCube, 0, 1, 0);
  const gLin = clampFinite(-1.2684380046 * lCube + 2.6097574011 * mCube - 0.3413193965 * sCube, 0, 1, 0);
  const bLin = clampFinite(-0.0041960863 * lCube - 0.7034186147 * mCube + 1.707614701 * sCube, 0, 1, 0);
  return clampFinite(0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin, 0, 1, 0);
}

function applyReaderScreenLuminanceModel(baseLuminance: number, profile: ReaderScreenProfileId): number {
  if (profile === "oled-dark") return clampFinite(Math.pow(baseLuminance, 1.18) * 0.92 + 0.002, 0, 1, 0);
  if (profile === "sunlight-mobile") return clampFinite(baseLuminance * 0.76 + 0.15, 0, 1, 0.15);
  return clampFinite(0.045 + baseLuminance * 0.835, 0, 1, 0.045);
}

const SCREEN_PROFILE_META: readonly { readonly id: ReaderScreenProfileId; readonly labelKo: string; readonly hintKo: string }[] = [
  { id: "oled-dark", labelKo: "어두운 밤 OLED 폰", hintKo: "어두운 화면에서 선·인물이 묻힐 수 있어 암부 명도를 0.08 이상 올려 보세요." },
  { id: "sunlight-mobile", labelKo: "한낮 야외 스마트폰", hintKo: "야외 눈부심에서도 읽히도록 대사·실루엣 명암 차이를 더 벌려 보세요." },
  { id: "budget-lcd", labelKo: "보급형 LCD 태블릿", hintKo: "보급형 LCD 암부 들뜸을 고려해 배경과 전경 명도 차이를 확보해 보세요." },
];

export function evaluateReaderRealityAndScroll(
  panels: readonly ReaderPanelContrastInput[],
): ReaderRealityAndScrollReport {
  let failingScreenChecksCount = 0;
  let totalHeightPx = 0;
  let totalReadingSec = 0;
  let totalBeatWeight = 0;

  const panelReports: PanelRealityReport[] = panels.map((panel) => {
    const fgBaseLum = oklchToRelativeLuminance(panel.foreground);
    const bgBaseLum = oklchToRelativeLuminance(panel.background);
    const oklchLightnessDelta = Math.round(Math.abs(panel.foreground.l - panel.background.l) * 1000) / 1000;
    const requiredMinRatio = panel.hasTextOverlay ? 4.5 : 3.0;

    const screens: ScreenContrastCheck[] = SCREEN_PROFILE_META.map((meta) => {
      const fgEff = applyReaderScreenLuminanceModel(fgBaseLum, meta.id);
      const bgEff = applyReaderScreenLuminanceModel(bgBaseLum, meta.id);
      const hi = Math.max(fgEff, bgEff);
      const lo = Math.min(fgEff, bgEff);
      const wcagContrastRatio = Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
      const passes = wcagContrastRatio >= requiredMinRatio && oklchLightnessDelta >= 0.22;
      if (!passes) failingScreenChecksCount += 1;
      return { screenProfile: meta.id, screenLabelKo: meta.labelKo, wcagContrastRatio, oklchLightnessDelta, requiredMinRatio, passes, fixHintKo: passes ? null : meta.hintKo };
    });

    const safeHeightPx = clampFinite(panel.heightPx, 200, 12_000, 1200);
    const safeSyllables = clampFinite(panel.syllableCount, 0, 500, 0);
    const safeBeat = clampFinite(panel.emotionalBeatWeight, 0.2, 5, 1);
    const readingSec = Math.round((0.9 + safeSyllables * 0.14 + safeBeat * 0.45) * 10) / 10;
    const estimatedScrollPxPerSec = Math.round((safeHeightPx / Math.max(0.5, readingSec)) * 10) / 10;

    totalHeightPx += safeHeightPx;
    totalReadingSec += readingSec;
    totalBeatWeight += safeBeat;
    return { cutId: panel.cutId, cutNumber: panel.cutNumber, screens, allScreensPass: screens.every((s) => s.passes), readingSec, estimatedScrollPxPerSec };
  });

  const totalEstimatedReadingSec = Math.round(totalReadingSec * 10) / 10;
  const averageScrollPxPerSec = totalEstimatedReadingSec > 0 ? Math.round((totalHeightPx / totalEstimatedReadingSec) * 10) / 10 : 0;
  const emotionalBeatDensityPerMin = totalEstimatedReadingSec > 0 ? Math.round((totalBeatWeight / totalEstimatedReadingSec) * 600) / 10 : 0;

  let pacingVerdict: "too-dense" | "balanced" | "too-sparse" = "balanced";
  let pacingSummaryKo = `평균 스크롤 속도 ${averageScrollPxPerSec} px/s, 분당 감정 비트 ${emotionalBeatDensityPerMin}회로 모바일 읽기 호흡이 안정적입니다.`;
  if (averageScrollPxPerSec > 0 && averageScrollPxPerSec < 220) {
    pacingVerdict = "too-dense";
    pacingSummaryKo = `평균 ${averageScrollPxPerSec} px/s로 대사·정보 밀도가 높습니다. 컷 사이 호흡 여백을 조금 늘려 보세요.`;
  } else if (averageScrollPxPerSec > 680) {
    pacingVerdict = "too-sparse";
    pacingSummaryKo = `평균 ${averageScrollPxPerSec} px/s로 스크롤이 빠르게 지나갑니다. 핵심 컷에 시선 멈춤 포인트를 넣어 보세요.`;
  }

  return { panels: panelReports, failingScreenChecksCount, averageScrollPxPerSec, totalEstimatedReadingSec, emotionalBeatDensityPerMin, pacingVerdict, pacingSummaryKo };
}

/** 인터랙티브 감독판 패키지(Rights BOM 미검증/차단 항목 시 fail-closed 출고 차단). */
export function buildInteractiveDirectorsCutPackage(input: InteractiveDirectorsCutInput): InteractiveDirectorsCutPackage {
  const blockingReasonsKo: string[] = [];
  if (input.rightsBomItems.length === 0) {
    blockingReasonsKo.push("Rights BOM 라이선스 목록이 비어 있어 감독판 내보내기를 차단했습니다.");
  }
  let clearedAssetCount = 0;
  for (const item of input.rightsBomItems) {
    if (item.licenseStatus === "cleared") clearedAssetCount += 1;
    else if (item.licenseStatus === "blocked") blockingReasonsKo.push(`[차단] ${item.assetNameKo} (${item.assetKind}) 라이선스가 출고 불가 상태입니다.`);
    else blockingReasonsKo.push(`[미확인] ${item.assetNameKo} (${item.assetKind}) 권리 검증이 완료되지 않았습니다.`);
  }
  return {
    episodeId: input.episodeId,
    episodeTitleKo: input.episodeTitleKo,
    requiresRightsBomCheck: true,
    exportAllowed: blockingReasonsKo.length === 0,
    clearedAssetCount,
    totalAssetCount: input.rightsBomItems.length,
    blockingReasonsKo,
    layerToggles: [...input.layerToggles],
    commentaryPins: input.commentaryPins.map((pin) => ({
      ...pin,
      xNorm: clampFinite(pin.xNorm, 0, 1, 0.5),
      yNorm: clampFinite(pin.yNorm, 0, 1, 0.5),
    })),
  };
}
