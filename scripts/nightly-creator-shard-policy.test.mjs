import assert from "node:assert/strict";
import { parse } from "yaml";
import { suiteSource } from "./lib/ci-suite-source.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const workflow = parse(suiteSource("nightly-qa"));

function validate(job) {
  assert.equal(job["runs-on"], "ubuntu-24.04-arm");
  assert.equal(job["timeout-minutes"], 55);
  assert.equal(job.strategy["max-parallel"], 2);
  assert.equal(job.strategy["fail-fast"], false);
  assert.deepEqual(job.strategy.matrix.include, [
    {
      gate: "creator-domain-1",
      command: "pnpm exec vitest run apps/web/src/domains/creator --testTimeout=120000 --shard=1/3",
    },
    {
      gate: "creator-domain-2",
      command: "pnpm exec vitest run apps/web/src/domains/creator --testTimeout=120000 --shard=2/3",
    },
    {
      gate: "creator-domain-3",
      command: "pnpm exec vitest run apps/web/src/domains/creator --testTimeout=120000 --shard=3/3",
    },
    { gate: "serial-performance", command: "pnpm run test:perf" },
  ]);
  assert.equal(job["continue-on-error"], undefined);
  const gate = job.steps.find((step) => step.name === "Run Studio test gate");
  assert.equal(gate.run, "${{ matrix.command }}");
  assert.equal(gate["continue-on-error"], undefined);
  assert.equal(gate.if, undefined);
}

test("제작 도메인 전체를 빠짐없이 분할하며 기존 실행 제한과 성능 검사를 유지한다", () => {
  validate(workflow.jobs["studio-core-tests"]);
});

test("중복 샤드·누락 샤드·실패 무시는 허용하지 않는다", () => {
  const job = workflow.jobs["studio-core-tests"];
  for (const change of [
    (copy) => copy.strategy.matrix.include.splice(1, 1),
    (copy) => { copy.strategy.matrix.include[1].command = copy.strategy.matrix.include[0].command; },
    (copy) => { copy.strategy.matrix.include[0].command += " --passWithNoTests"; },
    (copy) => { copy["timeout-minutes"] = 90; },
    (copy) => { copy.steps.find((step) => step.name === "Run Studio test gate")["continue-on-error"] = true; },
  ]) {
    const copy = structuredClone(job);
    change(copy);
    assert.throws(() => validate(copy));
  }
});
