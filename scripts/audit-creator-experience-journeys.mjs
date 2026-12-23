#!/usr/bin/env node
/** 격리된 게스트 원고에서 실제 UI만 조작한다. 서버·인증·GPU 성공을 합성하지 않는다. */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { measureExperienceClarity } from "./lib/experience-clarity-metrics.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/creator-experience-journeys"));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["http:", "https:"].includes(base.protocol) || !["localhost", "127.0.0.1"].includes(base.hostname) || base.username || base.password) {
  throw new Error("이 검증은 자격증명이 없는 로컬 서버 URL에서만 실행합니다. AUDIT_BASE_URL을 확인하세요.");
}
const gpu = process.env.AUDIT_GPU || "disabled";
const theme = process.env.AUDIT_THEME || "light";
if (!["disabled", "enabled"].includes(gpu) || !["light", "dark", "contrast"].includes(theme)) throw new Error("AUDIT_GPU 또는 AUDIT_THEME 값이 올바르지 않습니다.");
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }];
const conditions = { auth: "isolated-guest", api: "guest-session-and-503-read-fixtures", external: "blocked", mutations: "blocked", gpu, theme, locale: "ko-KR", concurrency: "one-browser-one-active-page", authority: "native-UI-only; no product-store/handler injection" };
const layerRoute = "/studio/generate";
const scenarioRoute = "/studio/motion-webtoon#scenario-node-studio";
const defaultGpuRoutes = ["/character-lab", "/research/character-3d", "/studio/character", "/studio/character-lab", "/studio/remix/visual-audit/character", "/studio/work/visual-audit/character"];
const supportedGpuRoutes = [...defaultGpuRoutes, "/studio/canvas/poser", "/studio/remix/visual-audit/poser", "/studio/work/visual-audit/poser"];
const gpuRoutes = process.env.AUDIT_GPU_ROUTES?.split(",").map((route) => route.trim()) ?? defaultGpuRoutes;
if (!gpuRoutes.length || new Set(gpuRoutes).size !== gpuRoutes.length || gpuRoutes.some((route) => !supportedGpuRoutes.includes(route))) throw new Error("AUDIT_GPU_ROUTES는 정본 캐릭터·포즈 진입 경로를 중복 없이 지정하세요.");
const definitions = [
  ["E01", "작화/미디어 목적 선택과 입력 보존", layerRoute],
  ["E02", "기존 생성 URL과 서버 준비 경계", `${layerRoute}?mode=image-to-3d&aspect=portrait`],
  ["E03", "브러시 정밀 설정과 도구 전환", layerRoute],
  ["E04", "실제 획·썸네일·실행 취소", layerRoute],
  ["E05", "레이어 선택과 문맥별 설정", layerRoute],
  ["E06", "실제 PNG 파일 출력", layerRoute],
  ["E07", "영역 AI 접근과 게스트 경계", layerRoute],
  ["E08", "캐릭터 시트 초안 보존", layerRoute],
  ["E09", "모듈/장면 전환과 대본 보존", scenarioRoute],
  ["E10", "장면 개요와 단일 씬 수정", scenarioRoute],
  ["E11", "원고 JSON 다운로드·복원·사본", scenarioRoute],
  ["E12", "콘티 가이드와 영상 테이크 계획", scenarioRoute],
  ["E13", "실제 모션 타임라인 전달", scenarioRoute],
  ["E14", "3D 공정 검사와 실행 분리", "/studio/bg3d"],
  ["E15", "접힌 3D 공정의 차단 상태", "/studio/bg3d"],
  ["E16", "게시 대상과 실제 검사 상태", "/create"],
  ["E17", "AI 고지 보존과 JSON 보고서", "/create"],
  ["E18", "프로젝트 보기와 실제 집계", "/production/projects/sample-project/overview"],
  ["E19", "기존 시작 안내의 현재 화면 접근 경계", "/create"],
  ["E20", `3D ${gpuRoutes.length}진입 GPU 실패 복구`, gpuRoutes[0]],
].map(([id, title, route]) => ({ id, title, route }));
const requested = process.env.AUDIT_CASES?.split(",").filter(Boolean);
if (requested?.some((id) => !definitions.some((entry) => entry.id === id))) throw new Error("AUDIT_CASES에 정의하지 않은 ID가 있습니다. E01~E20을 확인하세요.");
const cases = requested ? definitions.filter((entry) => requested.includes(entry.id)) : definitions;
await mkdir(path.join(output, "screenshots"), { recursive: true });
await mkdir(path.join(output, "downloads"), { recursive: true });
await writeFile(path.join(output, "plan.json"), JSON.stringify({ sourceEvidence, driverSha256, conditions, profiles, cases, gpuRoutes, status: "prepared-not-executed" }, null, 2));
if (process.argv.includes("--plan")) { console.log(JSON.stringify({ output, cases: cases.length, status: "prepared-not-executed" })); process.exit(0); }
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
class Blocked extends Error {}
const results = [];
let activeResult;
let page;
let sequence = 0;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const summary = (scope, name) => scope.locator("summary").filter({ hasText: name }).first();
async function settled(allowNavigation = false) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      return;
    } catch (error) {
      if (!allowNavigation || attempt >= 3 || !/Execution context was destroyed|Cannot find context with specified id/u.test(error.message)) throw error;
      // Alias redirects may replace the document after DOMContentLoaded. Preserve each
      // setup interruption; never retry an actual UI action or discard a page error.
      (activeResult.navigationSettling ??= []).push({ attempt: attempt + 1, url: page.url(), reason: error.message.slice(0, 300) });
      await page.waitForLoadState("domcontentloaded", { timeout: 15000 });
    }
  }
}
async function action(kind, target, perform) {
  const entry = { kind, target, status: "started", urlBefore: page.url() };
  activeResult.actions.push(entry);
  try { const value = await perform(); await settled(kind.startsWith("navigation-")); entry.status = "done"; entry.urlAfter = page.url(); return value; }
  catch (error) { entry.status = "failed"; entry.error = String(error.message || error).slice(0, 900); throw error; }
}
function check(condition, description, observed = null) {
  activeResult.checks.push({ description, passed: Boolean(condition), observed });
  if (!condition) throw new Error(description);
}
async function expectedValue(read, expected, description) {
  const deadline = Date.now() + 15000;
  let observed;
  do {
    observed = await read();
    if (observed === expected) break;
    await page.waitForTimeout(50);
  } while (Date.now() < deadline);
  check(observed === expected, description, { observed, expected });
}
async function visible(locator, description, timeout = 15000) {
  try { await locator.waitFor({ state: "visible", timeout }); }
  catch (error) {
    const blocker = page.locator("[data-route-blocked], [data-studio-quick-start-blocked]").filter({ visible: true }).first();
    if (await blocker.count()) throw new Blocked(`${description}: ${await blocker.innerText()}`, { cause: error });
    throw new Error(`${description}: ${error.message.slice(0, 350)}`, { cause: error });
  }
}
const click = (locator, label) => action("click", label, () => locator.click());
const fill = (locator, text, label) => action("fill", label, () => locator.fill(text));
const select = (locator, value, label) => action("select", label, () => locator.selectOption(value));
const press = (locator, key, label) => action("key", `${label}: ${key}`, () => locator.press(key));
async function go(route) {
  await action("navigation-setup", route, () => page.goto(new URL(route, base).href, { waitUntil: "domcontentloaded", timeout: 45000 }));
}
async function details(scope, name, open) {
  const trigger = summary(scope, name);
  await visible(trigger, `${name} summary`);
  const current = await trigger.evaluate((element) => element.parentElement.open);
  if (current !== open) await click(trigger, `${name} ${open ? "열기" : "접기"}`);
  check(await trigger.evaluate((element) => element.parentElement.open) === open, `${name} 접힘 상태`);
  return trigger;
}
async function range(locator, label) {
  await visible(locator, label);
  await press(locator, "Home", label);
  await press(locator, "ArrowRight", label);
  return locator.inputValue();
}
async function snapshot(name, scope) {
  if (scope) await scope.scrollIntoViewIfNeeded();
  await settled();
  const stem = `${activeResult.id}-${activeResult.viewport}-${String(++sequence).padStart(3, "0")}-${name}`;
  const metrics = await page.evaluate(measureExperienceClarity);
  const focus = await page.evaluate(() => ({ tag: document.activeElement?.tagName, id: document.activeElement?.id, label: document.activeElement?.getAttribute("aria-label"), text: document.activeElement?.textContent?.slice(0, 120) }));
  const targets = scope ? await scope.locator("button,summary,input,select,textarea").evaluateAll((elements) => elements.flatMap((element) => {
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom <= 0 || rect.top >= innerHeight || element.closest("[hidden]")) return [];
    const owner = element.matches("input[type='checkbox'],input[type='radio']") ? element.closest("label") || element : element;
    const target = owner.getBoundingClientRect();
    return [{ tag: element.tagName, name: element.getAttribute("aria-label") || element.textContent?.slice(0, 90), width: target.width, height: target.height, below44: target.width < 43.9 || target.height < 43.9 }];
  })) : [];
  const shot = `screenshots/${stem}.png`;
  await page.screenshot({ path: path.join(output, shot), animations: "disabled", timeout: 20000 });
  activeResult.snapshots.push({ name, screenshot: shot, url: page.url(), metrics, focus, targets });
}
async function layered() {
  await go(layerRoute);
  const scope = page.locator("[data-layered-stage-workbench]");
  await visible(scope, "레이어 작화");
  await visible(button(scope, "새 레이어"), "새 레이어");
  try {
    await page.waitForFunction(() => [...document.querySelectorAll("[data-layered-stage-workbench] button")]
      .some((element) => element.getAttribute("aria-label") === "새 레이어" && !element.disabled), undefined, { timeout: 15000 });
  } catch (error) {
    throw new Blocked(`레이어 편집 준비를 기다린 뒤에도 잠겨 있습니다: ${await scope.getByRole("status", { name: "원고 저장 상태" }).innerText()}`, { cause: error });
  }
  return scope;
}
// 만들기 방식은 머리의 이름표로 고른다. 이름표가 지금 방식을 알리고, 같은 이름의 영역이 열린다.
const workspaceSwitch = () => page.getByRole("button", { name: /, 만들기 방식$/u });
const workspacePanel = (name) => page.locator(`[data-ai-hub="generate"] [role="region"][aria-label="${name}"][id$="-panel"]`);
async function chooseWorkspace(name) {
  await click(workspaceSwitch(), `만들기 방식 열기 (${name})`);
  await click(menuItem(name), name);
  await expectedValue(() => workspaceSwitch().innerText(), name, `${name} 이름표`);
  await visible(workspacePanel(name), `${name} 영역`);
}
const menuItem = (name) => page.locator(".more-menu__item").filter({ hasText: new RegExp(`^${name}$`, "u") });
async function chooseMenu(trigger, name) {
  await click(trigger, `${name} 메뉴 열기`);
  await click(menuItem(name), name);
}
async function scenario() {
  await go(scenarioRoute);
  const scope = page.locator("#scenario-node-studio");
  await visible(scope, "시나리오 작업실", 30000);
  const toggle = scope.getByTestId("scenario-workbench-toggle");
  if (await toggle.getAttribute("aria-expanded") === "false") await click(toggle, "시나리오 작업실 펼치기");
  await visible(scope.getByTestId("scenario-tab-project"), "이야기 모듈");
  return scope;
}
async function freshEditor() {
  await go("/create");
  const start = page.getByRole("main").getByRole("button", { name: "그리기", exact: true });
  await visible(start, "실제 새 원고 시작", 30000);
  await click(start, "그리기");
  try { await page.waitForURL((url) => /\/studio\/(p\/[^/]+\/d\/[^/]+|work\/[^/]+\/canvas)/u.test(url.pathname), { timeout: 30000 }); }
  catch (error) { throw new Blocked(`실제 원고 생성/이동이 완료되지 않았습니다: ${error.message.slice(0, 250)}`, { cause: error }); }
  await visible(page.locator("[data-studio-editor='true']").first(), "새 원고 편집기", 30000);
  activeResult.createdEditorUrl = page.url();
}
async function runCommand(name) {
  const viewport = page.locator("[data-studio-canvas-viewport]").filter({ visible: true }).first();
  await visible(viewport, "명령을 받을 실제 캔버스", 30000);
  await action("readiness", "실제 기능 검색 호스트 준비", () => page.waitForFunction(async () => {
    const { hasStudioCommandSearchHost } = await import("/src/domains/creator/studio-help-center-channel.ts");
    return hasStudioCommandSearchHost();
  }, undefined, { timeout: 30000 }));
  await action("focus", "제목 입력에서 실제 캔버스로 초점 이동", () => viewport.focus());
  check(await viewport.evaluate((element) => document.activeElement === element), "F1 전 캔버스 초점 확인");
  await action("key", "F1 기능 검색", () => page.keyboard.press("F1"));
  const input = page.getByRole("combobox", { name: "기능·설정 찾기", exact: true });
  await visible(input, "편집기 기능 검색");
  await click(page.locator("button[data-scope='command']"), "실제 명령 범위");
  await fill(input, name, `${name} 명령 검색`);
  const item = page.getByRole("option").filter({ has: page.getByText(name, { exact: true }) });
  await visible(item, `${name} 명령`);
  if (await item.getAttribute("aria-disabled") === "true" || await item.getAttribute("data-action") !== "execute") throw new Blocked(await item.innerText());
  await click(item, `${name} 명령 실행`);
}
async function publish() {
  await freshEditor();
  const menu = page.locator("[data-studio-main-menu-trigger='file']").filter({ visible: true }).first();
  if (!await menu.isVisible()) {
    const compactMenu = page.locator("[data-studio-clarity-menu-trigger]").filter({ visible: true }).first();
    const more = page.locator("[data-studio-mobile-editing-dock='true'] #studio-drawing-clarity-mobile-more-slot summary[data-studio-clarity-more-trigger='true'][aria-controls='studio-drawing-clarity-mobile-menu']");
    await visible(page.locator("[data-studio-clarity-menu-trigger], [data-studio-clarity-more-trigger]").filter({ visible: true }).first(), "현재 화면의 정식 메뉴 진입", 30000);
    if (await compactMenu.isVisible()) await click(compactMenu, "전체 메뉴 열기");
    else {
      // 초기 header의 임시 summary가 실제 하단 dock으로 이동한 뒤 조작한다.
      await visible(more, "하단 원고 도구의 실제 포털 진입 준비", 30000);
      await click(more, "모바일 원고 도구 열기");
      await visible(page.locator("dialog#studio-drawing-clarity-mobile-menu[open][data-studio-drawing-task='tools']"), "실제 원고 도구 대화상자");
      await click(page.locator("details.studio-drawing-all-tools:not([open]) > summary"), "모든 원고 도구 펼치기");
      await click(page.locator("[data-drawing-task-category='workspace']"), "화면과 도움말 분류");
      await click(page.locator("[data-studio-clarity-action='windows']"), "프로젝트·창 도구");
      await visible(page.locator("[data-studio-drawing-project-tools='true']"), "실제 프로젝트 메뉴");
    }
  }
  await visible(menu, "파일 메뉴");
  await click(menu, "파일 메뉴 열기");
  const preflight = page.locator("[data-studio-menu-item-id='publish-preflight']").filter({ visible: true }).first();
  await visible(preflight, "파일 메뉴의 게시 사전검사");
  await click(preflight, "게시 사전검사 메뉴 실행");
  await visible(page.getByTestId("publish-preflight-summary-banner"), "게시 실제 판정");
}
async function download(locator, label, suffix) {
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), click(locator, label)]);
  const name = path.basename(file.suggestedFilename()).replace(/[^\p{L}\p{N}._-]/gu, "_");
  const filename = path.join(output, "downloads", `${activeResult.id}-${activeResult.viewport}-${suffix}-${name}`);
  await file.saveAs(filename);
  const bytes = await readFile(filename);
  activeResult.downloads.push({ filename: path.relative(output, filename), bytes: bytes.length, sha256: digest(bytes) });
  check(bytes.length > 0, `${label}: 실제 파일이 비어 있지 않음`);
  return { filename, bytes, name };
}
async function open3d() {
  await go("/studio/bg3d");
  if (gpu !== "enabled") throw new Blocked("GPU-disabled 관측에서는 실제 3D 공정 실행 전제를 충족하지 않습니다. AUDIT_GPU=enabled에서 별도 검증하세요.");
  const open = page.getByTestId("bg3d-prosuite-quick-open");
  const more = page.getByTestId("bg3d-viewport-more-tools-btn");
  const dialog = page.getByTestId("studio-bg3d-dialog");
  const badge = dialog.locator('[data-testid="studio-bg3d-active-engine-badge"][data-readiness="ready"]');
  const useWebgl = dialog.getByRole("button", { name: "WebGL2로 계속", exact: true }).filter({ visible: true }).first();
  // WebGPU가 없는 브라우저는 WebGL2로 계속할지 먼저 묻는다. 준비가 끝나거나 그 물음이 보일 때까지 기다린다.
  await page.waitForFunction(() => {
    const root = document.querySelector('[data-testid="studio-bg3d-dialog"]');
    return Boolean(root?.querySelector('[data-readiness="ready"]'))
      || [...(root?.querySelectorAll("button") ?? [])].some((element) => element.textContent?.trim() === "WebGL2로 계속" && element.checkVisibility());
  }, undefined, { timeout: 120000 });
  if (!await badge.count()) await click(useWebgl, "WebGL2로 계속");
  await badge.waitFor({ state: "attached", timeout: 120000 });
  // 도구 줄은 정밀 편집에만 있다.
  await click(dialog.getByRole("group", { name: "3D 편집 모드", exact: true }).getByRole("button", { name: /^정밀(?: 편집)?/u }), "정밀 편집");
  await dialog.and(page.locator('[data-studio-bg3d-experience="pro"]')).waitFor({ state: "visible", timeout: 30000 });
  const expand = dialog.getByTestId("unified-stage-open-full-pro-tabs");
  await visible(more.or(open).or(expand).filter({ visible: true }).first(), "3D 편집기 도구 줄", 60000);
  if (await more.isVisible() || await open.isVisible()) {
    if (!await open.isVisible()) await click(more, "3D 추가 도구");
    await visible(open, "웹툰 프로 툴 열기", 30000);
    await click(open, "웹툰 프로 툴 열기");
  } else {
    // 휴대폰에서는 화면 위 도구 줄 대신 속성의 세부 도구에서 같은 묶음을 연다.
    await click(dialog.getByTestId("unified-inspector-stage-shot"), "카메라 컷 단계");
    await click(expand, "세부 도구 열기");
    await click(dialog.locator("#bg3d-view-tab-prosuite"), "웹툰 프로 툴 열기");
  }
  await click(page.getByRole("tab", { name: "컷 디렉터", exact: true }), "컷 디렉터");
  const scope = page.getByTestId("studio-bg3d-production-workflow-director");
  await visible(scope, "실제 3D 제작 공정");
  return scope;
}

const handlers = {
  async E01() {
    await layered();
    check(await workspaceSwitch().innerText() === "레이어 작화", "레이어 기본 선택");
    await snapshot("layers", page.locator("[data-layered-stage-workbench]"));
    await chooseWorkspace("이미지로 만들기");
    const input = page.getByRole("textbox", { name: "연출·표현 설명", exact: true });
    await fill(input, "QA 보존할 연출 설명", "연출 설명");
    const workspaceState = () => page.evaluate(() => ({ url: location.href, focusId: document.activeElement?.id, focusLabel: document.activeElement?.getAttribute("aria-label"), panels: [...document.querySelectorAll("[data-ai-hub='generate'] [role='region'][id$='-panel']")].map((element) => ({ id: element.id, label: element.getAttribute("aria-label"), visible: !element.hidden })), fields: [...document.querySelectorAll("textarea")].map((element) => ({ id: element.id, value: element.value })) }));
    activeResult.workspaceStates = [{ stage: "after-fill", ...await workspaceState() }];
    for (const [stage, name, other] of [["after-layers", "레이어 작화", "이미지로 만들기"], ["after-media", "이미지로 만들기", "레이어 작화"]]) {
      await press(workspaceSwitch(), "Enter", "만들기 방식 이름표");
      await press(menuItem(name), "Enter", name);
      await expectedValue(() => workspaceSwitch().innerText(), name, `키보드로 ${name} 선택`);
      await settled();
      check(await workspacePanel(name).isVisible() && !await workspacePanel(other).isVisible(), `${name} 영역만 표시`);
      check(await workspaceSwitch().evaluate((element) => document.activeElement === element), `${name} 선택 뒤 이름표 초점 유지`);
      activeResult.workspaceStates.push({ stage, ...await workspaceState() });
    }
    const restoredPrompt = await input.inputValue();
    check(restoredPrompt === "QA 보존할 연출 설명", "방식 전환 후 입력 유지", restoredPrompt);
    check(!new URL(page.url()).searchParams.has("workspace"), "편집기 workspace 매개변수 미침범");
    await snapshot("media", workspacePanel("이미지로 만들기"));
  },
  async E02() {
    await go(`${layerRoute}?mode=image-to-3d&aspect=portrait`);
    await visible(workspacePanel("이미지로 만들기"), "기존 공유 주소");
    check(await workspaceSwitch().innerText() === "이미지로 만들기", "기존 mode 주소는 미디어 작업으로 열림");
    const group = page.getByRole("group", { name: "변환 방식", exact: true });
    const modes = group.getByRole("button");
    check(await modes.count() === 3, "세 변환 방식 보존");
    for (let i = 0; i < 3; i += 1) {
      await click(modes.nth(i), `변환 방식 ${i + 1}`);
      check(await modes.nth(i).getAttribute("aria-pressed") === "true", `방식 ${i + 1} 선택`);
      check(await button(page, "생성 시작").isDisabled(), "준비되지 않은 서버/입력에서 생성 비활성");
    }
    await snapshot("unavailable-media", workspacePanel("이미지로 만들기"));
  },
  async E03() {
    const scope = await layered();
    const brush = scope.getByRole("group", { name: "브러시 설정", exact: true });
    await details(brush, "정밀 설정", true);
    const opacity = await range(brush.getByRole("slider", { name: /^불투명도\s+\d+%$/u }), "불투명도");
    const smoothing = await range(brush.getByRole("slider", { name: /^선 보정\s+\d+%$/u }), "선 보정");
    const pressure = brush.getByRole("switch", { name: "필압으로 두께 조절", exact: true });
    await click(pressure, "필압으로 두께 조절 전환");
    const pressureValue = await pressure.getAttribute("aria-checked");
    const curve = brush.getByRole("combobox", { name: "필압 곡선 프리셋", exact: true });
    await select(curve, "curve-4", "필압 곡선 프리셋");
    await details(brush, "정밀 설정", false);
    await details(brush, "정밀 설정", true);
    check(await brush.getByRole("slider", { name: /^불투명도\s+\d+%$/u }).inputValue() === opacity, "접기 뒤 불투명도 보존");
    await click(button(brush, "영역 지정"), "영역 지정");
    check(!await brush.getByRole("slider", { name: /^브러시 크기\s+\d+\s*px$/u }).count(), "영역 지정은 브러시 크기를 숨김");
    await click(button(brush, "지우개"), "지우개");
    await details(brush, "정밀 설정", true);
    check(await brush.getByRole("slider", { name: /^선 보정\s+\d+%$/u }).inputValue() === smoothing, "도구 변경 후 선 보정 보존");
    check(await pressure.getAttribute("aria-checked") === pressureValue && await curve.inputValue() === "curve-4", "도구 변경 후 필압 설정 보존");
    await click(button(brush, "잉크 펜"), "잉크 펜");
    await snapshot("fine-controls", brush);
  },
  async E04() {
    const scope = await layered();
    await click(button(scope, "새 레이어"), "새 레이어");
    await click(button(scope, "잉크 펜"), "잉크 펜");
    await press(scope.getByRole("slider", { name: /^브러시 크기\s+\d+\s*px$/u }), "End", "썸네일에서 판독 가능한 굵기");
    const canvas = scope.locator('canvas[aria-label="4단계 웹툰 레이어 작화 캔버스"]');
    await canvas.scrollIntoViewIfNeeded();
    const before = await canvas.evaluate((element) => element.toDataURL());
    const rect = await canvas.boundingBox();
    if (!rect || rect.width < 20 || rect.height < 20) throw new Blocked("그릴 수 있는 실제 캔버스가 없습니다.");
    await action("pointer-stroke", "레이어 캔버스에 한 획", async () => {
      await page.mouse.move(rect.x + rect.width * 0.25, rect.y + rect.height * 0.4);
      await page.mouse.down();
      try { await page.mouse.move(rect.x + rect.width * 0.72, rect.y + rect.height * 0.58, { steps: 12 }); }
      finally { await page.mouse.up(); }
    });
    await page.waitForFunction((original) => document.querySelector('canvas[aria-label="4단계 웹툰 레이어 작화 캔버스"]')?.toDataURL() !== original, before);
    const after = await canvas.evaluate((element) => element.toDataURL());
    check(after !== before, "실제 획으로 합성 캔버스 픽셀 변경", { before: digest(before), after: digest(after) });
    const thumbnail = scope.locator('aside button[aria-pressed="true"] canvas');
    check(await thumbnail.count() === 1, "현재 레이어 실제 픽셀 썸네일");
    activeResult.thumbnail = await thumbnail.evaluate((element) => ({ width: element.width, height: element.height, nonzeroAlpha: [...element.getContext("2d").getImageData(0, 0, element.width, element.height).data].some((value, index) => index % 4 === 3 && value > 0) }));
    check(activeResult.thumbnail.nonzeroAlpha, "그린 레이어 썸네일에 실제 불투명 픽셀이 있음");
    await snapshot("stroke", canvas);
    await click(button(scope, "실행 취소"), "획 실행 취소");
    await page.waitForFunction((original) => document.querySelector('canvas[aria-label="4단계 웹툰 레이어 작화 캔버스"]')?.toDataURL() === original, before);
    check(await canvas.evaluate((element) => element.toDataURL()) === before, "실행 취소로 그리기 전 픽셀 복귀");
    activeResult.saveStatus = await scope.getByRole("status", { name: "원고 저장 상태" }).innerText();
  },
  async E05() {
    const scope = await layered();
    await click(button(scope, "새 레이어"), "새 레이어");
    const dock = scope.getByRole("complementary", { name: "레이어와 영역 생성" });
    const choices = dock.locator("li button[aria-pressed]");
    check(await choices.count() >= 2, "복수 레이어 선택 가능");
    const activeName = (await dock.locator('li button[aria-pressed="true"]').innerText()).trim();
    const value = await range(dock.locator('input[type="range"]'), "선택 레이어 불투명도");
    await click(choices.filter({ hasText: activeName }).first(), "현재 레이어 확인");
    const alternative = choices.filter({ hasNotText: activeName }).first();
    await click(alternative, "다른 레이어 선택");
    check(await dock.locator('input[type="range"]').count() === 1, "선택한 행에만 불투명도 표시");
    await click(button(dock, activeName), "편집한 레이어 다시 선택");
    check(await dock.locator('input[type="range"]').inputValue() === value, "레이어별 불투명도 보존");
    await click(button(dock, `${activeName} 숨기기`), "레이어 숨기기");
    await click(button(dock, `${activeName} 표시`), "레이어 다시 표시");
    const previousOrder = await choices.allTextContents();
    const movement = await button(dock, `${activeName} 위로`).isEnabled() ? button(dock, `${activeName} 위로`) : button(dock, `${activeName} 아래로`);
    check(await movement.isEnabled(), "선택 레이어를 옮길 수 있음");
    await click(movement, "레이어 순서 변경");
    check(JSON.stringify(await choices.allTextContents()) !== JSON.stringify(previousOrder), "레이어 목록 순서 변경");
    await snapshot("layers", dock);
  },
  async E06() {
    const scope = await layered();
    await chooseMenu(button(scope, "원고 더보기"), "내보내기·원고 되살리기");
    for (const name of ["레이어 PSD", "PSB 저장", "PNG 저장"]) check(await button(scope, name).isVisible(), `${name} 접근 보존`);
    const { bytes } = await download(button(scope, "PNG 저장"), "PNG 저장", "artwork");
    check(bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), "실제 PNG signature");
    await snapshot("export", scope);
  },
  async E07() {
    const scope = await layered();
    const dock = scope.getByRole("complementary", { name: "레이어와 영역 생성" });
    await details(dock, "AI로 이어 그리기", true);
    await fill(dock.getByRole("textbox", { name: "바꾸고 싶은 모습", exact: true }), "QA 밤하늘 배경", "영역 생성 설명");
    const mood = dock.getByRole("combobox", { name: "조명·배경 분위기", exact: true });
    const next = await mood.locator("option").nth(1).getAttribute("value");
    if (next) await select(mood, next, "배경 분위기");
    await details(dock, "AI로 이어 그리기", false);
    await details(dock, "AI로 이어 그리기", true);
    check(await dock.getByRole("textbox", { name: "바꾸고 싶은 모습", exact: true }).inputValue() === "QA 밤하늘 배경", "AI 설명 초안 보존");
    for (const name of ["선화 생성 (1장)", "채색 생성 (1장)", "선화+채색 동시 (2장)", "영역 배경 추가 (1장)"]) check(await button(dock, name).isDisabled(), `${name}: 게스트 생성 차단`);
    await snapshot("ai-guest-boundary", dock);
  },
  async E08() {
    const scope = await layered();
    const section = scope.getByRole("region", { name: "캐릭터 시트", exact: true });
    await details(section, "새 캐릭터", true);
    await fill(section.getByLabel("새 캐릭터 이름", { exact: true }), "QA 캐릭터", "캐릭터 이름");
    await fill(section.getByLabel("새 캐릭터 외형과 성격 설명", { exact: true }), "짧은 머리와 초록 외투", "캐릭터 설명");
    await details(section, "새 캐릭터", false);
    await details(section, "새 캐릭터", true);
    check(await section.getByLabel("새 캐릭터 이름", { exact: true }).inputValue() === "QA 캐릭터", "캐릭터 초안 보존");
    check(await button(section, "3구도 시트 생성").isDisabled(), "미인증 시 생성 차단");
    await snapshot("character-draft", section);
  },
  async E09() {
    const scope = await scenario();
    await click(scope.getByTestId("scenario-tab-writer"), "대본 모듈");
    await fill(scope.getByTestId("writer-beat-prose-1"), "QA 첫 장면을 직접 다듬은 문장", "씬1 대본");
    await select(scope.getByRole("combobox", { name: "장면", exact: true }), "2", "장면2");
    check(!await scope.getByTestId("writer-beat-prose-1").count(), "현재 장면만 상세 표시");
    await click(scope.getByTestId("scenario-tab-director"), "영상 모듈");
    check(await scope.getByTestId("director-retake-add-2").isVisible(), "선택 장면2의 영상 행동");
    await select(scope.getByRole("combobox", { name: "장면", exact: true }), "1", "장면1");
    await click(scope.getByTestId("scenario-tab-writer"), "대본 복귀");
    check(await scope.getByTestId("writer-beat-prose-1").inputValue() === "QA 첫 장면을 직접 다듬은 문장", "장면/모듈 전환 후 대본 보존");
    await press(scope.getByTestId("scenario-tab-writer"), "End", "모듈 탭");
    check(await scope.getByTestId("scenario-tab-director").getAttribute("aria-selected") === "true", "End로 마지막 모듈 선택");
    await snapshot("selected-scene", scope);
  },
  async E10() {
    const scope = await scenario();
    await details(scope, "장면 한눈에", true);
    const before = {};
    for (const n of [1, 2, 3]) { await click(scope.getByTestId(`select-scene-node-${n}`), `씬${n} 확인`); before[n] = await scope.getByTestId(`scene-node-dialogue-${n}`).textContent(); }
    const mood = await scope.getByTestId("scene-node-mood-2").textContent();
    await fill(scope.getByTestId("scenario-scoped-chat-input"), "3씬 배경 밤으로 바꿔줘, 좀 더 어둡고 불안한 느낌으로, 대사는 그대로", "씬3 연출 지시");
    await click(scope.getByTestId("scenario-scoped-chat-submit"), "장면에 반영");
    check((await scope.getByTestId("scenario-chat-mutation-badge").innerText()).includes("수정 완료 · 씬 3"), "씬3 수정 완료");
    check(await scope.getByTestId("scene-node-mood-2").textContent() === mood, "씬2 분위기 불변");
    for (const n of [1, 2, 3]) check(await scope.getByTestId(`scene-node-dialogue-${n}`).textContent() === before[n], `씬${n} 원본 대사 유지`);
    await details(scope.getByTestId("scenario-scene-node-3"), "연출 계획", true);
    await snapshot("scene-three-plan", scope.getByTestId("scenario-scene-node-3"));
  },
  async E11() {
    const scope = await scenario();
    const title = scope.getByLabel("작품 제목", { exact: true });
    await fill(title, "QA JSON 보존 원고", "작품 제목");
    const original = await download(button(scope, "원고 다운로드"), "원고 다운로드", "original");
    const originalGraph = JSON.parse(original.bytes.toString("utf8"));
    check(originalGraph.title === "QA JSON 보존 원고" && originalGraph.scenes.length > 0, "실제 JSON 원고 제목/씬");
    await fill(title, "QA 임시 다른 제목", "복원 전 임시 제목");
    await details(scope, "파일·사본", true);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), click(button(scope, "원고 JSON 복원"), "원고 JSON 복원")]);
    await action("upload", "직접 다운로드한 원고 JSON", () => chooser.setFiles(original.filename));
    await page.waitForFunction(() => [...document.querySelectorAll("#scenario-node-studio input")].some((element) => element.value === "QA JSON 보존 원고"));
    const restored = JSON.parse((await download(button(scope, "원고 다운로드"), "복원 원고 다운로드", "restored")).bytes.toString("utf8"));
    check(restored.projectId !== originalGraph.projectId && restored.title === originalGraph.title && JSON.stringify(restored.scenes) === JSON.stringify(originalGraph.scenes), "새 projectId로 원고 제목/씬 복원");
    await click(button(scope, "새 사본 만들기"), "새 사본 만들기");
    const copy = JSON.parse((await download(button(scope, "원고 다운로드"), "새 사본 다운로드", "copy")).bytes.toString("utf8"));
    check(copy.projectId !== restored.projectId, "사본은 별도 projectId");
    check((await scope.innerText()).includes("게스트 작업 · 다운로드로 보관"), "서버 저장 성공을 합성하지 않음");
    await snapshot("draft-files", scope);
  },
  async E12() {
    const scope = await scenario();
    await click(scope.getByTestId("scenario-tab-conti"), "콘티 모듈");
    check((await scope.getByTestId("scenario-panel-conti").innerText()).includes("구도 가이드"), "생성 전 미리보기는 구도 가이드");
    await details(scope.getByTestId("scenario-panel-conti"), "생성 지시문", true);
    await snapshot("framing-guide", scope.getByTestId("scenario-panel-conti"));
    await click(scope.getByTestId("scenario-tab-director"), "영상 모듈");
    const indicator = scope.getByTestId("director-retake-indicator-1");
    const before = await indicator.innerText();
    await click(scope.getByTestId("director-retake-add-1"), "씬1 테이크 추가");
    check(await indicator.innerText() !== before, "계획 테이크 수 증가");
    await click(scope.getByTestId("director-retake-prev-1"), "이전 테이크");
    await click(scope.getByTestId("director-retake-next-1"), "다음 테이크");
    await details(scope.getByTestId("scenario-panel-director"), "영상 지시문", true);
    await snapshot("take-plan", scope.getByTestId("scenario-panel-director"));
  },
  async E13() {
    const scope = await scenario();
    await fill(scope.getByLabel("작품 제목", { exact: true }), "QA 타임라인 전달", "작품 제목");
    await click(scope.getByTestId("scenario-quick-open-timeline-btn"), "타임라인 열기");
    const target = page.locator('[aria-label="회차 정보"] input');
    await visible(target, "실제 모션 회차 제목");
    check(await target.inputValue() === "QA 타임라인 전달", "위쪽 실제 타임라인 편집기에 제목 반영");
    const cutButtons = page.getByRole("button", { name: /^컷 \d+ 선택$/u });
    check(await cutButtons.count() >= 3, "실제 타임라인에 원고 컷 전달", await cutButtons.count());
    await snapshot("motion-editor", page.locator('[aria-label="회차 정보"]'));
  },
  async E14() {
    const scope = await open3d();
    const stages = scope.getByRole("list", { name: "3D 제작 단계" }).getByRole("button");
    check(await stages.count() === 5, "다섯 제작 단계 보존");
    const quick = scope.locator('section[aria-label="제작 빠른 작업"]');
    const previousShots = await quick.textContent();
    await click(stages.nth(2), "카메라·컷 검사");
    check(await stages.nth(2).getAttribute("aria-pressed") === "true", "검사 단계 선택");
    check(await scope.getByTestId("studio-bg3d-stage-detail").isVisible(), "선택 공정의 상세 표시");
    check(await quick.textContent() === previousShots, "단계 검사만으로 컷/패스 집계가 바뀌지 않음");
    await snapshot("stage-inspection", scope);
    await click(button(scope, "3D 제작 흐름 접기"), "3D 제작 흐름 접기");
    check(!await scope.getByTestId("studio-bg3d-stage-detail").isVisible(), "상세 접힘");
    check(await stages.nth(2).isVisible(), "접힌 상태에도 단계 접근 유지");
  },
  async E15() {
    const scope = await open3d();
    const alert = scope.getByRole("alert").first();
    if (!await alert.isVisible()) throw new Blocked("현재 실제 장면에 차단 상태가 없어 오류 접힘 보존을 판정하지 않습니다.");
    const reason = await alert.innerText();
    await click(button(scope, "3D 제작 흐름 펼치기"), "3D 상세 펼치기");
    await click(button(scope, "3D 제작 흐름 접기"), "3D 상세 접기");
    check(await alert.isVisible() && await alert.innerText() === reason, "접혀도 실제 차단 이유 보존");
    await snapshot("collapsed-blocker", scope);
  },
  async E16() {
    await publish();
    const checks = page.getByTestId("publish-preflight-commercial-checks");
    for (const id of ["legibility", "smart-slice", "rights-bom"]) {
      const card = page.getByTestId(`publish-preflight-check-${id}`);
      await click(card.locator("summary"), `${id} 검사 상세`);
      check(await card.evaluate((element) => element.open), `${id} 실제 상세 열림`);
    }
    activeResult.qualityStates = await checks.locator("details").evaluateAll((elements) => elements.map((element) => ({ id: element.dataset.testid, tone: element.dataset.checkTone, text: element.innerText })));
    for (const state of activeResult.qualityStates) if (/직접 확인 필요|등록 소재 없음/u.test(state.text)) check(state.tone === "neutral", "미검사/미등록 항목에 통과 색을 쓰지 않음", state);
    await snapshot("publish-checks", checks);
    const targets = page.getByTestId("publish-preflight-target-group").getByRole("button");
    check(await targets.count() === 8, "여덟 게시 대상 보존");
    for (let i = 0; i < 8; i += 1) { await click(targets.nth(i), `게시 대상 ${i + 1}`); check(await targets.nth(i).getAttribute("aria-pressed") === "true", `게시 대상 ${i + 1} 선택`); }
    check(await page.getByTestId("publish-preflight-target-group").locator('[aria-pressed="true"]').count() === 1, "게시 대상은 하나만 선택");
  },
  async E17() {
    await publish();
    const usage = page.getByRole("combobox", { name: "AI 사용 유형", exact: true });
    await select(usage, "assisted", "AI 보조 사용");
    await fill(page.getByRole("textbox", { name: "AI 사용 고지", exact: true }), "QA 작가가 확인한 보조 사용 고지", "AI 사용 고지");
    await select(usage, "none", "AI 사용하지 않음");
    check(!await page.getByRole("textbox", { name: "AI 사용 고지", exact: true }).count(), "미사용에는 고지 입력 접힘");
    await select(usage, "assisted", "AI 보조 사용 복귀");
    check(await page.getByRole("textbox", { name: "AI 사용 고지", exact: true }).inputValue() === "QA 작가가 확인한 보조 사용 고지", "고지 초안 보존");
    const report = JSON.parse((await download(button(page, "보고서 JSON"), "보고서 JSON", "preflight")).bytes.toString("utf8"));
    check(JSON.stringify(report).includes("QA 작가가 확인한 보조 사용 고지"), "실제 JSON에 입력 고지 반영");
    await snapshot("publish-disclosure", page.getByRole("textbox", { name: "AI 사용 고지", exact: true }));
  },
  async E18() {
    await go("/production/projects/sample-project/overview");
    const header = page.locator("header").filter({ has: page.getByRole("button", { name: "작품 메뉴", exact: true }) });
    await visible(header, "공식 샘플 프로젝트 헤더", 30000);
    const view = page.getByRole("dialog", { name: "보기·권한", exact: true });
    const role = view.getByRole("combobox", { name: "내 역할", exact: true });
    const processLens = view.getByRole("combobox", { name: "내 공정", exact: true });
    const openView = async () => { await chooseMenu(button(header, "작품 메뉴"), "보기·권한"); await visible(view, "보기·권한 판"); };
    const closeView = async () => { await press(processLens, "Escape", "보기·권한 판"); await expectedValue(() => view.count(), 0, "보기·권한 판 닫힘"); };
    await openView();
    await select(role, "art", "그림 작가");
    await select(processLens, "line-art", "선화");
    await closeView();
    check((await header.innerText()).includes("선화"), "판을 닫아도 머리에 현재 공정 표시");
    await snapshot("project-view", header);
    await openView();
    check(await role.inputValue() === "art" && await processLens.inputValue() === "line-art", "다시 연 판에 역할·공정 선택 유지");
    await closeView();
    await action("navigation-reload", "프로젝트 선택 복원", () => page.reload({ waitUntil: "domcontentloaded" }));
    await visible(header, "프로젝트 다시 열림");
    check((await header.innerText()).includes("선화"), "새로고침 뒤에도 머리에 공정 표시");
    await openView();
    await expectedValue(() => role.inputValue(), "producer", "게스트 역할은 새 mount의 기본 역할");
    await expectedValue(() => processLens.inputValue(), "line-art", "프로젝트별 공정은 새로고침 뒤 보존");
    await closeView();
  },
  async E19() {
    await freshEditor();
    const trigger = button(page, "시작 안내");
    if (!await trigger.isVisible()) await runCommand("전체 레이아웃");
    if (!await trigger.isVisible()) throw new Blocked("기존 시작 안내는 desktop/immersive mobile에서 숨겨진 legacy 도구 벨트에 있습니다. 숨겨진 DOM을 조작하지 않았고 실제 노출 기능으로 판정하지 않습니다.");
    await visible(trigger, "시작 안내");
    await click(trigger, "시작 안내");
    const guide = page.getByRole("dialog", { name: "무엇을 만들까요?", exact: true });
    await visible(guide, "시각 시작 안내");
    for (const name of ["만화 칸 만들기", "그림 그리기", "말풍선 넣기", "배경 꾸미기", "독자처럼 미리보기", "사용법 살펴보기"]) check(await button(guide, name).isVisible(), `${name} 시각 행동 보존`);
    await snapshot("workflow-guide", guide);
    await click(button(guide, "독자처럼 미리보기"), "독자처럼 미리보기");
    const preview = page.getByRole("dialog", { name: "세로 스크롤 미리보기", exact: true });
    await visible(preview, "실제 원고 읽기 미리보기");
    await snapshot("reader-preview", preview);
    await click(button(preview, "닫기"), "미리보기 닫기");
    await click(trigger, "시작 안내 다시 열기");
    await press(button(guide, "시작 안내 닫기"), "Escape", "시작 안내");
    check(!await guide.isVisible(), "Escape로 시작 안내 닫기");
    check(await trigger.evaluate((element) => document.activeElement === element), "시작 안내 초점 복귀");
  },
  async E20() {
    if (gpu !== "disabled") throw new Blocked("GPU 지원 실행에서는 실패 전제를 만들지 않습니다. AUDIT_GPU=disabled로 별도 실행하세요.");
    activeResult.routeChecks = [];
    for (const route of gpuRoutes) {
      const sub = { route, status: "started" };
      activeResult.routeChecks.push(sub);
      const previousErrors = activeResult.pageErrors.length;
      try {
        await go(route);
        const recovery = page.locator('[data-studio-character-graphics-recovery="true"]');
        await visible(recovery, `${route} GPU 실패 안내`, 30000);
        check((await recovery.innerText()).includes("WebGL 2"), `${route}: 실제 그래픽 조건 안내`);
        await click(button(recovery, "다시 시도"), `${route}: 다시 시도`);
        check(await recovery.isVisible(), `${route}: 지원 불가 재시도에 안내 유지`);
        const retry = button(recovery, "다시 시도");
        const back = button(recovery, "원고로 돌아가기");
        await retry.focus();
        await press(retry, "Tab", `${route}: 복구 초점`);
        check(await back.evaluate((element) => document.activeElement === element), `${route}: 복귀 버튼으로 Tab`);
        await snapshot(`gpu-${gpuRoutes.indexOf(route) + 1}`, recovery);
        await click(back, `${route}: 원고로 돌아가기`);
        await recovery.waitFor({ state: "hidden" });
        check(!activeResult.pageErrors.slice(previousErrors).some((error) => /WebGL context|WebGLRenderer/iu.test(error)), `${route}: renderer 생성 실패 이전에 안내`);
        sub.status = "pass"; sub.returnUrl = page.url();
      } catch (error) { sub.status = error instanceof Blocked ? "blocked" : "fail"; sub.reason = error.message.slice(0, 900); }
    }
    if (activeResult.routeChecks.some((entry) => entry.status === "fail")) throw new Error("캐릭터 진입 하위 경로에 실패가 있습니다. routeChecks를 확인하세요.");
    if (activeResult.routeChecks.some((entry) => entry.status === "blocked")) throw new Blocked("일부 캐릭터 동적 진입이 기존 접근 경계에 막혔습니다. routeChecks를 확인하세요.");
  },
};

const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-dev-shm-usage", ...(gpu === "disabled" ? ["--disable-gpu", "--disable-software-rasterizer"] : [])] });
const summarize = () => ({ sourceEvidence, driverSha256, conditions, expected: profiles.length * cases.length, completed: results.length, statusCounts: results.reduce((acc, entry) => ({ ...acc, [entry.status]: (acc[entry.status] || 0) + 1 }), {}) });
try {
  for (const profile of profiles) for (const target of cases) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: "ko-KR", colorScheme: theme === "dark" ? "dark" : "light", reducedMotion: "reduce", serviceWorkers: "block", acceptDownloads: true, isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
    activeResult = { ...target, viewport: profile.name, sourceEvidence, status: "running", conditions, actions: [], checks: [], snapshots: [], downloads: [], pageErrors: [], consoleErrors: [], requests: [], blockedExternal: [], startedAt: new Date().toISOString() };
    const result = activeResult;
    try {
      await context.addInitScript(({ chosenTheme }) => {
        if (location.origin === "null") return;
        localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: chosenTheme, studioPreference: chosenTheme }, version: 0 }));
        localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
        localStorage.setItem("toonstudio:site-experience:v1", "vivid");
        sessionStorage.setItem("toonstudio-compat-dismissed", "true");
      }, { chosenTheme: theme });
      await context.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const read = ["GET", "HEAD"].includes(request.method());
        if (url.pathname.startsWith("/api/")) {
          if (result.requests.length < 150) result.requests.push({ path: url.pathname, method: request.method(), treatment: read ? "fixture-read" : "mutation-blocked" });
          if (!read) return route.fulfill({ status: 503, json: { error: "AUDIT_MUTATION_BLOCKED", message: "격리 감사에서는 서버 변경을 실행하지 않습니다." } });
          return route.fulfill(experienceAuditApiFixture(url.pathname));
        }
        if (url.origin !== base.origin || !read) {
          if (result.blockedExternal.length < 80) result.blockedExternal.push({ origin: url.origin, path: url.pathname, method: request.method() });
          return route.abort("blockedbyclient");
        }
        return route.continue();
      });
      if (typeof context.routeWebSocket === "function") await context.routeWebSocket("**/*", (socket) => {
        const url = new URL(socket.url());
        if (["localhost", "127.0.0.1"].includes(url.hostname) && url.port === base.port) socket.connectToServer();
        else socket.close({ code: 1008, reason: "격리 감사 외부 연결 차단" });
      });
      page = await context.newPage();
      page.setDefaultTimeout(12000);
      page.on("pageerror", (error) => { if (result.pageErrors.length < 30) result.pageErrors.push(error.message.slice(0, 800)); });
      page.on("console", (message) => { if (message.type() === "error" && result.consoleErrors.length < 40) result.consoleErrors.push(message.text().slice(0, 500)); });
      page.on("dialog", (dialog) => { result.unexpectedDialog = { type: dialog.type(), message: dialog.message().slice(0, 150) }; void dialog.dismiss(); });
      await handlers[target.id]();
      result.status = "pass";
    } catch (error) {
      result.status = error instanceof Blocked ? "blocked" : "fail";
      result.error = String(error.message || error).slice(0, 2000);
    } finally {
      if (page && !page.isClosed()) {
        result.finalUrl = page.url();
        try { await snapshot("final"); } catch (error) { result.captureError = String(error.message || error).slice(0, 500); }
      }
      result.serverMutationAttempts = result.requests.filter((request) => request.treatment === "mutation-blocked");
      result.unexpectedConsoleErrors = result.consoleErrors.filter((message) => !/Failed to load resource:.*(?:503|ERR_BLOCKED_BY_CLIENT)/iu.test(message));
      result.functionalScope = "기록한 실제 조작과 관측만 검증; API/GPU/권한 성공으로 확장하지 않음";
      result.visualIssues = result.snapshots.flatMap((shot) => [
        ...(shot.metrics.overflowPixels > 0 ? [{ screenshot: shot.screenshot, issue: "horizontal-overflow", pixels: shot.metrics.overflowPixels }] : []),
        ...shot.metrics.images.items.filter((image) => image.broken && image.src.startsWith(base.origin)).map((image) => ({ screenshot: shot.screenshot, issue: "broken-local-image", src: image.src })),
      ]);
      if (result.status === "pass" && (result.pageErrors.length || result.visualIssues.length || result.unexpectedConsoleErrors.length || result.unexpectedDialog)) result.status = "fail";
      result.completedAt = new Date().toISOString();
      result.interactionCount = result.actions.filter((entry) => !entry.kind.startsWith("navigation") && entry.status === "done").length;
      await context.close();
      page = null;
      results.push(result);
      await writeFile(path.join(output, `${target.id}-${profile.name}.json`), JSON.stringify(result, null, 2));
      await writeFile(path.join(output, "progress.json"), JSON.stringify(summarize(), null, 2));
      console.log(JSON.stringify({ id: target.id, viewport: profile.name, status: result.status, interactions: result.interactionCount, error: result.error }));
    }
  }
} finally {
  await browser.close();
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ ...summarize(), results }, null, 2));
}
if (results.some((result) => result.status === "fail")) process.exitCode = 1;
