import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

import { BadRequestException } from "@nestjs/common";

import { boundedInteger, boundedText } from "./studio-ecosystem-actor";
import { optionalBoolean, optionalText } from "./studio-ecosystem-persistence";

export interface StudioSkillRouteInput {
  readonly query: string;
  readonly topK?: number;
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

export interface StudioSkillActivationBundle {
  readonly parallelWaves: number;
  readonly maxConcurrency: number;
  readonly criticalPathSteps: number;
  readonly parallelSpeedup: number;
  readonly geminiSkills: readonly string[];
  readonly localPaths: readonly string[];
  readonly batchDirective: string;
}

export interface StudioSkillRouteOutput {
  readonly engine: string;
  readonly routeUs: number;
  readonly inputRedacted: boolean;
  readonly totalMatched: number;
  readonly collectiveCoveragePct: number;
  readonly uncoveredFacets: readonly string[];
  readonly diagnosticsDetected: readonly string[];
  readonly codeSignaturesDetected: readonly string[];
  readonly negatedTargets: readonly string[];
  readonly pinnedSkills: readonly string[];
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

interface RawActivationBundle {
  readonly parallelWaves: number;
  readonly maxConcurrency: number;
  readonly criticalPathSteps?: number;
  readonly parallelSpeedup?: number;
  readonly geminiSkills: readonly string[];
  readonly localPaths: readonly string[];
  readonly batchDirective: string;
}

interface RawRouterModule {
  routeInternal(
    query: string,
    opts: {
      readonly topK: number;
      readonly cwd: string;
      readonly files: string | null;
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
    readonly diagnosticsDetected?: readonly string[];
    readonly codeSignaturesDetected?: readonly string[];
    readonly negatedTargets?: readonly string[];
    readonly pinnedSkills?: readonly string[];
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
  const inputRedacted = cleanQuery !== rawQuery.trim();
  if (cleanQuery.length < 2) {
    throw new BadRequestException("스킬 라우팅 요청은 2자 이상이어야 해요.");
  }
  const topK = input?.topK === undefined ? 3 : boundedInteger(input.topK, "추천 스킬 개수", 1, 5);
  const rawFiles = optionalText(input?.files, "작업 파일 경로", 400);
  const cleanFiles = rawFiles ? redactText(rawFiles) : null;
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
    diagnosticsDetected,
    codeSignaturesDetected,
    negatedTargets,
    pinnedSkills,
    inlineFilesDetected,
    diffFilesDetected,
    executionPlan,
    activationBundle,
  } = mod.routeInternal(cleanQuery, {
    topK,
    cwd: repoRoot,
    files: cleanFiles,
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
          maxConcurrency: activationBundle.maxConcurrency,
          criticalPathSteps: activationBundle.criticalPathSteps ?? activationBundle.parallelWaves,
          parallelSpeedup: activationBundle.parallelSpeedup ?? 1,
          geminiSkills: activationBundle.geminiSkills.map((g) => redactText(g)),
          localPaths: activationBundle.localPaths.map((p) => redactText(p)),
          batchDirective: redactText(activationBundle.batchDirective),
        }
      : undefined;

  return {
    engine: "SKR4+ v4.6 Unified-Diff + 14-AST + Defect-Guard + Wave-DAG",
    routeUs,
    inputRedacted,
    totalMatched: skills.length,
    collectiveCoveragePct: collectiveCoveragePct ?? 0,
    uncoveredFacets: (uncoveredFacets ?? []).map((f) => redactText(f)),
    diagnosticsDetected: (diagnosticsDetected ?? []).map((d) => redactText(d)),
    codeSignaturesDetected: (codeSignaturesDetected ?? []).map((c) => redactText(c)),
    negatedTargets: (negatedTargets ?? []).map((n) => redactText(n)),
    pinnedSkills: (pinnedSkills ?? []).map((p) => redactText(p)),
    inlineFilesDetected: (inlineFilesDetected ?? []).map((f) => redactText(f)),
    diffFilesDetected: (diffFilesDetected ?? []).map((f) => redactText(f)),
    skills,
    ...(sanitizedPlan !== undefined ? { executionPlan: sanitizedPlan } : {}),
    ...(sanitizedBundle !== undefined ? { activationBundle: sanitizedBundle } : {}),
    ...(virtualHints.length > 0 ? { virtualHints } : {}),
  };
}
