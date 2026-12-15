/** 실제 제품 UI·SQLite 추론 큐를 검사한다. 모델 출력은 GPU 추론과 구분한 CPU 이미지 fixture다. */
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { unzipSync } from "fflate";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = process.env.STORY_DURABLE_ARTIFACTS ?? path.resolve(root, "../story-durable-images-evidence");
const port = Number(process.env.STORY_DURABLE_PORT ?? 4186), apiPort = Number(process.env.STORY_DURABLE_API_PORT ?? 4187);
const origin = `http://127.0.0.1:${port}`, apiOrigin = `http://127.0.0.1:${apiPort}`, fixtureOrigin = "https://story-runtime.example";
const python = process.env.CREATOR_TEST_PYTHON ?? "python3";
const token = "story-browser-fixture-not-a-live-token-0001";
const report = { scope: "Isolated product controls and CSS, actual SQLite gateway and browser document storage; CPU image fixture only, not GPU inference quality.", paidProviderCalls: 0, layouts: [], behavior: [], errors: [], consoleErrors: [], failedRequests: [], externalRequests: [], submittedJobs: 0 };
await fs.mkdir(output, { recursive: true });
const queueParent = process.env.STORY_DURABLE_DATA_DIR ?? output;
await fs.mkdir(queueParent, { recursive: true });
const queueDirectory = await fs.mkdtemp(path.join(queueParent, "story-queue-"));
const finish = path.join(queueDirectory, "finish-fixture");
const workerScript = path.join(queueDirectory, "fixture_server.py");
await fs.writeFile(workerScript, `import sys,os,time,json\nfrom pathlib import Path\nsys.path.insert(0,${JSON.stringify(path.join(root, "services/creator-inference"))})\nfrom app import Runtime,create_app\nfrom story_image_engine import run_story_image_items\nfrom PIL import Image\nimport uvicorn\nroot=Path(${JSON.stringify(queueDirectory)})\ndef fixture_runner(job,request):\n while not (root/'finish-fixture').exists():\n  if runtime.cancelled(job):return []\n  time.sleep(.05)\n request=request|{'inputs':[str(root/resource/'input.png') for resource in request['assets']]}\n def image(item,refs,seed,index,total):return Image.new('RGB',(item['width'],item['height']),(30+index*40,100,190))\n files=run_story_image_items(root/job,request,image,lambda *args:None)\n manifest=root/job/'storyboard-images.json'\n payload=json.loads(manifest.read_text());payload['model']='cpu-raster-fixture-not-gpu';manifest.write_text(json.dumps(payload))\n return files\nruntime=Runtime(root,${JSON.stringify(token)},runner=fixture_runner,capability_reader=lambda:{'enabled':True,'engines':{'storyboard-images':{'configured':True,'model':'fixture-only','validation':'CPU queue test'}}})\nuvicorn.run(create_app(runtime),host='127.0.0.1',port=${apiPort},log_level='error')\n`);
const virtualId = "\0story-durable-fixture";
const moduleCode = `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {useTheme} from '/src/shared/lib/theme.ts';
import {getUnifiedAiAuxSettings,saveUnifiedAiAuxSettings} from '/src/shared/ai/unified-ai-settings.ts';
import {StoryDurableImageControls} from '/src/domains/creator/planning/story-beats/StoryDurableImageControls.tsx';
import {createPlotrDocumentFromTemplate,loadPlotrDocument,savePlotrDocument} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import '/src/app/styles/globals.css';import '/src/app/styles/design-themes.css';import '/src/app/styles/unified-theme-contract.css';
saveUnifiedAiAuxSettings({...getUnifiedAiAuxSettings(),creatorRuntimeBaseUrl:${JSON.stringify(fixtureOrigin)},creatorRuntimeToken:${JSON.stringify(token)},creatorRuntimeOwner:'fixture-artist'});
const base=createPlotrDocumentFromTemplate('durable-browser-project','rofan');
const asset={...base.assets[0],id:'fixture-person',characterBible:undefined,visualNote:'short hair, blue shirt',costumeOrMaterial:'blue shirt'};
const template={...base,assets:[asset],cuts:base.cuts.slice(0,2).map((cut,i)=>({...cut,id:'fixture-cut-'+i,referencedAssetIds:[asset.id],referenceCutIds:[],blocking3d:undefined,compositionBrief:'single character standing'}))};
let initial=await loadPlotrDocument(template.projectId);if(!initial.cuts.length){await savePlotrDocument(template);initial=template;}
const fixture={useTheme,loadPlotrDocument,saved:true};window.durableFixture=fixture;
function App(){const[document,setDocument]=useState(initial);fixture.document=document;
 const change=next=>{setDocument(next);fixture.saved=false;void savePlotrDocument(next).then(saved=>{fixture.saved=saved.savedToDevice;});};
 fixture.reset=()=>change(template);fixture.edit=()=>change({...document,title:document.title+' 편집'});
 return React.createElement('main',{id:'queue-root',className:'mx-auto grid min-w-0 max-w-4xl gap-4 p-4 text-fg [word-break:keep-all]'},React.createElement('h1',{className:'text-xl font-bold'},'서버 이미지 생성 복구 검증'),React.createElement(StoryDurableImageControls,{document,onChange:change}));}
useTheme.getState().setPreference('dark');createRoot(window.document.getElementById('root')).render(React.createElement(App));
`;
let child, server, browser;
try {
  child = spawn(python, [workerScript], { env: { ...process.env, CREATOR_BROWSER_ORIGINS: origin }, stdio: ["ignore", "pipe", "pipe"] });
  let workerLog = ""; child.stdout.on("data", (chunk) => { workerLog += chunk; }); child.stderr.on("data", (chunk) => { workerLog += chunk; });
  let ready = false;
  for (let i = 0; i < 100; i++) { if (child.exitCode !== null) throw new Error(`Fixture gateway exited ${child.exitCode}: ${workerLog}`); try { const response = await fetch(`${apiOrigin}/health/live`); if (response.ok) { ready = true; break; } } catch { /* 로컬 fixture 서버 시작 전에는 다음 확인을 기다린다. */ } await new Promise((resolve) => setTimeout(resolve, 100)); }
  if (!ready) throw new Error("Fixture gateway did not become ready");
  process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1"; process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({ root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), cacheDir: path.join(root, "node_modules/.cache/story-durable-browser-vite"), logLevel: "warn", server: { host: "127.0.0.1", port, strictPort: true, watch: null, fs: { allow: [root, dependencies] } }, plugins: [{ name: "durable-image-fixture", config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "react-router-dom", "lucide-react", "@toonstudio/react-compiler-runtime-cjs"] }; }, resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return moduleCode; }, configureServer(vite) { vite.middlewares.use("/__queue-fixture", async (_req, res, next) => { try { const html = await vite.transformIndexHtml("/__queue-fixture", '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>백그라운드 생성 검증</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__story-durable-fixture"></script></body></html>'); res.setHeader("Content-Type", "text/html"); res.end(html); } catch (error) { next(error); } }); } }] });
  await server.listen(); browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  await context.addInitScript(() => localStorage.setItem("toonstudio-lang", "ko"));
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === fixtureOrigin) {
      if (url.pathname === "/jobs" && route.request().method() === "POST") report.submittedJobs++;
      // 예약된 fixture 주소만 로컬 큐로 연결하며 제품의 주소 검증은 유지한다.
      const response = await route.fetch({ url: `${apiOrigin}${url.pathname}`, headers: route.request().headers() }); await route.fulfill({ response }); return;
    }
    if (url.origin !== origin || url.pathname.startsWith("/api/")) { report.externalRequests.push(url.origin + url.pathname); await route.abort(); return; }
    await route.continue();
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => report.errors.push(error.message)); page.on("console", (message) => { if (message.type() === "error") report.consoleErrors.push(message.text()); });
  page.on("requestfailed", (request) => report.failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
  await page.goto(`${origin}/__queue-fixture`, { waitUntil: "networkidle", timeout: 90_000 });
  await page.locator("summary").click();
  const submit = page.getByRole("button", { name: "빈 컷 2개 서버에 맡기기", exact: true }); await submit.waitFor(); await submit.click();
  await page.getByText("대기 · 2컷", { exact: false }).or(page.getByText("생성 중 · 2컷", { exact: false })).first().waitFor({ timeout: 30_000 });
  await page.reload({ waitUntil: "networkidle" }); await page.locator("summary").click();
  await page.getByRole("button", { name: "서버 기록 확인", exact: true }).waitFor();
  report.behavior.push({ action: "browser reload recovers the persisted request without a second submission", passed: report.submittedJobs === 1, submittedJobs: report.submittedJobs });
  await fs.writeFile(finish, "finish");
  await page.getByRole("button", { name: "서버 기록 확인", exact: true }).click();
  await page.getByRole("button", { name: "검증 후 원고에 반영", exact: true }).waitFor({ timeout: 30_000 });
  const panel = page.locator("#queue-root");
  for (const width of [1440, 375]) for (const theme of ["light", "dark", "contrast"]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 }); await page.evaluate((theme) => window.durableFixture.useTheme.getState().setPreference(theme), theme); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
    const layout = await panel.evaluate((node) => {
      const controls = [...node.querySelectorAll("button,summary")].filter((element) => element.getBoundingClientRect().width > 0);
      return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touch: controls.filter((element) => { const box = element.getBoundingClientRect(); return box.width < 44 || box.height < 44; }).length, clipped: controls.filter((element) => element.scrollWidth > element.clientWidth + 1).length, brokenImages: [...document.images].filter((image) => !image.naturalWidth).length, controls: controls.length };
    });
    const axe = await new AxeBuilder({ page }).include("#queue-root").withRules(["color-contrast", "label", "button-name"]).analyze();
    const selectors = axe.incomplete.flatMap((entry) => entry.nodes.flatMap((node) => node.target)).filter((selector) => typeof selector === "string");
    const pixelChecks = await measureStoryPixelContrast(page, selectors);
    const passed = !layout.overflow && !layout.touch && !layout.clipped && !layout.brokenImages && !axe.violations.length && pixelChecks.every((check) => check.passed);
    const screenshot = path.join(output, `queue-${width}-${theme}.png`); await page.screenshot({ path: screenshot, fullPage: false }); report.layouts.push({ width, theme, ...layout, violations: axe.violations, pixelChecks, screenshot, passed }); await fs.writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2));
  }
  await page.getByRole("button", { name: "검증 후 원고에 반영", exact: true }).click();
  await page.waitForFunction(() => window.durableFixture.saved && window.durableFixture.document.cuts.every((cut) => cut.generatedImage));
  const saved = await page.evaluate(async () => { const f = window.durableFixture; const document = await f.loadPlotrDocument(f.document.projectId); return { panels: document.cuts.filter((cut) => cut.generatedImage).length, assets: document.assets.filter((asset) => asset.generatedImage).length, models: document.cuts.map((cut) => cut.generatedImage?.model) }; });
  report.behavior.push({ action: "verified CPU fixture originals apply after assets and persist to the document database", ...saved, passed: saved.panels === 2 && saved.assets === 1 && saved.models.every((model) => model === "cpu-raster-fixture-not-gpu") });
  const downloadEvent = page.waitForEvent("download"); await page.getByRole("button", { name: "결과 원본 ZIP", exact: true }).click(); const download = await downloadEvent;
  const zipPath = path.join(output, "verified-originals.zip"); await download.saveAs(zipPath); const files = unzipSync(new Uint8Array(await fs.readFile(zipPath)));
  report.behavior.push({ action: "downloads the manifest and all original PNG artifacts", files: Object.keys(files), passed: Object.keys(files).filter((name) => name.endsWith(".png")).length === 3 && Boolean(files["storyboard-images.json"]) });
  await fs.rm(finish); await page.evaluate(() => window.durableFixture.reset()); await page.waitForFunction(() => window.durableFixture.saved);
  await page.getByRole("button", { name: "빈 컷 2개 서버에 맡기기", exact: true }).click();
  await page.getByRole("button", { name: "서버 작업 취소", exact: true }).waitFor(); await page.getByRole("button", { name: "서버 작업 취소", exact: true }).click();
  await page.getByText("취소됨 · 2컷", { exact: false }).waitFor();
  report.behavior.push({ action: "server cancellation is confirmed without filling the new draft", passed: await page.evaluate(() => window.durableFixture.document.cuts.every((cut) => !cut.generatedImage)) });
  report.passed = report.layouts.length === 6 && report.layouts.every((entry) => entry.passed) && report.behavior.every((entry) => entry.passed) && !report.errors.length && !report.consoleErrors.length && !report.failedRequests.length && !report.externalRequests.length;
} catch (error) { report.errors.push(error instanceof Error ? error.stack : String(error)); report.passed = false; }
finally { await browser?.close(); await server?.close(); if (child && child.exitCode === null) { child.kill("SIGTERM"); await new Promise((resolve) => child.once("exit", resolve)); } await fs.writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2)); }
console.log(JSON.stringify({ passed: report.passed, layouts: report.layouts.length, behavior: report.behavior, errors: report.errors, report: path.join(output, "report.json") }));
if (!report.passed) process.exitCode = 1;
