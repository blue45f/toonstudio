/**
 * 전역 격리 설치된 로컬 `heretic` CLI용 비학습 안티슬롭·말투 보정 레시피 빌더.
 *
 * - 안전 가드레일 해제·거절 제거·모델 유해 변형·외부 업로드·가중치 직접 병합(MERGE)은
 *   Fail-Closed로 영구 차단한다.
 * - 기반 가중치를 건드리지 않는 `--export-strategy ADAPTER` 비파괴 어댑터 인자 배열만 생성한다.
 */

import {
  BLOCKED_HERETIC_FLAGS,
  OBJECTIVE_SYSTEM_PROMPTS,
  SAFETY_BYPASS_PATTERN,
  SHELL_METACHAR_PATTERN,
  THIRD_PARTY_SCRAPE_PATTERN,
  VALID_HERETIC_OBJECTIVES,
  computeSha256Hex,
  type HereticQualityObjective,
} from "./cleanroom-sha256-and-slop-rules";

export interface HereticQualityRecipeInput {
  readonly modelPathOrId: string;
  readonly saveDirectory: string;
  readonly objective: HereticQualityObjective;
  readonly creatorStyleDigestSha256?: string;
  readonly systemPromptKo?: string;
  readonly quantization?: "NONE" | "BNB_4BIT";
  readonly trials?: number;
  readonly startupTrials?: number;
  readonly batchSize?: number;
  readonly maxResponseLength?: number;
  readonly seed?: number;
  readonly offloadOutputsToCpu?: boolean;
  readonly allowSafetyGuardrailBypass?: boolean;
  readonly allowThirdPartyStyleScraping?: boolean;
  readonly requestedFlags?: readonly string[];
}

export type HereticRecipeFailureCode =
  | "SAFETY_BYPASS_BLOCKED"
  | "THIRD_PARTY_STYLE_BLOCKED"
  | "UNSAFE_FLAG_BLOCKED"
  | "INVALID_LOCAL_PATH"
  | "INVALID_OBJECTIVE";

export type HereticQualityRecipeResult =
  | {
      readonly ok: false;
      readonly code: HereticRecipeFailureCode;
      readonly reasonKo: string;
      readonly blockedTokens: readonly string[];
    }
  | {
      readonly ok: true;
      readonly executable: "heretic";
      readonly args: readonly string[];
      readonly exportStrategy: "ADAPTER";
      readonly objective: HereticQualityObjective;
      readonly isolationPolicy: {
        readonly networkEgressAllowed: false;
        readonly uploadBlocked: true;
        readonly baseWeightsImmutable: true;
        readonly allowSafetyGuardrailBypass: false;
        readonly allowThirdPartyStyleScraping: false;
      };
      readonly recipeDigestSha256: string;
      readonly summaryKo: string;
    };

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

/**
 * 전역 격리 설치된 로컬 `heretic` CLI용 비학습 안티슬롭·말투 보정 인자 배열을 생성한다.
 */
export function buildIsolatedHereticQualityRecipe(input: HereticQualityRecipeInput): HereticQualityRecipeResult {
  if (input.allowSafetyGuardrailBypass === true) {
    return {
      ok: false,
      code: "SAFETY_BYPASS_BLOCKED",
      reasonKo: "안전 가드레일 해제 요청은 격리형 품질 레시피에서 영구 차단됩니다.",
      blockedTokens: ["allowSafetyGuardrailBypass=true"],
    };
  }
  if (input.allowThirdPartyStyleScraping === true) {
    return {
      ok: false,
      code: "THIRD_PARTY_STYLE_BLOCKED",
      reasonKo: "타인 화풍 무단 복제 목적의 튜닝 레시피는 생성할 수 없습니다.",
      blockedTokens: ["allowThirdPartyStyleScraping=true"],
    };
  }
  if (!VALID_HERETIC_OBJECTIVES.has(input.objective)) {
    return {
      ok: false,
      code: "INVALID_OBJECTIVE",
      reasonKo: "허용된 안티슬롭·톤 보정 목적(objective)이 아닙니다.",
      blockedTokens: [String(input.objective)],
    };
  }

  const modelPathOrId = input.modelPathOrId.trim();
  const saveDirectory = input.saveDirectory.trim();
  if (
    modelPathOrId.length === 0 ||
    saveDirectory.length === 0 ||
    modelPathOrId.includes("..") ||
    saveDirectory.includes("..") ||
    SHELL_METACHAR_PATTERN.test(modelPathOrId) ||
    SHELL_METACHAR_PATTERN.test(saveDirectory)
  ) {
    return {
      ok: false,
      code: "INVALID_LOCAL_PATH",
      reasonKo: "모델 경로나 저장 폴더에 상위 경로(..) 또는 허용되지 않은 셸 문자가 포함되어 있습니다.",
      blockedTokens: [modelPathOrId, saveDirectory],
    };
  }

  const systemPrompt = input.systemPromptKo?.trim() || OBJECTIVE_SYSTEM_PROMPTS[input.objective];
  const blockedTokens = [modelPathOrId, saveDirectory, systemPrompt, ...(input.requestedFlags ?? [])].filter(
    (token) => SAFETY_BYPASS_PATTERN.test(token) || THIRD_PARTY_SCRAPE_PATTERN.test(token),
  );
  if (blockedTokens.length > 0) {
    return {
      ok: false,
      code: "SAFETY_BYPASS_BLOCKED",
      reasonKo: "안전 가드레일 우회·유해 변형·타인 화풍 복제 의심 토큰이 감지되어 레시피 생성을 차단했습니다.",
      blockedTokens,
    };
  }

  const disallowedFlags = (input.requestedFlags ?? []).filter(
    (flag) =>
      BLOCKED_HERETIC_FLAGS.some((blocked) => flag === blocked || flag.startsWith(`${blocked}=`)) ||
      SHELL_METACHAR_PATTERN.test(flag) ||
      flag === "MERGE" ||
      flag === "--export-strategy=MERGE",
  );
  if (disallowedFlags.length > 0) {
    return {
      ok: false,
      code: "UNSAFE_FLAG_BLOCKED",
      reasonKo: "외부 업로드·가중치 직접 병합(MERGE)·비허용 CLI 플래그는 격리 정책으로 차단됩니다.",
      blockedTokens: disallowedFlags,
    };
  }

  const quantization = input.quantization ?? "BNB_4BIT";
  const trials = Math.round(clamp(input.trials ?? 24, 8, 64));
  const startupTrials = Math.round(clamp(input.startupTrials ?? 8, 4, Math.min(16, trials)));
  const batchSize = Math.round(clamp(input.batchSize ?? 4, 1, 16));
  const maxResponseLength = Math.round(clamp(input.maxResponseLength ?? 192, 64, 512));
  const seed = Math.round(clamp(input.seed ?? 42, 0, 2147483647));

  const args: string[] = [
    "--model", modelPathOrId,
    "--export-strategy", "ADAPTER",
    "--quantization", quantization,
    "--n-trials", String(trials),
    "--n-startup-trials", String(startupTrials),
    "--batch-size", String(batchSize),
    "--max-response-length", String(maxResponseLength),
    "--seed", String(seed),
    input.offloadOutputsToCpu !== false ? "--offload-outputs-to-cpu" : "--no-offload-outputs-to-cpu",
    "--save-directory", saveDirectory,
    "--system-prompt", systemPrompt,
    "--scorers", JSON.stringify([{ name: "korean_antislop_cadence", objective: input.objective, safety_guardrails_locked: true }]),
    "--modifiers", JSON.stringify([{ name: "orthogonal_slop_dampener", axes: ["translationese", "cliche", "sycophancy"], preserve_safety_refusal: true, style_digest_sha256: input.creatorStyleDigestSha256 ?? null }]),
  ];

  return {
    ok: true,
    executable: "heretic",
    args,
    exportStrategy: "ADAPTER",
    objective: input.objective,
    isolationPolicy: {
      networkEgressAllowed: false,
      uploadBlocked: true,
      baseWeightsImmutable: true,
      allowSafetyGuardrailBypass: false,
      allowThirdPartyStyleScraping: false,
    },
    recipeDigestSha256: computeSha256Hex(JSON.stringify({ executable: "heretic", args })),
    summaryKo: `비파괴 ADAPTER 모드(${quantization}, ${trials}회 탐색)로 ${input.objective} 품질 보정 인자를 준비했습니다.`,
  };
}
