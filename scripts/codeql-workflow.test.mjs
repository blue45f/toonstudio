import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const workflow = parse(readFileSync(new URL("../.github/workflows/codeql.yml", import.meta.url), "utf8"));

test("Swift 빌드에서 앱과 로컬 패키지가 같은 중간 산출물과 제품 경로를 사용한다", () => {
  const build = workflow.jobs["analyze-swift"].steps.find(({ name }) => name === "Build iOS app");
  assert.match(build.run, /\bOBJROOT="\$RUNNER_TEMP\//u);
  assert.match(build.run, /\bSYMROOT="\$RUNNER_TEMP\//u);
});

test("CodeQL은 더미 커밋 없이 main 기준 분석을 다시 실행할 수 있다", () => {
  assert.ok(Object.hasOwn(workflow.on, "workflow_dispatch"));
  assert.deepEqual(workflow.on.push.branches, ["main"]);
  assert.deepEqual(workflow.on.pull_request.branches, ["main"]);
  assert.equal(workflow.jobs.analyze.if, "github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'");
  assert.equal(
    workflow.jobs["analyze-swift"].if,
    "github.event_name != 'pull_request' && (github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main')",
  );
  assert.equal(workflow.concurrency.group, "codeql-${{ github.event_name }}-${{ github.ref }}");
  assert.equal(workflow.concurrency["cancel-in-progress"], "${{ github.event_name == 'pull_request' }}");
});

test("CodeQL 분석 언어와 SARIF 기록 권한을 유지한다", () => {
  assert.deepEqual(workflow.permissions, { contents: "read" });
  const { analyze } = workflow.jobs;
  assert.deepEqual(analyze.permissions, { actions: "read", contents: "read", "security-events": "write" });
  assert.deepEqual(analyze.strategy.matrix.include.map(({ language }) => language).sort(), [
    "actions", "c-cpp", "javascript-typescript", "python", "rust",
  ]);
  assert.equal(analyze.steps[0].with["persist-credentials"], false);
  assert.ok(analyze.steps.every(({ uses }) => /@[0-9a-f]{40}$/u.test(uses)));
  const uploadStep = analyze.steps.find(({ uses }) => uses.startsWith("github/codeql-action/analyze@"));
  assert.equal(uploadStep?.with.category, "/language:${{ matrix.language }}");

  const analyzeSwift = workflow.jobs["analyze-swift"];
  assert.deepEqual(analyzeSwift.permissions, { actions: "read", contents: "read", "security-events": "write" });
  assert.equal(analyzeSwift.steps[0].with["persist-credentials"], false);
  assert.ok(
    analyzeSwift.steps
      .filter(({ uses }) => typeof uses === "string")
      .every(({ uses }) => /@[0-9a-f]{40}$/u.test(uses)),
  );
});
