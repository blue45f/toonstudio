#!/usr/bin/env node
/** 실제 생성 route의 로컬 편집·저장만 검증한다. 서버 AI 성공을 대신 만들지 않는다. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { installStudioOfflinePreviewFixture } from "./lib/studio-offline-preview-fixture.mjs";
import { observeStudioPreviewNavigationRequests } from "./lib/studio-preview-navigation-settlement.ts";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";
import { maskOutputPlugin, verifyCreativeComparisonControls, verifyCreativeMaskControls, verifyMaskOutput, verifyRecipeCards } from "./lib/creative-workspace-feature-browser.mjs";
import { prepareCreativeStorageBrowser, verifyCreativeStorageBrowser } from "./lib/creative-workspace-storage-browser.mjs";
import { verifyCreativeLineartControls } from "./lib/creative-workspace-lineart-browser.mjs";
import { verifyCreativeStoryControls } from "./lib/creative-workspace-story-browser.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(process.env.CREATIVE_BROWSER_OUTPUT || join(root, "artifacts/creative-workspace-browser"));
const port = Number(process.env.CREATIVE_BROWSER_PORT || 5319);
const base = `http://127.0.0.1:${port}`;
const route = "/studio/generate?view=creative";
const themes = ["light", "dark", "contrast"];
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }]
  .flatMap((profile) => themes.map((theme) => ({ ...profile, theme })));
const selected = process.env.CREATIVE_BROWSER_PROFILE;
const selectedTheme = process.env.CREATIVE_BROWSER_THEME;
if (selected && !profiles.some((profile) => profile.name === selected)) throw new Error("CREATIVE_BROWSER_PROFILE은 desktop 또는 mobile이어야 합니다.");
if (selectedTheme && !themes.includes(selectedTheme)) throw new Error("CREATIVE_BROWSER_THEME은 light, dark 또는 contrast여야 합니다.");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const report = { route, sourceHead: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  workingTreeDirty: Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim()), startedAt: new Date().toISOString(),
  auth: "기존 guest offline fixture", mode: "실제 Vite 개발 앱; AI 요청 실행 안 함", profiles: [], errors: [] };
let server;
let browser;
const log = (message) => console.log(`[creative-browser] ${message}`);

async function decodeWorkspaceSceneImages() {
  const shell = document.querySelector(".workspace-shell, .workspace-focused-shell");
  if (!shell) throw new Error("배경 이미지를 검사할 작업 공간 셸이 없어요.");
  const background = getComputedStyle(shell, "::before").backgroundImage;
  const urls = [...new Set([...background.matchAll(/url\("([^"]+)"\)/gu)].map((match) => match[1]))];
  const images = [];
  for (const url of urls) {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.startsWith("image/")) {
      throw new Error(`공간 배경이 이미지 응답이 아니에요. 최초 checkout에 실제 자산을 포함하세요: ${url} (${response.status}, ${contentType})`);
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const image = new Image();
    let timer;
    try {
      image.src = objectUrl;
      await Promise.race([image.decode(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`공간 배경 이미지 해독 시간이 초과됐어요: ${url}`)), 20000);
      })]);
      if (!image.naturalWidth || !image.naturalHeight) throw new Error(`공간 배경 이미지 크기가 없어요: ${url}`);
      images.push({ url, contentType, bytes: blob.size, width: image.naturalWidth, height: image.naturalHeight });
    } finally { clearTimeout(timer); URL.revokeObjectURL(objectUrl); }
  }
  return images;
}

// axe 원문과 별도로, 배경 이미지 때문에 판정되지 않은 스토리 select만 실측한다.
async function reviewStorySelects(page, state, scopeSelector, incomplete) {
  const eligible = new Map();
  if (state === "story-saved" || state === "story-restored") {
    for (const rule of incomplete) {
      if (rule.id !== "color-contrast") continue;
      for (const node of rule.nodes) {
        const [selector] = node.target;
        if (node.target.length !== 1 || typeof selector !== "string"
          || node.failureSummary?.replace(/\s+/gu, " ").trim() !== "Fix any of the following: Element's background color could not be determined due to a background image") continue;
        const singleSelect = await page.evaluate(({ selector, scopeSelector }) => {
          const items = document.querySelectorAll(selector);
          const select = items[0];
          if (items.length !== 1 || !(select instanceof HTMLSelectElement) || !document.querySelector(scopeSelector)?.contains(select)
            || select.multiple || select.disabled || !select.selectedOptions[0]?.label.trim() || !select.checkVisibility()) return false;
          const style = getComputedStyle(select);
          return style.webkitTextFillColor === style.color;
        }, { selector, scopeSelector });
        if (singleSelect) eligible.set(node, selector);
      }
    }
  }
  const pixelContrast = eligible.size ? await measureStoryPixelContrast(page, [...eligible.values()]) : [];
  const reviewed = new Set(pixelContrast.filter(check => check.passed === true && check.visiblePaintPixels > 0
    && check.unstablePixels === 0 && Number.isFinite(check.minimumContrast) && check.minimumContrast >= 4.5).map(check => check.selector));
  const unresolved = incomplete.flatMap(({ id, nodes }) => {
    const remaining = nodes.filter(node => !reviewed.has(eligible.get(node)));
    return remaining.length || !nodes.length ? [{ id, nodes: remaining }] : [];
  });
  return { unresolved, pixelContrast };
}

async function capture(page, name, state, result, scopeSelector = '[data-testid="creative-workspace"]') {
  await page.evaluate(async () => { await document.fonts.ready; await new Promise((done) => requestAnimationFrame(done)); });
  const workspace = page.locator(scopeSelector);
  await workspace.scrollIntoViewIfNeeded();
  try {
    await page.waitForFunction(() => {
      const images = [...document.images].filter((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && !node.closest("[hidden]");
      });
      // 전체 페이지 캡처에서는 화면 아래에서 지연 로드되는 이미지도 검사한다.
      for (const image of images) {
        if (!image.complete && image.loading === "lazy") image.loading = "eager";
      }
      return images.every((image) => image.complete);
    }, undefined, { timeout: 20000 });
  } catch (cause) {
    if (!(cause instanceof Error) || cause.name !== "TimeoutError") throw cause;
    const pending = page.isClosed() ? null : await page.evaluate(() => [...document.images].flatMap((image) => {
      const { width, height } = image.getBoundingClientRect();
      return !image.complete && width > 0 && height > 0 && !image.closest("[hidden]")
        ? [{ alt: image.alt, loading: image.loading }] : [];
    })).catch(() => null);
    const details = pending === null ? "이미지 상태를 읽지 못했어요." : JSON.stringify(pending);
    throw new Error(`작화 화면(${state})의 이미지 준비 시간이 초과됐어요. ${details}`, { cause });
  }
  const sceneImages = await page.evaluate(decodeWorkspaceSceneImages);
  const facts = await page.evaluate((selector) => {
    const scope = document.querySelector(selector);
    const visible = (node) => { const rect = node.getBoundingClientRect(); return rect.width > 0 && rect.height > 0 && !node.closest("[hidden]"); };
    const bounds = (node) => { const rect = node.getBoundingClientRect(); return { width: rect.width, height: rect.height }; };
    const controls = [...scope.querySelectorAll("button,input,select,textarea,summary,a[href]")].map((node) => {
      // label과 input 가운데 실제로 더 넓게 누를 수 있는 한 영역을 사용한다. 떨어진 두 영역을 합산하지 않는다.
      const label = node.matches("input[type=checkbox],input[type=radio],input[type=file]")
        ? [...node.labels].find(visible) : null;
      const edge = (target) => { const rect = bounds(target); return Math.min(rect.width, rect.height); };
      return { node, target: label && (!visible(node) || edge(label) > edge(node)) ? label : node };
    }).filter(({ target }) => visible(target));
    const touchTargets = controls.map(({ node, target }) => ({ tag: node.tagName, type: node.getAttribute("type"),
      text: (node.getAttribute("aria-label") || target.textContent || node.getAttribute("type") || "").trim().slice(0, 90),
      controlBounds: bounds(node), targetTag: target.tagName, targetSource: target === node ? "control" : "associated-label", targetBounds: bounds(target) }));
    return { theme: document.documentElement.dataset.designTheme,
      overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      brokenImages: [...document.images].filter(visible).filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.alt),
      touchTargets, smallTargets: touchTargets.filter(({ targetBounds }) => targetBounds.width < 43.5 || targetBounds.height < 43.5),
      wordBreak: getComputedStyle(scope).wordBreak };
  }, scopeSelector);
  const screenshot = `${name}-${state}.png`;
  await page.screenshot({ path: join(output, screenshot), fullPage: true });
  const axe = await new AxeBuilder({ page }).include(scopeSelector).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const incomplete = axe.incomplete.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
  const { unresolved, pixelContrast } = await reviewStorySelects(page, state, scopeSelector, incomplete);
  result.states.push({ state, screenshot, ...facts, sceneImages, axeIncomplete: axe.incomplete, unresolved, pixelContrast,
    violations: axe.violations.map(({ id, impact, description, nodes }) => ({ id, impact, description, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) })) });
  log(`${name} ${state}: overflow=${facts.overflow}, axe=${axe.violations.length}, smallTargets=${facts.smallTargets.length}`);
}

async function ready(workspace) {
  await workspace.getByRole("button", { name: "보드 내보내기", exact: true }).waitFor({ state: "visible", timeout: 120000 });
  await workspace.getByRole("button", { name: "보드 내보내기", exact: true }).evaluate((button) => new Promise((done, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (!button.disabled) { clearInterval(timer); done(); }
      else if (Date.now() - start > 20000) { clearInterval(timer); reject(new Error("보드 저장 준비 시간이 초과됐어요.")); }
    }, 50);
  }));
}

async function download(page, button, filename) {
  const pending = page.waitForEvent("download");
  await button.click();
  const file = await pending;
  await file.saveAs(join(output, filename));
  assert.equal(await file.failure(), null);
  return readFile(join(output, filename));
}

async function canvasFacts(editor) {
  return editor.locator("canvas").evaluate((canvas) => ({ width: canvas.width, height: canvas.height,
    pixel: Array.from(canvas.getContext("2d").getImageData(0, 0, 1, 1).data) }));
}

async function expectCanvasFacts(editor, expected) {
  const canvas = await editor.locator("canvas").elementHandle();
  assert.ok(canvas, "편집 캔버스를 찾지 못했어요.");
  try {
    // React effect가 실제 픽셀을 그릴 때까지 기다린다. 클릭 완료를 렌더 완료로 간주하지 않는다.
    await editor.page().waitForFunction(({ canvas, expected }) => {
      if (canvas.width !== expected.width || canvas.height !== expected.height) return false;
      const context = canvas.getContext("2d");
      if (!context) return false;
      const pixel = context.getImageData(0, 0, 1, 1).data;
      return expected.pixel.every((value, index) => pixel[index] === value);
    }, { canvas, expected }, { polling: "raf" });
    assert.deepEqual(await canvasFacts(editor), expected);
  } finally { await canvas.dispose(); }
}

async function verifyBoardKeyboardPan(page, board, result) {
  const canvas = board.getByRole("region", { name: "보드 캔버스", exact: true });
  const zoom = board.getByLabel("확대", { exact: true });
  const viewport = await canvas.elementHandle();
  assert.ok(viewport, "키보드로 이동할 보드 캔버스를 찾지 못했어요.");
  const waitForFit = () => page.waitForFunction((node) => {
    const surface = node.querySelector("[data-creative-board-surface]");
    return surface && Math.abs(surface.getBoundingClientRect().width - Math.min(1200, node.clientWidth)) <= 1
      && node.scrollWidth <= node.clientWidth + 1;
  }, viewport, { polling: "raf" });
  try {
    // reduced-motion에서도 정적인 좌표 배율이 사라지지 않는지 실제 경계로 확인한다.
    await waitForFit();
    const fit = await canvas.evaluate((node) => ({ viewportWidth: node.clientWidth,
      surfaceWidth: node.querySelector("[data-creative-board-surface]").getBoundingClientRect().width,
      scrollWidth: node.scrollWidth }));
    await zoom.selectOption("2");
    await page.waitForFunction((node) => node.scrollWidth > node.clientWidth + 1, viewport, { polling: "raf" });
    await zoom.focus();
    await page.keyboard.press("Tab");
    assert.equal(await canvas.evaluate((node) => document.activeElement === node), true);
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction((node) => node.scrollLeft > 0, viewport, { polling: "raf" });
    const keyboardScrollLeft = await canvas.evaluate((node) => node.scrollLeft);
    await zoom.selectOption("1");
    await waitForFit();
    result.actions.push({ action: "board-fit-and-keyboard-pan", ...fit, keyboardScrollLeft, reducedMotion: "reduce" });
  } finally { await viewport.dispose(); }
}

function observeProfilePage(page, result, currentPhase) {
  page.setDefaultTimeout(20000);
  page.on("console", (message) => { if (message.type() === "error") result.consoleErrors.push({ message: message.text().slice(0, 1200), url: message.location().url }); });
  page.on("pageerror", (error) => result.pageErrors.push(error.message.slice(0, 1500)));
  page.on("response", (response) => { if (response.status() >= 400) result.failedResponses.push({ path: new URL(response.url()).pathname, status: response.status(), method: response.request().method() }); });
  page.on("requestfailed", (request) => result.failedRequests.push({ path: new URL(request.url()).pathname, error: request.failure()?.errorText,
    resourceType: request.resourceType(), phase: currentPhase() }));
}

async function runProfile(profile) {
  const profileKey = `${profile.name}-${profile.theme}`;
  const result = { profile, actions: [], states: [], consoleErrors: [], pageErrors: [], failedResponses: [], failedRequests: [], blockedRequests: [], functionalPass: false };
  report.profiles.push(result);
  const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, deviceScaleFactor: 1,
    locale: "ko-KR", colorScheme: profile.theme === "light" ? "light" : "dark", reducedMotion: "reduce", serviceWorkers: "block",
    isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile", acceptDownloads: true });
  await context.addInitScript((theme) => {
    localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: theme, studioPreference: theme }, version: 0 }));
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    localStorage.setItem("toonstudio:site-experience:v1", "vivid");
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  }, profile.theme);
  await context.route("**/*", async (requestRoute) => {
    const request = requestRoute.request(); const url = new URL(request.url());
    const external = ["http:", "https:"].includes(url.protocol) && url.origin !== base;
    const aiMutation = url.pathname.startsWith("/api/") && /(?:studio-ai|inference|generate)/u.test(url.pathname) && request.method() !== "GET";
    if (external || aiMutation) { result.blockedRequests.push({ origin: url.origin, path: url.pathname, method: request.method(), reason: external ? "외부 네트워크 금지" : "AI 생성 실행 금지" }); return requestRoute.abort("blockedbyclient"); }
    return requestRoute.fallback();
  });
  const fixture = await installStudioOfflinePreviewFixture(context, base);
  const page = await context.newPage();
  const navigationRequests = observeStudioPreviewNavigationRequests(page, base);
  result.navigationSettlements = navigationRequests.receipts;
  let phase = "initial-load";
  observeProfilePage(page, result, () => phase);
  try {
    log(`${profileKey}: 실제 route를 여는 중`);
    await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 120000 });
    const workspace = page.getByTestId("creative-workspace");
    await workspace.waitFor({ timeout: 120000 });
    await ready(workspace);
    result.runtime = await page.evaluate(() => ({ secureContext: isSecureContext, isolated: crossOriginIsolated, opfs: typeof navigator.storage?.getDirectory === "function", theme: document.documentElement.dataset.designTheme }));
    assert.equal(result.runtime.theme, profile.theme, "요청한 화면 테마가 실제로 적용되어야 합니다.");
    await capture(page, profileKey, "generate", result);
    await verifyCreativeComparisonControls(page, workspace, capture, profileKey, result);

    const editTab = workspace.getByRole("tab", { name: "편집", exact: true });
    await workspace.getByRole("tab", { name: "생성", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await editTab.getAttribute("aria-selected"), "true");
    assert.equal(await editTab.evaluate((node) => document.activeElement === node), true);
    await page.keyboard.press("Tab");
    result.actions.push({ action: "tabs-keyboard", focusedAfterTab: await page.evaluate(() => ({ tag: document.activeElement.tagName, label: document.activeElement.getAttribute("aria-label"), type: document.activeElement.getAttribute("type") })) });
    const editor = workspace.getByRole("region", { name: "로컬 이미지 편집", exact: true });
    const sourceData = await page.evaluate(() => {
      const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 160; const ctx = canvas.getContext("2d");
      for (const [color, x, y] of [["#ee4474", 0, 0], ["#38a169", 160, 0], ["#3b82f6", 0, 80], ["#f6c744", 160, 80]]) { ctx.fillStyle = color; ctx.fillRect(x, y, 160, 80); }
      return canvas.toDataURL("image/png");
    });
    const sourceBytes = Buffer.from(sourceData.split(",")[1], "base64"); const sourceHash = sha256(sourceBytes);
    await editor.getByLabel("원본 이미지 열기").setInputFiles({ name: "local-color-study.png", mimeType: "image/png", buffer: sourceBytes });
    await editor.locator("canvas").waitFor();
    await expectCanvasFacts(editor, { width: 320, height: 160, pixel: [238, 68, 116, 255] });
    await editor.getByRole("button", { name: "90° 회전", exact: true }).click();
    await expectCanvasFacts(editor, { width: 160, height: 320, pixel: [59, 130, 246, 255] });
    await editor.getByRole("button", { name: "되돌리기", exact: true }).click();
    await expectCanvasFacts(editor, { width: 320, height: 160, pixel: [238, 68, 116, 255] });
    await editor.getByRole("button", { name: "다시 실행", exact: true }).click();
    await expectCanvasFacts(editor, { width: 160, height: 320, pixel: [59, 130, 246, 255] });
    await editor.getByRole("button", { name: "원본 비교", exact: true }).click();
    await expectCanvasFacts(editor, { width: 320, height: 160, pixel: [238, 68, 116, 255] });
    const png = await download(page, editor.getByRole("button", { name: "PNG 다운로드", exact: true }), `${profileKey}-edited.png`);
    assert.equal(png.readUInt32BE(16), 160); assert.equal(png.readUInt32BE(20), 320); assert.equal(sha256(sourceBytes), sourceHash);
    await editor.getByRole("button", { name: "편집 결과 보기", exact: true }).click();
    await expectCanvasFacts(editor, { width: 160, height: 320, pixel: [59, 130, 246, 255] });
    result.actions.push({ action: "rotate-undo-redo-original-compare-png-export", originalSha256: sourceHash, exportedSha256: sha256(png), width: 160, height: 320 });
    await editor.getByRole("button", { name: "보드에 추가", exact: true }).click();
    await editor.getByRole("status").filter({ hasText: "편집 결과를 보드에 저장했어요." }).waitFor();
    await ready(workspace);
    await capture(page, profileKey, "edit", result);

    await workspace.getByRole("tab", { name: "보관함", exact: true }).click();
    await workspace.getByRole("button", { name: "보드에 추가", exact: true }).click();
    await ready(workspace);
    const board = workspace.getByRole("region", { name: "창작 보드", exact: true });
    await verifyBoardKeyboardPan(page, board, result);
    await board.getByRole("button", { name: "메모", exact: true }).click(); await ready(workspace);
    await board.getByLabel("내용", { exact: true }).fill("브라우저 검증 메모");
    await board.getByLabel("내용", { exact: true }).press("Tab"); await ready(workspace);
    await board.getByRole("button", { name: "브라우저 검증 메모", exact: true }).focus();
    await page.keyboard.press("ArrowRight"); await ready(workspace);
    assert.equal(await board.getByLabel("X", { exact: true }).inputValue(), "33");
    await board.getByLabel("메모 작성", { exact: true }).fill("로컬 저장과 복원 확인");
    await board.getByRole("button", { name: "메모 추가", exact: true }).click(); await ready(workspace);
    await board.getByText("로컬 저장과 복원 확인", { exact: true }).waitFor();
    await board.getByRole("button", { name: "사각형", exact: true }).click(); await ready(workspace);
    await board.getByLabel("X", { exact: true }).fill("420"); await board.getByLabel("X", { exact: true }).press("Tab"); await ready(workspace);
    const before = JSON.parse((await download(page, workspace.getByRole("button", { name: "보드 내보내기", exact: true }), `${profileKey}-board.json`)).toString());
    assert.equal(before.assets.length, 1); assert.equal(before.items.length, 3);
    assert.equal(before.items.find((item) => item.kind === "note").x, 33);
    assert.equal(before.items.find((item) => item.kind === "note").comments[0].text, "로컬 저장과 복원 확인");
    await capture(page, profileKey, "board", result);
    phase = "storage-before-reload";
    const storageReceipt = await prepareCreativeStorageBrowser(page, { sourceData, profileKey });
    // 검사기의 reload가 진행 중인 자산 요청을 끊지 않게 실제 종료를 기다린다. 실패는 그대로 기록한다.
    phase = "board-before-reload";
    await navigationRequests.settle(phase, { timeoutMs: 120000, quietMs: 250 });
    phase = "board-reload";
    await page.reload({ waitUntil: "domcontentloaded" }); await workspace.waitFor({ timeout: 120000 }); await ready(workspace);
    result.actions.push(await verifyCreativeStorageBrowser(page, { sourceData, receipt: storageReceipt }));
    const after = JSON.parse((await download(page, workspace.getByRole("button", { name: "보드 내보내기", exact: true }), `${profileKey}-board-restored.json`)).toString());
    assert.deepEqual(after, before);
    // 새 문서에서 보드 탭을 실제로 열고, 저장한 이미지가 화면에서 디코딩 가능한지 확인한다.
    phase = "board-restored";
    await workspace.getByRole("tab", { name: "보드", exact: true }).click();
    const restoredImage = board.locator("[data-creative-board-surface] img");
    await restoredImage.waitFor({ state: "visible" });
    const renderedAsset = await restoredImage.evaluate(async (image) => {
      await image.decode();
      return { src: image.currentSrc, width: image.naturalWidth, height: image.naturalHeight };
    });
    assert.deepEqual(renderedAsset, { src: after.assets[0].dataUrl, width: 160, height: 320 },
      "복원된 보드에 저장한 이미지 원본이 표시되어야 합니다.");
    await capture(page, profileKey, "board-restored", result);
    await navigationRequests.settle(phase, { timeoutMs: 120000, quietMs: 250 });
    result.actions.push({ action: "board-image-note-shape-comment-keyboard-and-reload", assets: after.assets.length,
      items: after.items.length, exactReloadMatch: true, renderedAsset: { width: renderedAsset.width, height: renderedAsset.height } });

    phase = "recipes";
    await workspace.getByRole("tab", { name: "일괄 작업", exact: true }).click();
    const recipes = workspace.getByRole("region", { name: "이미지 작업 그래프", exact: true });
    await recipes.getByRole("checkbox").first().check();
    await recipes.getByLabel("추가할 단계", { exact: true }).selectOption("rotate");
    await recipes.getByRole("button", { name: "단계 추가", exact: true }).click();
    await recipes.getByRole("button", { name: "선택 이미지 실행", exact: true }).click();
    await recipes.getByRole("status").filter({ hasText: "모든 이미지 작업을 마쳤어요." }).waitFor();
    const outputs = recipes.getByRole("region", { name: "완료한 결과", exact: true });
    const recipePng = await download(page, outputs.getByRole("button", { name: "내려받기", exact: true }), `${profileKey}-recipe.png`);
    assert.equal(recipePng.readUInt32BE(16), 320); assert.equal(recipePng.readUInt32BE(20), 160);
    result.actions.push({ action: "recipe-actual-raster-download", width: 320, height: 160, sha256: sha256(recipePng) });
    await verifyRecipeCards(recipes, outputs, result);
    await capture(page, profileKey, "recipes", result);
    phase = "mask-output";
    const maskPage = await context.newPage();
    observeProfilePage(maskPage, result, () => phase);
    try { await verifyMaskOutput(maskPage, base, sourceBytes, profileKey, result, output); }
    finally { await maskPage.close(); }
    phase = "mask-edit";
    await verifyCreativeMaskControls(page, sourceBytes, capture, profileKey, result, output);
    phase = "lineart-handoff";
    await verifyCreativeLineartControls(page, capture, profileKey, result, output);
    phase = "story-before-fixture";
    await navigationRequests.settle(phase, { timeoutMs: 120000, quietMs: 250 });
    phase = "story-ui-persistence";
    await verifyCreativeStoryControls(page, capture, profileKey, result, output);
    phase = "profile-before-close";
    await navigationRequests.settle(phase, { timeoutMs: 120000, quietMs: 250 });
    result.functionalPass = true;
  } catch (error) {
    result.error = error.stack || String(error);
    log(`${profileKey} 실패: ${error.message}`);
    await page.screenshot({ path: join(output, `${profileKey}-failure.png`), fullPage: true }).catch((cause) => { result.screenshotError = cause.message; });
    result.visibleText = (await page.locator("body").innerText().catch(() => "본문을 읽지 못했어요.")).slice(0, 8000);
  } finally {
    phase = "context-close";
    await context.close();
    navigationRequests.dispose();
    result.fixture = { mode: fixture.mode, responses: fixture.responses, unexpectedResponses: fixture.unexpectedResponses };
    result.backendUnavailable = result.failedResponses.filter((response) => response.status >= 500 && response.path.startsWith("/api/"));
    result.strictErrorsZero = result.consoleErrors.length === 0 && result.pageErrors.length === 0 && result.failedResponses.length === 0 && result.failedRequests.length === 0;
    await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  }
}

try {
  await mkdir(output, { recursive: true });
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  // 현재 실행기가 소유한 loopback API만 사용한다. 운영 API 환경변수는 이어받지 않는다.
  process.env.NEST_API_URL = "http://127.0.0.1:4001";
  log("기존 Vite 설정으로 로컬 서버를 시작합니다.");
  server = await createServer({ plugins: [maskOutputPlugin], configFile: join(root, "apps/web/vite.config.ts"), server: { host: "127.0.0.1", port, strictPort: true } });
  await server.listen();
  browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}), headless: true, args: ["--no-sandbox"] });
  report.browserVersion = browser.version();
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  for (const profile of profiles.filter((entry) => (!selected || selected === entry.name) && (!selectedTheme || selectedTheme === entry.theme))) await runProfile(profile);
} catch (error) { report.errors.push(error.stack || String(error)); log(`실행 실패: ${error.message}`); }
finally {
  await browser?.close(); await server?.close();
  await mkdir(output, { recursive: true });
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
}
const pass = report.errors.length === 0 && report.profiles.length > 0 && report.profiles.every((result) => result.functionalPass && result.strictErrorsZero && result.states.every((state) => state.theme === result.profile.theme && state.wordBreak === "keep-all" && state.overflow === 0 && state.brokenImages.length === 0 && state.smallTargets.length === 0 && state.violations.length === 0 && state.unresolved.length === 0));
log(`보고서: ${join(output, "report.json")} / 전체 기준 ${pass ? "PASS" : "미충족"}`);
if (!pass) process.exitCode = 1;
