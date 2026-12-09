/** 제품 편집기·CSS·실제 디코더/인코더를 검증한다. 전체 Studio route와 유료 생성 API 검증은 아니다. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifacts = process.env.GENERATED_VIDEO_ARTIFACTS ?? path.resolve(root, "../generated-video-browser-evidence");
const port = Number(process.env.GENERATED_VIDEO_PORT ?? 4180);
const origin = `http://127.0.0.1:${port}`;
const virtualId = "\0generated-video-browser-fixture";
const report = {
  scope: "실제 GeneratedClipEditor와 제품 CSS 격리 컴포넌트. /studio/generate 연결은 별도 Page/route 단위 검증이며 전체 앱 실브라우저 PASS를 뜻하지 않음.",
  fixture: "FFmpeg가 만든 빨강·초록·파랑 각 1초 영상의 실제 MP4/WebM 파일. 공급자·API·과금 요청 없음.",
  paidProviderCalls: 0, layouts: [], outputs: [], errors: [], consoleErrors: [], httpFailures: [], failedRequests: [], externalRequests: [], apiRequests: [],
};
await fs.mkdir(artifacts, { recursive: true });
const sourceWebm = path.join(artifacts, "source.webm");
const sourceMp4 = path.join(artifacts, "source.mp4");
execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=160x96:r=24:d=1", "-f", "lavfi", "-i", "color=c=green:s=160x96:r=24:d=1", "-f", "lavfi", "-i", "color=c=blue:s=160x96:r=24:d=1", "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]", "-map", "[v]", "-c:v", "libvpx-vp9", "-threads", "1", sourceWebm]);
execFileSync("ffmpeg", ["-y", "-v", "error", "-i", sourceWebm, "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-movflags", "+faststart", sourceMp4]);
const moduleCode = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {GeneratedClipEditor} from '/src/domains/creator/generative/GeneratedClipEditor.tsx';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
window.generatedVideoFixture={useTheme};
useTheme.getState().setPreference('dark');
createRoot(document.getElementById('root')).render(React.createElement('main',{className:'mx-auto min-w-0 max-w-4xl p-4'},React.createElement(GeneratedClipEditor)));
`;

function inspectOutput(filename, expectedDuration, expectedColors, { faded = false } = {}) {
  const metadata = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_name,codec_type,width,height", "-of", "json", filename], { encoding: "utf8" }));
  const packets = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time,duration_time", "-of", "json", filename], { encoding: "utf8" })).packets;
  const classify = ([r, g, b]) => r > g * 1.8 && r > b * 1.8 ? "red" : g > r * 1.8 && g > b * 1.8 ? "green" : b > r * 1.8 && b > g * 1.8 ? "blue" : "other";
  const frames = expectedColors.map(({ sec, color }) => {
    const rgb = [...execFileSync("ffmpeg", ["-v", "error", "-ss", String(sec), "-i", filename, "-frames:v", "1", "-vf", "crop=2:2:400:200", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1024 }).subarray(0, 3)];
    return { sec, rgb, expected: color, actual: classify(rgb), passed: classify(rgb) === color && (!faded || sec > 0.1 && sec < expectedDuration - 0.1 || Math.max(...rgb) < 180) };
  });
  const monotonic = packets.every((packet, index) => Math.abs(Number(packet.pts_time) - index / 24) <= 0.0011);
  const video = metadata.streams.find((stream) => stream.codec_type === "video");
  return { name: path.basename(filename), durationSec: Number(metadata.format.duration), codec: video?.codec_name, width: video?.width, height: video?.height,
    hasAudio: metadata.streams.some((stream) => stream.codec_type === "audio"), frames, frameCount: packets.length, monotonic,
    passed: Math.abs(Number(metadata.format.duration) - expectedDuration) < 0.002 && packets.length === Math.round(expectedDuration * 24) && monotonic && video?.width === 832 && video?.height === 480 && metadata.streams.length === 1 && frames.every((frame) => frame.passed) };
}

process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1";
process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
let server, browser;
try {
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({
    root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), logLevel: "warn",
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port, strictPort: true, watch: null, fs: { allow: [root, dependencies] } },
    plugins: [{
      name: "generated-video-browser-fixture",
      resolveId(id) { if (id === virtualId) return virtualId; },
      load(id) { if (id === virtualId) return moduleCode; },
      configureServer(vite) {
        vite.middlewares.use("/__generated-video-fixture", async (_req, res, next) => {
          try {
            const html = await vite.transformIndexHtml("/__generated-video-fixture", '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>영상 편집 검증</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__generated-video-browser-fixture"></script></body></html>');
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
  let downloadCount = 0; page.on("download", () => { downloadCount += 1; });
  await page.goto(`${origin}/__generated-video-fixture`, { waitUntil: "networkidle", timeout: 90_000 });
  const panel = page.getByTestId("generated-clip-editor");
  await panel.waitFor({ timeout: 30_000 });
  await panel.getByLabel("편집할 영상 파일", { exact: true }).setInputFiles(sourceWebm);
  await page.getByTestId("generated-video-segment").waitFor();
  await panel.getByRole("status").filter({ hasText: "원본 영상을 가져왔어요" }).waitFor();
  for (const width of [1440, 375]) for (const theme of ["light", "dark", "contrast"]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.evaluate((theme) => window.generatedVideoFixture.useTheme.getState().setPreference(theme), theme);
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
      const brokenVideos = [...node.querySelectorAll("video")].filter((video) => !video.videoWidth || video.error).map((video) => ({ source: video.currentSrc, error: video.error?.code }));
      const wordBreakFailures = [...node.querySelectorAll("p,label,h2,h3,button")].filter((element) => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== "keep-all").map((element) => element.tagName);
      return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touchFailures, clipped, overlaps, brokenImages, brokenVideos, wordBreakFailures, controls: controls.length };
    });
    const axe = await new AxeBuilder({ page }).include('[data-testid="generated-clip-editor"]').withRules(["color-contrast", "label", "button-name"]).analyze();
    const unresolved = axe.incomplete.flatMap((entry) => entry.nodes.map((node) => ({ rule: entry.id, target: node.target, summary: node.failureSummary })));
    const pixelChecks = await measureStoryPixelContrast(page, unresolved.flatMap((entry) => entry.target).filter((selector) => typeof selector === "string"));
    const row = { width, theme, ...layout, axeViolations: axe.violations, unresolved, pixelChecks, passed: !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.brokenImages.length && !layout.brokenVideos.length && !layout.wordBreakFailures.length && !axe.violations.length && pixelChecks.every((entry) => entry.passed) };
    row.screenshot = path.join(artifacts, `video-editor-${width}-${theme}.png`);
    await page.screenshot({ path: row.screenshot, fullPage: true }); report.layouts.push(row);
    console.log(`영상 UI ${width}px ${theme}: ${row.passed ? "PASS" : "FAIL"}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const saveDownload = async (button, filename) => {
    const promised = page.waitForEvent("download", { timeout: 90_000 });
    await button.click();
    const download = await promised;
    const output = path.join(artifacts, filename); await download.saveAs(output);
    if (await download.failure()) throw new Error("브라우저 영상 다운로드가 실패했습니다.");
    return output;
  };
  const originalPath = await saveDownload(panel.getByRole("link", { name: "원본 다운로드", exact: true }), "original-download.webm");
  const hash = async (file) => createHash("sha256").update(await fs.readFile(file)).digest("hex");
  report.originalPreserved = await hash(originalPath) === await hash(sourceWebm);
  const row = () => page.getByTestId("generated-video-segment").first();
  const applyRange = async (start, end, speed) => {
    await row().getByLabel("시작 (초)", { exact: true }).fill(String(start));
    await row().getByLabel("끝 (초)", { exact: true }).fill(String(end));
    await row().getByLabel("속도 (배)", { exact: true }).fill(String(speed));
    await row().getByRole("button", { name: "구간·속도 적용", exact: true }).click();
  };
  const exportButton = panel.getByRole("button", { name: "편집 영상 WebM 내보내기", exact: true });
  await applyRange(0.5, 2.5, 2);
  report.outputs.push(inspectOutput(await saveDownload(exportButton, "trim-speed.webm"), 1, [{ sec: 0.1, color: "red" }, { sec: 0.5, color: "green" }, { sec: 0.9, color: "blue" }]));
  await applyRange(0, 3, 1);
  await row().getByRole("button", { name: "역재생", exact: true }).click();
  report.outputs.push(inspectOutput(await saveDownload(exportButton, "reverse.webm"), 3, [{ sec: 0.2, color: "blue" }, { sec: 1.5, color: "green" }, { sec: 2.5, color: "red" }]));
  await row().getByRole("button", { name: "역재생", exact: true }).click();
  await row().getByRole("button", { name: "처음·끝 페이드", exact: true }).click();
  report.outputs.push(inspectOutput(await saveDownload(exportButton, "fade.webm"), 3, [{ sec: 0.05, color: "red" }, { sec: 1.5, color: "green" }, { sec: 2.95, color: "blue" }], { faded: true }));
  await row().getByRole("button", { name: "처음·끝 페이드", exact: true }).click();
  await row().getByLabel("분할 지점 (출력 초)", { exact: true }).fill("1");
  await row().getByRole("button", { name: "구간 나누기", exact: true }).click();
  await row().getByRole("button", { name: "뒤로", exact: true }).click();
  report.outputs.push(inspectOutput(await saveDownload(exportButton, "split-reorder.webm"), 3, [{ sec: 0.2, color: "green" }, { sec: 1.5, color: "blue" }, { sec: 2.5, color: "red" }]));
  await row().getByRole("button", { name: "뒤로", exact: true }).click();
  await row().getByRole("button", { name: "다음 구간과 합치기", exact: true }).click();
  report.joinRestored = await page.getByTestId("generated-video-segment").count() === 1;
  await panel.getByLabel("편집할 영상 파일", { exact: true }).setInputFiles(sourceMp4);
  await panel.getByRole("status").filter({ hasText: "원본 영상을 가져왔어요" }).waitFor();
  report.mp4Imported = await page.getByTestId("generated-video-segment").count() === 2;
  await row().getByRole("button", { name: "구간 제거", exact: true }).click();
  report.outputs.push(inspectOutput(await saveDownload(exportButton, "mp4-input.webm"), 3, [{ sec: 0.2, color: "red" }, { sec: 1.5, color: "green" }, { sec: 2.5, color: "blue" }]));

  const beforeCancel = downloadCount;
  await exportButton.click();
  await panel.getByRole("status").filter({ hasText: /실제 프레임 출력 중 [1-9]/u }).waitFor();
  await panel.getByRole("button", { name: "영상 작업 취소", exact: true }).click();
  await panel.getByRole("status").filter({ hasText: "작업을 취소했어요" }).waitFor();
  await page.waitForTimeout(1500);
  report.canceledWithoutDownload = downloadCount === beforeCancel && await page.getByTestId("generated-video-segment").count() === 1;
  await page.evaluate(() => { window.generatedVideoFixture.encoder = window.VideoEncoder; window.VideoEncoder = undefined; });
  await exportButton.click();
  await panel.getByRole("alert").filter({ hasText: "프레임 단위 WebM 출력을 지원하지 않아요" }).waitFor();
  report.unsupportedIsExplicit = downloadCount === beforeCancel && await panel.getByRole("link", { name: "원본 다운로드", exact: true }).isVisible();
  await page.evaluate(() => { window.VideoEncoder = window.generatedVideoFixture.encoder; });
  await panel.getByLabel("편집할 영상 파일", { exact: true }).setInputFiles({ name: "invalid.webm", mimeType: "video/webm", buffer: Buffer.from("not a video") });
  await panel.getByRole("alert").filter({ hasText: "실제 MP4 또는 WebM" }).waitFor();
  report.invalidSourcePreservedExisting = await page.getByTestId("generated-video-segment").count() === 1;
  report.passed = report.layouts.length === 6 && report.layouts.every((entry) => entry.passed) && report.outputs.length === 5 && report.outputs.every((entry) => entry.passed) && report.originalPreserved && report.joinRestored && report.mp4Imported && report.canceledWithoutDownload && report.unsupportedIsExplicit && report.invalidSourcePreservedExisting && !report.errors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.externalRequests.length && !report.apiRequests.length;
} catch (error) {
  report.failure = error instanceof Error ? error.stack : String(error); report.passed = false;
} finally {
  await browser?.close(); await server?.close();
  await fs.writeFile(path.join(artifacts, "report.json"), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ passed: report.passed, report: path.join(artifacts, "report.json"), failure: report.failure ?? null }));
if (!report.passed) process.exitCode = 1;
