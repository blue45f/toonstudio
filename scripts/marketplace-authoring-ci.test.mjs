import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import { parse } from "yaml";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const root = fileURLToPath(new URL("../", import.meta.url));
const workflow = parse(readFileSync(new URL("../.github/workflows/marketplace-authoring.yml", import.meta.url), "utf8"));
const job = workflow.jobs.chromium;
const browserStep = job.steps.find(step => step.name === "Chromium desktop, mobile and in-app authoring");

test("마켓 workflow는 Playwright와 별도로 Vite를 시작하지 않는다", () => {
  assert.ok(browserStep, "실제 브라우저 검사 단계가 필요합니다.");
  for (const step of job.steps) {
    assert.doesNotMatch(step.run ?? "", /\b(?:pnpm\s+(?:exec\s+)?|npx\s+)vite\b/u);
    assert.doesNotMatch(step.run ?? "", /--bypass-lock/u);
  }
  assert.match(browserStep.run, /\bpnpm exec playwright test\b/u);
  assert.doesNotMatch(browserStep.run, /--config\b/u);
});

test("기존 desktop·mobile·in-app 두 스펙과 bundled Chromium을 그대로 검사한다", () => {
  const specs = browserStep.run.match(/e2e\/marketplace-authoring-[\w-]+\.spec\.ts/gu);
  assert.deepEqual(specs, [
    "e2e/marketplace-authoring-workshop.spec.ts",
    "e2e/marketplace-authoring-inapp.spec.ts",
  ]);
  assert.match(browserStep.run, /--project=chromium/u);
  assert.doesNotMatch(browserStep.run, /--grep(?:-invert)?\b|--list\b|--pass-with-no-tests\b/u);
  assert.equal(job.env.PLAYWRIGHT_CHANNEL, "");
  assert.equal(job.env.CI, "true");
  assert.ok(job.steps.some(step => step.run === "pnpm exec playwright install chromium"));
  assert.ok(workflow.jobs.contract.steps.some(step => step.run === "node --test scripts/marketplace-authoring-ci.test.mjs"));
});

test("실제 CI 설정의 단일 웹 서버와 브라우저가 같은 주소를 사용한다", () => {
  const env = { ...process.env, CI: "true", PLAYWRIGHT_CHANNEL: "" };
  for (const key of ["TOONSTUDIO_E2E_PREVIEW", "STUDIO_BG3D_WEBGPU_GIZMO", "PLAYWRIGHT_EXECUTABLE_PATH"]) delete env[key];
  const code = [
    "const { default: config } = await import(process.argv[1]);",
    "console.log(JSON.stringify({",
    "baseURL: config.use?.baseURL, webServer: config.webServer,",
    "retries: config.retries, workers: config.workers,",
    "projects: config.projects?.map(({ name, use }) => ({ name, channel: use?.channel })),",
    "}));",
  ].join("\n");
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", code,
    new URL("../playwright.config.ts", import.meta.url).href],
  { cwd: root, env, encoding: "utf8", timeout: 10_000 });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  const config = JSON.parse(result.stdout);
  const servers = Array.isArray(config.webServer) ? config.webServer : [config.webServer];
  assert.equal(servers.length, 1);
  assert.ok(servers[0], "Playwright 소유 웹 서버가 필요합니다.");
  assert.equal(new URL(servers[0].url).origin, config.baseURL);
  assert.ok(servers[0].command.endsWith("--port " + new URL(config.baseURL).port + " --strictPort"));
  assert.equal(servers[0].reuseExistingServer, false);
  assert.equal(config.projects.find(project => project.name === "chromium")?.channel, undefined);
  assert.equal(config.retries, 0);
  assert.equal(config.workers, 1);
});
