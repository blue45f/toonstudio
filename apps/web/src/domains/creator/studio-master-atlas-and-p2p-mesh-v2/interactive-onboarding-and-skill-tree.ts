/**
 * ToonStudio 60초 레벨-1 스타터 컷(닌텐도 기승전결) · 3지선다 인식 선택기 · 2분 스킬트리 원장 엔진.
 *
 * - 강제 모달/툴팁 팝업 0건(forcedPopupCount === 0)을 보장한다.
 * - 모든 진척 상태는 브라우저 웹 스토리지 없이 순수 인메모리 원장으로만 관리한다.
 */

import {
  INSTANT_PRACTICE_SANDBOXES,
  LEVEL1_STARTER_BEATS,
  MICRO_CHALLENGE_SKILL_TREE,
  STARTER_CAMERA_ANGLE_LABELS,
  THREE_CHOICE_VISUAL_PRESETS,
  type InstantPracticeSandbox,
  type Level1BeatDefinition,
  type Level1BeatId,
  type MicroChallengeNode,
  type StarterCameraAngleId,
  type ThreeChoiceCategoryId,
  type ThreeChoiceCategorySpec,
  type ThreeChoiceOptionId,
  type ThreeChoiceVisualOption,
} from "./onboarding-skill-tree-catalog";

export {
  INSTANT_PRACTICE_SANDBOXES,
  LEVEL1_STARTER_BEATS,
  MICRO_CHALLENGE_SKILL_TREE,
  STARTER_CAMERA_ANGLE_LABELS,
  THREE_CHOICE_VISUAL_PRESETS,
  type InstantPracticeSandbox,
  type Level1BeatDefinition,
  type Level1BeatId,
  type MicroChallengeNode,
  type StarterCameraAngleId,
  type ThreeChoiceCategoryId,
  type ThreeChoiceCategorySpec,
  type ThreeChoiceOptionId,
  type ThreeChoiceVisualOption,
};

export interface Level1BeatRecord {
  readonly completed: boolean;
  readonly elapsedSeconds: number;
  readonly summaryKo: string;
}

export interface Level1StarterCutState {
  readonly forcedPopupCount: 0;
  readonly totalBudgetSeconds: 60;
  readonly dismissed: boolean;
  readonly beats: Readonly<Record<Level1BeatId, Level1BeatRecord>>;
  readonly strokePointCount: number;
  readonly strokePathLengthPx: number;
  readonly dialogueText: string;
  readonly selectedCameraAngle: StarterCameraAngleId | null;
  readonly savedCutId: string | null;
  readonly totalElapsedSeconds: number;
}

export type Level1GestureInput =
  | {
      readonly kind: "draw-stroke";
      readonly strokePointCount: number;
      readonly pathLengthPx: number;
      readonly elapsedSeconds: number;
    }
  | {
      readonly kind: "insert-dialogue";
      readonly text: string;
      readonly elapsedSeconds: number;
    }
  | {
      readonly kind: "select-bg3d-angle";
      readonly angleId: StarterCameraAngleId;
      readonly elapsedSeconds: number;
    }
  | {
      readonly kind: "save-vertical-preview";
      readonly cutLabel?: string;
      readonly elapsedSeconds: number;
    };

export interface Level1Evaluation {
  readonly completedBeatCount: number;
  readonly totalBeatCount: 4;
  readonly progressPercent: number;
  readonly activeBeat: Level1BeatDefinition | null;
  readonly isCutComplete: boolean;
  readonly completedWithin60s: boolean;
  readonly remainingBudgetSeconds: number;
  readonly forcedPopupCount: 0;
  readonly statusMessageKo: string;
}

export type MicroChallengeStatus =
  | "available"
  | "in-progress"
  | "completed"
  | "skipped"
  | "paused";

export interface MicroChallengeLedgerEntry {
  readonly status: MicroChallengeStatus;
  readonly elapsedSeconds: number;
  readonly attempts: number;
}

export type SkillTreeLedger = Readonly<Record<string, MicroChallengeLedgerEntry>>;

function clampPositiveSeconds(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(600, Math.round(value * 10) / 10);
}

function computeTotalBeatSeconds(beats: Readonly<Record<Level1BeatId, Level1BeatRecord>>): number {
  const sum =
    beats["ki-first-stroke"].elapsedSeconds +
    beats["sho-dialogue-line"].elapsedSeconds +
    beats["ten-bg3d-angle"].elapsedSeconds +
    beats["ketsu-vertical-preview-save"].elapsedSeconds;
  return Math.round(sum * 10) / 10;
}

export function createLevel1StarterCutState(): Level1StarterCutState {
  return {
    forcedPopupCount: 0,
    totalBudgetSeconds: 60,
    dismissed: false,
    beats: {
      "ki-first-stroke": { completed: false, elapsedSeconds: 0, summaryKo: "대기 중" },
      "sho-dialogue-line": { completed: false, elapsedSeconds: 0, summaryKo: "대기 중" },
      "ten-bg3d-angle": { completed: false, elapsedSeconds: 0, summaryKo: "대기 중" },
      "ketsu-vertical-preview-save": { completed: false, elapsedSeconds: 0, summaryKo: "대기 중" },
    },
    strokePointCount: 0,
    strokePathLengthPx: 0,
    dialogueText: "",
    selectedCameraAngle: null,
    savedCutId: null,
    totalElapsedSeconds: 0,
  };
}

export function recordLevel1Gesture(
  state: Level1StarterCutState,
  gesture: Level1GestureInput,
): { readonly nextState: Level1StarterCutState; readonly accepted: boolean; readonly feedbackKo: string } {
  const stepSeconds = clampPositiveSeconds(gesture.elapsedSeconds);

  if (gesture.kind === "draw-stroke") {
    const validStroke =
      Number.isFinite(gesture.strokePointCount) &&
      Number.isFinite(gesture.pathLengthPx) &&
      gesture.strokePointCount >= 2 &&
      gesture.pathLengthPx >= 24;
    if (!validStroke) {
      return {
        nextState: state,
        accepted: false,
        feedbackKo: "조금만 더 길게(24px 이상) 선을 그으면 첫 단계가 완료됩니다.",
      };
    }
    const nextBeats = {
      ...state.beats,
      "ki-first-stroke": {
        completed: true,
        elapsedSeconds: stepSeconds,
        summaryKo: `선화 완료 (${Math.round(gesture.pathLengthPx)}px)`,
      },
    };
    return {
      nextState: {
        ...state,
        beats: nextBeats,
        strokePointCount: Math.round(gesture.strokePointCount),
        strokePathLengthPx: Math.round(gesture.pathLengthPx),
        totalElapsedSeconds: computeTotalBeatSeconds(nextBeats),
      },
      accepted: true,
      feedbackKo: "기(起) 완료 — 첫 선이 잡혔습니다. 이제 말풍선 대사 한 줄을 넣어 보세요.",
    };
  }

  if (gesture.kind === "insert-dialogue") {
    const trimmed = gesture.text.trim();
    if (trimmed.length < 2) {
      return {
        nextState: state,
        accepted: false,
        feedbackKo: "대사를 2자 이상 입력하면 말풍선이 컷에 올라갑니다.",
      };
    }
    const nextBeats = {
      ...state.beats,
      "sho-dialogue-line": {
        completed: true,
        elapsedSeconds: stepSeconds,
        summaryKo: `대사 배치 ("${trimmed.slice(0, 18)}")`,
      },
    };
    return {
      nextState: {
        ...state,
        beats: nextBeats,
        dialogueText: trimmed,
        totalElapsedSeconds: computeTotalBeatSeconds(nextBeats),
      },
      accepted: true,
      feedbackKo: "승(承) 완료 — 대사가 놓였습니다. 3D 배경 앵글을 한 번 눌러 보세요.",
    };
  }

  if (gesture.kind === "select-bg3d-angle") {
    const label = STARTER_CAMERA_ANGLE_LABELS[gesture.angleId];
    const nextBeats = {
      ...state.beats,
      "ten-bg3d-angle": { completed: true, elapsedSeconds: stepSeconds, summaryKo: label },
    };
    return {
      nextState: {
        ...state,
        beats: nextBeats,
        selectedCameraAngle: gesture.angleId,
        totalElapsedSeconds: computeTotalBeatSeconds(nextBeats),
      },
      accepted: true,
      feedbackKo: `전(轉) 완료 — ${label}이 적용되었습니다. 세로 컷을 저장해 마무리하세요.`,
    };
  }

  const prerequisitesMet =
    state.beats["ki-first-stroke"].completed &&
    state.beats["sho-dialogue-line"].completed &&
    state.beats["ten-bg3d-angle"].completed;
  if (!prerequisitesMet) {
    return {
      nextState: state,
      accepted: false,
      feedbackKo: "선 긋기·대사·3D 앵글을 먼저 끝낸 뒤 세로 컷을 저장할 수 있습니다.",
    };
  }

  const cutTag = (gesture.cutLabel?.trim() || "level1-cut-01").replace(/[^a-zA-Z0-9가-힣-_]/g, "");
  const savedCutId = `starter-${cutTag || "cut-01"}-${state.selectedCameraAngle ?? "eye"}`;
  const nextBeats = {
    ...state.beats,
    "ketsu-vertical-preview-save": {
      completed: true,
      elapsedSeconds: stepSeconds,
      summaryKo: `저장 완료 (${savedCutId})`,
    },
  };
  const totalElapsedSeconds = computeTotalBeatSeconds(nextBeats);
  return {
    nextState: { ...state, beats: nextBeats, savedCutId, totalElapsedSeconds },
    accepted: true,
    feedbackKo:
      totalElapsedSeconds <= 60
        ? `결(結) 완료 — ${totalElapsedSeconds.toFixed(1)}초 만에 첫 웹툰 1컷을 완성했습니다.`
        : `결(結) 완료 — 첫 웹툰 1컷을 저장했습니다(${totalElapsedSeconds.toFixed(1)}초).`,
  };
}

export function evaluateLevel1StarterCut(state: Level1StarterCutState): Level1Evaluation {
  let completedBeatCount = 0;
  let activeBeat: Level1BeatDefinition | null = null;

  for (const beat of LEVEL1_STARTER_BEATS) {
    if (state.beats[beat.id].completed) {
      completedBeatCount += 1;
    } else if (!activeBeat) {
      activeBeat = beat;
    }
  }

  const isCutComplete = completedBeatCount === 4 && state.savedCutId !== null;
  const completedWithin60s = isCutComplete && state.totalElapsedSeconds <= state.totalBudgetSeconds;
  const remainingBudgetSeconds = Math.max(
    0,
    Math.round((state.totalBudgetSeconds - state.totalElapsedSeconds) * 10) / 10,
  );

  return {
    completedBeatCount,
    totalBeatCount: 4,
    progressPercent: Math.round((completedBeatCount / 4) * 100),
    activeBeat,
    isCutComplete,
    completedWithin60s,
    remainingBudgetSeconds,
    forcedPopupCount: 0,
    statusMessageKo: isCutComplete
      ? `첫 컷 완성 (${state.totalElapsedSeconds.toFixed(1)}초 / 목표 60초)`
      : activeBeat
        ? `${activeBeat.kishotenketsuKo} · ${activeBeat.titleKo}: ${activeBeat.actionPromptKo}`
        : "첫 컷 준비 완료",
  };
}

export class Level1StarterCutEngine {
  private state: Level1StarterCutState;

  public constructor(initialState?: Level1StarterCutState) {
    this.state = initialState ?? createLevel1StarterCutState();
  }

  public getState(): Level1StarterCutState {
    return this.state;
  }

  public evaluate(): Level1Evaluation {
    return evaluateLevel1StarterCut(this.state);
  }

  public applyGesture(gesture: Level1GestureInput): {
    readonly accepted: boolean;
    readonly feedbackKo: string;
    readonly evaluation: Level1Evaluation;
  } {
    const result = recordLevel1Gesture(this.state, gesture);
    this.state = result.nextState;
    return {
      accepted: result.accepted,
      feedbackKo: result.feedbackKo,
      evaluation: evaluateLevel1StarterCut(this.state),
    };
  }

  public reset(): Level1StarterCutState {
    this.state = createLevel1StarterCutState();
    return this.state;
  }
}

export function resolveThreeChoiceVisualRecognition(
  categoryId: ThreeChoiceCategoryId,
  optionId: ThreeChoiceOptionId,
): {
  readonly category: ThreeChoiceCategorySpec;
  readonly selected: ThreeChoiceVisualOption;
  readonly appliedSummaryKo: string;
} {
  const category =
    THREE_CHOICE_VISUAL_PRESETS.find((item) => item.id === categoryId) ??
    THREE_CHOICE_VISUAL_PRESETS[0];
  if (!category) {
    throw new Error("3지선다 프리셋 카탈로그가 비어 있습니다.");
  }
  const selected =
    category.options.find((opt) => opt.id === optionId) ?? category.options[0];
  return {
    category,
    selected,
    appliedSummaryKo: `${category.titleKo} → "${selected.labelKo}" 적용: ${selected.plainOutcomeKo}`,
  };
}

export function validateSkillTreeDag(
  nodes: readonly MicroChallengeNode[] = MICRO_CHALLENGE_SKILL_TREE,
): { readonly valid: boolean; readonly issues: readonly string[] } {
  const issues: string[] = [];
  const nodeMap = new Map<string, MicroChallengeNode>();

  for (const node of nodes) {
    if (nodeMap.has(node.id)) {
      issues.push(`중복 챌린지 ID: ${node.id}`);
    }
    nodeMap.set(node.id, node);
  }
  for (const node of nodes) {
    for (const prereq of node.prerequisites) {
      if (!nodeMap.has(prereq)) {
        issues.push(`${node.id}의 선행 챌린지(${prereq})가 존재하지 않습니다.`);
      }
    }
  }

  const color = new Map<string, 0 | 1 | 2>();
  const dfs = (id: string): boolean => {
    color.set(id, 1);
    const node = nodeMap.get(id);
    if (node) {
      for (const prereq of node.prerequisites) {
        const state = color.get(prereq) ?? 0;
        if (state === 1) {
          issues.push(`순환 참조 감지: ${id} -> ${prereq}`);
          return true;
        }
        if (state === 0 && dfs(prereq)) return true;
      }
    }
    color.set(id, 2);
    return false;
  };

  for (const node of nodes) {
    if ((color.get(node.id) ?? 0) === 0) dfs(node.id);
  }

  return { valid: issues.length === 0, issues };
}

export function createSkillTreeLedger(
  nodes: readonly MicroChallengeNode[] = MICRO_CHALLENGE_SKILL_TREE,
): SkillTreeLedger {
  const entries: Record<string, MicroChallengeLedgerEntry> = {};
  for (const node of nodes) {
    entries[node.id] = { status: "available", elapsedSeconds: 0, attempts: 0 };
  }
  return entries;
}

export function isChallengeRecommendedReady(
  ledger: SkillTreeLedger,
  node: MicroChallengeNode,
): boolean {
  return node.prerequisites.every((prereqId) => {
    const status = ledger[prereqId]?.status;
    return status === "completed" || status === "skipped";
  });
}

export function updateMicroChallengeStatus(
  ledger: SkillTreeLedger,
  challengeId: string,
  action: "start" | "complete" | "skip" | "pause" | "reset",
  elapsedSeconds = 0,
): SkillTreeLedger {
  const current = ledger[challengeId];
  if (!current) return ledger;
  const clamped = clampPositiveSeconds(elapsedSeconds);
  const nextEntry: MicroChallengeLedgerEntry =
    action === "start"
      ? { status: "in-progress", elapsedSeconds: current.elapsedSeconds, attempts: current.attempts + 1 }
      : action === "complete"
        ? { status: "completed", elapsedSeconds: clamped > 0 ? clamped : Math.max(current.elapsedSeconds, 90), attempts: Math.max(1, current.attempts) }
        : action === "skip"
          ? { status: "skipped", elapsedSeconds: current.elapsedSeconds, attempts: current.attempts }
          : action === "pause"
            ? { status: "paused", elapsedSeconds: clamped > 0 ? clamped : current.elapsedSeconds, attempts: Math.max(1, current.attempts) }
            : { status: "available", elapsedSeconds: 0, attempts: 0 };

  return { ...ledger, [challengeId]: nextEntry };
}

export function summarizeSkillTreeLedger(
  ledger: SkillTreeLedger,
  nodes: readonly MicroChallengeNode[] = MICRO_CHALLENGE_SKILL_TREE,
): {
  readonly total: number;
  readonly completedCount: number;
  readonly skippedCount: number;
  readonly inProgressCount: number;
  readonly pausedCount: number;
  readonly completionPercent: number;
  readonly nextSuggestedNode: MicroChallengeNode | null;
} {
  let completedCount = 0;
  let skippedCount = 0;
  let inProgressCount = 0;
  let pausedCount = 0;

  for (const node of nodes) {
    const status = ledger[node.id]?.status ?? "available";
    if (status === "completed") completedCount += 1;
    else if (status === "skipped") skippedCount += 1;
    else if (status === "in-progress") inProgressCount += 1;
    else if (status === "paused") pausedCount += 1;
  }

  const nextSuggestedNode =
    nodes.find((node) => {
      const status = ledger[node.id]?.status ?? "available";
      return (
        (status === "available" || status === "paused" || status === "in-progress") &&
        isChallengeRecommendedReady(ledger, node)
      );
    }) ?? null;

  return {
    total: nodes.length,
    completedCount,
    skippedCount,
    inProgressCount,
    pausedCount,
    completionPercent: nodes.length === 0 ? 0 : Math.round((completedCount / nodes.length) * 100),
    nextSuggestedNode,
  };
}
