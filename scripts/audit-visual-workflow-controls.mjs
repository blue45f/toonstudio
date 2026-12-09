#!/usr/bin/env node
/** 실제 UI로 가이드와 내보내기를 점검한다. 서버 기능·파일 생성 성공으로 확대하지 않는다. */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";
import { measureExperienceClarity } from "./lib/experience-clarity-metrics.mjs";
import { auditExperienceContrast, experienceContrastPolicy, summarizeExperienceContrast } from "./lib/experience-contrast-audit.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["http:", "https:"].includes(base.protocol) || !["localhost", "127.0.0.1"].includes(base.hostname) || base.username || base.password) throw new Error("자격증명 없는 loopback 서버만 허용합니다.");
const phase = process.env.AUDIT_PHASE || "after";
if (!["before", "after"].includes(phase)) throw new Error("AUDIT_PHASE는 before 또는 after입니다.");
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, `.qa/visual-workflow-${phase}`));
const motion = process.env.AUDIT_MOTION || "reduce";
if (!["reduce", "no-preference"].includes(motion)) throw new Error("AUDIT_MOTION은 reduce 또는 no-preference입니다.");
const allProfiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }, { name: "landscape", width: 812, height: 375 }];
const routes = [
  { id: "integrations", route: "/integrations", guide: "integrations-motion-guide" },
  { id: "devices", route: "/devices", guide: "devices-motion-guide" },
  { id: "manual", route: "/studio/manual", guide: "manual-motion-guide" },
  { id: "benchmarks", route: "/about/technology/benchmarks", guide: "benchmarks-motion-guide" },
  { id: "discover", route: "/discover", guide: "discover-story-guide" },
  { id: "market", route: "/market/browse", guide: "market-browse-guide" },
  { id: "bg3d", route: "/studio/bg3d", guide: "bg3d-staging-guide" },
  { id: "export", route: "/create" },
];
function selectValues(raw, choices, label) {
  const values = [...new Set(raw.split(",").map(value => value.trim()).filter(Boolean))];
  if (!values.length || values.some(value => !choices.includes(value))) throw new Error(`${label}: ${choices.join(",")}`);
  return values;
}
const requestedProfiles = selectValues(process.env.AUDIT_VIEWPORTS || "desktop,mobile", allProfiles.map(profile => profile.name), "AUDIT_VIEWPORTS");
const profiles = allProfiles.filter(profile => requestedProfiles.includes(profile.name));
const requestedRoutes = selectValues(process.env.AUDIT_ROUTES || routes.map(route => route.id).join(","), routes.flatMap(route => [route.id, route.route]), "AUDIT_ROUTES");
const targets = routes.filter(route => requestedRoutes.includes(route.id) || requestedRoutes.includes(route.route));
const themes = selectValues(process.env.AUDIT_THEMES || "light", ["light", "dark", "contrast"], "AUDIT_THEMES");
if (!process.env.AUDIT_SOURCE_MANIFEST && execFileSync("git", ["status", "--porcelain=v1", "--untracked-files=all", "--", "apps/web", "packages"], { cwd: root, encoding: "utf8" }).trim()) throw new Error("미커밋 제품에는 AUDIT_SOURCE_MANIFEST가 필요합니다.");
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const conditions = {
  phase, reducedMotion: motion, gpu: "disabled", locale: "ko-KR", concurrency: "one browser, one active page",
  authentication: "fresh isolated guest; no successful-auth fixture", api: "GET/HEAD guest session; other API reads 503",
  safety: "external origins, non-GET/HEAD HTTP and WebSockets blocked; no handler, store or document injection",
  scope: "guide reachability, native disclosure/step selection, clipped artwork geometry; local export setting and preview only",
  exclusions: "no cloud save, provider connection, publishing, download bytes or full 3D rendering proof",
  measurements: "same visible-text/control/height measurements before and after; media area clips ancestor overflow, including aria-hidden artwork",
  contrast: experienceContrastPolicy,
};
await mkdir(path.join(output, "screenshots"), { recursive: true });
await writeFile(path.join(output, "plan.json"), JSON.stringify({ sourceEvidence, driverSha256, conditions, profiles, themes, targets, status: "prepared-not-executed" }, null, 2));
if (process.argv.includes("--plan")) { console.log(JSON.stringify({ output, status: "prepared-not-executed" })); process.exit(0); }

class Blocked extends Error {}
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const results = [];
let browser, page, current, driverFailure = null;
const visible = locator => locator.filter({ visible: true }).first();
function check(passed, description, observed) {
  current.checks.push({ description, passed: Boolean(passed), observed });
  if (!passed) throw new Error(description);
}
async function step(description, action) {
  const entry = { description, status: "running", urlBefore: page.url() }; current.steps.push(entry);
  try { const result = await action(); entry.status = "done"; entry.urlAfter = page.url(); return result; }
  catch (error) { entry.status = "failed"; entry.error = String(error.message || error).slice(0, 1200); throw error; }
}
async function waitState(read, predicate, description, timeout = 12000) {
  const deadline = Date.now() + timeout;
  let value;
  do { value = await read(); if (predicate(value)) break; await page.waitForTimeout(100); } while (Date.now() < deadline);
  check(predicate(value), description, value);
  return value;
}

// 브라우저에서 읽기만 한다. aria-hidden 그림도 실제 보이면 면적에 포함한다.
function scopedFacts(element) {
  const shown = node => {
    if (node.closest("[hidden],.sr-only")) return false;
    for (let parent = node; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      if (parent.tagName === "DETAILS" && !parent.open && !parent.querySelector(":scope > summary")?.contains(node)) return false;
    }
    return true;
  };
  const rectOf = node => { const rect = node.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }; };
  const clipped = (rect, node) => {
    let left = Math.max(0, rect.left), top = Math.max(0, rect.top), right = Math.min(innerWidth, rect.right), bottom = Math.min(innerHeight, rect.bottom);
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent), bounds = parent.getBoundingClientRect();
      if (/hidden|clip|scroll|auto/u.test(style.overflowX)) { left = Math.max(left, bounds.left); right = Math.min(right, bounds.right); }
      if (/hidden|clip|scroll|auto/u.test(style.overflowY)) { top = Math.max(top, bounds.top); bottom = Math.min(bottom, bounds.bottom); }
    }
    return { left, top, right, bottom, area: Math.max(0, right - left) * Math.max(0, bottom - top) };
  };
  const text = [], viewportText = [], walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode, parent = node.parentElement, value = node.textContent?.replace(/\s+/gu, " ").trim();
    if (!parent || !value || !shown(parent) || parent.closest("script,style,noscript")) continue;
    text.push(value);
    const range = document.createRange(); range.selectNodeContents(node);
    if ([...range.getClientRects()].some(rect => clipped(rect, parent).area > 0)) viewportText.push(value);
  }
  const controls = [...element.querySelectorAll("button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab]")].filter(shown).map(node => {
    const rect = rectOf(node);
    return { tag: node.tagName, name: node.getAttribute("aria-label") || node.textContent?.trim(), rect, viewportArea: clipped(rect, node).area, disabled: node.matches(":disabled,[aria-disabled=true]") };
  });
  const media = [...element.querySelectorAll("img,video,canvas")].filter(shown).map(node => {
    const rect = rectOf(node), clip = clipped(rect, node);
    return { tag: node.tagName, rect, clipped: clip, source: node.currentSrc || node.getAttribute("src"), loaded: node.tagName === "IMG" ? node.complete && node.naturalWidth > 0 : null, naturalWidth: node.naturalWidth ?? null, naturalHeight: node.naturalHeight ?? null };
  });
  return { text: { all: text.join(" "), characters: text.join(" ").length, viewport: viewportText.join(" "), viewportCharacters: viewportText.join(" ").length }, controls, visibleControlCount: controls.length, viewportControlCount: controls.filter(control => control.viewportArea > 0).length, rect: rectOf(element), media, mediaAreaSum: media.reduce((sum, item) => sum + item.clipped.area, 0), overflowPixels: Math.max(0, document.documentElement.scrollWidth - innerWidth), scopeOverflowPixels: Math.max(0, element.scrollWidth - element.clientWidth) };
}
async function snapshot(name, locator = null) {
  const filename = `screenshots/${current.id}-${current.viewport}-${current.theme}-${current.snapshots.length + 1}-${name}.png`;
  await page.screenshot({ path: path.join(output, filename), animations: "disabled" });
  const entry = { name, screenshot: filename, url: page.url(), pageMetrics: await page.evaluate(measureExperienceClarity) };
  if (locator && await locator.count()) entry.scope = await locator.evaluate(scopedFacts);
  entry.contrast = await auditExperienceContrast({ page, root, scope: locator, label: name });
  current.snapshots.push(entry);
  return entry;
}
async function targetFacts(locator) {
  await locator.scrollIntoViewIfNeeded();
  return locator.evaluate(element => {
    const rect = element.getBoundingClientRect(), hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, hittable: Boolean(hit && (hit === element || element.contains(hit))), disabled: element.matches(":disabled,[aria-disabled=true]") };
  });
}
async function checkTarget(locator, name) {
  await locator.waitFor({ state: "visible" });
  const facts = await targetFacts(locator);
  check(facts.width >= 44 && facts.height >= 44 && facts.hittable && !facts.disabled, `${name}: 실제 44px 조작 영역`, facts);
}
async function openAncestors(locator) {
  for (let depth = 0; depth < 8; depth += 1) {
    const ancestors = locator.locator("xpath=ancestor::details[not(@open)]");
    if (!await ancestors.count()) return;
    const summary = ancestors.first().locator(":scope > summary");
    await step("닫힌 상위 설명을 실제 summary로 펼침", () => summary.click());
  }
  throw new Error("설명의 닫힌 상위 구조가 8단계를 넘습니다.");
}
async function visibleBlockers() {
  return page.locator('[role="alert"],[role="alertdialog"],[data-studio-graphics-recovery], [data-studio-character-graphics-recovery="true"]').filter({ visible: true }).evaluateAll(nodes => nodes.map(node => ({ role: node.getAttribute("role"), text: node.innerText?.slice(0, 800) })));
}
async function storyboardFacts(guide) {
  return guide.locator("[data-storyboard-frame]").evaluateAll(frames => frames.map(frame => {
    const image = frame.querySelector("img"), rect = frame.getBoundingClientRect(), imageRect = image?.getBoundingClientRect();
    return { index: Number(frame.getAttribute("data-storyboard-frame")), decorative: frame.getAttribute("aria-hidden") === "true", loaded: Boolean(image?.complete && image.naturalWidth > 0), src: image?.currentSrc || image?.src, naturalWidth: image?.naturalWidth, naturalHeight: image?.naturalHeight, frame: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, image: imageRect ? { x: imageRect.x, y: imageRect.y, width: imageRect.width, height: imageRect.height } : null, transform: image ? getComputedStyle(image).transform : null };
  }));
}
function validFrame(frame) {
  return frame.loaded && frame.frame.width > 0 && frame.frame.height > 0 && frame.image
    && Math.abs(frame.image.width - frame.frame.width * 3) < 2
    && Math.abs(frame.image.height - frame.frame.height) < 2
    && Math.abs(frame.image.x - (frame.frame.x - frame.index * frame.frame.width)) < 2
    && Math.abs(frame.image.y - frame.frame.y) < 2;
}

async function guideJourney(target) {
  await step("실제 가이드 라우트 열기", () => page.goto(new URL(target.route, base).href, { waitUntil: "domcontentloaded", timeout: 45000 }));
  const guide = page.locator(`#${target.guide}[data-page-motion-explainer="true"]`);
  if (target.id === "bg3d") {
    const entry = page.locator('[data-testid="bg3d-motion-guide-disclosure"] > summary');
    try { await entry.waitFor({ state: "visible", timeout: 30000 }); }
    catch (error) { current.blockers = await visibleBlockers(); throw new Blocked(`3D 가이드의 실제 진입이 제공되지 않음: ${JSON.stringify(current.blockers)}; ${error.message.slice(0, 300)}`); }
    await snapshot("route-initial");
    await step("3D 화면의 가이드 summary 열기", () => entry.click());
  }
  await guide.waitFor({ state: "attached", timeout: 30000 });
  if (target.id !== "bg3d") await snapshot("route-initial", guide);
  await openAncestors(guide);
  await guide.waitFor({ state: "visible" });
  await guide.scrollIntoViewIfNeeded();
  current.initialMotionState = await guide.getAttribute("data-motion-state");
  const staticImage = guide.locator(".pme-media-frame img").first();
  if (await staticImage.count()) {
    await staticImage.scrollIntoViewIfNeeded();
    await waitState(() => staticImage.evaluate(image => ({ loaded: image.complete && image.naturalWidth > 0, width: image.naturalWidth, height: image.naturalHeight })), value => value.loaded, "비교 캡처 전에 실제 정지 그림 로드 완료");
  }
  await snapshot("guide-expanded", guide);
  if (phase === "after") {
    check(await guide.locator(".pme-scrub-bar").count() === 1, "단계 선택 영역이 한 곳임");
    check(await guide.locator("[data-explainer-step], [data-explainer-scrub]").count() === 3, "중복 없는 3개 단계 선택");
    check(await guide.locator(".pme-step-chip").count() === 0, "별도 중복 단계 칩 없음");
    const buttons = guide.locator(".pme-scrub-bar [data-explainer-step]");
    for (let index = 0; index < 3; index += 1) await checkTarget(buttons.nth(index), `${index + 1}단계`);
    current.storyboardsBefore = await waitState(() => storyboardFacts(guide), frames => frames.length >= 3 && frames.every(frame => frame.loaded), "안내 영상에서 추출한 세 그림이 실제 로드됨");
    check(current.storyboardsBefore.every(validFrame), "정지 프레임의 크롭과 실제 픽셀 경계 일치", current.storyboardsBefore);
  }
  const play = guide.locator('[data-testid="pme-play-toggle"]');
  if (await play.count() && await play.getAttribute("aria-pressed") === "true") await step("선택 상태 확인을 위해 영상 일시정지", () => play.click());
  const third = guide.locator("[data-explainer-step]").nth(2);
  await third.waitFor({ state: "visible" });
  await step("세 번째 그림/단계 선택", () => third.click());
  await waitState(() => third.getAttribute("aria-pressed"), value => value === "true", "세 번째 단계의 실제 선택 상태");
  current.selection = await guide.evaluate(element => ({ state: element.getAttribute("data-motion-state"), frame: element.querySelector(".pme-media-frame [data-storyboard-frame]")?.getAttribute("data-storyboard-frame") ?? null, video: [...element.querySelectorAll("video")].map(video => ({ currentTime: video.currentTime, paused: video.paused, readyState: video.readyState })) }));
  if (phase === "after") {
    if (current.selection.frame !== null) check(current.selection.frame === "2", "큰 정지 그림도 세 번째 실제 프레임으로 변경", current.selection);
    else check(current.selection.video.some(video => video.readyState >= 1 && Math.abs(video.currentTime - 2.8) < 0.25), "실제 영상도 2.8초 단계로 이동", current.selection);
    current.storyboardsSelected = await storyboardFacts(guide);
    check(current.storyboardsSelected.every(validFrame), "선택 후에도 이미지 셀 크롭 일치", current.storyboardsSelected);
    const notes = guide.locator("details.pme-notes"), noteToggle = notes.locator(":scope > summary");
    check(!await notes.evaluate(element => element.open), "긴 설명은 기본 접힘");
    await checkTarget(noteToggle, "설명 펼침");
    await step("선택 단계의 설명 펼침", () => noteToggle.click());
    await guide.locator('[data-testid="pme-active-step-detail"]').waitFor({ state: "visible" });
    await snapshot("step-detail-expanded", guide);
    await step("설명 다시 접기", () => noteToggle.click());
    check(!await notes.evaluate(element => element.open), "설명 접힘 결과");
    check(await third.getAttribute("aria-pressed") === "true", "설명을 접어도 선택 단계 유지");
  }
  await snapshot("third-step", guide);
  if (phase === "after") {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await waitState(() => guide.getAttribute("data-motion-state"), value => ["reduced-static", "fallback-static"].includes(value), "동작 줄이기에서 정지 그림 경로");
    check(await guide.locator("video").count() === 0, "동작 줄이기에서 자동 재생 video 제거");
    const frames = await waitState(() => storyboardFacts(guide), values => values.some(frame => !frame.decorative && frame.index === 2 && frame.loaded), "동작 줄이기에도 선택한 정지 프레임 유지");
    check(frames.every(validFrame), "정지 화면의 실제 셀 경계", frames);
    const facts = await guide.evaluate(scopedFacts);
    check(facts.overflowPixels === 0 && facts.scopeOverflowPixels <= 1, "가로 넘침 없음", facts);
    await snapshot("reduced-motion", guide);
  }
  const disclosure = guide.locator('xpath=ancestor::details[@data-page-motion-explainer-disclosure="true"]');
  if (await disclosure.count()) {
    const toggle = disclosure.locator(":scope > summary");
    if (phase === "after") await checkTarget(toggle, "가이드 접기");
    await step("가이드 닫기", () => toggle.click());
    await guide.waitFor({ state: "hidden" });
    await step("같은 가이드 다시 열기", () => toggle.click());
    await guide.waitFor({ state: "visible" });
    check(await third.getAttribute("aria-pressed") === "true", "닫았다 열어도 선택 단계 유지");
  } else current.disclosureBoundary = "이 소비자는 자체 외부 disclosure를 사용하며 guide 내부 disclosure는 없음";
  current.functionalScope = "안내 UI의 선택·접기·정적 영상 프레임. 안내 CTA가 가리키는 외부 연결/3D 작업/플랫폼 게시 성공은 미검증.";
}

async function canvasFacts(canvas) {
  return canvas.evaluate(element => {
    const rect = element.getBoundingClientRect(), ctx = element.getContext("2d");
    if (!ctx || !element.width || !element.height) return { width: element.width, height: element.height, cssWidth: rect.width, cssHeight: rect.height, digest: null };
    try {
      const pixels = ctx.getImageData(0, 0, element.width, element.height).data;
      let hash = 2166136261, alphaZero = 0;
      for (let index = 0; index < pixels.length; index += 1) { hash = Math.imul(hash ^ pixels[index], 16777619) >>> 0; if (index % 4 === 3 && pixels[index] === 0) alphaZero += 1; }
      return { width: element.width, height: element.height, cssWidth: rect.width, cssHeight: rect.height, digest: hash.toString(16), alphaZero };
    } catch (error) { return { width: element.width, height: element.height, digest: null, readError: String(error.message || error) }; }
  });
}
async function exportJourney() {
  await step("새 원고의 정식 시작 화면", () => page.goto(new URL("/create", base).href, { waitUntil: "domcontentloaded", timeout: 45000 }));
  const draw = page.locator('button[data-create-start-selection="draw"]');
  await draw.waitFor({ state: "visible", timeout: 30000 });
  await step("그리기 카드로 격리 로컬 원고 생성", () => draw.click());
  await page.waitForURL(url => /\/studio\/(p\/[^/]+\/d\/[^/]+|work\/[^/]+\/canvas)/u.test(url.pathname), { timeout: 30000 });
  const viewport = visible(page.locator("[data-studio-canvas-viewport]"));
  await viewport.waitFor({ state: "visible", timeout: 30000 });
  await waitState(() => viewport.getAttribute("data-studio-canvas-input-state"), value => value === "ready", "새 로컬 원고 준비", 30000);
  current.createdDocumentUrl = page.url();
  const trigger = visible(page.locator('[data-studio-clarity-export-btn="true"]'));
  await trigger.waitFor({ state: "visible", timeout: 15000 });
  await step("실제 내보내기 단추", () => trigger.click());
  const panel = page.locator('[data-studio-export-menu-panel="true"]');
  await panel.waitFor({ state: "visible", timeout: 30000 });
  const preview = panel.getByTestId("studio-export-composite-preview"), canvas = preview.locator("canvas");
  await canvas.waitFor({ state: "visible", timeout: 15000 });
  current.previewInitial = await canvasFacts(canvas);
  check(current.previewInitial.width > 0 && current.previewInitial.height > 0 && current.previewInitial.digest !== null, "실제 합성 캔버스가 준비됨", current.previewInitial);
  await snapshot("export-initial", panel);
  if (phase === "after") {
    check(await preview.evaluate(element => Boolean(element.compareDocumentPosition(element.closest('[data-studio-export-basic="true"]').querySelector("fieldset")) & Node.DOCUMENT_POSITION_FOLLOWING)), "실제 출력 그림이 형식 선택보다 먼저 있음");
    for (const name of ["PNG", "JPG", "WebP"]) await checkTarget(panel.getByRole("button", { name, exact: true }), `${name} 선택`);
  }
  const appearance = panel.locator('[data-studio-export-section="appearance"]');
  await step("배경과 서명 설정 열기", () => appearance.locator(":scope > summary").click());
  const transparent = appearance.getByRole("checkbox", { name: "투명 배경 (PNG·WebP)", exact: true });
  await step("PNG 선택", () => panel.getByRole("button", { name: "PNG", exact: true }).click());
  await step("실제 투명 배경 설정 켜기", () => transparent.check());
  await waitState(() => preview.getAttribute("data-effective-transparent"), value => value === "true", "PNG 투명 배경 미리보기");
  const transparentPixels = await waitState(() => canvasFacts(canvas), value => value.alphaZero > 0, "미리보기 픽셀에 실제 투명 영역 있음");
  await step("JPG 선택", () => panel.getByRole("button", { name: "JPG", exact: true }).click());
  await waitState(() => preview.getAttribute("data-effective-transparent"), value => value === "false", "JPG의 불투명 출력 상태");
  check(await transparent.isDisabled(), "JPG 투명 설정 비활성");
  current.jpgPreview = await waitState(() => canvasFacts(canvas), value => value.alphaZero === 0 && value.digest !== transparentPixels.digest, "JPG 미리보기의 실제 불투명 픽셀");
  await snapshot("jpg-opaque", panel);
  await step("WebP 선택", () => panel.getByRole("button", { name: "WebP", exact: true }).click());
  await waitState(() => preview.getAttribute("data-effective-transparent"), value => value === "true", "형식 왕복 후 투명 배경 요청 보존");
  await step("PNG로 돌아오기", () => panel.getByRole("button", { name: "PNG", exact: true }).click());
  await step("서명 사용", () => appearance.getByRole("checkbox", { name: "서명·워터마크", exact: true }).check());
  await step("실제 서명 입력", () => appearance.getByRole("textbox", { name: "워터마크 문구", exact: true }).fill("© Visual QA"));
  await waitState(() => canvasFacts(canvas), value => value.digest !== transparentPixels.digest, "서명 입력이 실제 합성 픽셀에 반영됨");
  current.watermarkPositions = [];
  for (const [id, name] of [["tl", "왼쪽 위"], ["tr", "오른쪽 위"], ["center", "가운데"], ["bl", "왼쪽 아래"], ["br", "오른쪽 아래"]]) {
    const before = await canvasFacts(canvas);
    if (phase === "after") {
      const radio = appearance.getByRole("radio", { name, exact: true });
      await checkTarget(radio, `서명 ${name}`);
      await step(`서명 ${name} 위치 선택`, () => radio.check());
      check(await radio.isChecked(), `${name} 위치 선택 상태`);
    } else await step(`기존 위치 목록에서 ${name} 선택`, () => appearance.getByRole("combobox", { name: "워터마크 위치", exact: true }).selectOption(id));
    const after = await waitState(() => canvasFacts(canvas), value => value.digest !== null && value.digest !== before.digest, `${name} 선택이 실제 미리보기 픽셀을 바꿈`);
    current.watermarkPositions.push({ id, name, before, after });
  }
  await snapshot("watermark-position", panel);
  await step("설정에서 다운로드로 초점 복귀", () => appearance.getByRole("button", { name: "다운로드로 돌아가기", exact: true }).click());
  check(await panel.getByRole("button", { name: "현재 페이지 PNG 다운로드", exact: true }).evaluate(element => document.activeElement === element), "복귀는 다운로드 실행 없이 해당 단추에 초점을 둠");
  const facts = await panel.evaluate(scopedFacts);
  if (phase === "after") check(facts.overflowPixels === 0 && facts.scopeOverflowPixels <= 1, "출력 패널 가로 넘침 없음", facts);
  await step("Escape로 실제 출력 패널 닫기", () => page.keyboard.press("Escape"));
  await panel.waitFor({ state: "hidden" });
  check(await trigger.evaluate(element => document.activeElement === element), "출력 패널 종료 후 원래 단추로 초점 복귀");
  current.functionalScope = "격리 로컬 원고의 설정 및 실제 합성 미리보기 픽셀 변화. 다운로드하지 않았으며 저장된 이미지 파일·웹 게시 성공은 미검증.";
}

try {
  browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
  for (const profile of profiles) for (const theme of themes) for (const target of targets) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, locale: "ko-KR", colorScheme: theme === "dark" ? "dark" : "light", reducedMotion: motion, isMobile: profile.name !== "desktop", hasTouch: profile.name !== "desktop", serviceWorkers: "block" });
    current = { id: target.id, route: target.route, viewport: profile.name, dimensions: profile, theme, sourceEvidence, driverSha256, phase, status: "running", steps: [], checks: [], snapshots: [], pageErrors: [], consoleErrors: [], staticHttpErrors: [], blockedRequests: [], fixtureResponses: {} };
    results.push(current);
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
    page.on("pageerror", error => current.pageErrors.push(String(error.message || error).slice(0, 1500)));
    page.on("console", message => { if (message.type() === "error" && current.consoleErrors.length < 100) current.consoleErrors.push(message.text().slice(0, 800)); });
    page.on("response", response => { const url = new URL(response.url()); if (url.origin === base.origin && !url.pathname.startsWith("/api/") && response.status() >= 400 && current.staticHttpErrors.length < 100) current.staticHttpErrors.push({ path: url.pathname, status: response.status() }); });
    try {
      if (target.id === "export") await exportJourney(); else await guideJourney(target);
      current.status = "pass";
    } catch (error) {
      current.status = error instanceof Blocked ? "blocked" : "fail";
      current.error = String(error.message || error).slice(0, 2000);
      try { await snapshot(current.status); } catch (captureError) { current.captureError = String(captureError.message || captureError).slice(0, 800); }
    } finally {
      await context.close();
      if (current.status === "pass" && (current.pageErrors.length || current.staticHttpErrors.length)) { current.status = "fail"; current.error = "실제 pageerror 또는 정적 파일 HTTP 오류가 관측됨"; }
      current.functionalStatus = current.status;
      current.contrast = summarizeExperienceContrast(current.snapshots.map(entry => entry.contrast));
      if (current.contrast.failed) { current.status = "fail"; current.error ||= "실제 UI의 텍스트 대비 위반 또는 대비 검사 오류가 관측됨"; }
      await writeFile(path.join(output, `${target.id}-${profile.name}-${theme}.json`), JSON.stringify(current, null, 2));
      console.log(JSON.stringify({ id: current.id, viewport: current.viewport, phase, status: current.status, complete: results.length, planned: targets.length * profiles.length * themes.length }));
    }
  }
} catch (error) { driverFailure = String(error.message || error).slice(0, 2000); }
finally {
  try { await browser?.close(); } catch (error) { driverFailure ??= String(error.message || error); }
  let sourceEvidenceAfter = null;
  try {
    sourceEvidenceAfter = await experienceAuditSource(root);
    if (JSON.stringify(sourceEvidenceAfter) !== JSON.stringify(sourceEvidence)) driverFailure ??= "실행 중 실제 소스 근거가 변경됨";
  } catch (error) { driverFailure ??= String(error.message || error); }
  const planned = targets.length * profiles.length * themes.length;
  const counts = Object.fromEntries(["pass", "fail", "blocked"].map(status => [status, results.filter(result => result.status === status).length]));
  counts["not-run"] = planned - results.length;
  const contrast = summarizeExperienceContrast(results.flatMap(result => result.snapshots.map(entry => entry.contrast)));
  const failed = Boolean(driverFailure || counts.fail || counts["not-run"] || !results.length);
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ sourceEvidence, sourceEvidenceAfter, driverSha256, conditions, planned, counts, contrast, results, driverFailure, status: failed ? "fail" : counts.blocked || contrast.status !== "pass" ? "completed-with-boundaries" : "pass" }, null, 2));
  if (failed) process.exitCode = 1;
}
