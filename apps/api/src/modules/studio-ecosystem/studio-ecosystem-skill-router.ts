import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

import { BadRequestException } from "@nestjs/common";

import { boundedInteger, boundedText } from "./studio-ecosystem-actor";
import { optionalBoolean, optionalText } from "./studio-ecosystem-persistence";

export interface StudioSkillRouteInput {
  readonly query: string;
  readonly priorQuery?: string;
  readonly alreadyLoadedSkills?: string | readonly string[];
  readonly topK?: number;
  readonly maxContextTokens?: number;
  readonly maxParallelAgents?: number;
  readonly files?: string;
  readonly includeVirtual?: boolean;
  readonly includePlan?: boolean;
  readonly capsule?: boolean;
}

export interface StudioRoutedSkillItem {
  readonly name: string;
  readonly folder: string;
  readonly score: number;
  readonly mmrScore: number;
  readonly confidence: number;
  readonly facetCoveragePct: number;
  readonly activation: string;
  readonly description: string;
  readonly matchedFacets: readonly string[];
  readonly imeRecovered?: readonly string[];
  readonly fuzzyRecovered?: readonly string[];
  readonly capsule?: string;
  readonly virtual?: boolean;
}

export interface StudioSkillExecutionStep {
  readonly step: number;
  readonly wave: number;
  readonly laneId: string;
  readonly executionMode: "parallel" | "sequential";
  readonly dependsOnSteps: readonly number[];
  readonly phaseOrder: number;
  readonly phaseId: string;
  readonly phaseKo: string;
  readonly gateCheckKo?: string;
  readonly skill: string;
  readonly folder: string;
  readonly confidence: number;
  readonly activation: string;
  readonly targetFacets: readonly string[];
}

export type StudioSkillWorktreeIsolationMode =
  | "readonly-shared"
  | "disjoint-files"
  | "cow-worktree"
  | "sequential-main";

export type StudioSkillMergeGateMode =
  | "no-merge-needed"
  | "direct-fast-forward"
  | "three-way-ast-merge";

export type StudioSkillSubagentRole =
  | "architect-planner"
  | "core-implementer"
  | "ux-prose-polisher"
  | "readonly-verifier";

export type StudioSkillConflictRisk = "none" | "low" | "high";

export type StudioSkillRollbackStrategy =
  | "none"
  | "git-worktree-drop"
  | "scoped-file-checkout"
  | "git-stash-checkpoint";

export type StudioSkillEscalationPolicy =
  | "report-blocker-only"
  | "retry-in-isolated-worktree"
  | "targeted-repair-and-reverify"
  | "rollback-and-replan";

export type StudioSkillEnvelopeFormat =
  | "json-task"
  | "yaml-ticket"
  | "xml-prompt"
  | "markdown-checklist"
  | "chat-transcript"
  | "sarif-finding"
  | "http-exchange"
  | "ci-test-report"
  | "jsonl-log-stream"
  | "github-actions-log"
  | "otel-trace-json"
  | "playwright-report-json"
  | "gitlab-ci-log"
  | "vitest-jest-json"
  | "cargo-rustc-json"
  | "eslint-biome-json"
  | "tsc-compiler-log"
  | "pytest-console-log"
  | "ruff-mypy-pyright-log"
  | "go-test-golangci-log"
  | "apple-crash-ips-log"
  | "gradle-maven-build-log"
  | "dependency-vuln-audit-json"
  | "xcodebuild-swift-diag-log"
  | "lighthouse-webvitals-json"
  | "docker-buildkit-compose-log"
  | "sentry-crashlytics-event-json"
  | "kubernetes-kubectl-events-log"
  | "terraform-iac-plan-log"
  | null;

export interface StudioSkillWorkPacket {
  readonly laneId: string;
  readonly wave: number;
  readonly assignedWorkerSlot: number;
  readonly executionMode: "parallel" | "sequential";
  readonly isolationMode: StudioSkillWorktreeIsolationMode;
  readonly conflictRisk: StudioSkillConflictRisk;
  readonly mergeGate: StudioSkillMergeGateMode;
  readonly rollbackStrategy: StudioSkillRollbackStrategy;
  readonly escalationPolicy: StudioSkillEscalationPolicy;
  readonly recommendedRole: StudioSkillSubagentRole;
  readonly verifyCommand: string;
  readonly producesArtifacts: readonly string[];
  readonly consumesArtifacts: readonly string[];
  readonly dependsOnLanes: readonly string[];
  readonly phaseId: string;
  readonly readOnlyAudit: boolean;
  readonly skill: string;
  readonly activation: string;
  readonly estimatedContextTokens: number;
  readonly estimatedDurationSec: number;
  readonly startOffsetSec: number;
  readonly endOffsetSec: number;
  readonly slackSec: number;
  readonly onCriticalPath: boolean;
  readonly scopedFacets: readonly string[];
  readonly scopedFiles: readonly string[];
  readonly gateCheckKo: string;
}

export interface StudioSkillActivationBundle {
  readonly parallelWaves: number;
  readonly handoffBarrierCount: number;
  readonly maxConcurrency: number;
  readonly recommendedParallelAgents: number;
  readonly marginalAgentGainSec: number;
  readonly ceilingGapSec: number;
  readonly dagSaturationPct: number;
  readonly concurrencyCapApplied: number | null;
  readonly workerUtilizationPct: number;
  readonly workerLoadSkewPct: number;
  readonly serialFractionPct: number;
  readonly criticalPathWorkSharePct: number;
  readonly bottleneckLaneId: string | null;
  readonly bottleneckSharePct: number;
  readonly bottleneckReliefSec: number;
  readonly criticalPathSteps: number;
  readonly parallelSpeedup: number;
  readonly realizedSpeedup: number;
  readonly dagMaxSpeedup: number;
  readonly totalEstimatedContextTokens: number;
  readonly criticalPathTokens: number;
  readonly maxSlotTokens: number;
  readonly contextBudgetTokens: number | null;
  readonly budgetUtilizationPct: number | null;
  readonly estimatedSequentialSec: number;
  readonly estimatedWallClockSec: number;
  readonly realizedSaveSec: number;
  readonly idleWorkerSlotSec: number;
  readonly totalSlackSec: number;
  readonly criticalPathLanes: readonly string[];
  readonly readyLanes: readonly string[];
  readonly geminiSkills: readonly string[];
  readonly localPaths: readonly string[];
  readonly batchDirective: string;
  readonly workPackets: readonly StudioSkillWorkPacket[];
}

export type StudioSkillPhaseLockMode = "readonly-audit" | "architecture-only" | null;

export interface StudioSkillRouteOutput {
  readonly engine: string;
  readonly routeUs: number;
  readonly inputRedacted: boolean;
  readonly totalMatched: number;
  readonly collectiveCoveragePct: number;
  readonly uncoveredFacets: readonly string[];
  readonly envelopeFormatDetected: StudioSkillEnvelopeFormat;
  readonly diagnosticsDetected: readonly string[];
  readonly codeSignaturesDetected: readonly string[];
  readonly cliUrlSignalsDetected: readonly string[];
  readonly fencedLangsDetected: readonly string[];
  readonly completedTasksDetected: readonly string[];
  readonly transcriptTurnsDetected: number;
  readonly negatedTargets: readonly string[];
  readonly pinnedSkills: readonly string[];
  readonly dedupedLoadedSkills: readonly string[];
  readonly prunedByBudgetSkills: readonly string[];
  readonly sessionCarryoverUsed: boolean;
  readonly phaseLock: StudioSkillPhaseLockMode;
  readonly inlineFilesDetected: readonly string[];
  readonly diffFilesDetected: readonly string[];
  readonly skills: readonly StudioRoutedSkillItem[];
  readonly executionPlan?: readonly StudioSkillExecutionStep[];
  readonly activationBundle?: StudioSkillActivationBundle;
  readonly virtualHints?: readonly {
    readonly name: string;
    readonly score: number;
    readonly activation: string;
    readonly description: string;
  }[];
}

interface RawRouterItem {
  readonly name: string;
  readonly folder: string;
  readonly score: number;
  readonly mmrScore: number;
  readonly confidence: number;
  readonly facetCoveragePct: number;
  readonly activation: string;
  readonly description: string;
  readonly matchedFacets: readonly string[];
  readonly imeRecovered?: readonly string[];
  readonly fuzzyRecovered?: readonly string[];
  readonly capsule?: string;
  readonly virtual?: boolean;
}

interface RawExecutionStep {
  readonly step: number;
  readonly wave?: number;
  readonly laneId?: string;
  readonly executionMode?: "parallel" | "sequential";
  readonly dependsOnSteps?: readonly number[];
  readonly phaseOrder: number;
  readonly phaseId: string;
  readonly phaseKo: string;
  readonly gateCheckKo?: string;
  readonly skill: string;
  readonly folder: string;
  readonly confidence: number;
  readonly activation: string;
  readonly targetFacets: readonly string[];
}

interface RawWorkPacket {
  readonly laneId: string;
  readonly wave: number;
  readonly assignedWorkerSlot?: number;
  readonly executionMode: "parallel" | "sequential";
  readonly isolationMode?: StudioSkillWorktreeIsolationMode;
  readonly conflictRisk?: StudioSkillConflictRisk;
  readonly mergeGate?: StudioSkillMergeGateMode;
  readonly rollbackStrategy?: StudioSkillRollbackStrategy;
  readonly escalationPolicy?: StudioSkillEscalationPolicy;
  readonly recommendedRole?: StudioSkillSubagentRole;
  readonly verifyCommand?: string;
  readonly producesArtifacts?: readonly string[];
  readonly consumesArtifacts?: readonly string[];
  readonly dependsOnLanes?: readonly string[];
  readonly phaseId: string;
  readonly readOnlyAudit?: boolean;
  readonly skill: string;
  readonly activation: string;
  readonly estimatedContextTokens?: number;
  readonly estimatedDurationSec?: number;
  readonly startOffsetSec?: number;
  readonly endOffsetSec?: number;
  readonly slackSec?: number;
  readonly onCriticalPath?: boolean;
  readonly scopedFacets?: readonly string[];
  readonly scopedFiles?: readonly string[];
  readonly gateCheckKo?: string;
}

interface RawActivationBundle {
  readonly parallelWaves: number;
  readonly handoffBarrierCount?: number;
  readonly maxConcurrency: number;
  readonly recommendedParallelAgents?: number;
  readonly marginalAgentGainSec?: number;
  readonly ceilingGapSec?: number;
  readonly dagSaturationPct?: number;
  readonly concurrencyCapApplied?: number | null;
  readonly workerUtilizationPct?: number;
  readonly workerLoadSkewPct?: number;
  readonly serialFractionPct?: number;
  readonly criticalPathWorkSharePct?: number;
  readonly bottleneckLaneId?: string | null;
  readonly bottleneckSharePct?: number;
  readonly bottleneckReliefSec?: number;
  readonly criticalPathSteps?: number;
  readonly parallelSpeedup?: number;
  readonly realizedSpeedup?: number;
  readonly dagMaxSpeedup?: number;
  readonly totalEstimatedContextTokens?: number;
  readonly criticalPathTokens?: number;
  readonly maxSlotTokens?: number;
  readonly contextBudgetTokens?: number | null;
  readonly budgetUtilizationPct?: number | null;
  readonly estimatedSequentialSec?: number;
  readonly estimatedWallClockSec?: number;
  readonly realizedSaveSec?: number;
  readonly idleWorkerSlotSec?: number;
  readonly totalSlackSec?: number;
  readonly criticalPathLanes?: readonly string[];
  readonly readyLanes?: readonly string[];
  readonly geminiSkills: readonly string[];
  readonly localPaths: readonly string[];
  readonly batchDirective: string;
  readonly workPackets?: readonly RawWorkPacket[];
}

interface RawRouterModule {
  routeInternal(
    query: string,
    opts: {
      readonly topK: number;
      readonly maxContextTokens?: number;
      readonly maxParallelAgents?: number;
      readonly cwd: string;
      readonly files: string | null;
      readonly priorQuery?: string | null;
      readonly alreadyLoadedSkills?: string | readonly string[] | null;
      readonly gemini: boolean;
      readonly wantVirtualHints: boolean;
      readonly plan: boolean;
      readonly capsule: boolean;
      readonly probeFileHeaders?: boolean;
    },
  ): {
    readonly results: readonly RawRouterItem[];
    readonly collectiveCoveragePct?: number;
    readonly uncoveredFacets?: readonly string[];
    readonly envelopeFormatDetected?: StudioSkillEnvelopeFormat;
    readonly diagnosticsDetected?: readonly string[];
    readonly codeSignaturesDetected?: readonly string[];
    readonly cliUrlSignalsDetected?: readonly string[];
    readonly fencedLangsDetected?: readonly string[];
    readonly completedTasksDetected?: readonly string[];
    readonly transcriptTurnsDetected?: number;
    readonly negatedTargets?: readonly string[];
    readonly pinnedSkills?: readonly string[];
    readonly dedupedLoadedSkills?: readonly string[];
    readonly prunedByBudgetSkills?: readonly string[];
    readonly sessionCarryoverUsed?: boolean;
    readonly phaseLock?: StudioSkillPhaseLockMode;
    readonly inlineFilesDetected?: readonly string[];
    readonly diffFilesDetected?: readonly string[];
    readonly executionPlan?: readonly RawExecutionStep[];
    readonly activationBundle?: RawActivationBundle;
    readonly virtualHints: readonly {
      readonly name: string;
      readonly score: number;
      readonly activation: string;
      readonly description: string;
    }[];
  };
}

const SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/gu,
  /\bghp_[A-Za-z0-9]{20,}\b/gu,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/gu,
  /\bAIza[A-Za-z0-9_-]{24,}\b/gu,
  /\bBearer[ \t]+[A-Za-z0-9._-]{16,}\b/gu,
  /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----/gu,
];

const EMAIL_REDACTION_PATTERN =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}(?![A-Za-z0-9-])/gu;

function redactText(raw: string): string {
  let out = raw;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, "[비밀값 마스킹됨]");
  }
  return out
    .replace(EMAIL_REDACTION_PATTERN, "[이메일 비공개]")
    .replace(/\/Users\/[^/"\s]+\/\.agents\/skills\//gu, "~/.agents/skills/")
    .replace(/\/home\/[^/"\s]+\/\.agents\/skills\//gu, "~/.agents/skills/");
}

function parseOptionalLoadedSkills(
  raw: unknown,
): { readonly clean: string | readonly string[] | null; readonly redacted: boolean } {
  if (raw === undefined || raw === null) {
    return { clean: null, redacted: false };
  }
  if (typeof raw === "string") {
    const validated = optionalText(raw, "활성 로드 스킬 목록", 600);
    if (!validated) return { clean: null, redacted: false };
    const clean = redactText(validated).trim();
    return { clean: clean.length > 0 ? clean : null, redacted: clean !== validated.trim() };
  }
  if (!Array.isArray(raw)) {
    throw new BadRequestException("활성 로드 스킬 목록은 문자열 또는 문자열 배열이어야 해요.");
  }
  if (raw.length > 24) {
    throw new BadRequestException("활성 로드 스킬 목록은 최대 24개까지 지정할 수 있어요.");
  }
  let redacted = false;
  const items: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      throw new BadRequestException("활성 로드 스킬 항목은 문자열이어야 해요.");
    }
    const validated = optionalText(item, "활성 로드 스킬 항목", 80);
    if (!validated) continue;
    const clean = redactText(validated).trim();
    if (clean !== validated.trim()) redacted = true;
    if (clean.length > 0) items.push(clean);
  }
  return { clean: items.length > 0 ? items : null, redacted };
}

function locateRepoRoot(): string {
  let cursor = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = resolve(cursor, ".agents", "skills", "auto-skill-router", "scripts", "skill-router.cjs");
    if (existsSync(candidate)) return cursor;
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return process.cwd();
}

let cachedRouter: { repoRoot: string; mod: RawRouterModule } | null = null;

function loadRouter(): { repoRoot: string; mod: RawRouterModule } {
  if (cachedRouter) return cachedRouter;
  const repoRoot = locateRepoRoot();
  const entryPath = resolve(repoRoot, ".agents", "skills", "auto-skill-router", "scripts", "skill-router.cjs");
  const req = createRequire(resolve(repoRoot, "package.json"));
  cachedRouter = { repoRoot, mod: req(entryPath) as RawRouterModule };
  return cachedRouter;
}

export function executeStudioSkillRoute(input: StudioSkillRouteInput): StudioSkillRouteOutput {
  const rawQuery = boundedText(input?.query, "스킬 라우팅 요청", 1500);
  const cleanQuery = redactText(rawQuery).trim();
  let inputRedacted = cleanQuery !== rawQuery.trim();
  if (cleanQuery.length < 2) {
    throw new BadRequestException("스킬 라우팅 요청은 2자 이상이어야 해요.");
  }
  const topK = input?.topK === undefined ? 3 : boundedInteger(input.topK, "추천 스킬 개수", 1, 5);
  const maxContextTokens =
    input?.maxContextTokens === undefined || input?.maxContextTokens === null
      ? undefined
      : boundedInteger(input.maxContextTokens, "컨텍스트 토큰 예산", 180, 24000);
  const maxParallelAgents =
    input?.maxParallelAgents === undefined || input?.maxParallelAgents === null
      ? undefined
      : boundedInteger(input.maxParallelAgents, "최대 병렬 에이전트 수", 1, 8);
  const rawFiles = optionalText(input?.files, "작업 파일 경로", 400);
  const cleanFiles = rawFiles ? redactText(rawFiles) : null;
  if (rawFiles && cleanFiles !== rawFiles) inputRedacted = true;

  const rawPrior = optionalText(input?.priorQuery, "이전 턴 요청", 1500);
  const cleanPrior = rawPrior ? redactText(rawPrior).trim() : null;
  if (rawPrior && cleanPrior !== rawPrior.trim()) inputRedacted = true;

  const loadedParsed = parseOptionalLoadedSkills(input?.alreadyLoadedSkills);
  if (loadedParsed.redacted) inputRedacted = true;

  const includeVirtual = optionalBoolean(input?.includeVirtual, "가상 스킬 포함 여부") ?? true;
  const includePlan = optionalBoolean(input?.includePlan, "실행 DAG 포함 여부") ?? true;
  const capsule = optionalBoolean(input?.capsule, "캡슐 요약 포함 여부") ?? false;

  const { repoRoot, mod } = loadRouter();
  const t0 = process.hrtime.bigint();
  const {
    results,
    virtualHints,
    collectiveCoveragePct,
    uncoveredFacets,
    envelopeFormatDetected,
    diagnosticsDetected,
    codeSignaturesDetected,
    cliUrlSignalsDetected,
    fencedLangsDetected,
    completedTasksDetected,
    transcriptTurnsDetected,
    negatedTargets,
    pinnedSkills,
    dedupedLoadedSkills,
    prunedByBudgetSkills,
    sessionCarryoverUsed,
    phaseLock,
    inlineFilesDetected,
    diffFilesDetected,
    executionPlan,
    activationBundle,
  } = mod.routeInternal(cleanQuery, {
    topK,
    ...(maxContextTokens !== undefined ? { maxContextTokens } : {}),
    ...(maxParallelAgents !== undefined ? { maxParallelAgents } : {}),
    cwd: repoRoot,
    files: cleanFiles,
    priorQuery: cleanPrior,
    alreadyLoadedSkills: loadedParsed.clean,
    gemini: includeVirtual,
    wantVirtualHints: !includeVirtual,
    plan: includePlan,
    capsule,
    probeFileHeaders: false,
  });
  const routeUs = Number((Number(process.hrtime.bigint() - t0) / 1000).toFixed(1));

  const skills: StudioRoutedSkillItem[] = results.map((item) => ({
    name: item.name,
    folder: item.folder,
    score: item.score,
    mmrScore: item.mmrScore,
    confidence: item.confidence,
    facetCoveragePct: item.facetCoveragePct,
    activation: redactText(item.activation),
    description: redactText(item.description),
    matchedFacets: item.matchedFacets.map((f) => redactText(f)),
    ...(item.imeRecovered ? { imeRecovered: item.imeRecovered.map((v) => redactText(v)) } : {}),
    ...(item.fuzzyRecovered ? { fuzzyRecovered: item.fuzzyRecovered.map((v) => redactText(v)) } : {}),
    ...(item.capsule ? { capsule: redactText(item.capsule) } : {}),
    ...(item.virtual ? { virtual: true } : {}),
  }));

  const sanitizedPlan: StudioSkillExecutionStep[] | undefined = includePlan
    ? (executionPlan ?? []).map((step) => ({
        step: step.step,
        wave: step.wave ?? step.step,
        laneId: step.laneId ?? `W${step.step}`,
        executionMode: step.executionMode ?? "sequential",
        dependsOnSteps: step.dependsOnSteps ?? [],
        phaseOrder: step.phaseOrder,
        phaseId: step.phaseId,
        phaseKo: step.phaseKo,
        ...(step.gateCheckKo ? { gateCheckKo: redactText(step.gateCheckKo) } : {}),
        skill: step.skill,
        folder: step.folder,
        confidence: step.confidence,
        activation: redactText(step.activation),
        targetFacets: step.targetFacets.map((f) => redactText(f)),
      }))
    : undefined;

  const sanitizedBundle: StudioSkillActivationBundle | undefined =
    includePlan && activationBundle
      ? {
          parallelWaves: activationBundle.parallelWaves,
          handoffBarrierCount:
            activationBundle.handoffBarrierCount ?? Math.max(0, activationBundle.parallelWaves - 1),
          maxConcurrency: activationBundle.maxConcurrency,
          recommendedParallelAgents:
            activationBundle.recommendedParallelAgents ?? activationBundle.maxConcurrency ?? 0,
          marginalAgentGainSec: activationBundle.marginalAgentGainSec ?? 0,
          ceilingGapSec: activationBundle.ceilingGapSec ?? 0,
          dagSaturationPct: activationBundle.dagSaturationPct ?? 0,
          concurrencyCapApplied: activationBundle.concurrencyCapApplied ?? null,
          workerUtilizationPct: activationBundle.workerUtilizationPct ?? 0,
          workerLoadSkewPct: activationBundle.workerLoadSkewPct ?? 0,
          serialFractionPct: activationBundle.serialFractionPct ?? 0,
          criticalPathWorkSharePct: activationBundle.criticalPathWorkSharePct ?? 0,
          bottleneckLaneId: activationBundle.bottleneckLaneId ? redactText(activationBundle.bottleneckLaneId) : null,
          bottleneckSharePct: activationBundle.bottleneckSharePct ?? 0,
          bottleneckReliefSec: activationBundle.bottleneckReliefSec ?? 0,
          criticalPathSteps: activationBundle.criticalPathSteps ?? activationBundle.parallelWaves,
          parallelSpeedup: activationBundle.parallelSpeedup ?? 1,
          realizedSpeedup: activationBundle.realizedSpeedup ?? activationBundle.parallelSpeedup ?? 1,
          dagMaxSpeedup: activationBundle.dagMaxSpeedup ?? activationBundle.realizedSpeedup ?? 1,
          totalEstimatedContextTokens: activationBundle.totalEstimatedContextTokens ?? 0,
          criticalPathTokens: activationBundle.criticalPathTokens ?? activationBundle.totalEstimatedContextTokens ?? 0,
          maxSlotTokens: activationBundle.maxSlotTokens ?? activationBundle.totalEstimatedContextTokens ?? 0,
          contextBudgetTokens: activationBundle.contextBudgetTokens ?? null,
          budgetUtilizationPct: activationBundle.budgetUtilizationPct ?? null,
          estimatedSequentialSec: activationBundle.estimatedSequentialSec ?? 0,
          estimatedWallClockSec: activationBundle.estimatedWallClockSec ?? 0,
          realizedSaveSec: activationBundle.realizedSaveSec ?? 0,
          idleWorkerSlotSec: activationBundle.idleWorkerSlotSec ?? 0,
          totalSlackSec: activationBundle.totalSlackSec ?? 0,
          criticalPathLanes: (activationBundle.criticalPathLanes ?? []).map((l) => redactText(l)),
          readyLanes: (activationBundle.readyLanes ?? []).map((l) => redactText(l)),
          geminiSkills: activationBundle.geminiSkills.map((g) => redactText(g)),
          localPaths: activationBundle.localPaths.map((p) => redactText(p)),
          batchDirective: redactText(activationBundle.batchDirective),
          workPackets: (activationBundle.workPackets ?? []).map((pkt) => ({
            laneId: pkt.laneId,
            wave: pkt.wave,
            assignedWorkerSlot: pkt.assignedWorkerSlot ?? 1,
            executionMode: pkt.executionMode,
            isolationMode: pkt.isolationMode ?? "sequential-main",
            conflictRisk: pkt.conflictRisk ?? "low",
            mergeGate: pkt.mergeGate ?? "direct-fast-forward",
            rollbackStrategy: pkt.rollbackStrategy ?? "git-stash-checkpoint",
            escalationPolicy: pkt.escalationPolicy ?? "rollback-and-replan",
            recommendedRole: pkt.recommendedRole ?? "core-implementer",
            verifyCommand: redactText(pkt.verifyCommand ?? "npx tsc --noEmit"),
            producesArtifacts: (pkt.producesArtifacts ?? []).map((a) => redactText(a)),
            consumesArtifacts: (pkt.consumesArtifacts ?? []).map((a) => redactText(a)),
            dependsOnLanes: pkt.dependsOnLanes ?? [],
            phaseId: pkt.phaseId,
            readOnlyAudit: Boolean(pkt.readOnlyAudit),
            skill: pkt.skill,
            activation: redactText(pkt.activation),
            estimatedContextTokens: pkt.estimatedContextTokens ?? 0,
            estimatedDurationSec: pkt.estimatedDurationSec ?? 0,
            startOffsetSec: pkt.startOffsetSec ?? 0,
            endOffsetSec: pkt.endOffsetSec ?? 0,
            slackSec: pkt.slackSec ?? 0,
            onCriticalPath: Boolean(pkt.onCriticalPath),
            scopedFacets: (pkt.scopedFacets ?? []).map((f) => redactText(f)),
            scopedFiles: (pkt.scopedFiles ?? []).map((f) => redactText(f)),
            gateCheckKo: redactText(pkt.gateCheckKo ?? ""),
          })),
        }
      : undefined;

  return {
    engine: "SKR4+ v6.3 29-Format-Envelopes + 80-AST/54-Diag/60-CLI + Realized-Save Idle-Slot LPT CPM WorkPackets",
    routeUs,
    inputRedacted,
    totalMatched: skills.length,
    collectiveCoveragePct: collectiveCoveragePct ?? 0,
    uncoveredFacets: (uncoveredFacets ?? []).map((f) => redactText(f)),
    envelopeFormatDetected: envelopeFormatDetected ?? null,
    diagnosticsDetected: (diagnosticsDetected ?? []).map((d) => redactText(d)),
    codeSignaturesDetected: (codeSignaturesDetected ?? []).map((c) => redactText(c)),
    cliUrlSignalsDetected: (cliUrlSignalsDetected ?? []).map((c) => redactText(c)),
    fencedLangsDetected: (fencedLangsDetected ?? []).map((l) => redactText(l)),
    completedTasksDetected: (completedTasksDetected ?? []).map((t) => redactText(t)),
    transcriptTurnsDetected: transcriptTurnsDetected ?? 0,
    negatedTargets: (negatedTargets ?? []).map((n) => redactText(n)),
    pinnedSkills: (pinnedSkills ?? []).map((p) => redactText(p)),
    dedupedLoadedSkills: (dedupedLoadedSkills ?? []).map((s) => redactText(s)),
    prunedByBudgetSkills: (prunedByBudgetSkills ?? []).map((s) => redactText(s)),
    sessionCarryoverUsed: Boolean(sessionCarryoverUsed),
    phaseLock: phaseLock ?? null,
    inlineFilesDetected: (inlineFilesDetected ?? []).map((f) => redactText(f)),
    diffFilesDetected: (diffFilesDetected ?? []).map((f) => redactText(f)),
    skills,
    ...(sanitizedPlan !== undefined ? { executionPlan: sanitizedPlan } : {}),
    ...(sanitizedBundle !== undefined ? { activationBundle: sanitizedBundle } : {}),
    ...(virtualHints.length > 0 ? { virtualHints } : {}),
  };
}
