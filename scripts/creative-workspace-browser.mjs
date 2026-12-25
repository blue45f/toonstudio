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
import { verifyCreativeComparisonControls, verifyCreativeMaskControls } from "./lib/creative-workspace-feature-browser.mjs";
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
  result.states.push({ state, screenshot, ...facts, sceneImages,
    unresolved: axe.incomplete.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) })),
    violations: axe.violations.map(({ id, impact, description, nodes }) => ({ id, impact, description, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) })) });
  log(`${name} ${state}: overflow=${facts.overflow}, axe=${axe.violations.length}, unresolved=${axe.incomplete.reduce((count, entry) => count + entry.nodes.length, 0)}, smallTargets=${facts.smallTargets.length}`);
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

async function verifyMarkup(page, editor, profileKey, result, unmarked) {
  const click = (name) => editor.getByRole("button", { name, exact: true }).click();
  await click("화살표·테두리");
  await click("화살표");
  for (const [name, value] of [["시작 X", 15], ["시작 Y", 60], ["끝 X", 120], ["끝 Y", 60], ["선 굵기(px)", 5]]) {
    await editor.getByLabel(name, { exact: true }).fill(String(value));
  }
  await capture(page, profileKey, "markup-preview", result);
  await click("표시 적용");
  const save = (suffix) => download(page, editor.getByRole("button", { name: "PNG 다운로드", exact: true }),
    `${profileKey}-markup-${suffix}.png`);
  const marked = await save("applied");
  const pixels = await page.evaluate(async (data) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/png" }));
    try {
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext("2d"); ctx.drawImage(image, 0, 0);
      return [60, 80].map((y) => Array.from(ctx.getImageData(50, y, 1, 1).data));
    } finally { image.close(); }
  }, marked.toString("base64"));
  assert.deepEqual(pixels, [[225, 29, 72, 255], [59, 130, 246, 255]]);
  await click("되돌리기");
  assert.equal(sha256(await save("undone")), sha256(unmarked));
  await click("다시 실행");
  assert.equal(sha256(await save("redone")), sha256(marked));
  await click("되돌리기");
  result.actions.push({ action: "markup-export-undo-redo", pixels, sha256: sha256(marked) });
}

async function verifyRecipeReuse(page, recipes, outputs, profileKey, result) {
  await recipes.getByText("부분 그래프 재사용", { exact: true }).click();
  await recipes.getByLabel("저장할 마지막 단계", { exact: true }).selectOption("step-1");
  const fragment = await download(page, recipes.getByRole("button", { name: "부분 그래프 내려받기", exact: true }),
    `${profileKey}-fragment.json`);
  const nodes = JSON.parse(fragment.toString()).nodes;
  assert.deepEqual(nodes.map((node) => node.kind), ["input", "transform", "output"]);
  assert.equal(nodes[1].operation.kind, "rotate");
  await recipes.getByLabel("부분 그래프 JSON", { exact: true }).fill(fragment.toString());
  await recipes.getByLabel("삽입할 위치", { exact: true }).selectOption("output");
  await recipes.getByRole("button", { name: "부분 그래프 삽입", exact: true }).click();
  assert.equal(await recipes.getByLabel("입력 연결 4", { exact: true }).inputValue(), "part-1");
  const results = outputs.getByRole("button", { name: "내려받기", exact: true });
  assert.equal(await results.count(), 1);
  await capture(page, profileKey, "recipe-reuse", result);
  await recipes.getByRole("button", { name: "선택 이미지 실행", exact: true }).click();
  await results.nth(1).waitFor();
  const sizes = [];
  for (const index of [0, 1]) {
    const file = await download(page, results.nth(index), `${profileKey}-reused-${index}.png`);
    sizes.push([file.readUInt32BE(16), file.readUInt32BE(20)]);
  }
  assert.deepEqual(sizes.sort((a, b) => a[0] - b[0]), [[160, 320], [320, 160]]);
  result.actions.push({ action: "recipe-fragment-reuse", nodes: nodes.length, sizes });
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
  let documentEpoch = 0;
  const start = new WeakMap();
  result.sceneArtRequests = [];
  page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) documentEpoch += 1; });
  page.on("request", (request) => {
    const receipt = { startPhase: phase, documentEpoch, startedAt: Date.now() };
    start.set(request, receipt);
    const path = new URL(request.url()).pathname;
    if (request.resourceType() === "image" && path.startsWith("/assets/studio/generated-backgrounds/")) {
      result.sceneArtRequests.push({ ...receipt, path });
    }
  });
  page.setDefaultTimeout(20000);
  page.on("console", (message) => { if (message.type() === "error") result.consoleErrors.push({ message: message.text().slice(0, 1200), url: message.location().url }); });
  page.on("pageerror", (error) => result.pageErrors.push(error.message.slice(0, 1500)));
  page.on("response", (response) => { if (response.status() >= 400) result.failedResponses.push({ path: new URL(response.url()).pathname, status: response.status(), method: response.request().method() }); });
  page.on("requestfailed", (request) => result.failedRequests.push({ path: new URL(request.url()).pathname, error: request.failure()?.errorText,
    resourceType: request.resourceType(), ...start.get(request), phase, failedDocumentEpoch: documentEpoch }));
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
    await verifyMarkup(page, editor, profileKey, result, png);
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
    const search = board.getByRole("searchbox", { name: "보드 항목과 댓글 검색", exact: true });
    await search.fill("로컬 저장과 복원 확인");
    await board.getByRole("button", { name: "다음 검색 결과", exact: true }).click();
    await board.getByText("일치하는 항목 1/1 · 댓글 1", { exact: true }).waitFor();
    assert.equal(await board.getByLabel("내용", { exact: true }).inputValue(), "브라우저 검증 메모");
    assert.equal(await board.locator("mark").textContent(), "로컬 저장과 복원 확인");
    await board.getByRole("button", { name: "보드 검색어 지우기", exact: true }).click();
    assert.equal(await search.inputValue(), "");
    assert.equal(await board.getByLabel("X", { exact: true }).inputValue(), "33");
    result.actions.push({ action: "board-search-comment", matched: 1, cleared: true, positionPreserved: true });
    await capture(page, profileKey, "board", result);
    phase = "storage-before-reload";
    const storageReceipt = await prepareCreativeStorageBrowser(page, { sourceData, profileKey });
    // 검사기의 reload가 진행 중인 자산 요청을 끊지 않게 실제 종료를 기다린다. 실패는 그대로 기록한다.
    phase = "board-before-reload";
    await navigationRequests.settle(phase, { timeoutMs: 20000, quietMs: 250 });
    phase = "board-reload";
    await page.reload({ waitUntil: "domcontentloaded" });
    phase = "board-hydration";
    await workspace.waitFor(); await ready(workspace);
    phase = "board-after-hydration";
    await navigationRequests.settle(phase, { timeoutMs: 20000, quietMs: 250 });
    const scene = await page.evaluate(() => {
      const shell = document.querySelector(".workspace-shell, .workspace-focused-shell");
      const root = document.documentElement;
      return { enabled: root.dataset.workspaceSceneArt === "on", district: root.dataset.campusDistrict,
        shell: shell?.classList.contains("workspace-focused-shell") ? "focused" : shell ? "workspace" : null,
        content: shell ? getComputedStyle(shell, "::before").content : null,
        background: shell ? getComputedStyle(shell, "::before").backgroundImage : null };
    });
    result.actions.push({ action: "workspace-scene-art-after-reload", ...scene });
    assert.equal(scene.enabled, false);
    if (scene.shell) {
      assert.equal(scene.content, "none", "꺼진 장면 배경은 가상 요소도 만들지 않습니다.");
      assert.equal(scene.background, "none", "꺼진 장면 배경에는 테마의 이미지 URL도 적용되지 않습니다.");
    }
    phase = "storage-after-reload";
    result.actions.push(await verifyCreativeStorageBrowser(page, { sourceData, receipt: storageReceipt }));
    phase = "board-export-restored";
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
    await navigationRequests.settle(phase, { timeoutMs: 20000, quietMs: 250 });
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
    const intermediates = recipes.locator("details").filter({ hasText: "완료한 중간 단계" });
    assert.equal(await intermediates.evaluate((node) => node.open), false);
    await capture(page, profileKey, "recipes", result);
    phase = "recipe-intermediates";
    await intermediates.locator("summary").click();
    assert.equal(await intermediates.evaluate((node) => node.open), true);
    const preview = intermediates.getByRole("img", { name: / · step-1$/u });
    await preview.scrollIntoViewIfNeeded();
    await preview.waitFor({ state: "visible" });
    const size = await preview.evaluate(async (image) => {
      await image.decode();
      return { width: image.naturalWidth, height: image.naturalHeight };
    });
    assert.deepEqual(size, { width: 320, height: 160 }, "회전 단계 미리보기와 내려받은 PNG의 크기가 같아야 합니다.");
    result.actions.push({ action: "recipe-intermediate-preview", ...size });
    await capture(page, profileKey, "recipe-intermediates", result);
    phase = "recipe-reuse";
    await verifyRecipeReuse(page, recipes, outputs, profileKey, result);
    phase = "mask-edit";
    await verifyCreativeMaskControls(page, sourceBytes, capture, profileKey, result, output);
    phase = "lineart-handoff";
    await verifyCreativeLineartControls(page, capture, profileKey, result, output);
    phase = "story-before-fixture";
    await navigationRequests.settle(phase, { timeoutMs: 20000, quietMs: 250 });
    phase = "story-ui-persistence";
    await verifyCreativeStoryControls(page, capture, profileKey, result, output);
    phase = "profile-before-close";
    await navigationRequests.settle(phase, { timeoutMs: 20000, quietMs: 250 });
    result.functionalPass = true;
  } catch (error) {
    result.error = error.stack || String(error);
    result.imageReadiness = await page.evaluate(() => [...document.images].map((image) => {
      const rect = image.getBoundingClientRect();
      return { alt: image.alt, loading: image.loading, complete: image.complete, naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight, visible: image.checkVisibility({ visibilityProperty: true }),
        rect: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height },
        detailsOpen: image.closest("details")?.open ?? null };
    })).catch((cause) => [{ diagnosticError: cause.message }]);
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
  server = await createServer({ configFile: join(root, "apps/web/vite.config.ts"), server: { host: "127.0.0.1", port, strictPort: true } });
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
