#!/usr/bin/env node
/** 실제 캐릭터 UI·HTTP 전송·Canvas·프로젝트 직렬화. 공급자 HTTP만 고정 PNG로 대체한다. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { createServer } from "vite";

import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(process.env.CHARACTER_IMAGE_EDIT_BROWSER_OUTPUT || join(root, "artifacts/character-image-edit-browser", String(Date.now())));
const fixtureFile = "apps/web/src/domains/creator/studio-cuttoon-editor/character-image-edits/__fixtures__/character-image-edit-browser-fixture.tsx";
const fixtureRuntimeFile = "apps/web/src/domains/creator/studio-cuttoon-editor/character-image-edits/__fixtures__/character-image-edit-browser-runtime.ts";
const fixtureViewModule = "/src/domains/creator/studio-cuttoon-editor/character-image-edits/__fixtures__/character-image-edit-browser-fixture.tsx";
const fixtureModule = "/src/domains/creator/studio-cuttoon-editor/character-image-edits/__fixtures__/character-image-edit-browser-runtime.ts";
// 제품 main과 같은 CSS 순서를 DEV 진입점이 소유한다. domains 모듈이 app 계층을 역참조하지 않는다.
const productStyles = [
  ...["globals", "studio-overlay-stacking", "design-themes", "sitewide-visual-ux", "mobile-first-shell", "unified-theme-contract",
    "product-journey-readability", "reference-visual-system", "atelier-motion", "ink-motion", "atelier-depth-stages", "spectrum-editorial-theme",
    "responsive-device-harmony"].map((name) => `/src/app/styles/${name}.css`),
  "/src/shared/styles/studio-route.css",
];
const styleImports = productStyles.map((path) => `import ${JSON.stringify(path)};`).join("\n");
const entryPath = "/__character-image-edit-browser";
const providerUrl = "https://api.openai.com/v1/images/edits";
const scopeSelector = '[data-testid="character-image-edit-fixture"]';
const modalSelector = '[role="dialog"][aria-modal="true"]';
const themes = ["light", "dark", "contrast"];
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }]
  .flatMap((screen) => themes.map((theme) => ({ ...screen, theme })));
const selectedProfile = process.env.CHARACTER_IMAGE_EDIT_BROWSER_PROFILE;
const selectedTheme = process.env.CHARACTER_IMAGE_EDIT_BROWSER_THEME;
assert.ok(!selectedProfile || ["desktop", "mobile"].includes(selectedProfile), "프로필은 desktop 또는 mobile이어야 합니다.");
assert.ok(!selectedTheme || themes.includes(selectedTheme), "테마는 light, dark 또는 contrast이어야 합니다.");
const selected = profiles.filter((profile) => (!selectedProfile || selectedProfile === profile.name) && (!selectedTheme || selectedTheme === profile.theme));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const pngBytes = (dataUrl) => { assert.match(dataUrl, /^data:image\/png;base64,/u); return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"); };
const clean = (message) => String(message).replace(/Bearer\s+[^\s"']+/giu, "Bearer [redacted]").slice(0, 1800);
const log = (message) => console.log(`[character-image-browser] ${message}`);
const trackedSources = [fixtureFile, fixtureRuntimeFile, "scripts/character-image-edit-browser.mjs", "scripts/story-image-export-contrast.mjs",
  ...["StudioCharacterQuickControls.tsx", "StudioCharacterImageEditDialog.tsx", "character-image-edit-runtime.ts", "character-image-edit-plan.ts", "character-image-edit-frame.ts"]
    .map((file) => "apps/web/src/domains/creator/studio-cuttoon-editor/character-image-edits/" + file),
  "apps/web/src/domains/creator/comic/StudioCharacterInlineQuickBar.tsx", "apps/web/src/domains/creator/project/project-file.ts",
  "apps/web/src/domains/creator/generative/creative-image-engine.ts", "apps/web/src/shared/ai/user-ai-store.ts",
  "apps/web/src/domains/auth/public/session/auth-session-state.ts", ...productStyles.map((path) => "apps/web" + path)];
const sourceHashes = async () => Object.fromEntries(await Promise.all(trackedSources.map(async (file) => [file, hash(await readFile(join(root, file)))])));
const report = {
  startedAt: new Date().toISOString(), entryPath, matrixComplete: selected.length === 6,
  sourceHead: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  workingTreeDirty: Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim()),
  boundary: "제품 QuickControls/Dialog/runtime/plan + 실제 인증/AI store/CSS + Canvas + 프로젝트 serializer. 문서 commit 수신은 fixture.",
  providerBoundary: "Images Edits HTTP는 명시적 270×180 합성 PNG. 외부 공급자로 전달하지 않으며 실제 생성 품질을 판정하지 않는다.",
  fullStudioRouteTested: false, productionUndoTested: false, deviceOrServerPersistenceTested: false,
  remoteProviderCalls: 0, profiles: [], errors: [],
};
let server; let browser; let temporary; let base; let ownsOutput = false;

async function waitUntil(read, message, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await read(); if (value) return value;
    await new Promise((done) => setTimeout(done, 25));
  }
  throw new Error(message);
}

async function fixture(page, method) {
  return page.evaluate(async ({ path, method }) => {
    const api = await import(path);
    if (typeof api[method] !== "function") throw new Error("DEV fixture 메서드가 없습니다: " + method);
    return api[method]();
  }, { path: fixtureModule, method });
}
const readFixture = (page) => fixture(page, "readCharacterImageEditBrowserFixture");
const selectedImage = (state) => {
  const image = state.elements.find((element) => element.id === state.selectedId);
  assert.equal(image?.type, "image", "선택한 실제 이미지 레이어가 있어야 합니다."); return image;
};
const settlePaint = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
});

/** 제품의 보정 수학을 재사용하지 않고 실제 디코딩된 전체 RGBA/투명 경계를 독립 검사한다. */
async function pixels(page, src) {
  return page.evaluate(async (dataUrl) => {
    const image = new Image(); image.src = dataUrl; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("실제 결과 픽셀을 읽을 Canvas가 없습니다.");
    try {
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let left = canvas.width; let top = canvas.height; let right = -1; let bottom = -1; let transparent = 0; let opaque = 0;
      for (let y = 0; y < canvas.height; y += 1) for (let x = 0; x < canvas.width; x += 1) {
        const alpha = data[(y * canvas.width + x) * 4 + 3];
        if (alpha === 0) transparent += 1;
        else { left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y); }
        if (alpha === 255) opaque += 1;
      }
      const samples = Object.fromEntries([["paddingTop", 90, 30], ["paddingBottom", 90, 240],
        ["topLeft", 15, 80], ["topRight", 165, 80], ["bottomLeft", 15, 190], ["bottomRight", 165, 190]]
        .map(([name, x, y]) => [name, [...context.getImageData(x, y, 1, 1).data]]));
      const digest = await crypto.subtle.digest("SHA-256", data);
      return { width: canvas.width, height: canvas.height, nonTransparentBounds: { left, top, right, bottom }, transparent, opaque, samples,
        rgbaSha256: [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("") };
    } finally { canvas.width = 0; canvas.height = 0; }
  }, src);
}
function verifyFittedPixels(facts, variant = "edited") {
  assert.equal(facts.width, 180); assert.equal(facts.height, 270);
  assert.deepEqual(facts.nonTransparentBounds, { left: 0, top: 75, right: 179, bottom: 194 });
  assert.equal(facts.transparent, 180 * 150); assert.equal(facts.opaque, 180 * 120);
  assert.deepEqual(facts.samples.paddingTop, [0, 0, 0, 0]); assert.deepEqual(facts.samples.paddingBottom, [0, 0, 0, 0]);
  const colors = variant === "edited" ? [[228, 71, 109], [53, 151, 206], [51, 163, 117], [240, 183, 62]]
    : [[109, 80, 199], [215, 110, 59], [43, 171, 176], [172, 73, 124]];
  for (const [index, name] of ["topLeft", "topRight", "bottomLeft", "bottomRight"].entries()) assert.deepEqual(facts.samples[name], [...colors[index], 255]);
}

async function capture(page, result, state, selector = scopeSelector) {
  await settlePaint(page);
  const scope = page.locator(selector); await scope.waitFor();
  await scope.locator("img").evaluateAll((images) => Promise.all(images.map((image) => image.decode())));
  const layout = await scope.evaluate((node) => {
    const visible = (element) => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !element.closest("[hidden],[inert]");
    const rect = (element) => { const box = element.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom }; };
    const controls = [...node.querySelectorAll("button,input,select,textarea,a[href],summary")].filter(visible);
    const targets = controls.map((element) => ({ text: (element.getAttribute("aria-label") || element.textContent || element.tagName).trim().slice(0, 90), ...rect(element) }));
    const overlaps = targets.flatMap((first, index) => targets.slice(index + 1).filter((second) =>
      Math.min(first.right, second.right) - Math.max(first.x, second.x) > 1 && Math.min(first.bottom, second.bottom) - Math.max(first.y, second.y) > 1)
      .map((second) => [first.text, second.text]));
    const korean = [...node.querySelectorAll("p,h1,h2,figcaption,button,summary,span")].filter((element) => visible(element)
      && [...element.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && /[가-힣]/u.test(child.textContent ?? "")));
    return { theme: document.documentElement.dataset.designTheme, wordBreak: getComputedStyle(node).wordBreak,
      overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      smallTargets: targets.filter((target) => target.width < 43.5 || target.height < 43.5), targets, overlaps,
      horizontalClipping: targets.filter((target) => target.x < -0.5 || target.right > innerWidth + 0.5),
      brokenImages: [...node.querySelectorAll("img")].filter(visible).filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.alt),
      wordBreakFailures: korean.filter((element) => getComputedStyle(element).wordBreak !== "keep-all").map((element) => element.textContent?.trim().slice(0, 90)),
      internalScroll: { clientHeight: node.clientHeight, scrollHeight: node.scrollHeight, horizontalOverflow: Math.max(0, node.scrollWidth - node.clientWidth) } };
  });
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const unresolved = axe.incomplete.flatMap(({ id, nodes }) => nodes.map(({ target, failureSummary }) => ({ id, target, failureSummary })));
  const contrastSelectors = unresolved.filter((entry) => entry.id === "color-contrast").flatMap((entry) => entry.target).filter((target) => typeof target === "string");
  const pixelContrast = await measureStoryPixelContrast(page, contrastSelectors);
  const unresolvedReviewed = unresolved.every((entry) => entry.id === "color-contrast" && entry.target.length > 0
    && entry.target.every((target) => typeof target === "string" && pixelContrast.some((check) => check.selector === target && check.passed)));
  const prefix = `${result.profile.name}-${result.profile.theme}-${state}`;
  const screenshots = [];
  await scope.evaluate((node) => { node.scrollTop = 0; });
  await scope.scrollIntoViewIfNeeded();
  const top = `${prefix}.png`; await page.screenshot({ path: join(output, top), fullPage: true, animations: "disabled" }); screenshots.push(top);
  if (selector === modalSelector && layout.internalScroll.scrollHeight > layout.internalScroll.clientHeight + 1) {
    await scope.locator("footer").scrollIntoViewIfNeeded();
    const footer = `${prefix}-controls.png`; await page.screenshot({ path: join(output, footer), animations: "disabled" }); screenshots.push(footer);
  }
  const violations = axe.violations.map(({ id, impact, description, nodes }) => ({ id, impact, description,
    nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
  const passed = layout.theme === result.profile.theme && layout.wordBreak === "keep-all" && layout.overflow === 0
    && layout.internalScroll.horizontalOverflow === 0 && !layout.smallTargets.length && !layout.overlaps.length && !layout.horizontalClipping.length
    && !layout.brokenImages.length && !layout.wordBreakFailures.length && !violations.length && unresolvedReviewed;
  result.states.push({ state, screenshots, ...layout, violations, unresolved, pixelContrast, passed });
  log(`${prefix}: overflow=${layout.overflow}, axe=${violations.length}, touch=${layout.smallTargets.length}`);
}

async function openEdit(page, kind, option) {
  const bar = page.getByTestId("studio-character-inline-quick-bar");
  await bar.getByRole("button", { name: new RegExp(`^${kind} ·`, "u") }).click();
  await bar.getByRole("button", { name: new RegExp(`^${option}`, "u") }).click();
  const dialog = page.getByRole("dialog", { name: "캐릭터 그림 수정", exact: true });
  await dialog.waitFor();
  await waitUntil(() => dialog.getByRole("button", { name: "수정 미리보기 생성", exact: true }).isEnabled(), "원본 읽기 또는 AI 설정 준비가 끝나지 않았습니다.");
  return dialog;
}
async function preview(page, dialog, variant, result, name) {
  const image = dialog.getByAltText("캐릭터 수정 결과", { exact: true }); await image.waitFor();
  const src = await image.getAttribute("src"); assert.ok(src);
  const facts = await pixels(page, src); verifyFittedPixels(facts, variant);
  assert.ok((await dialog.textContent()).includes("270×180 → 180×270px"), "실제 보정 크기를 미리보기에서 설명해야 합니다.");
  const file = `${result.profile.name}-${result.profile.theme}-${name}.png`;
  await writeFile(join(output, file), pngBytes(src));
  result.actions.push({ action: name, pixels: facts, png: file, pngSha256: hash(pngBytes(src)) });
  return src;
}
function verifyCommit(state, count, expectedSrc, expectedPreset) {
  assert.equal(state.commitAttempts, count);
  assert.equal(state.commitPages.length, count); assert.ok(state.commitPages.every((id) => id === "character-browser-page"));
  assert.equal(state.pixelSelectionResets, count); assert.equal(state.originalUnchanged, true); assert.equal(state.elements.length, 2);
  const selected = selectedImage(state); const backup = state.elements.find((element) => element.id !== state.selectedId);
  assert.equal(selected.src, expectedSrc); assert.deepEqual(selected.characterImagePreset, expectedPreset);
  assert.deepEqual([selected.x, selected.y, selected.width, selected.height], [20, 30, 180, 270]);
  assert.equal(selected.aiProvenance?.action, "edited"); assert.equal(selected.aiProvenance?.model, "gpt-image-1");
  assert.equal(backup?.src, state.images.source); assert.equal(backup?.hidden, true); assert.equal(backup?.locked, true);
  assert.deepEqual(backup?.characterImagePreset, { poseId: "sitting" });
}

async function runProfile(profile) {
  const result = { profile, actions: [], states: [], requests: [], expectedCancelledRequests: [], consoleErrors: [], pageErrors: [],
    failedResponses: [], failedRequests: [], blockedRequests: [], errors: [], functionalPass: false, strictErrorsZero: false };
  report.profiles.push(result);
  const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, deviceScaleFactor: 1,
    locale: "ko-KR", timezoneId: "Asia/Seoul", colorScheme: profile.theme === "light" ? "light" : "dark", reducedMotion: "reduce",
    isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile", serviceWorkers: "block" });
  await context.addInitScript(() => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
  });
  const planned = []; const allPlans = []; const byRequest = new Map();
  let images; let opened = false; let phase = "entry";
  const enqueue = (state, variant, hold = false) => {
    let release;
    const gate = new Promise((resolveGate) => { release = resolveGate; });
    const plan = { expectedSourceSha256: hash(pngBytes(selectedImage(state).src)), variant, hold, gate, release, record: null, settled: false };
    planned.push(plan); allPlans.push(plan); return plan;
  };
  const received = (plan) => waitUntil(() => plan.record, "고정 Images Edits HTTP 요청을 받지 못했습니다.");
  const settled = (plan) => waitUntil(() => plan.settled && plan.record?.terminal, "고정 HTTP 요청의 종료를 확인하지 못했습니다.");
  await context.route("**/*", async (route) => {
    const request = route.request(); const url = new URL(request.url());
    if (url.href === providerUrl && request.method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: { "access-control-allow-origin": base, "access-control-allow-methods": "POST", "access-control-allow-headers": "authorization,content-type" } });
    }
    if (url.href !== providerUrl) {
      if (url.origin === base && !url.pathname.startsWith("/api/")) return route.continue();
      result.blockedRequests.push({ origin: url.origin, path: url.pathname, method: request.method(), phase });
      return route.abort("blockedbyclient");
    }
    const plan = planned.shift();
    let record;
    try {
      assert.ok(plan && images, "미리 지정하지 않은 공급자 요청입니다."); assert.equal(request.method(), "POST");
      const body = request.postDataBuffer(); assert.ok(body);
      const form = await new Response(body, { headers: { "content-type": request.headers()["content-type"] } }).formData();
      const source = form.get("image"); assert.ok(source && typeof source !== "string" && source.type === "image/png");
      const sourceBytes = Buffer.from(await source.arrayBuffer());
      assert.equal(hash(sourceBytes), plan.expectedSourceSha256); assert.equal(sourceBytes.readUInt32BE(16), 180); assert.equal(sourceBytes.readUInt32BE(20), 270);
      assert.equal(form.get("model"), "gpt-image-1"); assert.equal(form.get("n"), "1"); assert.equal(form.has("size"), false);
      assert.equal(typeof form.get("prompt"), "string"); assert.match(form.get("prompt"), /same identity/u);
      assert.equal(request.headers().authorization, "Bearer explicit-character-browser-fixture-not-a-real-key");
      record = { index: result.requests.length + 1, phase, method: "POST", path: "/v1/images/edits", sourceSha256: hash(sourceBytes),
        sourceSize: [180, 270], fixedResponseSize: [270, 180], variant: plan.variant, expectedCancel: null, terminal: false, responseAttempted: false };
      result.requests.push(record); byRequest.set(request, record); plan.record = record;
      if (plan.hold) await plan.gate;
      record.responseAttempted = true;
      await route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": base, "cache-control": "no-store" },
        body: JSON.stringify({ data: [{ b64_json: pngBytes(images[plan.variant]).toString("base64") }] }) });
    } catch (error) {
      // 이미 특정 UI 동작으로 취소한 요청의 뒤늦은 fulfill만 구분한다. 다른 전송 실패는 모두 실패다.
      if (record?.expectedCancel && record.terminalError === "net::ERR_ABORTED") record.lateFulfillRejected = true;
      else {
        result.errors.push({ phase, message: clean(error.message) });
        try { await route.abort("failed"); } catch (cleanup) { result.errors.push({ phase: "route-cleanup", message: clean(cleanup.message) }); }
      }
    } finally { if (plan) plan.settled = true; }
  });
  const page = await context.newPage(); page.setDefaultTimeout(25_000);
  page.on("console", (message) => { if (message.type() === "error") result.consoleErrors.push({ phase, message: clean(message.text()) }); });
  page.on("pageerror", (error) => result.pageErrors.push({ phase, message: clean(error.message) }));
  page.on("response", (response) => { if (response.status() >= 400) result.failedResponses.push({ phase, path: new URL(response.url()).pathname, status: response.status() }); });
  page.on("requestfinished", (request) => { const record = byRequest.get(request); if (record) record.terminal = true; });
  page.on("requestfailed", (request) => {
    const record = byRequest.get(request); const error = request.failure()?.errorText;
    if (record) { record.terminal = true; record.terminalError = error; }
    const failure = { phase, path: new URL(request.url()).pathname, error, requestIndex: record?.index };
    if (record?.expectedCancel && error === "net::ERR_ABORTED") result.expectedCancelledRequests.push({ ...failure, reason: record.expectedCancel });
    else result.failedRequests.push(failure);
  });
  try {
    log(`${profile.name}-${profile.theme}: DEV 제품 UI를 엽니다.`);
    await page.goto(`${base}${entryPath}?theme=${profile.theme}`, { waitUntil: "networkidle", timeout: 120_000 });
    await page.getByTestId("character-image-edit-fixture").waitFor(); opened = true;
    const initial = await readFixture(page); images = initial.images;
    assert.equal(initial.sessionOwner, initial.ownerId); assert.equal(initial.commitPages.length, 0);
    result.sourcePngSha256 = hash(pngBytes(images.source));
    result.fixturePngs = [];
    for (const [name, src] of Object.entries(images)) {
      const bytes = pngBytes(src); const width = bytes.readUInt32BE(16); const height = bytes.readUInt32BE(20);
      assert.deepEqual([width, height], name === "source" ? [180, 270] : [270, 180]);
      const file = `${profile.name}-${profile.theme}-fixed-${name}.png`; await writeFile(join(output, file), bytes);
      result.fixturePngs.push({ name, file, width, height, sha256: hash(bytes) });
    }
    await capture(page, result, "idle");

    phase = "expression-double-click";
    const bar = page.getByTestId("studio-character-inline-quick-bar");
    await bar.getByRole("button", { name: /^표정 ·/u }).click();
    await capture(page, result, "expression-options");
    await bar.getByRole("button", { name: /^활짝 웃음/u }).click();
    let dialog = page.getByRole("dialog", { name: "캐릭터 그림 수정", exact: true }); await dialog.waitFor();
    const generate = dialog.getByRole("button", { name: "수정 미리보기 생성", exact: true });
    await waitUntil(() => generate.isEnabled(), "원본을 읽지 못했습니다.");
    const first = enqueue(await readFixture(page), "edited", true);
    await generate.dblclick({ delay: 60 }); await received(first); await settlePaint(page);
    assert.equal(await generate.isEnabled(), false); await dialog.getByRole("button", { name: "생성 중지", exact: true }).waitFor();
    assert.equal(result.requests.length, 1); assert.equal(first.record.terminalError, undefined);
    assert.equal((await readFixture(page)).commitPages.length, 0);
    await capture(page, result, "generating", modalSelector);
    first.release(); const edited = await preview(page, dialog, "edited", result, "expression-preview"); await settled(first);
    assert.equal((await readFixture(page)).commitPages.length, 0, "미리보기만으로 문서를 바꾸면 안 됩니다.");
    await capture(page, result, "preview", modalSelector);
    const close = dialog.getByRole("button", { name: "닫기", exact: true }); const discard = dialog.getByRole("button", { name: "결과 버리기", exact: true });
    await discard.focus(); await page.keyboard.press("Tab"); assert.equal(await close.evaluate((node) => document.activeElement === node), true);
    await page.keyboard.press("Shift+Tab"); assert.equal(await discard.evaluate((node) => document.activeElement === node), true);
    result.actions.push({ action: "one-request-for-double-click-and-native-modal-focus-loop", requests: 1 });
    await dialog.getByRole("button", { name: "원본 보관하고 적용", exact: true }).click(); await dialog.waitFor({ state: "hidden" });
    verifyCommit(await readFixture(page), 1, edited, { poseId: "sitting", expressionId: "happy" });
    assert.equal(await page.getByAltText("문서에 적용된 검증 캐릭터", { exact: true }).getAttribute("src"), edited);

    let latestSrc = edited;
    for (const [kind, option, variant, count, preset] of [
      ["포즈", "손 흔들기", "alternate", 2, { poseId: "wave", expressionId: "happy" }],
      ["의상", "겨울 코트", "edited", 3, { poseId: "wave", expressionId: "happy", outfitId: "winter-coat" }],
    ]) {
      phase = kind; dialog = await openEdit(page, kind, option);
      const before = await readFixture(page); const request = enqueue(before, variant);
      await dialog.getByRole("button", { name: "수정 미리보기 생성", exact: true }).click();
      latestSrc = await preview(page, dialog, variant, result, `${count}-preset-preview`); await settled(request);
      assert.notEqual(latestSrc, selectedImage(before).src); assert.equal((await readFixture(page)).commitPages.length, count - 1);
      await dialog.getByRole("button", { name: "원본 보관하고 적용", exact: true }).click(); await dialog.waitFor({ state: "hidden" });
      verifyCommit(await readFixture(page), count, latestSrc, preset);
    }
    await capture(page, result, "applied");
    const state = await readFixture(page); const serialized = await fixture(page, "serializeCharacterImageEditBrowserFixture");
    const restored = serialized.restored.pagesList[0]?.elements;
    assert.ok(restored); assert.equal(restored.length, 2);
    for (const element of state.elements) {
      const restoredElement = restored.find((value) => value.id === element.id);
      assert.ok(restoredElement);
      for (const key of ["src", "characterImagePreset", "hidden", "locked", "x", "y", "width", "height", "aiProvenance"]) assert.deepEqual(restoredElement[key], element[key]);
    }
    const projectFile = `${profile.name}-${profile.theme}-project.json`; await writeFile(join(output, projectFile), serialized.raw);
    result.actions.push({ action: "three-presets-one-original-backup-and-real-project-serializer", commits: 3, projectFile,
      projectSha256: hash(serialized.raw), selectedPngSha256: hash(pngBytes(latestSrc)), originalPngSha256: hash(pngBytes(images.source)),
      productionUndoTested: false, deviceOrServerPersistenceTested: false });

    phase = "stop-then-late-response";
    await fixture(page, "resetCharacterImageEditBrowserFixture"); dialog = await openEdit(page, "포즈", "손 흔들기");
    const cancelled = enqueue(await readFixture(page), "alternate", true);
    await dialog.getByRole("button", { name: "수정 미리보기 생성", exact: true }).click(); await received(cancelled);
    cancelled.record.expectedCancel = "사용자가 생성 중지 버튼을 누름";
    await dialog.getByRole("button", { name: "생성 중지", exact: true }).click();
    await dialog.getByText("생성을 중지했어요. 원본은 그대로예요.", { exact: true }).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "원본 보관하고 적용", exact: true }).isEnabled(), false);
    assert.equal((await readFixture(page)).commitPages.length, 0);
    await capture(page, result, "stopped", modalSelector);
    const retry = enqueue(await readFixture(page), "edited");
    await dialog.getByRole("button", { name: "수정 미리보기 생성", exact: true }).click();
    const retrySrc = await preview(page, dialog, "edited", result, "retry-preview"); await settled(retry);
    cancelled.release(); await settled(cancelled); await settlePaint(page);
    assert.equal(await dialog.getByAltText("캐릭터 수정 결과", { exact: true }).getAttribute("src"), retrySrc);
    assert.equal((await readFixture(page)).commitPages.length, 0);
    await dialog.getByRole("button", { name: "결과 버리기", exact: true }).click(); await dialog.waitFor({ state: "hidden" });
    const discarded = await readFixture(page); assert.equal(discarded.commitPages.length, 0); assert.equal(discarded.commitAttempts, 0); assert.equal(selectedImage(discarded).src, images.source);
    result.actions.push({ action: "stop-old-request-retry-discard-without-commit", cancelledRequestIndex: cancelled.record.index,
      laterRequestIndex: retry.record.index, lateResponseReleasedAfterNewPreview: true, nativeAbortObserved: cancelled.record.terminalError === "net::ERR_ABORTED" });

    phase = "account-switch-late-response";
    await fixture(page, "resetCharacterImageEditBrowserFixture"); dialog = await openEdit(page, "의상", "겨울 코트");
    const obsolete = enqueue(await readFixture(page), "alternate", true);
    await dialog.getByRole("button", { name: "수정 미리보기 생성", exact: true }).click(); await received(obsolete);
    const priorAuth = (await readFixture(page)).authRevision;
    obsolete.record.expectedCancel = "실제 인증 store에서 계정이 변경됨";
    await fixture(page, "switchCharacterImageEditBrowserAccount");
    await dialog.getByRole("alert").filter({ hasText: "계정·작품·원본 또는 AI 설정이 바뀌었어요." }).waitFor();
    obsolete.release(); await settled(obsolete); await settlePaint(page);
    const changed = await readFixture(page);
    assert.equal(changed.sessionOwner, "character-browser-other"); assert.ok(changed.authRevision > priorAuth);
    assert.equal(changed.commitPages.length, 0); assert.equal(changed.commitAttempts, 0); assert.equal(selectedImage(changed).src, images.source); assert.equal(changed.originalUnchanged, true);
    assert.equal(await dialog.getByAltText("캐릭터 수정 결과", { exact: true }).count(), 0);
    assert.equal(await dialog.getByRole("button", { name: "원본 보관하고 적용", exact: true }).isEnabled(), false);
    assert.equal(await dialog.getByRole("button", { name: "수정 미리보기 생성", exact: true }).isEnabled(), false);
    await capture(page, result, "account-changed", modalSelector);
    result.actions.push({ action: "real-auth-store-change-excludes-old-response", authRevisionBefore: priorAuth, authRevisionAfter: changed.authRevision,
      requestIndex: obsolete.record.index, commits: 0, nativeAbortObserved: obsolete.record.terminalError === "net::ERR_ABORTED" });
    await close.click(); await dialog.waitFor({ state: "hidden" });
    assert.equal(planned.length, 0); assert.equal(result.requests.length, 6); assert.equal(result.expectedCancelledRequests.length, 2);
    await page.waitForLoadState("networkidle");
    result.functionalPass = true;
  } catch (error) {
    result.errors.push({ phase, message: clean(error.stack || error.message) });
    try { await page.screenshot({ path: join(output, `${profile.name}-${profile.theme}-failure.png`), fullPage: true }); }
    catch (screenshotError) { result.errors.push({ phase: "failure-screenshot", message: clean(screenshotError.message) }); }
  } finally {
    for (const plan of allPlans) plan.release();
    try { await waitUntil(() => allPlans.filter((plan) => plan.record).every((plan) => plan.settled), "HTTP fixture 정리가 끝나지 않았습니다.", 3_000); }
    catch (error) { result.errors.push({ phase: "pending-route-cleanup", message: clean(error.message) }); }
    if (opened) {
      try { await fixture(page, "unmountCharacterImageEditBrowserFixture"); }
      catch (error) { result.errors.push({ phase: "fixture-cleanup", message: clean(error.message) }); }
    }
    await context.close();
    result.strictErrorsZero = !result.errors.length && !result.consoleErrors.length && !result.pageErrors.length
      && !result.failedResponses.length && !result.failedRequests.length && !result.blockedRequests.length;
    await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  }
}

try {
  await mkdir(output, { recursive: true });
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2), { flag: "wx" });
  ownsOutput = true;
  report.sourceSha256Before = await sourceHashes();
  temporary = await mkdtemp(join(tmpdir(), "toonstudio-character-browser-"));
  // 새 브라우저 문서와 loopback 개발 서버만 사용한다. 운영 API 프록시를 상속하지 않는다.
  process.env.NEST_API_URL = "http://127.0.0.1:39091";
  process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1"; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
  server = await createServer({ configFile: join(root, "apps/web/vite.config.ts"), cacheDir: join(temporary, "vite-cache"), logLevel: "warn",
    server: { host: "127.0.0.1", port: 0, watch: null }, plugins: [{ name: "character-image-edit-browser-entry", apply: "serve",
      config(config) { return { optimizeDeps: { ...config.optimizeDeps, noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "react-router-dom", "lucide-react", "@toonstudio/react-compiler-runtime-cjs"] } }; },
      configureServer(vite) {
        vite.middlewares.use(entryPath, async (request, response, next) => {
          try {
            if (request.method !== "GET") { response.statusCode = 405; response.end(); return; }
            const html = await vite.transformIndexHtml(entryPath, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>캐릭터 그림 수정 검증</title></head><body class="bg-canvas text-fg"><div id="root"></div><script type="module">${styleImports}\nimport {CharacterImageEditBrowserFixture} from "${fixtureViewModule}";import {mountCharacterImageEditBrowserFixture} from "${fixtureModule}";mountCharacterImageEditBrowserFixture(CharacterImageEditBrowserFixture);</script></body></html>`);
            response.setHeader("Content-Type", "text/html; charset=utf-8"); response.setHeader("Cache-Control", "no-store"); response.end(html);
          } catch (error) { next(error); }
        });
      },
    }] });
  await server.listen(); const address = server.httpServer?.address();
  assert.ok(address && typeof address === "object", "Vite loopback 포트를 확인하지 못했습니다."); base = `http://127.0.0.1:${address.port}`;
  const executablePath = process.env.CHROME_EXECUTABLE_PATH || process.env.PLAYWRIGHT_EXECUTABLE_PATH;
  browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true, args: ["--no-sandbox"] });
  report.browserVersion = browser.version();
  for (const profile of selected) await runProfile(profile);
  report.sourceSha256After = await sourceHashes(); assert.deepEqual(report.sourceSha256After, report.sourceSha256Before, "검증 중 제품 소스가 변경됐습니다. 최신 소스로 다시 실행해 주세요.");
} catch (error) { report.errors.push(clean(error.stack || error.message)); }
finally {
  try { await browser?.close(); } catch (error) { report.errors.push(clean(error.message)); }
  try { await server?.close(); } catch (error) { report.errors.push(clean(error.message)); }
  if (temporary) { try { await rm(temporary, { recursive: true, force: true }); } catch (error) { report.errors.push(clean(error.message)); } }
  report.passed = report.errors.length === 0 && report.profiles.length === selected.length
    && report.profiles.every((result) => result.functionalPass && result.strictErrorsZero && result.states.length >= 7 && result.states.every((state) => state.passed));
  if (ownsOutput) await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
}
log(`${ownsOutput ? "보고서: " + join(output, "report.json") : "보고서 생성 실패: 새 CHARACTER_IMAGE_EDIT_BROWSER_OUTPUT 경로를 지정해 주세요."} / ${report.passed ? "PASS" : "미충족"} / ${report.matrixComplete ? "6조건 전체" : "선택 조건만"}`);
if (!report.passed) { log("report.json의 실패 단계 확인 후 node scripts/character-image-edit-browser.mjs로 다시 실행해 주세요."); process.exitCode = 1; }
