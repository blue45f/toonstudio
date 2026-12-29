/** 실제 UI·벡터 엔진·문서 직렬화·SVG Worker 검증. AI 응답만 고정하며 서버 게시를 호출하지 않는다. */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { WEB_VITE_ALIASES } from "./lib/repo-paths.mjs";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const evidence = path.join(root, "artifacts/studio-authoring");
await mkdir(evidence, { recursive: true });
const fixture = await mkdtemp(path.join(root, ".studio-authoring-smoke-"));
const relative = path.basename(fixture);
await writeFile(path.join(fixture, "index.html"), `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>원고 편집 검증</title></head><body><div id="root"></div><script type="module" src="/${relative}/entry.tsx"></script></body></html>`);
await writeFile(path.join(fixture, "entry.tsx"), `
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {StudioStoryWorkspace} from '../apps/web/src/domains/creator/ai/StudioStoryWorkspace';
import {StudioProceduralSvgSourceEditor} from '../apps/web/src/domains/creator/lettering/StudioProceduralSvgSourceEditor';
import {StudioEditableFrameSourceEditor} from '../apps/web/src/domains/creator/lettering/StudioEditableFrameSourceEditor';
import {createDefaultEdProceduralBubbleParams} from '../apps/web/src/domains/creator/lettering/studio-smart-editor-magic-suite';
import {createStudioAuthoringSourceCommands} from '../apps/web/src/domains/creator/lettering/studio-authoring-source-commands';
import {buildStudioEditableFrame} from '../apps/web/src/domains/creator/lettering/studio-editable-frame-builder';
import {StudioCanvasDimensionsForm} from '../apps/web/src/domains/creator/canvas/StudioCanvasDimensionsForm';
import {applyStudioPageCanvasSize} from '../apps/web/src/domains/creator/canvas/studio-page-canvas-size';
import {parseStudioProjectFile,serializeStudioProjectFile} from '../apps/web/src/domains/creator/project/project-file';
import {runStudioExportCurrentPageToSvg} from '../apps/web/src/domains/creator/cuttoon-edit/studio-host-project-save-export-helpers';
import {studioProceduralSvgRenderUri} from '@toonstudio/contracts/studio-procedural-svg';
import {acquireStudioRasterSourceLease,studioRasterSourceResidentBudget} from '../apps/web/src/domains/creator/render/studio-raster-source-lease';
import {loadPixelEditImage} from '../apps/web/src/domains/creator/canvas/studio-canvas-image-io';
import '../apps/web/src/app/styles/globals.css';

const original={version:1,generatorVersion:1,kind:'bubble',params:createDefaultEdProceduralBubbleParams('Ellipse')};
const frameSource={version:1,vertices:[{x:0,y:0,cornerRadius:12},{x:240,y:0,cornerRadius:12},{x:220,y:180,cornerRadius:12},{x:0,y:180,cornerRadius:12}]};
const image=(id,x)=>({id,type:'image',src:studioProceduralSvgRenderUri(original),proceduralSvg:original,x,y:70,width:300,height:200,rotation:0,noClip:true});
let documentPage={id:'page-a',canvasH:1080,bg:'#ffffff',bgGrad:null,elements:[image('vector-a',60)],groups:[]};
let snapshot={pageId:'page-a',selectedIds:['vector-a'],elements:documentPage.elements,groups:[]};
let count=0;
const ticket={authScopeKey:'local',workId:null,accessGeneration:1,documentGeneration:1};
const commands=createStudioAuthoringSourceCommands({getSnapshot:()=>snapshot,captureTicket:()=>ticket,canApplyMutation:t=>t===ticket,
 canMutate:()=>true,isDrawing:()=>false,commit:next=>{snapshot={...snapshot,elements:next};documentPage={...documentPage,elements:next};count++;return true;},
 select:id=>{snapshot={...snapshot,selectedIds:[id]};},setError:message=>{if(message)window.lastCommandError=message;}});
function check(value,message){if(!value)throw new Error(message);}
window.runAuthoringChecks=async()=>{
 check(documentPage.canvasW===1920&&documentPage.canvasH===1080,'실제 대지 크기');
 const current=snapshot.elements[0];
 check(current.proceduralSvg.params.tailTipOffset[0]===-180,'UI 편집 원본');
 const lease=await acquireStudioRasterSourceLease(current.src,{consumer:'browser-authoring'});
 try{const image=new Image();image.src=lease.src;await image.decode();check(image.naturalWidth>0,'벡터 SVG 실제 디코딩');}finally{lease.release();}
 const pixelInput=await loadPixelEditImage(current.src);check(pixelInput.naturalWidth>0,'실제 픽셀 편집 입력 디코딩');
 const second=image('vector-b',260);
 snapshot={...snapshot,elements:[current,second],selectedIds:[current.id,second.id]};documentPage={...documentPage,elements:snapshot.elements};
 check(await commands.mergeSelected(),window.lastCommandError||'실제 Paper 합집합 실패');
 check(snapshot.elements.length===1&&snapshot.elements[0].proceduralSvg.kind==='merged-bubble','병합 정본');
 const merged=snapshot.elements[0];
 const edited={...merged.proceduralSvg,parts:merged.proceduralSvg.parts.map((part,index)=>index===1?{...part,params:{...part.params,width:280}}:part)};
 check(await commands.applySource(merged,edited),'연결 말풍선 재편집');
 const built=buildStudioEditableFrame({id:'frame-a',source:frameSource});check(built.ok,'실제 컷 생성');
 documentPage={...documentPage,elements:[...snapshot.elements,{...built.frame,editableFrame:built.source}]};
 const serialized=serializeStudioProjectFile({version:2,pagesList:[documentPage],currentPageId:'page-a'});
 const reopened=parseStudioProjectFile(JSON.parse(serialized));
 check(reopened.version===7&&reopened.pagesList[0].canvasW===1920,'새 문서 버전 왕복');
 check(JSON.stringify(reopened.pagesList[0].elements)===JSON.stringify(documentPage.elements),'벡터·컷 원본 왕복');
 const baseline=studioRasterSourceResidentBudget.snapshot();
 const svg=await runStudioExportCurrentPageToSvg({ensureSharedDocumentAvailableForExport:()=>true,sharedDocRequiredError:'접근 취소',
 elements:documentPage.elements,canvasW:1920,canvasH:1080,bg:'#ffffff',bgGrad:null,exportTransparent:false,groups:[],webtoonTheme:'classic'});
 const xml=new DOMParser().parseFromString(svg.svg,'image/svg+xml');check(!xml.querySelector('parsererror'),'SVG XML');
 check(xml.documentElement.getAttribute('viewBox')==='0 0 1920 1080','SVG 실제 대지');
 check(!svg.svg.includes('procedural-svg:'),'휴대용 SVG의 원본 URI 해석');
 check(JSON.stringify(baseline)===JSON.stringify(studioRasterSourceResidentBudget.snapshot()),'내보내기 예약 해제');
 return {ok:true,width:1920,height:1080,projectVersion:reopened.version,sourceKind:reopened.pagesList[0].elements[0].proceduralSvg.kind,
 frameCoordinates:built.frame.points.length,commitCount:count,svg:svg.svg,project:serialized};
};
function Harness(){const[tab,setTab]=useState('story'),[source,setSource]=useState(original),[shape,setShape]=useState(frameSource),[size,setSize]=useState({width:720,height:1080}),[status,setStatus]=useState('');
return <main className="mx-auto min-w-0 max-w-5xl p-3 text-fg [word-break:keep-all]">
<nav className="mb-4 flex flex-wrap gap-2"><button className="min-h-11 rounded border px-3" onClick={()=>setTab('story')}>스토리즈 검증</button><button className="min-h-11 rounded border px-3" onClick={()=>setTab('editor')}>벡터·대지 검증</button></nav>
{tab==='story'?<StudioStoryWorkspace workspaceId="browser-story" actorId={null} authReady onGenerateStory={async request=>request.intent==='question'?'고정 응답: 주인공의 목적을 구체화하세요.':'수정된 본문입니다.\\n해질 무렵 주인공은 문을 열었다.'}/>:<div className="grid min-w-0 gap-3 md:grid-cols-2">
<div className="min-w-0"><StudioCanvasDimensionsForm size={size} disabled={false} onApply={next=>applyStudioPageCanvasSize({page:documentPage,size:next,disabled:false,reportError:setStatus,commit:patch=>{documentPage={...documentPage,...patch};setSize(next);return true;}})}/><output data-testid="applied-size">{size.width} × {size.height}</output><StudioEditableFrameSourceEditor source={shape} onChange={setShape} targetKey="frame-a" onApply={next=>{const built=buildStudioEditableFrame({id:'frame-a',source:next});setStatus(built.ok?'프레임 적용됨':built.reason);return built.ok;}}/></div>
<StudioProceduralSvgSourceEditor source={source} onChange={setSource} targetKey="vector-a" onApply={next=>commands.applySource(snapshot.elements[0],next)}/><output role="status">{status}</output></div>}</main>;}
createRoot(document.getElementById('root')).render(<Harness/>);
`);

const pageErrors = [], consoleErrors = [], failedRequests = [], results = [];
let server, browser;
async function inspectLayout(page) {
  return page.evaluate(() => ({
    overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
    brokenImages: [...document.images].filter((image) => !image.complete || image.naturalWidth === 0).length,
    smallControls: [...document.querySelectorAll("button,input,select,textarea,summary")].map((element) => {
      // 기준점과 표지 선택은 네이티브 입력을 감싼 label 전체가 터치 대상이다.
      if (element instanceof HTMLInputElement && ["checkbox", "radio", "file"].includes(element.type)) {
        return element.closest("label") ?? element;
      }
      return element;
    }).filter((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && (rect.width < 43.5 || rect.height < 43.5);
    }).map((element) => ({ text: element.textContent?.slice(0, 45), width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height })),
  }));
}
async function inspectContrast(page) {
  const results = [];
  for (const theme of ["dark", "light"]) {
    for (const contrast of ["no-preference", "more"]) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      await page.emulateMedia({ contrast });
      const audit = await new AxeBuilder({ page }).include("main").withRules(["color-contrast"]).analyze();
      const failures = audit.violations.flatMap((violation) => violation.nodes.map((node) => ({
        target: node.target, summary: node.failureSummary,
      })));
      assert.deepEqual(failures, [], `${theme}/${contrast} 본문 대비`);
      const incomplete = audit.incomplete.flatMap((rule) => rule.nodes.map((node) => node.target));
      // 네이티브 select의 화살표 이미지는 axe 측정에서 제외되므로 닫힌 필드의 실제 계산 색을 확인한다.
      const nativeSelects = await page.evaluate((targets) => targets.map((target) => {
        if (target.length !== 1 || typeof target[0] !== "string") throw new Error("추가 대비 확인이 필요한 복합 선택자입니다.");
        const element = document.querySelector(target[0]);
        if (!(element instanceof HTMLSelectElement)) throw new Error(`직접 대비 확인이 필요한 요소: ${target[0]}`);
        const style = getComputedStyle(element), canvas = document.createElement("canvas"), context = canvas.getContext("2d");
        if (!context) throw new Error("대비 측정용 캔버스를 만들지 못했습니다.");
        const luminance = (color) => {
          context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1);
          const rgba = context.getImageData(0, 0, 1, 1).data;
          if (rgba[3] !== 255) throw new Error("투명한 필드는 별도 합성 대비 측정이 필요합니다.");
          const [r, g, b] = [...rgba].slice(0, 3).map((value) => { const s = value / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const foreground = luminance(style.color), background = luminance(style.backgroundColor);
        return { target: target[0], ratio: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05) };
      }), incomplete);
      for (const field of nativeSelects) assert.ok(field.ratio >= 4.5, `${field.target} 대비 ${field.ratio}`);
      results.push({ theme, contrast, passes: audit.passes.reduce((sum, rule) => sum + rule.nodes.length, 0),
        violations: failures, nativeSelects, unresolved: [] });
    }
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await page.emulateMedia({ contrast: "no-preference" });
  return results;
}
try {
  server = await createServer({ configFile: false, root, cacheDir: path.join(fixture, ".vite"), plugins: [react()], resolve: { alias: [...WEB_VITE_ALIASES] },
    server: { host: "127.0.0.1", port: 0 }, publicDir: path.join(root, "apps/web/public"),
    // 제품과 같은 ESM 위치에서 SQLite WASM을 읽고 실제 OPFS 저장을 검증한다.
    optimizeDeps: { entries: [path.join(fixture, "index.html")], exclude: ["@sqlite.org/sqlite-wasm"] } });
  await server.listen();
  const address = server.httpServer.address();
  assert.ok(address && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}/${relative}/index.html`;
  browser = await chromium.launch(process.env.STUDIO_BROWSER_EXECUTABLE ? { executablePath: process.env.STUDIO_BROWSER_EXECUTABLE } : {});
  for (const viewport of [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }]) {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce", acceptDownloads: true });
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
    page.on("requestfailed", (request) => failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
    await page.goto(url);
    await expect(page.getByLabel("작품 제목", { exact: true })).toBeVisible({ timeout: 90000 });
    const body = "첫 번째 장면. 주인공이 창문을 연다.\n\n두 번째 장면. 노을 아래 약속을 떠올린다.";
    await page.getByLabel("작품 제목", { exact: true }).fill("작업실의 저녁");
    await page.getByLabel("스토리 본문", { exact: true }).fill(body);
    const releaseTools = page.getByTestId("story-release");
    await expect(releaseTools).not.toHaveAttribute("open");
    await page.getByRole("button", { name: "집중 모드" }).click();
    await expect(page.getByLabel("스토리 본문", { exact: true })).toBeFocused();
    await expect(releaseTools).toBeHidden();
    await page.keyboard.press("Escape");
    await releaseTools.locator(":scope > summary").click();
    const cover = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 64; canvas.height = 96;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = "#6843b0"; ctx.fillRect(0, 0, 64, 96); return canvas.toDataURL("image/png").split(",")[1]; });
    await page.getByLabel("표지 이미지 선택", { exact: true }).setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: Buffer.from(cover, "base64") });
    await page.getByRole("textbox", { name: "표지 설명", exact: true }).fill("보라색 저녁 표지");
    await page.getByRole("button", { name: "지금 저장", exact: true }).click();
    await expect(page.getByText("이 브라우저에 저장됨", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("스토리 본문", { exact: true })).toHaveValue(body);
    await releaseTools.locator(":scope > summary").click();
    await expect(page.getByRole("textbox", { name: "표지 설명", exact: true })).toHaveValue("보라색 저녁 표지");
    await expect(page.getByRole("button", { name: "현재 스토리 게시", exact: true })).toBeDisabled();
    await page.getByText("이야기 설정과 생성 요청", { exact: true }).click();
    await page.getByLabel("생성 요청", { exact: true }).fill("마지막 문장을 더 구체적으로 수정해 주세요.");
    await page.getByRole("button", { name: "추가 질문", exact: true }).click();
    await expect(page.getByText("추가 질문의 답변을 대화에 보관했습니다. 본문은 그대로입니다.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("스토리 본문", { exact: true })).toHaveValue(body);
    await page.getByRole("button", { name: "수정 요청", exact: true }).click();
    await expect(page.getByLabel("생성 결과 검토", { exact: true })).toHaveValue(/수정된 본문입니다./u);
    await expect(page.getByLabel("스토리 본문", { exact: true })).toHaveValue(body);
    const proposalButton = page.getByRole("button", { name: "검토한 결과로 본문 바꾸기", exact: true });
    await proposalButton.click();
    await expect(page.getByLabel("스토리 본문", { exact: true })).toHaveValue("수정된 본문입니다.\n해질 무렵 주인공은 문을 열었다.");
    await page.getByText("본문 버전과 복원", { exact: true }).click();
    await page.locator("summary").filter({ hasText: /^1번 본문 ·/ }).click();
    await page.getByRole("button", { name: "1번 본문 버전 복원", exact: true }).click();
    await expect(page.getByLabel("스토리 본문", { exact: true })).toHaveValue(body);
    await page.getByTestId("story-files").locator(":scope > summary").click();
    const downloadEvent = page.waitForEvent("download");
    await page.getByRole("button", { name: "스토리 백업", exact: true }).click();
    const download = await downloadEvent, backupPath = path.join(evidence, `${viewport.name}-story.toonstory.json`);
    await download.saveAs(backupPath);
    const backup = JSON.parse(await readFile(backupPath, "utf8"));
    assert.ok(JSON.stringify(backup).includes("보라색 저녁 표지"));
    await page.getByLabel("스토리 본문", { exact: true }).fill("바뀐 임시 본문");
    await page.getByLabel("백업 열기", { exact: true }).setInputFiles(backupPath);
    await expect(page.getByLabel("스토리 본문", { exact: true })).toHaveValue(body);
    const storyLayout = await inspectLayout(page);
    assert.equal(storyLayout.overflow, 0); assert.equal(storyLayout.brokenImages, 0); assert.deepEqual(storyLayout.smallControls, []);
    const storyContrast = await inspectContrast(page);
    await page.screenshot({ path: path.join(evidence, `${viewport.name}-stories.png`), fullPage: true });
    await page.getByRole("button", { name: "벡터·대지 검증", exact: true }).click();
    await page.getByLabel("대지 폭 (px)", { exact: true }).fill("1920");
    await page.getByLabel("대지 높이 (px)", { exact: true }).fill("1080");
    const anchors = page.getByRole("radio");
    await expect(anchors).toHaveCount(9);
    for (const index of [0, 4]) {
      await anchors.nth(index).locator("..").click();
      await expect(anchors.nth(index)).toBeChecked();
    }
    await page.getByRole("button", { name: "현재 페이지 크기 적용", exact: true }).click();
    await expect(page.getByTestId("applied-size")).toHaveText("1920 × 1080");
    await page.getByLabel("꼬리 가로 위치", { exact: true }).fill("-180");
    await page.getByRole("button", { name: "선택한 요소에 적용", exact: true }).click();
    await expect(page.getByText("선택한 요소의 편집 원본을 적용했어요.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "다음 변에 꼭짓점 추가", exact: true }).click();
    await page.getByRole("button", { name: "선택한 컷에 적용", exact: true }).click();
    await expect(page.getByText("프레임 적용됨", { exact: true })).toBeVisible();
    const editorLayout = await inspectLayout(page);
    assert.equal(editorLayout.overflow, 0); assert.equal(editorLayout.brokenImages, 0); assert.deepEqual(editorLayout.smallControls, []);
    const editorContrast = await inspectContrast(page);
    await page.screenshot({ path: path.join(evidence, `${viewport.name}-editor.png`), fullPage: true });
    const native = await page.evaluate(() => window.runAuthoringChecks());
    await writeFile(path.join(evidence, `${viewport.name}-export.svg`), native.svg);
    await writeFile(path.join(evidence, `${viewport.name}-project.toonstudio`), native.project);
    const nativeSummary = Object.fromEntries(Object.entries(native).filter(([key]) => key !== "svg" && key !== "project"));
    results.push({ viewport, storyLayout, editorLayout, storyContrast, editorContrast, native: nativeSummary });
    await context.close();
  }
  assert.deepEqual(pageErrors, []); assert.deepEqual(consoleErrors, []); assert.deepEqual(failedRequests, []);
  await writeFile(path.join(evidence, "browser-smoke.json"), JSON.stringify({ ok: true,
    scope: "실제 패널·엔진·문서·SVG Worker. AI 고정 응답 사용. 전체 Host·실서버·유료 생성·원본 서비스 기능 동등성 검증 아님.", results, pageErrors, consoleErrors, failedRequests }, null, 2));
  console.log(JSON.stringify({ ok: true, viewports: results.length, evidence }));
} catch (error) {
  if (browser) for (const page of browser.contexts().flatMap((context) => context.pages())) {
    await page.screenshot({ path: path.join(evidence, "failure.png"), fullPage: true }).catch(() => {});
  }
  await writeFile(path.join(evidence, "browser-smoke.json"), JSON.stringify({ ok: false, results, pageErrors, consoleErrors, failedRequests, error: String(error) }, null, 2));
  throw error;
} finally {
  await browser?.close(); await server?.close(); await rm(fixture, { recursive: true, force: true });
}
