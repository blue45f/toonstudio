import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { executeMultiAiLifecycleCli, parseLifecycleCliArgs } from "./check-multi-ai-deploy-lifecycle.mjs";
import {
  ATTESTATION_CONTRACT_SCHEMA_VERSION,
  CAPABILITY_WORKER_STATUS_PATH,
  CLOUD_DEPLOY_WORKFLOW_PATH,
  DEPLOY_MANIFEST_PATH,
  FEDERATED_DATA_PLANE_STATUS_PATH,
  LIFECYCLE_MANIFEST_PATH,
  LIFECYCLE_STATES,
  PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX,
  REQUIRED_ACTIVE_CORE_IDS,
  REQUIRED_OPTIONAL_OFFLOAD_IDS,
  REQUIRED_RETIRED_FORBIDDEN_IDS,
  buildArtifactAttestationContract,
  buildPostSmokeAutoRollbackPlan,
  computeSha256Hex,
  formatOptionalLanesAndRollbackSummary,
  planOptionalDeployLanes,
  validateMultiAiDeployLifecycle,
  validateRollbackCommandSafe,
  verifyArtifactAttestationReceipt,
} from "./lib/cloud-deploy-optional-lanes.mjs";

const { describe, test } = process.env.VITEST
  ? await import("vitest")
  : await import("node:test");

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VALID_SHA = "a".repeat(40);
const PREV_API_SHA = "b".repeat(40);
const VALID_WORKER_VERSION = "8d9e24ee-2222-4333-8444-555566667777";
const PRE_CUTOVER_WORKER_VERSION = `${PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX}-9999-4111-8222-333344445555`;
const VALID_DIGEST = "c".repeat(64);

function withTempWorkspace(fn) {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-lifecycle-test-"));
  try {
    mkdirSync(join(dir, "config/deployment"), { recursive: true });
    mkdirSync(join(dir, "deploy/capability-worker"), { recursive: true });
    mkdirSync(join(dir, "deploy/federated-data-plane"), { recursive: true });
    mkdirSync(join(dir, ".github/workflows"), { recursive: true });

    cpSync(join(ROOT, LIFECYCLE_MANIFEST_PATH), join(dir, LIFECYCLE_MANIFEST_PATH));
    cpSync(join(ROOT, DEPLOY_MANIFEST_PATH), join(dir, DEPLOY_MANIFEST_PATH));
    cpSync(join(ROOT, CAPABILITY_WORKER_STATUS_PATH), join(dir, CAPABILITY_WORKER_STATUS_PATH));
    cpSync(join(ROOT, FEDERATED_DATA_PLANE_STATUS_PATH), join(dir, FEDERATED_DATA_PLANE_STATUS_PATH));
    cpSync(join(ROOT, CLOUD_DEPLOY_WORKFLOW_PATH), join(dir, CLOUD_DEPLOY_WORKFLOW_PATH));

    for (const subdir of ["cockroachdb", "cosmos", "d1", "dynamodb", "mongodb", "supabase", "tidb", "turso"]) {
      mkdirSync(join(dir, "deploy/federated-data-plane", subdir), { recursive: true });
    }
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("1. 다중 AI 4단계 수명주기 매니페스트 및 템플릿 격리 4자 정합성 검증", () => {
  test("현재 저장소의 4단계 수명주기·DEPLOY_MANIFEST·_STATUS.json·중앙 워크플로가 100% 정합한다", () => {
    const report = validateMultiAiDeployLifecycle(ROOT);
    assert.equal(report.ok, true, `정합성 오류: ${report.issues.join("; ")}`);
    assert.deepEqual(report.issues, []);
    assert.equal(report.countsByState["active-core"], REQUIRED_ACTIVE_CORE_IDS.length);
    assert.equal(report.countsByState["optional-offload-lane"], REQUIRED_OPTIONAL_OFFLOAD_IDS.length);
    assert.equal(report.countsByState["on-demand-burst-only"], 1);
    assert.equal(report.countsByState["retired-forbidden"], REQUIRED_RETIRED_FORBIDDEN_IDS.length);

    const lifecycle = JSON.parse(readFileSync(join(ROOT, LIFECYCLE_MANIFEST_PATH), "utf8"));
    for (const state of LIFECYCLE_STATES) {
      assert.ok(lifecycle.lifecycleStates[state], `4단계 상태 정의 누락: ${state}`);
    }
    assert.deepEqual(lifecycle.aiBriefingGateway.twoLineBriefing, [
      "pnpm run deploy:doctor -- --json",
      "node scripts/deploy-secrets-map.mjs --json",
    ]);
    assert.equal(lifecycle.aiBriefingGateway.singleLineCentralDeploy, "pnpm run deploy:cloud -- --smart --watch");
  });

  test("퇴역 항목 누락·잘못된 enum·격리 템플릿 훼손·미분류 하위 디렉터리를 fail-closed 탐지한다", () => {
    withTempWorkspace((dir) => {
      const lifecyclePath = join(dir, LIFECYCLE_MANIFEST_PATH);
      const lifecycle = JSON.parse(readFileSync(lifecyclePath, "utf8"));
      lifecycle.units = lifecycle.units.filter((u) => u.id !== "aiven-free-mysql");
      lifecycle.units.push({ id: "rogue-unit", lifecycleState: "shadow-unknown" });
      writeFileSync(lifecyclePath, JSON.stringify(lifecycle, null, 2));

      const capStatusPath = join(dir, CAPABILITY_WORKER_STATUS_PATH);
      const capStatus = JSON.parse(readFileSync(capStatusPath, "utf8"));
      capStatus.status = "active-production";
      writeFileSync(capStatusPath, JSON.stringify(capStatus, null, 2));

      mkdirSync(join(dir, "deploy/federated-data-plane/unclassified-db"), { recursive: true });

      const report = validateMultiAiDeployLifecycle(dir);
      assert.equal(report.ok, false);
      assert.ok(report.issues.some((i) => i.includes("aiven-free-mysql")));
      assert.ok(report.issues.some((i) => i.includes("shadow-unknown")));
      assert.ok(report.issues.some((i) => i.includes("archived-template-do-not-deploy")));
      assert.ok(report.issues.some((i) => i.includes("unclassified-db")));
    });
  });

  test("격리 템플릿 _STATUS.json에 금지 벤더 식별자가 혼입되거나 중앙 워크플로에 자동 트리거가 들어가면 차단한다", () => {
    withTempWorkspace((dir) => {
      const capStatusPath = join(dir, CAPABILITY_WORKER_STATUS_PATH);
      const capStatus = JSON.parse(readFileSync(capStatusPath, "utf8"));
      capStatus.aiGuidance = "legacy oracle cloud test";
      writeFileSync(capStatusPath, JSON.stringify(capStatus, null, 2));

      const workflowPath = join(dir, CLOUD_DEPLOY_WORKFLOW_PATH);
      const workflowSrc = readFileSync(workflowPath, "utf8");
      writeFileSync(workflowPath, `${workflowSrc}\n  push:\n`);

      const report = validateMultiAiDeployLifecycle(dir);
      assert.equal(report.ok, false);
      assert.ok(report.issues.some((i) => i.includes("금지 벤더 식별자")));
      assert.ok(report.issues.some((i) => i.includes("자동 트리거")));
    });
  });
});

describe("2. 조건부 선택 레인 계획기 (미설정 시 오류 없이 skipped-optional)", () => {
  test("모든 선택 레인 플래그가 미설정이면 4종 모두 오류 없이 skipped-optional로 정리한다", () => {
    const plan = planOptionalDeployLanes({
      env: {},
      mode: "smart-release",
      releaseSha: VALID_SHA,
    });
    assert.equal(plan.ok, true);
    assert.equal(plan.scheduledCount, 0);
    assert.equal(plan.skippedOptionalCount, 4);
    assert.equal(plan.hasActiveOptionalLanes, false);
    assert.deepEqual(
      plan.lanes.map((lane) => lane.status),
      ["skipped-optional", "skipped-optional", "skipped-optional", "skipped-optional"],
    );
  });

  test("활성 플래그와 필수 설정이 모두 갖춰진 레인만 단일 중앙 워크플로 계획으로 편입하고 값 원문은 노출하지 않는다", () => {
    const fakeSecretValue = "synthetic-turso-auth-marker-do-not-print";
    const plan = planOptionalDeployLanes({
      env: {
        ENABLE_TURSO_READ_SYNC: "true",
        TURSO_DATABASE_URL: "libsql://catalog-read.example.turso.io",
        TURSO_AUTH_TOKEN: fakeSecretValue,
        ENABLE_B2_MIRROR: "true",
        // B2 필수 키 누락 -> 기본 비엄격 모드에서는 skipped-missing-config로 폴백
      },
      mode: "smart-release",
      releaseSha: VALID_SHA,
    });

    assert.equal(plan.ok, true);
    assert.equal(plan.scheduledCount, 1);
    assert.deepEqual(plan.scheduledLanes, ["turso-read-sync"]);
    const b2Lane = plan.lanes.find((l) => l.laneId === "b2-mirror");
    assert.equal(b2Lane.status, "skipped-missing-config");
    assert.deepEqual(b2Lane.missingConfigKeys, ["B2_KEY_ID", "B2_APPLICATION_KEY", "B2_BUCKET_NAME"]);
    assert.ok(!JSON.stringify(plan).includes(fakeSecretValue), "환경변수 값 원문이 계획 JSON에 포함되면 안 된다");

    const strictPlan = planOptionalDeployLanes({
      env: { ENABLE_B2_MIRROR: "true" },
      mode: "smart-release",
      strictConfig: true,
    });
    assert.equal(strictPlan.ok, false);
    assert.deepEqual(strictPlan.blockedLanes, ["b2-mirror"]);

    const dryRunPlan = planOptionalDeployLanes({
      env: {
        ENABLE_DENO_LANE: "true",
        DENO_DEPLOY_TOKEN: "synthetic-deno-marker",
        DENO_PROJECT_NAME: "toonstudio-edge-aux",
      },
      mode: "dry-run",
    });
    const denoLane = dryRunPlan.lanes.find((l) => l.laneId === "deno-lane");
    assert.equal(denoLane.status, "dry-run-planned");
  });
});

describe("3. Sigstore / GitHub Artifact Attestation 계약 및 사후 스모크 자동 롤백 가드", () => {
  test("build-meta.json과 GHCR 이미지 다이제스트의 증명 계약을 생성하고 검증한다", () => {
    const buildMetaRaw = JSON.stringify({ gitSha: VALID_SHA, builtAt: "2026-12-01T00:00:00Z" });
    const built = buildArtifactAttestationContract({
      releaseSha: VALID_SHA,
      webBuildMetaContent: buildMetaRaw,
      apiImageDigest: `sha256:${VALID_DIGEST}`,
    });

    assert.equal(built.ok, true);
    assert.equal(built.contract.schemaVersion, ATTESTATION_CONTRACT_SCHEMA_VERSION);
    assert.equal(built.contract.subjects.length, 2);
    assert.equal(built.contract.subjects[0].digest.sha256, computeSha256Hex(buildMetaRaw));
    assert.equal(built.contract.subjects[1].digest.sha256, VALID_DIGEST);

    const verified = verifyArtifactAttestationReceipt(built.contract, { expectedSha: VALID_SHA });
    assert.equal(verified.ok, true);
    assert.deepEqual(verified.verifiedSubjects, ["web-build-meta", "api-ghcr-image"]);

    // SHA 불일치 및 변조 영수증 차단
    const mismatch = buildArtifactAttestationContract({
      releaseSha: VALID_SHA,
      webBuildMetaContent: JSON.stringify({ gitSha: PREV_API_SHA }),
    });
    assert.equal(mismatch.ok, false);
    assert.ok(mismatch.issues.some((i) => i.includes("gitSha")));

    const tampered = structuredClone(built.contract);
    tampered.subjects[1].name = "ghcr.io/evil/rogue-api:latest";
    const tamperedResult = verifyArtifactAttestationReceipt(tampered, { expectedSha: VALID_SHA });
    assert.equal(tamperedResult.ok, false);
    assert.ok(tamperedResult.issues.some((i) => i.includes("비승인 컨테이너 이미지")));
  });

  test("사후 스모크 실패 시 안전한 롤백 명령만 생성하고 70517470* 및 onpod app rollback을 원천 차단한다", () => {
    const noRollback = buildPostSmokeAutoRollbackPlan({
      smokePassed: true,
      previousWorkerVersionId: VALID_WORKER_VERSION,
      deployedWeb: true,
    });
    assert.equal(noRollback.rollbackRequired, false);
    assert.deepEqual(noRollback.actions, []);

    const safePlan = buildPostSmokeAutoRollbackPlan({
      smokePassed: false,
      previousWorkerVersionId: VALID_WORKER_VERSION,
      previousApiImage: `ghcr.io/blue45f/toonspectrum-core-api:${PREV_API_SHA}`,
      deployedWeb: true,
      deployedApiOnpod: true,
    });
    assert.equal(safePlan.rollbackRequired, true);
    assert.equal(safePlan.readyToExecute, true);
    assert.equal(safePlan.actions.length, 2);
    assert.equal(
      safePlan.actions[0].command,
      `pnpm exec wrangler versions deploy ${VALID_WORKER_VERSION}@100 --name toonspectrum-web --yes`,
    );
    assert.equal(
      safePlan.actions[1].command,
      `onpod app update toonstudio-api --image ghcr.io/blue45f/toonspectrum-core-api:${PREV_API_SHA}`,
    );

    const blockedPreCutover = buildPostSmokeAutoRollbackPlan({
      smokePassed: false,
      previousWorkerVersionId: PRE_CUTOVER_WORKER_VERSION,
      deployedWeb: true,
    });
    assert.equal(blockedPreCutover.rollbackRequired, true);
    assert.equal(blockedPreCutover.readyToExecute, false);
    assert.equal(blockedPreCutover.actions.length, 0);
    assert.ok(blockedPreCutover.blockedReasons.some((r) => r.includes("70517470")));

    assert.equal(validateRollbackCommandSafe("onpod app rollback toonstudio-api").ok, false);
    assert.equal(validateRollbackCommandSafe("onpod app deploy --attach-db toonstudio-api").ok, false);
    assert.equal(validateRollbackCommandSafe(`wrangler versions deploy ${PRE_CUTOVER_WORKER_VERSION}@100`).ok, false);
    assert.equal(validateRollbackCommandSafe(safePlan.actions[0].command).ok, true);
    assert.equal(validateRollbackCommandSafe(safePlan.actions[1].command).ok, true);
  });
});

describe("4. CLI (--check / --json / --plan-optional-lanes / --write-summary) 통합 동작 검증", () => {
  test("CLI 옵션 파싱 및 JSON 출력·Step Summary 기록이 정상 동작한다", () => {
    const parsed = parseLifecycleCliArgs(["--check", "--plan-optional-lanes", "--json", "--mode=smart-release"]);
    assert.equal(parsed.check, true);
    assert.equal(parsed.planOptionalLanes, true);
    assert.equal(parsed.json, true);
    assert.equal(parsed.mode, "smart-release");

    const logs = [];
    const errors = [];
    const exitCode = executeMultiAiLifecycleCli(["--check", "--plan-optional-lanes", "--json"], {
      env: { RELEASE_SHA: VALID_SHA },
      log: (line) => logs.push(line),
      errorLog: (line) => errors.push(line),
    });

    assert.equal(exitCode, 0);
    assert.deepEqual(errors, []);
    assert.equal(logs.length, 1);
    const jsonOut = JSON.parse(logs[0]);
    assert.equal(jsonOut.ok, true);
    assert.equal(jsonOut.lifecycle.ok, true);
    assert.equal(jsonOut.optionalLanes.skippedOptionalCount, 4);

    const md = formatOptionalLanesAndRollbackSummary({
      lifecycleReport: jsonOut.lifecycle,
      optionalLanePlan: jsonOut.optionalLanes,
      rollbackPlan: buildPostSmokeAutoRollbackPlan({
        smokePassed: false,
        previousWorkerVersionId: VALID_WORKER_VERSION,
        deployedWeb: true,
      }),
    });
    assert.match(md, /ENABLE_B2_MIRROR/u);
    assert.match(md, /wrangler versions deploy/u);
  });
});
