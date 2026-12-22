/**
 * ToonStudio MCP — SKR4+ v6.3 29-Format Universal Envelopes, 80-AST/54-Diag/60-CLI & Realized-Save Idle-Slot LPT CPM WorkPacket Bridge.
 * 외부 AI 에이전트(Claude, Cursor, Gemini, Codex, Antigravity)가 단일·멀티턴 세션에서
 * 29종 구조화 봉투(Kubernetes Kubectl/Helm·Terraform/OpenTofu IaC·Docker BuildKit·Sentry/Crashlytics·Xcodebuild/Swift·Lighthouse·Gradle/Maven·의존성 감사·Go Test/GolangCI·Apple .ips·Pytest·Ruff/Pyright·ESLint/Biome·TSC·Vitest/Jest·Cargo/Rustc·Playwright·GitLab CI·GitHub Actions·OTel·JUnit/TAP·NDJSON·SARIF·HTTP·JSON·YAML·XML·체크리스트·대화록),
 * 링펜스·선셋 어댑터·트래픽 드레인·콜드 아카이브·스트랭글러 피그·피처 툼스톤·연쇄 이중 부정 필수 포함 가드,
 * 로드 스킬 중복 제외(`alreadyLoadedSkills`), 이전 턴 지시어 문맥 계승(`priorQuery`),
 * 80종 코드 AST·54종 런타임 진단·60종 CLI를 서브-100µs 단위로 라우팅하고
 * 실측 절감초(`realizedSaveSec`)·유휴 워커 슬롯초(`idleWorkerSlotSec`)·상한 격차초(`ceilingGapSec`)·병목 점유율(`bottleneckSharePct`) LPT DAG를 합성한다.
 */

import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { redactSensitiveText } from "./ecosystem-catalog.mjs";

const MCP_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(MCP_DIR, "..", "..");
const requireCjs = createRequire(import.meta.url);
const ROUTER_ENTRY = resolve(REPO_ROOT, ".agents", "skills", "auto-skill-router", "scripts", "skill-router.cjs");
const ENGINE_LABEL = "SKR4+ v6.3 29-Format-Envelopes + 80-AST/54-Diag/60-CLI + Realized-Save Idle-Slot LPT CPM WorkPackets";

let cachedRouter = null;
function getRouter() {
  if (!cachedRouter) cachedRouter = requireCjs(ROUTER_ENTRY);
  return cachedRouter;
}

function sanitizeHomePath(text) {
  return redactSensitiveText(String(text ?? ""))
    .replace(/\/Users\/[^/"\s]+\/\.agents\/skills\//gu, "~/.agents/skills/")
    .replace(/\/home\/[^/"\s]+\/\.agents\/skills\//gu, "~/.agents/skills/");
}

function sanitizeLoadedSkillsArg(raw) {
  if (raw === undefined || raw === null) return { clean: null, redacted: false };
  if (Array.isArray(raw)) {
    let redacted = false;
    const clean = raw.slice(0, 24).map((item) => {
      const s = String(item ?? "");
      const r = redactSensitiveText(s).trim();
      if (r !== s.trim()) redacted = true;
      return r;
    }).filter(Boolean);
    return { clean, redacted };
  }
  const s = String(raw);
  const clean = redactSensitiveText(s).trim();
  return { clean: clean || null, redacted: clean !== s.trim() };
}

function sanitizeRoutePayload(rawOut, includePlan) {
  const sanitizedResults = (rawOut.results || []).map((item) => ({
    name: item.name,
    folder: item.folder,
    score: item.score,
    mmrScore: item.mmrScore,
    confidence: item.confidence,
    facetCoveragePct: item.facetCoveragePct,
    activation: sanitizeHomePath(item.activation),
    description: redactSensitiveText(item.description),
    matchedFacets: item.matchedFacets.map((f) => redactSensitiveText(f)),
    ...(item.imeRecovered ? { imeRecovered: item.imeRecovered.map((v) => redactSensitiveText(v)) } : {}),
    ...(item.fuzzyRecovered ? { fuzzyRecovered: item.fuzzyRecovered.map((v) => redactSensitiveText(v)) } : {}),
    ...(item.capsule ? { capsule: redactSensitiveText(item.capsule) } : {}),
    ...(item.virtual ? { virtual: true } : {}),
  }));
  const sanitizedPlan = includePlan
    ? (rawOut.executionPlan || []).map((step) => ({
        step: step.step,
        wave: step.wave ?? step.step,
        laneId: step.laneId ?? `W${step.step}`,
        executionMode: step.executionMode ?? "sequential",
        dependsOnSteps: step.dependsOnSteps ?? [],
        phaseOrder: step.phaseOrder,
        phaseId: step.phaseId,
        phaseKo: step.phaseKo,
        ...(step.gateCheckKo ? { gateCheckKo: redactSensitiveText(step.gateCheckKo) } : {}),
        skill: step.skill,
        folder: step.folder,
        confidence: step.confidence,
        activation: sanitizeHomePath(step.activation),
        targetFacets: (step.targetFacets || []).map((f) => redactSensitiveText(f)),
      }))
    : undefined;
  const bundle = rawOut.activationBundle;
  const sanitizedBundle = includePlan && bundle
    ? {
        parallelWaves: bundle.parallelWaves,
        handoffBarrierCount: bundle.handoffBarrierCount ?? Math.max(0, (bundle.parallelWaves || 0) - 1),
        maxConcurrency: bundle.maxConcurrency,
        recommendedParallelAgents: bundle.recommendedParallelAgents ?? bundle.maxConcurrency ?? 0,
        marginalAgentGainSec: bundle.marginalAgentGainSec ?? 0,
        ceilingGapSec: bundle.ceilingGapSec ?? 0,
        dagSaturationPct: bundle.dagSaturationPct ?? 0,
        concurrencyCapApplied: bundle.concurrencyCapApplied ?? null,
        workerUtilizationPct: bundle.workerUtilizationPct ?? 0,
        workerLoadSkewPct: bundle.workerLoadSkewPct ?? 0,
        serialFractionPct: bundle.serialFractionPct ?? 0,
        criticalPathWorkSharePct: bundle.criticalPathWorkSharePct ?? 0,
        bottleneckLaneId: bundle.bottleneckLaneId ? redactSensitiveText(bundle.bottleneckLaneId) : null,
        bottleneckSharePct: bundle.bottleneckSharePct ?? 0,
        bottleneckReliefSec: bundle.bottleneckReliefSec ?? 0,
        criticalPathSteps: bundle.criticalPathSteps ?? bundle.parallelWaves,
        parallelSpeedup: bundle.parallelSpeedup ?? 1,
        realizedSpeedup: bundle.realizedSpeedup ?? bundle.parallelSpeedup ?? 1,
        dagMaxSpeedup: bundle.dagMaxSpeedup ?? bundle.realizedSpeedup ?? 1,
        totalEstimatedContextTokens: bundle.totalEstimatedContextTokens ?? 0,
        criticalPathTokens: bundle.criticalPathTokens ?? bundle.totalEstimatedContextTokens ?? 0,
        maxSlotTokens: bundle.maxSlotTokens ?? bundle.totalEstimatedContextTokens ?? 0,
        contextBudgetTokens: bundle.contextBudgetTokens ?? null,
        budgetUtilizationPct: bundle.budgetUtilizationPct ?? null,
        estimatedSequentialSec: bundle.estimatedSequentialSec ?? 0,
        estimatedWallClockSec: bundle.estimatedWallClockSec ?? 0,
        realizedSaveSec: bundle.realizedSaveSec ?? 0,
        idleWorkerSlotSec: bundle.idleWorkerSlotSec ?? 0,
        totalSlackSec: bundle.totalSlackSec ?? 0,
        criticalPathLanes: (bundle.criticalPathLanes || []).map((l) => redactSensitiveText(l)),
        readyLanes: (bundle.readyLanes || []).map((l) => redactSensitiveText(l)),
        geminiSkills: (bundle.geminiSkills || []).map((g) => redactSensitiveText(g)),
        localPaths: (bundle.localPaths || []).map((p) => sanitizeHomePath(p)),
        batchDirective: sanitizeHomePath(bundle.batchDirective || ""),
        workPackets: (bundle.workPackets || []).map((pkt) => ({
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
          verifyCommand: redactSensitiveText(pkt.verifyCommand || "npx tsc --noEmit"),
          producesArtifacts: (pkt.producesArtifacts || []).map((a) => redactSensitiveText(a)),
          consumesArtifacts: (pkt.consumesArtifacts || []).map((a) => redactSensitiveText(a)),
          dependsOnLanes: pkt.dependsOnLanes || [],
          phaseId: pkt.phaseId,
          readOnlyAudit: Boolean(pkt.readOnlyAudit),
          skill: pkt.skill,
          activation: sanitizeHomePath(pkt.activation),
          estimatedContextTokens: pkt.estimatedContextTokens ?? 0,
          estimatedDurationSec: pkt.estimatedDurationSec ?? 0,
          startOffsetSec: pkt.startOffsetSec ?? 0,
          endOffsetSec: pkt.endOffsetSec ?? 0,
          slackSec: pkt.slackSec ?? 0,
          onCriticalPath: Boolean(pkt.onCriticalPath),
          scopedFacets: (pkt.scopedFacets || []).map((f) => redactSensitiveText(f)),
          scopedFiles: (pkt.scopedFiles || []).map((f) => sanitizeHomePath(f)),
          gateCheckKo: redactSensitiveText(pkt.gateCheckKo || ""),
        })),
      }
    : undefined;
  return {
    totalMatched: sanitizedResults.length,
    collectiveCoveragePct: rawOut.collectiveCoveragePct ?? 0,
    uncoveredFacets: (rawOut.uncoveredFacets || []).map((f) => redactSensitiveText(f)),
    envelopeFormatDetected: rawOut.envelopeFormatDetected ?? null,
    diagnosticsDetected: (rawOut.diagnosticsDetected || []).map((d) => redactSensitiveText(d)),
    codeSignaturesDetected: (rawOut.codeSignaturesDetected || []).map((c) => redactSensitiveText(c)),
    cliUrlSignalsDetected: (rawOut.cliUrlSignalsDetected || []).map((c) => redactSensitiveText(c)),
    fencedLangsDetected: (rawOut.fencedLangsDetected || []).map((l) => redactSensitiveText(l)),
    completedTasksDetected: (rawOut.completedTasksDetected || []).map((t) => redactSensitiveText(t)),
    transcriptTurnsDetected: rawOut.transcriptTurnsDetected ?? 0,
    negatedTargets: (rawOut.negatedTargets || []).map((n) => redactSensitiveText(n)),
    pinnedSkills: (rawOut.pinnedSkills || []).map((p) => redactSensitiveText(p)),
    dedupedLoadedSkills: (rawOut.dedupedLoadedSkills || []).map((s) => redactSensitiveText(s)),
    prunedByBudgetSkills: (rawOut.prunedByBudgetSkills || []).map((s) => redactSensitiveText(s)),
    sessionCarryoverUsed: Boolean(rawOut.sessionCarryoverUsed),
    phaseLock: rawOut.phaseLock ?? null,
    inlineFilesDetected: (rawOut.inlineFilesDetected || []).map((f) => sanitizeHomePath(f)),
    diffFilesDetected: (rawOut.diffFilesDetected || []).map((f) => sanitizeHomePath(f)),
    gitFilesDetected: (rawOut.gitFilesDetected || []).map((f) => sanitizeHomePath(f)),
    skills: sanitizedResults,
    ...(sanitizedPlan !== undefined ? { executionPlan: sanitizedPlan } : {}),
    ...(sanitizedBundle !== undefined ? { activationBundle: sanitizedBundle } : {}),
    ...(rawOut.virtualHints && rawOut.virtualHints.length > 0 ? { virtualHints: rawOut.virtualHints } : {}),
  };
}

export function createSkillRouterMcpTools() {
  return [
    {
      name: "studio.skills.route",
      description:
        "작업 요청(29종 구조화 봉투 Kubernetes-Kubectl-Events/Terraform-IaC-Plan/Docker-BuildKit/Sentry-Crashlytics/Xcodebuild-Swift/Lighthouse-JSON/Gradle-Maven/Dep-Vuln-Audit/Go-Test-GolangCI/Apple-Crash-IPS/Pytest-Log/Ruff-Mypy-Pyright/ESLint-Biome-JSON/TSC-Compiler-Log/Vitest-Jest-JSON/Cargo-Rustc-JSON/Playwright-JSON/GitLab-CI/GitHub-Actions/OTel-Trace/JUnit-TAP/NDJSON/SARIF/HTTP/JSON/YAML/XML/체크리스트/대화록·링펜스·선셋 어댑터·트래픽 드레인·콜드 아카이브 게이트·60종 CLI·80종 코드 AST·54종 런타임 진단)과 활성 스킬 목록을 분석해 중복 없는 증분 직교 전문 스킬 1~5개와 실측 절감초(realizedSaveSec)·유휴 워커 슬롯초(idleWorkerSlotSec)·상한 격차초(ceilingGapSec)·병목 점유율(bottleneckSharePct) LPT 워커 패킷 DAG를 1ms 미만으로 라우팅합니다.",
      annotations: {
        title: "전문 에이전트 스킬 고속 라우팅 및 실측 절감초·유휴 슬롯초·LPT 실행 DAG (SKR4+ v6.3)",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "라우팅할 작업 요약, 29종 구조화 봉투(Kubernetes Kubectl/Helm/Terraform IaC/Docker BuildKit/Sentry·Crashlytics JSON/Xcodebuild/Swift/Lighthouse JSON/Gradle/Maven/의존성 감사 JSON/Go Test/GolangCI/Apple .ips/Pytest/Ruff/Pyright/ESLint/TSC/Vitest/Cargo/Playwright/GitLab CI/GitHub Actions/OTel/JUnit/TAP/NDJSON/SARIF/HTTP/JSON/YAML/XML 등), 코드 스니펫, Git Diff 또는 스택트레이스" },
          priorQuery: { type: "string", description: "멀티턴 대화에서 직전 턴 요청 문맥(생략형 후속 지시어 '거기에/방금/for it' 해석용, 선택)" },
          alreadyLoadedSkills: {
            oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
            description: "세션에 이미 로드된 활성 스킬 목록(쉼표 문자열 또는 배열 — 중복 추천을 제외하고 순수 증분 스킬만 반환)",
          },
          batchQueries: {
            type: "array",
            items: { type: "string" },
            description: "다중 티켓·서브태스크 일괄 라우팅용 쿼리 배열(최대 12개, 선택)",
          },
          chainSession: {
            type: "boolean",
            description: "batchQueries 실행 시 이전 단계의 선택 스킬과 쿼리 문맥을 다음 단계로 연쇄 누적할지 여부(기본 true)",
          },
          topK: { type: "number", description: "반환할 직교 스킬 최대 개수(1~5, 기본 3)" },
          maxContextTokens: { type: "number", description: "컨텍스트 토큰 예산 상한(초과 스킬은 prunedByBudgetSkills로 분리하되 Top-1은 항상 보장, 선택)" },
          maxParallelAgents: { type: "number", description: "동시 실행 서브에이전트 워커 슬롯 상한(1~8, Graham LPT 스케줄링, 선택)" },
          files: { type: "string", description: "쉼표로 구분된 작업 대상 파일 경로(예: apps/web/src/brush.wgsl,crates/core/lib.rs)" },
          useGitDiff: { type: "boolean", description: "순수 JS .git/index(DIRC) 센서로 현재 변경 중인 소스 파일을 자동 감지할지 여부(기본 false)" },
          includeVirtual: { type: "boolean", description: "클라우드/도메인 가상 스킬 카탈로그 포함 여부(기본 true)" },
          includePlan: { type: "boolean", description: "병렬 웨이브 4단계 실행 DAG 및 서브에이전트 워커 패킷 번들 포함 여부(기본 true)" },
          capsule: { type: "boolean", description: "핵심 실행 지침 캡슐 요약 포함 여부(기본 false)" },
        },
        required: ["query"],
      },
      handler: (args = {}) => {
        const rawQuery = String(args.query ?? "");
        const cleanQuery = redactSensitiveText(rawQuery).trim();
        let inputRedacted = cleanQuery !== rawQuery.trim();
        const hasBatch = Array.isArray(args.batchQueries) && args.batchQueries.length > 0;
        if (!cleanQuery && !hasBatch) {
          return { ok: false, error: "라우팅할 작업 요약(query)을 1글자 이상 입력해 주세요.", inputRedacted };
        }
        const rawFiles = args.files ? String(args.files) : "";
        const cleanFiles = rawFiles ? redactSensitiveText(rawFiles).trim() : null;
        if (rawFiles && cleanFiles !== rawFiles.trim()) inputRedacted = true;

        const rawPrior = args.priorQuery ? String(args.priorQuery) : "";
        const cleanPrior = rawPrior ? redactSensitiveText(rawPrior).trim() : null;
        if (rawPrior && cleanPrior !== rawPrior.trim()) inputRedacted = true;

        const loadedSan = sanitizeLoadedSkillsArg(args.alreadyLoadedSkills);
        if (loadedSan.redacted) inputRedacted = true;

        const topK = Math.max(1, Math.min(5, Number(args.topK) || 3));
        const maxContextTokens = args.maxContextTokens !== undefined && args.maxContextTokens !== null
          ? Math.max(180, Math.min(24000, Number(args.maxContextTokens) || 0)) || undefined
          : undefined;
        const maxParallelAgents = args.maxParallelAgents !== undefined && args.maxParallelAgents !== null
          ? Math.max(1, Math.min(8, Math.floor(Number(args.maxParallelAgents) || 0))) || undefined
          : undefined;
        const includeVirtual = args.includeVirtual !== false;
        const includePlan = args.includePlan !== false;
        const commonOpts = {
          topK,
          maxContextTokens,
          maxParallelAgents,
          cwd: REPO_ROOT,
          files: cleanFiles,
          priorQuery: cleanPrior,
          alreadyLoadedSkills: loadedSan.clean,
          gitChanged: Boolean(args.useGitDiff),
          gemini: includeVirtual,
          wantVirtualHints: !includeVirtual,
          plan: includePlan,
          capsule: Boolean(args.capsule),
        };
        const t0 = process.hrtime.bigint();
        const router = getRouter();

        if (hasBatch) {
          const cleanBatch = args.batchQueries.slice(0, 12).map((q) => {
            const s = String(q ?? "");
            const c = redactSensitiveText(s).trim();
            if (c !== s.trim()) inputRedacted = true;
            return c;
          }).filter(Boolean);
          const batchRaw = router.routeBatch(cleanBatch, {
            ...commonOpts,
            chainSession: args.chainSession !== false,
          });
          const routeUs = Number((Number(process.hrtime.bigint() - t0) / 1000).toFixed(1));
          const batchResults = batchRaw.map((entry) => ({
            step: entry.step,
            query: entry.query,
            ...sanitizeRoutePayload(entry, includePlan),
          }));
          const first = batchResults[0] ?? sanitizeRoutePayload({ results: [] }, includePlan);
          return {
            ok: true,
            engine: ENGINE_LABEL,
            routeUs,
            inputRedacted,
            ...first,
            batchCount: batchResults.length,
            batchResults,
          };
        }

        const rawOut = router.routeInternal(cleanQuery, commonOpts);
        const routeUs = Number((Number(process.hrtime.bigint() - t0) / 1000).toFixed(1));
        return {
          ok: true,
          engine: ENGINE_LABEL,
          routeUs,
          inputRedacted,
          ...sanitizeRoutePayload(rawOut, includePlan),
        };
      },
    },
  ];
}
