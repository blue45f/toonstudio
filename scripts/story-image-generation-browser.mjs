/** 생성 공급자는 목으로 격리하며 실제 제품 UI·파일 해독·문서 저장·취소를 브라우저에서 검증한다. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { Image, encodePng } from "image-js";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifacts = process.env.STORY_IMAGE_ARTIFACTS ?? path.resolve(root, "../story-image-generation-evidence");
const port = Number(process.env.STORY_IMAGE_PORT ?? 4181);
const origin = `http://127.0.0.1:${port}`;
const virtualId = "\0story-image-generation-fixture";
const raster = new Image(96, 64, { colorModel: "RGBA" });
for (let y = 0; y < 64; y++) for (let x = 0; x < 96; x++) raster.setPixel(x, y, x < 48 ? [30, 120, 220, 255] : [230, 170, 60, 255]);
const bytes = Buffer.from(encodePng(raster)); const dataUrl = `data:image/png;base64,${bytes.toString("base64")}`;
const moduleCode = `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {useTheme} from '/src/shared/lib/theme.ts';
import {StoryAssetImageImport} from '/src/domains/creator/planning/story-beats/StoryAssetImageImport.tsx';
import {StoryAssetImageInput} from '/src/domains/creator/planning/story-beats/StoryAssetImageInput.tsx';
import {StoryStyleReferencePanel} from '/src/domains/creator/planning/story-beats/StoryStyleReferencePanel.tsx';
import {StoryProjectAssetImport} from '/src/domains/creator/planning/story-beats/StoryProjectAssetImport.tsx';
import {StoryImageGenerationStatus} from '/src/domains/creator/planning/story-beats/StoryImageGenerationStatus.tsx';
import {useStoryImageGeneration} from '/src/domains/creator/planning/story-beats/use-story-image-generation.ts';
import {createPlotrDocumentFromTemplate,savePlotrDocument,loadPlotrDocument} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {StudioAiLoraTrainingPanel} from '/src/domains/creator/ai/StudioAiLoraTrainingPanel.tsx';
import {saveStudioFalApiKey,browserStudioFalSessionStorage} from '/src/domains/creator/ai/studio-lora-fal.ts';
import {saveStudioLoraJobs,browserStudioLoraJobStorage,createStudioLoraJobRecord} from '/src/domains/creator/ai/studio-lora-training.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
const png=${JSON.stringify(dataUrl)};
const original=createPlotrDocumentFromTemplate('image-generation-browser','rofan');
const template={...original,assets:[{id:'asset-1',name:'검증 인물',category:'character',visualNote:'일관성 검증',costumeOrMaterial:'흰 셔츠',swatchOklch:'oklch(0.66 0.16 250)',referenceImageDataUrl:png}],artStyle:{...original.artStyle,referenceImages:[png]},cuts:Array.from({length:3},(_,i)=>({...original.cuts[0],id:'c'+i,referencedAssetIds:['asset-1']}))};
saveStudioFalApiKey(browserStudioFalSessionStorage(),'fixture-lora-key-not-live');
saveStudioLoraJobs(browserStudioLoraJobStorage(),[{...createStudioLoraJobRecord({id:'fixture-lora',characterLabel:'검증용 완료 모델',triggerWord:'fixture',kind:'style',providerRequestId:'fixture-request',statusUrl:null,responseUrl:null,trainingImageCount:4,nowIso:'2026-12-09T00:00:00.000Z'}),status:'completed',loraFileUrl:'https://cdn.example/fixture.safetensors',resultVerifiedAt:'2026-12-09T00:00:00.000Z'}]);
const fixture={mode:'success',calls:[],held:[],saved:false,useTheme,loadPlotrDocument}; window.storyImageFixture=fixture;
const generator={configurationKey:()=> 'mock-configuration',generate:async(request,signal)=>{
  fixture.calls.push(request.targetId);
  if(fixture.mode==='failure'&&request.targetId==='c1')throw new Error('검증용 공급자 실패');
  if(fixture.mode==='hold') await new Promise(resolve=>fixture.held.push(resolve));
  return {dataUrl:png,width:96,height:64,model:'mock-provider-no-charge',provider:'fixture',prompt:request.prompt,inputFingerprint:request.inputFingerprint,createdAtIso:new Date().toISOString()};
}};
function App(){
 const [document,setDocument]=useState(template);
 const change=next=>{setDocument(next);fixture.saved=false;void savePlotrDocument(next).then(result=>{fixture.saved=result.savedToDevice;});};
 const generation=useStoryImageGeneration({document,onChange:change,generator});
 fixture.document=document;fixture.reset=()=>setDocument(template);fixture.generation=generation;
 return React.createElement(MemoryRouter,null,React.createElement('main',{id:'test-root',className:'mx-auto grid min-w-0 max-w-5xl gap-4 p-4 text-fg [word-break:keep-all]'},
  React.createElement('h1',{className:'text-xl font-bold'},'이미지 생성·참조·학습 검증'),
  React.createElement('button',{type:'button',onClick:()=>void generation.generateAll(),disabled:generation.busy,className:'min-h-11 rounded-lg border border-line bg-panel p-2'},'빈 컷 이미지 생성'),
  React.createElement(StoryImageGenerationStatus,{status:generation.status,busy:generation.busy,onCancel:generation.cancel,onRetry:()=>void generation.retryFailed()}),
  React.createElement('div',{className:'grid min-w-0 gap-4 md:grid-cols-2'},
   React.createElement(StoryAssetImageImport,{document,onChange:change}),
   React.createElement(StoryStyleReferencePanel,{document,onChange:change}),
   React.createElement(StoryProjectAssetImport,{document,onChange:change}),
   React.createElement('section',{className:'min-w-0 rounded-xl border border-line bg-panel p-3'},React.createElement(StoryAssetImageInput,{asset:document.assets[0],projectId:document.projectId,onChange:asset=>change({...document,assets:document.assets.map(item=>item.id===asset.id?asset:item)})}))),
  React.createElement(StudioAiLoraTrainingPanel,{selectedImageSrc:png,onInsertImage:()=>{}})));
}
useTheme.getState().setPreference('dark');createRoot(window.document.getElementById('root')).render(React.createElement(App));
`;
const report = { scope: "제품 생성/참조/LoRA 컴포넌트 격리 렌더. 공급자 호출은 목이며 실제 유료 생성 검증이 아님.", paidProviderCalls: 0, layouts: [], behavior: [], errors: [], consoleErrors: [], externalRequests: [], failedRequests: [] };
await fs.mkdir(artifacts, { recursive: true });
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1"; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
let server, browser;
try {
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({ root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), logLevel: "warn",
    server: { host: "127.0.0.1", port, strictPort: true, watch: null, fs: { allow: [root, dependencies] } },
    plugins: [{ name: "story-image-generation-fixture", resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return moduleCode; }, configureServer(vite) {
      vite.middlewares.use("/__story-image-fixture", async (_req, res, next) => {
        try { const html = await vite.transformIndexHtml("/__story-image-fixture", '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>콘티 이미지 생성 검증</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__story-image-generation-fixture"></script></body></html>'); res.setHeader("Content-Type", "text/html"); res.end(html); } catch (error) { next(error); }
      });
    } }],
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  await context.addInitScript(() => localStorage.setItem("toonstudio-lang", "ko"));
  await context.route("**/*", async (route) => { const url = new URL(route.request().url()); if (url.origin !== origin || url.pathname.startsWith("/api/")) { report.externalRequests.push(url.origin + url.pathname); await route.abort(); } else await route.continue(); });
  const page = await context.newPage();
  page.on("pageerror", (error) => report.errors.push(error.message)); page.on("console", (message) => { if (message.type() === "error") report.consoleErrors.push(message.text()); });
  page.on("requestfailed", (request) => report.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
  await page.goto(`${origin}/__story-image-fixture`, { waitUntil: "networkidle", timeout: 90_000 });
  const panel = page.locator("#test-root"); await panel.waitFor({ timeout: 30_000 });
  for (const width of [1440, 375]) for (const theme of ["light", "dark", "contrast"]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 }); await page.evaluate((theme) => window.storyImageFixture.useTheme.getState().setPreference(theme), theme); await page.evaluate(() => document.fonts.ready);
    const layout = await panel.evaluate((node) => {
      const visible = (element) => { const box = element.getBoundingClientRect(); const style = getComputedStyle(element); return box.width > 0 && box.height > 0 && style.display !== "none" && style.visibility !== "hidden"; };
      const controls = [...node.querySelectorAll("button,input,select,a[href]")].filter(visible);
      const touchFailures = controls.flatMap((element) => { const box = element.getBoundingClientRect(); return box.width < 44 || box.height < 44 ? [{ text: element.textContent || element.getAttribute("aria-label") || element.tagName, width: box.width, height: box.height }] : []; });
      const clipped = controls.flatMap((element) => { const box = element.getBoundingClientRect(); const parent = node.getBoundingClientRect(); return box.left < parent.left - 0.5 || box.right > parent.right + 0.5 || element.scrollWidth > element.clientWidth + 1 ? [element.textContent || element.tagName] : []; });
      const overlaps = []; for (let a = 0; a < controls.length; a++) for (let b = a + 1; b < controls.length; b++) { const first = controls[a].getBoundingClientRect(); const second = controls[b].getBoundingClientRect(); if (Math.min(first.right, second.right) - Math.max(first.left, second.left) > 1 && Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 1) overlaps.push([controls[a].tagName, controls[b].tagName]); }
      const wordBreakFailures = [...node.querySelectorAll("p,label,h1,h4,button")].filter((element) => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== "keep-all").map((element) => element.tagName);
      return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touchFailures, clipped, overlaps, wordBreakFailures, brokenImages: [...document.images].filter((image) => image.naturalWidth === 0).length, controls: controls.length };
    });
    const axe = await new AxeBuilder({ page }).include("#test-root").withRules(["color-contrast", "label", "button-name"]).analyze();
    const incomplete = axe.incomplete.flatMap((entry) => entry.nodes.flatMap((node) => node.target)).filter((selector) => typeof selector === "string");
    const pixelChecks = await measureStoryPixelContrast(page, incomplete);
    const passed = !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.wordBreakFailures.length && !layout.brokenImages && !axe.violations.length && pixelChecks.every((item) => item.passed);
    const screenshot = path.join(artifacts, `image-generation-${width}-${theme}.png`); await page.screenshot({ path: screenshot, fullPage: true });
    report.layouts.push({ width, theme, ...layout, axeViolations: axe.violations, pixelChecks, screenshot, passed }); console.log(`이미지 UI ${width}px ${theme}: ${passed ? "PASS" : "FAIL"}`);
  }
  await page.evaluate(() => { window.storyImageFixture.mode = "failure"; });
  await page.getByRole("button", { name: "빈 컷 이미지 생성", exact: true }).click();
  await page.getByText("검증용 공급자 실패", { exact: false }).waitFor();
  await page.evaluate(() => { window.storyImageFixture.mode = "success"; });
  await page.getByRole("button", { name: "실패한 항목만 재시도", exact: true }).click();
  await page.waitForFunction(() => window.storyImageFixture.document.cuts.every((cut) => cut.generatedImage) && window.storyImageFixture.saved);
  const generation = await page.evaluate(async () => { const f = window.storyImageFixture; const saved = await f.loadPlotrDocument(f.document.projectId); return { images: f.document.cuts.filter((cut) => cut.generatedImage).length, savedImages: saved.cuts.filter((cut) => cut.generatedImage).length, calls: [...f.calls] }; });
  report.behavior.push({ action: "실패 항목만 재시도하고 실제 기기 문서로 저장", ...generation, passed: generation.images === 3 && generation.savedImages === 3 && generation.calls.join(",") === "c0,c1,c2,c1" });
  await page.getByLabel("이미지 파일 가져오기 (최대 24장)").setInputFiles({ name: "새 소재.png", mimeType: "image/png", buffer: bytes });
  await page.waitForFunction(() => window.storyImageFixture.document.assets.length === 2);
  report.behavior.push({ action: "실제 PNG 파일 해독과 소재 원본 보관", passed: await page.evaluate((dataUrl) => window.storyImageFixture.document.assets[1].referenceImageDataUrl === dataUrl, dataUrl) });
  await page.evaluate(() => { const f = window.storyImageFixture; f.reset(); f.mode = "hold"; });
  await page.getByRole("button", { name: "빈 컷 이미지 생성", exact: true }).click(); await page.waitForFunction(() => window.storyImageFixture.held.length === 3);
  await page.keyboard.press("Escape"); await page.evaluate(() => { for (const resolve of window.storyImageFixture.held.splice(0)) resolve(); });
  await page.waitForFunction(() => !window.storyImageFixture.generation.busy);
  report.behavior.push({ action: "Esc 취소 뒤 늦은 공급자 성공 결과 폐기", passed: await page.evaluate(() => window.storyImageFixture.document.cuts.every((cut) => !cut.generatedImage)) });
  report.passed = report.layouts.every((row) => row.passed) && report.behavior.every((row) => row.passed) && !report.errors.length && !report.consoleErrors.length && !report.externalRequests.length && !report.failedRequests.length;
} catch (error) { report.errors.push(error instanceof Error ? error.stack : String(error)); report.passed = false; }
finally { await browser?.close(); await server?.close(); await fs.writeFile(path.join(artifacts, "report.json"), JSON.stringify(report, null, 2)); }
console.log(JSON.stringify({ passed: report.passed, layouts: report.layouts.length, behavior: report.behavior, errors: report.errors, report: path.join(artifacts, "report.json") }));
if (!report.passed) process.exitCode = 1;
