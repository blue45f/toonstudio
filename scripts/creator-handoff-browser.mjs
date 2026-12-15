#!/usr/bin/env node
/**
 * 실제 Vite 앱·PDF Worker·bitmap·WebCodecs·SQLite/OPFS를 확인한다.
 * 실행: PLAYWRIGHT_EXECUTABLE_PATH=/path/to/chrome node scripts/creator-handoff-browser.mjs
 * 범위: CREATOR_HANDOFF_BROWSER_PROFILE=desktop|mobile, CREATOR_HANDOFF_BROWSER_THEME=light|dark|contrast
 * --check는 필수 소스·자산 존재만 검사한다. 실제 브라우저 검증 통과를 뜻하지 않는다.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Image, encodePng } from "image-js";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { installStudioOfflinePreviewFixture } from "./lib/studio-offline-preview-fixture.mjs";
import { installWorkflowBoundary, readWorkflowLibraryState, runModelerHandoff, runMotionWorkflow } from "./lib/creator-handoff-workflow-browser.mjs";
import { CREATOR_BACKGROUND_ASSET, classifyControlOverlaps, classifyLibraryPassiveCleanup, inspectPinnedPngResponse } from "./lib/creator-handoff-browser-evidence.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixtureFile = join(root, "e2e/fixtures/creator-handoff-browser.tsx");
const fixtureModule = `/@fs/${fixtureFile}`;
const output = resolve(process.env.CREATOR_HANDOFF_BROWSER_OUTPUT || join(root, "artifacts/creator-handoff-browser"));
const port = Number(process.env.CREATOR_HANDOFF_BROWSER_PORT || 5323);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("검증 서버 포트는 1024~65535 정수여야 합니다.");
const base = `http://127.0.0.1:${port}`;
const fixturePath = "/__creator-handoff-browser";
const pageRoute = "/studio/generate?view=tools&id=handoff-browser";
const themes = ["light", "dark", "contrast"];
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }]
  .flatMap((profile) => themes.map((theme) => ({ ...profile, theme })));
const selected = process.env.CREATOR_HANDOFF_BROWSER_PROFILE;
const selectedTheme = process.env.CREATOR_HANDOFF_BROWSER_THEME;
if (selected && !profiles.some((profile) => profile.name === selected)) throw new Error("PROFILE은 desktop 또는 mobile이어야 합니다.");
if (selectedTheme && !themes.includes(selectedTheme)) throw new Error("THEME은 light, dark 또는 contrast여야 합니다.");
const required = [fixtureFile, join(root, "apps/web/vite.config.ts"),
  join(root, "apps/web/src/domains/creator/planning/story-beats/story-manuscript-pdf.ts"),
  join(root, "e2e/fixtures/creator-handoff-browser-tracking.ts"),
  join(root, "e2e/fixtures/creator-handoff-browser-webm.ts"),
  join(root, "apps/web/src/domains/creator/generative/creative-tools/CreativeMaskMovement.tsx"),
  join(root, "apps/web/src/domains/creator/generative/creative-tools/creative-video-mask-motion.ts"),
  join(root, "apps/web/src/domains/creator/generative/creative-tools/creative-video-mask-tracking.ts"),
  join(root, "apps/web/src/domains/creator/generative/creative-tools/creative-video-mask-plan.ts"),
  join(root, "apps/web/src/domains/creator/generative/creative-tools/creative-video-mask-export.ts"),
  join(root, "apps/web/src/domains/creator/generative/creative-tools/CreativeVideoMaskEditor.tsx"),
  join(root, "apps/web/src/domains/creator/ai-assist/modeler-image-handoff.ts"),
  join(root, "apps/web/src/domains/creator/generative/motion-workflow-submission.ts"),
  join(root, "apps/web/public", CREATOR_BACKGROUND_ASSET.path)];
for (const file of required) await access(file).catch(() => { throw new Error(`검증 대상 파일이 없습니다: ${file}. 소스 통합과 필요한 정본 자산의 checkout을 확인한 뒤 다시 실행해 주세요.`); });
if (process.argv.includes("--check")) {
  console.log("검증 소스·필수 자산 경로 확인 완료. 브라우저·코덱·저장소 검증은 실행하지 않았습니다.");
  process.exit(0);
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const rgbaInputs = [
  [255, 0, 0, 255, 200, 20, 30, 128, 50, 70, 90, 0, 64, 128, 192, 255],
  [0, 0, 255, 255, 0, 255, 0, 128, 0, 0, 0, 0, 255, 255, 255, 255],
];
// 브라우저 canvas가 PNG 입력을 먼저 양자화하지 않도록 straight RGBA를 직접 인코딩한다.
const inputs = { images: rgbaInputs.map((rgba, index) => {
  const image = new Image(2, 2, { colorModel: "RGBA" });
  for (let pixel = 0; pixel < 4; pixel += 1) image.setPixel(pixel % 2, Math.floor(pixel / 2), rgba.slice(pixel * 4, pixel * 4 + 4));
  const bytes = Buffer.from(encodePng(image));
  return { name: `합성-레이어-${index + 1}.png`, width: 2, height: 2, rgba, sha256: sha256(bytes), base64: bytes.toString("base64") };
}) };
const pdf = await PDFDocument.create();
pdf.setCreationDate(new Date(0)); pdf.setModificationDate(new Date(0));
const font = await pdf.embedFont(StandardFonts.Helvetica);
const first = pdf.addPage([300, 300]);
first.drawText("[Panel 1] Rooftop", { x: 20, y: 250, size: 12, font });
first.drawText("Alice: Hello!", { x: 20, y: 220, size: 12, font });
pdf.addPage([300, 300]).drawText("[Panel 2] Street", { x: 20, y: 250, size: 12, font });
const pdfBytes = Buffer.from(await pdf.save());
const pdfText = "[Panel 1] Rooftop\nAlice: Hello!\n\n[Panel 2] Street";
const report = {
  sourceHead: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  workingTreeDirty: Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim()),
  startedAt: new Date().toISOString(), fixturePath, pageRoute,
  auth: "기존 owned-preview guest offline fixture와 Motion 전용 합성 계정 응답; 실계정 인증 검증 아님",
  boundary: "합성 PNG/WebM과 실제 PDF Worker·미디어 함수·Page 수신·SQLite/OPFS. 모델러 진입 슬롯만 fixture이며 실제 Dock/SPA/수신기를 사용. Motion은 실제 UI·원장·흐름 참조와 정확히 한 번의 합성 접수 응답. 제공자 생성·과금·서버 저장 검증 아님.",
  sourceFixtures: { pdfSha256: sha256(pdfBytes), images: inputs.images.map(({ name, width, height, rgba, sha256: hash }) => ({ name, width, height, rgba, sha256: hash })) },
  requiredBackgroundAsset: CREATOR_BACKGROUND_ASSET,
  profiles: [], errors: [],
};
let browser; let server;
const log = (message) => console.log(`[creator-handoff-browser] ${message}`);
const flush = () => writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
function deferred() { let finish; const promise = new Promise((resolvePromise) => { finish = resolvePromise; }); return { promise, resolve: () => finish() }; }
async function timeout(promise, message, milliseconds = 30000) {
  let timer;
  try { return await Promise.race([promise, new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); })]); }
  finally { clearTimeout(timer); }
}

function installObservation() {
  const workers = []; const encoders = []; const decoders = []; const bitmaps = []; let sequence = 0;
  const libraryRequests = []; const libraryLifecycle = [];
  const documentId = crypto.randomUUID();
  const stamp = () => ({ at: Date.now(), readyState: document.readyState, visibility: document.visibilityState });
  const nativeFetch = window.fetch;
  window.fetch = function observedFetch(...args) {
    const [input, init] = args;
    // 제품 apiFetch의 문자열 URL과 평범한 data init만 관찰한다. getter나 Request를 먼저 읽지 않는다.
    if (typeof input !== "string" || init != null && Object.getPrototypeOf(init) !== Object.prototype) return Reflect.apply(nativeFetch, this, args);
    const method = init == null ? undefined : Object.getOwnPropertyDescriptor(init, "method");
    const signalProperty = init == null ? undefined : Object.getOwnPropertyDescriptor(init, "signal");
    if (method && !("value" in method) || signalProperty && !("value" in signalProperty)) return Reflect.apply(nativeFetch, this, args);
    if (signalProperty?.value != null && !(signalProperty.value instanceof AbortSignal)) return Reflect.apply(nativeFetch, this, args);
    let url;
    try { url = new URL(input, location.href); }
    catch { return Reflect.apply(nativeFetch, this, args); }
    if (url.origin !== location.origin || !["/api/me", "/api/me/merge"].includes(url.pathname)) return Reflect.apply(nativeFetch, this, args);
    const entry = { id: libraryRequests.length + 1, path: url.pathname, method: method?.value ?? "GET", hasQuery: Boolean(url.search),
      documentId, documentPath: location.pathname, documentProjectId: new URL(location.href).searchParams.get("projectId"), inputKind: "string-with-data-init", started: stamp() };
    libraryRequests.push(entry);
    const signal = signalProperty?.value;
    const observeAbort = () => { entry.abort = { ...stamp(), name: signal?.reason?.name ?? null, stack: new Error("서재 요청 AbortSignal 관찰").stack }; };
    if (signal?.aborted) observeAbort(); else signal?.addEventListener("abort", observeAbort, { once: true });
    // 원래 fetch·signal·응답을 그대로 전달하고 취소 원인만 관찰한다.
    return Reflect.apply(nativeFetch, this, args);
  };
  for (const name of ["beforeunload", "pagehide", "focus", "visibilitychange"]) {
    const target = name === "visibilitychange" ? document : window;
    target.addEventListener(name, () => { if (libraryRequests.length) libraryLifecycle.push({ event: name, ...stamp() }); });
  }
  const NativeWorker = window.Worker;
  window.Worker = class extends NativeWorker {
    constructor(url, options) {
      super(url, options);
      this.observation = { id: ++sequence, url: String(url), terminated: false };
      workers.push(this.observation);
    }
    terminate() { this.observation.terminated = true; return super.terminate(); }
  };
  if (typeof window.VideoEncoder === "function") {
    const NativeEncoder = window.VideoEncoder;
    window.VideoEncoder = class extends NativeEncoder {
      constructor(options) { super(options); encoders.push(this); }
    };
  }
  if (typeof window.VideoDecoder === "function") {
    const NativeDecoder = window.VideoDecoder;
    window.VideoDecoder = class extends NativeDecoder {
      constructor(options) { super(options); decoders.push(this); }
    };
  }
  if (typeof window.createImageBitmap === "function") {
    const nativeBitmap = window.createImageBitmap.bind(window);
    window.createImageBitmap = (...args) => nativeBitmap(...args).then((bitmap) => {
      const entry = { width: bitmap.width, height: bitmap.height, closed: false }; bitmaps.push(entry);
      const close = bitmap.close.bind(bitmap); bitmap.close = () => { entry.closed = true; close(); }; return bitmap;
    });
  }
  window.creatorHandoffObservation = { library: () => ({ documentId, requests: libraryRequests, lifecycle: libraryLifecycle }), snapshot: () => ({
    workers: workers.map((worker) => ({ ...worker })), encoders: encoders.map((encoder) => ({ state: encoder.state })),
    decoders: decoders.map((decoder) => ({ state: decoder.state })), bitmaps: bitmaps.map((bitmap) => ({ ...bitmap })),
    nativeWorker: true, nativeVideoEncoder: typeof window.VideoEncoder === "function",
  }) };
}

/** axe가 판단을 보류한 실제 노드에 한해 측정 근거를 보충한다. 원래 incomplete는 보존한다. */
async function assessIncomplete(page, incomplete) {
  const assessments = [];
  for (const issue of incomplete) for (const node of issue.nodes) {
    if (node.target.length !== 1 || typeof node.target[0] !== "string") continue;
    const selector = node.target[0];
    let evidence;
    try {
      if (issue.id === "video-caption") {
        evidence = await page.evaluate((target) => window.creatorHandoffBrowser.inspectVideoCaptionRequirement(target), selector);
      } else if (issue.id === "color-contrast") {
        const target = page.locator(selector); if (await target.count() !== 1) continue;
        await target.scrollIntoViewIfNeeded();
        evidence = await target.evaluate((element) => {
          const style = getComputedStyle(element);
          const canvas = document.createElement("canvas"); canvas.width = 1; canvas.height = 1;
          const context = canvas.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
          if (!context) return { resolved: false, reason: "실제 sRGB 색상 측정 불가" };
          const rgba = (value) => {
            if (!CSS.supports("color", value)) throw new Error("CSS 색상 표현을 확인하지 못했어요.");
            context.clearRect(0, 0, 1, 1); context.fillStyle = value; context.fillRect(0, 0, 1, 1);
            return [...context.getImageData(0, 0, 1, 1).data];
          };
          const over = (front, back) => {
            const a = front[3] / 255; const b = back[3] / 255; const alpha = a + b * (1 - a);
            return alpha === 0 ? [0, 0, 0, 0] : [...front.slice(0, 3).map((v, i) => (v * a + back[i] * b * (1 - a)) / alpha), alpha * 255];
          };
          const rect = element.getBoundingClientRect();
          const foreground = rgba(style.color); const backgrounds = []; let background = [0, 0, 0, 0]; let arrow = null;
          for (let current = element; current; current = current.parentElement) {
            const s = getComputedStyle(current);
            if (Number(s.opacity) !== 1 || s.filter !== "none" || s.mixBlendMode !== "normal" || s.backgroundBlendMode !== "normal") {
              return { resolved: false, reason: "투명도·필터·혼합 효과는 별도 시각 검토 필요", element: current.tagName };
            }
            if (background[3] >= 255) continue;
            if (s.backgroundImage !== "none") {
              if (current !== element || element.tagName !== "SELECT" || s.direction !== "ltr" || !s.backgroundImage.startsWith('url("data:image/svg+xml,') || !s.backgroundImage.endsWith('")')) {
                return { resolved: false, reason: "텍스트 뒤의 이미지 배경은 자동으로 제외하지 않음", backgroundImage: s.backgroundImage };
              }
              const uri = JSON.parse(s.backgroundImage.slice(4, -1));
              const svg = new DOMParser().parseFromString(decodeURIComponent(uri.slice("data:image/svg+xml,".length)), "image/svg+xml");
              const path = svg.querySelector("path"); const size = s.backgroundSize.match(/^(auto|[\d.]+px)(?: (auto|[\d.]+px))?$/u);
              const intrinsicWidth = Number(svg.documentElement.getAttribute("width")); const intrinsicHeight = Number(svg.documentElement.getAttribute("height"));
              const width = size?.[1] === "auto" ? intrinsicWidth : size ? parseFloat(size[1]) : NaN;
              const height = !size?.[2] || size[2] === "auto" ? width * intrinsicHeight / intrinsicWidth : parseFloat(size[2]);
              const rightInset = s.backgroundPositionX.match(/^calc\(100% - ([\d.]+)px\)$/u) ?? s.backgroundPositionX.match(/^right ([\d.]+)px$/u);
              const percentage = s.backgroundPositionX.match(/^([\d.]+)%$/u); const fromLeft = s.backgroundPositionX.match(/^([\d.]+)px$/u);
              const knownArrow = svg.documentElement.localName === "svg" && svg.documentElement.children.length === 1 && path
                && ["m6 9 6 6 6-6", "M4.5 6.5 8 10l3.5-3.5"].includes(path.getAttribute("d")) && svg.documentElement.getAttribute("fill") === "none";
              const textRight = rect.right - parseFloat(s.borderRightWidth) - parseFloat(s.paddingRight);
              const areaLeft = rect.left + parseFloat(s.borderLeftWidth); const areaRight = rect.right - parseFloat(s.borderRightWidth);
              const available = areaRight - areaLeft - width;
              const offset = rightInset ? available - Number(rightInset[1]) : percentage ? available * Number(percentage[1]) / 100
                : fromLeft ? Number(fromLeft[1]) : s.backgroundPositionX === "right" ? available : NaN;
              const iconLeft = areaLeft + offset;
              const geometry = { backgroundSize: s.backgroundSize, backgroundPositionX: s.backgroundPositionX, backgroundPositionY: s.backgroundPositionY,
                backgroundOrigin: s.backgroundOrigin, backgroundRepeat: s.backgroundRepeat, paddingRight: s.paddingRight,
                intrinsicWidth, intrinsicHeight, width, height, iconLeft, textRight, areaLeft, areaRight };
              if (!knownArrow || !size || ![width, height, iconLeft].every(Number.isFinite) || width <= 0 || height <= 0 || s.backgroundRepeat !== "no-repeat"
                || s.backgroundOrigin !== "padding-box" || iconLeft < textRight || iconLeft + width > areaRight) {
                return { resolved: false, reason: "선택 화살표와 텍스트 배경 분리를 확인하지 못함", backgroundImage: s.backgroundImage, ...geometry };
              }
              arrow = { backgroundImage: s.backgroundImage, ...geometry };
            }
            const color = rgba(s.backgroundColor); backgrounds.push({ tag: current.tagName, css: s.backgroundColor, rgba: color });
            background = over(background, color);
          }
          if (background[3] < 255) return { resolved: false, reason: "불투명한 배경 색상을 확인하지 못함", backgrounds };
          const ink = over(foreground, background);
          const luminance = (color) => color.slice(0, 3).map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
          const light = luminance(ink); const dark = luminance(background); const ratio = (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
          return { resolved: ratio >= 4.5, reason: "실제 CSS 색상과 불투명 배경을 sRGB로 측정한 본문 대비", ratio, requiredRatio: 4.5,
            text: element.tagName === "SELECT" ? element.selectedOptions[0]?.textContent : element.textContent,
            foregroundCss: style.color, foreground, background, backgrounds, arrow, visible: element.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) };
        });
        if (evidence.visible === false) evidence.resolved = false;
      }
    } catch (error) { evidence = { resolved: false, reason: error.message }; }
    if (evidence) assessments.push({ id: issue.id, target: node.target, ...evidence });
  }
  return assessments;
}

function inspectDocumentImages() {
  return [...document.images].map((node, index) => {
    const box = node.getBoundingClientRect(); const css = getComputedStyle(node);
    const nativeVisible = node.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
    const hiddenAncestor = Boolean(node.closest("[hidden]")); const closedDetails = Boolean(node.closest("details:not([open])"));
    const rendered = box.width > 1 && box.height > 1 && nativeVisible && !hiddenAncestor;
    const source = node.currentSrc || node.src; const url = source ? new URL(source, location.href) : null;
    return { index, alt: node.alt, loading: node.loading, complete: node.complete, naturalWidth: node.naturalWidth, naturalHeight: node.naturalHeight,
      rendered, nativeVisible, hiddenAncestor, closedDetails, display: css.display, visibility: css.visibility, opacity: css.opacity,
      inViewport: box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight,
      rect: { x: box.x, y: box.y, width: box.width, height: box.height },
      source: url ? { protocol: url.protocol, origin: url.origin, path: ["data:", "blob:"].includes(url.protocol) ? null : url.pathname, length: source.length } : null,
      waitingExcludedBecause: rendered ? null : hiddenAncestor ? "hidden-ancestor" : !nativeVisible ? "native-checkVisibility-false" : "no-layout-box" };
  });
}

async function prepareFullPageImages(page, result, state, selector) {
  const evidence = { state, scope: "all-rendered-document-images", before: await page.evaluate(inspectDocumentImages), scrolled: [] };
  (result.imageReadiness ??= []).push(evidence);
  const handles = await page.locator("img").elementHandles();
  try {
    for (let index = 0; index < handles.length; index += 1) {
      const image = handles[index];
      const pending = await image.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return node.isConnected && !node.complete && node.loading === "lazy" && box.width > 1 && box.height > 1
          && node.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) && !node.closest("[hidden]");
      });
      if (!pending) continue;
      const record = { index, startedAt: new Date().toISOString() }; evidence.scrolled.push(record);
      // fullPage에 표시될 지연 이미지는 실제 스크롤로 불러온다. src나 loading 속성은 바꾸지 않는다.
      await image.scrollIntoViewIfNeeded();
      await page.waitForFunction((node) => node.complete, image);
      Object.assign(record, await image.evaluate((node) => ({ alt: node.alt, complete: node.complete, naturalWidth: node.naturalWidth, naturalHeight: node.naturalHeight })));
      record.finishedAt = new Date().toISOString();
    }
    await page.locator(selector).scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.images].filter((node) => {
      const box = node.getBoundingClientRect();
      return box.width > 1 && box.height > 1 && node.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) && !node.closest("[hidden]");
    }).every((node) => node.complete));
  } catch (error) { evidence.error = error.stack || String(error); throw error; }
  finally {
    try { evidence.after = await page.evaluate(inspectDocumentImages); } catch (error) { evidence.inspectionError = error.stack || String(error); }
    for (const handle of handles) await handle.dispose();
  }
}

async function capture(page, result, state, selector) {
  result.capturePhase = { state, operation: "scroll-and-fonts" };
  await page.locator(selector).scrollIntoViewIfNeeded();
  await page.evaluate(async () => { await document.fonts.ready; await new Promise((resolveFrame) => requestAnimationFrame(resolveFrame)); });
  result.capturePhase.operation = "full-page-images";
  await prepareFullPageImages(page, result, state, selector);
  const facts = await page.evaluate((scopeSelector) => {
    const scope = document.querySelector(scopeSelector); if (!scope) throw new Error("검증 화면 범위가 없습니다.");
    const visible = (node) => { const rect = node.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1 && node.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) && !node.closest("[hidden]"); };
    const bounds = (box) => ({ left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height });
    const clippingAncestors = (target) => {
      const branch = []; for (let node = target; node; node = node.parentElement) branch.push({ node, style: getComputedStyle(node) });
      return branch.slice(1).flatMap(({ node, style }, index) => {
        const clipsX = /^(auto|scroll|hidden|clip)$/u.test(style.overflowX); const clipsY = /^(auto|scroll|hidden|clip)$/u.test(style.overflowY);
        if (!clipsX && !clipsY) return [];
        const rect = node.getBoundingClientRect(); let scaleX = 1; let scaleY = 1; let geometrySupported = true;
        for (const ancestor of branch.slice(index + 1)) {
          if (ancestor.style.perspective !== "none" || !["1", "normal", ""].includes(ancestor.style.zoom)) geometrySupported = false;
          if (!["none", ""].includes(ancestor.style.scale) || !["none", ""].includes(ancestor.style.rotate) || !["none", ""].includes(ancestor.style.offsetPath)) geometrySupported = false;
          if (ancestor.style.transform === "none") continue;
          const matrix = new DOMMatrixReadOnly(ancestor.style.transform);
          if (!matrix.is2D || matrix.b !== 0 || matrix.c !== 0 || matrix.a <= 0 || matrix.d <= 0) geometrySupported = false;
          else { scaleX *= matrix.a; scaleY *= matrix.d; }
        }
        const positioned = branch.slice(0, index + 1).some((entry) => ["fixed", "absolute"].includes(entry.style.position));
        const viewport = node === document.documentElement || node === document.body || node === document.scrollingElement;
        const nonzeroClipMargin = (style.overflowX === "clip" || style.overflowY === "clip") && !/^(0|0px)$/u.test(style.overflowClipMargin);
        const reason = viewport ? "document-viewport-not-clipped-for-full-page" : positioned ? "positioned-descendant-containing-block-unproven"
          : !geometrySupported ? "transform-or-zoom-geometry-unproven" : nonzeroClipMargin ? "overflow-clip-margin-unproven" : "overflow-client-box";
        const applied = reason === "overflow-client-box" && node.clientWidth > 0 && node.clientHeight > 0;
        const left = rect.left + node.clientLeft * scaleX; const top = rect.top + node.clientTop * scaleY;
        return [{ tag: node.tagName.toLowerCase(), id: node.id || null, className: node.className, overflowX: style.overflowX, overflowY: style.overflowY,
          position: style.position, transform: style.transform, scale: style.scale, rotate: style.rotate, translate: style.translate, offsetPath: style.offsetPath,
          rect: bounds(rect), clientLeft: node.clientLeft, clientTop: node.clientTop,
          clientWidth: node.clientWidth, clientHeight: node.clientHeight, scaleX, scaleY,
          clientBox: { left, top, right: left + node.clientWidth * scaleX, bottom: top + node.clientHeight * scaleY },
          scrollLeft: node.scrollLeft, scrollTop: node.scrollTop, scrollWidth: node.scrollWidth, scrollHeight: node.scrollHeight,
          appliedX: applied && clipsX, appliedY: applied && clipsY, reason }];
      });
    };
    const seen = new Set();
    const controls = [...scope.querySelectorAll("button,input,select,textarea,summary,a[href]")].flatMap((node) => {
      const label = node.matches("input[type=checkbox],input[type=radio],input[type=file]") ? [...(node.labels || [])].find(visible) : null;
      const target = label || node; if (!visible(target) || seen.has(target)) return []; seen.add(target);
      const rect = target.getBoundingClientRect();
      const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const centerInViewport = center.x >= 0 && center.y >= 0 && center.x < innerWidth && center.y < innerHeight;
      const hit = centerInViewport ? document.elementFromPoint(center.x, center.y) : null;
      return [{ target, node, text: (node.getAttribute("aria-label") || target.textContent || node.getAttribute("type") || "").trim().slice(0, 100),
        width: rect.width, height: rect.height, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
        rawRect: bounds(rect), clippingAncestors: clippingAncestors(target),
        rawCenterHit: { ...center, inViewport: centerInViewport, hitTarget: hit ? target === hit || target.contains(hit) : null,
          topElement: hit ? { tag: hit.tagName.toLowerCase(), id: hit.id || null, className: hit.className } : null },
        source: target === node ? "control" : "associated-label" }];
    });
    const rawOverlaps = [];
    controls.forEach((one, index) => controls.slice(index + 1).forEach((two, offset) => {
      if (one.target.contains(two.target) || two.target.contains(one.target)) return;
      const width = Math.min(one.right, two.right) - Math.max(one.left, two.left);
      const height = Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top);
      if (width > 1 && height > 1) rawOverlaps.push({ first: one.text, second: two.text, firstIndex: index, secondIndex: index + offset + 1, width, height });
    }));
    const targets = controls.map((control) => Object.fromEntries(Object.entries(control).filter(([key]) => key !== "target" && key !== "node")));
    return { theme: document.documentElement.dataset.designTheme, overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      wordBreak: getComputedStyle(scope).wordBreak, touchTargets: targets,
      smallTargets: targets.filter((target) => target.width < 43.5 || target.height < 43.5), rawOverlaps,
      brokenImages: [...document.images].filter(visible).filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.alt),
      clippedButtons: controls.filter(({ node }) => node.tagName === "BUTTON" && node.scrollWidth > node.clientWidth + 1).map(({ text }) => text) };
  }, selector);
  Object.assign(facts, classifyControlOverlaps(facts.touchTargets, facts.rawOverlaps));
  const screenshot = `${result.key}-${state}.png`;
  result.capturePhase.operation = "screenshot";
  await page.screenshot({ path: join(output, screenshot), fullPage: true });
  result.capturePhase.operation = "axe";
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const details = (items) => items.map(({ id, impact, description, nodes }) => ({ id, impact, description, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
  const unresolved = details(axe.incomplete); const manualAssessments = await assessIncomplete(page, unresolved);
  const remainingUnresolved = unresolved.map((issue) => ({ ...issue, nodes: issue.nodes.filter((node) => !manualAssessments.some((assessment) => assessment.id === issue.id && assessment.resolved && JSON.stringify(assessment.target) === JSON.stringify(node.target))) })).filter((issue) => issue.nodes.length);
  const value = { state, selector, screenshot, ...facts, violations: details(axe.violations), unresolved, manualAssessments, remainingUnresolved };
  value.passed = value.theme === result.profile.theme && value.overflow === 0 && value.wordBreak === "keep-all" && !value.smallTargets.length
    && !value.overlaps.length && !value.clippedButtons.length && !value.brokenImages.length && !value.violations.length && !value.remainingUnresolved.length;
  result.states.push(value);
  result.capturePhase.operation = "complete";
  return { passed: value.passed, screenshot, overflow: value.overflow, smallTargets: value.smallTargets.length, violations: value.violations.length, unresolved: value.unresolved.length, remainingUnresolved: value.remainingUnresolved.length };
}

function videoMaskPass(value, duration = 2) {
  const black = (pixel) => pixel.slice(0, 3).every((channel) => channel <= 20) && pixel[3] === 255;
  const white = (pixel) => pixel.slice(0, 3).every((channel) => channel >= 235) && pixel[3] === 255;
  return value.width === 320 && value.height === 180 && Math.abs(value.durationSec - duration) <= 0.05
    && value.tracks.length === 1 && value.tracks[0] === 1 && value.samples.length === 3
    && black(value.samples[0].center) && white(value.samples[1].center) && black(value.samples[2].center)
    && value.samples.every((sample) => black(sample.corner));
}

async function runProfile(profile) {
  const result = { key: `${profile.name}-${profile.theme}`, profile, checks: [], states: [], consoleErrors: [], warnings: [], pageErrors: [], failedResponses: [], failedRequests: [], blockedRequests: [], dedicatedWorkers: [], requestLedger: [], lifecycle: [], imagePayloadChecks: [], navigationReadiness: [] };
  report.profiles.push(result);
  const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, deviceScaleFactor: 1, locale: "ko-KR", timezoneId: "Asia/Seoul",
    colorScheme: profile.theme === "light" ? "light" : "dark", reducedMotion: "reduce", serviceWorkers: "block", isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
  await context.addInitScript((theme) => {
    localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: theme, studioPreference: theme }, version: 0 }));
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    localStorage.setItem("toonstudio:site-experience:v1", "vivid"); sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  }, profile.theme);
  await context.addInitScript(installObservation);
  let cancelGate = null;
  const expectedAborts = new WeakMap();
  await context.route("**/*", async (requestRoute) => {
    const request = requestRoute.request(); const url = new URL(request.url());
    if (["http:", "https:"].includes(url.protocol) && url.origin !== base || url.pathname.startsWith("/api/") && !["GET", "HEAD"].includes(request.method())) {
      result.blockedRequests.push({ origin: url.origin, path: url.pathname, method: request.method() });
      return requestRoute.abort("blockedbyclient");
    }
    if (cancelGate && url.pathname.includes("pdf.worker") && !url.searchParams.has("url") && request.resourceType() === "script") {
      const gate = cancelGate; gate.request = request; gate.entered.resolve(); await gate.release.promise;
      try { await requestRoute.continue(); } catch (error) { if (!gate.cancelled) throw error; result.expectedCancelledRoute = String(error); }
      return;
    }
    return requestRoute.fallback();
  });
  const fixture = await installStudioOfflinePreviewFixture(context, base);
  let closingContext = false; let lastNetworkActivity = Date.now(); let lastImageActivity = Date.now(); let mainPage; let documentEpoch = 0;
  const pendingRequests = new Set(); const pendingImages = new Set(); const pendingImageChecks = new Set(); const requestEntries = new WeakMap();
  const workflowBoundary = await installWorkflowBoundary(context, base, result, (request) => requestEntries.get(request)?.id ?? null);
  const fixturePaths = new Set(["/api/health/capabilities", "/api/auth/session", "/api/studio-realtime/tickets", "/api/me", "/api/me/merge", "/api/studio-ai/media/status", "/api/studio-ai/motion/requests"]);
  const phase = () => ({ at: Date.now(), step: result.activePhase ?? null, capture: result.capturePhase ? { ...result.capturePhase } : null });
  const documentPath = (request) => { try { return new URL(request.frame().url()).pathname; } catch { return null; } };
  const documentProjectId = (request) => { try { return new URL(request.frame().url()).searchParams.get("projectId"); } catch { return null; } };
  context.on("request", (request) => {
    const url = new URL(request.url()); const resourceType = request.resourceType();
    let mainFrame; try { mainFrame = Boolean(mainPage && request.frame() === mainPage.mainFrame()); } catch { mainFrame = false; }
    if (mainFrame && request.isNavigationRequest() && resourceType === "document") {
      documentEpoch += 1; result.lifecycle.push({ event: "document-request", documentEpoch, path: url.pathname, ...phase() });
    }
    const mainImage = mainFrame && resourceType === "image";
    if (url.origin !== base || !fixturePaths.has(url.pathname) && !mainImage) return;
    const entry = { id: result.requestLedger.length + 1, path: url.pathname, method: request.method(), hasQuery: Boolean(url.search), documentPath: documentPath(request),
      documentProjectId: documentProjectId(request), resourceType, mainFrame, documentEpoch, epochBasis: "main-frame-document-request-sequence", started: phase() };
    result.requestLedger.push(entry); requestEntries.set(request, entry); pendingRequests.add(request); lastNetworkActivity = Date.now();
    if (mainImage) { pendingImages.add(request); lastImageActivity = Date.now(); }
    workflowBoundary.observeLibraryRequest(request, entry);
  });
  context.on("response", (response) => {
    const entry = requestEntries.get(response.request()); if (!entry) return;
    entry.response = { ...phase(), status: response.status(), contentType: response.headers()["content-type"] ?? "" };
    if (entry.resourceType !== "image" || entry.path !== CREATOR_BACKGROUND_ASSET.path) return;
    const check = { requestId: entry.id, documentEpoch: entry.documentEpoch, started: phase() }; result.imagePayloadChecks.push(check);
    const pending = (async () => {
      try {
        const error = await response.finished(); if (error) throw error;
        Object.assign(check, inspectPinnedPngResponse(await response.body(), entry.response));
      } catch (error) { check.passed = false; check.error = error.stack || String(error); }
      finally { check.finished = phase(); }
    })();
    pendingImageChecks.add(pending); void pending.then(() => pendingImageChecks.delete(pending));
  });
  const finishRequest = (request, failed) => {
    const entry = requestEntries.get(request); if (!entry) return;
    entry.finished = { ...phase(), failed, error: failed ? request.failure()?.errorText ?? null : null, closingContext };
    pendingRequests.delete(request); lastNetworkActivity = Date.now();
    if (pendingImages.delete(request)) lastImageActivity = Date.now();
  };
  context.on("requestfinished", (request) => finishRequest(request, false));
  context.on("requestfailed", (request) => finishRequest(request, true));
  context.on("close", () => {
    result.lifecycle.push({ event: "context-close", expected: closingContext, ...phase() });
    if (!closingContext) result.unexpectedContextClosure = true;
  });
  const drainFixtureRequests = async () => {
    const started = Date.now(); result.fixtureDrain = { startedAt: started };
    while (pendingRequests.size || pendingImageChecks.size || Date.now() - lastNetworkActivity < 150) {
      if (Date.now() - started > 30000) throw new Error("하네스 응답 종료를 확인하지 못했어요. requestLedger의 미완료 요청을 확인해 주세요.");
      await new Promise((resolveDrain) => setTimeout(resolveDrain, 25));
    }
    result.fixtureDrain.finishedAt = Date.now(); result.fixtureDrain.pendingIds = [];
  };
  const page = await context.newPage(); page.setDefaultTimeout(30000);
  mainPage = page;
  const settleNavigationImages = async (operation) => {
    const evidence = { operation, documentEpoch, started: phase(), pendingBefore: [...pendingImages].map((request) => requestEntries.get(request)?.id) };
    result.navigationReadiness.push(evidence); result.lifecycle.push({ event: operation, documentEpoch, ...phase() });
    try {
      await page.locator(".workspace-shell,.workspace-focused-shell").first().waitFor({ state: "visible" });
      await page.waitForFunction(() => document.documentElement.dataset.campusDistrict === "academy");
      evidence.backgrounds = await page.evaluate(async () => {
        await new Promise((resolveFrame) => requestAnimationFrame(resolveFrame));
        return [...document.querySelectorAll(".workspace-shell,.workspace-focused-shell")].flatMap((node) => [null, "::before"].map((pseudo) => {
          const style = getComputedStyle(node, pseudo); const rect = node.getBoundingClientRect();
          return { tag: node.tagName.toLowerCase(), pseudo, theme: document.documentElement.dataset.designTheme,
            backgroundImage: style.backgroundImage, opacity: style.opacity, display: style.display, width: rect.width, height: rect.height };
        }));
      });
      assert.ok(evidence.backgrounds.length > 0, "새 문서의 실제 작업 화면 배경 스타일을 확인하지 못했어요.");
      evidence.readinessObservedAt = Date.now();
      while (pendingImages.size || pendingImageChecks.size || Date.now() - Math.max(lastImageActivity, evidence.readinessObservedAt) < 150) {
        if (Date.now() - evidence.started.at > 30000) throw new Error("화면 이동 전 실제 이미지 요청이 끝나지 않았어요. 요청 시작 문서와 terminal 기록을 확인해 주세요.");
        await new Promise((resolveImage) => setTimeout(resolveImage, 25));
      }
      assert.ok(result.imagePayloadChecks.every((check) => check.passed === true), "필수 배경 응답이 고정 PNG 원본과 일치하지 않습니다.");
      evidence.passed = true;
    } catch (error) { evidence.passed = false; evidence.error = error.stack || String(error); throw error; }
    finally {
      evidence.pendingAfter = [...pendingImages].map((request) => requestEntries.get(request)?.id);
      evidence.completedImageIds = result.requestLedger.filter((entry) => entry.resourceType === "image" && entry.documentEpoch === evidence.documentEpoch && entry.finished).map((entry) => entry.id);
      evidence.finished = phase();
    }
  };
  page.on("close", () => {
    result.lifecycle.push({ event: "main-page-close", expected: closingContext, browserConnected: browser.isConnected(), ...phase() });
    if (!closingContext) result.unexpectedPageClosure = true;
  });
  page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) result.lifecycle.push({ event: "main-navigation", documentPath: new URL(frame.url()).pathname, ...phase() }); });
  let auxiliarySequence = 0;
  context.on("page", (auxiliary) => {
    if (auxiliary === page) return;
    const id = ++auxiliarySequence; result.lifecycle.push({ event: "auxiliary-page-open", id, ...phase() });
    auxiliary.on("close", () => result.lifecycle.push({ event: "auxiliary-page-close", id, ...phase() }));
  });
  const workerClosures = [];
  page.on("console", (message) => {
    const entry = { message: message.text().slice(0, 1500), url: message.location().url };
    if (message.type() === "error") result.consoleErrors.push(entry);
    if (message.type() === "warning") result.warnings.push(entry);
  });
  page.on("pageerror", (error) => result.pageErrors.push(error.stack || error.message));
  page.on("crash", () => { result.rendererCrash = true; });
  page.on("response", (response) => { if (response.status() >= 400) result.failedResponses.push({ url: response.url(), path: new URL(response.url()).pathname, method: response.request().method(), status: response.status() }); });
  page.on("requestfailed", (request) => result.failedRequests.push({ requestId: requestEntries.get(request)?.id ?? null,
    path: new URL(request.url()).pathname, method: request.method(), documentPath: documentPath(request), error: request.failure()?.errorText, expected: expectedAborts.get(request) ?? null, ...phase() }));
  page.on("worker", (worker) => { const entry = { url: worker.url(), closed: false }; const closed = deferred();
    result.dedicatedWorkers.push(entry); workerClosures.push({ entry, closed: closed.promise });
    worker.on("close", () => { entry.closed = true; closed.resolve(); }); });
  async function step(name, action) {
    result.activePhase = name; result.capturePhase = null;
    log(`${result.key}: ${name}`);
    try { const details = await action(); result.checks.push({ name, passed: details?.passed !== false, details }); }
    catch (error) {
      result.checks.push({ name, passed: false, error: error.stack || String(error) });
      await page.screenshot({ path: join(output, `${result.key}-${name}-failure.png`), fullPage: true }).catch((cause) => { result.screenshotError = String(cause); });
    }
    await flush();
  }
  try {
    await page.goto(`${base}${fixturePath}?theme=${profile.theme}`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForFunction(() => window.creatorHandoffBrowser?.ready, undefined, { timeout: 120000 });
    result.runtime = await page.evaluate(() => ({ secureContext: isSecureContext, isolated: crossOriginIsolated, opfs: typeof navigator.storage?.getDirectory === "function",
      nativeBitmap: typeof createImageBitmap === "function", videoEncoder: typeof VideoEncoder === "function", theme: document.documentElement.dataset.designTheme }));
    await step("pdf-worker-read", async () => {
      await page.getByTestId("story-multimodal-file-input").setInputFiles({ name: "합성-원고.pdf", mimeType: "application/pdf", buffer: pdfBytes });
      await page.waitForFunction((expected) => window.creatorHandoffBrowser.manuscriptText === expected, pdfText);
      await page.waitForFunction(() => { const workers = window.creatorHandoffObservation.snapshot().workers.filter((worker) => worker.url.includes("pdf.worker")); return workers.length > 0 && workers.every((worker) => worker.terminated); });
      await timeout(Promise.all(workerClosures.filter(({ entry }) => entry.url.includes("pdf.worker")).map(({ closed }) => closed)), "PDF dedicated Worker가 종료되지 않았어요.");
      const observation = await page.evaluate(() => window.creatorHandoffObservation.snapshot());
      const workerEvents = result.dedicatedWorkers.filter((worker) => worker.url.includes("pdf.worker"));
      const body = await page.getByTestId("handoff-pdf-ui").innerText();
      return { passed: workerEvents.length > 0 && workerEvents.every((worker) => worker.closed) && body.includes("원고를 적용하지 않았어요"), text: await page.getByTestId("handoff-pdf-text").innerText(), observation, workerEvents, documentApplied: false };
    });
    await step("pdf-worker-cancel", async () => {
      const before = await page.evaluate(() => window.creatorHandoffObservation.snapshot().workers.filter((worker) => worker.url.includes("pdf.worker")).length);
      const gate = { entered: deferred(), release: deferred(), cancelled: false, request: null }; cancelGate = gate;
      try {
        await page.getByTestId("story-multimodal-file-input").setInputFiles({ name: "취소-원고.pdf", mimeType: "application/pdf", buffer: pdfBytes });
        await timeout(gate.entered.promise, "취소할 실제 PDF Worker 요청이 시작되지 않았어요.");
        gate.cancelled = true; expectedAborts.set(gate.request, "이 검증에서 취소한 PDF Worker 초기 요청");
        await page.getByRole("button", { name: "가져오기 취소", exact: true }).click(); gate.release.resolve();
        await page.waitForFunction((count) => { const workers = window.creatorHandoffObservation.snapshot().workers.filter((worker) => worker.url.includes("pdf.worker")); return workers.length > count && workers.every((worker) => worker.terminated); }, before);
        const observation = await page.evaluate(() => window.creatorHandoffObservation.snapshot());
        return { passed: await page.getByTestId("handoff-pdf-text").innerText() === pdfText && (await page.getByTestId("handoff-pdf-ui").innerText()).includes("파일 가져오기를 취소했어요"), observation, originalPreviewPreserved: true };
      } finally { gate.release.resolve(); cancelGate = null; }
    });
    await step("native-layer-pixels", async () => {
      const details = await page.evaluate(() => window.creatorHandoffBrowser.verifyLayerPixels());
      return { ...details, passed: details.originalHashesExact && details.orderExact && details.dimensionsExact && details.alphaExact && details.rgbaExact && details.nativeBitmap.rgbaExact };
    });
    await step("native-video-source", async () => {
      const details = await page.evaluate(() => window.creatorHandoffBrowser.prepareVideoSource());
      return { ...details, passed: details.width === 320 && details.height === 180 && Math.abs(details.durationSec - 2) <= 0.05 && details.frames === 40 && !details.hasAudioTrack };
    });
    await step("native-video-mask", async () => {
      const details = await page.evaluate(() => window.creatorHandoffBrowser.verifyVideoMask());
      return { ...details, passed: videoMaskPass(details.output, details.sourceDuration) && details.sourceBefore === details.sourceAfter && details.progress.at(-1) === 1 };
    });
    await step("video-mask-ui", async () => {
      const ui = page.getByTestId("handoff-video-ui");
      await ui.getByLabel("시작 (초)", { exact: true }).fill("0.5"); await ui.getByLabel("끝 (초)", { exact: true }).fill("1.5");
      await ui.getByLabel("영역 선택 기준 시각 (초)", { exact: true }).fill("1");
      await ui.getByRole("button", { name: "이 프레임에서 영역 선택", exact: true }).click();
      await ui.getByRole("button", { name: "사각형", exact: true }).click();
      const canvas = ui.getByRole("img", { name: "마스크 그리기 캔버스", exact: true });
      await canvas.scrollIntoViewIfNeeded(); const bounds = await canvas.boundingBox(); assert.ok(bounds, "영역 선택 캔버스가 없습니다.");
      await page.mouse.move(bounds.x + bounds.width * 0.25, bounds.y + bounds.height * 0.25); await page.mouse.down();
      await page.mouse.move(bounds.x + bounds.width * 0.75, bounds.y + bounds.height * 0.75, { steps: 5 }); await page.mouse.up();
      await ui.getByRole("button", { name: "영상 마스크 만들기", exact: true }).click();
      await page.waitForFunction(() => window.creatorHandoffBrowser.hasUiMask(), undefined, { timeout: 90000 });
      const details = await page.evaluate(() => window.creatorHandoffBrowser.inspectUiMask());
      return { ...details, input: "실제 pointer(mouse) 사각형 그리기; mobile은 터치 viewport", passed: videoMaskPass(details) };
    });
    await step("fixture-accessibility", () => capture(page, result, "fixture", '[data-testid="creator-handoff-fixture"]'));
    await step("video-mask-tracking", async () => {
      const ui = page.getByTestId("handoff-video-ui");
      const button = (name) => ui.getByRole("button", { name, exact: true });
      const label = (name) => ui.getByLabel(name, { exact: true });
      const source = await page.evaluate(() => window.creatorHandoffBrowser.prepareVideoSource(true));
      await page.waitForFunction(() => {
        const video = document.querySelector('[data-testid="handoff-video-ui"] video');
        return video?.videoWidth === 256 && video.videoHeight === 144 && !window.creatorHandoffBrowser.hasUiMask();
      });
      await label("시작 (초)").fill("0.25"); await label("끝 (초)").fill("1.75");
      await label("영역 선택 기준 시각 (초)").fill("1");
      await button("이 프레임에서 영역 선택").click();
      await button("사각형").click();
      const canvas = ui.getByRole("img", { name: "마스크 그리기 캔버스", exact: true });
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox(); assert.ok(box, "이동 영역을 그릴 캔버스가 없습니다.");
      await page.mouse.move(box.x + box.width * 108 / 256, box.y + box.height * 52 / 144);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 148 / 256, box.y + box.height * 92 / 144, { steps: 5 });
      await page.mouse.up();
      await button("영역 이동 설정").click();
      await button("이 기기에서 이동 추적").click();
      const scoreNotice = ui.getByText(/최저 일치 점수/);
      const trackingError = ui.getByRole("alert").first();
      await scoreNotice.or(trackingError).first().waitFor({ timeout: 70000 });
      if (await trackingError.isVisible()) throw new Error(`이동 추적 실패: ${await trackingError.innerText()}`);
      const score = await scoreNotice.innerText();
      const positions = await ui.locator("select option:not(:disabled)").evaluateAll((nodes) => nodes.map((node) => Number(node.value)));
      await button("영상 마스크 만들기").click();
      await page.waitForFunction(() => window.creatorHandoffBrowser.hasUiMask(), undefined, { timeout: 90000 });
      const mask = await page.evaluate(() => window.creatorHandoffBrowser.inspectUiMask(true));
      const screen = await capture(page, result, "video-tracking", '[data-testid="handoff-video-ui"]');
      await label("영역 선택 기준 시각 (초)").fill("1.5");
      const horizontal = label("가로 이동");
      const before = Number(await horizontal.inputValue());
      assert.equal(await page.evaluate(() => window.creatorHandoffBrowser.hasUiMask()), true, "시각 이동만으로 마스크가 해제됐어요.");
      await horizontal.press("ArrowLeft");
      const after = Number(await horizontal.inputValue());
      const detached = await page.evaluate(() => !window.creatorHandoffBrowser.hasUiMask());
      return { source, positions, score, mask, before, after, detached, input: "pointer(mouse)·키보드",
        passed: screen.passed && source.frames === 32 && !source.hasAudioTrack && positions.length === 13
          && positions[0] === 250000 && positions[6] === 1000000 && positions.at(-1) === 1749000
          && mask.width === 256 && mask.height === 144 && Math.abs(mask.durationSec - 2) <= 0.05
          && mask.tracks.length === 1 && mask.tracks[0] === 1 && mask.samples.length === 7 && mask.samples.every((sample) => sample.passed)
          && before >= 29 && before <= 35 && after === before - 1 && detached };
    });
    await step("codec-resource-cleanup", async () => {
      const details = await page.evaluate(() => window.creatorHandoffObservation.snapshot());
      return { ...details, passed: details.encoders.length >= 3 && details.encoders.every((encoder) => encoder.state === "closed")
        && details.decoders.length >= 3 && details.decoders.every((decoder) => decoder.state === "closed")
        && details.bitmaps.length > 0 && details.bitmaps.every((bitmap) => bitmap.closed)
        && details.workers.filter((worker) => worker.url.includes("pdf.worker")).every((worker) => worker.terminated) };
    });
    await step("page-layer-proposal-apply", async () => {
      const before = await page.evaluate(() => window.creatorHandoffBrowser.seedArtwork()); assert.ok(before);
      await page.goto(base + pageRoute, { waitUntil: "domcontentloaded", timeout: 120000 });
      const tools = page.getByTestId("handoff-tool-fixture"); await tools.waitFor({ timeout: 120000 });
      result.applicationRuntime = await page.evaluate(() => ({ secureContext: isSecureContext, isolated: crossOriginIsolated, opfs: typeof navigator.storage?.getDirectory === "function" }));
      assert.equal(result.applicationRuntime.isolated, true, "실제 Studio 문서의 COOP/COEP 격리가 적용되어야 합니다.");
      await tools.getByRole("button", { name: "레이어 작업실로", exact: true }).click();
      const banner = page.getByRole("region", { name: "분리한 레이어 가져오기", exact: true }); await banner.waitFor({ timeout: 120000 });
      assert.deepEqual(await page.evaluate(() => window.creatorHandoffBrowser.readArtwork()), before, "제안만으로 기존 저장본이 바뀌면 안 됩니다.");
      await capture(page, result, "page-proposal", 'section[aria-label="분리한 레이어 가져오기"]');
      await banner.getByRole("button", { name: "원고에 레이어 추가", exact: true }).click(); await banner.waitFor({ state: "hidden" });
      const after = await page.evaluate(() => window.creatorHandoffBrowser.readArtwork()); assert.ok(after);
      assert.equal(after.layers.length, before.layers.length + 3); assert.equal(after.title, before.title);
      assert.equal(after.width, before.width); assert.equal(after.height, before.height);
      for (const layer of before.layers) assert.deepEqual(after.layers.find((entry) => entry.id === layer.id), layer, "기존 레이어 픽셀·메타데이터를 유지해야 합니다.");
      await capture(page, result, "page-applied", '[data-layered-stage-workbench="true"]');
      await settleNavigationImages("before-artwork-reload");
      await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
      result.lifecycle.push({ event: "after-artwork-reload-dom-ready", documentEpoch, ...phase() });
      await page.locator('[data-layered-stage-workbench="true"]').waitFor({ timeout: 120000 });
      const restored = await page.evaluate(async (url) => { await import(url); return window.creatorHandoffBrowser.readArtwork(); }, fixtureModule);
      assert.deepEqual(restored, after, "새로 열어도 실제 저장소의 원고가 같아야 합니다.");
      await settleNavigationImages("after-artwork-reload-before-modeler-goto");
      return { passed: true, before, after, restored, applicationPage: true, providerWorkbench: "합성 PNG 진입 fixture", realAccount: false };
    });
    await step("modeler-explicit-handoff", () => runModelerHandoff({ page, base, fixtureModule, result, capture, png: Buffer.from(inputs.images[0].base64, "base64") }));
    await step("motion-workflow-boundary", () => runMotionWorkflow({ page, base, fixtureModule, result, capture, boundary: workflowBoundary }));
  } catch (error) { result.setupError = error.stack || String(error); }
  finally {
    cancelGate?.release.resolve();
    result.activePhase = "profile-response-drain";
    try { await drainFixtureRequests(); }
    catch (error) { result.fixtureDrain.error = error.stack || String(error); result.fixtureDrain.pendingIds = [...pendingRequests].map((request) => requestEntries.get(request)?.id); }
    if (!page.isClosed()) {
      try {
        result.libraryBrowserObservation = await page.evaluate(() => window.creatorHandoffObservation?.library());
        result.libraryFinalState = await readWorkflowLibraryState(page);
      }
      catch (error) { result.libraryObservationError = error.stack || String(error); }
    }
    result.activePhase = "profile-cleanup"; closingContext = true;
    await context.close();
    result.fixture = { mode: fixture.mode, responses: fixture.responses, unexpectedResponses: fixture.unexpectedResponses };
    result.expectedOfflineConsole = result.consoleErrors.filter((entry) => fixture.isExpectedConsole(entry.message, entry.url));
    result.unexpectedConsole = result.consoleErrors.filter((entry) => !fixture.isExpectedConsole(entry.message, entry.url));
    result.expectedOfflineResponses = result.failedResponses.filter((entry) => entry.status === 401 && fixture.responses.some((expected) => expected.url === entry.url && expected.method === entry.method && expected.status === entry.status)
      && !fixture.unexpectedResponses.some((unexpected) => unexpected.url === entry.url));
    result.unexpectedResponses = result.failedResponses.filter((entry) => !result.expectedOfflineResponses.includes(entry));
    result.libraryCleanupClassification = classifyLibraryPassiveCleanup(result);
    if (result.libraryCleanupClassification.matched) {
      // 원시 error·expected·시각은 유지한다. 모든 근거가 일치한 requestId 한 건에만 별도 주석을 붙인다.
      const failure = result.failedRequests.find((entry) => entry.requestId === result.libraryCleanupClassification.requestId);
      failure.expectedLifecycleCancellation = { kind: result.libraryCleanupClassification.kind, requestId: failure.requestId,
        replayRequestId: result.libraryCleanupClassification.replayRequestId, rawFailurePreserved: true };
    }
    result.strictErrorsZero = !result.setupError && !result.rendererCrash && !result.unexpectedPageClosure && !result.unexpectedContextClosure && !result.fixtureDrain.error
      && !result.pageErrors.length && !result.unexpectedConsole.length && !result.unexpectedResponses.length
      && !result.failedRequests.some((entry) => !entry.expected && !entry.expectedLifecycleCancellation) && !result.blockedRequests.length && !fixture.unexpectedResponses.length
      && result.imagePayloadChecks.every((check) => check.passed === true)
      && !result.warnings.some((entry) => /fake worker/iu.test(entry.message));
    result.passed = result.strictErrorsZero && result.checks.length === 12 && result.checks.every((check) => check.passed) && result.states.every((state) => state.passed);
    await flush();
  }
}

try {
  await mkdir(output, { recursive: true }); await flush();
  process.env.NEST_API_URL = "http://127.0.0.1:4001";
  const fixturePlugin = {
    name: "creator-handoff-browser-fixture", enforce: "pre",
    resolveId(source, importer) {
      if (importer?.replaceAll("\\", "/").endsWith("/generative/StudioGenerativePage.tsx") && source === "./creative-tools/CreativeMediaWorkbench") return fixtureFile;
    },
    configureServer(vite) {
      vite.middlewares.use(async (request, response, next) => {
        const url = new URL(request.url || "/", base);
        if (url.pathname === "/__creator-handoff-inputs") { response.setHeader("Content-Type", "application/json"); response.setHeader("Cache-Control", "no-store"); response.end(JSON.stringify(inputs)); return; }
        if (url.pathname !== fixturePath) return next();
        try {
          const theme = themes.includes(url.searchParams.get("theme")) ? url.searchParams.get("theme") : "light";
          const html = await vite.transformIndexHtml(fixturePath, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>원본 파일과 로컬 인계 검증</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module">import { mountCreatorHandoffFixture } from ${JSON.stringify(fixtureModule)}; mountCreatorHandoffFixture(${JSON.stringify(theme)});</script></body></html>`);
          response.setHeader("Content-Type", "text/html; charset=utf-8"); response.end(html);
        } catch (error) { next(error); }
      });
    },
  };
  server = await createServer({ configFile: join(root, "apps/web/vite.config.ts"), server: { host: "127.0.0.1", port, strictPort: true }, plugins: [fixturePlugin] });
  await server.listen();
  browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}), headless: true, args: ["--no-sandbox"] });
  report.browserVersion = browser.version();
  for (const profile of profiles.filter((entry) => (!selected || selected === entry.name) && (!selectedTheme || selectedTheme === entry.theme))) await runProfile(profile);
} catch (error) { report.errors.push(error.stack || String(error)); log(`실행 실패: ${error.message}`); }
finally {
  await browser?.close(); await server?.close(); await mkdir(output, { recursive: true });
  report.finishedAt = new Date().toISOString(); await flush();
}
const passed = report.errors.length === 0 && report.profiles.length > 0 && report.profiles.every((profile) => profile.passed);
log(`보고서 ${join(output, "report.json")} / ${passed ? "PASS" : "미충족"}`);
if (!passed) process.exitCode = 1;
