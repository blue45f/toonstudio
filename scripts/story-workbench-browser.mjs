/** 실제 Workbench·SQLite·원본 인계 컴포넌트 통합. 전체 Studio/2D Host 라우트 검증과 구분한다. */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { chromium } from "playwright";
import { createServer } from "vite";
import AxeBuilder from "@axe-core/playwright";
import { Image, encodePng } from "image-js";
import { measureStoryPixelContrast } from "./story-image-export-contrast.mjs";

const root = process.env.STORY_WORKBENCH_REPO_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifacts = process.env.STORY_WORKBENCH_ARTIFACTS ?? path.resolve(root, "../story-workbench-browser-evidence");
const port = Number(process.env.STORY_WORKBENCH_PORT ?? 4188);
const origin = `http://127.0.0.1:${port}`;
const virtualId = "\0story-workbench-browser-fixture";
const svgOnly = process.env.STORY_WORKBENCH_SVG_ONLY === "1";
const trashOnly = process.env.STORY_WORKBENCH_TRASH_ONLY === "1";
if (svgOnly && trashOnly) throw new Error("SVG 집중 모드와 복원함 집중 모드는 따로 실행해 주세요.");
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
import {PlotrStoryAtelierWorkbench} from '/src/domains/creator/planning/story-beats/StoryBeatStoryAtelierWorkbench.tsx';
import {StoryNativeEditorHandoff} from '/src/domains/creator/planning/story-beats/StoryNativeEditorHandoff.tsx';
import {readStoryNativeHandoff} from '/src/domains/creator/planning/story-beats/story-native-editor-handoff.ts';
import {appendStoryNativePages} from '/src/domains/creator/planning/story-beats/story-native-editor-pages.ts';
import {createStudioProjectWithInitialDocument} from '/src/domains/creator/project/project-creation.ts';
import {createPlotrDocumentFromTemplate,savePlotrDocument,plotrStorageKey} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {acquireStudioLocalDatabase,probeStudioLocalDatabaseRuntime} from '/src/domains/creator/workspace/local-database-runtime.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';

const pngs=${JSON.stringify(fixtures)};
const trashOnly=${JSON.stringify(trashOnly)};
const receiptKey=trashOnly?'story-workbench-browser-fixture:trash-creation':'story-workbench-browser-fixture:creation';
const prior=localStorage.getItem(receiptKey);
const creation=prior?JSON.parse(prior):createStudioProjectWithInitialDocument(localStorage,{title:'원본 인계 브라우저 검증',kind:'webtoon',document:{width:640,height:960}});
const runtime=await probeStudioLocalDatabaseRuntime();
if(!runtime.wasm||!runtime.opfs) throw new Error('실제 SQLite/OPFS를 열지 못했습니다: '+runtime.reason);
if(!prior){
  const template=createPlotrDocumentFromTemplate(creation.project.id,'rofan');
  const source=(index)=>({dataUrl:pngs[index].dataUrl,width:160,height:96,model:'fixture-no-provider',provider:'fixture',prompt:trashOnly?('유료 공급자 호출 없는 실제 PNG 원본 '+index+' — 원문과 줄바꿈, 참조를 복원해야 합니다.'+String.fromCharCode(10)).repeat(28)+'원본 프롬프트 끝 확인':('유료 공급자 호출 없는 실제 PNG 원본 '+index),createdAtIso:'2026-12-09T00:00:00.000Z',inputFingerprint:'source-fixture-'+index});
  const document={...template,title:'원본 바이트 보존 콘티',cuts:template.cuts.slice(0,3).map((cut,index)=>({...cut,id:'workbench-source-cut-'+index,orderIndex:index,sceneTitle:(index+1)+'컷 원본 검증',actionSummary:'보존할 행동 원문 '+index,compositionBrief:'보존할 구도 메모 '+index,dialogues:[{id:'line-'+index,speaker:'검증 화자',kind:index===1?'narration':'speech',text:'별도 말풍선에 남을 대사 '+index}],bubblesApplied:index!==1,generatedImage:source(index%2),sourceImages:index===0?[source(1)]:undefined}))};
  if(trashOnly){
    const first=document.cuts[0]; const asset=template.assets[0];
    if(!first||!asset) throw new Error('복원 시험의 원래 컷·참조 소재가 없습니다.');
    document.cuts[0]={...first,referencedAssetIds:[asset.id],referenceCutIds:['workbench-source-cut-1']};
  }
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
if(trashOnly){
  fixture.trashScope={ownerId:'local',projectId:creation.project.id};
  // 아래 함수는 실제 저장 결과만 읽는다. 보관·복원 쓰기는 모두 제품 UI에서 실행한다.
  fixture.readTrash=async()=>{
    const {storyImageTrashRepository}=await import('/src/domains/creator/planning/story-beats/story-image-trash-storage.ts');
    const {acquireProductStudioAssetCasStore}=await import('/src/domains/creator/assets/asset-library-sqlite-opfs-repository.ts');
    const scope=fixture.trashScope; const key=JSON.stringify([scope.ownerId,scope.projectId]);
    const listing=await storyImageTrashRepository.list(scope);
    const database=await acquireStudioLocalDatabase(); const kv=database.asAsyncKeyValueStore('studio-story-image-trash');
    const raw=await kv.get('current:'+key);
    if(!raw) return {scope,listing,pointer:null,ledger:null,ownerRefs:[],records:[],snapshots:[]};
    const pointer=JSON.parse(raw); const stored=await kv.get('revision:'+key+':'+pointer.revision);
    if(!stored) throw new Error('실제 SQLite 보관 원장 revision이 없습니다.');
    const ledger=JSON.parse(stored); const cas=await acquireProductStudioAssetCasStore();
    const digest=async(bytes)=>'sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
    const ownerRefs=await cas.ownerRefs('studio-story-image-trash:'+key);
    const records=[];
    for(const entry of listing.entries){
      const bytes=await cas.get(entry.imageHash); if(!bytes) throw new Error('실제 CAS 이미지가 없습니다.');
      const recovered=await storyImageTrashRepository.recover(scope,entry.id);
      records.push({id:entry.id,imageHash:await digest(bytes),imageBytes:bytes.byteLength,recovered});
    }
    const snapshots=[];
    for(const ref of ledger.snapshots){
      const bytes=await cas.get(ref.hash); if(!bytes) throw new Error('실제 CAS 원고 스냅샷이 없습니다.');
      const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      snapshots.push({hash:await digest(bytes),bytes:bytes.byteLength,inlineImageData:text.includes('data:image/'),envelope:JSON.parse(text)});
    }
    return {scope,listing,pointer,ledger,ownerRefs,records,snapshots};
  };
}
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
import {StoryThreeDBlockingStrip} from '/src/domains/creator/planning/story-beats/StoryThreeDBlockingStrip.tsx';
import {createPlotrDocumentFromTemplate} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';import '/src/app/styles/design-themes.css';import '/src/app/styles/unified-theme-contract.css';import '/src/domains/creator/planning/story-beats/story-beat-story-atelier.css';
const source=createPlotrDocumentFromTemplate('story-blocking-contrast-fixture','rofan');const actors=source.assets.filter(asset=>asset.category==='character');
window.storyWorkbenchFixture={useTheme};useTheme.getState().setPreference('dark');
createRoot(document.getElementById('root')).render(React.createElement(MemoryRouter,null,React.createElement('main',{className:'mx-auto max-w-[1440px] p-4'},React.createElement('section',{className:'plotr-atelier-root p-4'},React.createElement(StoryThreeDBlockingStrip,{activeCut:source.cuts[0],previousBlocking:null,actorALabel:actors[0]?.name??'주인공 A',actorBLabel:actors[1]?.name??'상대역 B',onApplyBlocking:()=>undefined})))));
`;

const report = {
  scope: trashOnly ? "실제 Workbench 장르 샘플 교체·30일 복원함·SQLite 원장·OPFS CAS·UI 원본 미리보기·새 컷 복사 복원·reload. 화면6조건은 열린 복원함과 원본 preview 전체에 적용하며 전역 가로 넘침·깨진 이미지도 검사한다. 전체 Workbench의 샘플 SVG 대비·2D Host/인계·raw 소재 참조 슬롯은 이 모드 범위 밖이다." : svgOnly ? "실제 StoryThreeDBlockingStrip + 제품 CSS/테마의 SVG 글자 4개 집중 검증. 전체 Workbench/SQLite/인계 검증은 이전 보고서와 구분한다." : "실제 PlotrStoryAtelierWorkbench 간편 모드 + 제품 CSS + 실제 SQLite/OPFS 원본 저장 + StoryNativeEditorHandoff. 전체 Studio/2D Host 라우트·전문가 탭·열지 않은 서랍 실행은 아님.",
  adapter: trashOnly ? "보관·복원은 실제 Workbench UI만 호출한다. fixture 읽기 함수는 owner local/생성 project의 실제 SQLite 원장과 CAS를 직접 대조한다. 저장소·시계·복원 함수를 대역으로 바꾸지 않는다." : svgOnly ? "3D 배치 컴포넌트의 기존 장르 샘플과 테마를 사용한다. 이 실행에는 저장/2D 인계 어댑터를 사용하지 않는다." : "실제 생성된 대상 href를 MemoryRouter에서 처리하고 현재 페이지 read/apply 어댑터를 연결한다. 2D Host 권한·렌더러·undo·저장 엔진은 이 fixture의 검증 범위 밖이다.",
  fixture: trashOnly ? "실제 PNG 2개를 generatedImage 3컷+sourceImages[0] 1개에 저장한다. 레코드4개/raster CAS2개/전체 원고 CAS1개가 기대값이다. 긴 생성 프롬프트·화자 대사·구도·소재/컷 참조를 포함하고 공급자 요청은0회다." : svgOnly ? "원래 로판 장르 샘플의 첫 컷과 인물 이름. 외부 API 호출 없음." : "160×96 합성 PNG 2개를 3컷에 저장. 이미지/음성 생성 및 유료 API 호출 없음. 기존 페이지 1개와 새 이미지·대사·숨김 메모 분리를 확인한다.",
  screenshots: "메모리 한도로 화면 캡처는 viewport 단위. 레이아웃·컨트롤 및 axe 검사는 컴포넌트 전체 DOM에 적용한다.",
  followupScope: trashOnly ? "새 30일 복원함의 기능과 열린 복원함/원본 preview 상태의 화면 검증. 일반 Workbench 인계 시험은 실행하지 않는다." : svgOnly ? "이 실행은 최신 SVG fill 텍스트 4개만 대비를 재측정한다. 이전 전체 axe·기능·인계 결과와 구분한다." : null,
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
  const layout = await panel.evaluate((node, includeScrollablePrompt) => {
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
    const controls = [...node.querySelectorAll("button,input,select,textarea,a[href],summary" + (includeScrollablePrompt ? ",pre[tabindex]" : ""))].filter(visible).flatMap((element) => {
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
  }, trashOnly);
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

async function waitForStoredDocument(page, predicate, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs; let document;
  while (Date.now() < deadline) {
    document = await page.evaluate(() => window.storyWorkbenchFixture.sqlDocument());
    if (predicate(document)) return document;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("SQLite 원고가 기대한 편집 상태에 도달하지 않았습니다: " + JSON.stringify({ templateId: document?.templateId, cuts: document?.cuts.length, alerts: await page.getByRole("alert").allTextContents() }));
}

async function runTrashWorkflow(page) {
  const readDocument = () => page.evaluate(() => window.storyWorkbenchFixture.sqlDocument());
  const readArchive = () => page.evaluate(() => window.storyWorkbenchFixture.readTrash());
  const saved = () => page.locator('[data-testid="story-save-state"][data-state="saved"]').waitFor({ timeout: 90000 });
  const summary = page.locator("summary").filter({ hasText: /^생성·소재 이미지 30일 복원함\s*·\s*\d+$/u });
  const archive = summary.locator("..");
  const rows = archive.locator(":scope > div > ul > li");
  const preview = archive.getByRole("region", { name: "보관 원본 미리보기", exact: true });
  const openArchive = async () => { await summary.waitFor(); if (await archive.getAttribute("open") === null) await summary.click(); await rows.nth(3).waitFor(); };
  // 네트워크가 유휴 상태가 되어도 SQLite 초기화와 첫 저장이 끝나지 않았을 수 있다.
  await saved();
  const scope = await page.evaluate(() => window.storyWorkbenchFixture.trashScope);
  report.trashScope = scope;
  const before = await readDocument(); const initial = await readArchive();
  const initialRuntime = await page.evaluate(() => window.storyWorkbenchFixture.runtime);
  const source = before.cuts[0];
  check("복원함 초기 fixture의 실제 SQLite/OPFS·local 소유 범위·생성3/원본1", initialRuntime.wasm && initialRuntime.opfs && scope.ownerId === "local" && scope.projectId === before.projectId && before.cuts.length === 3 && before.cuts.every((cut, index) => cut.generatedImage.dataUrl === fixtures[index % 2].dataUrl) && source.sourceImages.length === 1 && source.sourceImages[0].dataUrl === fixtures[1].dataUrl && source.referencedAssetIds.length === 1 && source.referenceCutIds[0] === before.cuts[1].id && initial.listing.entries.length === 0 && initial.pointer === null);
  await fs.writeFile(path.join(artifacts, "trash-initial-document.json"), JSON.stringify(before, null, 2));
  const startedAt = await page.evaluate(() => Date.now());
  await page.getByTestId("plotr-template-regression-hunter").click();
  await waitForStoredDocument(page, (document) => document.templateId === "regression-hunter" && document.cuts.length === 4 && !document.cuts.some((cut) => cut.id.startsWith("workbench-source-cut-")));
  await saved(); const replacedAt = await page.evaluate(() => Date.now());
  const replacement = await readDocument();
  await fs.writeFile(path.join(artifacts, "trash-template-document.json"), JSON.stringify(replacement, null, 2));
  check("장르 샘플 UI 교체가 원본 보관 뒤 새 원고로 저장됨", replacement.templateId === "regression-hunter" && replacement.rawScript !== before.rawScript && replacement.cuts.length === 4 && replacement.cuts.every((cut) => !cut.generatedImage), { templateId: replacement.templateId, scriptChanged: replacement.rawScript !== before.rawScript, cuts: replacement.cuts.map((cut) => ({ id: cut.id, generatedImage: Boolean(cut.generatedImage) })) });
  const archived = await readArchive();
  const expectedSlots = before.cuts.flatMap((cut) => [{ targetId: cut.id, slot: "generated", image: cut.generatedImage }, ...(cut.sourceImages ?? []).map((image, slot) => ({ targetId: cut.id, slot, image }))]);
  const checks = archived.listing.entries.map((entry) => {
    const expected = expectedSlots.find((candidate) => candidate.targetId === entry.targetId && candidate.slot === entry.slot);
    const record = archived.records.find((candidate) => candidate.id === entry.id);
    const bytes = expected ? Buffer.from(expected.image.dataUrl.split(",")[1], "base64") : null;
    const imageHash = bytes ? "sha256:" + createHash("sha256").update(bytes).digest("hex") : null;
    return { targetId: entry.targetId, slot: entry.slot, imageHash: entry.imageHash,
      correctLifetime: Date.parse(entry.expiresAtIso) - Date.parse(entry.archivedAtIso) === 30 * 24 * 60 * 60 * 1000,
      archivedDuringReplacement: Date.parse(entry.archivedAtIso) >= startedAt && Date.parse(entry.archivedAtIso) <= replacedAt,
      casExact: !!record && !!bytes && record.imageHash === imageHash && record.imageBytes === bytes.length && entry.imageHash === imageHash,
      originalMetadataExact: !!record && !!expected && isDeepStrictEqual(record.recovered.image, expected.image),
      originalDocumentExact: !!record && isDeepStrictEqual(record.recovered.document, before),
      rasterExact: !!record && !!expected && record.recovered.raster.dataUrl === expected.image.dataUrl && record.recovered.raster.width === 160 && record.recovered.raster.height === 96 };
  });
  const snapshot = archived.ledger?.snapshots[0]; const actualSnapshot = archived.snapshots[0];
  const expectedRefs = snapshot ? [snapshot.hash, ...snapshot.images.map((image) => image.hash)].sort() : [];
  const uniqueSlots = new Set(archived.listing.entries.map((entry) => JSON.stringify([entry.targetId, entry.slot])));
  const casValid = archived.listing.entries.length === 4 && uniqueSlots.size === 4 && archived.records.length === 4 && checks.every((entry) => entry.correctLifetime && entry.archivedDuringReplacement && entry.casExact && entry.originalMetadataExact && entry.originalDocumentExact && entry.rasterExact)
    && isDeepStrictEqual(archived.pointer.scope, scope) && isDeepStrictEqual(archived.ledger.scope, scope) && archived.pointer.revision === archived.ledger.revision
    && archived.ledger.snapshots.length === 1 && snapshot.images.length === 2 && actualSnapshot.hash === snapshot.hash && actualSnapshot.bytes === snapshot.bytes && !actualSnapshot.inlineImageData
    && isDeepStrictEqual(actualSnapshot.envelope.scope, scope) && (JSON.stringify(actualSnapshot.envelope.document).match(/"\$storyImage"/gu)?.length ?? 0) === 4
    && isDeepStrictEqual([...archived.ownerRefs].sort(), expectedRefs) && !archived.listing.cleanupPending && archived.listing.expiredCount === 0;
  report.trashArchive = { scope, entries: archived.listing.entries, rasterCasObjects: snapshot?.images.length, snapshotCasObjects: archived.snapshots.length, ownerRefs: archived.ownerRefs, checks };
  check("실제 SQLite 원장4개·CAS 원본/스냅샷 검증·정확히30일", casValid, report.trashArchive);
  const selectedEntry = archived.listing.entries.find((entry) => entry.targetId === source.id && entry.slot === "generated");
  const entryIndex = archived.listing.entries.findIndex((entry) => entry.id === selectedEntry.id);
  await openArchive();
  if (await rows.count() !== 4) throw new Error("복원함 UI의 실제 항목 수가 저장 원장과 다릅니다.");
  await rows.nth(entryIndex).getByRole("button", { name: "원본·생성 정보 보기", exact: true }).click();
  await preview.waitFor();
  const image = preview.getByAltText("보관한 원본 이미지", { exact: true });
  const pixels = await image.evaluate(async (element) => {
    await element.decode(); const canvas = document.createElement("canvas"); canvas.width = element.naturalWidth; canvas.height = element.naturalHeight;
    const context = canvas.getContext("2d"); context.drawImage(element, 0, 0);
    return { width: canvas.width, height: canvas.height, rgb: [...context.getImageData(80, 48, 1, 1).data].slice(0, 3) };
  });
  const previewMetadata = { dataUrl: await image.getAttribute("src"), prompt: await preview.getByLabel("원본 생성 프롬프트", { exact: true }).inputValue(), createdAtIso: await preview.locator("time").getAttribute("datetime"), text: await preview.innerText() };
  check("복원함 UI의 원본 PNG 실제 해독·긴 생성 원문/metadata", pixels.width === 160 && pixels.height === 96 && isDeepStrictEqual(pixels.rgb, [36, 85, 142]) && previewMetadata.dataUrl === source.generatedImage.dataUrl && previewMetadata.prompt === source.generatedImage.prompt && previewMetadata.prompt.length > 1000 && previewMetadata.createdAtIso === source.generatedImage.createdAtIso && previewMetadata.text.includes(source.generatedImage.model) && previewMetadata.text.includes(source.generatedImage.provider) && previewMetadata.text.includes(source.generatedImage.inputFingerprint), { pixels, promptLength: previewMetadata.prompt.length });
  await rows.nth(entryIndex).getByRole("button", { name: "새 항목으로 복원", exact: true }).click();
  await waitForStoredDocument(page, (document) => document.cuts.length === replacement.cuts.length + 1);
  await saved(); const restored = await readDocument(); const copy = restored.cuts.at(-1);
  const stripDocument = (value) => Object.fromEntries(Object.entries(value).filter(([key]) => !["cuts", "assets", "updatedAtIso"].includes(key)));
  const stripAssetId = (value) => Object.fromEntries(Object.entries(value).filter(([key]) => key !== "id"));
  const originalAssets = source.referencedAssetIds.map((id) => before.assets.find((asset) => asset.id === id));
  const restoredAssets = copy.referencedAssetIds.map((id) => restored.assets.find((asset) => asset.id === id));
  const expectedCopy = { ...source, id: copy.id, orderIndex: replacement.cuts.length, referencedAssetIds: copy.referencedAssetIds, renderReady: true };
  const copyValid = copy.id !== source.id && !replacement.cuts.some((cut) => cut.id === copy.id) && isDeepStrictEqual(copy, expectedCopy)
    && isDeepStrictEqual(restored.cuts.slice(0, replacement.cuts.length), replacement.cuts) && isDeepStrictEqual(restored.assets.slice(0, replacement.assets.length), replacement.assets)
    && isDeepStrictEqual(stripDocument(restored), stripDocument(replacement)) && restored.assets.length === replacement.assets.length + originalAssets.length
    && originalAssets.every((asset, index) => asset && restoredAssets[index] && isDeepStrictEqual(stripAssetId(asset), stripAssetId(restoredAssets[index])))
    && isDeepStrictEqual(copy.referenceCutIds, source.referenceCutIds) && isDeepStrictEqual(copy.sourceImages, source.sourceImages);
  check("새 컷 복사 복원은 새 원고·기존 항목·원래 대사/구도/소재/컷 참조를 보존", copyValid, { restoredCutId: copy.id, originalCutId: source.id, originalReferenceIds: source.referencedAssetIds, copiedReferenceIds: copy.referencedAssetIds, referenceCutIds: copy.referenceCutIds });
  await fs.writeFile(path.join(artifacts, "trash-restored-document.json"), JSON.stringify(restored, null, 2));
  await page.reload({ waitUntil: "networkidle", timeout: 90000 }); await saved();
  const reloaded = await readDocument(); const retained = await readArchive();
  const fromSqlite = await page.evaluate(() => window.storyWorkbenchFixture.loadedFromSqlite);
  check("reload 후 실제 SQLite 복원 컷/새 원고·보관 원장/CAS 동일", fromSqlite && isDeepStrictEqual(reloaded, restored) && isDeepStrictEqual(retained.listing.entries, archived.listing.entries) && isDeepStrictEqual([...retained.ownerRefs].sort(), [...archived.ownerRefs].sort()) && retained.records.every((record) => isDeepStrictEqual(record.recovered.document, before)) && await page.getByTestId("plotr-script-textarea").inputValue() === replacement.rawScript);
  await openArchive();
  const restoredIndex = retained.listing.entries.findIndex((entry) => entry.id === selectedEntry.id);
  await rows.nth(restoredIndex).getByRole("button", { name: "원본·생성 정보 보기", exact: true }).click(); await preview.waitFor();
  await preview.getByAltText("보관한 원본 이미지", { exact: true }).evaluate((element) => element.decode());
  // 새 UI의 전체 범위를 표시할 뿐 스타일·내용·실제 저장소 동작은 바꾸지 않는다.
  await archive.evaluate((element) => element.setAttribute("data-story-trash-browser", "open"));
  for (const width of [1440, 375]) for (const theme of ["light", "dark", "contrast"]) {
    if (await archive.getAttribute("open") === null || !await preview.isVisible()) throw new Error("화면 검증 전에 복원함과 원본 미리보기가 열려 있어야 합니다.");
    await measureLayout(page, '[data-story-trash-browser="open"]', "trash", width, theme);
    const prompt = preview.getByLabel("원본 생성 프롬프트", { exact: true });
    const scrolling = await prompt.evaluate((element) => { const style = getComputedStyle(element); return { tabIndex: element.tabIndex, overflowY: style.overflowY, clientHeight: element.clientHeight, scrollHeight: element.scrollHeight, width: element.getBoundingClientRect().width }; });
    await prompt.focus(); const focused = await prompt.evaluate((element) => document.activeElement === element);
    if (!focused || scrolling.tabIndex !== 0 || !["auto", "scroll"].includes(scrolling.overflowY) || scrolling.scrollHeight <= scrolling.clientHeight || scrolling.clientHeight < 44) throw new Error("긴 원본 프롬프트의 키보드 스크롤·높이 경계가 올바르지 않습니다: " + JSON.stringify(scrolling));
    const row = report.layouts.at(-1); row.promptScroll = { ...scrolling, focused };
    await archive.scrollIntoViewIfNeeded(); row.archiveScreenshot = path.join(artifacts, `story-trash-controls-${width}-${theme}.png`); await page.screenshot({ path: row.archiveScreenshot, animations: "disabled" });
    await preview.scrollIntoViewIfNeeded(); row.previewScreenshot = path.join(artifacts, `story-trash-original-${width}-${theme}.png`); await page.screenshot({ path: row.previewScreenshot, animations: "disabled" });
  }
  check("복원함 상세와 원본 preview·긴 원문·실제12컨트롤을 연 신규6조건", report.layouts.length === 6 && report.layouts.every((entry) => entry.passed && entry.controls === 12));
  report.trashWorkflowCompleted = true;
}

const trashSourcePaths = ['apps/web/src/domains/creator/planning/story-beats/StoryBeatStoryAtelierWorkbench.tsx', 'apps/web/src/domains/creator/planning/story-beats/StoryImageTrashControls.tsx', 'apps/web/src/domains/creator/planning/story-beats/use-story-image-trash.ts', 'apps/web/src/domains/creator/planning/story-beats/story-image-trash.ts', 'apps/web/src/domains/creator/planning/story-beats/story-image-trash-storage.ts', 'apps/web/src/domains/creator/planning/story-beats/use-story-document.ts', 'apps/web/src/domains/creator/planning/story-beats/use-story-document-replacement.ts', 'apps/web/src/domains/creator/planning/story-beats/story-beat-device-store.ts', 'apps/web/src/domains/creator/planning/story-beats/story-document-validation.ts', 'apps/web/src/domains/creator/planning/story-beats/story-beat-types.ts', 'apps/web/src/domains/creator/planning/story-beats/story-beat-story-atelier.css', 'apps/web/src/domains/creator/storage/opfs-asset-store.ts', 'apps/web/src/domains/creator/assets/asset-library-sqlite-opfs-repository.ts', 'scripts/story-workbench-browser.mjs', 'scripts/story-image-export-contrast.mjs'];
const trashSourceHashes = async () => Object.fromEntries(await Promise.all(trashSourcePaths.map(async (name) => [name, createHash("sha256").update(await fs.readFile(path.join(root, name))).digest("hex")])));

let server, browser;
try {
  if (trashOnly) { report.sourceSha256Before = await trashSourceHashes(); report.executionFile = fileURLToPath(import.meta.url); report.executionSha256 = createHash("sha256").update(await fs.readFile(fileURLToPath(import.meta.url))).digest("hex"); }
  const dependencies = await fs.realpath(path.join(root, "node_modules/.pnpm"));
  server = await createServer({
    root: path.join(root, "apps/web"), configFile: path.join(root, "apps/web/vite.config.ts"), logLevel: "warn",
    cacheDir: path.join(root, trashOnly ? "node_modules/.cache/story-image-trash-browser-vite" : svgOnly ? "node_modules/.cache/story-blocking-contrast-browser-vite" : "node_modules/.vite-story-workbench-browser"),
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
  browser = await chromium.launch({ executablePath: process.env.STORYBOARD_CHROMIUM_PATH ?? "/tmp/chromium", headless: true, ignoreDefaultArgs: ["--disable-dev-shm-usage"], args: ["--no-sandbox", "--disable-gpu", "--enable-automation"] });
  if (trashOnly) {
    const diagnostics = await browser.newBrowserCDPSession();
    report.chromiumArguments = (await diagnostics.send("Browser.getBrowserCommandLine")).arguments;
    report.targetCrashes = []; report.tempDirectory = process.env.TMPDIR ?? null;
    diagnostics.on("Target.targetCrashed", (event) => report.targetCrashes.push(event));
    await diagnostics.send("Target.setDiscoverTargets", { discover: true });
    if (report.chromiumArguments.includes("--disable-dev-shm-usage")) throw new Error("Chromium의 공유 메모리 설정이 적용되지 않았습니다.");
  }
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
  } else if (trashOnly) {
    await runTrashWorkflow(page);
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
  await waitForStoredDocument(page, (document) => document.rawScript === editedScript, 30000);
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
  const mastering = page.getByTestId("story-movie-lufs-master-toggle");
  const initiallyChecked = await mastering.isChecked();
  await mastering.press("Space");
  const toggled = await mastering.isChecked() !== initiallyChecked;
  const focused = await mastering.evaluate((input) => input.matches(":focus-visible"));
  await mastering.click({ position: { x: 3, y: 3 } });
  check("키보드로 체크한 뒤 표시 바깥 여백을 눌러 원래 상태로 복원", focused && toggled && await mastering.isChecked() === initiallyChecked);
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
  report.passed = report.checks.every((entry) => entry.passed) && report.layouts.length === (svgOnly || trashOnly ? 6 : 12) && (!trashOnly || report.trashWorkflowCompleted === true && report.checks.length === 7) && report.layouts.every((entry) => entry.passed) && !report.errors.length && !report.consoleErrors.length && !report.httpFailures.length && !report.failedRequests.length && !report.externalRequests.length && !report.apiRequests.length;
} catch (error) {
  report.failure = error instanceof Error ? error.stack : String(error);
  report.passed = false;
} finally {
  await browser?.close();
  await server?.close();
  if (trashOnly && report.sourceSha256Before) {
    report.sourceSha256After = await trashSourceHashes(); report.sourcesUnchanged = isDeepStrictEqual(report.sourceSha256Before, report.sourceSha256After);
    if (!report.sourcesUnchanged) report.passed = false;
  }
  await fs.writeFile(path.join(artifacts, "report.json"), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ passed: report.passed, report: path.join(artifacts, "report.json"), failure: report.failure ?? null }));
if (!report.passed) process.exitCode = 1;
