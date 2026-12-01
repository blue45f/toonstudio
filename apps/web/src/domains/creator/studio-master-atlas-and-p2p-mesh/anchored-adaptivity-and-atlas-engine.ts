/**
 * ToonStudio 마스터 아틀라스 · 앵커드 어댑티비티(Anchored Adaptivity) 고정 좌표 검증 및 검색 엔진.
 *
 * - P1-6: 독립 기대 스펙(CANONICAL_ANCHOR_EXPECTATIONS)과 대조하며 NaN/Infinity 좌표를 즉시 위반 처리하고,
 *   맥락 슬롯은 slice 이전에 개수·타깃 소속·숙련도 조건을 선검증한다.
 * - P2: NFC 정규화 · 겹자음(ㄳ·ㄵ·ㄺ·ㅄ 등) 분해 · 문자별 혼합 매칭(예: "배ㄱ", "3ㄷ") 지원.
 */

import {
  ALL_PROFICIENCY_LEVELS,
  ALL_SELECTION_TARGETS,
  ANCHORED_CORE_TOOL_SLOTS,
  CONTEXT_ACTIONS_BY_TARGET,
  MAX_CONTEXT_SLOT_ACTIONS,
  TARGET_ANCHOR_OFFSET_MAP,
  TARGET_LABEL_MAP,
  TARGET_PRIMARY_TOOL_MAP,
  WORKFLOW_SEVEN_STAGE_ATLAS,
  type AnchoredCoreToolId,
  type AnchoredToolSlot,
  type AtlasCapabilityEntry,
  type AtlasProficiencyLevel,
  type CanvasSelectionTarget,
  type ContextSlotAction,
  type WorkflowAtlasStage,
  type WorkflowStageId,
} from "./master-atlas-catalog";

export {
  ALL_PROFICIENCY_LEVELS,
  ALL_SELECTION_TARGETS,
  ANCHORED_CORE_TOOL_SLOTS,
  MAX_CONTEXT_SLOT_ACTIONS,
  WORKFLOW_SEVEN_STAGE_ATLAS,
  type AnchoredCoreToolId,
  type AnchoredToolSlot,
  type AtlasCapabilityEntry,
  type AtlasProficiencyLevel,
  type CanvasSelectionTarget,
  type ContextSlotAction,
  type WorkflowAtlasStage,
  type WorkflowStageId,
};

export interface RenderedAnchoredToolSlot extends AnchoredToolSlot {
  readonly active: boolean;
  readonly emphasizedForTarget: boolean;
  readonly detailHintKo: string;
}

export interface ContextualActionRow {
  readonly selectionTarget: CanvasSelectionTarget;
  readonly targetLabelKo: string;
  readonly anchorOffsetPx: Readonly<{ readonly x: number; readonly y: number }>;
  readonly maxActions: 4;
  readonly actions: readonly ContextSlotAction[];
}

export interface AnchoredInvariantReport {
  readonly valid: boolean;
  readonly violations: readonly string[];
  readonly checkedSlotCount: number;
  readonly maxCoordinateDriftPx: number;
  readonly contextActionCount: number;
}

export interface AnchoredWorkspaceSnapshot {
  readonly proficiency: AtlasProficiencyLevel;
  readonly selectionTarget: CanvasSelectionTarget;
  readonly activeToolId: AnchoredCoreToolId;
  readonly anchoredTools: readonly RenderedAnchoredToolSlot[];
  readonly contextSlotRow: ContextualActionRow;
  readonly invariantReport: AnchoredInvariantReport;
}

export interface AtlasSearchHit {
  readonly stage: WorkflowAtlasStage;
  readonly capability: AtlasCapabilityEntry;
  readonly matchType: "exact-name" | "plain-text" | "choseong" | "mixed" | "keyword";
  readonly score: number;
}

export interface AtlasStageRecommendation {
  readonly stage: WorkflowAtlasStage;
  readonly reasonKo: string;
  readonly suggestedSandboxId: string;
  readonly suggestedChallengeId: string;
}

/**
 * 카탈로그와 물리적으로 독립된 불변 기대 스펙(자기 비교 방지).
 */
interface CanonicalAnchorExpectation {
  readonly slotIndex: number;
  readonly id: AnchoredCoreToolId;
  readonly dockColumn: 0;
  readonly dockRow: number;
  readonly dockXpx: number;
  readonly dockYpx: number;
}

export const CANONICAL_ANCHOR_EXPECTATIONS: readonly CanonicalAnchorExpectation[] = Object.freeze([
  { slotIndex: 0, id: "select", dockColumn: 0, dockRow: 0, dockXpx: 12, dockYpx: 16 },
  { slotIndex: 1, id: "brush", dockColumn: 0, dockRow: 1, dockXpx: 12, dockYpx: 68 },
  { slotIndex: 2, id: "eraser", dockColumn: 0, dockRow: 2, dockXpx: 12, dockYpx: 120 },
  { slotIndex: 3, id: "fill", dockColumn: 0, dockRow: 3, dockXpx: 12, dockYpx: 172 },
  { slotIndex: 4, id: "balloon", dockColumn: 0, dockRow: 4, dockXpx: 12, dockYpx: 224 },
  { slotIndex: 5, id: "panel-cut", dockColumn: 0, dockRow: 5, dockXpx: 12, dockYpx: 276 },
  { slotIndex: 6, id: "bg3d-stage", dockColumn: 0, dockRow: 6, dockXpx: 12, dockYpx: 328 },
]);

const PROFICIENCY_RANK: Readonly<Record<AtlasProficiencyLevel, number>> = Object.freeze({
  beginner: 0,
  intermediate: 1,
  pro: 2,
});

const PROFICIENCY_TOOL_NOTE: Readonly<Record<AtlasProficiencyLevel, string>> = Object.freeze({
  beginner: "고정 자리 · 기본 추천값 바로 사용",
  intermediate: "고정 자리 · 단축키와 빠른 옵션 연동",
  pro: "고정 자리 · 세부 파라미터와 커스텀 프리셋 연동",
});

/**
 * 앵커드 어댑티비티(Anchored Adaptivity) 고정 좌표 불변식 검증기.
 * - 관측된 슬롯(observedSlots)을 독립 기대 스펙과 비교하고 NaN/Infinity 값을 즉시 위반 판정한다.
 * - 맥락 슬롯의 상한(<=4), 타깃 소속 일치, 숙련도 자격을 선검증한다.
 */
export function assertAnchoredToolSlotsInvariant(
  observedSlots: readonly AnchoredToolSlot[],
  contextSlotRow?: ContextualActionRow,
  options?: { readonly strict?: boolean; readonly proficiency?: AtlasProficiencyLevel },
): AnchoredInvariantReport {
  const violations: string[] = [];
  let maxCoordinateDriftPx = 0;

  if (observedSlots.length !== CANONICAL_ANCHOR_EXPECTATIONS.length) {
    violations.push(
      `고정 도구 앵커 개수가 ${CANONICAL_ANCHOR_EXPECTATIONS.length}개가 아닙니다(현재 ${observedSlots.length}개).`,
    );
  }

  for (let i = 0; i < CANONICAL_ANCHOR_EXPECTATIONS.length; i += 1) {
    const expected = CANONICAL_ANCHOR_EXPECTATIONS[i];
    const actual = observedSlots[i];
    if (!expected) continue;
    if (!actual) {
      violations.push(`슬롯 ${i}(${expected.id})가 누락되었습니다.`);
      continue;
    }
    if (actual.id !== expected.id) {
      violations.push(`슬롯 ${i} 도구 ID 불일치: 기대=${expected.id}, 실제=${actual.id}`);
    }
    if (!Number.isFinite(actual.slotIndex) || actual.slotIndex !== expected.slotIndex) {
      violations.push(
        `슬롯 ${expected.id} 인덱스 이상 감지: 기대=${expected.slotIndex}, 실제=${String(actual.slotIndex)}`,
      );
    }
    if (
      !Number.isFinite(actual.dockColumn) ||
      !Number.isFinite(actual.dockRow) ||
      actual.dockColumn !== expected.dockColumn ||
      actual.dockRow !== expected.dockRow
    ) {
      violations.push(
        `슬롯 ${expected.id} 도크 격자 이상 감지: 기대=(${expected.dockColumn},${expected.dockRow}), 실제=(${String(actual.dockColumn)},${String(actual.dockRow)})`,
      );
    }
    if (!Number.isFinite(actual.dockXpx) || !Number.isFinite(actual.dockYpx)) {
      maxCoordinateDriftPx = Number.POSITIVE_INFINITY;
      violations.push(
        `슬롯 ${expected.id} 좌표가 유한하지 않습니다(NaN/Infinity): (${String(actual.dockXpx)},${String(actual.dockYpx)})`,
      );
    } else {
      const drift = Math.max(
        Math.abs(actual.dockXpx - expected.dockXpx),
        Math.abs(actual.dockYpx - expected.dockYpx),
      );
      if (drift > maxCoordinateDriftPx) maxCoordinateDriftPx = drift;
      if (drift > 0) {
        violations.push(
          `슬롯 ${expected.id} 좌표 이탈(${drift}px): 기대=(${expected.dockXpx},${expected.dockYpx}), 실제=(${actual.dockXpx},${actual.dockYpx})`,
        );
      }
    }
    if (actual.anchorLocked !== true) {
      violations.push(`슬롯 ${expected.id}의 anchorLocked 잠금이 해제되었습니다.`);
    }
  }

  const contextActionCount = contextSlotRow ? contextSlotRow.actions.length : 0;
  if (contextSlotRow) {
    if (contextActionCount > MAX_CONTEXT_SLOT_ACTIONS) {
      violations.push(
        `단 1줄 맥락 슬롯 액션이 최대 ${MAX_CONTEXT_SLOT_ACTIONS}개를 초과했습니다(현재 ${contextActionCount}개).`,
      );
    }
    const allowedCatalogForTarget = Object.hasOwn(
      CONTEXT_ACTIONS_BY_TARGET,
      contextSlotRow.selectionTarget,
    )
      ? CONTEXT_ACTIONS_BY_TARGET[contextSlotRow.selectionTarget]
      : null;
    if (!allowedCatalogForTarget) {
      violations.push(`알 수 없는 선택 대상입니다: ${String(contextSlotRow.selectionTarget)}`);
    } else {
      const allowedIds = new Set(allowedCatalogForTarget.map((item) => item.id));
      const seenActionIds = new Set<string>();
      const rankLimit = options?.proficiency ? PROFICIENCY_RANK[options.proficiency] : null;
      for (const action of contextSlotRow.actions) {
        if (!allowedIds.has(action.id)) {
          violations.push(
            `맥락 액션(${action.id})이 선택 대상(${contextSlotRow.selectionTarget}) 소속이 아닙니다.`,
          );
        }
        if (seenActionIds.has(action.id)) {
          violations.push(`맥락 액션(${action.id})이 중복 등록되었습니다.`);
        }
        seenActionIds.add(action.id);
        if (rankLimit !== null && PROFICIENCY_RANK[action.minProficiency] > rankLimit) {
          violations.push(
            `맥락 액션(${action.id})은 현재 숙련도(${options?.proficiency})에 허용되지 않습니다.`,
          );
        }
      }
    }
  }

  const report: AnchoredInvariantReport = {
    valid: violations.length === 0,
    violations,
    checkedSlotCount: observedSlots.length,
    maxCoordinateDriftPx,
    contextActionCount,
  };

  if (options?.strict && !report.valid) {
    throw new Error(`Anchored Adaptivity 불변식 위반: ${violations.join(" | ")}`);
  }
  return report;
}

export function resolveAnchoredWorkspaceSnapshot(input: {
  readonly proficiency: AtlasProficiencyLevel;
  readonly selectionTarget: CanvasSelectionTarget;
  readonly activeToolId?: AnchoredCoreToolId;
  readonly observedToolSlots?: readonly AnchoredToolSlot[];
}): AnchoredWorkspaceSnapshot {
  const { proficiency, selectionTarget } = input;
  const targetTool = TARGET_PRIMARY_TOOL_MAP[selectionTarget];
  const activeToolId = input.activeToolId ?? targetTool;

  const sourceSlots = input.observedToolSlots ?? ANCHORED_CORE_TOOL_SLOTS;
  const anchoredTools: readonly RenderedAnchoredToolSlot[] = sourceSlots.map((slot) => ({
    ...slot,
    active: slot.id === activeToolId,
    emphasizedForTarget: slot.id === targetTool,
    detailHintKo: `${slot.plainHintKo} (${PROFICIENCY_TOOL_NOTE[proficiency]})`,
  }));

  const rank = PROFICIENCY_RANK[proficiency];
  // slice로 잘라 숨기지 않고 원시 후보 자체를 불변식 검증기에 그대로 전달해 초과를 탐지한다.
  const rawEligibleActions = CONTEXT_ACTIONS_BY_TARGET[selectionTarget].filter(
    (action) => PROFICIENCY_RANK[action.minProficiency] <= rank,
  );

  const contextSlotRow: ContextualActionRow = {
    selectionTarget,
    targetLabelKo: TARGET_LABEL_MAP[selectionTarget],
    anchorOffsetPx: TARGET_ANCHOR_OFFSET_MAP[selectionTarget],
    maxActions: MAX_CONTEXT_SLOT_ACTIONS,
    actions: rawEligibleActions,
  };

  const invariantReport = assertAnchoredToolSlotsInvariant(anchoredTools, contextSlotRow, {
    proficiency,
  });

  return {
    proficiency,
    selectionTarget,
    activeToolId,
    anchoredTools,
    contextSlotRow,
    invariantReport,
  };
}

export function verifyAnchoredInvariantAcrossMatrix(): {
  readonly valid: boolean;
  readonly checkedCombinations: number;
  readonly maxCoordinateDriftPx: number;
  readonly violations: readonly string[];
} {
  const violations: string[] = [];
  let checkedCombinations = 0;
  let maxCoordinateDriftPx = 0;

  for (const proficiency of ALL_PROFICIENCY_LEVELS) {
    for (const selectionTarget of ALL_SELECTION_TARGETS) {
      checkedCombinations += 1;
      const snapshot = resolveAnchoredWorkspaceSnapshot({ proficiency, selectionTarget });
      if (snapshot.invariantReport.maxCoordinateDriftPx > maxCoordinateDriftPx) {
        maxCoordinateDriftPx = snapshot.invariantReport.maxCoordinateDriftPx;
      }
      for (const issue of snapshot.invariantReport.violations) {
        violations.push(`[${proficiency}/${selectionTarget}] ${issue}`);
      }
    }
  }

  return {
    valid: violations.length === 0,
    checkedCombinations,
    maxCoordinateDriftPx,
    violations,
  };
}

// ============================================================================
// NFC 정규화 · 겹자음 분해 · 문자별 혼합 초성 검색 (예: "ㅁㅍㅅ", "ㄳ", "배ㄱ", "3ㄷ")
// ============================================================================

const HANGUL_CHOSEONG = [
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ",
  "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

const CHOSEONG_SET = new Set<string>(HANGUL_CHOSEONG);

const COMPOUND_CONSONANT_DECOMPOSITION: Readonly<Record<string, string>> = Object.freeze({
  ㄳ: "ㄱㅅ",
  ㄵ: "ㄴㅈ",
  ㄶ: "ㄴㅎ",
  ㄺ: "ㄹㄱ",
  ㄻ: "ㄹㅁ",
  ㄼ: "ㄹㅂ",
  ㄽ: "ㄹㅅ",
  ㄾ: "ㄹㅌ",
  ㄿ: "ㄹㅍ",
  ㅀ: "ㄹㅎ",
  ㅄ: "ㅂㅅ",
});

function expandCompoundConsonants(text: string): string {
  const nfc = text.normalize("NFC");
  let out = "";
  for (const ch of nfc) {
    const expanded = Object.hasOwn(COMPOUND_CONSONANT_DECOMPOSITION, ch)
      ? COMPOUND_CONSONANT_DECOMPOSITION[ch]
      : undefined;
    out += expanded ?? ch;
  }
  return out;
}

function getCharChoseong(ch: string): string | null {
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const idx = Math.floor((code - 0xac00) / 588);
    return HANGUL_CHOSEONG[idx] ?? null;
  }
  if (CHOSEONG_SET.has(ch)) return ch;
  return null;
}

export function extractKoreanChoseong(text: string): string {
  const expanded = expandCompoundConsonants(text);
  let result = "";
  for (const ch of expanded) {
    const cho = getCharChoseong(ch);
    if (cho) {
      result += cho;
    } else if (/[a-zA-Z0-9]/.test(ch)) {
      result += ch.toLowerCase();
    }
  }
  return result;
}

function isPureChoseongQuery(compactExpanded: string): boolean {
  if (compactExpanded.length === 0) return false;
  for (const ch of compactExpanded) {
    if (!CHOSEONG_SET.has(ch)) return false;
  }
  return true;
}

/**
 * 공백·구분점을 제거한 NFC 문자열에 대해 문자별 혼합 매칭을 수행한다.
 * - 쿼리 문자가 단독 초성(ㄱ..ㅎ)이면 대상 문자의 초성과 일치 검사
 * - 완성형 한글·숫자·영문이면 대상 문자와 대소문자 무시 정확 일치 검사
 * 예: "배ㄱ" -> "배경", "3ㄷ" -> "3단계", "말ㅍ" -> "말풍선"
 */
export function matchesMixedKoreanQuery(targetText: string, queryText: string): boolean {
  const compactTarget = expandCompoundConsonants(targetText).replace(/[\s·.,_-]+/g, "").toLowerCase();
  const compactQuery = expandCompoundConsonants(queryText).replace(/[\s·.,_-]+/g, "").toLowerCase();
  if (compactQuery.length === 0 || compactQuery.length > compactTarget.length) return false;

  const targetChars = [...compactTarget];
  const queryChars = [...compactQuery];
  const maxStart = targetChars.length - queryChars.length;

  for (let start = 0; start <= maxStart; start += 1) {
    let matched = true;
    for (let i = 0; i < queryChars.length; i += 1) {
      const q = queryChars[i];
      const t = targetChars[start + i];
      if (!q || !t) {
        matched = false;
        break;
      }
      if (CHOSEONG_SET.has(q)) {
        if (getCharChoseong(t) !== q) {
          matched = false;
          break;
        }
      } else if (t !== q) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

export function searchMasterAtlas(query: string): readonly AtlasSearchHit[] {
  const normalized = query.normalize("NFC").trim().toLowerCase();
  if (!normalized) {
    return WORKFLOW_SEVEN_STAGE_ATLAS.flatMap((stage) =>
      stage.capabilities.map((capability) => ({
        stage,
        capability,
        matchType: "plain-text" as const,
        score: 10 - stage.order,
      })),
    );
  }

  const compactExpanded = expandCompoundConsonants(normalized).replace(/\s+/g, "");
  const choseongMode = isPureChoseongQuery(compactExpanded);
  const hits: AtlasSearchHit[] = [];

  for (const stage of WORKFLOW_SEVEN_STAGE_ATLAS) {
    for (const capability of stage.capabilities) {
      if (choseongMode) {
        const nameChoseong = extractKoreanChoseong(capability.nameKo);
        const keywordChoseong = capability.keywords.map(extractKoreanChoseong);
        const stageChoseong = extractKoreanChoseong(`${stage.titleKo}${stage.subtitleKo}`);

        if (nameChoseong.includes(compactExpanded)) {
          hits.push({ stage, capability, matchType: "choseong", score: 100 });
        } else if (keywordChoseong.some((item) => item.includes(compactExpanded))) {
          hits.push({ stage, capability, matchType: "choseong", score: 85 });
        } else if (stageChoseong.includes(compactExpanded)) {
          hits.push({ stage, capability, matchType: "choseong", score: 70 });
        }
        continue;
      }

      const nameLower = capability.nameKo.normalize("NFC").toLowerCase();
      const summaryLower = capability.plainSummaryKo.normalize("NFC").toLowerCase();
      const stageLower = `${stage.titleKo} ${stage.subtitleKo}`.normalize("NFC").toLowerCase();

      if (nameLower.includes(normalized)) {
        hits.push({ stage, capability, matchType: "exact-name", score: 100 });
      } else if (capability.keywords.some((kw) => kw.normalize("NFC").toLowerCase().includes(normalized))) {
        hits.push({ stage, capability, matchType: "keyword", score: 85 });
      } else if (summaryLower.includes(normalized) || stageLower.includes(normalized)) {
        hits.push({ stage, capability, matchType: "plain-text", score: 70 });
      } else if (
        matchesMixedKoreanQuery(capability.nameKo, normalized) ||
        capability.keywords.some((kw) => matchesMixedKoreanQuery(kw, normalized)) ||
        matchesMixedKoreanQuery(`${stage.titleKo} ${stage.subtitleKo}`, normalized)
      ) {
        hits.push({ stage, capability, matchType: "mixed", score: 78 });
      }
    }
  }

  return hits.sort((a, b) => b.score - a.score || a.stage.order - b.stage.order);
}

export function recommendNextAtlasStage(
  completedStageIds: readonly WorkflowStageId[],
  activeSelectionTarget?: CanvasSelectionTarget,
): AtlasStageRecommendation {
  const completedSet = new Set(completedStageIds);
  if (activeSelectionTarget && activeSelectionTarget !== "empty") {
    const targetMatch = WORKFLOW_SEVEN_STAGE_ATLAS.find(
      (stage) => !completedSet.has(stage.id) && stage.relatedTargets.includes(activeSelectionTarget),
    );
    if (targetMatch) {
      return {
        stage: targetMatch,
        reasonKo: `지금 선택한 대상(${TARGET_LABEL_MAP[activeSelectionTarget]})과 바로 이어지는 단계입니다.`,
        suggestedSandboxId: targetMatch.sandboxId,
        suggestedChallengeId: targetMatch.challengeIds[0] ?? "mc-clean-contour",
      };
    }
  }

  const fallbackStage = WORKFLOW_SEVEN_STAGE_ATLAS[WORKFLOW_SEVEN_STAGE_ATLAS.length - 1];
  const nextUnfinished =
    WORKFLOW_SEVEN_STAGE_ATLAS.find((stage) => !completedSet.has(stage.id)) ?? fallbackStage;
  if (!nextUnfinished) throw new Error("WORKFLOW_SEVEN_STAGE_ATLAS가 비어 있습니다.");

  const allDone = completedSet.size >= WORKFLOW_SEVEN_STAGE_ATLAS.length;
  return {
    stage: nextUnfinished,
    reasonKo: allDone
      ? "7단계 흐름을 모두 익혔습니다. 마감 납품 체크를 다시 점검하거나 팀 협업 챌린지를 연습해 보세요."
      : `${nextUnfinished.titleKo} 단계로 넘어가면 방금 만든 컷을 자연스럽게 이어 완성할 수 있습니다.`,
    suggestedSandboxId: nextUnfinished.sandboxId,
    suggestedChallengeId: nextUnfinished.challengeIds[0] ?? "mc-global-delivery-preflight",
  };
}
