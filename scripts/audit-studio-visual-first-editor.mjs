#!/usr/bin/env node
/** Native UI only: visual More entry points and controlled brush settings, not rendering/backend coverage. */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { measureExperienceClarity } from "./lib/experience-clarity-metrics.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";
import { auditExperienceContrast, experienceContrastPolicy, summarizeExperienceContrast } from "./lib/experience-contrast-audit.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/visual-first-editor"));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["http:", "https:"].includes(base.protocol) || !["localhost", "127.0.0.1"].includes(base.hostname) || base.username || base.password) {
  throw new Error("자격증명이 없는 loopback 서버에서만 실행합니다.");
}
if (!process.env.AUDIT_SOURCE_MANIFEST && execFileSync("git", ["status", "--porcelain=v1", "--untracked-files=all", "--", "apps/web", "packages"], { cwd: root, encoding: "utf8" }).trim()) {
  throw new Error("미커밋 제품 소스에는 AUDIT_SOURCE_MANIFEST로 실제 통합 base/files SHA를 지정하세요.");
}
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const allProfiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }];
const requestedProfiles = (process.env.AUDIT_VIEWPORTS || "desktop,mobile").split(",").filter(Boolean);
if (!requestedProfiles.length || requestedProfiles.some(name => !allProfiles.some(profile => profile.name === name))) throw new Error("AUDIT_VIEWPORTS는 desktop,mobile만 지원합니다.");
const profiles = allProfiles.filter(profile => requestedProfiles.includes(profile.name));
const themes = [...new Set((process.env.AUDIT_THEMES || "light").split(",").filter(Boolean))];
if (!themes.length || themes.some(theme => !["light", "dark", "contrast"].includes(theme))) throw new Error("AUDIT_THEMES는 light,dark,contrast만 지원합니다.");
const caseIds = ["more.browse", "more.brush", "more.layers", "more.bubble", "more.assets", "brush.controls", "brush.management"];
const requestedCases = (process.env.AUDIT_CASES || caseIds.join(",")).split(",").filter(Boolean);
if (!requestedCases.length || requestedCases.some(id => !caseIds.includes(id))) throw new Error(`AUDIT_CASES: ${caseIds.join(",")}`);
const conditions = {
  auth: "fresh isolated guest; no authenticated-session fixture", api: "GET/HEAD session unauthenticated; other /api/ reads 503",
  external: "all other origins blocked", mutations: "all non-GET/HEAD HTTP and all WebSockets blocked", gpu: "disabled",
  locale: "ko-KR", reducedMotion: "reduce", concurrency: "one browser, one active page",
  controls: "native clicks/keyboard only; appearance preferences only in init script; no store, handler, document or preset injection",
  scope: "menu reachability, actual target opening, visible brush values and disclosure retention; not brush pixels, cloud save, asset insertion or clone/restore execution",
  boundaries: { desktopBubble: "No bubble action in the desktop More source list", mobileSummary: "The existing mobilePrimaryPaletteId=tool-properties policy hides and collapses sub-tools; collapsed palette bodies are not mounted" },
  contrast: experienceContrastPolicy,
};
await mkdir(path.join(output, "screenshots"), { recursive: true });
await writeFile(path.join(output, "plan.json"), JSON.stringify({ sourceEvidence, driverSha256, conditions, profiles, themes, cases: requestedCases, status: "prepared-not-executed" }, null, 2));
if (process.argv.includes("--plan")) { console.log(JSON.stringify({ output, status: "prepared-not-executed" })); process.exit(0); }

class Blocked extends Error {}
class NotProvided extends Error {}
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const results = [];
let page, current, activeCase;
let sequence = 0;
const visible = locator => locator.filter({ visible: true }).first();
const moreTrigger = () => visible(page.locator('[data-studio-clarity-more-trigger="true"][aria-controls="studio-drawing-clarity-more-menu"], [data-studio-clarity-more-trigger="true"][aria-controls="studio-drawing-clarity-mobile-menu"]'));
const inspector = () => visible(page.locator('#studio-inspector:not([inert])'));
const essentials = () => visible(page.locator('[data-studio-brush-essentials="true"]'));
const moreDialog = () => page.getByRole("dialog", { name: "원고 도구", exact: true });

async function step(kind, description, run) {
  const entry = { kind, description, status: "running", urlBefore: page.url() };
  activeCase.steps.push(entry);
  try { const value = await run(); entry.status = "done"; entry.urlAfter = page.url(); return value; }
  catch (error) { entry.status = "failed"; entry.error = String(error.message || error).slice(0, 1200); throw error; }
}
function check(condition, description, observed) {
  activeCase.checks.push({ description, passed: Boolean(condition), observed });
  if (!condition) throw new Error(description);
}
async function waitState(read, predicate, description, timeout = 12000) {
  const deadline = Date.now() + timeout;
  let value;
  do { value = await read(); if (predicate(value)) break; await page.waitForTimeout(75); } while (Date.now() < deadline);
  check(predicate(value), description, value);
  return value;
}
async function snapshot(name, scope = null) {
  const filename = `screenshots/${current.viewport}-${current.theme}-${String(++sequence).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: path.join(output, filename), animations: "disabled" });
  const metrics = await page.evaluate(measureExperienceClarity);
  const contrast = await auditExperienceContrast({ page, root, scope, label: name });
  activeCase.snapshots.push({ name, screenshot: filename, url: page.url(), metrics, contrast });
  return filename;
}
async function targetFacts(locator) {
  await locator.scrollIntoViewIfNeeded();
  return locator.evaluate(element => {
    const rect = element.getBoundingClientRect(), hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return { width: rect.width, height: rect.height, x: rect.x, y: rect.y, hittable: Boolean(hit && (hit === element || element.contains(hit))), label: element.getAttribute("aria-label") || element.textContent?.trim(), disabled: element.matches(":disabled,[aria-disabled=true]") };
  });
}
async function checkTarget(locator, name) {
  await locator.waitFor({ state: "visible" });
  const facts = await targetFacts(locator);
  check(facts.width >= 44 && facts.height >= 44 && facts.hittable && !facts.disabled, `${name}: 44px 실제 표시·조작 영역`, facts);
  return facts;
}
async function schematicFacts(locator) {
  await locator.waitFor({ state: "visible" });
  return locator.evaluate(svg => {
    const rect = svg.getBoundingClientRect(), box = svg.getBBox(), viewBox = svg.viewBox.baseVal;
    const shapes = [...svg.querySelectorAll("path,rect,circle,ellipse,line,polyline,polygon")].map(shape => {
      const bounds = shape.getBBox(), style = getComputedStyle(shape);
      return { kind: shape.localName, width: bounds.width, height: bounds.height, fill: style.fill, stroke: style.stroke, visible: style.display !== "none" && style.visibility === "visible" && Number(style.opacity) > 0 };
    });
    return { tool: svg.getAttribute("data-studio-tool-diagram"), strip: svg.getAttribute("data-studio-spacing-diagram"), previewKind: svg.getAttribute("data-preview-kind"),
      ariaHidden: svg.getAttribute("aria-hidden"), focusable: svg.getAttribute("focusable"), tabIndex: svg.getAttribute("tabindex"),
      visible: svg.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }), width: rect.width, height: rect.height,
      box: { width: box.width, height: box.height }, viewBox: { width: viewBox.width, height: viewBox.height }, shapes };
  });
}
function checkSchematic(fact, name) {
  check(fact.visible && fact.previewKind === "schematic" && fact.width > 0 && fact.height > 0 && fact.box.width > 0 && fact.box.height > 0 && fact.viewBox.width > 0 && fact.viewBox.height > 0
    && fact.shapes.some(shape => shape.visible && shape.width > 0 && shape.height > 0 && (shape.fill !== "none" || shape.stroke !== "none")), `${name}: 실제 도형과 0이 아닌 SVG 기하학`, fact);
  check(fact.ariaHidden === "true" && fact.focusable === "false" && (fact.tabIndex === null || Number(fact.tabIndex) < 0), `${name}: 행동 이름과 중복되지 않는 장식 도식`, fact);
}
async function readyEditor() {
  await visible(page.locator('[data-studio-editor="true"]')).waitFor({ state: "visible", timeout: 30000 });
  const canvas = visible(page.locator("[data-studio-canvas-viewport]"));
  await canvas.waitFor({ state: "visible", timeout: 30000 });
  const rect = await canvas.boundingBox();
  check(rect?.width > 100 && rect?.height > 100, "실제 원고 viewport 준비(획 렌더 성공 판정 아님)", rect);
  await waitState(() => canvas.getAttribute("data-studio-canvas-input-state"), value => value === "ready", "새 원고의 저장 확인 뒤 입력 준비", 30000);
}
async function freshEditor() {
  await step("navigate", "/create 실제 시작 화면", () => page.goto(new URL("/create", base).href, { waitUntil: "domcontentloaded", timeout: 45000 }));
  const start = page.locator('button[data-create-start-selection="draw"]');
  await start.waitFor({ state: "visible", timeout: 30000 });
  await step("click", "그리기로 새 로컬 원고 생성", () => start.click());
  await page.waitForURL(url => /\/studio\/(p\/[^/]+\/d\/[^/]+|work\/[^/]+\/canvas)/u.test(url.pathname), { timeout: 30000 });
  await readyEditor();
  current.appliedTheme = await page.locator("html").getAttribute("data-design-theme");
  check(current.appliedTheme === current.theme, "요청한 테마의 실제 적용", { requested: current.theme, actual: current.appliedTheme });
  current.createdDocumentUrl = page.url();
  await snapshot("fresh-local-document");
}
async function moreReadiness() {
  if (current.viewport === "mobile") {
    await visible(page.locator('[data-studio-drawing-clarity-mobile-header="true"]')).waitFor({ state: "visible", timeout: 20000 });
    await moreTrigger().waitFor({ state: "visible", timeout: 20000 });
    return;
  }
  if (await moreTrigger().isVisible()) return;
  const documentTrigger = visible(page.locator('[data-studio-document-popover-trigger="true"]'));
  await documentTrigger.waitFor({ state: "visible" });
  await step("click", "문서 메뉴의 정식 화면 구성 열기", () => documentTrigger.click());
  const full = visible(page.locator('[data-studio-density-option="full"]'));
  await full.waitFor({ state: "visible" });
  await step("click", "더보기가 제공되는 전체 화면 구성", () => full.click());
  await moreTrigger().waitFor({ state: "visible" });
  current.layoutForAudit = "full via document menu";
}
async function openMore() {
  await moreReadiness();
  const trigger = moreTrigger();
  await step("click", "현재 화면의 더보기", () => trigger.click());
  await moreDialog().waitFor({ state: "visible" });
  await waitState(() => moreDialog().evaluate(dialog => {
    const rect = dialog.getBoundingClientRect();
    return { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom, width: innerWidth, height: innerHeight };
  }), rect => rect.x >= 0 && rect.y >= 0 && rect.right <= rect.width && rect.bottom <= rect.height, "더보기 전체 프레임이 현재 viewport 안에 있음");
  return moreDialog();
}
async function clickDirect(id) {
  const dialog = await openMore();
  const card = dialog.locator(`[data-studio-drawing-shortcut="${id}"]`);
  if (!await card.count()) {
    activeCase.availability = await dialog.locator("[data-studio-drawing-shortcut]").evaluateAll(nodes => nodes.map(node => ({ id: node.getAttribute("data-studio-drawing-shortcut"), label: node.textContent?.trim() })));
    if (id === "bubble" && current.viewport === "desktop") throw new NotProvided(conditions.boundaries.desktopBubble);
    if (id === "brush" && current.viewport === "mobile") throw new Blocked("기존 brush.saved-library 명령의 가용 조건을 만족하지 않아 카드가 제공되지 않았습니다.");
    throw new Error(`필수 직접 행동이 없습니다: ${id}`);
  }
  await checkTarget(card, `더보기 ${id}`);
  await step("click", `원래 ${id} 행동 직접 실행`, () => card.click());
  await dialog.waitFor({ state: "hidden" });
  check(!await dialog.isVisible(), "더보기 native 화면 종료 확인");
}
async function layerDestination() {
  try {
    await inspector().waitFor({ state: "visible", timeout: 20000 });
    const tab = inspector().locator('[data-studio-inspector-primary-tab="layers"]');
    await waitState(() => tab.getAttribute("aria-selected"), value => value === "true", "실제 레이어 탭 선택 결과");
    await visible(page.locator('section[aria-label="전문 레이어 내비게이터"]')).waitFor({ state: "visible", timeout: 20000 });
  } catch (error) {
    activeCase.layerDestinationFailure = await page.evaluate(() => ({
      url: location.href, readyState: document.readyState,
      shellAttributes: [document.documentElement, document.querySelector("#studio-app-shell")].filter(Boolean).map(element => ({ id: element.id, attributes: Object.fromEntries([...element.attributes].filter(attr => attr.name.startsWith("data-")).map(attr => [attr.name, attr.value])) })),
      panels: [...document.querySelectorAll('#studio-inspector, [role="dialog"], dialog[open], [data-studio-sheet-id], [aria-busy="true"], [role="status"], [data-testid*="loading"], [data-testid*="skeleton"]')].map(element => {
        const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
        return { tag: element.tagName, id: element.id, attributes: Object.fromEntries([...element.attributes].filter(attr => /^(data-|aria-|role$|inert$|hidden$|open$)/u.test(attr.name)).map(attr => [attr.name, attr.value])),
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, display: style.display, visibility: style.visibility, opacity: style.opacity, pointerEvents: style.pointerEvents,
          inertAncestor: Boolean(element.closest("[inert]")), text: element.textContent?.trim().slice(0, 240) };
      }),
    })).catch(readError => ({ readError: String(readError.message || readError) }));
    throw error;
  }
}
async function cardJourney(id) {
  await clickDirect(id);
  let contrastScope = null;
  if (id === "layers") { await layerDestination(); contrastScope = inspector(); }
  else if (id === "bubble") {
    contrastScope = visible(page.locator('[data-studio-bubble-library="true"]'));
    await contrastScope.waitFor({ state: "visible", timeout: 20000 });
  }
  else if (id === "assets") {
    const workspace = visible(page.locator('[data-studio-unified-asset-workspace="true"]'));
    await workspace.waitFor({ state: "visible", timeout: 20000 });
    await workspace.getByRole("searchbox", { name: "소재 통합 검색", exact: true }).waitFor({ state: "visible" });
    contrastScope = workspace;
    activeCase.limit = "실제 통합 소재 작업 공간과 검색 접근만 검증. API 503 fixture에서 소재 생성·삽입·업로드 성공은 주장하지 않음.";
  } else if (current.viewport === "mobile") {
    const manager = visible(page.locator('[data-studio-sheet-id="brushes"][role="dialog"]'));
    await visible(manager.locator('[data-studio-brush-library-scope="saved"]')).waitFor({ state: "visible", timeout: 20000 });
    activeCase.limit = "별도 내 브러시 라이브러리와 실제 닫기·More 초점 복귀. 기본 설정 sheet 및 current-summary 관리와 구분.";
    await snapshot("direct-brush-target", manager);
    const close = manager.getByRole("button", { name: "브러시 관리 닫기", exact: true });
    await checkTarget(close, "내 브러시 관리 닫기");
    await step("click", "저장 브러시 라이브러리의 정식 닫기", () => close.click());
    await manager.waitFor({ state: "hidden" });
    await waitState(() => moreTrigger().evaluate(element => document.activeElement === element), Boolean, "라이브러리를 닫은 뒤 현재 실제 More 트리거로 초점 복귀");
  } else {
    const dock = visible(page.locator('#studio-drawing-clarity-panel-brush [data-studio-brush-workbench-dock="true"]'));
    await dock.waitFor({ state: "visible", timeout: 20000 });
    await dock.getByRole("heading", { name: "브러시 라이브러리", exact: true }).waitFor({ state: "visible" });
    contrastScope = dock;
    activeCase.limit = "기존 clarity.open(brush)의 브러시 작업 패널 접근. 별도 속성 인스펙터와 구분.";
  }
  await snapshot(id === "brush" && current.viewport === "mobile" ? "brush-library-closed" : `direct-${id}-target`, contrastScope);
}
async function browseMore() {
  const dialog = await openMore();
  activeCase.cards = await dialog.locator("[data-studio-drawing-shortcut]").filter({ visible: true }).evaluateAll(nodes => nodes.map(node => ({ id: node.getAttribute("data-studio-drawing-shortcut"), text: node.textContent?.trim() })));
  const requiredCards = current.viewport === "desktop" ? ["brush", "layers", "assets"] : ["layers", "bubble", "assets"];
  check(requiredCards.every(id => activeCase.cards.some(card => card.id === id)), "viewport의 원래 제공 행동이 첫 화면에 있음", activeCase.cards);
  for (const card of activeCase.cards) {
    const button = dialog.locator(`[data-studio-drawing-shortcut="${card.id}"]`);
    await checkTarget(button, `${card.id} 카드`);
    const diagram = button.locator(`svg[data-studio-tool-diagram="${card.id}"]`);
    check(await diagram.count() === 1, `${card.id}: 해당 도구의 기능 도식 한 개`);
    card.diagram = await schematicFacts(diagram);
    check(card.diagram.tool === card.id && Boolean(card.text?.trim()), `${card.id}: 도식 종류와 실제 행동 이름 일치`, card.diagram);
    checkSchematic(card.diagram, `${card.id} 도구`);
  }
  await snapshot("direct-tools", dialog);
  const all = dialog.locator("details.studio-drawing-all-tools"), summary = all.locator(":scope > summary");
  check(!await all.evaluate(element => element.open), "전체 분류는 기본 접힘");
  await checkTarget(summary, "모든 원고 도구");
  await step("click", "모든 원고 도구 펼치기", () => summary.click());
  await waitState(() => all.evaluate(element => element.open), Boolean, "전체 분류가 실제로 열림");
  activeCase.categories = [];
  for (const id of ["document", "drawing", "output", "workspace"]) {
    const category = dialog.locator(`[data-drawing-task-category="${id}"]`);
    await step("click", `${id} 분류`, () => category.click());
    const heading = dialog.locator(".studio-drawing-task-category-heading h3");
    await waitState(() => heading.evaluate(element => element === document.activeElement), Boolean, "분류 제목으로 초점 이동");
    const actions = await dialog.locator("[data-studio-clarity-action]").filter({ visible: true }).evaluateAll(nodes => nodes.map(node => ({ id: node.getAttribute("data-studio-clarity-action"), label: node.textContent?.trim() })));
    activeCase.categories.push({ id, actions, scope: "visible-menu-reachability-only" });
    check(actions.length > 0, "분류 안에 원래 행동이 존재", { id, actions });
    await snapshot(`category-${id}`, dialog);
    await step("click", "분류 목록으로 돌아가기", () => dialog.getByRole("button", { name: "원고 도구 분류로 돌아가기", exact: true }).click());
    await waitState(() => category.evaluate(element => element === document.activeElement), Boolean, "접힌 영역을 다시 열어 원래 분류에 초점 복귀");
  }
  const expected = current.viewport === "desktop"
    ? ["layers", "brush", "pages", "preview", "assets", "export", "team", "all", "search", "windows", "help", "view", "status"]
    : ["pages", "layers", "history", "bubble", "assets", "export", "all", "expanded", "team", "windows", "help", "device", "view", "engine", "status"];
  const exposed = activeCase.categories.flatMap(category => category.actions.map(action => action.id));
  check(expected.every(id => exposed.includes(id)), "원래 필수 More 행동을 모든 분류에서 계속 찾을 수 있음", { expected, exposed });
  const search = dialog.getByRole("searchbox", { name: "원고 명령 검색", exact: true });
  await step("fill", "결과 없는 검색", () => search.fill("시각감사없는도구987"));
  await dialog.getByText("일치하는 도구나 필터가 없어요.", { exact: true }).waitFor({ state: "visible" });
  await step("key", "더보기 취소", () => page.keyboard.press("Escape"));
  await dialog.waitFor({ state: "hidden" });
  await waitState(() => moreTrigger().evaluate(element => document.activeElement === element), Boolean, "Escape 후 실제 더보기 트리거 초점 복귀");
  const reopened = await openMore();
  await step("fill", "분류를 열지 않고 레이어 검색", () => reopened.getByRole("searchbox", { name: "원고 명령 검색", exact: true }).fill("레이어"));
  const result = reopened.locator('[data-studio-clarity-action="layers"]');
  await result.waitFor({ state: "visible" });
  await step("click", "검색 결과의 원래 레이어 행동", () => result.click());
  await reopened.waitFor({ state: "hidden" });
  await layerDestination();
  await snapshot("searched-layer-target", inspector());
}
async function openBrushProperties() {
  const pen = visible(page.locator('[data-studio-rail-tool-id="pen"]'));
  if (await pen.isVisible() && await pen.getAttribute("aria-pressed") !== "true") await step("click", "화면에 제공된 공식 펜 도구", () => pen.click());
  await clickDirect("layers");
  await layerDestination();
  const properties = inspector().locator('[data-studio-inspector-primary-tab="properties"]');
  await properties.waitFor({ state: "visible" });
  await step("click", "작업 패널의 도구 속성", () => properties.click());
  const drawing = visible(page.locator('[data-testid="studio-inspector-context-drawing-panel"]'));
  await drawing.waitFor({ state: "visible", timeout: 20000 });
  const popup = visible(page.locator('[data-studio-drawing-palette-icon-trigger="tool-properties"]'));
  if (await popup.isVisible() && await popup.getAttribute("aria-expanded") !== "true") await step("click", "도구 속성의 정식 팝업", () => popup.click());
  await essentials().waitFor({ state: "visible", timeout: 20000 });
}
async function brushValues() {
  return { size: await essentials().getByRole("slider", { name: "브러시 크기", exact: true }).inputValue(), opacity: await essentials().getByRole("slider", { name: "브러시 불투명도", exact: true }).inputValue() };
}
async function brushControls() {
  await openBrushProperties();
  const size = essentials().getByRole("slider", { name: "브러시 크기", exact: true });
  const opacity = essentials().getByRole("slider", { name: "브러시 불투명도", exact: true });
  await checkTarget(size, "브러시 크기 range"); await checkTarget(opacity, "브러시 불투명도 range");
  activeCase.before = await brushValues();
  check(Number.isFinite(Number(activeCase.before.size)) && Number(activeCase.before.size) > 0 && Number.isFinite(Number(activeCase.before.opacity)), "실제 현재 숫자 읽기", activeCase.before);
  const preset = essentials().getByRole("button", { name: "브러시 크기 15px", exact: true });
  await step("click", "굵기 기호와 숫자 15px 선택", () => preset.click());
  await waitState(() => size.inputValue(), value => Number(value) === 15, "프리셋이 실제 크기 range에 반영");
  check(await preset.getAttribute("aria-pressed") === "true", "선택한 실제 크기 강조");
  const moreSizes = essentials().locator('[data-studio-brush-more-sizes="true"]');
  await step("click", "더 많은 크기 펼치기", () => moreSizes.locator(":scope > summary").click());
  await step("click", "추가 크기 80px 선택", () => moreSizes.getByRole("button", { name: "브러시 크기 80px", exact: true }).click());
  await waitState(() => size.inputValue(), value => Number(value) === 80, "숨겨 두었던 추가 프리셋의 실제 반영");
  await snapshot("brush-more-sizes", essentials());
  await step("click", "추가 크기 접기", () => moreSizes.locator(":scope > summary").click());
  await step("click", "키보드 조절의 시작 크기 15px", () => preset.click());
  await size.scrollIntoViewIfNeeded(); await size.focus();
  await step("key", "크기 range ArrowRight", () => size.press("ArrowRight"));
  await waitState(() => size.inputValue(), value => Number(value) === 16, "실제 키보드로 크기 15→16");
  await opacity.scrollIntoViewIfNeeded(); await opacity.focus();
  await step("key", "불투명도 range End", () => opacity.press("End"));
  await waitState(() => opacity.inputValue(), value => Number(value) === 100, "불투명도 최대값 100%");
  await step("key", "불투명도 range ArrowLeft", () => opacity.press("ArrowLeft"));
  await waitState(() => opacity.inputValue(), value => Number(value) === 99, "실제 키보드로 불투명도 100→99%");
  check(await size.getAttribute("aria-valuetext") === "16px" && await opacity.getAttribute("aria-valuetext") === "99%", "접근성 값과 실제 px/%가 같음");
  await snapshot("brush-basic-values", essentials());
  const precision = visible(page.locator('[data-studio-brush-precision="true"]'));
  const precisionSummary = precision.locator(":scope > summary");
  await checkTarget(precisionSummary, "질감·촉 설정");
  check(!await precision.evaluate(element => element.open), "정밀 조절 기본 접힘");
  await step("click", "질감·촉 설정 펼치기", () => precisionSummary.click());
  const tilt = precision.getByRole("slider", { name: "기울기 폭", exact: true });
  await tilt.waitFor({ state: "visible" }); await tilt.scrollIntoViewIfNeeded(); await tilt.focus();
  await step("key", "기울기 폭 End", () => tilt.press("End"));
  await waitState(() => tilt.inputValue(), value => Number(value) === 90, "정밀 설정 실제 최대값");
  await step("key", "기울기 폭 ArrowLeft", () => tilt.press("ArrowLeft"));
  await waitState(() => tilt.inputValue(), value => Number(value) === 89, "정밀 설정 실제 변경");
  const comparison = precision.locator('[data-studio-brush-texture-comparison="true"]');
  await comparison.waitFor({ state: "visible", timeout: 20000 });
  const inspection = comparison.locator('details[data-studio-brush-spacing-inspection="true"]'), inspectionSummary = inspection.locator(":scope > summary");
  const readSpacing = async () => ({
    display: (await comparison.locator('output[aria-label="도식 간격"]').textContent())?.trim(),
    selected: await comparison.locator('[data-studio-brush-spacing-preset][aria-pressed="true"]').evaluateAll(nodes => nodes.map(node => node.getAttribute("data-studio-brush-spacing-preset"))),
    brush: await brushValues(), tilt: await tilt.inputValue(),
  });
  const settingsBeforeSpacing = { ...await brushValues(), tilt: await tilt.inputValue() };
  activeCase.spacingPresets = [];
  for (const [id, percent] of [["dense", 10], ["balanced", 18], ["textured", 26]]) {
    const button = comparison.locator(`[data-studio-brush-spacing-preset="${id}"]`);
    await checkTarget(button, `간격 ${percent}% 프리셋`);
    const diagram = await schematicFacts(button.locator('svg[data-studio-spacing-diagram]'));
    checkSchematic(diagram, `간격 ${percent}%`);
    await step("click", `도식으로 간격 ${percent}% 선택`, () => button.click());
    const value = await waitState(readSpacing, result => result.display === `${percent}%` && result.selected.length === 1 && result.selected[0] === id, "간격 프리셋과 실제 표시 값·선택 상태 일치");
    check(JSON.stringify({ ...value.brush, tilt: value.tilt }) === JSON.stringify(settingsBeforeSpacing), "간격 선택으로 기존 크기·불투명도·기울기를 바꾸지 않음", value);
    activeCase.spacingPresets.push({ id, percent, diagram, value });
  }
  activeCase.spacingBoundary = "이 인스펙터의 간격은 공유 설정의 output·preset pressed로 확인. 별도 간격 range 및 원고 획 렌더 성공은 검증하지 않음.";
  const appliedSpacing = await readSpacing();
  check(!await inspection.evaluate(element => element.open), "확대·계산은 기본 접힘");
  await checkTarget(inspectionSummary, "확대·계산 보기");
  await step("click", "확대·계산 실제 summary 펼치기", () => inspectionSummary.click());
  await waitState(() => inspection.evaluate(element => element.open), Boolean, "확대·계산 펼침 상태 반영");
  const tabs = inspection.locator("[data-studio-texture-strip-tab]");
  await tabs.first().waitFor({ state: "visible", timeout: 20000 });
  const zoom = inspection.locator('[data-studio-texture-strip-tab="zoom-250"]');
  await step("click", "250% 간격 도식 조회", () => zoom.click());
  await waitState(() => zoom.getAttribute("aria-selected"), value => value === "true", "250% 조회 탭 선택");
  check(JSON.stringify(await readSpacing()) === JSON.stringify(appliedSpacing), "확대 조회만으로 적용 간격·기존 브러시 값을 바꾸지 않음");
  const tab = tabs.last(), tabId = await tab.getAttribute("data-studio-texture-strip-tab");
  await step("click", "실제 질감 비교 샘플 배율 선택", () => tab.click());
  await waitState(() => tab.getAttribute("aria-selected"), value => value === "true", "실제 샘플 배율 상태 변경");
  check(JSON.stringify(await readSpacing()) === JSON.stringify(appliedSpacing), "긴 획 조회도 적용 설정을 보존");
  await step("click", "확대·계산 접기", () => inspectionSummary.click());
  check(!await inspection.evaluate(element => element.open), "확대·계산 실제 접힘");
  await step("click", "확대·계산 다시 열기", () => inspectionSummary.click());
  await tab.waitFor({ state: "visible" });
  check(await tab.getAttribute("aria-selected") === "true" && JSON.stringify(await readSpacing()) === JSON.stringify(appliedSpacing), "조회 접기·재열기에서 선택과 적용 설정 보존");
  activeCase.changed = { ...await brushValues(), tilt: await tilt.inputValue(), textureStrip: tabId, spacing: await readSpacing() };
  await snapshot("brush-precision-expanded", precision);
  await step("click", "질감·촉 설정 접기", () => precisionSummary.click());
  check(!await precision.evaluate(element => element.open), "정밀 조절을 실제로 접음");
  await step("click", "질감·촉 설정 다시 열기", () => precisionSummary.click());
  await tab.waitFor({ state: "visible" });
  activeCase.reopened = { ...await brushValues(), tilt: await tilt.inputValue(), textureStrip: await precision.locator('[data-studio-texture-strip-tab][aria-selected="true"]').getAttribute("data-studio-texture-strip-tab"), spacing: await readSpacing() };
  check(JSON.stringify(activeCase.reopened) === JSON.stringify(activeCase.changed), "기본 값·정밀 값·샘플 선택을 접기 후 그대로 유지", { before: activeCase.changed, after: activeCase.reopened });
  await snapshot("brush-precision-retained", precision);
}
async function brushManagement() {
  await openBrushProperties();
  if (current.viewport === "mobile") {
    activeCase.observed = await page.locator('[data-studio-drawing-palette="sub-tools"]').evaluateAll(nodes => nodes.map(element => ({ display: getComputedStyle(element).display, collapsed: element.getAttribute("data-studio-drawing-palette-collapsed"), summaryPresent: Boolean(element.querySelector('[data-studio-inspector-brush-summary="true"]')) })));
    if (!await visible(page.locator('[data-studio-inspector-brush-summary="true"]')).isVisible()) {
      if (activeCase.observed.some(item => item.display === "none" && item.collapsed === "true" && !item.summaryPresent)) throw new NotProvided(conditions.boundaries.mobileSummary);
      throw new Blocked("phone의 펜 요약 준비 및 기존 숨김 정책 DOM을 확정할 수 없습니다. 관리 접근 성공으로 세지 않습니다.");
    }
  }
  const propertiesTrigger = visible(page.locator('[data-studio-drawing-palette-icon-trigger="tool-properties"]'));
  if (await propertiesTrigger.isVisible() && await propertiesTrigger.getAttribute("aria-expanded") === "true") await step("click", "도구 속성 팝업을 정식 트리거로 닫기", () => propertiesTrigger.click());
  const subTools = visible(page.locator('[data-studio-drawing-palette-icon-trigger="sub-tools"]'));
  if (await subTools.isVisible()) await step("click", "서브 도구 정식 팝업", () => subTools.click());
  else {
    const expand = visible(page.getByRole("button", { name: "서브 도구 펼치기", exact: true }));
    if (await expand.isVisible()) await step("click", "서브 도구 펼치기", () => expand.click());
  }
  const summary = visible(page.locator('[data-studio-inspector-brush-summary="true"]'));
  await summary.waitFor({ state: "visible", timeout: 20000 });
  const details = summary.locator('[data-studio-brush-features="true"]');
  check(!await details.evaluate(element => element.open), "브러시 관리는 기본 접힘");
  await step("click", "브러시 정보·관리 펼치기", () => details.locator(":scope > summary").click());
  for (const selector of ["[data-studio-preset-clone-action=true]", "[data-studio-preset-restore-action=true]"]) await checkTarget(summary.locator(selector), "기존 관리 행동");
  activeCase.scope = "Visible management access only: clone/restore were not executed.";
  activeCase.summary = await summary.evaluate(element => ({ text: element.textContent?.trim(), capturedSamples: [...element.querySelectorAll('img[data-studio-brush-preview-kind="captured-stroke"]')].map(img => ({ src: img.currentSrc || img.src, loaded: img.complete && img.naturalWidth > 0 })), metadataState: element.querySelector("[data-studio-brush-metadata-state]")?.getAttribute("data-studio-brush-metadata-state") }));
  await snapshot("brush-management-access", summary);
  await step("click", "브러시 관리 접기", () => details.locator(":scope > summary").click());
  check(!await details.evaluate(element => element.open), "브러시 관리를 다시 접음");
}

let browser;
let driverFailure = null;
try {
  browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
  for (const profile of profiles) for (const theme of themes) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: "ko-KR", colorScheme: theme === "dark" ? "dark" : "light", reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
    current = { viewport: profile.name, theme, cases: [], pageErrors: [], consoleErrors: [], blockedRequests: [], fixtureResponses: {} }; results.push(current);
    await context.addInitScript(selectedTheme => {
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: selectedTheme, studioPreference: selectedTheme }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      localStorage.setItem("toonstudio:site-experience:v1", "vivid"); sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    }, theme);
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== base.origin || !["GET", "HEAD"].includes(request.method())) {
        if (current.blockedRequests.length < 100) current.blockedRequests.push({ path: url.pathname, method: request.method(), external: url.origin !== base.origin });
        return route.abort();
      }
      const fixture = experienceAuditApiFixture(url.pathname);
      if (fixture) { const key = `${fixture.status} ${url.pathname}`; current.fixtureResponses[key] = (current.fixtureResponses[key] || 0) + 1; return route.fulfill(fixture); }
      return route.continue();
    });
    await context.routeWebSocket("**", socket => socket.close());
    page = await context.newPage(); page.setDefaultTimeout(15000);
    page.on("pageerror", error => current.pageErrors.push({ case: activeCase?.id, url: page.url(), error: error.message.slice(0, 1000) }));
    page.on("console", message => { if (message.type() === "error" && current.consoleErrors.length < 100) current.consoleErrors.push({ case: activeCase?.id, error: message.text().slice(0, 600) }); });
    async function runCase(id, fn, reload = true) {
      activeCase = { id, status: "running", steps: [], checks: [], snapshots: [] }; current.cases.push(activeCase);
      try {
        if (reload) { await step("navigate", "같은 정상 생성 원고 재진입(이전 실패와 분리)", () => page.goto(current.createdDocumentUrl, { waitUntil: "domcontentloaded", timeout: 45000 })); await readyEditor(); }
        await fn(); activeCase.status = "pass";
      } catch (error) {
        activeCase.status = error instanceof NotProvided ? "not-provided" : error instanceof Blocked ? "blocked" : "fail";
        activeCase.error = String(error.message || error).slice(0, 1500);
        try { await snapshot(`${id.replaceAll(".", "-")}-${activeCase.status}`); } catch (captureError) { activeCase.captureError = String(captureError.message || captureError); }
      }
      activeCase.functionalStatus = activeCase.status;
      activeCase.contrast = summarizeExperienceContrast(activeCase.snapshots.map(entry => entry.contrast));
      if (activeCase.contrast.failed) { activeCase.status = "fail"; activeCase.error ||= "실제 UI의 텍스트 대비 위반 또는 대비 검사 오류가 관측됨"; }
    }
    try {
      await runCase("setup", freshEditor, false);
      for (const id of requestedCases) {
        if (!current.createdDocumentUrl) { current.cases.push({ id, status: "not-run", reason: "정상 새 원고 생성 준비 실패" }); continue; }
        await runCase(id, id === "more.browse" ? browseMore : id === "brush.controls" ? brushControls : id === "brush.management" ? brushManagement : () => cardJourney(id.slice(5)));
      }
    } finally { await context.close(); await writeFile(path.join(output, `${profile.name}-${theme}.json`), JSON.stringify({ sourceEvidence, driverSha256, ...current }, null, 2)); }
  }
} catch (error) { driverFailure = String(error.message || error).slice(0, 1500); }
finally {
  try { await browser?.close(); } catch (error) { driverFailure ??= String(error.message || error).slice(0, 1500); }
  const cases = results.flatMap(result => result.cases);
  const statuses = ["pass", "fail", "blocked", "not-provided", "not-run"];
  const counts = Object.fromEntries(statuses.map(status => [status, cases.filter(item => item.id !== "setup" && item.status === status).length]));
  const setupCounts = Object.fromEntries(statuses.map(status => [status, cases.filter(item => item.id === "setup" && item.status === status).length]));
  const contrast = summarizeExperienceContrast(cases.flatMap(item => (item.snapshots || []).map(entry => entry.contrast)));
  const failed = Boolean(driverFailure || counts.fail || setupCounts.fail || results.some(result => result.pageErrors.length));
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ sourceEvidence, driverSha256, conditions, plannedUiCases: profiles.length * themes.length * requestedCases.length, setupCases: profiles.length * themes.length, counts, setupCounts, contrast, results, driverFailure, catalogCommandsProven: 0, status: failed ? "fail" : counts.blocked || counts["not-provided"] || counts["not-run"] || contrast.status !== "pass" ? "completed-with-boundaries" : "pass" }, null, 2));
  if (failed) process.exitCode = 1;
}
