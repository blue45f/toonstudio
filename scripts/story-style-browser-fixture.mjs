/** 실제 화풍 패널·기기 저장을 연결한다. 문서 호스트 어댑터 외 제품 함수는 대체하지 않는다. */
export function storyStyleFixtureModule(pngs) {
  return `
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {StoryStyleReferencePanel} from '/src/domains/creator/planning/story-beats/StoryStyleReferencePanel.tsx';
import {createPlotrDocumentFromTemplate,loadPlotrDocument,savePlotrDocument,savePlotrDocumentIfUnchanged,plotrStorageKey} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {storyDocumentContentKey} from '/src/domains/creator/planning/story-beats/story-document-validation.ts';
import {createStudioProjectWithInitialDocument} from '/src/domains/creator/project/project-creation.ts';
import {getScopedDrawingStyleLibrary} from '/src/domains/creator/ai/studio-drawing-style-library.ts';
import {acquireStudioLocalDatabase,probeStudioLocalDatabaseRuntime} from '/src/domains/creator/workspace/local-database-runtime.ts';
import {getAuthUserId,getAuthSessionRevision,emitSession} from '/src/domains/auth/public/session/auth-session-state.ts';
import {setUserAiConfiguration} from '/src/shared/ai/user-ai-store.ts';
import {EMPTY_AI_CONFIGURATION,EMPTY_AI_CONNECTION} from '/src/shared/ai/user-ai-types.ts';
import {sha256HexPortable} from '/src/shared/lib/sha256-portable.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
const pngs=${JSON.stringify(pngs)};
const session=id=>({user:{id,name:'화풍 시험 계정',email:null,image:null,role:'user'},token:null});
emitSession(session('style-browser-owner'));
setUserAiConfiguration({...structuredClone(EMPTY_AI_CONFIGURATION),connections:[{...EMPTY_AI_CONNECTION,id:'style-browser',label:'명시적 HTTP fixture · 실제 공급자 아님',apiKey:'explicit-style-http-fixture-not-real',apiKeys:undefined,models:undefined,baseUrl:'https://generativelanguage.googleapis.com/v1beta/openai',textModel:'gemini-2.5-flash',costPolicy:'user-funded-byok'}]});
const receiptKey='story-style-browser-projects-v1';
const previous=localStorage.getItem(receiptKey);
const projects=previous?JSON.parse(previous):[0,1].map(index=>createStudioProjectWithInitialDocument(localStorage,{title:'화풍 보관함 시험 '+(index+1),kind:'webtoon',document:{width:640,height:960}}));
const runtime=await probeStudioLocalDatabaseRuntime();
if(!runtime.wasm||!runtime.opfs) throw new Error('실제 SQLite/OPFS를 사용할 수 없습니다: '+runtime.reason);
if(!previous){
  for(const [index,creation]of projects.entries()){
    const template=createPlotrDocumentFromTemplate(creation.project.id,'rofan');
    const generatedImage={dataUrl:pngs[0].dataUrl,width:160,height:96,model:'explicit-local-fixture',provider:'fixture',prompt:'원본 해시 보존 시험',createdAtIso:'2026-12-09T00:00:00.000Z',inputFingerprint:'style-source-'+index};
    const document={...template,title:'다른 프로젝트 '+index,cuts:template.cuts.slice(0,1).map(cut=>({...cut,generatedImage})),artStyle:{...template.artStyle,referenceImages:index?[pngs[2].dataUrl]:[]}};
    if(!(await savePlotrDocument(document)).savedToDevice) throw new Error('초기 원고의 실제 기기 저장이 실패했습니다.');
  }
  localStorage.setItem(receiptKey,JSON.stringify(projects));
}
const fixture={projects,runtime,useTheme,loadedFromDevice:!!previous,commits:[],
  async sqlDocument(index){const db=await acquireStudioLocalDatabase();const raw=await db.asAsyncKeyValueStore('studio-plotr-workbenches').get(plotrStorageKey(projects[index].project.id));if(!raw)throw new Error('기기 원고가 없습니다.');return JSON.parse(raw);},
  async libraryRaw(owner='style-browser-owner'){const db=await acquireStudioLocalDatabase();const scope=sha256HexPortable(new TextEncoder().encode(JSON.stringify(['owner',owner])));return await db.asAsyncKeyValueStore('studio-drawing-styles-v1:'+scope).get('library');},
  async library(owner='style-browser-owner'){return (await getScopedDrawingStyleLibrary(owner)).list();},
  authRoundtrip(){const before=getAuthSessionRevision();emitSession(session('style-browser-other'));emitSession(session('style-browser-owner'));return{before,after:getAuthSessionRevision(),owner:getAuthUserId()};},
  setActor(id){emitSession(session(id));},
};
window.storyStyleFixture=fixture;
function Host({index}){
  const [document,setDocument]=useState(null);const [busy,setBusy]=useState(false);const live=useRef(null);const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;void loadPlotrDocument(projects[index].project.id).then(value=>{if(mounted.current){live.current=value;setDocument(value);}});return()=>{mounted.current=false;};},[index]);
  fixture.read=()=>live.current;fixture.index=index;
  const onChange=async(next,guard)=>{
    if(!live.current||!mounted.current||guard?.()===false)return false;
    const before=storyDocumentContentKey(live.current);setBusy(true);
    try{
      const result=await savePlotrDocumentIfUnchanged(next,before,()=>mounted.current&&guard?.()!==false&&live.current&&storyDocumentContentKey(live.current)===before);
      if(!mounted.current||guard?.()===false)return false;
      live.current=result.document;setDocument(result.document);fixture.commits.push({projectId:next.projectId,style:next.artStyle,sqliteConfirmed:result.savedToDevice});return true;
    }finally{if(mounted.current)setBusy(false);}
  };
  return document?<div aria-busy={busy}><StoryStyleReferencePanel document={document} readCurrent={()=>live.current} onChange={onChange}/></div>:<p role='status'>기기 원고를 읽고 있어요.</p>;
}
function App(){const[index,setIndex]=useState(0);fixture.setProject=setIndex;return <main className='mx-auto min-w-0 max-w-3xl space-y-3 p-4 text-fg [word-break:keep-all]' data-testid='story-style-fixture'><h1 className='text-xl font-semibold'>참조 화풍 · 공용 보관함</h1><p className='text-sm leading-6 text-fg-2'>실제 제품 패널과 기기 저장을 확인하는 화면입니다. 공급자 HTTP만 명시적 시험 응답입니다.</p><Host key={index} index={index}/></main>;}
createRoot(document.getElementById('root')).render(<App/>);
`;
}

export async function measureStyleLayout(page, panel, theme, directory, AxeBuilder, measurePixelContrast) {
  await page.evaluate(() => document.fonts.ready);
  for (const image of await page.locator('img').all()) await image.evaluate(element => element.decode());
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
      wordBreakFailures: [...node.querySelectorAll('p,label,h1,h5,button,summary')].filter(element => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== 'keep-all').map(describe) };
  });
  const axe = await new AxeBuilder({ page }).include('[data-testid="story-style-fixture"]').withRules(['color-contrast', 'label', 'button-name', 'link-name']).analyze();
  const unresolved = axe.incomplete.flatMap(entry => entry.nodes.map(node => ({ rule: entry.id, target: node.target, summary: node.failureSummary })));
  const pixelChecks = await measurePixelContrast(page, unresolved.filter(entry => entry.rule === 'color-contrast').flatMap(entry => entry.target).filter(value => typeof value === 'string'));
  const screenshots = [];
  for (const [name, anchor] of [['references', panel], ['analysis', page.getByTestId('story-style-analysis-panel')], ['preview', page.getByTestId('story-style-recipe-preview')], ['library', page.getByTestId('story-style-library')]]) {
    await anchor.scrollIntoViewIfNeeded(); const file = directory + '/' + name + '.png'; await page.screenshot({ path: file, animations: 'disabled' }); screenshots.push(file);
  }
  return { ...layout, axeViolations: axe.violations, unresolved, pixelChecks, screenshots, passed: layout.theme === theme && !layout.overflow && !layout.touchFailures.length && !layout.clipped.length && !layout.overlaps.length && !layout.brokenImages.length && !layout.wordBreakFailures.length && !axe.violations.length && unresolved.every(entry => entry.rule === 'color-contrast') && pixelChecks.every(entry => entry.passed) };
}
