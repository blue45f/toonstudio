export function videoBatchFixtureModule(pngs) {
  return `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {GeneratedVideoProviderPanel} from '/src/domains/creator/generative/GeneratedVideoProviderPanel.tsx';
import {generatedVideoProviderRepository} from '/src/domains/creator/generative/generated-video-provider-store.ts';
import {probeGeneratedVideo} from '/src/domains/creator/generative/generated-video-media.ts';
import {createStudioProjectWithInitialDocument} from '/src/domains/creator/project/project-creation.ts';
import {createPlotrDocumentFromTemplate,savePlotrDocument,plotrStorageKey} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {acquireStudioLocalDatabase,probeStudioLocalDatabaseRuntime} from '/src/domains/creator/workspace/local-database-runtime.ts';
import {acquireProductStudioAssetCasStore} from '/src/domains/creator/assets/asset-library-sqlite-opfs-repository.ts';
import {saveStudioFalApiKey,loadStudioFalApiKey} from '/src/domains/creator/ai/studio-lora-fal.ts';
import {studioLoraAccountScope} from '/src/domains/creator/ai/studio-lora-job-scope.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
const pngs=${JSON.stringify(pngs)};
const owner='batch-browser-owner'; const fixtureKey='explicit-fal-http-fixture-not-real';
const receiptKey='video-batch-browser-fixture:projects'; const previous=localStorage.getItem(receiptKey);
const projects=previous?JSON.parse(previous):['일괄 영상 원고','다른 작품 경계'].map(title=>createStudioProjectWithInitialDocument(localStorage,{title,kind:'webtoon',document:{width:640,height:960}}));
const runtime=await probeStudioLocalDatabaseRuntime();if(!runtime.wasm||!runtime.opfs)throw new Error('실제 SQLite/OPFS 사용 불가: '+runtime.reason);
if(!previous){
 for(const [p,creation] of projects.entries()){
  const base=createPlotrDocumentFromTemplate(creation.project.id,'rofan');const first=base.cuts[0];if(!first)throw new Error('컷 fixture 원형 없음');
  const cuts=Array.from({length:5},(_,index)=>({...first,id:'video-batch-source-'+p+'-'+index,orderIndex:index,sceneTitle:'보존할 원고 '+(index+1)+'컷',actionSummary:'원고의 행동 '+index,compositionBrief:'컷별 구도 '+index,generatedImage:{dataUrl:pngs[index%pngs.length].dataUrl,width:160,height:96,model:'fixture-no-provider',prompt:'실제 PNG fixture '+index,createdAtIso:'2026-12-09T00:00:00.000Z',inputFingerprint:'source-fixture-'+index}}));
  const saved=await savePlotrDocument({...base,title:creation.project.title,cuts});if(!saved.savedToDevice)throw new Error('실제 SQLite 원고 저장 실패');
 }
 localStorage.setItem(receiptKey,JSON.stringify(projects));
}
if(!loadStudioFalApiKey())saveStudioFalApiKey(sessionStorage,fixtureKey);
const digest=async(bytes)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(value=>value.toString(16).padStart(2,'0')).join('');
const fixture={projects,runtime,useTheme,owner,fixtureKey,added:[],errors:[],current:{ownerId:owner,projectId:projects[0].project.id},
 scope:(selected)=>JSON.stringify([selected.ownerId,selected.projectId,studioLoraAccountScope(loadStudioFalApiKey(),selected.ownerId)]),
 listJobs:async(selected)=>generatedVideoProviderRepository.list(fixture.scope(selected??fixture.current)),
 readJobs:async(selected)=>{
  const scope=fixture.scope(selected??fixture.current);const jobs=await generatedVideoProviderRepository.list(scope);const cas=await acquireProductStudioAssetCasStore();
  const records=[];for(const job of jobs){
   const refs=await cas.ownerRefs('studio-generated-video-jobs:'+scope+':'+job.id);
   const source=job.sourceImage?await generatedVideoProviderRepository.loadSourceImage(job):null;
   const original=job.artifact?await generatedVideoProviderRepository.loadArtifact(job):null;
   records.push({...job,ownerRefs:refs,sourceDataUrlSha256:source?await digest(new TextEncoder().encode(source)):null,artifactSha256:original?await digest(await original.arrayBuffer()):null});
  }
  const db=await acquireStudioLocalDatabase();const raw=await db.asAsyncKeyValueStore('studio-generated-video-jobs').get('jobs:'+encodeURIComponent(scope));
  return {scope,jobs:records,rawHasFixtureKey:raw?.includes(fixtureKey)??false};
 },
 readDocument:async(projectId)=>{const db=await acquireStudioLocalDatabase();const raw=await db.asAsyncKeyValueStore('studio-plotr-workbenches').get(plotrStorageKey(projectId??fixture.current.projectId));return raw?JSON.parse(raw):null;},
 changeKey:(key)=>saveStudioFalApiKey(sessionStorage,key),
};window.videoBatchFixture=fixture;
function App(){
 const [selected,setSelected]=useState(fixture.current);fixture.current=selected;fixture.select=(patch)=>setSelected(current=>({...current,...patch}));
 return React.createElement('main',{className:'mx-auto min-w-0 max-w-5xl p-4 [word-break:keep-all]'},
  React.createElement('h1',{className:'mb-4 text-xl font-bold'},'실제 영상 배치 패널 검증'),
  React.createElement(GeneratedVideoProviderPanel,{key:JSON.stringify(selected),...selected,image:null,onProjectChange:(projectId)=>setSelected(current=>({...current,projectId})),onGenerated:(value)=>{void(async()=>{
   try{const info=await probeGeneratedVideo(value.blob);fixture.added.push({id:value.id,name:value.name,sha256:await digest(await value.blob.arrayBuffer()),info});}catch(error){fixture.errors.push(error.message);}
  })();}}));
}
createRoot(document.getElementById('root')).render(React.createElement(App));
`;
}

export async function measureBatchLayout(page, panel, theme, directory, AxeBuilder, measurePixelContrast) {
  await page.evaluate(() => document.fonts.ready);
  const images = panel.locator('img');
  for (let index = 0; index < await images.count(); index++) {
    const image = images.nth(index); await image.scrollIntoViewIfNeeded();
    await image.evaluate(async element => { let timer; try { await Promise.race([element.decode(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('원본 이미지 해독이 지연됐습니다.')), 10000); })]); } finally { clearTimeout(timer); } });
  }
  const layout = await panel.evaluate(node => {
    const visible = element => element.checkVisibility({contentVisibilityAuto:true}) && element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0;
    const controls=[...new Set([...node.querySelectorAll('button,input,textarea,select,a[href]')].filter(visible).map(element=>element.matches('input[type="checkbox"]')?element.closest('label')??element:element))];
    const describe=element=>({tag:element.tagName,name:(element.getAttribute('aria-label')||element.textContent||element.id).trim().slice(0,180)});const frame=node.getBoundingClientRect();
    const touchFailures=controls.flatMap(element=>{const box=element.getBoundingClientRect();return box.width<43.99||box.height<43.99?[{...describe(element),width:box.width,height:box.height}]:[];});
    const clipped=controls.flatMap(element=>{const box=element.getBoundingClientRect();return box.left<frame.left-.5||box.right>frame.right+.5||!element.matches('input,textarea,select')&&element.scrollWidth>element.clientWidth+1?[describe(element)]:[];});
    const overlaps=[];for(let a=0;a<controls.length;a++)for(let b=a+1;b<controls.length;b++){if(controls[a].contains(controls[b])||controls[b].contains(controls[a]))continue;const x=controls[a].getBoundingClientRect(),y=controls[b].getBoundingClientRect();if(Math.min(x.right,y.right)-Math.max(x.left,y.left)>1&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>1)overlaps.push([describe(controls[a]),describe(controls[b])]);}
    return{width:innerWidth,height:innerHeight,theme:document.documentElement.dataset.designTheme,controls:controls.length,overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),touchFailures,clipped,overlaps,
      brokenImages:[...document.images].filter(image=>!image.complete||!image.naturalWidth).map(image=>({alt:image.alt,source:image.src.slice(0,40)})),
      wordBreakFailures:[...node.querySelectorAll('p,label,h2,h3,button')].filter(element=>visible(element)&&/[가-힣]/u.test(element.textContent)&&getComputedStyle(element).wordBreak!=='keep-all').map(describe)};
  });
  const axe=await new AxeBuilder({page}).include('[data-testid="generated-video-provider-panel"]').withRules(['color-contrast','label','button-name','link-name']).analyze();
  const unresolved=axe.incomplete.flatMap(entry=>entry.nodes.map(node=>({rule:entry.id,target:node.target,summary:node.failureSummary})));
  const pixelChecks=await measurePixelContrast(page,unresolved.filter(entry=>entry.rule==='color-contrast').flatMap(entry=>entry.target).filter(selector=>typeof selector==='string'));
  const screenshots=[];for(const[name,anchor]of[['top',panel],['sources',page.getByTestId('generated-video-story-sources')],['status',panel.getByRole('region',{name:'일괄 영상 생성 상태'}).last()]]){await anchor.scrollIntoViewIfNeeded();const file=directory+'/'+name+'.png';await page.screenshot({path:file,animations:'disabled'});screenshots.push(file);}
  return{...layout,axeViolations:axe.violations,unresolved,pixelChecks,screenshots,passed:layout.theme===theme&&!layout.overflow&&!layout.touchFailures.length&&!layout.clipped.length&&!layout.overlaps.length&&!layout.brokenImages.length&&!layout.wordBreakFailures.length&&!axe.violations.length&&unresolved.every(entry=>entry.rule==='color-contrast')&&pixelChecks.every(entry=>entry.passed)};
}
