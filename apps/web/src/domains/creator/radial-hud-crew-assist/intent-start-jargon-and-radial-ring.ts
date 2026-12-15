/**
 * ToonStudio Track-11 초직관 시작 합성기 · 무전문용어 한글 결과 매핑기 ·
 * 상황 인지 4방향 방사형 퀵 링 · 점진적 프로 해금 엔진.
 *
 * - 모든 규모(1인 작가~대형 CP) × 5대 시작 의도에서 초기 노출 도구를 5~7개(최대 9개 이하)로
 *   제한하고 캔버스 가시 면적 >= 82%(1인 집중 모드 >= 88%)를 보장한다.
 * - 모든 외부 수치는 Number.isFinite 및 허용 범위로 정규화한다.
 */

import {
  EFFORTLESS_CONTROL_BUDGET,
  EXTRA_FORBIDDEN_JARGON,
  PLAIN_KOREAN_ACTION_CATALOG,
  QUICK_START_INTENT_CATALOG,
  RADIAL_QUICK_RING_CATALOG,
  STANDARD_GESTURE_BINDINGS,
  STUDIO_SCALE_CATALOG,
} from "./effortless-ux-catalogs";
import {
  QUICK_START_INTENTS,
  RADIAL_TARGET_KINDS,
  STUDIO_SCALE_PRESETS,
  type ContextRadialQuickRing,
  type ContextRadialQuickRingInput,
  type CreatorSkillTelemetry,
  type EffortlessToolAction,
  type EffortlessWorkspaceInput,
  type EffortlessWorkspacePreset,
  type JargonAuditReport,
  type JargonLeakFinding,
  type ProUnlockDomain,
  type ProUnlockProposal,
  type ProgressiveProUnlockReport,
  type QuickStartIntent,
  type RadialTargetKind,
  type SplitBeforeAfterPreviewConfig,
  type StudioScalePreset,
  type TranslatePlainActionOptions,
  type TranslatedPlainActionResult,
} from "./effortless-ux-types";

export {
  EFFORTLESS_CONTROL_BUDGET,
  PLAIN_KOREAN_ACTION_CATALOG,
  QUICK_START_INTENT_CATALOG,
  RADIAL_QUICK_RING_CATALOG,
  STANDARD_GESTURE_BINDINGS,
  STUDIO_SCALE_CATALOG,
} from "./effortless-ux-catalogs";

/** 외부 입력 수치를 유한수 검증 후 [min, max] 범위로 안전하게 보정한다. */
export function clampFiniteNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return Math.min(max, Math.max(min, fallback));
  }
  return Math.min(max, Math.max(min, value));
}

/** 0 이상의 정수 카운트를 안전하게 정규화한다. */
export function sanitizeNonNegativeInt(value: unknown, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return Math.max(0, Math.floor(fallback));
  }
  return Math.max(0, Math.floor(value));
}

/**
 * 규모 프리셋(5종) × 시작 의도(5종)에 맞춰 초기 노출 도구를 5~7개(최대 9개 이하)로
 * 합성하고 캔버스 가시 면적 >= 82%(1인 집중 모드 >= 88%)를 보장한다.
 */
export function composeEffortlessWorkspacePreset(
  input: EffortlessWorkspaceInput,
): EffortlessWorkspacePreset {
  const scalePreset: StudioScalePreset = STUDIO_SCALE_PRESETS.includes(input.scalePreset)
    ? input.scalePreset
    : "solo-creator";
  const intent: QuickStartIntent = QUICK_START_INTENTS.includes(input.intent)
    ? input.intent
    : "draw-first-cut";

  const scaleSpec = STUDIO_SCALE_CATALOG[scalePreset];
  const intentSpec = QUICK_START_INTENT_CATALOG[intent];
  const focusMode =
    typeof input.focusMode === "boolean" ? input.focusMode : scaleSpec.defaultFocusMode;
  const viewportWidthPx = clampFiniteNumber(input.viewportWidthPx, 320, 3840, 1440);
  const prefersReducedMotion = Boolean(input.prefersReducedMotion);

  const narrowPenaltyTools = viewportWidthPx < 768 ? 1 : 0;
  const rawTargetCount = focusMode
    ? EFFORTLESS_CONTROL_BUDGET.minVisible
    : scaleSpec.baseControlTarget - narrowPenaltyTools;
  const targetVisibleCount = Math.max(
    EFFORTLESS_CONTROL_BUDGET.minVisible,
    Math.min(EFFORTLESS_CONTROL_BUDGET.preferredMaxVisible, rawTargetCount),
  );

  // 규모 전용 핵심 도구는 우선순위(priority) 순서대로 결합하고, 집중 모드에서는 접힌 고급 도구로 보존한다.
  const combinedPool: EffortlessToolAction[] = [...intentSpec.coreTools];
  const focusDeferredControls: EffortlessToolAction[] = [];
  if (scaleSpec.scaleControl) {
    const exists = combinedPool.some((item) => item.id === scaleSpec.scaleControl?.id);
    if (!exists) {
      if (focusMode) {
        focusDeferredControls.push(scaleSpec.scaleControl);
      } else {
        combinedPool.push(scaleSpec.scaleControl);
        combinedPool.sort((a, b) => a.priority - b.priority);
      }
    }
  }

  const visibleControls = Object.freeze(combinedPool.slice(0, targetVisibleCount));
  const collapsedProTools = Object.freeze([
    ...focusDeferredControls,
    ...combinedPool.slice(targetVisibleCount),
    ...intentSpec.collapsedTools,
    ...scaleSpec.secondaryProTools,
  ]);

  // 캔버스 가시 면적 계산: 상한(94.5%)만 제한하고 실제 계산값으로 >= 82% / 88% 기준을 검증한다.
  const isSoloFocus = focusMode && scalePreset === "solo-creator";
  const minRequiredCanvasPct: 82 | 88 =
    isSoloFocus || focusMode
      ? EFFORTLESS_CONTROL_BUDGET.minCanvasPctSoloFocus
      : EFFORTLESS_CONTROL_BUDGET.minCanvasPctStandard;

  const widthBonus = viewportWidthPx >= 1280 ? 1.2 : viewportWidthPx < 768 ? -0.6 : 0;
  const focusSavings = focusMode ? 5.2 : 0;
  const controlOverhead = (visibleControls.length - 5) * 0.65;
  const rawCanvasPct =
    100 - scaleSpec.chromeOverheadPct - controlOverhead + focusSavings + widthBonus;
  const canvasVisibleAreaPct = Number(
    clampFiniteNumber(rawCanvasPct, 0, 94.5, 0).toFixed(1),
  );

  return Object.freeze({
    scalePreset,
    scaleLabelKo: scaleSpec.labelKo,
    scaleTeamRangeKo: scaleSpec.teamRangeKo,
    intent,
    intentLabelKo: intentSpec.labelKo,
    intentSubtitleKo: intentSpec.subtitleKo,
    focusMode,
    visibleControls,
    visibleControlCount: visibleControls.length,
    collapsedProTools,
    collapsedProCount: collapsedProTools.length,
    minControlBudget: EFFORTLESS_CONTROL_BUDGET.minVisible,
    maxControlBudget: EFFORTLESS_CONTROL_BUDGET.hardMaxVisible,
    withinControlBudget:
      visibleControls.length >= EFFORTLESS_CONTROL_BUDGET.minVisible &&
      visibleControls.length <= EFFORTLESS_CONTROL_BUDGET.hardMaxVisible,
    canvasVisibleAreaPct,
    minRequiredCanvasPct,
    meetsCanvasBudget: canvasVisibleAreaPct >= minRequiredCanvasPct,
    topContextBarHeightPx: EFFORTLESS_CONTROL_BUDGET.topContextBarHeightPx,
    accentOklch: intentSpec.accentOklch,
    collaborationHintsKo: scaleSpec.collaborationHintsKo,
    motionDurationMs: prefersReducedMotion ? 0 : 150,
  });
}

function makeSplitPreview(
  prefersReducedMotion = false,
  splitRatio = 0.5,
): SplitBeforeAfterPreviewConfig {
  return Object.freeze({
    enabled: true,
    transitionDurationMs: prefersReducedMotion
      ? 0
      : EFFORTLESS_CONTROL_BUDGET.splitPreviewDurationMs,
    defaultSplitRatio: Number(clampFiniteNumber(splitRatio, 0.1, 0.9, 0.5).toFixed(2)),
    keyboardToggleKey: "Space",
    dragHandleAriaLabelKo: "적용 전후 반갈라 비교선",
    reducedMotionInstant: prefersReducedMotion,
  });
}

function normalizeLookupToken(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/gu, " ")
    .trim();
}

function hasWholeTokenMatch(hay: string, needle: string): boolean {
  return needle.length >= 3 && ` ${hay} `.includes(` ${needle} `);
}

/**
 * 기술 용어나 내부 필터 이름을 결과 중심 쉬운 한글 액션과 0.2초 반갈라 프리뷰로 매핑한다.
 */
export function translateTechnicalActionToPlainKorean(
  technicalQuery: string,
  options?: TranslatePlainActionOptions,
): TranslatedPlainActionResult {
  const safeQuery = typeof technicalQuery === "string" ? technicalQuery.trim() : "";
  const normalizedQuery = normalizeLookupToken(safeQuery);
  const splitPreview = makeSplitPreview(
    Boolean(options?.prefersReducedMotion),
    options?.splitRatio ?? 0.5,
  );

  if (normalizedQuery.length > 0) {
    const matchedEntry = PLAIN_KOREAN_ACTION_CATALOG.find((entry) => {
      if (
        normalizeLookupToken(entry.id) === normalizedQuery ||
        normalizeLookupToken(entry.plainKoreanLabel) === normalizedQuery
      ) {
        return true;
      }
      return entry.technicalTerms.some((term) => {
        const normTerm = normalizeLookupToken(term);
        return (
          normTerm === normalizedQuery ||
          hasWholeTokenMatch(normTerm, normalizedQuery) ||
          hasWholeTokenMatch(normalizedQuery, normTerm)
        );
      });
    });

    if (matchedEntry) {
      return Object.freeze({
        matched: true,
        entry: matchedEntry,
        inputQuery: safeQuery,
        plainKoreanLabel: matchedEntry.plainKoreanLabel,
        outcomeSummaryKo: matchedEntry.outcomeSummaryKo,
        splitPreview,
      });
    }
  }

  return Object.freeze({
    matched: false,
    entry: null,
    inputQuery: safeQuery,
    plainKoreanLabel: "화면 보정 미리보기",
    outcomeSummaryKo: "원본을 건드리지 않고 반갈라 비교로 변화를 먼저 확인합니다.",
    splitPreview,
  });
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

interface NfkdOffsetMapped {
  readonly normalized: string;
  readonly origOffsets: readonly number[];
}

/** 코드 포인트 단위로 NFKD 정규화하면서 정규화 위치 -> 원본 UTF-16 오프셋 매핑을 보존한다. */
function buildNfkdWithOffsetMap(input: string): NfkdOffsetMapped {
  let normalized = "";
  const origOffsets: number[] = [];
  let origOffset = 0;

  for (const ch of input) {
    const decomposed = ch.normalize("NFKD").replace(/[\u0300-\u036f]/gu, "");
    for (let i = 0; i < decomposed.length; i += 1) {
      normalized += decomposed[i];
      origOffsets.push(origOffset);
    }
    origOffset += ch.length;
  }

  return { normalized, origOffsets };
}

/**
 * 사용자 노출 문구에 그래픽·엔지니어링 전문 용어(jargon)가 새어 나갔는지 자동 감사한다.
 */
export function auditPlainKoreanForJargonLeaks(text: string): JargonAuditReport {
  const auditedText = typeof text === "string" ? text : "";
  const { normalized: normalizedText, origOffsets } = buildNfkdWithOffsetMap(auditedText);
  const findings: JargonLeakFinding[] = [];
  const seen = new Set<string>();

  const checkTerm = (term: string, suggestedPlainKorean: string): void => {
    const normalizedTerm = term.normalize("NFKD").replace(/[\u0300-\u036f]/gu, "");
    const key = normalizedTerm.toLowerCase();
    if (seen.has(key)) return;
    const tokens = normalizedTerm.split(/[\s\-_]+/u).filter((t) => t.length > 0);
    if (tokens.length === 0) return;
    const patternBody = tokens.map(escapeRegExp).join("[\\s\\-_]*");
    const regex = new RegExp(`(?<![A-Za-z0-9])${patternBody}(?:s|es)?(?![A-Za-z0-9])`, "iu");
    const match = regex.exec(normalizedText);
    if (match) {
      seen.add(key);
      const originalIndex = origOffsets[match.index] ?? match.index;
      findings.push(Object.freeze({ term, index: originalIndex, suggestedPlainKorean }));
    }
  };

  for (const entry of PLAIN_KOREAN_ACTION_CATALOG) {
    for (const term of entry.technicalTerms) {
      checkTerm(term, entry.plainKoreanLabel);
    }
  }
  for (const extra of EXTRA_FORBIDDEN_JARGON) {
    checkTerm(extra.term, extra.suggestedPlainKorean);
  }

  findings.sort((a, b) => a.index - b.index);
  return Object.freeze({
    clean: findings.length === 0,
    leakedCount: findings.length,
    findings: Object.freeze(findings),
    auditedText,
  });
}

/**
 * 펜이 닿은 대상에 맞춰 손가락 반경 내 정확히 4개 핵심 액션과 제스처 바인딩을 반환한다.
 */
export function resolveContextRadialQuickRing(
  input: ContextRadialQuickRingInput,
): ContextRadialQuickRing {
  const targetKind: RadialTargetKind = RADIAL_TARGET_KINDS.includes(input.targetKind)
    ? input.targetKind
    : "lineart";
  const catalogEntry = RADIAL_QUICK_RING_CATALOG[targetKind];

  const viewportWidthPx = clampFiniteNumber(input.viewportWidthPx, 320, 3840, 1280);
  const viewportHeightPx = clampFiniteNumber(input.viewportHeightPx, 320, 2160, 800);
  const ringRadiusPx = Math.round(clampFiniteNumber(input.ringRadiusPx, 64, 120, 84));
  const safeMargin = ringRadiusPx + 24;
  const maxAnchorX = Math.max(safeMargin, viewportWidthPx - safeMargin);
  const maxAnchorY = Math.max(safeMargin, viewportHeightPx - safeMargin);

  const anchorX = Math.round(
    clampFiniteNumber(input.anchorX, safeMargin, maxAnchorX, viewportWidthPx / 2),
  );
  const anchorY = Math.round(
    clampFiniteNumber(input.anchorY, safeMargin, maxAnchorY, viewportHeightPx / 2),
  );
  const prefersReducedMotion = Boolean(input.prefersReducedMotion);

  return Object.freeze({
    targetKind,
    targetLabelKo: catalogEntry.targetLabelKo,
    anchorX,
    anchorY,
    ringRadiusPx,
    actions: catalogEntry.actions,
    gestureBindings: STANDARD_GESTURE_BINDINGS,
    prefersReducedMotion,
    openDurationMs: prefersReducedMotion ? 0 : 140,
  });
}

/**
 * 초보 1주차에는 7도구 단순 화면을 유지하고, 숙련도 임계치에 도달한 프로 기능만
 * 비침습적 1줄 제안으로 점진 해금한다.
 */
export function evaluateProgressiveProUnlocks(
  telemetry: CreatorSkillTelemetry,
): ProgressiveProUnlockReport {
  const sessionWeek = Math.max(1, sanitizeNonNegativeInt(telemetry.sessionWeek, 1));
  const shortcutUseCount = sanitizeNonNegativeInt(telemetry.shortcutUseCount, 0);
  const layerCountPeak = sanitizeNonNegativeInt(telemetry.layerCountPeak, 1);
  const completedCutCount = sanitizeNonNegativeInt(telemetry.completedCutCount, 0);
  const printExportAttemptCount = sanitizeNonNegativeInt(telemetry.printExportAttemptCount, 0);
  const dismissedSet = new Set(
    Array.isArray(telemetry.dismissedUnlockIds) ? telemetry.dismissedUnlockIds : [],
  );

  const beginnerShieldActive =
    sessionWeek <= 1 &&
    shortcutUseCount < 40 &&
    layerCountPeak < 10 &&
    printExportAttemptCount === 0;

  const buildProposal = (
    id: ProUnlockDomain,
    plainTitleKo: string,
    oneLineProposalKo: string,
    unlocked: boolean,
    rawProgress: number,
    reasonKo: string,
  ): ProUnlockProposal => {
    const isUnlocked = !beginnerShieldActive && unlocked;
    const clampedProgress = Math.round(clampFiniteNumber(rawProgress, 0, 100, 0));
    return Object.freeze({
      id,
      plainTitleKo,
      oneLineProposalKo,
      unlocked: isUnlocked,
      dismissed: dismissedSet.has(id),
      progressPct: isUnlocked ? 100 : Math.min(99, clampedProgress),
      reasonKo,
    });
  };

  const proposals: readonly ProUnlockProposal[] = Object.freeze([
    buildProposal(
      "shortcut-macros",
      "자주 쓰는 작업 한 번에 묶기",
      "단축키를 자주 쓰시네요. 반복 순서를 버튼 하나로 묶어 둘까요?",
      sessionWeek >= 2 && shortcutUseCount >= 25,
      (shortcutUseCount / 25) * 100,
      `단축키 ${shortcutUseCount}/25회 · ${sessionWeek}주차`,
    ),
    buildProposal(
      "multi-layer-grading",
      "여러 층 색감 한꺼번에 맞추기",
      "레이어가 많아졌습니다. 장면 전체 색감을 한 번에 조절하는 도구를 열어 드릴까요?",
      sessionWeek >= 2 && layerCountPeak >= 8,
      (layerCountPeak / 8) * 100,
      `최대 레이어 ${layerCountPeak}/8층 · ${sessionWeek}주차`,
    ),
    buildProposal(
      "print-cmyk-preflight",
      "단행본 인쇄 잉크 미리 점검",
      "인쇄 내보내기를 시작하셨네요. 잉크 번짐과 재단선 점검 도구를 켤까요?",
      printExportAttemptCount >= 1 && (sessionWeek >= 2 || completedCutCount >= 12),
      printExportAttemptCount >= 1 ? 100 : (completedCutCount / 12) * 80,
      `인쇄 시도 ${printExportAttemptCount}회 · 완성 컷 ${completedCutCount}컷`,
    ),
    buildProposal(
      "batch-crew-queue",
      "가상 팀원 여러 컷 한 번에 맡기기",
      "컷 작업이 빠르시네요. 밑색·명암 점검을 여러 컷 묶음으로 요청해 보실래요?",
      sessionWeek >= 3 && completedCutCount >= 20,
      (completedCutCount / 20) * 100,
      `완성 컷 ${completedCutCount}/20컷 · ${sessionWeek}주차`,
    ),
  ]);

  const unlockedIds = Object.freeze(
    proposals.filter((item) => item.unlocked).map((item) => item.id),
  );
  const activeOneLineNudge = beginnerShieldActive
    ? null
    : (proposals.find((item) => item.unlocked && !item.dismissed) ?? null);

  return Object.freeze({
    sessionWeek,
    beginnerShieldActive,
    maxVisibleBasicTools: beginnerShieldActive ? 7 : Math.min(9, 7 + Math.min(2, unlockedIds.length)),
    unlockedIds,
    activeOneLineNudge,
    proposals,
  });
}
