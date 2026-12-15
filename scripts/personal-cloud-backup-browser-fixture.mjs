import { cloudBackupColorBrowserModule } from './personal-cloud-backup-color-browser-fixture.mjs';

export function cloudBackupFixtureModule(png, token) {
  return `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {StudioPersonalCloudBackupPanel} from '/src/domains/creator/save-first/StudioPersonalCloudBackupPanel.tsx';
import {createStudioProjectWithInitialDocument} from '/src/domains/creator/project/project-creation.ts';
import {readStudioProjectLibrary} from '/src/domains/creator/project/project-library-store.ts';
import {readStudioProjectDocuments} from '/src/domains/creator/project/project-document-store.ts';
import {createPlotrDocumentFromTemplate,savePlotrDocument,loadPlotrDocument,stageNewPlotrDocument,plotrStorageKey} from '/src/domains/creator/planning/story-beats/story-beat-device-store.ts';
import {generatedVideoProjectRepository,createGeneratedVideoProjectRepository} from '/src/domains/creator/generative/generated-video-project-storage.ts';
import {emptyGeneratedVideoProject,generatedVideoProjectScopeKey} from '/src/domains/creator/generative/generated-video-project.ts';
import {defaultGeneratedVideoEdit} from '/src/domains/creator/generative/generated-video-edit.ts';
import {probeGeneratedVideo} from '/src/domains/creator/generative/generated-video-media.ts';
import {readGeneratedVideoAudio} from '/src/domains/creator/generative/generated-video-audio.ts';
import {acquireStudioLocalDatabase,probeStudioLocalDatabaseRuntime} from '/src/domains/creator/workspace/local-database-runtime.ts';
import {acquireProductStudioAssetCasStore} from '/src/domains/creator/assets/asset-library-sqlite-opfs-repository.ts';
import {acquireStudioAutosaveSqliteStore} from '/src/domains/creator/storage/autosave-sqlite-store.ts';
import {studioAutosaveKey} from '/src/domains/creator/studio-autosave.ts';
import {collectStudioProjectWorkspaceSnapshots} from '/src/domains/creator/save-first/studio-project-workspace-snapshots.ts';
import {restoreStudioProductionBackup} from '/src/domains/creator/save-first/studio-production-backup-device.ts';
import {persistSession,getAuthUserId} from '/src/domains/auth/public/session/auth-session-state.ts';
import {useTheme} from '/src/shared/lib/theme.ts';
import '/src/app/styles/globals.css';
import '/src/app/styles/design-themes.css';
import '/src/app/styles/unified-theme-contract.css';
const token=${JSON.stringify(token)};const png=${JSON.stringify(png)};
const runtime=await probeStudioLocalDatabaseRuntime();if(!runtime.wasm||!runtime.opfs)throw new Error('실제 SQLite·OPFS를 사용할 수 없어요: '+runtime.reason);
const mode=new URL(location.href).searchParams.get('mode')??'source';const sourceKey='personal-cloud-browser-source';
const digest=async(bytes)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(value=>value.toString(16).padStart(2,'0')).join('');
${cloudBackupColorBrowserModule}
let creation=JSON.parse(localStorage.getItem(sourceKey)??'null');
if(mode==='source'&&!creation){
 creation=createStudioProjectWithInitialDocument(localStorage,{title:'구름 보관함의 실제 콘티와 대사 😀 원본',kind:'webtoon',document:{width:640,height:960}});
 const projectId=creation.project.id;const base=createPlotrDocumentFromTemplate(projectId,'rofan');const cut=base.cuts[0];const asset=base.assets[0];if(!cut||!asset)throw new Error('콘티 fixture가 없어요.');
 const image={dataUrl:png.dataUrl,width:160,height:96,model:'fixture-no-provider',prompt:'사용자 원본 프롬프트와 긴 작품 설명을 보존합니다. '.repeat(18),createdAtIso:'2026-12-09T00:00:00.000Z',inputFingerprint:'cloud-browser-original'};
 await savePlotrDocument({...base,title:creation.project.title,cuts:[{...cut,generatedImage:image,sourceImages:[image]},...base.cuts.slice(1)],assets:[{...asset,generatedImage:image,referenceImageDataUrl:png.dataUrl,originalVisualSnapshot:{visualNote:asset.visualNote,costumeOrMaterial:asset.costumeOrMaterial,savedAtIso:image.createdAtIso,referenceImageDataUrl:png.dataUrl}},...base.assets.slice(1)],artStyle:{...base.artStyle,referenceImages:[png.dataUrl]}});
 const video=await(await fetch('/__personal-cloud-fixtures/video.webm')).blob();const source=await probeGeneratedVideo(video);const edit=defaultGeneratedVideoEdit(source.durationSec);
 const audioBlob=await(await fetch('/__personal-cloud-fixtures/dialogue.wav')).blob();const audio=await readGeneratedVideoAudio(new File([audioBlob],'대사 원본.wav',{type:'audio/wav'}));
 const sourceSha256=await digest(await video.arrayBuffer());const provenance={schemaVersion:1,origin:'ai-generated',provider:'explicit-browser-fixture',model:'not-a-live-model',generatedAtIso:'2026-12-09T00:00:00.000Z',providerRequestId:'fixture-video-receipt',inputFingerprint:png.sha256,sourceSha256};
 await generatedVideoProjectRepository.save({ownerId:'local',projectId},{...emptyGeneratedVideoProject(),clips:[{id:'clip-a',name:'보존할 원본.webm',blob:video,caption:'첫 자막',source,provenance,edit:{...edit,endSec:1}},{id:'clip-b',name:'같은 원본의 나머지.webm',blob:video,caption:'뒤집힌 자막',source,provenance:{schemaVersion:1,origin:'unknown',sourceSha256},edit:{...edit,startSec:1,reverse:true,speed:.5,transitionIn:'crossfade',transitionSec:.2}}],audioTracks:[{...audio,id:'dialogue',provenance:{...provenance,providerRequestId:'fixture-audio-receipt',sourceSha256:await digest(await audio.blob.arrayBuffer())},timelineStartSec:.2,sourceStartSec:.1,sourceEndSec:.9,volume:.6}],captions:[{id:'caption',startSec:0,endSec:1,text:'전체 자막 원문'}],includeAudio:true,includeSourceAudio:false,sourceAudioVolumes:{'clip-a':0,'clip-b':1.5},outputSettings:{mode:'preset',aspectRatio:'9:16',resolution:'1080p'}},{expectedRevision:null});
 await prepareCompletedColorFixture(projectId,png);
 const autosave=await acquireStudioAutosaveSqliteStore();await autosave.write(studioAutosaveKey({userId:null,workId:creation.document.id}),{version:2,savedAt:'2026-12-09T00:00:00.000Z',currentPageId:'page-one',pagesList:[{id:'page-one',canvasH:960,elements:[{id:'original-ink',type:'draw',points:[1,2,3,4]}]}]});
 localStorage.setItem(sourceKey,JSON.stringify(creation));
}
let failRestoreWrite=false;const stagedIds=[];
const restoreVideo=createGeneratedVideoProjectRepository({acquireMetadata:async()=>{const kv=(await acquireStudioLocalDatabase()).asAsyncKeyValueStore('studio-generated-video-projects');return{...kv,set:async(key,value)=>{if(failRestoreWrite&&key.startsWith('revision:')){failRestoreWrite=false;throw new DOMException('명시적 fixture SQLite 저장 용량 오류','QuotaExceededError');}return kv.set(key,value);}};}});
const fixture={runtime,useTheme,mode,creation,projects:()=>readStudioProjectLibrary(localStorage).projects,
 changeAuth:(id)=>{persistSession(id?{token:null,user:{id,name:'명시적 fixture 계정',email:'fixture@example.test'}}:null);return getAuthUserId();},
 failNextRestoreWrite:()=>{failRestoreWrite=true;},
 failNextColorRestoreWrite:()=>{failColorRestoreWrite=true;},
 async staged(){const db=await acquireStudioLocalDatabase();const story=db.asAsyncKeyValueStore('studio-plotr-workbenches');const video=db.asAsyncKeyValueStore('studio-generated-video-projects');const color=db.asAsyncKeyValueStore('studio-story-color-jobs-v1');return Promise.all(stagedIds.map(async projectId=>({projectId,story:await story.get(plotrStorageKey(projectId)),fallback:sessionStorage.getItem(plotrStorageKey(projectId)),video:await video.get('current:'+generatedVideoProjectScopeKey({ownerId:'local',projectId})),color:await color.get(storyColorScopeKey({ownerId:null,projectId}))})));},
 async read(projectId){
  const story=await loadPlotrDocument(projectId);const video=await generatedVideoProjectRepository.load({ownerId:'local',projectId});
  if(!video)throw new Error('실제 저장한 영상 프로젝트가 없어요.');
  const clips=await Promise.all(video.value.clips.map(async({blob,...item})=>({...item,bytes:blob.size,sha256:await digest(await blob.arrayBuffer())})));
  const audioTracks=await Promise.all(video.value.audioTracks.map(async({blob,channels,...item})=>({...item,bytes:blob.size,sha256:await digest(await blob.arrayBuffer()),channelFrames:channels.map(channel=>channel.length)})));
  const color=await readCompletedColorFixture(projectId);
  const documents=readStudioProjectDocuments(localStorage,projectId).documents;
  const snapshots=await collectStudioProjectWorkspaceSnapshots({storage:localStorage,projectId,documents,authUserId:null,allowGuestFallback:false,requireReadableSource:true});
  const workspace=snapshots.map(({payload})=>payload);const value={...video.value,clips,audioTracks};const normalizedStory=story?{...story,projectId:'normalized-id'}:null;
  const key=generatedVideoProjectScopeKey({ownerId:'local',projectId});const db=await acquireStudioLocalDatabase();const kv=db.asAsyncKeyValueStore('studio-generated-video-projects');
  const pointer=JSON.parse(await kv.get('current:'+key));const raw=await kv.get('revision:'+key+':'+pointer.revision);const record=JSON.parse(raw);
  const cas=await acquireProductStudioAssetCasStore();const refs=await cas.ownerRefs('studio-generated-video-projects:'+key);
  const originals=[];for(const hash of new Set([...record.clips,...record.audioTracks].map(item=>item.asset.hash))){const bytes=await cas.get(hash,{verify:true});if(!bytes)throw new Error('CAS 원본 누락');originals.push({hash,bytes:bytes.length,actualHash:'sha256:'+await digest(bytes)});}
  return{projectId,content:{story:normalizedStory,video:value,workspace,completedColor:color.content},color,digest:await digest(new TextEncoder().encode(JSON.stringify({story:normalizedStory,video:value,workspace,completedColor:color.content}))),revision:video.revision,casRefs:refs,originals,rawContainsToken:raw.includes(token)};
 }
};window.cloudBackupFixture=fixture;
const dependencies={listConnections:async()=>['google-drive','dropbox','onedrive'].map(provider=>({provider,label:provider,configured:true,connected:true,reason:null,accountLabel:'fixture@example.test',scope:[],accessTokenExpiresAt:'2099-01-01T00:00:00.000Z',updatedAt:null,lastUsedAt:null})),getCredential:async()=>({accessToken:token,tokenType:'Bearer',expiresAt:'2099-01-01T00:00:00.000Z',scope:[],accountLabel:'fixture@example.test'}),connect:async()=>{throw new Error('실제 OAuth 연결을 호출하지 않아요.');},restore:(decoded,options)=>restoreStudioProductionBackup(decoded,options,{video:restoreVideo,stageColor:restoreColorArchive.stageCompletedStoryColorArchive,stageStory:async(...args)=>{const result=await stageNewPlotrDocument(...args);stagedIds.push(result.document.projectId);return result;}})};
createRoot(document.getElementById('root')).render(React.createElement(BrowserRouter,null,React.createElement('main',{className:'mx-auto min-w-0 max-w-4xl p-4 [word-break:keep-all]'},React.createElement('h1',{className:'mb-4 text-xl font-bold'},'개인 클라우드 실제 저장소 검증'),React.createElement(StudioPersonalCloudBackupPanel,{projects:fixture.projects(),dependencies}))));
`;
}

export async function measureCloudBackupLayout(page, panel, theme, directory, AxeBuilder, measurePixelContrast) {
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))); });
  const layout = await panel.evaluate(node => {
    const visible = element => element.checkVisibility({ contentVisibilityAuto: true }) && element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0;
    const controls = [...node.querySelectorAll('button,input,textarea,select,a[href]')].filter(visible);
    const describe = element => ({ tag: element.tagName, name: (element.getAttribute('aria-label') || element.textContent || element.id).trim().slice(0,180) });
    const frame = node.getBoundingClientRect();
    const touchFailures = controls.flatMap(element => { const box = element.getBoundingClientRect(); return box.width < 43.99 || box.height < 43.99 ? [{ ...describe(element), width: box.width, height: box.height }] : []; });
    const clipped = controls.flatMap(element => { const box = element.getBoundingClientRect(); return box.left < frame.left-.5 || box.right > frame.right+.5 || !element.matches('input,textarea,select') && element.scrollWidth > element.clientWidth+1 ? [describe(element)] : []; });
    const overlaps = [];
    for (let a=0;a<controls.length;a++) for (let b=a+1;b<controls.length;b++) {
      if (controls[a].contains(controls[b]) || controls[b].contains(controls[a])) continue;
      const x=controls[a].getBoundingClientRect(),y=controls[b].getBoundingClientRect();
      if (Math.min(x.right,y.right)-Math.max(x.left,y.left)>1 && Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>1) overlaps.push([describe(controls[a]),describe(controls[b])]);
    }
    return { width:innerWidth,height:innerHeight,theme:document.documentElement.dataset.designTheme,controls:controls.length,overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),touchFailures,clipped,overlaps,
      brokenImages:[...document.images].filter(image=>!image.complete||!image.naturalWidth).map(image=>({alt:image.alt,source:image.src.slice(0,40)})),
      wordBreakFailures:[...node.querySelectorAll('p,label,h2,h3,button')].filter(element=>visible(element)&&/[가-힣]/u.test(element.textContent)&&getComputedStyle(element).wordBreak!=='keep-all').map(describe) };
  });
  const axe=await new AxeBuilder({page}).include('[data-testid="personal-cloud-backup-panel"]').withRules(['color-contrast','label','button-name','link-name']).analyze();
  const unresolved=axe.incomplete.flatMap(entry=>entry.nodes.map(node=>({rule:entry.id,target:node.target,summary:node.failureSummary})));
  const pixelChecks=await measurePixelContrast(page,unresolved.filter(entry=>entry.rule==='color-contrast').flatMap(entry=>entry.target).filter(selector=>typeof selector==='string'));
  const screenshots=[];
  for (const [name,anchor] of [['top',panel.getByRole('heading',{level:2})],['inspection',page.getByTestId('personal-cloud-backup-inspection')],['restored',panel.getByRole('link',{name:'복원한 영상 편집 열기',exact:true})]]) {
    await anchor.scrollIntoViewIfNeeded();const file=directory+'/'+name+'.png';await page.screenshot({path:file,animations:'disabled'});screenshots.push(file);
  }
  return {...layout,axeViolations:axe.violations,unresolved,pixelChecks,screenshots,passed:layout.theme===theme&&!layout.overflow&&!layout.touchFailures.length&&!layout.clipped.length&&!layout.overlaps.length&&!layout.brokenImages.length&&!layout.wordBreakFailures.length&&!axe.violations.length&&unresolved.every(entry=>entry.rule==='color-contrast')&&pixelChecks.every(entry=>entry.passed)};
}
