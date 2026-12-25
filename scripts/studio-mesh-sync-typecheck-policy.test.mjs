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

test("전체 타입 검사는 같은 입력과 표준 명령을 유지하고 Core 정본 native 30분·독립 3MiB/110분 제한을 구분한다", () => {
  const job = workflow.jobs["application-typecheck"];
  assert.equal(job["runs-on"], core.jobs.typecheck["runs-on"]);
  // Core는 고정 안정판 native 전체 검사, 독립 application-typecheck은 기존 110분 제한을 유지한다.
  assert.equal(core.jobs.typecheck["timeout-minutes"], 30);
  assert.equal(core.jobs.typecheck.env.TOONSTUDIO_TYPECHECK_ENGINE, "tsgo");
  assert.equal(core.jobs.typecheck.env.TOONSTUDIO_TSGO_PINNED_STABLE, "1");
  assert.equal(job["timeout-minutes"], 110);
  const checkout = (value) => value.steps.find((step) => step.uses?.startsWith("actions/checkout@")).with;
  assert.deepEqual(checkout(job), checkout(core.jobs.typecheck));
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
