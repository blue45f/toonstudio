/**
 * Track-12: 비침해 실시간 AI 멘토(Whisper Coach), 다음 최적 단계 컷 나침반,
 * 및 반복 작업 자율 매크로 진화(undo/redo 반영·무결성 검증 승인 필수) 엔진.
 */

import { deterministicFnv1aHex, deterministicSha256Hex } from "./deterministic-hash-utils";

export { deterministicFnv1aHex, deterministicSha256Hex } from "./deterministic-hash-utils";

export type WhisperHintSeverity = "high" | "medium" | "gentle";
export type CutWorkflowStage =
  | "rough"
  | "lineart"
  | "flat-color"
  | "shading"
  | "lettering"
  | "final-check";

export interface WhisperCutCanvasSnapshot {
  readonly cutId: string;
  readonly stage: CutWorkflowStage;
  readonly lineartOpenGapCount: number;
  readonly hasFillAttempted: boolean;
  readonly minOledContrastRatio: number;
  readonly speechBalloonCount: number;
  readonly balloonPaddingPx: number;
  readonly ungroupedLayerCount: number;
  readonly bgCharLightnessDelta: number;
}

export interface CommandLogEntry {
  readonly commandId: string;
  readonly labelKo: string;
  readonly timestampMs: number;
  readonly durationMs: number;
}

export interface WhisperCoachCooldownState {
  readonly nowMs: number;
  readonly dismissedRuleIds?: readonly string[];
  readonly lastShownAtByRuleId?: Readonly<Record<string, number>>;
  readonly minCooldownMs?: number;
}

export interface WhisperCoachInput {
  readonly cutState: WhisperCutCanvasSnapshot;
  readonly recentCommands?: readonly CommandLogEntry[];
  readonly cooldownState?: WhisperCoachCooldownState;
  readonly maxHintsPerPass?: number;
}

export interface WhisperCoachHint {
  readonly ruleId: string;
  readonly severity: WhisperHintSeverity;
  readonly titleKo: string;
  readonly detailKo: string;
  readonly actionLabelKo: string;
  readonly targetCommandId: string;
  readonly dismissible: true;
  readonly blocking: false;
}

export interface NextBestStepCompass {
  readonly cutId: string;
  readonly currentStage: CutWorkflowStage;
  readonly nextStage: CutWorkflowStage;
  readonly headlineKo: string;
  readonly actionLabelKo: string;
  readonly targetCommandId: string;
  readonly estimatedMinutes: number;
}

export interface WhisperCoachResult {
  readonly hints: readonly WhisperCoachHint[];
  readonly suppressedByCooldownCount: number;
  readonly suppressedByDismissCount: number;
  readonly maxHintsBudget: number;
  readonly nextBestStep: NextBestStepCompass;
}

export type MacroApprovalStatus =
  | "pending-creator-approval"
  | "approved-by-creator"
  | "rejected-by-creator";

export interface MacroEvolutionOptions {
  readonly minSequenceLength?: number;
  readonly maxSequenceLength?: number;
  readonly minRepeats?: number;
  readonly maxProposals?: number;
  readonly expectedEpisodesPerMonth?: number;
}

export interface EvolvedMacroStep {
  readonly commandId: string;
  readonly labelKo: string;
}

export interface EvolvedMacroProposal {
  readonly macroId: string;
  readonly sha256Fingerprint: string;
  readonly fnv1aHex: string;
  readonly titleKo: string;
  readonly steps: readonly EvolvedMacroStep[];
  readonly sequenceLength: number;
  readonly repeatCount: number;
  readonly avgManualDurationMs: number;
  readonly estimatedSavedSecPerRun: number;
  readonly estimatedSavedSecPerEpisode: number;
  readonly estimateBasisLabelKo: "실측 로그 기반 추정";
  readonly isMeasuredLogEstimate: true;
  readonly requiresExplicitApproval: true;
  readonly autoExecuteAllowed: boolean;
  readonly approvalStatus: MacroApprovalStatus;
  readonly decidedAtMs: number | null;
  readonly integrityVerified: boolean;
}

export interface MacroEvolutionReport {
  readonly totalLogEntries: number;
  readonly analyzedLogEntries: number;
  readonly filteredNoiseEntries: number;
  readonly undoneEntriesRemoved: number;
  readonly effectiveActionCount: number;
  readonly proposals: readonly EvolvedMacroProposal[];
  readonly estimateBasisLabelKo: "실측 로그 기반 추정";
}

export const MAX_WHISPER_HINTS_PER_PASS = 2;
export const DEFAULT_WHISPER_COOLDOWN_MS = 180_000;
export const MACRO_MIN_NGRAM_LEN = 3;
export const MACRO_MAX_NGRAM_LEN = 7;
export const MACRO_MIN_REPEATS = 3;
export const MAX_MACRO_LOG_ENTRIES = 5_000;
const MAX_COMMAND_ID_LEN = 128;
const MAX_LABEL_KO_LEN = 80;
const MACRO_EXECUTION_OVERHEAD_MS = 250;
const MAX_STEP_DURATION_MS = 60_000;
const MIN_STEP_DURATION_MS = 50;

const UNDO_COMMANDS: ReadonlySet<string> = new Set(["studio.history.undo", "undo"]);
const REDO_COMMANDS: ReadonlySet<string> = new Set(["studio.history.redo", "redo"]);
const NOOP_NOISE_COMMANDS: ReadonlySet<string> = new Set([
  "studio.noop",
  "studio.viewport.pan",
  "studio.viewport.zoom-jitter",
  "studio.selection.cancel",
  "studio.cursor.idle",
  "noop",
]);

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function severityRank(severity: WhisperHintSeverity): number {
  return severity === "high" ? 3 : severity === "medium" ? 2 : 1;
}

function buildNextBestStepCompass(cut: WhisperCutCanvasSnapshot): NextBestStepCompass {
  const openGapCount = Number.isFinite(cut.lineartOpenGapCount) ? Math.floor(cut.lineartOpenGapCount) : 0;
  switch (cut.stage) {
    case "rough":
      return {
        cutId: cut.cutId,
        currentStage: "rough",
        nextStage: "lineart",
        headlineKo: "러프 구도가 잡혔으니 손떨림 보정으로 외곽선을 정리할 차례예요.",
        actionLabelKo: "손떨림 보정 켜고 선화 시작",
        targetCommandId: "studio.brush.stabilizer",
        estimatedMinutes: 8,
      };
    case "lineart":
      return {
        cutId: cut.cutId,
        currentStage: "lineart",
        nextStage: "flat-color",
        headlineKo:
          openGapCount >= 1
            ? "열린 선 틈새를 먼저 닫고 밑색을 채우면 수정이 확 줄어요."
            : "선화가 닫혀 있으니 밑색을 한 번에 채워 속도를 올려 보세요.",
        actionLabelKo: openGapCount >= 1 ? "선 틈새 닫고 채우기" : "선화 채색 시작",
        targetCommandId: openGapCount >= 1 ? "studio.layer.gap-close-fill" : "studio.fill.lineart-colorize",
        estimatedMinutes: 6,
      };
    case "flat-color":
      return {
        cutId: cut.cutId,
        currentStage: "flat-color",
        nextStage: "shading",
        headlineKo: "밑색 위로 그림자 클리핑 레이어를 얹어 입체감을 만들어 보세요.",
        actionLabelKo: "그림자 클리핑 레이어 추가",
        targetCommandId: "studio.layer.clip-shadow-multiply",
        estimatedMinutes: 7,
      };
    case "shading":
      return {
        cutId: cut.cutId,
        currentStage: "shading",
        nextStage: "lettering",
        headlineKo: "명암이 안정됐으니 얼굴을 피하는 안전 위치에 말풍선을 올려 보세요.",
        actionLabelKo: "말풍선 배치",
        targetCommandId: "studio.balloon.insert",
        estimatedMinutes: 4,
      };
    case "lettering":
      return {
        cutId: cut.cutId,
        currentStage: "lettering",
        nextStage: "final-check",
        headlineKo: "대사 배치가 끝났으니 독자 폰 화면 명암과 스크롤 속도를 확인해 보세요.",
        actionLabelKo: "독자 화면 명암 미리보기",
        targetCommandId: "studio.view.oled-contrast-check",
        estimatedMinutes: 3,
      };
    case "final-check":
      return {
        cutId: cut.cutId,
        currentStage: "final-check",
        nextStage: "final-check",
        headlineKo: "컷 마무리가 거의 끝났어요. 내보내기 전 권리·라이선스만 확인하면 완료예요.",
        actionLabelKo: "출고 전 라이선스 점검",
        targetCommandId: "studio.export.rights-bom-preflight",
        estimatedMinutes: 2,
      };
    default:
      // P2-8: 알 수 없는 컷 단계는 마감 완료가 아닌 중립 러프 점검으로 안전 폴백한다.
      return {
        cutId: cut.cutId,
        currentStage: "rough",
        nextStage: "lineart",
        headlineKo: "컷 진행 단계를 확인해 주세요. 구도와 선화 상태부터 차분히 점검할 수 있어요.",
        actionLabelKo: "손떨림 보정으로 선화 점검",
        targetCommandId: "studio.brush.stabilizer",
        estimatedMinutes: 8,
      };
  }
}

/**
 * 컷/레이어 상태와 최근 명령 로그를 분석해 비침해 Whisper Coach 힌트를 최대 2건만 제안한다.
 * 잔소리 방지 예산(maxHintsPerPass <= 2)과 fail-closed 쿨다운/숨김 상태를 엄격히 지킨다.
 */
export function evaluateWhisperCoach(input: WhisperCoachInput): WhisperCoachResult {
  const cut = input.cutState;
  const recentCommands = input.recentCommands ?? [];
  const maxHintsBudget = Math.floor(
    clampFinite(input.maxHintsPerPass ?? MAX_WHISPER_HINTS_PER_PASS, 1, MAX_WHISPER_HINTS_PER_PASS, MAX_WHISPER_HINTS_PER_PASS),
  );
  const rawNowMs = input.cooldownState?.nowMs;
  const hasValidNowMs = typeof rawNowMs === "number" && Number.isFinite(rawNowMs);
  const minCooldownMs = clampFinite(
    input.cooldownState?.minCooldownMs ?? DEFAULT_WHISPER_COOLDOWN_MS,
    0,
    86_400_000,
    DEFAULT_WHISPER_COOLDOWN_MS,
  );
  const dismissedSet = new Set(input.cooldownState?.dismissedRuleIds ?? []);
  const lastShown = input.cooldownState?.lastShownAtByRuleId ?? {};

  const candidates: WhisperCoachHint[] = [];
  const openGapCount = Number.isFinite(cut.lineartOpenGapCount) ? Math.floor(cut.lineartOpenGapCount) : 0;
  const recentFillAttempted =
    cut.hasFillAttempted ||
    recentCommands.some((cmd) => cmd.commandId === "studio.fill.lineart-colorize" || cmd.commandId === "studio.fill.bucket");

  // P2-7: 정수로 내림한 열린 틈새가 1곳 이상일 때만 안내(0.4 → "틈새 0곳" 방지)
  if (openGapCount >= 1 && recentFillAttempted) {
    candidates.push({
      ruleId: "lineart-gap-before-fill",
      severity: "high",
      titleKo: `선화 틈새 ${openGapCount}곳이 열려 있어요`,
      detailKo: "바로 채색하면 색이 바깥으로 번질 수 있어 틈새 닫기를 먼저 켜면 깔끔해요.",
      actionLabelKo: "선 틈새 닫고 채우기",
      targetCommandId: "studio.layer.gap-close-fill",
      dismissible: true,
      blocking: false,
    });
  }

  if (Number.isFinite(cut.minOledContrastRatio) && cut.minOledContrastRatio < 3.0) {
    candidates.push({
      ruleId: "oled-dark-contrast-drop",
      severity: "high",
      titleKo: "어두운 OLED 화면에서 명암이 묻힐 수 있어요",
      detailKo: `현재 대비가 ${Math.max(1, cut.minOledContrastRatio).toFixed(1)}:1 수준이라 야간 독자 화면 확인을 권해요.`,
      actionLabelKo: "독자 화면 명암 미리보기",
      targetCommandId: "studio.view.oled-contrast-check",
      dismissible: true,
      blocking: false,
    });
  }

  if (
    Number.isFinite(cut.speechBalloonCount) &&
    Math.floor(cut.speechBalloonCount) >= 1 &&
    Number.isFinite(cut.balloonPaddingPx) &&
    cut.balloonPaddingPx < 10
  ) {
    candidates.push({
      ruleId: "balloon-breathing-room",
      severity: "medium",
      titleKo: "말풍선 안쪽 여백이 조금 좁아요",
      detailKo: "글자와 테두리 간격을 12px 이상 두면 스마트폰에서 훨씬 편하게 읽혀요.",
      actionLabelKo: "말풍선 여백 넓히기",
      targetCommandId: "studio.balloon.insert",
      dismissible: true,
      blocking: false,
    });
  }

  if (Number.isFinite(cut.bgCharLightnessDelta) && cut.bgCharLightnessDelta < 0.08) {
    candidates.push({
      ruleId: "bg-char-separation-gap",
      severity: "medium",
      titleKo: "배경과 캐릭터 밝기가 비슷해요",
      detailKo: "배경 톤을 한 단계만 정리하면 주인공 실루엣이 더 또렷하게 살아나요.",
      actionLabelKo: "배경·캐릭터 톤 맞추기",
      targetCommandId: "studio.color.harmonize-bg-char",
      dismissible: true,
      blocking: false,
    });
  }

  if (Number.isFinite(cut.ungroupedLayerCount) && Math.floor(cut.ungroupedLayerCount) >= 18) {
    candidates.push({
      ruleId: "ungrouped-layer-clutter",
      severity: "gentle",
      titleKo: `정리되지 않은 레이어가 ${Math.floor(cut.ungroupedLayerCount)}장 쌓였어요`,
      detailKo: "음영·밑색 레이어를 폴더로 묶어 두면 마감 직전 수정이 훨씬 빨라져요.",
      actionLabelKo: "그림자 클리핑 정리",
      targetCommandId: "studio.layer.clip-shadow-multiply",
      dismissible: true,
      blocking: false,
    });
  }

  let suppressedByDismissCount = 0;
  let suppressedByCooldownCount = 0;
  const eligible: WhisperCoachHint[] = [];

  for (const hint of candidates) {
    if (dismissedSet.has(hint.ruleId)) {
      suppressedByDismissCount += 1;
      continue;
    }
    const prevShown = Object.prototype.hasOwnProperty.call(lastShown, hint.ruleId) ? lastShown[hint.ruleId] : undefined;
    // P2-6: 시계 역행·누락/NaN nowMs 시 쿨다운을 fail-closed로 유지해 중복 노출을 차단한다.
    if (typeof prevShown === "number" && Number.isFinite(prevShown)) {
      if (!hasValidNowMs || rawNowMs < prevShown || rawNowMs - prevShown < minCooldownMs) {
        suppressedByCooldownCount += 1;
        continue;
      }
    }
    eligible.push(hint);
  }

  eligible.sort((a, b) => (severityRank(b.severity) !== severityRank(a.severity) ? severityRank(b.severity) - severityRank(a.severity) : a.ruleId.localeCompare(b.ruleId)));

  return {
    hints: eligible.slice(0, maxHintsBudget),
    suppressedByCooldownCount,
    suppressedByDismissCount,
    maxHintsBudget,
    nextBestStep: buildNextBestStepCompass(cut),
  };
}

function isContiguousSubarray(haystack: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let ok = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function canonicalRotationKey(ids: readonly string[]): string {
  if (ids.length === 0) return "[]";
  let best = JSON.stringify(ids);
  for (let r = 1; r < ids.length; r += 1) {
    const rotated = [...ids.slice(r), ...ids.slice(0, r)];
    const serialized = JSON.stringify(rotated);
    if (serialized < best) best = serialized;
  }
  return best;
}

interface RawPatternMatch {
  readonly key: string;
  readonly rotationKey: string;
  readonly commandIds: readonly string[];
  readonly steps: readonly EvolvedMacroStep[];
  readonly startIndices: readonly number[];
}

/**
 * 로컬 명령 로그에서 undo/redo 스택을 정확히 반영하고 노이즈를 제거한 뒤(최근 5,000건 상한),
 * 반복되는 n-gram(길이 3..7, 3회 이상)을 추출해 사용자 승인 기반 1클릭 매크로 초안을 제안한다.
 */
export function detectRepeatingWorkflowMacros(
  commandLog: readonly CommandLogEntry[],
  options?: MacroEvolutionOptions,
): MacroEvolutionReport {
  const minLen = Math.floor(
    clampFinite(options?.minSequenceLength ?? MACRO_MIN_NGRAM_LEN, MACRO_MIN_NGRAM_LEN, MACRO_MAX_NGRAM_LEN, MACRO_MIN_NGRAM_LEN),
  );
  const maxLen = Math.floor(
    clampFinite(options?.maxSequenceLength ?? MACRO_MAX_NGRAM_LEN, minLen, MACRO_MAX_NGRAM_LEN, MACRO_MAX_NGRAM_LEN),
  );
  const minRepeats = Math.floor(clampFinite(options?.minRepeats ?? MACRO_MIN_REPEATS, MACRO_MIN_REPEATS, 50, MACRO_MIN_REPEATS));
  const maxProposals = Math.floor(clampFinite(options?.maxProposals ?? 5, 1, 12, 5));

  // P2-12: 메모리·시간 상한을 위해 최근 5,000건만 분석한다.
  const windowedLog = commandLog.length > MAX_MACRO_LOG_ENTRIES ? commandLog.slice(-MAX_MACRO_LOG_ENTRIES) : commandLog;

  // P1-1: undo/redo 스택을 정확히 적용해 취소된 명령이 매크로에 섞이지 않게 한다.
  const cleaned: CommandLogEntry[] = [];
  const redoStack: CommandLogEntry[] = [];
  let filteredNoiseEntries = 0;
  let undoneEntriesRemoved = 0;

  for (const entry of windowedLog) {
    const rawId = typeof entry.commandId === "string" ? entry.commandId.trim() : "";
    const id = rawId.length > MAX_COMMAND_ID_LEN ? rawId.slice(0, MAX_COMMAND_ID_LEN) : rawId;
    if (id.length === 0 || NOOP_NOISE_COMMANDS.has(id)) {
      filteredNoiseEntries += 1;
      continue;
    }
    if (UNDO_COMMANDS.has(id)) {
      filteredNoiseEntries += 1;
      const popped = cleaned.pop();
      if (popped !== undefined) {
        redoStack.push(popped);
        undoneEntriesRemoved += 1;
      }
      continue;
    }
    if (REDO_COMMANDS.has(id)) {
      filteredNoiseEntries += 1;
      const restored = redoStack.pop();
      if (restored !== undefined) {
        cleaned.push(restored);
        undoneEntriesRemoved = Math.max(0, undoneEntriesRemoved - 1);
      }
      continue;
    }
    redoStack.length = 0;
    const rawLabel = typeof entry.labelKo === "string" && entry.labelKo.trim().length > 0 ? entry.labelKo.trim() : id;
    cleaned.push({
      commandId: id,
      labelKo: rawLabel.length > MAX_LABEL_KO_LEN ? rawLabel.slice(0, MAX_LABEL_KO_LEN) : rawLabel,
      timestampMs: clampFinite(entry.timestampMs, 0, Number.MAX_SAFE_INTEGER, 0),
      durationMs: clampFinite(entry.durationMs, MIN_STEP_DURATION_MS, MAX_STEP_DURATION_MS, 800),
    });
  }

  const patterns: RawPatternMatch[] = [];
  for (let n = maxLen; n >= minLen; n -= 1) {
    if (cleaned.length < n * minRepeats) continue;
    const occurrences = new Map<string, number[]>();

    for (let i = 0; i <= cleaned.length - n; i += 1) {
      const sliceIds: string[] = [];
      for (let j = 0; j < n; j += 1) sliceIds.push(cleaned[i + j].commandId);
      if (new Set(sliceIds).size < 2) continue;
      // P2-9: JSON 직렬화로 구분자 충돌이 불가능한 결정론적 패턴 키 생성
      const key = JSON.stringify(sliceIds);
      const list = occurrences.get(key);
      if (list === undefined) {
        occurrences.set(key, [i]);
      } else if (i >= list[list.length - 1] + n) {
        list.push(i);
      }
    }

    for (const [key, starts] of occurrences.entries()) {
      if (starts.length < minRepeats) continue;
      const firstStart = starts[0];
      const commandIds: string[] = [];
      const steps: EvolvedMacroStep[] = [];
      for (let j = 0; j < n; j += 1) {
        const item = cleaned[firstStart + j];
        commandIds.push(item.commandId);
        steps.push({ commandId: item.commandId, labelKo: item.labelKo });
      }
      patterns.push({
        key,
        rotationKey: canonicalRotationKey(commandIds),
        commandIds,
        steps,
        startIndices: starts,
      });
    }
  }

  // P2-10: 문자열 includes 대신 인접 commandIds 부분 배열 일치로 중복 부분 시퀀스 제거
  const nonRedundant: RawPatternMatch[] = [];
  for (const candidate of patterns) {
    const subsumed = nonRedundant.some(
      (kept) =>
        kept.commandIds.length > candidate.commandIds.length &&
        kept.startIndices.length >= candidate.startIndices.length &&
        isContiguousSubarray(kept.commandIds, candidate.commandIds),
    );
    if (!subsumed) nonRedundant.push(candidate);
  }

  nonRedundant.sort((a, b) => {
    const scoreA = a.startIndices.length * a.commandIds.length;
    const scoreB = b.startIndices.length * b.commandIds.length;
    if (scoreB !== scoreA) return scoreB - scoreA;
    if (b.commandIds.length !== a.commandIds.length) return b.commandIds.length - a.commandIds.length;
    return a.key.localeCompare(b.key);
  });

  // P2-11: 순환 회전(ABCD/BCDA/...) 및 이미 채택된 로그 구간과 겹치는 중복 후보 배제
  const acceptedRotationKeys = new Set<string>();
  const claimedIndices = new Set<number>();
  const proposals: EvolvedMacroProposal[] = [];

  for (const item of nonRedundant) {
    if (proposals.length >= maxProposals) break;
    if (acceptedRotationKeys.has(item.rotationKey)) continue;

    const freeStarts: number[] = [];
    for (const start of item.startIndices) {
      let overlaps = false;
      for (let j = 0; j < item.commandIds.length; j += 1) {
        if (claimedIndices.has(start + j)) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) freeStarts.push(start);
    }
    if (freeStarts.length < minRepeats) continue;

    acceptedRotationKeys.add(item.rotationKey);
    for (const start of freeStarts) {
      for (let j = 0; j < item.commandIds.length; j += 1) claimedIndices.add(start + j);
    }

    let totalManualDurationMs = 0;
    for (const s of freeStarts) {
      for (let j = 0; j < item.commandIds.length; j += 1) totalManualDurationMs += cleaned[s + j].durationMs;
    }

    const sha256Fingerprint = deterministicSha256Hex(item.key);
    const fnv1aHex = deterministicFnv1aHex(item.key);
    const repeatCount = freeStarts.length;
    const avgManualDurationMs = Math.round(
      clampFinite(totalManualDurationMs / repeatCount, MIN_STEP_DURATION_MS, MAX_STEP_DURATION_MS * item.commandIds.length, 1000),
    );
    const savedMsPerRun = Math.max(0, avgManualDurationMs - MACRO_EXECUTION_OVERHEAD_MS);
    const estimatedSavedSecPerRun = Math.round((savedMsPerRun / 1000) * 10) / 10;
    const estimatedSavedSecPerEpisode = Math.min(3600, Math.round(estimatedSavedSecPerRun * repeatCount * 10) / 10);
    const firstLabel = item.steps[0]?.labelKo ?? "작업";
    const lastLabel = item.steps[item.steps.length - 1]?.labelKo ?? "마무리";

    proposals.push({
      macroId: `macro-${sha256Fingerprint.slice(0, 12)}`,
      sha256Fingerprint,
      fnv1aHex,
      titleKo: `${firstLabel} → ${lastLabel} (${item.steps.length}단계 묶음)`,
      steps: item.steps,
      sequenceLength: item.steps.length,
      repeatCount,
      avgManualDurationMs,
      estimatedSavedSecPerRun,
      estimatedSavedSecPerEpisode,
      estimateBasisLabelKo: "실측 로그 기반 추정",
      isMeasuredLogEstimate: true,
      requiresExplicitApproval: true,
      autoExecuteAllowed: false,
      approvalStatus: "pending-creator-approval",
      decidedAtMs: null,
      integrityVerified: true,
    });
  }

  return {
    totalLogEntries: commandLog.length,
    analyzedLogEntries: windowedLog.length,
    filteredNoiseEntries,
    undoneEntriesRemoved,
    effectiveActionCount: cleaned.length,
    proposals,
    estimateBasisLabelKo: "실측 로그 기반 추정",
  };
}

/**
 * 창작자의 명시적 승인/거절 결정을 매크로 제안에 반영한다.
 * P2-13: 승인 시 steps 기준 SHA-256 지문·macroId 일치 및 유한 decidedAtMs를 재검증해 변조 시 fail-closed 거절한다.
 */
export function resolveMacroProposalApproval(
  proposal: EvolvedMacroProposal,
  decision: "approved" | "rejected",
  decidedAtMs: number,
): EvolvedMacroProposal {
  const stepIds = Array.isArray(proposal.steps) ? proposal.steps.map((s) => s.commandId) : [];
  const recomputedSha = deterministicSha256Hex(JSON.stringify(stepIds));
  const integrityMatches =
    stepIds.length >= MACRO_MIN_NGRAM_LEN &&
    stepIds.length <= MACRO_MAX_NGRAM_LEN &&
    recomputedSha === proposal.sha256Fingerprint &&
    proposal.macroId === `macro-${recomputedSha.slice(0, 12)}`;
  const validTimestamp = typeof decidedAtMs === "number" && Number.isFinite(decidedAtMs) && decidedAtMs >= 0;

  if (decision === "approved" && integrityMatches && validTimestamp) {
    return {
      ...proposal,
      requiresExplicitApproval: true,
      autoExecuteAllowed: true,
      approvalStatus: "approved-by-creator",
      decidedAtMs,
      integrityVerified: true,
    };
  }
  return {
    ...proposal,
    requiresExplicitApproval: true,
    autoExecuteAllowed: false,
    approvalStatus: "rejected-by-creator",
    decidedAtMs: validTimestamp ? decidedAtMs : null,
    integrityVerified: integrityMatches,
  };
}
