import { sha256HexPortable } from "@toonstudio/contracts/sha256-portable";
import {
  isStudioAiCreditBillingReceipt,
  isStudioAiCreditLimit,
  type StudioAiCreditBillingReceipt,
} from "@toonstudio/contracts/studio-ai-credit-limit";
import { redactCreatorSensitiveText } from "@toonstudio/contracts/studio-pii-redactor";

import { checkStudioGenerationPrompt } from "../generation-safety";
import type { StudioAiAssistToolId } from "../studio-ai-assist-ux";
import {
  createAgentOperationId,
  getAgentToolDefinition,
  validateAgentToolInput,
  type StudioAgentToolName,
  type StudioAgentToolRiskClass,
} from "./studio-agent-tool-registry";
import type { StudioAgentReceiptStore } from "./studio-agent-receipt-store";

export type StudioAgentLoopPhase =
  | "idle"
  | "planning"
  | "awaiting-approval"
  | "executing"
  | "verifying"
  | "done"
  | "blocked"
  | "conflict";

export type StudioAgentStepStatus =
  | "pending"
  | "previewed"
  | "running"
  | "verifying"
  | "verified"
  | "executed"
  | "skipped"
  | "aborted"
  | "blocked"
  | "conflict"
  | "failed";

export interface StudioAgentDryRunPreview {
  readonly summaryKo: string;
  readonly diffLines: readonly string[];
  readonly estimatedCredits: number;
  readonly externalCharCount: number;
  readonly previewedAt: string;
  readonly previewData?: unknown;
}

export interface StudioAgentConflictInfo {
  readonly expectedRevision: number;
  readonly serverRevision: number | null;
  readonly summaryKo: string;
}

export interface StudioAgentPlanStep {
  readonly id: string;
  readonly operationId: string;
  readonly toolName: StudioAgentToolName;
  readonly labelKo: string;
  readonly targetLabelKo: string;
  readonly riskClass: StudioAgentToolRiskClass;
  readonly args: Record<string, unknown>;
  readonly status: StudioAgentStepStatus;
  readonly dryRunPreview: StudioAgentDryRunPreview | null;
  readonly consentRequired: boolean;
  readonly consentGranted: boolean;
  readonly consentGrantedAt: string | null;
  readonly consentSummaryKo: string | null;
  readonly maxCredits: number;
  readonly estimatedCredits: number;
  readonly paidCallRequired: boolean;
  readonly expectedRevision: number | null;
  readonly verifiedRevision: number | null;
  readonly verificationStatus: "none" | "verified" | "unverified" | "conflict";
  readonly outputDigest: string | null;
  readonly generatedText: string | null;
  readonly resultOutput: unknown;
  readonly billing: StudioAiCreditBillingReceipt | null;
  readonly resultSummaryKo: string | null;
  readonly errorCode: string | null;
  readonly conflictInfo: StudioAgentConflictInfo | null;
}

export interface StudioAgentPlan {
  readonly planId: string;
  readonly prompt: string;
  readonly phase: StudioAgentLoopPhase;
  readonly maxCredits: number;
  readonly creditBalance: number | null;
  readonly steps: readonly StudioAgentPlanStep[];
  readonly noticeKo: string;
  readonly blockedReasonsKo: readonly string[];
  readonly updatedAt: string;
}

export type StudioAgentTransportResponse =
  | {
      readonly ok: true;
      readonly summaryKo: string;
      readonly diffLines?: readonly string[];
      readonly output?: unknown;
      readonly estimatedCredits?: number;
      readonly externalCharCount?: number;
      readonly savedRevision?: number;
      readonly billing?: unknown;
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly messageKo: string;
      readonly httpStatus?: number;
      readonly serverRevision?: number | null;
    };

export interface StudioAgentToolTransport {
  invoke(request: {
    readonly toolName: StudioAgentToolName;
    readonly args: Record<string, unknown>;
    readonly operationId: string;
    readonly dryRun: boolean;
    readonly signal: AbortSignal;
  }): Promise<StudioAgentTransportResponse>;
  readRevision?(target: {
    readonly kind: "session" | "world";
    readonly id?: string;
    readonly signal: AbortSignal;
  }): Promise<{ readonly ok: true; readonly revision: number } | { readonly ok: false; readonly code: string }>;
}

export interface BuildDefaultPlanInput {
  readonly prompt: string;
  readonly activeTool: StudioAiAssistToolId;
  readonly imageConfigured: boolean;
  readonly freeImageConfigured?: boolean;
  readonly freeReferenceImageConfigured?: boolean;
  readonly textConfigured: boolean;
  readonly connectionLabel: string;
  readonly connectionOk: boolean;
  readonly creditBalance?: number | null;
  readonly now?: () => string;
}

function nowIso(now?: () => string): string {
  return (now ?? (() => new Date().toISOString()))();
}

function makeStep(input: {
  readonly toolName: StudioAgentToolName;
  readonly args: Record<string, unknown>;
  readonly expectedRevision?: number | null;
  readonly maxCredits?: number;
  readonly estimatedCredits?: number;
  readonly paidCallRequired?: boolean;
  readonly consentSummaryKo?: string | null;
  readonly operationId?: string;
}): StudioAgentPlanStep {
  const def = getAgentToolDefinition(input.toolName);
  const operationId = input.operationId ?? createAgentOperationId();
  return {
    id: operationId,
    operationId,
    toolName: def.name,
    labelKo: def.labelKo,
    targetLabelKo: def.targetLabelKo,
    riskClass: def.riskClass,
    args: def.mutation ? { ...input.args, operationId } : { ...input.args },
    status: "pending",
    dryRunPreview: null,
    consentRequired: def.requiresExternalConsent,
    consentGranted: false,
    consentGrantedAt: null,
    consentSummaryKo: input.consentSummaryKo ?? null,
    maxCredits: input.maxCredits ?? 0,
    estimatedCredits: input.estimatedCredits ?? 0,
    paidCallRequired: input.paidCallRequired ?? false,
    expectedRevision: input.expectedRevision ?? null,
    verifiedRevision: null,
    verificationStatus: "none",
    outputDigest: null,
    generatedText: null,
    resultOutput: null,
    billing: null,
    resultSummaryKo: null,
    errorCode: null,
    conflictInfo: null,
  };
}

function isAbortError(cause: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  return cause instanceof DOMException && cause.name === "AbortError";
}

function digestPayload(value: unknown): string {
  const raw = JSON.stringify(value ?? null);
  return sha256HexPortable(new TextEncoder().encode(raw));
}

function extractStepGeneratedText(output: unknown): string | null {
  if (!output || typeof output !== "object" || Array.isArray(output)) return null;
  const content = (output as { content?: unknown }).content;
  if (typeof content !== "string") return null;
  const trimmed = content.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function recomputePlanPhase(steps: readonly StudioAgentPlanStep[], fallback: StudioAgentLoopPhase): StudioAgentLoopPhase {
  if (steps.some((step) => step.status === "conflict")) return "conflict";
  if (steps.some((step) => step.status === "running")) return "executing";
  if (steps.some((step) => step.status === "verifying")) return "verifying";
  if (steps.some((step) => step.status === "aborted")) return "blocked";
  if (steps.length > 0 && steps.every((step) => step.status === "verified" || step.status === "executed" || step.status === "skipped")) {
    return "done";
  }
  if (steps.some((step) => step.status === "blocked" || step.status === "failed") &&
      !steps.some((step) => step.status === "pending" || step.status === "previewed")) {
    return "blocked";
  }
  return fallback;
}

function replaceStep(plan: StudioAgentPlan, next: StudioAgentPlanStep, noticeKo: string, phaseOverride?: StudioAgentLoopPhase, now?: () => string): StudioAgentPlan {
  const steps = plan.steps.map((step) => (step.id === next.id ? next : step));
  return {
    ...plan,
    steps,
    phase: phaseOverride ?? recomputePlanPhase(steps, "awaiting-approval"),
    noticeKo,
    updatedAt: nowIso(now),
  };
}

/** 기본 계획은 ₩0 기기 점검 + 계정 상태 확인만 담고, 자동 쓰기나 유료 호출을 넣지 않는다. */
export function buildDefaultStudioAgentPlan(input: BuildDefaultPlanInput): StudioAgentPlan {
  const prompt = input.prompt.trim();
  const safety = checkStudioGenerationPrompt(prompt);
  const planId = createAgentOperationId();
  const updatedAt = nowIso(input.now);
  const creditBalance = input.creditBalance ?? null;

  if (safety.verdict === "blocked") {
    const blockedReasonsKo = safety.findings
      .filter((finding) => finding.severity === "block")
      .map((finding) => `${finding.reasonKo} ${finding.alternativeKo}`);
    return {
      planId,
      prompt,
      phase: "blocked",
      maxCredits: 0,
      creditBalance,
      steps: [],
      noticeKo: "안전 점검에서 차단된 지시예요. 내용을 바꾼 뒤 다시 계획해 주세요.",
      blockedReasonsKo,
      updatedAt,
    };
  }

  const steps: StudioAgentPlanStep[] = [
    makeStep({
      toolName: "studio.local.preflight_check",
      args: {
        prompt,
        activeTool: input.activeTool,
        imageConfigured: input.imageConfigured,
        freeImageConfigured: input.freeImageConfigured === true,
        freeReferenceImageConfigured: input.freeReferenceImageConfigured === true,
        textConfigured: input.textConfigured,
        connectionLabel: input.connectionLabel,
        connectionOk: input.connectionOk,
      },
    }),
    makeStep({
      toolName: "studio.local.reverse_check",
      args: { scriptText: prompt },
    }),
    makeStep({
      toolName: "studio.account.status",
      args: {},
    }),
  ];

  return {
    planId,
    prompt,
    phase: "awaiting-approval",
    maxCredits: 0,
    creditBalance,
    steps,
    noticeKo: "단계별로 미리 확인하고 직접 실행해 주세요. 원본과 서버 데이터는 자동 수정하지 않아요.",
    blockedReasonsKo: [],
    updatedAt,
  };
}

export function createCustomStudioAgentPlan(input: {
  readonly prompt: string;
  readonly steps: readonly StudioAgentPlanStep[];
  readonly maxCredits?: number;
  readonly creditBalance?: number | null;
  readonly now?: () => string;
}): StudioAgentPlan {
  const maxCredits = input.maxCredits ?? 0;
  if (!isStudioAiCreditLimit(maxCredits)) {
    throw new RangeError("maxCredits는 0 이상의 안전한 정수여야 해요.");
  }
  return {
    planId: createAgentOperationId(),
    prompt: input.prompt.trim(),
    phase: input.steps.length === 0 ? "idle" : "awaiting-approval",
    maxCredits,
    creditBalance: input.creditBalance ?? null,
    steps: [...input.steps],
    noticeKo: "변이 도구는 dryRun 미리보기 후 직접 실행을 눌렀을 때만 동작해요.",
    blockedReasonsKo: [],
    updatedAt: nowIso(input.now),
  };
}

export function createAgentPlanStep(input: Parameters<typeof makeStep>[0]): StudioAgentPlanStep {
  return makeStep(input);
}

export function appendTextDraftStep(
  plan: StudioAgentPlan,
  input: {
    readonly sceneText: string;
    readonly presetId?: string;
    readonly language?: "ko" | "en" | "ja";
    readonly providerLabel?: string;
    readonly estimatedCredits?: number;
    readonly paidCallRequired?: boolean;
    readonly now?: () => string;
  },
): StudioAgentPlan {
  const scene = (input.sceneText.trim() || plan.prompt.trim() || "현재 장면의 대사 후보를 정리해 주세요.").slice(0, 4000);
  const redacted = redactCreatorSensitiveText(scene);
  const charCount = redacted.sanitizedText.length;
  const providerLabel = input.providerLabel?.trim() || "선택한 텍스트 AI";
  const step = makeStep({
    toolName: "studio.account.generate_text",
    args: {
      presetId: input.presetId ?? "webtoon-dialogue",
      language: input.language ?? "ko",
      values: { scene },
      maxCredits: plan.maxCredits,
    },
    maxCredits: plan.maxCredits,
    estimatedCredits: input.estimatedCredits ?? 0,
    paidCallRequired: input.paidCallRequired ?? false,
    consentSummaryKo: `원고 요약(${charCount}자)을 ${providerLabel}로 보내는 데 동의해요 (학습 미사용)`,
  });
  return {
    ...plan,
    steps: [...plan.steps, step],
    phase: "awaiting-approval",
    noticeKo: "외부 텍스트 초안 단계를 추가했어요. 미리보기와 전송 동의 후 실행해 주세요.",
    updatedAt: nowIso(input.now),
  };
}

export function setStepConsent(plan: StudioAgentPlan, stepId: string, granted: boolean, now?: () => string): StudioAgentPlan {
  const at = nowIso(now);
  return {
    ...plan,
    steps: plan.steps.map((step) =>
      step.id === stepId
        ? {
            ...step,
            consentGranted: granted,
            consentGrantedAt: granted ? at : null,
            errorCode: granted && step.errorCode === "external_consent_required" ? null : step.errorCode,
            status: granted && step.status === "blocked" && step.errorCode === "external_consent_required"
              ? (step.dryRunPreview ? "previewed" : "pending")
              : step.status,
          }
        : step,
    ),
    updatedAt: at,
  };
}

export function setPlanMaxCredits(plan: StudioAgentPlan, rawMaxCredits: number, now?: () => string): StudioAgentPlan {
  if (!isStudioAiCreditLimit(rawMaxCredits)) return plan;
  return {
    ...plan,
    maxCredits: rawMaxCredits,
    steps: plan.steps.map((step) =>
      step.riskClass === "remote-billable"
        ? {
            ...step,
            maxCredits: rawMaxCredits,
            args: { ...step.args, maxCredits: rawMaxCredits },
            errorCode: step.errorCode === "credit_limit_exceeded" || step.errorCode === "credit_limit_required" ? null : step.errorCode,
            status:
              step.status === "blocked" && (step.errorCode === "credit_limit_exceeded" || step.errorCode === "credit_limit_required")
                ? (step.dryRunPreview ? "previewed" : "pending")
                : step.status,
          }
        : step,
    ),
    noticeKo: rawMaxCredits === 0
      ? "크레딧 상한을 0(₩0 무료 우선)으로 맞췄어요."
      : `크레딧 상한을 ${rawMaxCredits}로 설정했어요. 최종 차감은 서버 원장이 결정해요.`,
    updatedAt: nowIso(now),
  };
}

export function createStudioAgentPlanRunner(deps: {
  readonly transport: StudioAgentToolTransport;
  readonly receiptStore?: StudioAgentReceiptStore;
  readonly ownerKey?: string;
  readonly now?: () => string;
}) {
  const { transport, receiptStore, ownerKey = "guest", now } = deps;

  async function saveReceipt(
    plan: StudioAgentPlan,
    step: StudioAgentPlanStep,
    status: "dry-run" | "executed" | "verified" | "skipped" | "aborted" | "blocked" | "conflict" | "failed",
    extra?: { readonly errorCode?: string | null; readonly outputDigest?: string | null; readonly verifiedRevision?: number | null; readonly chargedCredits?: number | null },
  ): Promise<void> {
    if (!receiptStore) return;
    try {
      await receiptStore.record(
        {
          operationId: step.operationId,
          planId: plan.planId,
          toolName: step.toolName,
          riskClass: step.riskClass,
          status,
          consentGrantedAt: step.consentGrantedAt,
          maxCredits: step.maxCredits,
          chargedCredits: extra?.chargedCredits ?? step.billing?.chargedCredits ?? null,
          expectedRevision: step.expectedRevision,
          verifiedRevision: extra?.verifiedRevision ?? step.verifiedRevision,
          outputDigest: extra?.outputDigest ?? step.outputDigest,
          errorCode: extra?.errorCode ?? null,
          recordedAt: nowIso(now),
        },
        ownerKey,
      );
    } catch {
      // 영수증 저장 실패가 실행 결과를 덮어쓰지 않도록 조용히 흘리지 않고 호출 측 요약에서 분리 관리한다.
    }
  }

  async function previewStep(plan: StudioAgentPlan, stepId: string, signal?: AbortSignal): Promise<StudioAgentPlan> {
    const step = plan.steps.find((item) => item.id === stepId);
    if (!step) return plan;
    const def = getAgentToolDefinition(step.toolName);
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });

    try {
      const validated = validateAgentToolInput(step.toolName, { ...step.args, dryRun: true });
      if (!validated.ok) {
        const blocked: StudioAgentPlanStep = { ...step, status: "blocked", errorCode: validated.code, resultSummaryKo: validated.messageKo };
        await saveReceipt(plan, blocked, "blocked", { errorCode: validated.code });
        return replaceStep(plan, blocked, validated.messageKo, undefined, now);
      }
      if (controller.signal.aborted) {
        const aborted: StudioAgentPlanStep = { ...step, status: "aborted", errorCode: "aborted", resultSummaryKo: "미리보기를 중단했어요." };
        await saveReceipt(plan, aborted, "aborted", { errorCode: "aborted" });
        return replaceStep(plan, aborted, "사용자 요청으로 미리보기를 중단했어요.", "blocked", now);
      }
      const response = await transport.invoke({
        toolName: step.toolName,
        args: validated.value,
        operationId: step.operationId,
        dryRun: true,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        const aborted: StudioAgentPlanStep = { ...step, status: "aborted", errorCode: "aborted", resultSummaryKo: "미리보기를 중단했어요." };
        await saveReceipt(plan, aborted, "aborted", { errorCode: "aborted" });
        return replaceStep(plan, aborted, "사용자 요청으로 미리보기를 중단했어요.", "blocked", now);
      }
      if (!response.ok) {
        const failed: StudioAgentPlanStep = { ...step, status: "failed", errorCode: response.code, resultSummaryKo: response.messageKo };
        await saveReceipt(plan, failed, "failed", { errorCode: response.code });
        return replaceStep(plan, failed, response.messageKo, undefined, now);
      }
      const preview: StudioAgentDryRunPreview = {
        summaryKo: response.summaryKo,
        diffLines: response.diffLines ?? [],
        estimatedCredits: response.estimatedCredits ?? step.estimatedCredits,
        externalCharCount: response.externalCharCount ?? 0,
        previewedAt: nowIso(now),
        ...(response.output !== undefined ? { previewData: response.output } : {}),
      };
      const nextStep: StudioAgentPlanStep = {
        ...step,
        status: "previewed",
        dryRunPreview: preview,
        estimatedCredits: preview.estimatedCredits,
        consentSummaryKo: def.requiresExternalConsent && preview.externalCharCount > 0
          ? `원고 요약(${preview.externalCharCount}자)을 선택한 AI로 보내는 데 동의해요 (학습 미사용)`
          : step.consentSummaryKo,
        errorCode: null,
        resultSummaryKo: preview.summaryKo,
      };
      await saveReceipt(plan, nextStep, "dry-run");
      return replaceStep(plan, nextStep, `${def.labelKo} 미리보기를 마쳤어요. 확인 후 실행해 주세요.`, "awaiting-approval", now);
    } catch (cause) {
      const aborted = isAbortError(cause, controller.signal);
      const nextStep: StudioAgentPlanStep = {
        ...step,
        status: aborted ? "aborted" : "failed",
        errorCode: aborted ? "aborted" : "preview_failed",
        resultSummaryKo: aborted ? "미리보기를 중단했어요." : "미리보기 중 오류가 발생했어요.",
      };
      await saveReceipt(plan, nextStep, aborted ? "aborted" : "failed", { errorCode: nextStep.errorCode });
      return replaceStep(plan, nextStep, nextStep.resultSummaryKo ?? "", aborted ? "blocked" : undefined, now);
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }

  async function executeStep(
    plan: StudioAgentPlan,
    stepId: string,
    signal?: AbortSignal,
    localStoryboard?: { readonly prepare?: () => boolean; readonly commit?: (output: unknown) => boolean },
  ): Promise<StudioAgentPlan> {
    const step = plan.steps.find((item) => item.id === stepId);
    if (!step) return plan;
    const def = getAgentToolDefinition(step.toolName);
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const isLocalStoryboard = step.toolName === "studio.local.assemble_storyboard_cuts";
    const rejectCanvas = async () => {
      const resultSummaryKo =
        "현재 캔버스에 콘티를 반영하지 못했어요. 편집 잠금, 열린 페이지 또는 이후 편집 내용을 확인한 뒤 다시 실행해 주세요.";
      const failed: StudioAgentPlanStep = {
        ...step, status: "failed", verificationStatus: "unverified", verifiedRevision: null,
        outputDigest: null, resultOutput: null, resultSummaryKo, errorCode: "canvas_commit_rejected",
      };
      await saveReceipt(plan, failed, "failed", { errorCode: "canvas_commit_rejected" });
      return replaceStep(plan, failed, resultSummaryKo, "awaiting-approval", now);
    };

    try {
      if (controller.signal.aborted) {
        const aborted: StudioAgentPlanStep = { ...step, status: "aborted", errorCode: "aborted", resultSummaryKo: "실행 전에 중단했어요." };
        await saveReceipt(plan, aborted, "aborted", { errorCode: "aborted" });
        return replaceStep(plan, aborted, "사용자 요청으로 실행을 중단했어요.", "blocked", now);
      }
      // 1) 모든 변이 도구는 반드시 dryRun:true 미리보기를 먼저 통과해야 한다.
      if (def.requiresDryRun && !step.dryRunPreview) {
        const blocked: StudioAgentPlanStep = {
          ...step,
          status: "blocked",
          errorCode: "dry_run_required",
          resultSummaryKo: "변경 전에 dryRun 미리보기를 먼저 확인해 주세요.",
        };
        await saveReceipt(plan, blocked, "blocked", { errorCode: "dry_run_required" });
        return replaceStep(plan, blocked, blocked.resultSummaryKo ?? "", "awaiting-approval", now);
      }
      // 2) 외부 전송 도구는 consentGranted === true가 아니면 fail-closed 차단한다.
      if (def.requiresExternalConsent && step.consentGranted !== true) {
        const blocked: StudioAgentPlanStep = {
          ...step,
          status: "blocked",
          errorCode: "external_consent_required",
          resultSummaryKo: "외부 전송 동의 체크 후 실행할 수 있어요.",
        };
        await saveReceipt(plan, blocked, "blocked", { errorCode: "external_consent_required" });
        return replaceStep(plan, blocked, blocked.resultSummaryKo ?? "", "awaiting-approval", now);
      }
      // 3) 유료·외부 호출은 maxCredits 기본 0(₩0 우선) 및 사용자 명시 상한을 강제한다.
      if (def.requiresCreditLimit) {
        const cap = step.maxCredits;
        if (!isStudioAiCreditLimit(cap)) {
          const blocked: StudioAgentPlanStep = { ...step, status: "blocked", errorCode: "invalid_credit_limit", resultSummaryKo: "maxCredits는 0 이상의 정수여야 해요." };
          await saveReceipt(plan, blocked, "blocked", { errorCode: "invalid_credit_limit" });
          return replaceStep(plan, blocked, blocked.resultSummaryKo ?? "", "awaiting-approval", now);
        }
        if (step.paidCallRequired && cap === 0) {
          const blocked: StudioAgentPlanStep = { ...step, status: "blocked", errorCode: "credit_limit_required", resultSummaryKo: "유료 호출은 maxCredits 상한을 직접 입력해야 실행할 수 있어요." };
          await saveReceipt(plan, blocked, "blocked", { errorCode: "credit_limit_required" });
          return replaceStep(plan, blocked, blocked.resultSummaryKo ?? "", "awaiting-approval", now);
        }
        if (step.estimatedCredits > cap) {
          const blocked: StudioAgentPlanStep = { ...step, status: "blocked", errorCode: "credit_limit_exceeded", resultSummaryKo: `예상 비용(${step.estimatedCredits}크레딧)이 설정한 상한(${cap})을 넘었어요.` };
          await saveReceipt(plan, blocked, "blocked", { errorCode: "credit_limit_exceeded" });
          return replaceStep(plan, blocked, blocked.resultSummaryKo ?? "", "awaiting-approval", now);
        }
        if (plan.creditBalance !== null && cap > plan.creditBalance) {
          const blocked: StudioAgentPlanStep = { ...step, status: "blocked", errorCode: "insufficient_credits", resultSummaryKo: `설정한 상한(${cap})이 보유 크레딧(${plan.creditBalance})보다 커요.` };
          await saveReceipt(plan, blocked, "blocked", { errorCode: "insufficient_credits" });
          return replaceStep(plan, blocked, blocked.resultSummaryKo ?? "", "awaiting-approval", now);
        }
      }

      const validated = validateAgentToolInput(step.toolName, { ...step.args, dryRun: false });
      if (!validated.ok) {
        const blocked: StudioAgentPlanStep = { ...step, status: "blocked", errorCode: validated.code, resultSummaryKo: validated.messageKo };
        await saveReceipt(plan, blocked, "blocked", { errorCode: validated.code });
        return replaceStep(plan, blocked, validated.messageKo, undefined, now);
      }

      if (isLocalStoryboard && localStoryboard?.prepare && !localStoryboard.prepare()) {
        return await rejectCanvas();
      }
      const response = await transport.invoke({
        toolName: step.toolName,
        args: validated.value,
        operationId: step.operationId,
        dryRun: false,
        signal: controller.signal,
      });

      if (controller.signal.aborted) {
        const aborted: StudioAgentPlanStep = { ...step, status: "aborted", errorCode: "aborted", resultSummaryKo: "실행을 중단했어요." };
        await saveReceipt(plan, aborted, "aborted", { errorCode: "aborted" });
        return replaceStep(plan, aborted, "사용자 요청으로 실행을 중단했어요.", "blocked", now);
      }

      if (!response.ok) {
        if (response.httpStatus === 409 || response.code === "conflict" || response.code === "session_revision_conflict") {
          const expected = step.expectedRevision ?? 0;
          const serverRev = response.serverRevision ?? null;
          const conflictStep: StudioAgentPlanStep = {
            ...step,
            status: "conflict",
            verificationStatus: "conflict",
            errorCode: "conflict",
            conflictInfo: {
              expectedRevision: expected,
              serverRevision: serverRev,
              summaryKo: serverRev !== null
                ? `충돌 감지 — 기대 revision ${expected}, 서버 revision ${serverRev}. 자동 덮어쓰기 없이 다시 불러와 비교하세요.`
                : "충돌 감지 — 다시 불러온 뒤 비교하세요.",
            },
            resultSummaryKo: "충돌 감지 — 다시 불러온 뒤 비교하세요.",
          };
          await saveReceipt(plan, conflictStep, "conflict", { errorCode: "conflict" });
          return replaceStep(plan, conflictStep, conflictStep.resultSummaryKo ?? "", "conflict", now);
        }
        const failed: StudioAgentPlanStep = { ...step, status: "failed", errorCode: response.code, resultSummaryKo: response.messageKo };
        await saveReceipt(plan, failed, "failed", { errorCode: response.code });
        return replaceStep(plan, failed, response.messageKo, undefined, now);
      }

      // 4) 실행 직후 revision/해시 검증
      const outputDigest = digestPayload(response.output ?? response.summaryKo);
      const billing = isStudioAiCreditBillingReceipt(response.billing) && response.billing.maxCredits === step.maxCredits
        ? response.billing
        : null;
      let verifiedRevision: number | null = response.savedRevision ?? null;
      let verificationStatus: StudioAgentPlanStep["verificationStatus"] = "verified";
      let resultSummaryKo = response.summaryKo;

      if (def.requiresExpectedRevision && transport.readRevision) {
        const targetKind = step.toolName === "studio.account.save_world" ? "world" : "session";
        const targetId = typeof validated.value.sessionId === "string" ? validated.value.sessionId : undefined;
        const readback = await transport.readRevision({ kind: targetKind, id: targetId, signal: controller.signal });
        if (!readback.ok) {
          verificationStatus = "unverified";
          resultSummaryKo = `${response.summaryKo} · 저장 후 revision 재확인은 못 했어요.`;
        } else if (response.savedRevision !== undefined && readback.revision !== response.savedRevision) {
          const conflictStep: StudioAgentPlanStep = {
            ...step,
            status: "conflict",
            verificationStatus: "conflict",
            verifiedRevision: readback.revision,
            outputDigest,
            errorCode: "revision_mismatch",
            conflictInfo: {
              expectedRevision: response.savedRevision,
              serverRevision: readback.revision,
              summaryKo: `저장 응답 revision(${response.savedRevision})과 재조회(${readback.revision})가 달라요. 다시 불러온 뒤 비교하세요.`,
            },
            resultSummaryKo: "충돌 감지 — 다시 불러온 뒤 비교하세요.",
          };
          await saveReceipt(plan, conflictStep, "conflict", { errorCode: "revision_mismatch", outputDigest, verifiedRevision: readback.revision });
          return replaceStep(plan, conflictStep, conflictStep.resultSummaryKo ?? "", "conflict", now);
        } else {
          verifiedRevision = readback.revision;
          resultSummaryKo = step.expectedRevision !== null
            ? `저장 revision ${step.expectedRevision} → ${readback.revision} 확인 완료`
            : `저장 revision ${readback.revision} 확인 완료`;
        }
      }

      const finalStatus = verificationStatus === "verified" ? "verified" : "executed";
      const completed: StudioAgentPlanStep = {
        ...step,
        status: finalStatus,
        verifiedRevision,
        verificationStatus,
        outputDigest,
        generatedText: extractStepGeneratedText(response.output),
        resultOutput: response.output ?? null,
        billing,
        errorCode: null,
        resultSummaryKo,
      };
      // Only the actual local canvas commit may authorize a verified handoff receipt.
      if (isLocalStoryboard && localStoryboard?.commit && !localStoryboard.commit(response.output)) {
        return await rejectCanvas();
      }
      await saveReceipt(plan, completed, finalStatus, { outputDigest, verifiedRevision, chargedCredits: billing?.chargedCredits ?? null });
      return replaceStep(plan, completed, resultSummaryKo, undefined, now);
    } catch (cause) {
      const aborted = isAbortError(cause, controller.signal);
      const nextStep: StudioAgentPlanStep = {
        ...step,
        status: aborted ? "aborted" : "failed",
        errorCode: aborted ? "aborted" : "execution_failed",
        resultSummaryKo: aborted ? "사용자 요청으로 실행을 중단했어요." : "실행 중 오류가 발생했어요. 자동 재시도하지 않아요.",
      };
      await saveReceipt(plan, nextStep, aborted ? "aborted" : "failed", { errorCode: nextStep.errorCode });
      return replaceStep(plan, nextStep, nextStep.resultSummaryKo ?? "", aborted ? "blocked" : undefined, now);
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }

  async function skipStep(plan: StudioAgentPlan, stepId: string): Promise<StudioAgentPlan> {
    const step = plan.steps.find((item) => item.id === stepId);
    if (!step) return plan;
    const skipped: StudioAgentPlanStep = { ...step, status: "skipped", resultSummaryKo: "건너뛰었어요." };
    await saveReceipt(plan, skipped, "skipped");
    return replaceStep(plan, skipped, `${step.labelKo} 단계를 건너뛰었어요.`, undefined, now);
  }

  async function advanceStep(plan: StudioAgentPlan, stepId: string, signal?: AbortSignal): Promise<StudioAgentPlan> {
    const step = plan.steps.find((item) => item.id === stepId);
    if (!step) return plan;
    const def = getAgentToolDefinition(step.toolName);
    if (def.requiresDryRun && !step.dryRunPreview) {
      return previewStep(plan, stepId, signal);
    }
    return executeStep(plan, stepId, signal);
  }

  return { previewStep, executeStep, advanceStep, skipStep };
}
