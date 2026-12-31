import { suiteSource } from "./lib/ci-suite-source.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const root = new URL("../", import.meta.url);
const workflow = parse(suiteSource("studio-mesh-sync-repair"));
const core = parse(readFileSync(new URL(".github/workflows/ci.yml", root), "utf8"));
const commands = (job) => job.steps.map((step) => step.run ?? "").join("\n");

test("Linux 동기화·재접속 시험과 lint는 같은 플랫폼·제한으로 유지한다", () => {
  const job = workflow.jobs["linux-sync-contracts"];
  assert.equal(job["runs-on"], "ubuntu-24.04");
  assert.equal(job["timeout-minutes"], 25);
  for (const file of ["studio-crdt-room-binding", "studio-live-p2p-overlay-transport", "studio-live-p2p-reconnect", "studio-live-collaboration-transport", "studio-live-signaling-server-transport", "studio-live-collaboration-room.ink", "studio-live-socket-transport", "studio-mesh-sync-regression"]) {
    assert.ok(commands(job).includes(`apps/web/src/domains/creator/live/${file}.test.ts`), file);
  }
  assert.match(commands(job), /pnpm exec eslint/u);
  assert.match(commands(job), /node --experimental-strip-types --test scripts\/verify-studio-p2p-channel-lifecycle\.mjs/u);
});

test("전체 타입 검사는 같은 입력과 표준 명령을 유지하고 Core 전체 45분·native 30분·Rust 15분·독립 3MiB/110분 제한을 구분한다", () => {
  const job = workflow.jobs["application-typecheck"];
  const coreJob = core.jobs.typecheck;
  assert.equal(job["runs-on"], coreJob["runs-on"]);
  // #4635: 기존 Core 러너 전체 45분 안에서 native 전체 검사 30분과 조건부 Rust 검사 15분을 각각 제한한다.
  assert.equal(coreJob["timeout-minutes"], 45);
  const nativeStep = coreJob.steps.find((step) => step.id === "application-typecheck");
  assert.ok(nativeStep);
  assert.equal(nativeStep["timeout-minutes"], 30);
  assert.match(nativeStep.run, /(?:^|\n)pnpm run typecheck(?:\n|$)/u);
  assert.match(nativeStep.run, /(?:^|\n)pnpm run typecheck:cloudflare-realtime(?:\n|$)/u);
  assert.equal(nativeStep.if, undefined);
  assert.equal(nativeStep["continue-on-error"], undefined);
  const rustStep = coreJob.steps.find((step) => step.name === "Core API Rust integration inventory and tests");
  assert.ok(rustStep);
  assert.equal(rustStep["timeout-minutes"], 15);
  assert.equal(rustStep.if, "steps.core-api-rust-changes.outputs.required == 'true'");
  assert.equal(rustStep["continue-on-error"], undefined);
  assert.equal(coreJob.env.TOONSTUDIO_TYPECHECK_ENGINE, "tsgo");
  assert.equal(coreJob.env.TOONSTUDIO_TSGO_PINNED_STABLE, "1");
  assert.equal(job["timeout-minutes"], 110);
  const checkout = (value) => value.steps.find((step) => step.uses?.startsWith("actions/checkout@")).with;
  // Core의 변경 경로 검사는 Git 전체 이력이 필요하지만 독립 타입 검사의 입력 경계는 동일하다.
  const { "fetch-depth": coreFetchDepth, ...coreCheckout } = checkout(coreJob);
  assert.equal(coreFetchDepth, 0);
  assert.deepEqual(checkout(job), coreCheckout);
  const types = job.steps.find((step) => step.run === "pnpm run typecheck");
  assert.ok(types);
  assert.equal(types.env?.TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES, "3145728");
  assert.equal(types.if, undefined);
  assert.equal(types["continue-on-error"], undefined);
  assert.ok(job.steps.some((step) => step.run === "node --test scripts/studio-mesh-sync-typecheck-policy.test.mjs"));
});

test("기존 collaboration-sync 상태는 두 실제 작업이 성공한 경우에만 통과한다", () => {
  const gate = workflow.jobs["collaboration-sync"];
  assert.deepEqual(gate.needs, ["select", "linux-sync-contracts", "application-typecheck"]);
  assert.equal(gate.if, "${{ contains(fromJSON(needs.select.outputs.jobs), 'studio-mesh-sync-repair') && (always()) }}");
  const step = gate.steps[0];
  assert.equal(step.env.LINUX_RESULT, "${{ needs['linux-sync-contracts'].result }}");
  assert.equal(step.env.TYPECHECK_RESULT, "${{ needs['application-typecheck'].result }}");
  for (const macos of ["success", "failure", "cancelled", "skipped", ""]) {
    for (const types of ["success", "failure", "cancelled", "skipped", ""]) {
      const result = spawnSync("bash", ["-c", step.run], { env: { ...process.env, LINUX_RESULT: macos, TYPECHECK_RESULT: types } });
      assert.equal(result.status === 0, macos === "success" && types === "success", `${macos}/${types}`);
    }
  }
});
