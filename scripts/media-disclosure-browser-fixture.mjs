/** 제품 합성기·출력 UI의 격리 검증. 생성 공급자는 호출하지 않고 명시적 원본 fixture를 사용한다. */
export function mediaDisclosureFixtureModule({ dataUrl, videoBase64, waveBase64 }) {
  return `
import React, {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {StoryImageExportControls} from '/src/domains/creator/planning/story-beats/StoryImageExportControls.tsx';
import {createPlotrDocumentFromTemplate} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {GeneratedVideoTimelinePreview} from '/src/domains/creator/generative/GeneratedVideoTimelinePreview.tsx';
import {GeneratedVideoOutputPreview} from '/src/domains/creator/generative/GeneratedVideoOutputPreview.tsx';
import {probeGeneratedVideo} from '/src/domains/creator/generative/generated-video-media.ts';
import {defaultGeneratedVideoEdit} from '/src/domains/creator/generative/generated-video-edit.ts';
import {exportGeneratedClips} from '/src/domains/creator/generative/generated-video-export.ts';
import {readGeneratedVideoAudio,mixGeneratedVideoAudio,generatedVideoAudioWave} from '/src/domains/creator/generative/generated-video-audio.ts';
import {createGeneratedVideoDisclosure} from '/src/domains/creator/generative/generated-video-disclosure.ts';
import {bindStudioMediaOriginal,studioMediaBlobSha256} from '/src/domains/creator/studio-media-provenance.ts';
import {generatedVideoProjectRepository} from '/src/domains/creator/generative/generated-video-project-storage.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
const from64=(base64,type)=>new Blob([Uint8Array.from(atob(base64),letter=>letter.charCodeAt(0))],{type});
const video=from64(${JSON.stringify(videoBase64)},'video/webm');
const wave=from64(${JSON.stringify(waveBase64)},'audio/wav');
const template=createPlotrDocumentFromTemplate('media-disclosure-fixture','rofan');
const original={dataUrl:${JSON.stringify(dataUrl)},width:320,height:180,model:'explicit-fixture-model',provider:'fixture-no-paid-request',prompt:'명시적인 검증용 합성 PNG 원본',createdAtIso:'2026-12-09T00:00:00.000Z',inputFingerprint:'a'.repeat(64)};
const story={...template,title:'출처 출력 검증',cuts:[{...template.cuts[0],id:'original-cut',sceneTitle:'원본 컷',effectLine:'none',sfxText:'',dialogues:[],bubblesApplied:false,panelBorderEnabled:false,generatedImage:original}],assets:[],customStylePresets:[]};
const outputSettings={mode:'compatibility'};
const scope={ownerId:'local',projectId:'media-disclosure-fixture'};
const fixture={story,original,video,wave,useTheme,mode:'video',project:null,output:null,prepare:null,export:null,unmount:null};
window.mediaDisclosureFixture=fixture;
const button='min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-fg';
function App(){
 const [mode,setMode]=useState('video'); const [state,setState]=useState(null); const [output,setOutput]=useState(null); const [error,setError]=useState(''); const [busy,setBusy]=useState(false);
 useEffect(()=>{let active=true; const controller=new AbortController(); setBusy(true); setState(null);setOutput(null);setError('');fixture.output=null;fixture.mode=mode;
  const prepare=async()=>{const source=await probeGeneratedVideo(video,controller.signal);const provenance=await bindStudioMediaOriginal(video,mode==='video'?{schemaVersion:1,origin:'ai-generated',provider:'fixture',model:'fixture-video',providerRequestId:'fixture-video-1'}:undefined,controller.signal);
   const clip={id:'video-1',name:'실제 fixture 원본.webm',caption:'',blob:video,source,edit:defaultGeneratedVideoEdit(source.durationSec),provenance};
   const audio=mode==='audio'?{...await readGeneratedVideoAudio(new File([wave],'fixture-ai-dialogue.wav',{type:'audio/wav'}),controller.signal),provenance:await bindStudioMediaOriginal(wave,{schemaVersion:1,origin:'ai-generated',provider:'fixture',model:'fixture-sine-wave',providerRequestId:'fixture-audio-1'},controller.signal)}:null;
   const project={clips:[clip],audioTracks:audio?[audio]:[],captions:[],includeAudio:!!audio,includeSourceAudio:false,sourceAudioVolumes:{},outputSettings};
   const mixed=audio?generatedVideoAudioWave(await mixGeneratedVideoAudio([audio],source.durationSec,controller.signal)):null;
   if(active){const next={project,mixed,audioProvenance:audio?[audio.provenance]:[],mode};fixture.project=project;setState(next);setBusy(false);}return project;
  }; fixture.prepare=prepare(); fixture.prepare.catch(cause=>{if(active){setError(cause.message);setBusy(false);}});return()=>{active=false;controller.abort();};
 },[mode]);
 const run=async()=>{if(!state||busy)return;setBusy(true);setError('');setOutput(null);fixture.output=null;try{const controller=new AbortController();const project=state.project;const blob=await exportGeneratedClips(project.clips,controller.signal,()=>undefined,{...project,format:'webm'});const disclosure=await createGeneratedVideoDisclosure(project,blob,controller.signal);const next={blob,format:'webm',hasAudio:project.includeAudio,captions:project.captions,disclosure};fixture.output=next;setOutput(next);}catch(cause){setError(cause.message);}finally{setBusy(false);}};
 fixture.export=run;
 return React.createElement('main',{className:'mx-auto max-w-4xl min-w-0 space-y-6 p-4 text-fg [word-break:keep-all]'},
  React.createElement('h1',{className:'text-xl font-bold'},'출처·4K 실제 컴포넌트 검증'),
  React.createElement(StoryImageExportControls,{document:story}),
  React.createElement('section',{className:'space-y-3','aria-label':'명시적 검증 입력'},React.createElement('p',null,'아래 세 입력은 공급자 호출 없는 fixture입니다. 제품의 실제 영상 해독·합성·저장 경로를 사용합니다.'),React.createElement('div',{className:'flex flex-wrap gap-2'},...['video','unknown','audio'].map(value=>React.createElement('button',{key:value,type:'button',className:button,disabled:busy,'aria-pressed':mode===value,onClick:()=>setMode(value)},value==='video'?'AI 영상 fixture':value==='audio'?'AI 음성 fixture':'출처 미확인 fixture'))),React.createElement('button',{type:'button',className:button,disabled:busy||!state,onClick:()=>void run()},'실제 WebM 합성 실행'),React.createElement('p',{'data-testid':'media-disclosure-state','data-input-mode':state?.mode??''},busy?'처리 중':state?'준비 완료':'준비 전')),
  state&&React.createElement(GeneratedVideoTimelinePreview,{clips:state.project.clips,captions:state.project.captions,audio:state.mixed,audioProvenance:state.audioProvenance,outputSettings}),
  output&&React.createElement(GeneratedVideoOutputPreview,{output}),error&&React.createElement('p',{role:'alert'},error));
}
fixture.roundTrip=async()=>{const project=fixture.project;if(!project)throw Error('준비 전');const previous=await generatedVideoProjectRepository.load(scope);const receipt=await generatedVideoProjectRepository.save(scope,project,{expectedRevision:previous?.revision??null});const loaded=await generatedVideoProjectRepository.load(scope);if(!loaded)throw Error('저장 원본 없음');return{revision:receipt.revision,clips:await Promise.all(loaded.value.clips.map(async clip=>({id:clip.id,provenance:clip.provenance,sha256:await studioMediaBlobSha256(clip.blob)}))),audio:await Promise.all(loaded.value.audioTracks.map(async track=>({id:track.id,provenance:track.provenance,sha256:await studioMediaBlobSha256(track.blob)})))};};
const root=createRoot(document.getElementById('root'));fixture.unmount=()=>root.unmount();root.render(React.createElement(App));
`;
}

export async function measureDisclosureLayout(locator) {
  return locator.evaluate(node => {
    const visible = element => { const rect = element.getBoundingClientRect(); const style = getComputedStyle(element); return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'; };
    const controls = [...node.querySelectorAll('button,input,select,a[href]')].filter(visible);
    const touchFailures = controls.flatMap(element => { const rect = element.getBoundingClientRect(); return rect.width < 44 || rect.height < 44 ? [{ text: element.textContent || element.getAttribute('aria-label') || element.tagName, width: rect.width, height: rect.height }] : []; });
    const clipped = controls.flatMap(element => { const rect = element.getBoundingClientRect(); const parent = node.getBoundingClientRect(); return rect.left < parent.left - 0.5 || rect.right > parent.right + 0.5 || element.scrollWidth > element.clientWidth + 1 ? [element.textContent || element.tagName] : []; });
    const overlaps = [];
    for (let a = 0; a < controls.length; a++) for (let b = a + 1; b < controls.length; b++) { const first = controls[a].getBoundingClientRect(); const second = controls[b].getBoundingClientRect(); if (Math.min(first.right, second.right) - Math.max(first.left, second.left) > 1 && Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 1) overlaps.push([controls[a].tagName, controls[b].tagName]); }
    const brokenImages = [...node.querySelectorAll('img')].filter(image => image.naturalWidth === 0).map(image => image.currentSrc || image.src);
    const brokenVideo = [...node.querySelectorAll('video')].filter(video => video.error || video.readyState < 2 || !video.videoWidth).map(video => ({src:video.currentSrc,readyState:video.readyState,error:video.error?.code}));
    const wordBreakFailures = [...node.querySelectorAll('p,label,h3,button')].filter(element => visible(element) && /[가-힣]/u.test(element.textContent) && getComputedStyle(element).wordBreak !== 'keep-all').map(element => element.tagName);
    return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), touchFailures, clipped, overlaps, brokenImages, brokenVideo, wordBreakFailures, controls: controls.length };
  });
}
