/** 실제 제품 패널, 이미지 Worker, SQLite/OPFS를 사용한다. 공급자 HTTP만 별도 명시적 fixture다. */
export function storyColorFixtureModule(png) {
  return `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {StoryColorWorkbench} from '/src/domains/creator/planning/story-beats/StoryColorWorkbench.tsx';
import {storyColorStorage,storyColorScopeKey} from '/src/domains/creator/planning/story-beats/story-color-storage.ts';
import {createPlotrDocumentFromTemplate,loadPlotrDocument,savePlotrDocument,plotrStorageKey} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {createStudioProjectWithInitialDocument} from '/src/domains/creator/project/project-creation.ts';
import {acquireStudioLocalDatabase,probeStudioLocalDatabaseRuntime} from '/src/domains/creator/workspace/local-database-runtime.ts';
import {getAuthUserId,getAuthSessionRevision,emitSession} from '/src/domains/auth/public/session/auth-session-state.ts';
import {getProductStudioAssetLibraryRepository} from '/src/domains/creator/assets/asset-library-sqlite-opfs-repository.ts';
import {exportCompletedStoryColorArchive,stageCompletedStoryColorArchive} from '/src/domains/creator/planning/story-beats/story-color-archive.ts';
import {sha256HexPortable} from '/src/shared/lib/sha256-portable.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';import '/src/app/styles/design-themes.css';import '/src/app/styles/unified-theme-contract.css';
const png=${JSON.stringify(png)};
const actor='color-browser-owner';
const session=id=>({user:{id,name:'채색 시험 계정',email:null,image:null,role:'user'},token:'explicit-local-session-fixture'});
emitSession(session(actor));
const key='story-color-browser-project-v1',previous=localStorage.getItem(key);
const creation=previous?JSON.parse(previous):createStudioProjectWithInitialDocument(localStorage,{title:'실제 원본 채색 시험',kind:'webtoon',document:{width:640,height:960}});
const runtime=await probeStudioLocalDatabaseRuntime();
if(!runtime.wasm||!runtime.opfs)throw new Error('실제 SQLite/OPFS가 필요합니다: '+runtime.reason);
if(!previous){
 const base=createPlotrDocumentFromTemplate(creation.project.id,'rofan');
 const generatedImage={dataUrl:png.dataUrl,width:png.width,height:png.height,model:'explicit-http-fixture',provider:'fixture',prompt:'시험 원본이며 실제 모델 품질과 무관',createdAtIso:'2026-12-09T00:00:00.000Z',inputFingerprint:'color-browser-original'};
 const document={...base,title:'기존 원고 보존 검증',cuts:base.cuts.slice(0,1).map(cut=>({...cut,sceneTitle:'기존 AI 이력 시험 원본',generatedImage}))};
 if(!(await savePlotrDocument(document)).savedToDevice)throw new Error('기존 원고를 실제 기기에 저장하지 못했습니다.');
 localStorage.setItem(key,JSON.stringify(creation));
}
const doc=await loadPlotrDocument(creation.project.id);
const scope=()=>({ownerId:getAuthUserId(),projectId:creation.project.id});
const sha=async blob=>sha256HexPortable(new Uint8Array(await blob.arrayBuffer()));
const fixture={creation,runtime,useTheme,
 async jobs(){return Promise.all((await storyColorStorage.load(scope())).map(async job=>({id:job.snapshot.id,phase:job.phase,persisted:job.persisted,source: {name:job.snapshot.source.name,hash:job.snapshot.source.sha256,actualHash:await sha(job.snapshot.source.blob),width:job.snapshot.source.width,height:job.snapshot.source.height,origin:job.snapshot.source.origin??null,provenance:job.snapshot.source.provenance??null},firstAiJobId:job.snapshot.firstAiJobId??null,firstAiReference:job.snapshot.firstAiReference?{hash:job.snapshot.firstAiReference.sha256,actualHash:await sha(job.snapshot.firstAiReference.blob)}:null,marks:job.snapshot.marks,palettes:job.snapshot.palettes.map(p=>({label:p.label,baseRgb:p.baseRgb,referenceHash:p.reference?.sha256})),request:job.request?{requestId:job.request.body.requestId,projectId:job.request.body.projectId,bodyHash:await sha(new Blob([JSON.stringify(job.request.body)])),references:job.request.body.references?.length??0,sourceRect:job.request.sourceRect,firstAiReferenceSha256:job.request.firstAiReferenceSha256??null}:null,remoteJobId:job.remoteJobId,artifact:job.artifact?{hash:job.artifact.sha256,actualHash:await sha(job.artifact.blob),receipt:job.artifact.receipt}:null,result:job.result?{width:job.result.width,height:job.result.height,mode:job.result.mode,hash:await sha(job.result.composite),provenance:job.result.provenance,statistics:job.result.statistics,alignment:job.result.alignment,layers:await Promise.all(job.result.layers.map(async layer=>({role:layer.role,name:layer.name,blendMode:layer.blendMode,clipping:layer.clipping,locked:layer.locked,hash:await sha(layer.png)})))}:null,error:job.error})));},
 async raw(){const db=await acquireStudioLocalDatabase();return await db.asAsyncKeyValueStore('studio-story-color-jobs-v1').get(storyColorScopeKey(scope()));},
 async story(){const db=await acquireStudioLocalDatabase();const value=await db.asAsyncKeyValueStore('studio-plotr-workbenches').get(plotrStorageKey(creation.project.id));return JSON.parse(value);},
 async seedAsset(input){return getProductStudioAssetLibraryRepository().save({name:input.name,dataUrl:input.dataUrl,width:input.width,height:input.height,contentHash:'sha256:'+input.sha256,kind:'ai',rights:{sourceKind:'ai-generated',sourceId:'explicit-color-reference-fixture',licenseId:'fixture-only',licenseLabel:'시험 원본 출처',licenseUrl:null,attributionRequired:true,attributionText:'실제 모델 품질·이용 권리와 무관한 시험 원본',rightsConfirmed:true}});},
 async writeClipboard(dataUrl){const binary=atob(dataUrl.slice(dataUrl.indexOf(',')+1)),blob=new Blob([Uint8Array.from(binary,value=>value.charCodeAt(0))],{type:'image/png'});await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);const items=await navigator.clipboard.read(),provided=await items[0].getType('image/png');return{hash:await sha(provided),bytes:provided.size};},
 async archiveRoundtrip(){
   const revision=getAuthSessionRevision(),current=()=>getAuthUserId()===actor&&getAuthSessionRevision()===revision;
   const exported=await exportCompletedStoryColorArchive(scope(),undefined,current);
   const target=createStudioProjectWithInitialDocument(localStorage,{title:'완료 채색 복원 시험',kind:'webtoon',document:{width:640,height:960}});
   const targetScope={ownerId:actor,projectId:target.project.id},media=new Map(exported.assets.map(asset=>[asset.hash,asset.blob]));
   await stageCompletedStoryColorArchive(targetScope,exported.manifest,media,current);
   const restored=await storyColorStorage.load(targetScope),again=await exportCompletedStoryColorArchive(targetScope,undefined,current);
   const normalize=record=>({...record,id:'new-internal-id'});
   if(JSON.stringify(exported.manifest.records.map(normalize))!==JSON.stringify(again.manifest.records.map(normalize)))throw new Error('완료 원본·참조·레이어 archive 왕복 정보가 달라요.');
   if(restored.some(job=>!job.detachedComplete||job.request!==null||job.remoteJobId!==null||!job.result))throw new Error('복원한 완료 기록에 요청 권한이 남았어요.');
   return{targetHref:target.href,records:restored.length,assets:exported.assets.map(({hash,bytes,mime})=>({hash,bytes,mime})),contentKey:exported.contentKey,restoredIds:restored.map(job=>job.snapshot.id),referenceHashes:restored.flatMap(job=>job.snapshot.firstAiReference?[job.snapshot.firstAiReference.sha256]:[])};
 },
 setActor(id){emitSession(session(id));},authRoundtrip(){const before=getAuthSessionRevision();emitSession(session('color-browser-other'));emitSession(session(actor));return{before,after:getAuthSessionRevision()};},
};window.storyColorFixture=fixture;
function App(){const[open,setOpen]=useState(true);fixture.setOpen=setOpen;return <main className='mx-auto min-w-0 max-w-4xl space-y-3 p-4 text-fg [word-break:keep-all]' data-testid='story-color-fixture'><h1 className='text-xl font-semibold'>원본 채색 · 실제 레이어 출력</h1><p className='text-sm leading-6 text-fg-2'>실제 제품 패널·Worker·기기 저장을 확인합니다. 공급자 HTTP만 명시적 시험 응답이며 외부 유료 호출은 없습니다.</p>{open&&<StoryColorWorkbench document={doc}/>}</main>;}
createRoot(document.getElementById('root')).render(<App/>);
`;
}

export async function measureColorLayout(page, theme, directory, AxeBuilder, measurePixelContrast) {
  await page.evaluate(() => document.fonts.ready);
  for (const image of await page.locator('img').all()) await image.evaluate(element => element.decode());
  const panel = page.getByTestId('story-color-fixture');
  const layout = await panel.evaluate(node => {
    const visible = element => element.checkVisibility({ contentVisibilityAuto: true }) && element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0;
    const controls = [...new Set([...node.querySelectorAll('button,input,select,textarea,a[href],summary')].filter(visible).map(element => element.matches('input[type="checkbox"]') ? element.closest('label') ?? element : element))];
    const describe = element => ({ tag: element.tagName, name: (element.getAttribute('aria-label') || element.textContent || element.id).trim().slice(0, 180) });
    const frame = node.getBoundingClientRect();
    const touchFailures = controls.flatMap(element => { const box = element.getBoundingClientRect(); return box.width < 43.99 || box.height < 43.99 ? [{ ...describe(element), width: box.width, height: box.height }] : []; });
    const clipped = controls.flatMap(element => { const box = element.getBoundingClientRect(); return box.left < frame.left - .5 || box.right > frame.right + .5 || !element.matches('input,textarea,select') && element.scrollWidth > element.clientWidth + 1 ? [describe(element)] : []; });
    const overlaps = [];
    for (let a = 0; a < controls.length; a++) for (let b = a + 1; b < controls.length; b++) {
      if (controls[a].contains(controls[b]) || controls[b].contains(controls[a])) continue;
      const x = controls[a].getBoundingClientRect(), y = controls[b].getBoundingClientRect();
      if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) overlaps.push([describe(controls[a]), describe(controls[b])]);
    }
    return { width: innerWidth, height: innerHeight, theme: document.documentElement.dataset.designTheme, controls: controls.length, overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touchFailures, clipped, overlaps,
      brokenImages: [...document.images].filter(image => !image.complete || !image.naturalWidth).map(image => ({ alt: image.alt, source: image.src.slice(0, 60) })),
      wordBreakFailures: [...node.querySelectorAll('p,label,h1,h4,h5,button,summary')].filter(element => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== 'keep-all').map(describe) };
  });
  const axe = await new AxeBuilder({ page }).include('[data-testid="story-color-fixture"]').withRules(['color-contrast', 'label', 'button-name', 'link-name']).analyze();
  const unresolved = axe.incomplete.flatMap(entry => entry.nodes.map(node => ({ rule: entry.id, target: node.target, summary: node.failureSummary })));
  const pixelChecks = await measurePixelContrast(page, unresolved.filter(entry => entry.rule === 'color-contrast').flatMap(entry => entry.target).filter(value => typeof value === 'string'));
  const screenshots = [];
  for (const [name, anchor] of [['inputs', panel], ['palette', page.getByText('A–F 실제 참조와 팔레트', { exact: true })], ['result', page.getByTestId('story-color-job').last()]]) {
    await anchor.scrollIntoViewIfNeeded(); const file = directory + '/' + name + '.png'; await page.screenshot({ path: file, animations: 'disabled' }); screenshots.push(file);
  }
  return { ...layout, axeViolations: axe.violations, unresolved, pixelChecks, screenshots, passed: layout.theme === theme && !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.brokenImages.length && !layout.wordBreakFailures.length && !axe.violations.length && unresolved.every(entry => entry.rule === 'color-contrast') && pixelChecks.every(entry => entry.passed) };
}
