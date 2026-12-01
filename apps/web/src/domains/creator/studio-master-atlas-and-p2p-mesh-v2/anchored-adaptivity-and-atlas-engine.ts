/**
 * ToonStudio 마스터 아틀라스 · 앵커드 어댑티비티(Anchored Adaptivity) 고정 좌표 검증 및 검색 엔진.
 *
 * - 핵심 7개 도구 앵커(slotIndex 0..6, 좌측 도크 좌표)의 불변식을 검증해 공간 근육 기억을 보호한다.
 * - 선택 대상 바로 옆 단 1줄 맥락 슬롯(최대 4개 액션)만 동적으로 교체한다.
 * - 7단계 워크플로 공간 지도의 한글 초성·평문 검색과 다음 단계 추천을 수행한다.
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
  readonly matchType: "exact-name" | "plain-text" | "choseong" | "keyword";
  readonly score: number;
}

export interface AtlasStageRecommendation {
  readonly stage: WorkflowAtlasStage;
  readonly reasonKo: string;
  readonly suggestedSandboxId: string;
  readonly suggestedChallengeId: string;
}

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
 */
export function assertAnchoredToolSlotsInvariant(
  candidateSlots: readonly AnchoredToolSlot[],
  contextSlotRow?: ContextualActionRow,
  options?: { readonly strict?: boolean },
): AnchoredInvariantReport {
  const violations: string[] = [];
  let maxCoordinateDriftPx = 0;

  if (candidateSlots.length !== ANCHORED_CORE_TOOL_SLOTS.length) {
    violations.push(
      `고정 도구 앵커 개수가 ${ANCHORED_CORE_TOOL_SLOTS.length}개가 아닙니다(현재 ${candidateSlots.length}개).`,
    );
  }

  for (let i = 0; i < ANCHORED_CORE_TOOL_SLOTS.length; i += 1) {
    const expected = ANCHORED_CORE_TOOL_SLOTS[i];
    const actual = candidateSlots[i];
    if (!expected) continue;
    if (!actual) {
      violations.push(`슬롯 ${i}(${expected.id})가 누락되었습니다.`);
      continue;
    }
    if (actual.id !== expected.id) {
      violations.push(`슬롯 ${i} 도구 ID 불일치: 기대=${expected.id}, 실제=${actual.id}`);
    }
    if (actual.slotIndex !== expected.slotIndex) {
      violations.push(`슬롯 ${expected.id} 인덱스 이동 감지: 기대=${expected.slotIndex}, 실제=${actual.slotIndex}`);
    }
    if (actual.dockColumn !== expected.dockColumn || actual.dockRow !== expected.dockRow) {
      violations.push(
        `슬롯 ${expected.id} 도크 격자 이동 감지: 기대=(${expected.dockColumn},${expected.dockRow}), 실제=(${actual.dockColumn},${actual.dockRow})`,
      );
    }
    const drift = Math.max(
      Math.abs(actual.dockXpx - expected.dockXpx),
      Math.abs(actual.dockYpx - expected.dockYpx),
    );
    if (drift > maxCoordinateDriftPx) {
      maxCoordinateDriftPx = drift;
    }
    if (drift > 0) {
      violations.push(
        `슬롯 ${expected.id} 좌표 이탈(${drift}px): 기대=(${expected.dockXpx},${expected.dockYpx}), 실제=(${actual.dockXpx},${actual.dockYpx})`,
      );
    }
    if (!actual.anchorLocked) {
      violations.push(`슬롯 ${expected.id}의 anchorLocked 잠금이 해제되었습니다.`);
    }
  }

  const contextActionCount = contextSlotRow ? contextSlotRow.actions.length : 0;
  if (contextSlotRow && contextActionCount > MAX_CONTEXT_SLOT_ACTIONS) {
    violations.push(
      `단 1줄 맥락 슬롯 액션이 최대 ${MAX_CONTEXT_SLOT_ACTIONS}개를 초과했습니다(현재 ${contextActionCount}개).`,
    );
  }

  const report: AnchoredInvariantReport = {
    valid: violations.length === 0,
    violations,
    checkedSlotCount: candidateSlots.length,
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
}): AnchoredWorkspaceSnapshot {
  const { proficiency, selectionTarget } = input;
  const targetTool = TARGET_PRIMARY_TOOL_MAP[selectionTarget];
  const activeToolId = input.activeToolId ?? targetTool;

  const anchoredTools: readonly RenderedAnchoredToolSlot[] = ANCHORED_CORE_TOOL_SLOTS.map(
    (slot) => ({
      ...slot,
      active: slot.id === activeToolId,
      emphasizedForTarget: slot.id === targetTool,
      detailHintKo: `${slot.plainHintKo} (${PROFICIENCY_TOOL_NOTE[proficiency]})`,
    }),
  );

  const rank = PROFICIENCY_RANK[proficiency];
  const filteredActions = CONTEXT_ACTIONS_BY_TARGET[selectionTarget]
    .filter((action) => PROFICIENCY_RANK[action.minProficiency] <= rank)
    .slice(0, MAX_CONTEXT_SLOT_ACTIONS);

  const contextSlotRow: ContextualActionRow = {
    selectionTarget,
    targetLabelKo: TARGET_LABEL_MAP[selectionTarget],
    anchorOffsetPx: TARGET_ANCHOR_OFFSET_MAP[selectionTarget],
    maxActions: MAX_CONTEXT_SLOT_ACTIONS,
    actions: filteredActions,
  };

  const invariantReport = assertAnchoredToolSlotsInvariant(anchoredTools, contextSlotRow);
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

const HANGUL_CHOSEONG = [
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ",
  "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

const CHOSEONG_SET = new Set<string>(HANGUL_CHOSEONG);

export function extractKoreanChoseong(text: string): string {
  let result = "";
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const idx = Math.floor((code - 0xac00) / 588);
      result += HANGUL_CHOSEONG[idx] ?? "";
    } else if (CHOSEONG_SET.has(ch)) {
      result += ch;
    } else if (/[a-zA-Z0-9]/.test(ch)) {
      result += ch.toLowerCase();
    }
  }
  return result;
}

function isPureChoseongQuery(compact: string): boolean {
  if (compact.length === 0) return false;
  for (const ch of compact) {
    if (!CHOSEONG_SET.has(ch)) return false;
  }
  return true;
}

export function searchMasterAtlas(query: string): readonly AtlasSearchHit[] {
  const normalized = query.trim().toLowerCase();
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

  const compactQuery = normalized.replace(/\s+/g, "");
  const choseongMode = isPureChoseongQuery(compactQuery);
  const hits: AtlasSearchHit[] = [];

  for (const stage of WORKFLOW_SEVEN_STAGE_ATLAS) {
    for (const capability of stage.capabilities) {
      if (choseongMode) {
        const nameChoseong = extractKoreanChoseong(capability.nameKo);
        const keywordChoseong = capability.keywords.map(extractKoreanChoseong);
        const stageChoseong = extractKoreanChoseong(`${stage.titleKo}${stage.subtitleKo}`);

        if (nameChoseong.includes(compactQuery)) {
          hits.push({ stage, capability, matchType: "choseong", score: 100 });
        } else if (keywordChoseong.some((item) => item.includes(compactQuery))) {
          hits.push({ stage, capability, matchType: "choseong", score: 85 });
        } else if (stageChoseong.includes(compactQuery)) {
          hits.push({ stage, capability, matchType: "choseong", score: 70 });
        }
        continue;
      }

      const nameLower = capability.nameKo.toLowerCase();
      const summaryLower = capability.plainSummaryKo.toLowerCase();
      const stageLower = `${stage.titleKo} ${stage.subtitleKo}`.toLowerCase();
      if (nameLower.includes(normalized)) {
        hits.push({ stage, capability, matchType: "exact-name", score: 100 });
      } else if (capability.keywords.some((kw) => kw.toLowerCase().includes(normalized))) {
        hits.push({ stage, capability, matchType: "keyword", score: 85 });
      } else if (summaryLower.includes(normalized) || stageLower.includes(normalized)) {
        hits.push({ stage, capability, matchType: "plain-text", score: 70 });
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
  if (!nextUnfinished) {
    throw new Error("WORKFLOW_SEVEN_STAGE_ATLAS가 비어 있습니다.");
  }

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
