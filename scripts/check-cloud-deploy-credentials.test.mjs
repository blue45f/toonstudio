import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
import { fileURLToPath } from "node:url";
import { requiredCloudDeploymentInputs } from "./check-cloud-deploy-credentials.mjs";

const script = fileURLToPath(new URL("./check-cloud-deploy-credentials.mjs", import.meta.url));
const execute = (mode, env) => spawnSync(process.execPath, [script, mode], { env, encoding: "utf8" });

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
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "true", HAS_ONPOD_DEPLOY_TOKEN: "true" }), ["ONPOD_API_ENV_JSON"]);
  assert.deepEqual(requiredCloudDeploymentInputs("onpod", { SYNC_API_ENV: "true" }), ["ONPOD_DEPLOY_TOKEN", "ONPOD_API_ENV_JSON"]);
  assert.throws(() => requiredCloudDeploymentInputs("onpod", {}), /동기화 여부/u);
  assert.throws(() => requiredCloudDeploymentInputs("unknown", {}), /알 수 없는/u);
});
