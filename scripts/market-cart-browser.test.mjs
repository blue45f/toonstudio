import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  assessMarketBrowserReport, MARKET_BROWSER_BOUNDARY_SCENARIOS, MARKET_BROWSER_CART_STATES,
  MARKET_BROWSER_FUNCTIONAL_SCENARIOS, MARKET_BROWSER_PROJECTS, MARKET_BROWSER_STATE_SCENARIO,
  MARKET_BROWSER_VISUAL_SCENARIO, MARKET_BROWSER_VISUAL_STATES, runMarketBrowser,
} from "./market-cart-browser.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

function visualAttachments(projectName, states) {
  const [device, theme] = projectName.split("-");
  const viewport = device === "desktop" ? { width: 1440, height: 900 } : { width: 375, height: 812 };
  return states.flatMap((label) => [
    { name: label, contentType: "image/png", path: `/evidence/${projectName}/${label}.png` },
    { name: label + "-facts", contentType: "application/json", body: Buffer.from(JSON.stringify({ theme, viewport })).toString("base64") },
  ]);
}

function completedReport() {
  const result = (projectName, states = []) => ({ projectName, expectedStatus: "passed", status: "expected",
    results: [{ status: "passed", retry: 0, errors: [], attachments: visualAttachments(projectName, states) }] });
  return { errors: [], stats: { expected: 36, skipped: 0, unexpected: 0, flaky: 0 }, suites: [
    { file: "market-cart.visual.spec.ts", specs: [{ ok: true, title: MARKET_BROWSER_VISUAL_SCENARIO,
      tests: MARKET_BROWSER_PROJECTS.map((name) => result(name, MARKET_BROWSER_VISUAL_STATES)) }] },
    { file: "market-cart.spec.ts", suites: [{ specs: MARKET_BROWSER_FUNCTIONAL_SCENARIOS.map((title) => ({
      ok: true, title, tests: [result("desktop-light")],
    })) }] },
    { file: "market-cart-boundaries.spec.ts", specs: MARKET_BROWSER_BOUNDARY_SCENARIOS.map((title) => ({
      ok: true, title, tests: [result("desktop-light")],
    })) },
    { file: "market-cart.states.spec.ts", specs: [{ ok: true, title: MARKET_BROWSER_STATE_SCENARIO,
      tests: MARKET_BROWSER_PROJECTS.map((name) => result(name, MARKET_BROWSER_CART_STATES)) }] },
  ] };
}

const functionalSpecs = (report) => report.suites[1].suites[0].specs;
const boundarySpecs = (report) => report.suites[2].specs;
const visualSpec = (report) => report.suites[0].specs[0];
const stateSpec = (report) => report.suites[3].specs[0];

test("6개 화면 프로필과 기능 검사 전부 통과한 보고서만 승인한다", () => {
  const result = assessMarketBrowserReport(completedReport());
  assert.equal(result.passed, true);
  assert.equal(result.testCount, 36);
  assert.equal(result.functionalCount, 24);
  assert.equal(result.visualStateCount, 42);
  assert.deepEqual(result.projects.map((project) => project.tests), [26, 2, 2, 2, 2, 2]);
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
    report.stats.expected = 35;
    const result = assessMarketBrowserReport(report);
    assert.equal(result.passed, false, title);
    assert.ok(result.failures.some((message) => message.includes(title) && message.includes("누락")));
  }
});

test("가격·계정·저장 경계 9개 중 어느 하나라도 빠지면 실패한다", () => {
  for (const title of MARKET_BROWSER_BOUNDARY_SCENARIOS) {
    const report = completedReport();
    report.suites[2].specs = boundarySpecs(report).filter((spec) => spec.title !== title);
    report.stats.expected = 35;
    const result = assessMarketBrowserReport(report);
    assert.equal(result.functionalCount, 23);
    assert.equal(result.passed, false, title);
    assert.ok(result.failures.some((message) => message.includes(title) && message.includes("누락")));
  }
});

test("기존 21개 성공만 남은 보고서는 새 경계·상태 검증의 성공으로 승인하지 않는다", () => {
  const report = completedReport();
  report.suites = report.suites.slice(0, 2);
  report.stats.expected = 21;
  const result = assessMarketBrowserReport(report);
  assert.equal(result.testCount, 21);
  assert.equal(result.functionalCount, 15);
  assert.equal(result.visualStateCount, 18);
  assert.equal(result.passed, false);
});

test("새 경계 검사의 총수를 유지한 제목 중복도 거절한다", () => {
  const report = completedReport();
  boundarySpecs(report)[1].title = boundarySpecs(report)[0].title;
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

test("기존 36개·36쌍 성공에도 스크롤 후 가독성 여섯 쌍이 없으면 거절한다", () => {
  const report = completedReport();
  for (const entry of stateSpec(report).tests) {
    entry.results[0].attachments = entry.results[0].attachments
      .filter((attachment) => !attachment.name.startsWith("cart-empty-readable"));
  }
  const result = assessMarketBrowserReport(report);
  assert.equal(result.testCount, 36);
  assert.equal(result.visualStateCount, 36);
  assert.equal(result.passed, false);
  assert.equal(result.failures.filter((message) => message.includes("cart-empty-readable")).length, 6);
});

test("새 경계·상태 검사의 건너뛰기와 재시도 성공도 거절한다", () => {
  for (const select of [
    (report) => boundarySpecs(report)[0].tests[0],
    (report) => stateSpec(report).tests[0],
  ]) {
    for (const alter of [
      (entry) => { entry.results[0].status = "skipped"; },
      (entry) => { entry.results[0].retry = 1; },
      (entry) => { entry.results.unshift({ status: "failed", retry: 0, errors: [] }); },
    ]) {
      const report = completedReport();
      alter(select(report));
      assert.equal(assessMarketBrowserReport(report).passed, false);
    }
  }
});

test("손상된 견적·HTTP 오류 7개가 빠진 이전 8개 기준 보고서를 거절한다", () => {
  const report = completedReport();
  report.suites = report.suites.slice(0, 2);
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
  report.stats.expected = 37;
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

test("여섯 시각 프로필 각각의 필수 검사 누락을 거절한다", () => {
  for (const projectName of MARKET_BROWSER_PROJECTS) {
    const report = completedReport();
    visualSpec(report).tests = visualSpec(report).tests.filter((entry) => entry.projectName !== projectName);
    report.stats.expected = 35;
    const result = assessMarketBrowserReport(report);
    assert.equal(result.passed, false, projectName);
    assert.ok(result.failures.some((message) => message.startsWith(projectName + ":")));
  }
});

test("오류·결제 중지·빈 상태도 여섯 프로필의 실행을 각각 요구한다", () => {
  for (const projectName of MARKET_BROWSER_PROJECTS) {
    const report = completedReport();
    stateSpec(report).tests = stateSpec(report).tests.filter((entry) => entry.projectName !== projectName);
    report.stats.expected = 35;
    const result = assessMarketBrowserReport(report);
    assert.equal(result.passed, false, projectName);
    assert.ok(result.failures.some((message) => message.startsWith(projectName + ":")
      && message.includes(MARKET_BROWSER_STATE_SCENARIO)));
  }
});

test("상태 프로필 하나를 중복 실행해 같은 총수를 채워도 실패한다", () => {
  const report = completedReport();
  stateSpec(report).tests[5].projectName = "desktop-light";
  const result = assessMarketBrowserReport(report);
  assert.equal(result.passed, false);
  assert.ok(result.failures.some((message) => message.startsWith("mobile-contrast:")
    && message.includes(MARKET_BROWSER_STATE_SCENARIO)));
});

test("시각 프로필 누락과 중복은 총 테스트 수와 관계없이 실패한다", () => {
  const report = completedReport();
  visualSpec(report).tests[5].projectName = "desktop-light";
  const result = assessMarketBrowserReport(report);
  assert.equal(result.passed, false);
  assert.ok(result.failures.some((message) => message.startsWith("mobile-contrast:")));
});

test("36개 검사가 passed여도 시각 캡처 전에 조기 종료한 결과는 거절한다", () => {
  const report = completedReport();
  for (const spec of [visualSpec(report), stateSpec(report)]) {
    for (const entry of spec.tests) entry.results[0].attachments = [];
  }
  const result = assessMarketBrowserReport(report);
  assert.equal(result.testCount, 36);
  assert.equal(result.visualStateCount, 0);
  assert.equal(result.passed, false);
});

test("각 프로필·상태의 PNG 또는 facts 중 한쪽이라도 빠지면 실패한다", () => {
  for (const [select, states] of [[visualSpec, MARKET_BROWSER_VISUAL_STATES], [stateSpec, MARKET_BROWSER_CART_STATES]]) {
    for (let profile = 0; profile < MARKET_BROWSER_PROJECTS.length; profile += 1) {
      for (const label of states) {
        for (const name of [label, label + "-facts"]) {
          const report = completedReport();
          const entry = select(report).tests[profile].results[0];
          entry.attachments = entry.attachments.filter((attachment) => attachment.name !== name);
          const result = assessMarketBrowserReport(report);
          assert.equal(result.passed, false, MARKET_BROWSER_PROJECTS[profile] + ": " + name);
          assert.equal(result.visualStateCount, 41);
        }
      }
    }
  }
});

test("마지막 상세 화면을 남기지 않은 조기 종료를 거절한다", () => {
  const report = completedReport();
  const entry = visualSpec(report).tests[0].results[0];
  entry.attachments = entry.attachments.filter((attachment) => !attachment.name.startsWith("resource-detail"));
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

test("같은 이름의 PNG나 facts 첨부가 중복되면 실패한다", () => {
  for (const [select, states] of [[visualSpec, MARKET_BROWSER_VISUAL_STATES], [stateSpec, MARKET_BROWSER_CART_STATES]]) {
    for (const label of states) {
      for (const name of [label, label + "-facts"]) {
        const report = completedReport();
        const attachments = select(report).tests[0].results[0].attachments;
        attachments.push(structuredClone(attachments.find((entry) => entry.name === name)));
        const result = assessMarketBrowserReport(report);
        assert.equal(result.passed, false);
        assert.ok(result.failures.some((message) => message.includes(label) && message.includes("중복")));
      }
    }
  }
});

test("이름이 맞더라도 PNG·facts의 contentType이 다르면 실패한다", () => {
  for (const [name, contentType] of [["cart", "image/jpeg"], ["cart-facts", "text/plain"]]) {
    const report = completedReport();
    visualSpec(report).tests[0].results[0].attachments.find((entry) => entry.name === name).contentType = contentType;
    assert.equal(assessMarketBrowserReport(report).passed, false);
  }
});

test("PNG 파일 경로가 없거나 다른 형식의 경로면 실패한다", () => {
  for (const path of [undefined, "", " ", "/evidence/cart.txt"]) {
    const report = completedReport();
    visualSpec(report).tests[0].results[0].attachments[0].path = path;
    assert.equal(assessMarketBrowserReport(report).passed, false);
  }
});

test("facts가 없거나 손상된 base64·JSON·빈 측정값이면 실패한다", () => {
  const invalidBodies = [undefined, "", "not-base64!", ...["{", "[]", "null", "{}"].map((text) => Buffer.from(text).toString("base64"))];
  for (const body of invalidBodies) {
    const report = completedReport();
    visualSpec(report).tests[0].results[0].attachments[1].body = body;
    assert.equal(assessMarketBrowserReport(report).passed, false);
  }
});

test("다른 테마나 뷰포트의 facts를 가져와도 해당 프로필의 증거로 승인하지 않는다", () => {
  for (const data of [{ theme: "dark", viewport: { width: 1440, height: 900 } },
    { theme: "light", viewport: { width: 375, height: 812 } }]) {
    const report = completedReport();
    visualSpec(report).tests[0].results[0].attachments[1].body = Buffer.from(JSON.stringify(data)).toString("base64");
    assert.equal(assessMarketBrowserReport(report).passed, false);
  }
});

test("필수 증거 외의 진단·trace 첨부는 허용한다", () => {
  const report = completedReport();
  visualSpec(report).tests[0].results[0].attachments.push(
    { name: "market-browser-diagnostics", contentType: "application/json", body: "e30=" },
    { name: "trace", contentType: "application/zip", path: "/evidence/trace.zip" },
  );
  assert.equal(assessMarketBrowserReport(report).passed, true);
});

test("기능 파일을 실행하지 않은 화면 검사만으로 완료 처리하지 않는다", () => {
  const report = completedReport();
  report.suites = [report.suites[0], report.suites[3]];
  report.stats.expected = 12;
  assert.equal(assessMarketBrowserReport(report).passed, false);
});

for (const [name, alter] of [
  ["다른 시각 시나리오", (report) => { visualSpec(report).title = "빈 화면만 열기"; }],
  ["다른 기능 시나리오", (report) => { functionalSpecs(report)[0].title = "장바구니 제목만 확인"; }],
  ["다른 경계 시나리오", (report) => { boundarySpecs(report)[0].title = "기존 가격을 다시 표시"; }],
  ["다른 상태 시나리오", (report) => { stateSpec(report).title = "정상 상태만 표시"; }],
  ["이름 접미사만 같은 파일", (report) => { report.suites[1].file = "copied-market-cart.spec.ts"; }],
  ["다른 폴더의 같은 파일명", (report) => { report.suites[1].file = "unrelated/market-cart.spec.ts"; }],
  ["기능을 다른 정상 프로필로 이동", (report) => { functionalSpecs(report)[0].tests[0].projectName = "mobile-light"; }],
  ["경계를 다른 정상 프로필로 이동", (report) => { boundarySpecs(report)[0].tests[0].projectName = "mobile-light"; }],
  ["경계를 원래 기능 파일로 이동", (report) => { report.suites[2].file = "market-cart.spec.ts"; }],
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
  for (const stats of [undefined, { expected: 35, skipped: 0, unexpected: 0, flaky: 0 },
    { expected: 36, skipped: 1, unexpected: 0, flaky: 0 },
    { expected: 36, skipped: 0, unexpected: 1, flaky: 0 },
    { expected: 36, skipped: 0, unexpected: 0, flaky: 1 }]) {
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
