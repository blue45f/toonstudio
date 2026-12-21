/**
 * ToonStudio MCP — SKR4+ v4.6 Pre-Hashed Concept Lattice, Unified Diff Polarity & Parallel-Wave Execution DAG Skill Router Bridge.
 * 외부 AI 에이전트(Claude, Cursor, Gemini, Codex, Antigravity)가 작업 시작 전
 * 툰스튜디오 전용 및 범용 엔지니어링 스킬을 초성·두벌식 한영 오타·2단계 연쇄 자모 오타·영문 오탈자·
 * 무공백 복합어·Unified Git Diff(+/-) 양극성·증상 방지 양극성 가드까지 반영해 서브밀리초 단위로 추천받고
 * 병렬 웨이브 실행 DAG와 단계별 검증 게이트·일괄 활성화 번들까지 합성하도록 표준 MCP 툴(`studio.skills.route`)을 제공한다.
 */

import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { redactSensitiveText } from "./ecosystem-catalog.mjs";

const MCP_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(MCP_DIR, "..", "..");
const requireCjs = createRequire(import.meta.url);
const ROUTER_ENTRY = resolve(REPO_ROOT, ".agents", "skills", "auto-skill-router", "scripts", "skill-router.cjs");

let cachedRouter = null;
function getRouter() {
  if (!cachedRouter) cachedRouter = requireCjs(ROUTER_ENTRY);
  return cachedRouter;
}

function sanitizeHomePath(text) {
  return redactSensitiveText(text)
    .replace(/\/Users\/[^/"\s]+\/\.agents\/skills\//gu, "~/.agents/skills/")
    .replace(/\/home\/[^/"\s]+\/\.agents\/skills\//gu, "~/.agents/skills/");
}

export function createSkillRouterMcpTools() {
  return [
    {
      name: "studio.skills.route",
      description:
        "작업 요청(한국어·영문·초성·두벌식 한영키 오타·2단계 연쇄 자모 오타·무공백 복합어·Unified Git Diff 패치·전환/제외/증상방지 조건)과 열려 있는 파일 목록을 분석해 최적의 직교 전문 스킬 1~5개와 병렬 웨이브 4단계 실행 DAG를 1ms 미만으로 라우팅합니다.",
      annotations: {
        title: "전문 에이전트 스킬 고속 라우팅 및 병렬 웨이브 실행 DAG (SKR4+ v4.6)",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "라우팅할 작업 요약, 코드/매니페스트 스니펫, Unified Git Diff 또는 스택트레이스" },
          topK: { type: "number", description: "반환할 직교 스킬 최대 개수(1~5, 기본 3)" },
          files: { type: "string", description: "쉼표로 구분된 작업 대상 파일 경로(예: apps/web/src/brush.wgsl,crates/core/lib.rs)" },
          useGitDiff: { type: "boolean", description: "순수 JS .git/index(DIRC) 센서로 현재 변경 중인 소스 파일을 자동 감지할지 여부(기본 false)" },
          includeVirtual: { type: "boolean", description: "클라우드/도메인 가상 스킬 카탈로그 포함 여부(기본 true)" },
          includePlan: { type: "boolean", description: "병렬 웨이브 4단계 실행 DAG 및 일괄 활성화 번들 포함 여부(기본 true)" },
          capsule: { type: "boolean", description: "핵심 실행 지침 캡슐 요약 포함 여부(기본 false)" },
        },
        required: ["query"],
      },
      handler: (args = {}) => {
        const rawQuery = String(args.query ?? "");
        const cleanQuery = redactSensitiveText(rawQuery).trim();
        const inputRedacted = cleanQuery !== rawQuery.trim();
        if (!cleanQuery) {
          return { ok: false, error: "라우팅할 작업 요약(query)을 1글자 이상 입력해 주세요.", inputRedacted };
        }
        const rawFiles = args.files ? String(args.files) : "";
        const cleanFiles = rawFiles ? redactSensitiveText(rawFiles).trim() : null;
        const topK = Math.max(1, Math.min(5, Number(args.topK) || 3));
        const includeVirtual = args.includeVirtual !== false;
        const includePlan = args.includePlan !== false;
        const t0 = process.hrtime.bigint();
        const router = getRouter();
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
          gitFilesDetected,
          executionPlan,
          activationBundle,
        } = router.routeInternal(cleanQuery, {
          topK,
          cwd: REPO_ROOT,
          files: cleanFiles,
          gitChanged: Boolean(args.useGitDiff),
          gemini: includeVirtual,
          wantVirtualHints: !includeVirtual,
          plan: includePlan,
          capsule: Boolean(args.capsule),
        });
        const routeUs = Number((Number(process.hrtime.bigint() - t0) / 1000).toFixed(1));
        const sanitizedResults = results.map((item) => ({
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
          ? (executionPlan || []).map((step) => ({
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
        const sanitizedBundle = includePlan && activationBundle
          ? {
              parallelWaves: activationBundle.parallelWaves,
              maxConcurrency: activationBundle.maxConcurrency,
              criticalPathSteps: activationBundle.criticalPathSteps ?? activationBundle.parallelWaves,
              parallelSpeedup: activationBundle.parallelSpeedup ?? 1,
              geminiSkills: activationBundle.geminiSkills || [],
              localPaths: (activationBundle.localPaths || []).map((p) => sanitizeHomePath(p)),
              batchDirective: sanitizeHomePath(activationBundle.batchDirective || ""),
            }
          : undefined;
        return {
          ok: true,
          engine: "SKR4+ v4.6 Unified-Diff + 14-AST + Defect-Guard + Wave-DAG",
          routeUs,
          inputRedacted,
          totalMatched: sanitizedResults.length,
          collectiveCoveragePct: collectiveCoveragePct ?? 0,
          uncoveredFacets: (uncoveredFacets || []).map((f) => redactSensitiveText(f)),
          diagnosticsDetected: (diagnosticsDetected || []).map((d) => redactSensitiveText(d)),
          codeSignaturesDetected: (codeSignaturesDetected || []).map((c) => redactSensitiveText(c)),
          negatedTargets: (negatedTargets || []).map((n) => redactSensitiveText(n)),
          pinnedSkills: (pinnedSkills || []).map((p) => redactSensitiveText(p)),
          inlineFilesDetected: (inlineFilesDetected || []).map((f) => sanitizeHomePath(f)),
          diffFilesDetected: (diffFilesDetected || []).map((f) => sanitizeHomePath(f)),
          gitFilesDetected: (gitFilesDetected || []).map((f) => sanitizeHomePath(f)),
          skills: sanitizedResults,
          ...(sanitizedPlan !== undefined ? { executionPlan: sanitizedPlan } : {}),
          ...(sanitizedBundle !== undefined ? { activationBundle: sanitizedBundle } : {}),
          ...(virtualHints.length > 0 ? { virtualHints } : {}),
        };
      },
    },
  ];
}
