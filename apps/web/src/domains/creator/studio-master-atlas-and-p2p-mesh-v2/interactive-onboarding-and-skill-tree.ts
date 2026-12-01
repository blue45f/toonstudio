/**
 * ToonStudio 60초 레벨-1 스타터 컷(닌텐도 기승전결) · 3지선다 인식 선택기 · 2분 스킬트리 원장 엔진.
 *
 * - 강제 모달/툴팁 팝업 0건(forcedPopupCount === 0)을 보장한다.
 * - Level1StarterCutEngine은 실측 시계(performance.now 또는 주입 시계) 기반 누적 경과 시간을
 *   기록하며, 4단계 완료 후 상태를 잠그고 angleId 화이트리스트를 검증한다.
 * - validateSkillTreeDag는 반복형 Kahn 위상정렬 알고리즘으로 구현하며 원장 생성/요약 시 자동 검증한다.
 * - 모든 진척 상태는 브라우저 웹 스토리지 없이 프로토타입 안전 인메모리 원장으로만 관리한다.
 */

import { isSafeIdentifier } from "./p2p-crypto-primitives";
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
  readonly completedLocked: boolean;
  readonly startedAtMs: number;
  readonly lastGestureAtMs: number;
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
    }
  | {
      readonly kind: "insert-dialogue";
      readonly text: string;
    }
  | {
      readonly kind: "select-bg3d-angle";
      readonly angleId: StarterCameraAngleId;
    }
  | {
      readonly kind: "save-vertical-preview";
      readonly cutLabel?: string;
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

export type MonotonicClockMs = () => number;

function defaultNowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function clampSeconds(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(3600, Math.round(value * 10) / 10);
}

function readMeasuredTiming(
  state: Level1StarterCutState,
  nowMs: MonotonicClockMs,
): { readonly currentMs: number; readonly stepSeconds: number; readonly totalElapsedSeconds: number } {
  const rawNow = nowMs();
  const currentMs = Number.isFinite(rawNow) && rawNow >= state.lastGestureAtMs ? rawNow : state.lastGestureAtMs;
  const stepSeconds = clampSeconds((currentMs - state.lastGestureAtMs) / 1000);
  const measuredTotal = clampSeconds((currentMs - state.startedAtMs) / 1000);
  const totalElapsedSeconds = Math.max(state.totalElapsedSeconds, measuredTotal);
  return { currentMs, stepSeconds, totalElapsedSeconds };
}

export function createLevel1StarterCutState(nowMs: MonotonicClockMs = defaultNowMs): Level1StarterCutState {
  const rawStart = nowMs();
  const startedAtMs = Number.isFinite(rawStart) ? rawStart : 0;
  return {
    forcedPopupCount: 0,
    totalBudgetSeconds: 60,
    dismissed: false,
    completedLocked: false,
    startedAtMs,
    lastGestureAtMs: startedAtMs,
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
  nowMs: MonotonicClockMs = defaultNowMs,
): { readonly nextState: Level1StarterCutState; readonly accepted: boolean; readonly feedbackKo: string } {
  if (state.completedLocked) {
    return {
      nextState: state,
      accepted: false,
      feedbackKo: "첫 컷이 이미 완료되어 잠겨 있습니다. 다시 체험하려면 초기화를 눌러 주세요.",
    };
  }

  const timing = readMeasuredTiming(state, nowMs);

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
        elapsedSeconds: timing.stepSeconds,
        summaryKo: `선화 완료 (${Math.round(gesture.pathLengthPx)}px)`,
      },
    };
    return {
      nextState: {
        ...state,
        lastGestureAtMs: timing.currentMs,
        beats: nextBeats,
        strokePointCount: Math.round(gesture.strokePointCount),
        strokePathLengthPx: Math.round(gesture.pathLengthPx),
        totalElapsedSeconds: timing.totalElapsedSeconds,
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
        elapsedSeconds: timing.stepSeconds,
        summaryKo: `대사 배치 ("${trimmed.slice(0, 18)}")`,
      },
    };
    return {
      nextState: {
        ...state,
        lastGestureAtMs: timing.currentMs,
        beats: nextBeats,
        dialogueText: trimmed,
        totalElapsedSeconds: timing.totalElapsedSeconds,
      },
      accepted: true,
      feedbackKo: "승(承) 완료 — 대사가 놓였습니다. 3D 배경 앵글을 한 번 눌러 보세요.",
    };
  }

  if (gesture.kind === "select-bg3d-angle") {
    if (!Object.hasOwn(STARTER_CAMERA_ANGLE_LABELS, gesture.angleId)) {
      return {
        nextState: state,
        accepted: false,
        feedbackKo: "허용되지 않은 3D 카메라 앵글 프리셋입니다.",
      };
    }
    const label = STARTER_CAMERA_ANGLE_LABELS[gesture.angleId];
    const nextBeats = {
      ...state.beats,
      "ten-bg3d-angle": { completed: true, elapsedSeconds: timing.stepSeconds, summaryKo: label },
    };
    return {
      nextState: {
        ...state,
        lastGestureAtMs: timing.currentMs,
        beats: nextBeats,
        selectedCameraAngle: gesture.angleId,
        totalElapsedSeconds: timing.totalElapsedSeconds,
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
      elapsedSeconds: timing.stepSeconds,
      summaryKo: `저장 완료 (${savedCutId})`,
    },
  };
  return {
    nextState: {
      ...state,
      completedLocked: true,
      lastGestureAtMs: timing.currentMs,
      beats: nextBeats,
      savedCutId,
      totalElapsedSeconds: timing.totalElapsedSeconds,
    },
    accepted: true,
    feedbackKo:
      timing.totalElapsedSeconds <= 60
        ? `결(結) 완료 — ${timing.totalElapsedSeconds.toFixed(1)}초 만에 첫 웹툰 1컷을 완성했습니다.`
        : `결(結) 완료 — 첫 웹툰 1컷을 저장했습니다(${timing.totalElapsedSeconds.toFixed(1)}초).`,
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
  private readonly nowMs: MonotonicClockMs;

  public constructor(options?: {
    readonly initialState?: Level1StarterCutState;
    readonly nowMs?: MonotonicClockMs;
  }) {
    this.nowMs = options?.nowMs ?? defaultNowMs;
    this.state = options?.initialState ?? createLevel1StarterCutState(this.nowMs);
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
    const result = recordLevel1Gesture(this.state, gesture, this.nowMs);
    this.state = result.nextState;
    return {
      accepted: result.accepted,
      feedbackKo: result.feedbackKo,
      evaluation: evaluateLevel1StarterCut(this.state),
    };
  }

  public reset(): Level1StarterCutState {
    this.state = createLevel1StarterCutState(this.nowMs);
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
  if (!category) throw new Error("3지선다 프리셋 카탈로그가 비어 있습니다.");
  const selected = category.options.find((opt) => opt.id === optionId) ?? category.options[0];
  return {
    category,
    selected,
    appliedSummaryKo: `${category.titleKo} → "${selected.labelKo}" 적용: ${selected.plainOutcomeKo}`,
  };
}

/**
 * 반복형 Kahn 위상정렬 알고리즘으로 스킬트리 DAG의 무결성(중복·누락·순환·프로토타입 키)을 검증한다.
 */
export function validateSkillTreeDag(
  nodes: readonly MicroChallengeNode[] = MICRO_CHALLENGE_SKILL_TREE,
): { readonly valid: boolean; readonly issues: readonly string[]; readonly topologicalOrder: readonly string[] } {
  const issues: string[] = [];
  const nodeMap = new Map<string, MicroChallengeNode>();
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const node of nodes) {
    if (!isSafeIdentifier(node.id)) {
      issues.push(`안전하지 않은 챌린지 ID: ${node.id}`);
      continue;
    }
    if (nodeMap.has(node.id)) {
      issues.push(`중복 챌린지 ID: ${node.id}`);
      continue;
    }
    nodeMap.set(node.id, node);
    inDegree.set(node.id, 0);
    dependents.set(node.id, []);
  }

  for (const node of nodeMap.values()) {
    const seenPrereq = new Set<string>();
    for (const prereq of node.prerequisites) {
      if (!nodeMap.has(prereq)) {
        issues.push(`${node.id}의 선행 챌린지(${prereq})가 존재하지 않습니다.`);
        continue;
      }
      if (seenPrereq.has(prereq)) continue;
      seenPrereq.add(prereq);
      inDegree.set(node.id, (inDegree.get(node.id) ?? 0) + 1);
      dependents.get(prereq)?.push(node.id);
    }
  }

  const queue: string[] = [];
  for (const [id, degree] of inDegree.entries()) {
    if (degree === 0) queue.push(id);
  }

  const topologicalOrder: string[] = [];
  let head = 0;
  while (head < queue.length) {
    const currentId = queue[head];
    head += 1;
    if (!currentId) continue;
    topologicalOrder.push(currentId);
    for (const nextId of dependents.get(currentId) ?? []) {
      const nextDeg = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg === 0) queue.push(nextId);
    }
  }

  if (topologicalOrder.length !== nodeMap.size) {
    const cyclicIds = [...nodeMap.keys()].filter((id) => (inDegree.get(id) ?? 0) > 0);
    issues.push(`순환 참조 감지: ${cyclicIds.join(", ")}`);
  }

  return { valid: issues.length === 0, issues, topologicalOrder };
}

function createNullProtoLedger(
  source?: Readonly<Record<string, MicroChallengeLedgerEntry>>,
): Record<string, MicroChallengeLedgerEntry> {
  const target = Object.create(null) as Record<string, MicroChallengeLedgerEntry>;
  if (source) {
    for (const key of Object.keys(source)) {
      const entry = source[key];
      if (entry) target[key] = entry;
    }
  }
  return target;
}

export function createSkillTreeLedger(
  nodes: readonly MicroChallengeNode[] = MICRO_CHALLENGE_SKILL_TREE,
): SkillTreeLedger {
  const dag = validateSkillTreeDag(nodes);
  if (!dag.valid) {
    throw new Error(`유효하지 않은 스킬트리 DAG: ${dag.issues.join(" | ")}`);
  }
  const entries = createNullProtoLedger();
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
    if (!Object.hasOwn(ledger, prereqId)) return false;
    const status = ledger[prereqId]?.status;
    return status === "completed" || status === "skipped";
  });
}

export function tryUpdateMicroChallengeStatus(
  ledger: SkillTreeLedger,
  challengeId: string,
  action: "start" | "complete" | "skip" | "pause" | "reset",
  elapsedSeconds = 0,
  nodes: readonly MicroChallengeNode[] = MICRO_CHALLENGE_SKILL_TREE,
): { readonly ok: boolean; readonly ledger: SkillTreeLedger; readonly reasonKo: string | null } {
  if (!isSafeIdentifier(challengeId) || !Object.hasOwn(ledger, challengeId)) {
    return { ok: false, ledger, reasonKo: `존재하지 않는 챌린지 ID입니다: ${challengeId}` };
  }
  const current = ledger[challengeId];
  const node = nodes.find((item) => item.id === challengeId);
  if (!current || !node) {
    return { ok: false, ledger, reasonKo: `챌린지 정의를 찾을 수 없습니다: ${challengeId}` };
  }

  const prereqsReady = isChallengeRecommendedReady(ledger, node);
  if ((action === "start" || action === "complete") && !prereqsReady) {
    return {
      ok: false,
      ledger,
      reasonKo: "선행 챌린지를 먼저 완료하거나 건너뛴 뒤 진행할 수 있습니다.",
    };
  }
  if (action === "pause" && current.status !== "in-progress") {
    return {
      ok: false,
      ledger,
      reasonKo: "진행 중(in-progress) 상태인 챌린지만 일시 중단할 수 있습니다.",
    };
  }
  if (action === "skip" && current.status === "completed") {
    return {
      ok: false,
      ledger,
      reasonKo: "이미 완료한 챌린지는 건너뛰기 상태로 덮어쓸 수 없습니다.",
    };
  }
  if (action === "start" && current.status === "completed") {
    return {
      ok: false,
      ledger,
      reasonKo: "이미 완료한 챌린지입니다. 다시 하려면 reset 후 시작하세요.",
    };
  }

  const clamped = clampSeconds(elapsedSeconds);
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

  const nextLedger = createNullProtoLedger(ledger);
  nextLedger[challengeId] = nextEntry;
  return { ok: true, ledger: nextLedger, reasonKo: null };
}

export function updateMicroChallengeStatus(
  ledger: SkillTreeLedger,
  challengeId: string,
  action: "start" | "complete" | "skip" | "pause" | "reset",
  elapsedSeconds = 0,
  options?: { readonly strict?: boolean; readonly nodes?: readonly MicroChallengeNode[] },
): SkillTreeLedger {
  const result = tryUpdateMicroChallengeStatus(
    ledger,
    challengeId,
    action,
    elapsedSeconds,
    options?.nodes ?? MICRO_CHALLENGE_SKILL_TREE,
  );
  if (!result.ok && options?.strict) {
    throw new RangeError(result.reasonKo ?? "유효하지 않은 챌린지 상태 전이입니다.");
  }
  return result.ledger;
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
  const dag = validateSkillTreeDag(nodes);
  if (!dag.valid) {
    throw new Error(`유효하지 않은 스킬트리 DAG: ${dag.issues.join(" | ")}`);
  }

  let completedCount = 0;
  let skippedCount = 0;
  let inProgressCount = 0;
  let pausedCount = 0;

  for (const node of nodes) {
    const status = Object.hasOwn(ledger, node.id) ? (ledger[node.id]?.status ?? "available") : "available";
    if (status === "completed") completedCount += 1;
    else if (status === "skipped") skippedCount += 1;
    else if (status === "in-progress") inProgressCount += 1;
    else if (status === "paused") pausedCount += 1;
  }

  const nextSuggestedNode =
    nodes.find((node) => {
      const status = Object.hasOwn(ledger, node.id) ? (ledger[node.id]?.status ?? "available") : "available";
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
