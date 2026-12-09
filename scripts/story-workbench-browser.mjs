/** 실제 Workbench·SQLite·원본 인계 컴포넌트 통합. 전체 Studio/2D Host 라우트 검증과 구분한다. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { Image, encodePng } from "image-js";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifacts = process.env.STORY_WORKBENCH_ARTIFACTS ?? path.resolve(root, "../story-workbench-browser-evidence");
const port = Number(process.env.STORY_WORKBENCH_PORT ?? 4188);
const origin = `http://127.0.0.1:${port}`;
const virtualId = "\0story-workbench-browser-fixture";
const svgOnly = process.env.STORY_WORKBENCH_SVG_ONLY === "1";
const fixtures = [[36, 85, 142, 255], [181, 99, 35, 255]].map((color) => {
  const image = new Image(160, 96, { colorModel: "RGBA" });
  for (let y = 0; y < 96; y += 1) for (let x = 0; x < 160; x += 1) image.setPixel(x, y, color);
  const bytes = Buffer.from(encodePng(image));
  return { dataUrl: `data:image/png;base64,${bytes.toString("base64")}`, sha256: createHash("sha256").update(bytes).digest("hex") };
});

const moduleCode = `
import React,{useCallback,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter,useLocation} from 'react-router-dom';
import {PlotrStoryAtelierWorkbench} from '/src/domains/creator/planning/plotr/PlotrStoryAtelierWorkbench.tsx';
import {StoryNativeEditorHandoff} from '/src/domains/creator/planning/plotr/StoryNativeEditorHandoff.tsx';
import {readStoryNativeHandoff} from '/src/domains/creator/planning/plotr/story-native-editor-handoff.ts';
import {appendStoryNativePages} from '/src/domains/creator/planning/plotr/story-native-editor-pages.ts';
import {createStudioProjectWithInitialDocument} from '/src/domains/creator/studio-project-creation.ts';
import {createPlotrDocumentFromTemplate,savePlotrDocument,plotrStorageKey} from '/src/domains/creator/planning/plotr/plotr-device-store.ts';
import {acquireStudioLocalDatabase,probeStudioLocalDatabaseRuntime} from '/src/domains/creator/studio-local-database-runtime.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';

const pngs=${JSON.stringify(fixtures)};
const receiptKey='story-workbench-browser-fixture:creation';
const prior=localStorage.getItem(receiptKey);
const creation=prior?JSON.parse(prior):createStudioProjectWithInitialDocument(localStorage,{title:'원본 인계 브라우저 검증',kind:'webtoon',document:{width:640,height:960}});
const runtime=await probeStudioLocalDatabaseRuntime();
if(!runtime.wasm||!runtime.opfs) throw new Error('실제 SQLite/OPFS를 열지 못했습니다: '+runtime.reason);
if(!prior){
  const template=createPlotrDocumentFromTemplate(creation.project.id,'rofan');
  const source=(index)=>({dataUrl:pngs[index].dataUrl,width:160,height:96,model:'fixture-no-provider',provider:'fixture',prompt:'유료 공급자 호출 없는 실제 PNG 원본 '+index,createdAtIso:'2026-12-09T00:00:00.000Z',inputFingerprint:'source-fixture-'+index});
  const document={...template,title:'원본 바이트 보존 콘티',cuts:template.cuts.slice(0,3).map((cut,index)=>({...cut,id:'workbench-source-cut-'+index,orderIndex:index,sceneTitle:(index+1)+'컷 원본 검증',actionSummary:'보존할 행동 원문 '+index,compositionBrief:'보존할 구도 메모 '+index,dialogues:[{id:'line-'+index,speaker:'검증 화자',kind:index===1?'narration':'speech',text:'별도 말풍선에 남을 대사 '+index}],bubblesApplied:index!==1,generatedImage:source(index%2),sourceImages:index===0?[source(1)]:undefined}))};
  const result=await savePlotrDocument(document);
  if(!result.savedToDevice) throw new Error('초기 콘티 SQLite 저장이 실패했습니다.');
  localStorage.setItem(receiptKey,JSON.stringify(creation));
}
async function sqlDocument(){
  const database=await acquireStudioLocalDatabase();
  const raw=await database.asAsyncKeyValueStore('studio-plotr-workbenches').get(plotrStorageKey(creation.project.id));
  if(!raw) throw new Error('SQLite 원문이 없습니다.');
  return JSON.parse(raw);
}
const initialPages=[{id:'existing-native-page',name:'기존 작업 보존',note:'기존 페이지 메모',bg:'#ffffff',bgGrad:null,canvasH:960,elements:[{id:'existing-native-text',type:'text',text:'이전 원고의 원래 글자',x:20,y:20,width:500,fontSize:24,fill:'#111111',rotation:0}]}];
const fixture={creation,runtime,useTheme,pngs,sqlDocument,loadedFromSqlite:!!prior,initialPagesJson:JSON.stringify(initialPages)};
window.storyWorkbenchFixture=fixture;
function NativeFixture({token}){
  const [pages,setPages]=useState(initialPages);
  const [writable,setWritable]=useState(false);
  const livePages=useRef(pages);
  const liveWritable=useRef(writable);liveWritable.current=writable;
  const applied=useRef(0);
  const apply=useCallback((build)=>{
    if(!liveWritable.current) return false;
    const next=build(livePages.current);
    if(!next) return false;
    livePages.current=next;applied.current+=1;setPages(next);return true;
  },[]);
  fixture.native={setWritable,read:()=>({pages:livePages.current,applied:applied.current,writable:liveWritable.current}),tryDuplicate:async()=>{
    const saved=await readStoryNativeHandoff(token,creation.project.id,creation.document.id);
    return apply((current)=>appendStoryNativePages(current,saved,creation.document.width??640));
  }};
  return React.createElement(React.Fragment,null,
    React.createElement('main',{className:'p-4 [word-break:keep-all]'},React.createElement('h1',{className:'text-lg font-semibold'},'2D 인계 컴포넌트 검증'),React.createElement('p',null,'전체 2D Host 대신 현재 페이지 read/apply 어댑터를 연결했습니다.'),React.createElement('output',{'data-testid':'native-page-count'},pages.length+'페이지')),
    React.createElement(StoryNativeEditorHandoff,{projectId:creation.project.id,documentId:creation.document.id,token,editor:{pages,writable,apply}}));
}
function FixtureRoute(){
  const location=useLocation();
  const token=new URLSearchParams(location.search).get('storyHandoff');
  fixture.location=location.pathname+location.search;
  return token?React.createElement(NativeFixture,{token}):React.createElement('main',{className:'mx-auto max-w-[1440px] p-4'},React.createElement(PlotrStoryAtelierWorkbench,{projectId:creation.project.id,storyboardHref:creation.href}));
}
useTheme.getState().setPreference('dark');
createRoot(document.getElementById('root')).render(React.createElement(MemoryRouter,{initialEntries:['/studio/p/'+creation.project.id+'/story?view=episodes']},React.createElement(FixtureRoute)));
`;

const svgModuleCode = `
import React from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';
import {StoryThreeDBlockingStrip} from '/src/domains/creator/planning/plotr/StoryThreeDBlockingStrip.tsx';
import {createPlotrDocumentFromTemplate} from '/src/domains/creator/planning/plotr/plotr-device-store.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';import '/src/app/styles/design-themes.css';import '/src/app/styles/unified-theme-contract.css';import '/src/domains/creator/planning/plotr/plotr-story-atelier.css';
const source=createPlotrDocumentFromTemplate('story-blocking-contrast-fixture','rofan');const actors=source.assets.filter(asset=>asset.category==='character');
window.storyWorkbenchFixture={useTheme};useTheme.getState().setPreference('dark');
createRoot(document.getElementById('root')).render(React.createElement(MemoryRouter,null,React.createElement('main',{className:'mx-auto max-w-[1440px] p-4'},React.createElement('section',{className:'plotr-atelier-root p-4'},React.createElement(StoryThreeDBlockingStrip,{activeCut:source.cuts[0],previousCutSide:null,actorALabel:actors[0]?.name??'주인공 A',actorBLabel:actors[1]?.name??'상대역 B',onApplyBlocking:()=>undefined})))));
`;

const report = {
  scope: svgOnly ? "실제 StoryThreeDBlockingStrip + 제품 CSS/테마의 SVG 글자 4개 집중 검증. 전체 Workbench/SQLite/인계 검증은 이전 보고서와 구분한다." : "실제 PlotrStoryAtelierWorkbench 간편 모드 + 제품 CSS + 실제 SQLite/OPFS 원본 저장 + StoryNativeEditorHandoff. 전체 Studio/2D Host 라우트·전문가 탭·열지 않은 서랍 실행은 아님.",
  adapter: svgOnly ? "3D 배치 컴포넌트의 기존 장르 샘플과 테마를 사용한다. 이 실행에는 저장/2D 인계 어댑터를 사용하지 않는다." : "실제 생성된 대상 href를 MemoryRouter에서 처리하고 현재 페이지 read/apply 어댑터를 연결한다. 2D Host 권한·렌더러·undo·저장 엔진은 이 fixture의 검증 범위 밖이다.",
  fixture: svgOnly ? "원래 로판 장르 샘플의 첫 컷과 인물 이름. 외부 API 호출 없음." : "160×96 합성 PNG 2개를 3컷에 저장. 이미지/음성 생성 및 유료 API 호출 없음. 기존 페이지 1개와 새 이미지·대사·숨김 메모 분리를 확인한다.",
  screenshots: "메모리 한도로 화면 캡처는 viewport 단위. 레이아웃·컨트롤 및 axe 검사는 컴포넌트 전체 DOM에 적용한다.",
  followupScope: svgOnly ? "이 실행은 최신 SVG fill 텍스트 4개만 대비를 재측정한다. 이전 전체 axe·기능·인계 결과와 구분한다." : null,
  paidProviderCalls: 0, checks: [], layouts: [], errors: [], consoleErrors: [], httpFailures: [], failedRequests: [], externalRequests: [], apiRequests: [],
};
const check = (name, passed, detail = {}) => { report.checks.push({ name, passed, ...detail }); console.log(`${name}: ${passed ? "PASS" : "FAIL"}`); if (!passed) throw new Error(`기능 검증 실패: ${name}`); };
await fs.mkdir(artifacts, { recursive: true });
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS = "1";
process.env.TOONSTUDIO_VITE_DISABLE_WATCH = "1";

async function measureLayout(page, selector, surface, width, theme) {
  const panel = page.locator(selector);
  await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
  await page.evaluate((theme) => window.storyWorkbenchFixture.useTheme.getState().setPreference(theme), theme);
  await page.evaluate(async () => { await document.fonts.ready; document.activeElement?.blur(); window.scrollTo(0, 0); });
  const layout = await panel.evaluate((node) => {
    const visible = (element) => {
      const box = element.getBoundingClientRect(); const style = getComputedStyle(element);
      if (box.width <= 0 || box.height <= 0 || style.visibility === "hidden" || style.display === "none" || element.closest('[hidden],[aria-hidden="true"]')) return false;
      for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor.matches("details:not([open])")) {
          const summary = ancestor.querySelector(":scope > summary");
          if (!summary || !summary.contains(element)) return false;
        }
      }
      return element.checkVisibility({ contentVisibilityAuto: true });
    };
    const describe = (element) => ({ tag: element.tagName, testId: element.getAttribute("data-testid"), name: (element.getAttribute("aria-label") || element.textContent || element.getAttribute("placeholder") || "").trim().slice(0, 150) });
    const hiddenInputMappings = [];
    const controls = [...node.querySelectorAll("button,input,select,textarea,a[href],summary")].filter(visible).flatMap((element) => {
      if (element.matches('input[type="file"].sr-only')) {
        const label = element.closest("label");
        const trigger = label ?? (element.getAttribute("data-testid") === "story-multimodal-file-input" ? node.querySelector('[data-testid="story-attach-file-btn"]') : null);
        if (trigger && visible(trigger)) { hiddenInputMappings.push({ input: describe(element), trigger: describe(trigger) }); return [trigger]; }
        return [element];
      }
      return [element];
    });
    const unique = [...new Set(controls)];
    const touchFailures = unique.flatMap((element) => { const box = element.getBoundingClientRect(); return box.width < 43.99 || box.height < 43.99 ? [{ ...describe(element), width: box.width, height: box.height }] : []; });
    const clipped = unique.flatMap((element) => {
      const box = element.getBoundingClientRect();
      const container = node.getBoundingClientRect();
      if (box.left < container.left - 1 || box.right > container.right + 1) return [{ ...describe(element), reason: "컨테이너 바깥" }];
      // 입력 자체의 가로 스크롤 및 의도한 스크롤 영역은 잘린 레이블로 세지 않는다.
      if (!element.matches("input,textarea,select") && element.scrollWidth > element.clientWidth + 1) return [{ ...describe(element), reason: "컨트롤 레이블 가로 잘림" }];
      return [];
    });
    const overlaps = [];
    for (let first = 0; first < unique.length; first += 1) for (let second = first + 1; second < unique.length; second += 1) {
      const a = unique[first]; const b = unique[second];
      if (a.contains(b) || b.contains(a)) continue;
      const aa = a.getBoundingClientRect(); const bb = b.getBoundingClientRect();
      if (Math.min(aa.right, bb.right) - Math.max(aa.left, bb.left) > 1 && Math.min(aa.bottom, bb.bottom) - Math.max(aa.top, bb.top) > 1) overlaps.push([describe(a), describe(b)]);
    }
    const brokenImages = [...document.images].filter((image) => !image.complete || image.naturalWidth === 0).map((image) => ({ src: image.currentSrc.startsWith("data:") ? image.currentSrc.slice(0, 30) : image.currentSrc || image.src, alt: image.alt }));
    return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touchFailures, clipped, overlaps, brokenImages, imageCount: document.images.length, controls: unique.length, hiddenInputMappings };
  });
  const axe = svgOnly ? { violations: [], incomplete: [] } : await new AxeBuilder({ page }).include(selector).withRules(["color-contrast", "label", "button-name", "link-name"]).analyze();
  const unresolved = axe.incomplete.flatMap((entry) => entry.nodes.map((node) => ({ rule: entry.id, target: node.target, summary: node.failureSummary })));
  const selectors = svgOnly ? ['[data-testid="story-3d-actor-a"] > text[y="4"]', '[data-testid="story-3d-actor-a"] > text[data-role="actor-name"]', '[data-testid="story-3d-actor-b"] > text[y="4"]', '[data-testid="story-3d-actor-b"] > text[data-role="actor-name"]'] : unresolved.filter((entry) => entry.rule === "color-contrast").flatMap((entry) => entry.target).filter((selector) => typeof selector === "string");
  const pixelChecks = await measureStoryPixelContrast(page, selectors);
  const row = { surface, width, theme, ...layout, axeRan: !svgOnly, axeViolations: axe.violations, unresolved, pixelChecks, passed: !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.brokenImages.length && !axe.violations.length && unresolved.every((entry) => entry.rule === "color-contrast") && pixelChecks.every((entry) => entry.passed) };
  await page.evaluate(() => window.scrollTo(0, 0));
  row.screenshot = path.join(artifacts, `story-${surface}-${width}-${theme}.png`);
  await page.screenshot({ path: row.screenshot, animations: "disabled" });
  report.layouts.push(row);
  await fs.writeFile(path.join(artifacts, "report.json"), JSON.stringify({ ...report, running: true }, null, 2));
  console.log(`${surface} ${width}px ${theme}: ${row.passed ? "PASS" : "FAIL"}`);
}

let server, browser;
try {
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({
    root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), logLevel: "warn",
    cacheDir: path.join(root, svgOnly ? "node_modules/.cache/story-blocking-contrast-browser-vite" : "node_modules/.vite-story-workbench-browser"),
    server: { host: "127.0.0.1", port, strictPort: true, watch: null, fs: { allow: [root, dependencies] } },
    plugins: [{ name: "story-workbench-browser-fixture",
      // Inline config의 배열은 기본 3D 선번들 목록과 병합되므로 여기서 실제 열리는 화면의 목록으로 대체한다.
      config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "react-router-dom", "lucide-react", "@toonstudio/react-compiler-runtime-cjs"] }; },
      resolveId(id) { if (id === virtualId) return virtualId; }, load(id) { if (id === virtualId) return svgOnly ? svgModuleCode : moduleCode; },
      configureServer(vite) {
        vite.middlewares.use("/__story-workbench-fixture", async (_req, res, next) => {
          try {
            const html = await vite.transformIndexHtml("/__story-workbench-fixture", '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>콘티 원본 저장 및 인계 검증</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__story-workbench-browser-fixture"></script></body></html>');
            res.setHeader("Content-Type", "text/html"); res.end(html);
          } catch (error) { next(error); }
        });
      },
    }],
  });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: "ko-KR", timezoneId: "Asia/Seoul", reducedMotion: "reduce" });
  await context.addInitScript((expectedOrigin) => { if (location.origin === expectedOrigin) localStorage.setItem("toonstudio-lang", "ko"); }, origin);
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
  await page.goto(`${origin}/__story-workbench-fixture`, { waitUntil: "networkidle", timeout: 120_000 });
  if (svgOnly) {
    await page.getByTestId("story-3d-blocking-strip").waitFor({ timeout: 30_000 });
    for (const width of [1440, 375]) for (const theme of ["light", "dark", "contrast"]) await measureLayout(page, '[data-testid="story-3d-blocking-strip"]', "blocking-svg", width, theme);
  } else {
  await page.locator('[data-testid="story-save-state"][data-state="saved"]').waitFor({ timeout: 90_000 });
  const initial = await page.evaluate(async () => {
    const fixture = window.storyWorkbenchFixture;
    const document = await fixture.sqlDocument();
    return { runtime: fixture.runtime, createdHref: fixture.creation.href, projectId: fixture.creation.project.id, documentId: fixture.creation.document.id, cuts: document.cuts.length, rawScript: document.rawScript, sourceExact: document.cuts.every((cut, index) => cut.generatedImage.dataUrl === fixture.pngs[index % 2].dataUrl), originalExact: document.cuts[0].sourceImages[0].dataUrl === fixture.pngs[1].dataUrl };
  });
  check("실제 프로젝트 생성 href 및 SQLite/OPFS 원본 저장", initial.runtime.wasm && initial.runtime.opfs && initial.cuts === 3 && initial.sourceExact && initial.originalExact && initial.createdHref.includes(initial.projectId), { ...initial, rawScript: undefined, sourceSha256: fixtures.map((entry) => entry.sha256) });
  const editedScript = initial.rawScript + "\n\n검증용 원고 수정: 원본 이미지와 대사를 보존한다.";
  await page.getByTestId("plotr-script-textarea").fill(editedScript);
  await page.waitForFunction(async (expected) => (await window.storyWorkbenchFixture.sqlDocument()).rawScript === expected, editedScript, { timeout: 30_000 });
  await page.locator('[data-testid="story-save-state"][data-state="saved"]').waitFor();
  check("원고 입력 UI 수정의 실제 SQLite 저장", true);
  await page.reload({ waitUntil: "networkidle", timeout: 90_000 });
  await page.locator('[data-testid="story-save-state"][data-state="saved"]').waitFor({ timeout: 60_000 });
  const reloaded = await page.evaluate(async (expected) => {
    const fixture = window.storyWorkbenchFixture; const saved = await fixture.sqlDocument();
    return { loadedFromSqlite: fixture.loadedFromSqlite, scriptExact: saved.rawScript === expected, imageExact: saved.cuts.every((cut, index) => cut.generatedImage.dataUrl === fixture.pngs[index % 2].dataUrl), originalExact: saved.cuts[0].sourceImages[0].dataUrl === fixture.pngs[1].dataUrl };
  }, editedScript);
  check("페이지 재로딩 후 SQLite 원고·원본 재복원", Object.values(reloaded).every(Boolean), reloaded);
  check("복원된 원고가 실제 textarea에 표시됨", await page.getByTestId("plotr-script-textarea").inputValue() === editedScript);
  await page.waitForFunction(() => {
    const canvases = [...document.querySelectorAll('[data-testid="story-cut-image-preview"] canvas')];
    return canvases.length === 3 && canvases.every((canvas) => canvas.width > 0 && canvas.height > 0 && getComputedStyle(canvas).display !== "none");
  }, undefined, { timeout: 30_000 });
  const previews = await page.evaluate(() => [...document.querySelectorAll('[data-testid="story-cut-image-preview"] canvas')].map((canvas, index) => {
    const expected = index % 2 ? [181, 99, 35] : [36, 85, 142];
    const context = canvas.getContext("2d");
    if (!context) return { originalPixels: 0, width: canvas.width, height: canvas.height };
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let originalPixels = 0;
    for (let offset = 0; offset < pixels.length; offset += 4) if (expected.every((value, channel) => pixels[offset + channel] === value)) originalPixels += 1;
    return { originalPixels, width: canvas.width, height: canvas.height };
  }));
  check("SQLite PNG의 실제 해독·미리보기 캔버스 픽셀", previews.length === 3 && previews.every((entry) => entry.originalPixels > 100), { previews });
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByTestId("story-attach-file-btn").click();
  const chooser = await chooserPromise;
  check("숨김 파일 입력과 실제 파일 붙이기 버튼 연결", await chooser.element().getAttribute("data-testid") === "story-multimodal-file-input");
  await chooser.setFiles([]);
  for (const width of [1440, 375]) for (const theme of ["light", "dark", "contrast"]) await measureLayout(page, '[data-testid="plotr-story-atelier-workbench"]', "workbench", width, theme);
  await page.getByTestId("story-cut-image-preview").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(artifacts, "story-original-preview-375-contrast.png"), animations: "disabled" });
  if (!svgOnly) {
  await page.getByRole("button", { name: "2D 원고에 원본 넘기기", exact: true }).click();
  const target = page.getByRole("link", { name: "원본을 받을 2D 편집기 열기", exact: true });
  await target.waitFor({ timeout: 30_000 });
  const href = await target.getAttribute("href");
  check("실제 SQLite 원본 인계 토큰과 생성된 대상 href", Boolean(href?.includes("storyHandoff=")) && href.startsWith(initial.createdHref.split("?")[0]), { href });
  // 링크의 실제 React Router click 처리는 실행하되 이 fixture 범위 밖의 2D Host 호버 prefetch는 시작하지 않는다.
  await target.dispatchEvent("click");
  const handoff = page.getByTestId("story-native-handoff");
  await handoff.getByText(/3컷 · 3장/u).waitFor({ timeout: 30_000 });
  const apply = handoff.getByRole("button", { name: "기존 원고 뒤에 새 페이지 추가", exact: true });
  check("읽기 전용 read/apply 어댑터는 적용 버튼 비활성", await apply.isDisabled());
  await page.evaluate(() => window.storyWorkbenchFixture.native.setWritable(true));
  await apply.waitFor({ state: "visible" });
  for (const width of [1440, 375]) for (const theme of ["light", "dark", "contrast"]) await measureLayout(page, '[data-testid="story-native-handoff"]', "handoff", width, theme);
  await apply.click();
  const importedButton = handoff.getByRole("button", { name: "이 인계는 원고에 적용됨", exact: true });
  await importedButton.waitFor({ timeout: 30_000 });
  const imported = await page.evaluate(async () => {
    const fixture = window.storyWorkbenchFixture;
    const { pages, applied } = fixture.native.read();
    const saved = await fixture.sqlDocument();
    const additions = pages.slice(1);
    return { count: pages.length, applied, existingUnchanged: JSON.stringify(pages.slice(0, 1)) === fixture.initialPagesJson,
      imagesExact: additions.every((page, index) => page.elements.find((element) => element.type === "image" && !element.hidden)?.src === saved.cuts[index].generatedImage.dataUrl),
      sourceImagePreservedHidden: additions[0].elements.some((element) => element.type === "image" && element.hidden && element.src === fixture.pngs[1].dataUrl),
      bubblesEditable: additions.every((page, index) => page.elements.some((element) => element.type === "bubble" && element.text === saved.cuts[index].dialogues[0].text && element.hidden === !saved.cuts[index].bubblesApplied)),
      notesPreservedHidden: additions.every((page, index) => page.elements.some((element) => { if (element.type !== "text" || !element.hidden || element.name !== "제작 메모 원문") return false; const note = JSON.parse(element.text); return note.cut.actionSummary === saved.cuts[index].actionSummary && note.cut.compositionBrief === saved.cuts[index].compositionBrief && note.cut.generatedImage.prompt === saved.cuts[index].generatedImage.prompt && !note.cut.generatedImage.dataUrl; })),
      layerTypes: additions.map((page) => page.elements.map((element) => ({ type: element.type, hidden: Boolean(element.hidden), name: element.name }))) };
  });
  check("기존 페이지 보존·별도 이미지/말풍선/메모 새 페이지 적용", imported.count === 4 && imported.applied === 1 && imported.existingUnchanged && imported.imagesExact && imported.sourceImagePreservedHidden && imported.bubblesEditable && imported.notesPreservedHidden, imported);
  const duplicateRejected = await page.evaluate(async () => { const fixture = window.storyWorkbenchFixture; const before = JSON.stringify(fixture.native.read().pages); const accepted = await fixture.native.tryDuplicate(); return !accepted && JSON.stringify(fixture.native.read().pages) === before; });
  check("동일 인계의 UI 비활성 및 실제 append 중복 방지", await importedButton.isDisabled() && duplicateRejected);
  await page.screenshot({ path: path.join(artifacts, "story-handoff-applied-375-contrast.png"), animations: "disabled" });
  }
  }
  report.passed = report.checks.every((entry) => entry.passed) && report.layouts.length === (svgOnly ? 6 : 12) && report.layouts.every((entry) => entry.passed) && !report.errors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.externalRequests.length && !report.apiRequests.length;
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
