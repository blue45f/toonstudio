const { describe, test } = process.env.VITEST ? await import("vitest") : await import("node:test");
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, stringify } from "yaml";

import {
  buildOptionalAssetLaneWranglerVars,
  fetchActiveWorkerState,
  verifyLiveStaticWebSmoke,
  verifyPrebuiltStaticDist,
} from "./cloud-deploy-cloudflare.mjs";
import {
  REQUIRED_ONPOD_CONFIRM,
  applyOnpodEnvJson,
  inspectOnpodAppStatus,
  validateOnpodGateInputs,
} from "./cloud-deploy-onpod.mjs";
import {
  buildWorkflowDispatchFields,
  parseCloudDispatchArgs,
} from "./dispatch-cloud-deploy.mjs";
import {
  CANONICAL_CLOUD_DEPLOY_WORKFLOW,
  validateReleaseWorkflows,
} from "./release-workflow-policy.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SAMPLE_SHA = "a".repeat(40);

function withTempRoot(fn) {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-cloud-runners-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function validApiEnvJson() {
  const s32 = (p) => `${p}_`.padEnd(48, "z");
  return JSON.stringify({
    NODE_ENV: "production",
    DATABASE_RUNTIME_ROLE_MODE: "single-owner",
    AUTH_RATE_LIMIT_MODE: "single-instance-local",
    AUTH_EDGE_CLIENT_IP_ENABLED: "true",
    STUDIO_LIVE_CLUSTER_ADAPTER: "memory",
    TRAFFIC_ANALYTICS_STORE: "d1",
    AUTH_SESSION_SECRET: s32("sess"),
    AUTH_STATE_SECRET: s32("state"),
    CLOUDFLARE_EDGE_ORIGIN_SECRET: s32("edge"),
    STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET: s32("rt"),
    TRAFFIC_ANALYTICS_D1_RPC_TOKEN: s32("d1"),
  });
}

describe("클라우드 배포 실행기 및 정본 워크플로 정책 검증", () => {
  test("verifyPrebuiltStaticDist는 build-meta.json의 gitSha 일치 여부를 엄격히 검사한다", () => {
    withTempRoot((dir) => {
      mkdirSync(join(dir, "dist/.vite"), { recursive: true });
      writeFileSync(join(dir, "dist/index.html"), "<!doctype html>");
      writeFileSync(join(dir, "dist/.assetsignore"), "*.br\n");
      writeFileSync(join(dir, "dist/sw.js"), "// sw");
      writeFileSync(join(dir, "dist/.vite/build-meta.json"), JSON.stringify({ gitSha: SAMPLE_SHA }));

      const meta = verifyPrebuiltStaticDist(dir, SAMPLE_SHA);
      assert.equal(meta.gitSha, SAMPLE_SHA);
      assert.throws(() => verifyPrebuiltStaticDist(dir, "b".repeat(40)), /일치하지 않습니다/u);
    });
  });

  test("fetchActiveWorkerState와 verifyLiveStaticWebSmoke는 버전·RELEASE_SHA·격리 헤더·출처 인증을 검증한다", async () => {
    const state = await fetchActiveWorkerState("cdead3a32be7e086fef1e1dac7c590fd", "tok", "toonspectrum-web", async (url) => {
      if (url.endsWith("/deployments")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            result: {
              deployments: [{ id: "dep-1", versions: [{ version_id: "f7c4540b-448e-4da4-86e2-ddc7a8642a42" }] }],
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          result: {
            bindings: [{ name: "RELEASE_SHA", type: "plain_text", text: SAMPLE_SHA }],
          },
        }),
      };
    });
    assert.equal(state.activeVersionId, "f7c4540b-448e-4da4-86e2-ddc7a8642a42");
    assert.equal(state.activeReleaseSha, SAMPLE_SHA);

    // 롤백 직후 /settings가 최신 업로드 실패 버전의 RELEASE_SHA를 반환하더라도
    // 실제 활성 버전(/versions/{activeVersionId})의 RELEASE_SHA를 읽어야 한다.
    const rolledBackSha = "9".repeat(40);
    const failedLatestSha = "f".repeat(40);
    const rolledBackState = await fetchActiveWorkerState(
      "cdead3a32be7e086fef1e1dac7c590fd",
      "tok",
      "toonspectrum-web",
      async (url) => {
        if (url.endsWith("/deployments")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              result: {
                deployments: [{ id: "dep-rb", versions: [{ version_id: "062a7404-695b-4771-aa76-fffbe8fe21c2", percentage: 100 }] }],
              },
            }),
          };
        }
        if (url.endsWith("/versions/062a7404-695b-4771-aa76-fffbe8fe21c2")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              result: {
                id: "062a7404-695b-4771-aa76-fffbe8fe21c2",
                resources: {
                  bindings: [{ name: "RELEASE_SHA", type: "plain_text", text: rolledBackSha }],
                },
              },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            result: {
              bindings: [{ name: "RELEASE_SHA", type: "plain_text", text: failedLatestSha }],
            },
          }),
        };
      },
    );
    assert.equal(rolledBackState.activeVersionId, "062a7404-695b-4771-aa76-fffbe8fe21c2");
    assert.equal(rolledBackState.activeReleaseSha, rolledBackSha);

    let inFlight = 0;
    let peakInFlight = 0;
    const smoke = await verifyLiveStaticWebSmoke("https://www.toonstudio.cloud", async (url) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 10));
      inFlight -= 1;
      if (url.endsWith("/studio")) {
        return {
          status: 200,
          headers: new Map([
            ["cross-origin-opener-policy", "same-origin"],
            ["cross-origin-embedder-policy", "credentialless"],
          ]),
        };
      }
      if (url.endsWith("/api/auth/providers")) {
        return { status: 200, headers: new Map() };
      }
      return {
        status: 200,
        headers: new Map(),
        json: async () => ({ edgeOriginAuth: "enforced" }),
      };
    });
    assert.equal(smoke.edgeOriginAuth, "enforced");
    assert.equal(peakInFlight, 3);
  });

  test("validateOnpodGateInputs와 applyOnpodEnvJson, inspectOnpodAppStatus는 안전 확인 문구와 안전한 인자 배열을 강제한다", () => {
    assert.throws(
      () => validateOnpodGateInputs({ releaseSha: SAMPLE_SHA, confirmPhrase: "NONE", deployToken: "op_k_123" }),
      /안전 확인 문구/u,
    );
    assert.doesNotThrow(() =>
      validateOnpodGateInputs({
        releaseSha: SAMPLE_SHA,
        confirmPhrase: REQUIRED_ONPOD_CONFIRM,
        deployToken: "op_k_123",
      }),
    );

    const status = inspectOnpodAppStatus("toonstudio-api", {}, () =>
      `🆕 update banner\n${JSON.stringify({ name: "toonstudio-api", state: "running", image: `ghcr.io/blue45f/toonspectrum-core-api:${SAMPLE_SHA}`, plan: "free", free_tier: true })}`,
    );
    assert.equal(status.image, `ghcr.io/blue45f/toonspectrum-core-api:${SAMPLE_SHA}`);

    let capturedArgs = null;
    const applied = applyOnpodEnvJson("toonstudio-api", validApiEnvJson(), {}, (bin, args) => {
      assert.equal(bin, "onpod");
      capturedArgs = args;
      return "";
    });
    assert.equal(applied.appliedKeyCount, 11);
    assert.deepEqual(capturedArgs.slice(0, 4), ["app", "env", "set", "toonstudio-api"]);
    assert.ok(!capturedArgs.some((entry) => entry.startsWith("DATABASE_URL=")));
  });

  test("dispatch-cloud-deploy는 onpod 변경 시 승인 플래그를 요구하고 정확한 workflow_dispatch 필드를 만든다", () => {
    assert.deepEqual(parseCloudDispatchArgs([]).status, true);
    assert.deepEqual(parseCloudDispatchArgs(["--", "--status"]).status, true);
    assert.throws(() => parseCloudDispatchArgs(["--api-onpod"]), /--confirm-onpod/u);
    assert.throws(() => parseCloudDispatchArgs(["--sync-worker-secrets"]), /--web/u);

    const parsed = parseCloudDispatchArgs(["--web", "--api-onpod", "--confirm-onpod", `--sha=${SAMPLE_SHA}`]);
    const fields = buildWorkflowDispatchFields(parsed, SAMPLE_SHA);
    assert.deepEqual(fields, {
      ref: SAMPLE_SHA,
      deploy_web: "true",
      deploy_apex_redirect: "false",
      build_api_image: "false",
      deploy_api_onpod: "true",
      sync_api_env_onpod: "false",
      sync_worker_secrets: "false",
      onpod_confirm: REQUIRED_ONPOD_CONFIRM,
    });
  });

  test("static lane binds selected built bytes before dry-run and live publisher, keeping only the tiny receipt", () => {
    const workflow = parse(readFileSync(join(ROOT, CANONICAL_CLOUD_DEPLOY_WORKFLOW), "utf8"));
    const steps = workflow.jobs["cloudflare-web"].steps;
    const build = steps.findIndex((step) => /verify-static-service-worker\.mjs/u.test(step.run ?? ""));
    const record = steps.findIndex((step) => step.id === "create_web_artifact");
    const verify = steps.findIndex((step) => step.id === "verify_web_artifact");
    const dryRun = steps.findIndex((step) => /cloud-deploy-cloudflare\.mjs --unit=static-web --dry-run/u.test(step.run ?? ""));
    const live = steps.findIndex((step) => step.id === "deploy_web");
    assert.ok(build >= 0 && record === build + 1 && verify === record + 1 && dryRun > verify && live > dryRun);
    assert.match(steps[record].run, /web-artifact-receipt\.mjs create dist "\$RELEASE_SHA" > artifacts\/cloud-deploy\/web-entry-receipt\.json/u);
    assert.match(steps[verify].run, /web-artifact-receipt\.mjs verify dist "\$RELEASE_SHA" artifacts\/cloud-deploy\/web-entry-receipt\.json/u);
    assert.equal(steps[record].env, undefined);
    assert.equal(steps[verify].env, undefined);
    assert.equal(steps[verify].if, undefined, "both publishers must pass the same verification");
    assert.notEqual(steps[verify]["continue-on-error"], true);
    assert.equal(steps[live].if, "${{ needs.verify-release-gate.outputs.effective_deploy_web == 'true' }}");
    const receipt = steps.find((step) => step.with?.path === "artifacts/cloud-deploy/web-entry-receipt.json");
    assert.match(receipt?.uses ?? "", /^actions\/upload-artifact@[a-f0-9]{40}/u);
    assert.match(receipt?.if ?? "", /steps\.verify_web_artifact\.outcome == 'success'/u);
    for (const step of [steps[dryRun], steps[live]]) assert.doesNotMatch(step.if ?? "", /always\(/u);
    const browser = steps.findIndex((step) => /verify-studio-service-worker-update-flow\.mjs/u.test(step.run ?? ""));
    assert.ok(browser > verify && browser < live, "실제 업데이트 UI 회귀는 publication 이전에 실행한다");
    assert.equal(steps[browser].if, steps[live].if);
    assert.notEqual(steps[browser]["continue-on-error"], true);
    assert.match(steps[browser].run, /set -euo pipefail/u);
    for (const engine of ["webkit", "chromium"]) {
      assert.ok(steps[browser].run.includes(`--browser ${engine} --report artifacts/cloud-deploy/sw-update-${engine}.json`));
      const evidence = steps.find((step) => step.with?.path?.includes(`artifacts/cloud-deploy/sw-update-${engine}.json`));
      assert.match(evidence?.if ?? "", /always\(\)/u);
    }
  });

  test("static lane restores Cloudflare sidecar cache before prepare and saves after verify_web_artifact without breaking adjacency", () => {
    const workflow = parse(readFileSync(join(ROOT, CANONICAL_CLOUD_DEPLOY_WORKFLOW), "utf8"));
    const steps = workflow.jobs["cloudflare-web"].steps;
    const restore = steps.findIndex((step) => step.id === "cf-sidecar-cache");
    const build = steps.findIndex((step) => /prepare:cloudflare-static-assets/u.test(step.run ?? ""));
    const verify = steps.findIndex((step) => step.id === "verify_web_artifact");
    const save = steps.findIndex((step) => /^actions\/cache\/save@/u.test(step.uses ?? "") && step.with?.path === "~/.cache/toonstudio-cf-sidecars");

    assert.ok(restore >= 0 && build > restore && verify > build && save === verify + 1);
    assert.match(steps[restore].uses ?? "", /^actions\/cache\/restore@[a-f0-9]{40}$/u);
    assert.match(steps[save].uses ?? "", /^actions\/cache\/save@[a-f0-9]{40}$/u);
    assert.equal(steps[restore].with?.path, "~/.cache/toonstudio-cf-sidecars");
    assert.ok(steps[build].run.includes('TOONSTUDIO_SIDECAR_CACHE_DIR="$HOME/.cache/toonstudio-cf-sidecars"'));
    assert.equal(steps[save].with?.key, steps[restore].with?.key);
    assert.match(steps[save].if ?? "", /github\.ref == 'refs\/heads\/main'/u);
    assert.match(steps[save].if ?? "", /steps\.cf-sidecar-cache\.outputs\.cache-hit != 'true'/u);
  });

  test("정본 cloud-production-deploy.yml은 정책을 통과하되 안전 게이트 훼손이나 타 워크플로 퍼블리셔는 차단한다", () => {
    assert.deepEqual(validateReleaseWorkflows(ROOT), []);

    const canonicalSource = readFileSync(join(ROOT, CANONICAL_CLOUD_DEPLOY_WORKFLOW), "utf8");
    const pkgSource = readFileSync(join(ROOT, "package.json"), "utf8");

    // 1) push 자동 트리거 추가 시 차단
    withTempRoot((dir) => {
      mkdirSync(join(dir, ".github/workflows"), { recursive: true });
      writeFileSync(join(dir, "package.json"), pkgSource);
      const mutated = parse(canonicalSource);
      mutated.on.push = { branches: ["main"] };
      writeFileSync(join(dir, CANONICAL_CLOUD_DEPLOY_WORKFLOW), stringify(mutated));
      const issues = validateReleaseWorkflows(dir);
      assert.ok(issues.some((i) => i.includes("trigger exclusively on workflow_dispatch")));
    });

    // 2) environment: production-deploy 제거 시 차단
    withTempRoot((dir) => {
      mkdirSync(join(dir, ".github/workflows"), { recursive: true });
      writeFileSync(join(dir, "package.json"), pkgSource);
      const mutated = parse(canonicalSource);
      delete mutated.jobs["cloudflare-web"].environment;
      writeFileSync(join(dir, CANONICAL_CLOUD_DEPLOY_WORKFLOW), stringify(mutated));
      const issues = validateReleaseWorkflows(dir);
      assert.ok(issues.some((i) => i.includes("requires environment 'production-deploy'")));
    });

    // A raw input or an always-true disjunction must not bypass the resolved target.
    for (const guard of [
      "inputs.deploy_apex_redirect == true",
      "github.ref == 'refs/heads/main' && (needs.verify-release-gate.outputs.effective_deploy_apex == 'true' || true)",
    ]) {
      withTempRoot((dir) => {
        mkdirSync(join(dir, ".github/workflows"), { recursive: true });
        writeFileSync(join(dir, "package.json"), pkgSource);
        const mutated = parse(canonicalSource);
        mutated.jobs["deploy-cloudflare-apex"].if = guard;
        writeFileSync(join(dir, CANONICAL_CLOUD_DEPLOY_WORKFLOW), stringify(mutated));
        assert.ok(validateReleaseWorkflows(dir).some((i) => i.includes("requires exact resolved deployment guard")));
      });
    }

    // 3) 다른 워크플로에서 cloud-deploy-cloudflare.mjs / cloud-deploy-onpod.mjs 실행 시 차단
    withTempRoot((dir) => {
      mkdirSync(join(dir, ".github/workflows"), { recursive: true });
      writeFileSync(join(dir, "package.json"), pkgSource);
      writeFileSync(
        join(dir, ".github/workflows/rogue.yml"),
        stringify({
          on: "workflow_dispatch",
          jobs: {
            rogue: {
              "runs-on": "ubuntu-latest",
              steps: [
                { run: "node scripts/cloud-deploy-cloudflare.mjs --unit=static-web" },
                { run: "node scripts/cloud-deploy-onpod.mjs --update-image" },
              ],
            },
          },
        }),
      );
      const issues = validateReleaseWorkflows(dir);
    assert.equal(issues.length, 2);
      assert.ok(issues.some((i) => i.includes("forbidden (Cloudflare)")));
      assert.ok(issues.some((i) => i.includes("forbidden (Onpod)")));
    });
  });

  test("Cloudflare·onpod 배포 실패 시 실패 단계·HTTP 상태·조치 방법을 GITHUB_STEP_SUMMARY에 기록한다", async () => {
    const { writeCloudflareFailureStepSummary } = await import("./cloud-deploy-cloudflare.mjs");
    const { writeOnpodFailureStepSummary } = await import("./cloud-deploy-onpod.mjs");
    const dir = mkdtempSync(join(tmpdir(), "deploy-failure-summary-"));
    const cfSummary = join(dir, "cf-summary.md");
    const onpodSummary = join(dir, "onpod-summary.md");
    try {
      writeCloudflareFailureStepSummary({
        unit: "static-web",
        step: "sync:cloudflare-r2-assets",
        error: new Error("Cloudflare R2 업로드 실패 (HTTP 403)"),
        env: { GITHUB_STEP_SUMMARY: cfSummary },
      });
      const cfText = readFileSync(cfSummary, "utf8");
      assert.match(cfText, /실패 단계.*sync:cloudflare-r2-assets/u);
      assert.match(cfText, /HTTP 상태.*403/u);
      assert.match(cfText, /Workers R2 Storage:Edit/u);

      writeOnpodFailureStepSummary({
        appName: "toonstudio-api",
        step: "deploy-onpod-api",
        error: new Error("원점 /api/health/ready 응답 오류 (HTTP 502)"),
        previousImage: "ghcr.io/blue45f/toonspectrum-core-api:0123456789abcdef0123456789abcdef01234567",
        env: { GITHUB_STEP_SUMMARY: onpodSummary },
      });
      const onpodText = readFileSync(onpodSummary, "utf8");
      assert.match(onpodText, /실패 단계.*deploy-onpod-api/u);
      assert.match(onpodText, /HTTP 상태.*502/u);
      assert.match(onpodText, /onpod app update toonstudio-api --image/u);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("5-Lane 선택형 분산 오리진·라우팅 변수는 미설정 시 생략하고 설정 시 안전 검증 후 --var 인자로 전달한다", () => {
    assert.deepEqual(buildOptionalAssetLaneWranglerVars({}), []);
    assert.deepEqual(
      buildOptionalAssetLaneWranglerVars({
        B2_PUBLIC_ASSET_ORIGIN: "https://f005.backblazeb2.com/file/toonstudio-assets/",
        PUBLIC_OPEN_ASSET_ORIGIN: "https://huggingface.co/datasets/toonstudio/resolve/main",
        IMAGEKIT_ASSET_ORIGIN: "https://ik.imagekit.io/toonstudio/",
        ASSET_LANE_ROUTING_JSON: ' { "/assets/3d/": ["b2-origin", "r2-primary"] } ',
      }),
      [
        "--var",
        "B2_PUBLIC_ASSET_ORIGIN:https://f005.backblazeb2.com/file/toonstudio-assets",
        "--var",
        "PUBLIC_OPEN_ASSET_ORIGIN:https://huggingface.co/datasets/toonstudio/resolve/main",
        "--var",
        "IMAGEKIT_ASSET_ORIGIN:https://ik.imagekit.io/toonstudio",
        "--var",
        'ASSET_LANE_ROUTING_JSON:{"/assets/3d/":["b2-origin","r2-primary"]}',
      ],
    );
    assert.throws(
      () => buildOptionalAssetLaneWranglerVars({ B2_PUBLIC_ASSET_ORIGIN: "http://b2.example.test" }),
      /허용되지 않는 프로토콜/u,
    );
    assert.throws(
      () => buildOptionalAssetLaneWranglerVars({ PUBLIC_OPEN_ASSET_ORIGIN: "https://demo.vercel.app/assets" }),
      /허용되지 않는 프로토콜/u,
    );
    assert.throws(
      () => buildOptionalAssetLaneWranglerVars({ IMAGEKIT_ASSET_ORIGIN: "https://ik.example.test/a/../b" }),
      /허용되지 않는 상대 경로/u,
    );
    assert.throws(
      () => buildOptionalAssetLaneWranglerVars({ ASSET_LANE_ROUTING_JSON: '["not-an-object"]' }),
      /JSON 객체/u,
    );
    assert.throws(
      () => buildOptionalAssetLaneWranglerVars({ ASSET_LANE_ROUTING_JSON: "{broken" }),
      /유효한 JSON 객체/u,
    );

    const workflow = parse(readFileSync(join(ROOT, CANONICAL_CLOUD_DEPLOY_WORKFLOW), "utf8"));
    const steps = workflow.jobs["cloudflare-web"].steps;
    const dryRun = steps.find((step) => /cloud-deploy-cloudflare\.mjs --unit=static-web --dry-run/u.test(step.run ?? ""));
    const live = steps.find((step) => step.id === "deploy_web");
    for (const step of [dryRun, live]) {
      assert.equal(step?.env?.B2_PUBLIC_ASSET_ORIGIN, "${{ vars.B2_PUBLIC_ASSET_ORIGIN }}");
      assert.equal(step?.env?.PUBLIC_OPEN_ASSET_ORIGIN, "${{ vars.PUBLIC_OPEN_ASSET_ORIGIN }}");
      assert.equal(step?.env?.IMAGEKIT_ASSET_ORIGIN, "${{ vars.IMAGEKIT_ASSET_ORIGIN }}");
      assert.equal(step?.env?.ASSET_LANE_ROUTING_JSON, "${{ vars.ASSET_LANE_ROUTING_JSON }}");
    }
  });
});
