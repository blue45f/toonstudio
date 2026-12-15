/** 제품 UI를 그대로 마운트하며 시험용 계정·프로젝트 이동과 읽기 전용 관찰만 제공한다. */
export function neuralLipSyncFixtureModule(imageDataUrl) {
  return `
import React,{useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {SessionContext,persistSession} from '/src/domains/auth/public/session/auth-session-store.ts';
import {getAuthUserId} from '/src/domains/auth/public/session/auth-session-state.ts';
import {StoryLipSyncControls} from '/src/domains/creator/planning/story-beats/StoryLipSyncControls.tsx';
import {createPlotrDocumentFromTemplate} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {loadStudioFalApiKey,saveStudioFalApiKey} from '/src/domains/creator/ai/studio-lora-fal.ts';
import {studioLoraAccountScope} from '/src/domains/creator/ai/studio-lora-job-scope.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
const fixture={useTheme};window.neuralFixture=fixture;
saveStudioFalApiKey(undefined,'explicit-browser-fixture-key-not-real');
const image={dataUrl:${JSON.stringify(imageDataUrl)},width:160,height:96,model:'explicit-browser-raster',prompt:'실제 원본 해독 시험',inputFingerprint:'browser-raster',createdAtIso:'2026-12-09T00:00:00.000Z'};
const digest=async(blob)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),value=>value.toString(16).padStart(2,'0')).join('');
fixture.inspect=async()=>{
 const {neuralLipSyncRepository}=await import('/src/domains/creator/animation/neural-lip-sync-repository.ts');
 const {acquireProductStudioAssetCasStore}=await import('/src/domains/creator/assets/asset-library-sqlite-opfs-repository.ts');
 const scope=JSON.stringify([getAuthUserId()??'local',fixture.scope.projectId,studioLoraAccountScope(loadStudioFalApiKey())]);
 const jobs=await neuralLipSyncRepository.list(scope);const cas=await acquireProductStudioAssetCasStore();
 const records=[];
 for(const job of jobs){
  const media=[];for(const [name,ref] of Object.entries(job.inputs)){const bytes=await cas.get(ref.hash,{verify:true});if(!bytes)throw new Error('보관 원본 없음');media.push({name,...ref,actualHash:'sha256:'+await digest(new Blob([bytes])),actualBytes:bytes.length});}
  const pins=await cas.ownerRefs('studio-neural-lip-sync:'+scope+':'+job.id);
  records.push({job,media,pins});
 }
 return {scope,records};
};
fixture.inspectVideo=async()=>{
 const {createGeneratedVideoProjectRepository}=await import('/src/domains/creator/generative/generated-video-project-storage.ts');
 const loaded=await createGeneratedVideoProjectRepository().load(fixture.scope);
 if(!loaded)return null;
 const clips=[];for(const clip of loaded.value.clips)clips.push({id:clip.id,name:clip.name,source:clip.source,edit:clip.edit,sha256:await digest(clip.blob)});
 return {scope:fixture.scope,revision:loaded.revision,clips};
};
function App(){
 const [location,setLocation]=useState('original');const [readOnly,setReadOnly]=useState(false);fixture.setScope=setLocation;fixture.setReadOnly=setReadOnly;
 const scope=useMemo(()=>({ownerId:location==='owner'?'neural-browser-other-owner':'neural-browser-owner',projectId:location==='project'?'neural-browser-other-project':'neural-browser-project'}),[location]);fixture.scope=scope;
 const data=useMemo(()=>({user:{id:scope.ownerId,name:'립싱크 검증 계정',email:null,image:null,role:'user'},token:null}),[scope]);
 React.useLayoutEffect(()=>persistSession(data),[data]);
 const document=useMemo(()=>{const draft=createPlotrDocumentFromTemplate(scope.projectId,'rofan');return {...draft,cuts:[{...draft.cuts[0],generatedImage:image}]};},[scope]);
 return React.createElement(SessionContext.Provider,{value:{data,ready:true,status:'authenticated',update:async()=>data}},
  React.createElement('main',{'data-testid':'neural-browser-surface',className:'mx-auto grid min-w-0 max-w-3xl gap-4 p-4 text-fg [word-break:keep-all]'},
  React.createElement('h1',{className:'text-xl font-bold'},'실제 음성 기반 AI 립싱크 연결 검증'),React.createElement(StoryLipSyncControls,{document,readOnly})));
}
createRoot(document.getElementById('root')).render(React.createElement(BrowserRouter,null,React.createElement(App)));
`;
}

/** 실제 화면의 label 클릭 영역을 포함한 컨트롤 크기와 가로 넘침을 읽는다. */
export function measureNeuralLayout(node) {
  const visible = (element) => { const box = element.getBoundingClientRect(); const style = getComputedStyle(element); return box.width > 0 && box.height > 0 && style.display !== "none" && style.visibility !== "hidden"; };
  const controls = [...node.querySelectorAll("button,input,select,textarea,a[href],summary")].filter(visible);
  const rect = (element) => element.matches('input[type="checkbox"],input[type="radio"]') && element.closest("label") ? element.closest("label").getBoundingClientRect() : element.getBoundingClientRect();
  const touchFailures = controls.flatMap((element) => { const box = rect(element); return box.width < 44 || box.height < 44 ? [{ label: element.textContent || element.getAttribute("aria-label") || element.tagName, width: box.width, height: box.height }] : []; });
  const clipped = controls.flatMap((element) => { const box = rect(element); const parent = node.getBoundingClientRect(); return box.left < parent.left - .5 || box.right > parent.right + .5 || !element.matches('input[type="checkbox"],input[type="radio"]') && element.scrollWidth > element.clientWidth + 1 ? [element.textContent || element.tagName] : []; });
  const overlaps = []; for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) { if (controls[i].contains(controls[j]) || controls[j].contains(controls[i])) continue; const a = rect(controls[i]); const b = rect(controls[j]); if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps.push([controls[i].tagName, controls[j].tagName]); }
  const wordBreakFailures = [...node.querySelectorAll("p,label,h1,h3,h4,h5,legend,button")].filter((element) => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== "keep-all").map((element) => ({ tag: element.tagName, text: element.textContent.slice(0,100), value: getComputedStyle(element).wordBreak }));
  return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), controls: controls.length, touchFailures, clipped, overlaps, wordBreakFailures, brokenImages: [...document.images].filter((image) => visible(image) && !image.naturalWidth).length };
}
