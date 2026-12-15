/** 실제 출력 컴포넌트·CSS를 격리 mounting한다. 전체 Studio route 또는 유료 공급자 검증은 아니다. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { Image, encodePng, decode } from "image-js";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { initializeCanvas, readPsd } from "ag-psd";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifacts = process.env.STORY_EXPORT_ARTIFACTS ?? path.resolve(root, "../story-export-browser-evidence");
const port = Number(process.env.STORY_EXPORT_PORT ?? 4178);
const origin = `http://127.0.0.1:${port}`;
const virtualId = "\0story-export-browser-fixture";
const raster = new Image(320, 180, { colorModel: "RGBA" });
for (let y = 0; y < 180; y += 1) for (let x = 0; x < 320; x += 1) raster.setPixel(x, y, x < 160 ? [56, 112, 175, 255] : [213, 153, 72, 255]);
const original = encodePng(raster);
const dataUrl = `data:image/png;base64,${Buffer.from(original).toString("base64")}`;
const moduleCode = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {StoryImageExportControls} from '/src/domains/creator/planning/story-beats/StoryImageExportControls.tsx';
import {createPlotrDocumentFromTemplate} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
const template=createPlotrDocumentFromTemplate('story-export-browser-fixture','rofan');
const source={dataUrl:${JSON.stringify(dataUrl)},width:320,height:180,model:'fixture-no-provider',provider:'fixture',prompt:'유료 호출 없는 합성 검증',createdAtIso:'2026-12-09T00:00:00.000Z',inputFingerprint:'fixture'};
const cut=template.cuts[0];
const document={...template,title:'이미지 내보내기 검증',cuts:Array.from({length:7},(_,index)=>({...cut,id:'export-cut-'+index,orderIndex:index,sceneTitle:(index+1)+'컷',effectLine:index===1?'focus':'none',sfxText:index===1?'번쩍':'',dialogues:[{id:'line-'+index,kind:'speech',speaker:'검증 화자',text:'긴 문장도 빠짐없이 줄을 바꾸어 출력합니다. 컷 번호 '+(index+1)}],bubblesApplied:true,generatedImage:index===6?undefined:source})),assets:[],customStylePresets:[]};
window.storyExportFixture={document,useTheme};
useTheme.getState().setPreference('dark');
createRoot(window.document.getElementById('root')).render(React.createElement('main',{className:'mx-auto min-w-0 max-w-4xl p-4'},React.createElement(StoryImageExportControls,{document})));
`;
const report = {
  scope: "실제 StoryImageExportControls와 제품 CSS를 사용한 격리 컴포넌트. 전체 /studio route 통합은 별도 검증 필요.",
  fixture: "6개 래스터 이미지와 1개 명시적인 구도 미리보기. 이미지 공급자·API·과금 호출 없음.",
  paidProviderCalls: 0, layouts: [], downloads: [], errors: [], consoleErrors: [], httpFailures: [], failedRequests: [], externalRequests: [], apiRequests: [],
};
await fs.mkdir(artifacts, { recursive: true });
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1";
process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
initializeCanvas(() => { throw new Error("검증용 PSD는 DOM을 사용하지 않습니다."); }, (width, height) => ({ width, height, colorSpace: "srgb", data: new Uint8ClampedArray(width * height * 4) }));
let server, browser;
try {
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({
    root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), logLevel: "warn",
    // 자동 탐색을 끈 검증 서버에서도 실제 출력 코덱의 CommonJS 의존성을 정상 변환한다.
    optimizeDeps: { noDiscovery: true, include: ["image-js", "pdf-lib", "ag-psd", "fflate"] },
    server: { host: "127.0.0.1", port, strictPort: true, watch: null, fs: { allow: [root, dependencies] } },
    plugins: [{
      name: "story-export-browser-fixture",
      resolveId(id) { if (id === virtualId) return virtualId; },
      load(id) { if (id === virtualId) return moduleCode; },
      configureServer(vite) {
        vite.middlewares.use("/__story-export-fixture", async (_req, res, next) => {
          try {
            const html = await vite.transformIndexHtml("/__story-export-fixture", '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>콘티 내보내기 검증</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__story-export-browser-fixture"></script></body></html>');
            res.setHeader("Content-Type", "text/html"); res.end(html);
          } catch (error) { next(error); }
        });
      },
    }],
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: "ko-KR", timezoneId: "Asia/Seoul", acceptDownloads: true });
  await context.addInitScript(() => { localStorage.setItem("toonstudio-lang", "ko"); });
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) { report.externalRequests.push(url.origin + url.pathname); await route.abort("blockedbyclient"); return; }
    if (url.pathname.startsWith("/api/")) { report.apiRequests.push(url.pathname); await route.abort("blockedbyclient"); return; }
    await route.continue();
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => report.errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") report.consoleErrors.push(message.text()); });
  page.on("response", (response) => { if (response.status() >= 400) report.httpFailures.push({ url: response.url(), status: response.status() }); });
  page.on("requestfailed", (request) => report.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
  await page.goto(`${origin}/__story-export-fixture`, { waitUntil: "networkidle", timeout: 90_000 });
  const panel = page.getByTestId("story-image-export-controls");
  await panel.waitFor({ timeout: 30_000 });
  for (const width of [1440, 375]) for (const theme of ["light", "dark", "contrast"]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.evaluate((theme) => window.storyExportFixture.useTheme.getState().setPreference(theme), theme);
    await page.evaluate(() => document.fonts.ready);
    const layout = await panel.evaluate((node) => {
      const visible = (element) => { const rect = element.getBoundingClientRect(); const style = getComputedStyle(element); return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none"; };
      const controls = [...node.querySelectorAll("button,input,select,a[href]")].filter(visible);
      const touchFailures = controls.flatMap((element) => { const rect = element.getBoundingClientRect(); return rect.width < 44 || rect.height < 44 ? [{ text: element.textContent || element.getAttribute("aria-label") || element.tagName, width: rect.width, height: rect.height }] : []; });
      const clipped = controls.flatMap((element) => { const rect = element.getBoundingClientRect(); const parent = node.getBoundingClientRect(); return rect.left < parent.left - 0.5 || rect.right > parent.right + 0.5 || element.scrollWidth > element.clientWidth + 1 ? [element.textContent || element.tagName] : []; });
      const overlaps = [];
      for (let a = 0; a < controls.length; a += 1) for (let b = a + 1; b < controls.length; b += 1) {
        const first = controls[a].getBoundingClientRect(); const second = controls[b].getBoundingClientRect();
        if (Math.min(first.right, second.right) - Math.max(first.left, second.left) > 1 && Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 1) overlaps.push([controls[a].tagName, controls[b].tagName]);
      }
      const brokenImages = [...document.images].filter((image) => image.naturalWidth === 0).map((image) => image.currentSrc || image.src);
      const wordBreakFailures = [...node.querySelectorAll("p,label,h3,button")].filter((element) => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== "keep-all").map((element) => element.tagName);
      return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touchFailures, clipped, overlaps, brokenImages, wordBreakFailures, controls: controls.length };
    });
    const axe = await new AxeBuilder({ page }).include('[data-testid="story-image-export-controls"]').withRules(["color-contrast", "label", "button-name"]).analyze();
    const unresolved = axe.incomplete.flatMap((entry) => entry.nodes.map((node) => ({ rule: entry.id, target: node.target, summary: node.failureSummary })));
    const pixelChecks = await measureStoryPixelContrast(page, unresolved.flatMap((entry) => entry.target).filter((selector) => typeof selector === "string"));
    const row = { width, theme, ...layout, axeViolations: axe.violations, unresolved, pixelChecks, passed: !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.brokenImages.length && !layout.wordBreakFailures.length && !axe.violations.length && pixelChecks.every((entry) => entry.passed) };
    row.screenshot = path.join(artifacts, `story-export-${width}-${theme}.png`);
    await page.screenshot({ path: row.screenshot, fullPage: true });
    report.layouts.push(row);
    console.log(`출력 UI ${width}px ${theme}: ${row.passed ? "PASS" : "FAIL"}`);
  }
  await panel.getByLabel("컷 너비 (px)").fill("640");
  const saveDownload = async (locator, name) => {
    const promised = page.waitForEvent("download", { timeout: 90_000 });
    await locator.click();
    const download = await Promise.race([
      promised,
      panel.getByRole("alert").waitFor({ timeout: 90_000 }).then(async () => { throw new Error(`제품 출력 오류: ${await panel.getByRole("status").innerText()}`); }),
    ]);
    const output = path.join(artifacts, name); await download.saveAs(output);
    const bytes = await fs.readFile(output);
    if (await download.failure()) throw new Error("브라우저 파일 다운로드가 실패했습니다.");
    await panel.getByRole("button", { name: "이미지 파일 다운로드", exact: true }).waitFor();
    return bytes;
  };
  for (const format of ["long-png", "pdf", "psd", "sheets-zip"]) {
    await panel.getByLabel("파일 형식", { exact: true }).selectOption(format);
    const bytes = await saveDownload(panel.getByRole("button", { name: "이미지 파일 다운로드", exact: true }), `story-${format}.${format === "long-png" ? "png" : format === "sheets-zip" ? "zip" : format}`);
    let detail;
    if (format === "long-png") { const image = decode(bytes); detail = { width: image.width, height: image.height, passed: image.width === 640 && image.height > 7 * 360 }; }
    else if (format === "pdf") { const pdf = await PDFDocument.load(bytes); detail = { pages: pdf.getPageCount(), passed: pdf.getPageCount() === 7 }; }
    else if (format === "psd") { const psd = readPsd(bytes, { useImageData: true }); detail = { groups: psd.children?.length, layers: psd.children?.map((group) => group.children?.length), passed: psd.children?.length === 7 && psd.children.every((group) => group.children?.length === 3) }; }
    else { const files = unzipSync(bytes); const sheets = Object.keys(files).filter((key) => key.startsWith("sheets/")); detail = { sheets: sheets.length, passed: sheets.length === 2 }; }
    report.downloads.push({ format, bytes: bytes.length, ...detail });
  }
  const sourceZip = await saveDownload(panel.getByRole("button", { name: "원본 출처 ZIP 다운로드", exact: true }), "story-sources.zip");
  const files = unzipSync(sourceZip);
  const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
  const savedOriginal = files[manifest.sources[0].path];
  report.downloads.push({ format: "source-zip", sourceImageCount: manifest.sources.length, passed: Buffer.from(savedOriginal).equals(Buffer.from(original)) && manifest.sources[0].sha256 === createHash("sha256").update(original).digest("hex") && manifest.provenance.c2paSignatureStatus === "not-verified" });
  report.passed = report.layouts.length === 6 && report.layouts.every((row) => row.passed) && report.downloads.length === 5 && report.downloads.every((row) => row.passed) && !report.errors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.externalRequests.length && !report.apiRequests.length;
} catch (error) {
  report.failure = error instanceof Error ? error.stack : String(error);
  report.passed = false;
} finally {
  await browser?.close();
  await server?.close();
  await fs.writeFile(path.join(artifacts, "report.json"), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ passed: report.passed, report: path.join(artifacts, "report.json"), failure: report.failure ?? null }));
if (!report.passed) process.exitCode = 1;
