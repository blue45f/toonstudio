#!/usr/bin/env node
/** Actual local-document UI evidence for native drawing-layer actions; separate from catalog reachability. */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { measureExperienceClarity } from "./lib/experience-clarity-metrics.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/studio-drawing-layer-action"));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["http:", "https:"].includes(base.protocol) || !["localhost", "127.0.0.1"].includes(base.hostname) || base.username || base.password) {
  throw new Error("이 검증은 자격증명이 없는 로컬 서버에서만 실행합니다.");
}
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const allProfiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }];
const requestedProfiles = process.env.AUDIT_VIEWPORTS?.split(",").filter(Boolean);
if (requestedProfiles?.some((name) => !allProfiles.some((profile) => profile.name === name))) throw new Error("AUDIT_VIEWPORTS는 desktop,mobile만 지원합니다.");
const profiles = requestedProfiles ? allProfiles.filter((profile) => requestedProfiles.includes(profile.name)) : allProfiles;
if (profiles.length === 0) throw new Error("검증할 viewport가 하나 이상 필요합니다.");
const conditions = {
  auth: "fresh-isolated-guest-context", api: "unauthenticated-session-and-503-read-fixtures", mutations: "all non-GET/HEAD HTTP blocked",
  external: "all other origins blocked", gpu: "disabled", theme: "light", locale: "ko-KR", concurrency: "one-browser-one-active-page",
  authority: "real UI actions only; active drawing group getter is read-only identity evidence",
  catalogCoverage: "not added to the 268-command catalog denominator; these are separately named native actions",
  mobileBoundary: "Phone chrome does not mount the radial host and hides named layer presets. Record those boundaries separately from the supported new-layer button.",
};
await mkdir(path.join(output, "screenshots"), { recursive: true });
await writeFile(path.join(output, "plan.json"), JSON.stringify({ sourceEvidence, driverSha256, conditions, profiles, status: "prepared-not-executed" }, null, 2));
if (process.argv.includes("--plan")) { console.log(JSON.stringify({ output, profiles, status: "prepared-not-executed" })); process.exit(0); }

class Blocked extends Error {}
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const results = [];
let page;
let current;
let sequence = 0;
const visible = (locator) => locator.filter({ visible: true }).first();
const layerPanel = () => visible(page.locator('section[aria-label="전문 레이어 내비게이터"]'));
const modalInspectors = () => page.locator('#studio-inspector[aria-modal="true"]').filter({ visible: true });

async function step(kind, description, run) {
  const entry = { kind, description, status: "running", urlBefore: page.url() };
  current.steps.push(entry);
  try { const value = await run(); entry.status = "done"; entry.urlAfter = page.url(); return value; }
  catch (error) { entry.status = "failed"; entry.error = String(error.message || error).slice(0, 1000); throw error; }
}
function check(condition, description, observed) {
  current.checks.push({ description, passed: Boolean(condition), observed });
  if (!condition) throw new Error(description);
}
async function waitState(read, predicate, description, timeout = 10000) {
  const deadline = Date.now() + timeout;
  let observed;
  do {
    observed = await read();
    if (predicate(observed)) break;
    await page.waitForTimeout(60);
  } while (Date.now() < deadline);
  check(predicate(observed), description, observed);
  return observed;
}
async function snapshot(name) {
  const file = `screenshots/${current.viewport}-${String(++sequence).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: path.join(output, file), animations: "disabled" });
  const metrics = await page.evaluate(measureExperienceClarity);
  current.snapshots.push({ name, screenshot: file, url: page.url(), metrics });
  return file;
}
async function closeInspector() {
  if (!await modalInspectors().count()) return;
  await step("key", "모바일 작업 패널을 실제 Escape로 닫기", () => page.keyboard.press("Escape"));
  await modalInspectors().waitFor({ state: "hidden" });
}
async function focusCanvas() {
  await closeInspector();
  const canvas = visible(page.locator("[data-studio-canvas-viewport]"));
  await canvas.waitFor({ state: "visible", timeout: 30000 });
  await step("focus", "제목 입력 대신 실제 원고 캔버스에 초점", () => canvas.focus());
  check(await canvas.evaluate((element) => document.activeElement === element), "단축키 전 실제 캔버스 초점");
}
async function freshEditor() {
  await step("navigate", "/create 실제 시작 화면", () => page.goto(new URL("/create", base).href, { waitUntil: "domcontentloaded", timeout: 45000 }));
  const start = page.getByRole("button", { name: "바로 그리기", exact: true });
  await start.waitFor({ state: "visible", timeout: 30000 });
  await step("click", "바로 그리기로 새 로컬 원고 생성", () => start.click());
  try { await page.waitForURL((url) => /\/studio\/(p\/[^/]+\/d\/[^/]+|work\/[^/]+\/canvas)/u.test(url.pathname), { timeout: 30000 }); }
  catch (error) {
    const blocked = visible(page.locator("[data-route-blocked], [data-studio-quick-start-blocked]"));
    if (await blocked.count()) throw new Blocked(await blocked.innerText(), { cause: error });
    throw error;
  }
  const editor = visible(page.locator('[data-studio-editor="true"]'));
  await editor.waitFor({ state: "visible", timeout: 30000 });
  current.createdDocumentUrl = page.url();
  current.initialDensity = await editor.getAttribute("data-studio-ui-density");
  if (!["simple", "full"].includes(current.initialDensity)) {
    await focusCanvas();
    await step("readiness", "기능 검색 호스트 준비 읽기", () => page.waitForFunction(async () => {
      const { hasStudioCommandSearchHost } = await import("/src/domains/creator/studio-help-center-channel.ts");
      return hasStudioCommandSearchHost();
    }, undefined, { timeout: 30000 }));
    await step("key", "F1로 전체 레이아웃 검색", () => page.keyboard.press("F1"));
    const input = page.getByRole("combobox", { name: "기능·설정 찾기", exact: true });
    await input.waitFor({ state: "visible" });
    await step("click", "명령 범위", () => page.locator('button[data-scope="command"]').click());
    await step("fill", "전체 레이아웃 검색", () => input.fill("전체 레이아웃"));
    const item = page.getByRole("option").filter({ has: page.getByText("전체 레이아웃", { exact: true }) });
    await item.waitFor({ state: "visible" });
    if (await item.getAttribute("data-action") !== "execute" || await item.getAttribute("aria-disabled") === "true") throw new Blocked(await item.innerText());
    await step("click", "제공된 전체 레이아웃 실행", () => item.click());
    await input.waitFor({ state: "hidden" });
  }
  current.density = await waitState(() => editor.getAttribute("data-studio-ui-density"), (value) => ["simple", "full"].includes(value), "다이얼을 제공하는 화면 구성 준비");
}
async function openLayers() {
  const bar = visible(page.locator('[data-studio-layer-quick-create-bar="true"]'));
  const inspector = visible(page.locator('#studio-inspector:not([inert])'));
  if (!await inspector.isVisible()) {
    const candidates = page.locator('[data-studio-clarity-layers-btn="true"], [data-studio-rail-tool-id="layers"]').or(page.getByRole("button", { name: "레이어 열기", exact: true }));
    const trigger = visible(candidates);
    await trigger.waitFor({ state: "visible", timeout: 20000 });
    await step("click", "화면에 제공된 레이어 패널 열기", () => trigger.click());
  }
  const layersTab = visible(page.locator('#studio-inspector [data-studio-inspector-primary-tab="layers"]'));
  await layersTab.waitFor({ state: "visible", timeout: 20000 });
  if (await layersTab.getAttribute("aria-selected") !== "true") {
    await step("click", "작업 패널의 실제 레이어 탭 선택", () => layersTab.click());
  }
  await layerPanel().waitFor({ state: "visible", timeout: 20000 });
  await bar.waitFor({ state: "visible", timeout: 20000 });
}
async function layerState() {
  const ui = await layerPanel().evaluate((panel) => ({
    pageKey: panel.getAttribute("data-page-key"),
    groups: [...panel.querySelectorAll("[data-studio-layer-group-selection]")].map((group) => {
      const item = group.querySelector(':scope > [role="treeitem"]');
      const label = item?.getAttribute("aria-label") || "";
      return { name: label.split(", 그룹,")[0], label, active: group.getAttribute("data-studio-layer-group-active-target") === "true" };
    }),
    elementRows: [...panel.querySelectorAll('[data-studio-layer-row="true"]')].map((row) => row.id || row.getAttribute("aria-label") || ""),
  }));
  // Read-only identity evidence supplements the rendered unique name and active-target flag.
  // No store setter, runtime handler, synthetic event, or injected document is used.
  const activeDrawingGroupId = await page.evaluate(async () => {
    const { getStudioActiveDrawingGroupId } = await import("/src/domains/creator/layer/studio-active-layer-target-store.ts");
    return getStudioActiveDrawingGroupId();
  });
  return { ...ui, activeDrawingGroupId };
}
const names = (state) => state.groups.map((group) => group.name).sort();
const same = (first, second) => JSON.stringify(first) === JSON.stringify(second);
async function historyButtonReady(button) {
  const deadline = Date.now() + 5000;
  do {
    if (await button.isVisible() && await button.isEnabled()) return true;
    await page.waitForTimeout(60);
  } while (Date.now() < deadline);
  return false;
}
function createdState(before, after, expectedName = /^선화(?: \d+)?$/u) {
  const added = after.groups.filter((group) => !before.groups.some((old) => old.name === group.name));
  return after.pageKey === before.pageKey && after.groups.length === before.groups.length + 1 && added.length === 1
    && expectedName.test(added[0].name) && added[0].active && typeof after.activeDrawingGroupId === "string"
    && after.activeDrawingGroupId.length > 0 && after.activeDrawingGroupId !== before.activeDrawingGroupId
    && before.groups.every((old) => after.groups.some((group) => group.name === old.name))
    && same(before.elementRows, after.elementRows);
}
async function historyCheck(entry) {
  const createdName = entry.createdName;
  const history = { status: "running", undo: { status: "not-run" }, redo: { status: "not-run" } };
  entry.history = history;
  try {
    await closeInspector();
    const undo = visible(page.getByRole("button", { name: /^되돌리기(?: · 실행취소)?$/u }));
    if (!await historyButtonReady(undo)) {
      history.status = history.undo.status = "blocked";
      history.undo.reason = "현재 화면에 활성 실행 취소 버튼이 제공되지 않아 실행/성공으로 세지 않음";
      history.undo.screenshot = await snapshot("undo-not-available");
      return;
    }
    await step("click", "실제 되돌리기 버튼 한 번", () => undo.click());
    await openLayers();
    history.undo.after = await waitState(layerState, (after) => !after.groups.some((group) => group.name === createdName) && same(names(after), names(entry.before)) && same(after.elementRows, entry.before.elementRows), "새로 만든 동일 이름의 그룹 제거 및 원래 그룹 목록 복구");
    history.undo.status = "pass";
    history.undo.screenshot = await snapshot("undo-removed-created-group");
    await closeInspector();
    const redo = visible(page.getByRole("button", { name: /^(?:다시 · 다시실행|다시 하기|다시실행)$/u }));
    if (!await historyButtonReady(redo)) {
      history.status = history.redo.status = "blocked";
      history.redo.reason = "실행 취소는 확인했으나 활성 다시 실행 버튼이 제공되지 않음";
      history.redo.screenshot = await snapshot("redo-not-available");
      return;
    }
    await step("click", "성공한 실행 취소 이후 실제 다시 실행 한 번", () => redo.click());
    await openLayers();
    history.redo.after = await waitState(layerState, (after) => same(names(after), names(entry.after)) && after.groups.some((group) => group.name === createdName && group.active) && after.activeDrawingGroupId === entry.after.activeDrawingGroupId && same(after.elementRows, entry.before.elementRows), "생성했던 이름·활성 대상 ID·그룹 목록을 다시 실행으로 복원");
    history.redo.status = history.status = "pass";
    history.redo.screenshot = await snapshot("redo-restored-same-group");
  } catch (error) {
    history.status = "fail";
    (history.undo.status === "pass" ? history.redo : history.undo).status = "fail";
    history.error = String(error.message || error).slice(0, 1000);
    history.failureScreenshot = await snapshot("history-failed");
  }
}
async function runNativeLayer(profile) {
  await freshEditor();
  await openLayers();
  const before = await layerState();
  check(new Set(names(before)).size === before.groups.length, "새 원고의 초기 그룹 이름이 고유함", before);
  await snapshot("before-layer-creation");
  const entry = { id: "radial.new-layer", classification: "native-action", status: "running", before };
  current.nativeActions.push(entry);
  await focusCanvas();
  if (profile.name === "mobile" && await page.locator('[data-studio-drawing-clarity-mobile-header="true"]').count() > 0 && await page.locator('[data-studio-input-hud-strip="true"]').count() === 0) {
    entry.status = "blocked";
    entry.reason = "기존 phone chrome에는 radial host가 렌더되지 않음. 전체/간단히 밀도도 모바일 분기를 바꾸지 않음.";
    entry.observed = { mobileHeader: true, ergonomicsHost: false, dialTriggerCount: await page.locator('[data-studio-radial-quick-dial-trigger="true"]').count() };
    await snapshot("phone-radial-not-provided");
    const panelEntry = { id: "panel.create-drawing-layer", classification: "native-action", status: "running", before, alternativeFor: entry.id,
      scope: "폰 CSS는 명명된 프리셋을 숨기므로 공개된 +새 레이어 버튼과 기본 이름을 검증한다. 선화 프리셋 성공으로 세지 않는다." };
    current.nativeActions.push(panelEntry);
    await openLayers();
    panelEntry.mobileLayout = await layerPanel().evaluate((panel) => {
      const preset = panel.querySelector('[data-testid="layer-quick-presets-details"]');
      const add = panel.querySelector('[data-studio-layer-quick-create="true"]');
      const search = panel.querySelector('input[aria-label="레이어 이름, 텍스트, 그룹 검색"]');
      const rect = (element) => { const r = element?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom } : null; };
      const target = rect(add);
      const hit = target ? document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2) : null;
      return { presetDisplay: preset ? getComputedStyle(preset).display : null, quickCreate: target, search: rect(search), quickCreateHittable: Boolean(add && hit && add.contains(hit)) };
    });
    check(panelEntry.mobileLayout.presetDisplay === "none", "숨겨진 phone 프리셋의 빈 summary도 표시하지 않음", panelEntry.mobileLayout);
    check(panelEntry.mobileLayout.quickCreate?.width >= 44 && panelEntry.mobileLayout.quickCreate?.height >= 44, "폰 새 레이어의 44px 터치 크기", panelEntry.mobileLayout.quickCreate);
    const add = layerPanel().locator('[data-studio-layer-quick-create="true"]');
    if (!await add.isEnabled()) throw new Blocked("현재 원고에서 새 그리기 레이어 추가가 비활성입니다.");
    await step("click", "폰에 제공된 새 레이어 버튼", () => add.click());
    panelEntry.after = await waitState(layerState, (after) => createdState(before, after, /^레이어 \d+$/u), "모바일 패널에서 고유 그리기 그룹 생성·선택 및 기존 요소 보존");
    panelEntry.createdName = panelEntry.after.groups.find((group) => !before.groups.some((old) => old.name === group.name)).name;
    panelEntry.status = "pass";
    panelEntry.screenshot = await snapshot("panel-created-active-drawing-layer");
    await historyCheck(panelEntry);
    return;
  }
  await page.locator('[data-studio-input-hud-strip="true"]').waitFor({ state: "visible", timeout: 30000 });
  await step("key", "기존 Alt+Q로 실제 다이얼 열기", () => page.keyboard.press("Alt+q"));
  const dial = page.locator('[data-studio-radial-quick-dial="true"]');
  await dial.waitFor({ state: "visible" });
  await step("click", "선화 상황 선택", () => dial.locator('[data-radial-dial-context-tab="inking"]').click());
  const newLayer = dial.locator('[data-radial-dial-action="new-layer"]');
  await newLayer.waitFor({ state: "visible" });
  check((await newLayer.getAttribute("aria-label"))?.startsWith("8. 새 선화 레이어"), "기본 선화 다이얼의 실제 숫자 8 슬롯", await newLayer.getAttribute("aria-label"));
  await snapshot("radial-new-layer-offered");
  await step("key", "열린 선화 다이얼에서 숫자 8 선택", () => page.keyboard.press("8"));
  await dial.waitFor({ state: "hidden" });
  entry.inspectorPrimaryAfterAction = await page.locator("#studio-inspector").getAttribute("data-studio-inspector-primary");
  // 새 그리기 대상의 도구 문맥이 선택 항목을 열 수 있으므로 실제 레이어 탭에서 결과를 읽는다.
  await openLayers();
  entry.after = await waitState(layerState, (after) => createdState(before, after), "다이얼에서 고유 선화 그룹 생성·선택 및 기존 요소 보존");
  entry.createdName = entry.after.groups.find((group) => !before.groups.some((old) => old.name === group.name)).name;
  entry.status = "pass";
  entry.screenshot = await snapshot("radial-created-active-ink-layer");
  await historyCheck(entry);
}

const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
let driverFailure = null;
try {
  for (const profile of profiles) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: "ko-KR", colorScheme: "light", reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
    current = { viewport: profile.name, sourceEvidence, driverSha256, status: "running", nativeActions: [], steps: [], checks: [], snapshots: [], pageErrors: [], consoleErrors: [], blockedRequests: [], fixtureResponses: {} };
    results.push(current);
    await context.addInitScript(() => {
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: "light", studioPreference: "light" }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      localStorage.setItem("toonstudio:site-experience:v1", "vivid");
      sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    });
    await context.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== base.origin || !["GET", "HEAD"].includes(request.method())) {
        if (current.blockedRequests.length < 100) current.blockedRequests.push({ path: url.pathname, method: request.method(), external: url.origin !== base.origin });
        return route.abort();
      }
      const fixture = experienceAuditApiFixture(url.pathname);
      if (fixture) {
        const key = `${fixture.status} ${url.pathname}`;
        current.fixtureResponses[key] = (current.fixtureResponses[key] || 0) + 1;
        return route.fulfill(fixture);
      }
      return route.continue();
    });
    page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (error) => current.pageErrors.push(error.message.slice(0, 1000)));
    page.on("console", (message) => { if (message.type() === "error" && current.consoleErrors.length < 100) current.consoleErrors.push(message.text().slice(0, 500)); });
    try {
      await runNativeLayer(profile);
      current.status = current.nativeActions.some((entry) => entry.status === "fail" || entry.history?.status === "fail") || current.pageErrors.length ? "fail"
        : current.nativeActions.some((entry) => entry.status === "blocked" || entry.history?.status === "blocked") ? "partially-blocked" : "pass";
    } catch (error) {
      current.status = error instanceof Blocked ? "blocked" : "fail";
      current.error = String(error.message || error).slice(0, 1500);
      const pending = current.nativeActions.findLast((entry) => entry.status === "running");
      if (pending) { pending.status = current.status; pending.reason = current.error; }
      try { await snapshot("failed-or-blocked"); } catch (captureError) { current.captureError = String(captureError.message || captureError); }
    } finally {
      await context.close();
      await writeFile(path.join(output, `${profile.name}.json`), JSON.stringify(current, null, 2));
    }
  }
} catch (error) {
  driverFailure = String(error.message || error).slice(0, 1500);
  if (current?.status === "running") { current.status = "fail"; current.error = driverFailure; }
  console.error("검증 실행 환경에서 중단됐습니다. summary.json의 driverFailure를 확인하고 같은 AUDIT_* 환경에서 node scripts/audit-studio-drawing-layer-action.mjs를 다시 실행하세요.");
} finally {
  try { await browser.close(); } catch (error) { driverFailure ??= String(error.message || error).slice(0, 1500); }
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ sourceEvidence, driverSha256, conditions, results, driverFailure, catalogCommandsProven: 0, status: driverFailure || results.some((entry) => entry.status === "fail") ? "fail" : results.some((entry) => entry.status !== "pass") ? "completed-with-boundaries" : "pass" }, null, 2));
}
if (driverFailure || results.some((entry) => entry.status === "fail")) process.exitCode = 1;
