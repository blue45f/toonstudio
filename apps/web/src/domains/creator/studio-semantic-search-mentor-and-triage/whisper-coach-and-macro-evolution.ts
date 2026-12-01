/**
 * Track-12: 비침해 실시간 AI 멘토(Whisper Coach), 다음 최적 단계 컷 나침반,
 * 및 반복 작업 자율 매크로 진화(사용자 명시 승인 필수) 엔진.
 */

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
}

export interface MacroEvolutionReport {
  readonly totalLogEntries: number;
  readonly filteredNoiseEntries: number;
  readonly effectiveActionCount: number;
  readonly proposals: readonly EvolvedMacroProposal[];
  readonly estimateBasisLabelKo: "실측 로그 기반 추정";
}

export const MAX_WHISPER_HINTS_PER_PASS = 2;
export const DEFAULT_WHISPER_COOLDOWN_MS = 180_000;
export const MACRO_MIN_NGRAM_LEN = 3;
export const MACRO_MAX_NGRAM_LEN = 7;
export const MACRO_MIN_REPEATS = 3;
const MACRO_EXECUTION_OVERHEAD_MS = 250;
const MAX_STEP_DURATION_MS = 60_000;
const MIN_STEP_DURATION_MS = 50;

const UNDO_AND_NOOP_COMMANDS: ReadonlySet<string> = new Set([
  "studio.history.undo",
  "studio.history.redo",
  "studio.noop",
  "studio.viewport.pan",
  "studio.viewport.zoom-jitter",
  "studio.selection.cancel",
  "studio.cursor.idle",
  "undo",
  "redo",
  "noop",
]);

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function severityRank(severity: WhisperHintSeverity): number {
  if (severity === "high") return 3;
  if (severity === "medium") return 2;
  return 1;
}

function buildNextBestStepCompass(cut: WhisperCutCanvasSnapshot): NextBestStepCompass {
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
          cut.lineartOpenGapCount > 0
            ? "열린 선 틈새를 먼저 닫고 밑색을 채우면 수정이 확 줄어요."
            : "선화가 닫혀 있으니 밑색을 한 번에 채워 속도를 올려 보세요.",
        actionLabelKo: cut.lineartOpenGapCount > 0 ? "선 틈새 닫고 채우기" : "선화 채색 시작",
        targetCommandId:
          cut.lineartOpenGapCount > 0
            ? "studio.layer.gap-close-fill"
            : "studio.fill.lineart-colorize",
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
    default:
      return {
        cutId: cut.cutId,
        currentStage: "final-check",
        nextStage: "final-check",
        headlineKo: "컷 마무리가 거의 끝났어요. 내보내기 전 권리·라이선스만 확인하면 완료예요.",
        actionLabelKo: "출고 전 라이선스 점검",
        targetCommandId: "studio.export.rights-bom-preflight",
        estimatedMinutes: 2,
      };
  }
}

/**
 * 컷/레이어 상태와 최근 명령 로그를 분석해 비침해 Whisper Coach 힌트를 최대 2건만 제안한다.
 * 잔소리 방지 예산(maxHintsPerPass <= 2)과 쿨다운/숨김 상태를 엄격히 지킨다.
 */
export function evaluateWhisperCoach(input: WhisperCoachInput): WhisperCoachResult {
  const cut = input.cutState;
  const recentCommands = input.recentCommands ?? [];
  const maxHintsBudget = Math.floor(
    clampFinite(
      input.maxHintsPerPass ?? MAX_WHISPER_HINTS_PER_PASS,
      1,
      MAX_WHISPER_HINTS_PER_PASS,
      MAX_WHISPER_HINTS_PER_PASS,
    ),
  );
  const nowMs = clampFinite(input.cooldownState?.nowMs ?? 0, 0, Number.MAX_SAFE_INTEGER, 0);
  const minCooldownMs = clampFinite(
    input.cooldownState?.minCooldownMs ?? DEFAULT_WHISPER_COOLDOWN_MS,
    0,
    86_400_000,
    DEFAULT_WHISPER_COOLDOWN_MS,
  );
  const dismissedSet = new Set(input.cooldownState?.dismissedRuleIds ?? []);
  const lastShown = input.cooldownState?.lastShownAtByRuleId ?? {};

  const candidates: WhisperCoachHint[] = [];

  const recentFillAttempted =
    cut.hasFillAttempted ||
    recentCommands.some(
      (cmd) =>
        cmd.commandId === "studio.fill.lineart-colorize" ||
        cmd.commandId === "studio.fill.bucket",
    );

  if (Number.isFinite(cut.lineartOpenGapCount) && cut.lineartOpenGapCount > 0 && recentFillAttempted) {
    candidates.push({
      ruleId: "lineart-gap-before-fill",
      severity: "high",
      titleKo: `선화 틈새 ${Math.round(cut.lineartOpenGapCount)}곳이 열려 있어요`,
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
    cut.speechBalloonCount > 0 &&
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

  if (Number.isFinite(cut.ungroupedLayerCount) && cut.ungroupedLayerCount >= 18) {
    candidates.push({
      ruleId: "ungrouped-layer-clutter",
      severity: "gentle",
      titleKo: `정리되지 않은 레이어가 ${Math.round(cut.ungroupedLayerCount)}장 쌓였어요`,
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
    const prevShown = Object.prototype.hasOwnProperty.call(lastShown, hint.ruleId)
      ? lastShown[hint.ruleId]
      : undefined;
    if (
      typeof prevShown === "number" &&
      Number.isFinite(prevShown) &&
      nowMs >= prevShown &&
      nowMs - prevShown < minCooldownMs
    ) {
      suppressedByCooldownCount += 1;
      continue;
    }
    eligible.push(hint);
  }

  eligible.sort((a, b) => {
    const diff = severityRank(b.severity) - severityRank(a.severity);
    if (diff !== 0) return diff;
    return a.ruleId.localeCompare(b.ruleId);
  });

  return {
    hints: eligible.slice(0, maxHintsBudget),
    suppressedByCooldownCount,
    suppressedByDismissCount,
    maxHintsBudget,
    nextBestStep: buildNextBestStepCompass(cut),
  };
}

// ---------------------------------------------------------------------------
// 순수 결정론적 FNV-1a(32-bit) + SHA-256(FIPS 180-4) 해시 구현 (비동기 의존 0건)
// ---------------------------------------------------------------------------

const SHA256_K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr32(x: number, n: number): number {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

export function deterministicSha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x1_0000_0000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = (rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = (rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = (rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

export function deterministicFnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

interface RawPatternMatch {
  readonly key: string;
  readonly commandIds: readonly string[];
  readonly steps: readonly EvolvedMacroStep[];
  readonly startIndices: readonly number[];
  readonly totalManualDurationMs: number;
}

/**
 * 로컬 명령 로그에서 undo/noop 노이즈를 제거한 뒤 반복되는 n-gram(길이 3..7, 3회 이상)을
 * 결정론적으로 추출해 사용자 승인 기반 1클릭 매크로 초안을 제안한다.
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
  const minRepeats = Math.floor(
    clampFinite(options?.minRepeats ?? MACRO_MIN_REPEATS, MACRO_MIN_REPEATS, 50, MACRO_MIN_REPEATS),
  );
  const maxProposals = Math.floor(clampFinite(options?.maxProposals ?? 5, 1, 12, 5));

  const cleaned: CommandLogEntry[] = [];
  let filteredNoiseEntries = 0;

  for (const entry of commandLog) {
    const id = typeof entry.commandId === "string" ? entry.commandId.trim() : "";
    if (id.length === 0 || UNDO_AND_NOOP_COMMANDS.has(id)) {
      filteredNoiseEntries += 1;
      continue;
    }
    cleaned.push({
      commandId: id,
      labelKo: typeof entry.labelKo === "string" && entry.labelKo.trim().length > 0 ? entry.labelKo.trim() : id,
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
      for (let j = 0; j < n; j += 1) {
        sliceIds.push(cleaned[i + j].commandId);
      }
      // 단일 동일 명령 연속 반복(예: 브러시 스트로크 3연타)은 의미 있는 매크로에서 제외한다.
      if (new Set(sliceIds).size < 2) {
        continue;
      }
      const key = sliceIds.join(">>");
      const list = occurrences.get(key);
      if (list === undefined) {
        occurrences.set(key, [i]);
      } else {
        const lastStart = list[list.length - 1];
        if (i >= lastStart + n) {
          list.push(i);
        }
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
      let totalDuration = 0;
      for (const s of starts) {
        for (let j = 0; j < n; j += 1) {
          totalDuration += cleaned[s + j].durationMs;
        }
      }
      patterns.push({
        key,
        commandIds,
        steps,
        startIndices: starts,
        totalManualDurationMs: totalDuration,
      });
    }
  }

  // 더 긴 패턴에 완전히 포함되면서 반복 횟수가 같거나 적은 중복 부분 시퀀스 제거
  const nonRedundant: RawPatternMatch[] = [];
  for (const candidate of patterns) {
    const subsumed = nonRedundant.some(
      (kept) =>
        kept.commandIds.length > candidate.commandIds.length &&
        kept.key.includes(candidate.key) &&
        kept.startIndices.length >= candidate.startIndices.length,
    );
    if (!subsumed) {
      nonRedundant.push(candidate);
    }
  }

  nonRedundant.sort((a, b) => {
    const scoreA = a.startIndices.length * a.commandIds.length;
    const scoreB = b.startIndices.length * b.commandIds.length;
    if (scoreB !== scoreA) return scoreB - scoreA;
    if (b.commandIds.length !== a.commandIds.length) return b.commandIds.length - a.commandIds.length;
    return a.key.localeCompare(b.key);
  });

  const proposals: EvolvedMacroProposal[] = nonRedundant.slice(0, maxProposals).map((item) => {
    const sha256Fingerprint = deterministicSha256Hex(item.key);
    const fnv1aHex = deterministicFnv1aHex(item.key);
    const repeatCount = item.startIndices.length;
    const avgManualDurationMs = Math.round(
      clampFinite(item.totalManualDurationMs / repeatCount, MIN_STEP_DURATION_MS, MAX_STEP_DURATION_MS * item.commandIds.length, 1000),
    );
    const savedMsPerRun = Math.max(0, avgManualDurationMs - MACRO_EXECUTION_OVERHEAD_MS);
    const estimatedSavedSecPerRun = Math.round((savedMsPerRun / 1000) * 10) / 10;
    const estimatedSavedSecPerEpisode = Math.min(
      3600,
      Math.round(estimatedSavedSecPerRun * repeatCount * 10) / 10,
    );

    const firstLabel = item.steps[0]?.labelKo ?? "작업";
    const lastLabel = item.steps[item.steps.length - 1]?.labelKo ?? "마무리";

    return {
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
    };
  });

  return {
    totalLogEntries: commandLog.length,
    filteredNoiseEntries,
    effectiveActionCount: cleaned.length,
    proposals,
    estimateBasisLabelKo: "실측 로그 기반 추정",
  };
}

/**
 * 창작자의 명시적 승인/거절 결정을 매크로 제안에 반영한다.
 * 승인 전에는 절대 자동 실행되지 않는다.
 */
export function resolveMacroProposalApproval(
  proposal: EvolvedMacroProposal,
  decision: "approved" | "rejected",
  decidedAtMs: number,
): EvolvedMacroProposal {
  const safeTimestamp = clampFinite(decidedAtMs, 0, Number.MAX_SAFE_INTEGER, 0);
  if (decision === "approved") {
    return {
      ...proposal,
      requiresExplicitApproval: true,
      autoExecuteAllowed: true,
      approvalStatus: "approved-by-creator",
      decidedAtMs: safeTimestamp,
    };
  }
  return {
    ...proposal,
    requiresExplicitApproval: true,
    autoExecuteAllowed: false,
    approvalStatus: "rejected-by-creator",
    decidedAtMs: safeTimestamp,
  };
}
