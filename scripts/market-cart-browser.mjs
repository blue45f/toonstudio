#!/usr/bin/env node
/** 실제 마켓 검사의 실행 증거와 완주 여부를 기록한다. 인증·서버·결제는 명시적 fixture다. */
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MARKET_BROWSER_PROJECTS = [
  "desktop-light", "desktop-dark", "desktop-contrast",
  "mobile-light", "mobile-dark", "mobile-contrast",
];

export const MARKET_BROWSER_FUNCTIONAL_SCENARIOS = Object.freeze([
  "실제 상세 담기와 내비 수량·제거·새로고침이 연결된다",
  "게스트·두 계정의 장바구니가 전환 즉시 분리되고 자동 합쳐지지 않는다",
  "이전 계정의 늦은 견적은 현재 계정의 행과 진행 버튼을 덮어쓰지 않는다",
  "담은 릴리스의 현재 공개 head와 최신 견적만 개별 결제로 연결한다",
  "손상된 견적(음수 금액)을 차단하고 항목을 보존한 채 재시도한다",
  "손상된 견적(다른 통화)을 차단하고 항목을 보존한 채 재시도한다",
  "손상된 견적(다른 상품)을 차단하고 항목을 보존한 채 재시도한다",
  "손상된 견적(다른 릴리스)을 차단하고 항목을 보존한 채 재시도한다",
  "손상된 견적(잘못된 결제 필요 여부)을 차단하고 항목을 보존한 채 재시도한다",
  "상세 HTTP 404에서도 담은 ID를 보존하고 복구 후 진행한다",
  "상세 HTTP 503에서도 담은 ID를 보존하고 복구 후 진행한다",
  "장바구니는 12개씩 조회하고 계정 복귀 시 조회 범위를 초기화한다",
  "두 실제 탭의 storage 이벤트로 담기와 제거가 동기화된다",
  "브라우저 저장 실패를 성공으로 표시하지 않고 기존 항목을 보존한다",
  "도움 반응 정렬은 URL·API·카드 순서에 반영되고 이전 커서를 버린다",
]);
export const MARKET_BROWSER_BOUNDARY_SCENARIOS = Object.freeze([
  "장바구니에서 견적 화면으로 이동할 때 변경된 유료 가격을 다시 조회한다",
  "장바구니에서 견적 화면으로 이동할 때 무료 전환을 다시 조회한다",
  "장바구니에서 견적 화면으로 이동할 때 계정의 기존 이용 권한을 다시 조회한다",
  "같은 상품의 견적 화면에서 계정을 바꾸면 가격과 구매 동의를 즉시 초기화한다",
  "같은 상품에서 이전 계정의 지연 견적은 새 계정의 견적을 덮어쓰지 않는다",
  "모바일 결제 화면에서 다른 상품의 견적을 차단하고 키보드로 새 가격을 다시 조회한다",
  "견적 HTTP 503 뒤 재시도하면 변경된 가격을 새로 읽고 거래를 시작하지 않는다",
  "저장소 읽기 거절 중에는 원본 ID를 지키고 권한 복구 후 다시 읽는다",
  "잘못된 저장 항목은 화면에서 격리하고 다음 담기에는 ID만 저장한다",
]);
export const MARKET_BROWSER_VISUAL_SCENARIO = "원본 마켓의 장바구니·정렬·상세 화면과 키보드 동작을 확인한다";
export const MARKET_BROWSER_VISUAL_STATES = Object.freeze(["cart", "helpful-catalog", "resource-detail"]);
export const MARKET_BROWSER_STATE_SCENARIO = "장바구니 오류·재시도·결제 중지·빈 상태의 접근성을 확인한다";
export const MARKET_BROWSER_CART_STATES = Object.freeze(["cart-quote-error", "cart-checkout-disabled", "cart-empty", "cart-empty-readable"]);

const FUNCTIONAL_FILE = "market-cart.spec.ts";
const BOUNDARY_FILE = "market-cart-boundaries.spec.ts";
const VISUAL_FILE = "market-cart.visual.spec.ts";
const STATES_FILE = "market-cart.states.spec.ts";
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function assessVisualAttachments(projectName, result, states, failures) {
  if (!isRecord(result) || !Array.isArray(result.attachments)) {
    failures.push(`${projectName}: 화면 증거 attachment 배열이 없습니다.`);
    return 0;
  }
  const [device, theme] = projectName.split("-");
  const viewport = device === "desktop" ? { width: 1440, height: 900 } : { width: 375, height: 812 };
  let stateCount = 0;
  for (const label of states) {
    const images = result.attachments.filter((entry) => isRecord(entry) && entry.name === label);
    const facts = result.attachments.filter((entry) => isRecord(entry) && entry.name === label + "-facts");
    if (images.length !== 1 || facts.length !== 1) {
      failures.push(`${projectName}: ${label} 화면의 PNG·facts 한 쌍이 누락되거나 중복됐습니다.`);
      continue;
    }
    const image = images[0];
    if (image.contentType !== "image/png" || typeof image.path !== "string"
      || !image.path.trim() || !image.path.endsWith(".png")) {
      failures.push(`${projectName}: ${label} 화면의 PNG 첨부 형식이나 파일 경로가 잘못됐습니다.`);
      continue;
    }
    try {
      const attachment = facts[0];
      if (attachment.contentType !== "application/json" || typeof attachment.body !== "string" || !attachment.body) {
        throw new Error("본문 JSON이 없습니다.");
      }
      // JSONReporter가 inline Buffer를 base64로 직렬화한다. 잘못된 base64를 조용히 복구하지 않는다.
      const bytes = Buffer.from(attachment.body, "base64");
      if (bytes.toString("base64") !== attachment.body) throw new Error("base64 형식이 잘못됐습니다.");
      const data = JSON.parse(bytes.toString("utf8"));
      if (!isRecord(data) || data.theme !== theme || !isRecord(data.viewport)
        || data.viewport.width !== viewport.width || data.viewport.height !== viewport.height) {
        throw new Error("검사 프로필의 테마·뷰포트와 다릅니다.");
      }
      stateCount += 1;
    } catch (error) {
      failures.push(`${projectName}: ${label} facts 증거가 손상됐습니다(${error instanceof Error ? error.message : String(error)}).`);
    }
  }
  return stateCount;
}

/** 필수 시나리오가 각각 한 번씩 첫 실행에 성공한 완전한 보고서만 승인한다. */
export function assessMarketBrowserReport(report) {
  const failures = [];
  const tests = [];
  const input = isRecord(report) ? report : {};
  const array = (value, label, optional = false) => {
    if (optional && value === undefined) return [];
    if (Array.isArray(value)) return value;
    failures.push(`보고서의 ${label} 배열이 없거나 손상되었습니다.`);
    return [];
  };
  const visit = (suite, inheritedFile = "") => {
    if (!isRecord(suite)) { failures.push("브라우저 검사 suite가 손상되었습니다."); return; }
    const suiteFile = suite.file ?? inheritedFile;
    for (const spec of array(suite.specs, "specs", true)) {
      if (!isRecord(spec)) { failures.push("브라우저 검사 spec이 손상되었습니다."); continue; }
      const entries = array(spec.tests, "spec.tests");
      if (entries.length === 0) failures.push(`${spec.title}: 실행 결과가 없는 검사입니다.`);
      const file = spec.file ?? suiteFile;
      // Playwright는 testDir 상대 경로를 기록한다. 저장소 상대 표기만 추가로 허용한다.
      const normalizedFile = typeof file === "string" && file.startsWith("e2e/") ? file.slice(4) : file;
      for (const entry of entries) {
        if (!isRecord(entry)) { failures.push(`${spec.title}: 검사 결과가 손상되었습니다.`); continue; }
        tests.push({ ...entry, file: normalizedFile, title: spec.title, specPassed: spec.ok === true });
      }
    }
    for (const child of array(suite.suites, "하위 suites", true)) visit(child, suiteFile);
  };
  for (const suite of array(input.suites, "suites")) visit(suite);
  if (tests.length === 0) failures.push("실행된 브라우저 검사가 없습니다.");
  if (array(input.errors, "errors").length > 0) failures.push("Playwright 시작 또는 실행 오류가 있습니다.");
  const required = [
    ...MARKET_BROWSER_FUNCTIONAL_SCENARIOS.map((title) => ["desktop-light", FUNCTIONAL_FILE, title]),
    ...MARKET_BROWSER_BOUNDARY_SCENARIOS.map((title) => ["desktop-light", BOUNDARY_FILE, title]),
    ...MARKET_BROWSER_PROJECTS.map((name) => [name, VISUAL_FILE, MARKET_BROWSER_VISUAL_SCENARIO]),
    ...MARKET_BROWSER_PROJECTS.map((name) => [name, STATES_FILE, MARKET_BROWSER_STATE_SCENARIO]),
  ];
  const counts = new Map(required.map((identity) => [JSON.stringify(identity), 0]));
  let visualStateCount = 0;
  for (const test of tests) {
    const identity = JSON.stringify([test.projectName, test.file, test.title]);
    if (counts.has(identity)) counts.set(identity, counts.get(identity) + 1);
    else failures.push(`${test.projectName}: 허용하지 않은 파일·시나리오 조합입니다(${test.file}, ${test.title}).`);
    const result = Array.isArray(test.results) && test.results.length === 1 ? test.results[0] : null;
    if (!test.specPassed || test.expectedStatus !== "passed" || test.status !== "expected"
      || !isRecord(result) || result.status !== "passed" || result.retry !== 0
      || !Array.isArray(result.errors) || result.errors.length > 0 || result.error != null) {
      failures.push(`${test.projectName}: ${test.title} 검사 미통과 또는 재시도·건너뛰기`);
    }
    if (test.file === VISUAL_FILE && test.title === MARKET_BROWSER_VISUAL_SCENARIO
      && MARKET_BROWSER_PROJECTS.includes(test.projectName)) {
      visualStateCount += assessVisualAttachments(test.projectName, result, MARKET_BROWSER_VISUAL_STATES, failures);
    }
    if (test.file === STATES_FILE && test.title === MARKET_BROWSER_STATE_SCENARIO
      && MARKET_BROWSER_PROJECTS.includes(test.projectName)) {
      visualStateCount += assessVisualAttachments(test.projectName, result, MARKET_BROWSER_CART_STATES, failures);
    }
  }
  for (const identity of required) {
    const count = counts.get(JSON.stringify(identity));
    if (count !== 1) failures.push(`${identity[0]}: ${identity[2]} 필수 검사가 누락되거나 중복됐습니다(실제 ${count}개).`);
  }
  if (!isRecord(input.stats) || input.stats.expected !== tests.length || input.stats.skipped !== 0
    || input.stats.unexpected !== 0 || input.stats.flaky !== 0) {
    failures.push("보고서의 완료 집계가 실제 통과 결과와 일치하지 않습니다.");
  }
  const functional = tests.filter((test) => test.projectName === "desktop-light"
    && (test.file === FUNCTIONAL_FILE || test.file === BOUNDARY_FILE));
  return { passed: failures.length === 0, testCount: tests.length, functionalCount: functional.length, visualStateCount,
    projects: MARKET_BROWSER_PROJECTS.map((name) => ({ name, tests: tests.filter((test) => test.projectName === name).length })), failures };
}

function git(root, args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).trim();
}

export async function runMarketBrowser({ root, output, env = process.env } = {}) {
  root ??= resolve(dirname(fileURLToPath(import.meta.url)), "..");
  output ??= resolve(env.MARKET_BROWSER_OUTPUT || join(root, "artifacts/market-cart-browser"));
  await mkdir(output, { recursive: true });
  const runDirectory = await mkdtemp(join(output, "run-"));
  const reportPath = join(output, "report.json");
  const report = { status: "running", startedAt: new Date().toISOString(), mode: "actual-vite-app-with-explicit-api-fixtures",
    scope: "실제 Chromium·원본 마켓 경로·브라우저 저장. 인증/카탈로그/견적은 fixture이며 운영 DB·실결제·운영 배포 검사가 아닙니다.",
    expectedProjects: MARKET_BROWSER_PROJECTS, runDirectory, errors: [] };
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  try {
    report.checkoutSha = git(root, ["rev-parse", "HEAD"]);
    report.sourceSha = env.MARKET_BROWSER_SOURCE_SHA || report.checkoutSha;
    report.treeSha = git(root, ["rev-parse", "HEAD^{tree}"]);
    const dirty = git(root, ["status", "--porcelain", "--untracked-files=normal"]);
    report.workingTreeDirty = dirty.length > 0;
    // 파일명·Git 상태만 식별한다. 미커밋 소스 내용이나 실제 검사 tree의 해시가 아니다.
    report.workingTreeStatusHashScope = "paths-and-status-only";
    report.workingTreeStatusSha256 = createHash("sha256").update(dirty).digest("hex");
    report.nodeVersion = process.version;
    report.browserExecutableOverride = Boolean(env.PLAYWRIGHT_EXECUTABLE_PATH);
    if (!/^[a-f\d]{40}$/u.test(report.sourceSha)) throw new Error("검증 대상 source SHA는 40자리 Git SHA여야 합니다.");
    await writeFile(reportPath, JSON.stringify(report, null, 2));
    const require = createRequire(join(root, "package.json"));
    const cli = require.resolve("@playwright/test/cli");
    report.exitCode = await new Promise((done, reject) => {
      const child = spawn(process.execPath, [cli, "test", "--config", "config/playwright/playwright.market-cart.config.ts"], {
        cwd: root, stdio: "inherit", env: { ...env, MARKET_BROWSER_OUTPUT: runDirectory, NEST_API_URL: "http://127.0.0.1:4001" },
      });
      child.once("error", reject);
      child.once("exit", (code, signal) => signal ? reject(new Error(`브라우저 검사가 ${signal} 신호로 종료됐습니다.`)) : done(code ?? 1));
    });
    const playwright = JSON.parse(await readFile(join(runDirectory, "playwright.json"), "utf8"));
    report.assessment = assessMarketBrowserReport(playwright);
    report.status = report.exitCode === 0 && report.assessment.passed ? "passed" : "failed";
    if (report.status !== "passed") report.errors.push(...report.assessment.failures);
  } catch (error) {
    report.status = "failed";
    report.errors.push(error instanceof Error ? error.message : String(error));
  } finally {
    report.finishedAt = new Date().toISOString();
    await writeFile(reportPath, JSON.stringify(report, null, 2));
  }
  console.log(`[market-browser] ${report.status}: ${reportPath}`);
  if (report.status !== "passed") console.error("실패 근거를 report.json과 trace에서 확인하세요. Chromium이 없으면 pnpm exec playwright install --with-deps chromium --only-shell을 실행하세요.");
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await runMarketBrowser();
  process.exitCode = result.status === "passed" ? 0 : 1;
}
