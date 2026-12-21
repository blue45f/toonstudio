/**
 * ToonStudio MCP — SKR4+ v4.8 Zero-GC Scratch Arena, Contrastive Retention, 12-Domain CLI/URL & File-Isolated WorkPacket Skill Router Bridge.
 * 외부 AI 에이전트(Claude, Cursor, Gemini, Codex, Antigravity)가 단일·멀티턴 세션에서
 * 이미 로드된 스킬 중복 제외(`alreadyLoadedSkills`), 이전 턴 지시어 문맥 계승(`priorQuery`), 대조 보존 게이트(`그대로 두고`/`keep untouched`),
 * 12종 CLI 명령·기술문서 시그니처, 마크다운 코드 펜스 및 19종 코드/인프라 AST, Unified Git Diff(+/-) 양극성,
 * 다중 티켓 연속 체인 배치(`batchQueries` + `chainSession`)까지 서브밀리초 단위로 라우팅하고
 * 파일 격리 전략(`isolationMode` + `scopedFiles`)이 부여된 병렬 서브에이전트 워커 패킷(`workPackets`)과 4단계 실행 DAG를 합성한다.
 */

import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { redactSensitiveText } from "./ecosystem-catalog.mjs";

const MCP_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(MCP_DIR, "..", "..");
const requireCjs = createRequire(import.meta.url);
const ROUTER_ENTRY = resolve(REPO_ROOT, ".agents", "skills", "auto-skill-router", "scripts", "skill-router.cjs");
const ENGINE_LABEL = "SKR4+ v4.8 Zero-GC Scratch + Contrastive-Retention + CLI-URL + File-Isolated WorkPackets";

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
        maxConcurrency: bundle.maxConcurrency,
        criticalPathSteps: bundle.criticalPathSteps ?? bundle.parallelWaves,
        parallelSpeedup: bundle.parallelSpeedup ?? 1,
        geminiSkills: (bundle.geminiSkills || []).map((g) => redactSensitiveText(g)),
        localPaths: (bundle.localPaths || []).map((p) => sanitizeHomePath(p)),
        batchDirective: sanitizeHomePath(bundle.batchDirective || ""),
        workPackets: (bundle.workPackets || []).map((pkt) => ({
          laneId: pkt.laneId,
          wave: pkt.wave,
          executionMode: pkt.executionMode,
          isolationMode: pkt.isolationMode ?? "sequential-main",
          dependsOnLanes: pkt.dependsOnLanes || [],
          phaseId: pkt.phaseId,
          readOnlyAudit: Boolean(pkt.readOnlyAudit),
          skill: pkt.skill,
          activation: sanitizeHomePath(pkt.activation),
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
    diagnosticsDetected: (rawOut.diagnosticsDetected || []).map((d) => redactSensitiveText(d)),
    codeSignaturesDetected: (rawOut.codeSignaturesDetected || []).map((c) => redactSensitiveText(c)),
    cliUrlSignalsDetected: (rawOut.cliUrlSignalsDetected || []).map((c) => redactSensitiveText(c)),
    fencedLangsDetected: (rawOut.fencedLangsDetected || []).map((l) => redactSensitiveText(l)),
    negatedTargets: (rawOut.negatedTargets || []).map((n) => redactSensitiveText(n)),
    pinnedSkills: (rawOut.pinnedSkills || []).map((p) => redactSensitiveText(p)),
    dedupedLoadedSkills: (rawOut.dedupedLoadedSkills || []).map((s) => redactSensitiveText(s)),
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
        "작업 요청(한국어·영문·초성·한영·자모 오타·무공백 복합어·대조 보존 범위·CLI 명령·Unified Git Diff 패치·19종 코드/인프라 AST·코드 펜스·멀티턴 후속 지시어)과 이미 로드된 활성 스킬 목록을 분석해 중복 없는 증분 직교 전문 스킬 1~5개와 파일 격리 서브에이전트 워커 패킷 DAG를 1ms 미만으로 라우팅합니다.",
      annotations: {
        title: "전문 에이전트 스킬 고속 라우팅 및 파일 격리 병렬 웨이브 실행 DAG (SKR4+ v4.8)",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "라우팅할 작업 요약, 멀티턴 후속 지시, 코드/펜스 스니펫, Unified Git Diff 또는 스택트레이스" },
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
        const includeVirtual = args.includeVirtual !== false;
        const includePlan = args.includePlan !== false;
        const commonOpts = {
          topK,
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
