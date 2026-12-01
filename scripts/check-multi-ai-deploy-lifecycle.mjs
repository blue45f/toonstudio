#!/usr/bin/env node
/**
 * 다중 AI 무혼동 4단계 수명주기 매니페스트 · 템플릿 격리 · 중앙 워크플로 선택 레인 검증 CLI.
 *
 * 사용법:
 *   node scripts/check-multi-ai-deploy-lifecycle.mjs --check [--json]
 *   node scripts/check-multi-ai-deploy-lifecycle.mjs --plan-optional-lanes [--mode=smart-release] [--json]
 *   node scripts/check-multi-ai-deploy-lifecycle.mjs --check --plan-optional-lanes --write-summary
 */
import { appendFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildPostSmokeAutoRollbackPlan,
  formatOptionalLanesAndRollbackSummary,
  planOptionalDeployLanes,
  validateMultiAiDeployLifecycle,
} from "./lib/cloud-deploy-optional-lanes.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = resolve(dirname(MODULE_PATH), "..");

const USAGE = [
  "사용법: node scripts/check-multi-ai-deploy-lifecycle.mjs [옵션]",
  "  --check                 4단계 수명주기·DEPLOY_MANIFEST·_STATUS.json·워크플로 정합성 검증",
  "  --plan-optional-lanes   조건부 선택 레인(B2·TiDB·Turso·Deno) 실행/생략 계획 생성",
  "  --mode=<mode>           선택 레인 계획 모드 (smart-release | web-only | api-only | custom | dry-run)",
  "  --strict-config         선택 레인 플래그 활성 시 필수 키 누락을 오류로 처리",
  "  --write-summary         GITHUB_STEP_SUMMARY(또는 stdout)에 마크다운 요약 기록",
  "  --root=<dir>            저장소 루트 디렉터리 지정",
  "  --json                  기계 판독용 단일 JSON 출력 (시크릿 미출력)",
].join("\n");

export function parseLifecycleCliArgs(argv) {
  const options = {
    check: false,
    planOptionalLanes: false,
    mode: "smart-release",
    strictConfig: false,
    writeSummary: false,
    json: false,
    help: false,
    rootDir: DEFAULT_ROOT,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--check") {
      options.check = true;
    } else if (arg === "--plan-optional-lanes") {
      options.planOptionalLanes = true;
    } else if (arg === "--strict-config") {
      options.strictConfig = true;
    } else if (arg === "--write-summary") {
      options.writeSummary = true;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg.startsWith("--mode=")) {
      options.mode = arg.slice("--mode=".length).trim() || "smart-release";
    } else if (arg === "--mode") {
      const next = argv[index + 1];
      if (!next || next.startsWith("--")) throw new Error("--mode 옵션에 값이 필요합니다.");
      options.mode = next.trim();
      index += 1;
    } else if (arg.startsWith("--root=")) {
      options.rootDir = resolve(arg.slice("--root=".length).trim());
    } else if (arg === "--root") {
      const next = argv[index + 1];
      if (!next || next.startsWith("--")) throw new Error("--root 옵션에 값이 필요합니다.");
      options.rootDir = resolve(next.trim());
      index += 1;
    } else {
      throw new Error(`지원하지 않는 옵션입니다: ${arg}`);
    }
  }

  if (!options.check && !options.planOptionalLanes) {
    options.check = true;
  }

  return options;
}

export function executeMultiAiLifecycleCli(
  argv = process.argv.slice(2),
  { env = process.env, log = console.log, errorLog = console.error } = {},
) {
  let options;
  try {
    options = parseLifecycleCliArgs(argv);
  } catch (error) {
    errorLog(`[multi-ai-lifecycle] 입력 오류: ${error instanceof Error ? error.message : String(error)}`);
    errorLog(USAGE);
    return 2;
  }

  if (options.help) {
    log(USAGE);
    return 0;
  }

  const lifecycleReport = options.check ? validateMultiAiDeployLifecycle(options.rootDir) : null;
  const optionalLanePlan = options.planOptionalLanes
    ? planOptionalDeployLanes({
        env,
        mode: (env.RESOLVED_MODE || options.mode || "smart-release").trim(),
        releaseSha: (env.RELEASE_SHA || "").trim(),
        strictConfig: options.strictConfig,
      })
    : null;

  const smokeStatus = String(env.SMOKE_STATUS ?? "").trim().toLowerCase();
  const rollbackPlan = smokeStatus === "failure"
    ? buildPostSmokeAutoRollbackPlan({
        smokePassed: false,
        previousWorkerVersionId: env.PREVIOUS_WORKER_VERSION_ID || "",
        previousApiImage: env.PREVIOUS_API_IMAGE || "",
        deployedWeb: Boolean((env.WEB_SHA || "").trim()),
        deployedApiOnpod: Boolean((env.API_SHA || "").trim()),
      })
    : null;

  const ok = (lifecycleReport ? lifecycleReport.ok : true) && (optionalLanePlan ? optionalLanePlan.ok : true);
  const payload = {
    ok,
    ...(lifecycleReport ? { lifecycle: lifecycleReport } : {}),
    ...(optionalLanePlan ? { optionalLanes: optionalLanePlan } : {}),
    ...(rollbackPlan ? { autoRollbackPlan: rollbackPlan } : {}),
  };

  if (options.writeSummary) {
    const markdown = formatOptionalLanesAndRollbackSummary({
      lifecycleReport: lifecycleReport ?? { ok: true },
      optionalLanePlan: optionalLanePlan ?? planOptionalDeployLanes({ env, mode: options.mode }),
      rollbackPlan,
    });
    if (env.GITHUB_STEP_SUMMARY) {
      appendFileSync(env.GITHUB_STEP_SUMMARY, markdown, "utf8");
    } else if (!options.json) {
      log(markdown);
    }
  }

  if (options.json) {
    log(JSON.stringify(payload, null, 2));
  } else if (!options.writeSummary || env.GITHUB_STEP_SUMMARY) {
    if (lifecycleReport) {
      const counts = lifecycleReport.countsByState;
      log(
        `[multi-ai-lifecycle] 정합성 검증 ${lifecycleReport.ok ? "통과" : "실패"} `
          + `(active-core=${counts["active-core"] ?? 0}, optional=${counts["optional-offload-lane"] ?? 0}, `
          + `burst=${counts["on-demand-burst-only"] ?? 0}, retired=${counts["retired-forbidden"] ?? 0})`,
      );
      for (const issue of lifecycleReport.issues) {
        errorLog(` - ${issue}`);
      }
    }
    if (optionalLanePlan) {
      log(
        `[multi-ai-lifecycle] 선택 레인 계획(mode=${optionalLanePlan.mode}): `
          + `활성=${optionalLanePlan.scheduledCount}개, 미설정 생략=${optionalLanePlan.skippedOptionalCount}개`,
      );
      for (const lane of optionalLanePlan.lanes) {
        log(` - ${lane.laneId} (${lane.flagName}): ${lane.status} -> ${lane.reason}`);
      }
    }
  }

  return ok ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === MODULE_PATH) {
  process.exitCode = executeMultiAiLifecycleCli();
}
