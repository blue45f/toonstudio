import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  assessMarketBrowserReport, MARKET_BROWSER_FUNCTIONAL_SCENARIOS,
  MARKET_BROWSER_PROJECTS, MARKET_BROWSER_VISUAL_SCENARIO, runMarketBrowser,
} from "./market-cart-browser.mjs";

function completedReport() {
  const result = (projectName) => ({ projectName, expectedStatus: "passed", status: "expected", results: [{ status: "passed", retry: 0, errors: [] }] });
  return { errors: [], stats: { expected: 21, skipped: 0, unexpected: 0, flaky: 0 }, suites: [
    { file: "market-cart.visual.spec.ts", specs: [{ ok: true, title: MARKET_BROWSER_VISUAL_SCENARIO, tests: MARKET_BROWSER_PROJECTS.map(result) }] },
    { file: "market-cart.spec.ts", suites: [{ specs: MARKET_BROWSER_FUNCTIONAL_SCENARIOS.map((title) => ({
      ok: true, title, tests: [result("desktop-light")],
    })) }] },
  ] };
}

const functionalSpecs = (report) => report.suites[1].suites[0].specs;
const visualSpec = (report) => report.suites[0].specs[0];

test("6개 화면 프로필과 기능 검사 전부 통과한 보고서만 승인한다", () => {
  const result = assessMarketBrowserReport(completedReport());
  assert.equal(result.passed, true);
  assert.equal(result.testCount, 21);
  assert.equal(result.functionalCount, 15);
  assert.deepEqual(result.projects.map((project) => project.tests), [16, 1, 1, 1, 1, 1]);
});

test("실제 testDir 상대 경로와 저장소 상대 경로를 같은 필수 파일로 식별한다", () => {
  const report = completedReport();
  for (const suite of report.suites) suite.file = "e2e/" + suite.file;
  assert.equal(assessMarketBrowserReport(report).passed, true);
});

test("빈 실행과 사전 실행 오류를 성공으로 처리하지 않는다", () => {
  assert.equal(assessMarketBrowserReport({ suites: [], errors: [] }).passed, false);
  const report = completedReport();
  report.errors.push({ message: "Chromium 실행 파일 없음" });
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

test("15개 필수 기능 중 어느 하나라도 빠지면 실패한다", () => {
  for (const title of MARKET_BROWSER_FUNCTIONAL_SCENARIOS) {
    const report = completedReport();
    report.suites[1].suites[0].specs = functionalSpecs(report).filter((spec) => spec.title !== title);
    report.stats.expected = 20;
    const result = assessMarketBrowserReport(report);
    assert.equal(result.passed, false, title);
    assert.ok(result.failures.some((message) => message.includes(title) && message.includes("누락")));
  }
});

test("손상된 견적·HTTP 오류 7개가 빠진 이전 8개 기준 보고서를 거절한다", () => {
  const report = completedReport();
  report.suites[1].suites[0].specs = functionalSpecs(report).filter((spec) => !/^(손상된 견적|상세 HTTP)/u.test(spec.title));
  report.stats.expected = 14;
  const result = assessMarketBrowserReport(report);
  assert.equal(result.functionalCount, 8);
  assert.equal(result.passed, false);
});

test("필수 기능을 다른 제목의 중복으로 바꿔 총 검사 수를 맞춰도 실패한다", () => {
  const report = completedReport();
  functionalSpecs(report)[1].title = functionalSpecs(report)[0].title;
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

test("필수 기능을 모두 실행했어도 같은 제목의 추가 실행을 허용하지 않는다", () => {
  const report = completedReport();
  functionalSpecs(report).push(structuredClone(functionalSpecs(report)[0]));
  report.stats.expected = 22;
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

test("여섯 시각 프로필 각각의 필수 검사 누락을 거절한다", () => {
  for (const projectName of MARKET_BROWSER_PROJECTS) {
    const report = completedReport();
    visualSpec(report).tests = visualSpec(report).tests.filter((entry) => entry.projectName !== projectName);
    report.stats.expected = 20;
    const result = assessMarketBrowserReport(report);
    assert.equal(result.passed, false, projectName);
    assert.ok(result.failures.some((message) => message.startsWith(projectName + ":")));
  }
});

test("시각 프로필 누락과 중복은 총 테스트 수와 관계없이 실패한다", () => {
  const report = completedReport();
  visualSpec(report).tests[5].projectName = "desktop-light";
  const result = assessMarketBrowserReport(report);
  assert.equal(result.passed, false);
  assert.ok(result.failures.some((message) => message.startsWith("mobile-contrast:")));
});

test("기능 파일을 실행하지 않은 화면 검사만으로 완료 처리하지 않는다", () => {
  const report = completedReport();
  report.suites.pop();
  report.stats.expected = 6;
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

for (const [name, alter] of [
  ["다른 시각 시나리오", (report) => { visualSpec(report).title = "빈 화면만 열기"; }],
  ["다른 기능 시나리오", (report) => { functionalSpecs(report)[0].title = "장바구니 제목만 확인"; }],
  ["이름 접미사만 같은 파일", (report) => { report.suites[1].file = "copied-market-cart.spec.ts"; }],
  ["다른 폴더의 같은 파일명", (report) => { report.suites[1].file = "unrelated/market-cart.spec.ts"; }],
  ["기능을 다른 정상 프로필로 이동", (report) => { functionalSpecs(report)[0].tests[0].projectName = "mobile-light"; }],
  ["미등록 프로필", (report) => { visualSpec(report).tests[0].projectName = "chromium"; }],
]) {
  test(`필수 검사 조합 변경을 거절한다: ${name}`, () => {
    const report = completedReport();
    alter(report);
    assert.equal(assessMarketBrowserReport(report).passed, false);
  });
}

for (const status of ["failed", "timedOut", "skipped", "interrupted"]) {
  test(`${status} 결과는 성공으로 집계하지 않는다`, () => {
    const report = completedReport();
    report.suites[0].specs[0].tests[0].results[0].status = status;
    assert.equal(assessMarketBrowserReport(report).passed, false);
  });
}

test("예상 실패 검사가 의도대로 실패했어도 정상 성공으로 승인하지 않는다", () => {
  const report = completedReport();
  const result = visualSpec(report).tests[0];
  result.expectedStatus = "failed";
  result.results[0].status = "failed";
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

for (const status of ["unexpected", "flaky", "skipped"]) {
  test(`단일 결과가 passed여도 전체 판정이 ${status}이면 실패한다`, () => {
    const report = completedReport();
    visualSpec(report).tests[0].status = status;
    assert.equal(assessMarketBrowserReport(report).passed, false);
  });
}

test("실패 뒤 재시도 성공으로 첫 실행 실패를 숨길 수 없다", () => {
  const report = completedReport();
  const result = visualSpec(report).tests[0];
  result.results.unshift({ status: "failed" });
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

test("결과 하나만 남긴 재시도와 재시도 번호 누락을 거절한다", () => {
  for (const retry of [1, -1, "0", undefined]) {
    const report = completedReport();
    visualSpec(report).tests[0].results[0].retry = retry;
    assert.equal(assessMarketBrowserReport(report).passed, false);
  }
});

test("상태가 passed여도 실제 오류나 실패한 spec을 숨길 수 없다", () => {
  for (const alter of [
    (report) => { visualSpec(report).tests[0].results[0].errors.push({ message: "teardown 오류" }); },
    (report) => { visualSpec(report).tests[0].results[0].error = { message: "실행 오류" }; },
    (report) => { delete visualSpec(report).tests[0].results[0].errors; },
    (report) => { visualSpec(report).ok = false; },
  ]) {
    const report = completedReport();
    alter(report);
    assert.equal(assessMarketBrowserReport(report).passed, false);
  }
});

test("불완전한 JSON 구조와 결과 없는 spec을 실패로 판정한다", () => {
  for (const report of [null, {}, { suites: {}, errors: [] }, { suites: [], errors: {} }]) {
    assert.equal(assessMarketBrowserReport(report).passed, false);
  }
  const report = completedReport();
  functionalSpecs(report).push({ ok: true, title: "결과 없는 검사", tests: [] });
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

test("완료 집계 누락과 결과에 맞지 않는 skip·실패·flaky 집계를 거절한다", () => {
  for (const stats of [undefined, { expected: 20, skipped: 0, unexpected: 0, flaky: 0 },
    { expected: 21, skipped: 1, unexpected: 0, flaky: 0 },
    { expected: 21, skipped: 0, unexpected: 1, flaky: 0 },
    { expected: 21, skipped: 0, unexpected: 0, flaky: 1 }]) {
    const report = completedReport();
    report.stats = stats;
    assert.equal(assessMarketBrowserReport(report).passed, false);
  }
});

test("도구 의존성이 없어도 이전 성공 보고서를 재사용하지 않고 실패 증거를 남긴다", async () => {
  const root = await mkdtemp(join(tmpdir(), "market-browser-report-"));
  const output = join(root, "evidence");
  try {
    execFileSync("git", ["init", "--quiet", root]);
    await writeFile(join(root, "package.json"), "{}\n");
    execFileSync("git", ["-C", root, "add", "package.json"]);
    execFileSync("git", ["-C", root, "-c", "user.name=Browser Test", "-c", "user.email=browser@example.test", "commit", "--quiet", "-m", "test: fixture"]);
    await mkdir(output, { recursive: true });
    await writeFile(join(output, "playwright.json"), JSON.stringify(completedReport()));
    const report = await runMarketBrowser({ root, output, env: {} });
    assert.equal(report.status, "failed");
    assert.match(report.checkoutSha, /^[a-f\d]{40}$/u);
    const stored = JSON.parse(await readFile(join(output, "report.json"), "utf8"));
    assert.equal(stored.status, "failed");
    assert.ok(stored.errors.length > 0);
    assert.equal(stored.finishedAt, report.finishedAt);
    assert.ok(stored.runDirectory.startsWith(join(output, "run-")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
