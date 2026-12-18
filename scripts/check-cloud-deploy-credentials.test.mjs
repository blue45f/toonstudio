import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
import { fileURLToPath } from "node:url";
import {
  requiredCloudDeploymentInputs,
  verifyCloudflareR2BucketPermission,
  writeCredentialFailureStepSummary,
} from "./check-cloud-deploy-credentials.mjs";

const script = fileURLToPath(new URL("./check-cloud-deploy-credentials.mjs", import.meta.url));
const execute = (args, env) => spawnSync(process.execPath, [script, ...(Array.isArray(args) ? args : [args])], {
  env,
  encoding: "utf8",
});

test("새 클라우드 실행기는 선택한 Cloudflare 배포에 빠진 설정 이름만 출력한다", () => {
  const r = execute("cloudflare", { HAS_CLOUDFLARE_API_TOKEN: "true", CLOUDFLARE_API_TOKEN: "fixture-value" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /CLOUDFLARE_ACCOUNT_ID/u);
  assert.doesNotMatch(r.stderr, /CLOUDFLARE_API_TOKEN|fixture-value/u);
});

test("Cloudflare 대상은 onpod 설정이나 로컬 환경 파일 없이 사전검사를 통과한다", () => {
  const r = execute("cloudflare", { HAS_CLOUDFLARE_ACCOUNT_ID: "true", HAS_CLOUDFLARE_API_TOKEN: "true" });
  assert.equal(r.status, 0);
  assert.equal(r.stderr, "");
});

test("onpod 이미지 배포와 환경 동기화의 필수값이 다르다", () => {
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "false", HAS_ONPOD_DEPLOY_TOKEN: "true" }), []);
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "false", HAS_ONPOD_DEPLOY_TOKEN: "true", HAS_ONPOD_API_ENV_JSON: "false" }), []);
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "true", HAS_ONPOD_DEPLOY_TOKEN: "true" }), ["ONPOD_API_ENV_JSON"]);
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "true", HAS_ONPOD_DEPLOY_TOKEN: "true", HAS_ONPOD_API_ENV_JSON: "true" }), []);
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "true", HAS_ONPOD_DEPLOY_TOKEN: "true", HAS_ONPOD_API_ENV_JSON: "false" }), ["ONPOD_API_ENV_JSON"]);
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "true", HAS_ONPOD_DEPLOY_TOKEN: "true", HAS_ONPOD_API_ENV_JSON: "false", ONPOD_API_ENV_JSON: '{"NODE_ENV":"production"}' }), ["ONPOD_API_ENV_JSON"]);
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "true", HAS_ONPOD_DEPLOY_TOKEN: "true", ONPOD_API_ENV_JSON: '{"NODE_ENV":"production"}' }), []);
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "true", HAS_ONPOD_DEPLOY_TOKEN: "true", ONPOD_API_ENV_JSON: "   " }), ["ONPOD_API_ENV_JSON"]);
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { ONPOD_SYNC_API_ENV: "true", HAS_ONPOD_DEPLOY_TOKEN: "true", HAS_ONPOD_API_ENV_JSON: "true" }), []);
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "true" }), ["ONPOD_DEPLOY_TOKEN", "ONPOD_API_ENV_JSON"]);
  assert.throws(() => requiredCloudDeploymentInputs("onpod", {}), /동기화 여부/u);
  assert.throws(() => requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "invalid" }), /동기화 여부/u);
  assert.throws(() => requiredCloudDeploymentInputs("onpod", { ONPOD_SYNC_API_ENV: "invalid" }), /동기화 여부/u);
  assert.throws(() => requiredCloudDeploymentInputs("unknown", {}), /알 수 없는/u);

  const okCli = execute("onpod", {
    SYNC_API_ENV: "true",
    HAS_ONPOD_DEPLOY_TOKEN: "true",
    HAS_ONPOD_API_ENV_JSON: "true",
  });
  assert.equal(okCli.status, 0);
  assert.equal(okCli.stderr, "");
});

test("--verify-r2 사전 검증은 200 응답 시 통과하고 403 응답 시 실패 단계·HTTP 상태·조치 방법을 GITHUB_STEP_SUMMARY에 기록한다", async () => {
  const accountId = "0123456789abcdef0123456789abcdef";
  const secretToken = "cf_secret_r2_test_token_12345";
  const calls = [];
  const okResult = await verifyCloudflareR2BucketPermission({
    accountId,
    apiToken: secretToken,
    fetchImpl: async (url, init) => {
      calls.push({ url, authorization: init?.headers?.authorization });
      return new Response(JSON.stringify({ success: true, result: [] }), { status: 200 });
    },
  });
  assert.equal(okResult.ok, true);
  assert.equal(okResult.status, 200);
  assert.equal(okResult.probeScope, "read");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/r2\/buckets\/toonspectrum-public-assets\/objects\?per_page=1$/u);

  const dir = mkdtempSync(join(tmpdir(), "r2-precheck-summary-"));
  const summaryPath = join(dir, "step-summary.md");
  try {
    let capturedError = null;
    await assert.rejects(
      () => verifyCloudflareR2BucketPermission({
        accountId,
        apiToken: secretToken,
        fetchImpl: async () => new Response(
          JSON.stringify({ success: false, errors: [{ code: 10000, message: `Authentication error for ${secretToken}` }] }),
          { status: 403 },
        ),
      }),
      (error) => {
        capturedError = error;
        assert.equal(error.httpStatus, 403);
        assert.equal(error.step, "verify-cloudflare-r2-precheck");
        assert.doesNotMatch(error.message, new RegExp(secretToken, "u"));
        return true;
      },
    );

    const written = writeCredentialFailureStepSummary({
      step: capturedError.step,
      target: "cloudflare",
      error: capturedError,
      env: { GITHUB_STEP_SUMMARY: summaryPath },
    });
    const fileContent = readFileSync(summaryPath, "utf8");
    assert.equal(written, fileContent);
    assert.match(fileContent, /실패 단계.*verify-cloudflare-r2-precheck/u);
    assert.match(fileContent, /HTTP 상태.*403/u);
    assert.match(fileContent, /Read 프로브/u);
    assert.match(fileContent, /Workers R2 Storage:Edit/u);
    assert.doesNotMatch(fileContent, new RegExp(secretToken, "u"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Workers 전용 토큰(R2 목록 403)이라도 Workers 권한(200)과 공개 R2 엣지 카나리(200)가 모두 확인되면 무변경 에셋 HEAD 검증 폴백을 허용하고, Workers 권한도 없으면 차단한다", async () => {
  const { DEFAULT_WEB_URL } = await import("./verify-production-post-deploy-smoke.mjs");
  const accountId = "0123456789abcdef0123456789abcdef";
  const secretToken = "cf_secret_workers_only_token_67890";

  const fallbackOk = await verifyCloudflareR2BucketPermission({
    accountId,
    apiToken: secretToken,
    liveEdgeOrigin: DEFAULT_WEB_URL,
    fetchImpl: async (url) => {
      if (String(url).includes("/r2/buckets/")) {
        return new Response(
          JSON.stringify({ success: false, errors: [{ code: 10000, message: "Authentication error" }] }),
          { status: 403 },
        );
      }
      if (String(url).includes("/workers/scripts/toonspectrum-web/deployments")) {
        return new Response(JSON.stringify({ success: true, result: { deployments: [] } }), { status: 200 });
      }
      if (String(url) === `${DEFAULT_WEB_URL}/brand/toonstudio-product-tour.mp4`) {
        return new Response(null, {
          status: 200,
          headers: {
            "x-toonstudio-large-asset-source": "r2",
            etag: '"110129f8b677a13e6f897192a1602db5"',
          },
        });
      }
      return new Response(null, { status: 404 });
    },
  });
  assert.equal(fallbackOk.ok, true);
  assert.equal(fallbackOk.probeScope, "live-edge-fallback");
  assert.equal(fallbackOk.liveEdgeOrigin, DEFAULT_WEB_URL);

  await assert.rejects(
    () => verifyCloudflareR2BucketPermission({
      accountId,
      apiToken: secretToken,
      liveEdgeOrigin: DEFAULT_WEB_URL,
      fetchImpl: async (url) => {
        if (String(url).includes("/r2/buckets/")) {
          return new Response(
            JSON.stringify({ success: false, errors: [{ code: 10000, message: `Authentication error ${secretToken}` }] }),
            { status: 403 },
          );
        }
        return new Response(JSON.stringify({ success: false }), { status: 403 });
      },
    }),
    (error) => {
      assert.equal(error.httpStatus, 403);
      assert.equal(error.step, "verify-cloudflare-r2-precheck");
      assert.doesNotMatch(error.message, new RegExp(secretToken, "u"));
      return true;
    },
  );
});

