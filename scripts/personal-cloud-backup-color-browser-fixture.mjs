/** 로컬 채색 Worker·AI 응답 fixture의 실제 합성·SQLite/CAS 보관을 백업 시험에 덧붙인다. */
export const cloudBackupColorBrowserModule = `
import {STORY_COLOR_LABELS,DEFAULT_STORY_COLOR_SETTINGS} from '/src/domains/creator/planning/story-beats/story-color-model.ts';
import {DEFAULT_CHARACTER_PALETTES} from '/src/domains/creator/fill/studio-underpainting-three-layer-engine.ts';
import {runStoryColorTask} from '/src/domains/creator/planning/story-beats/story-color-worker-client.ts';
import {readStoryColorSource} from '/src/domains/creator/planning/story-beats/story-color-source.ts';
import {storyColorAiArtifact} from '/src/domains/creator/planning/story-beats/story-color-ai.ts';
import {storyColorStorage,createStoryColorStorage,storyColorScopeKey} from '/src/domains/creator/planning/story-beats/story-color-storage.ts';
import {exportCompletedStoryColorArchive,createStoryColorArchiveService} from '/src/domains/creator/planning/story-beats/story-color-archive.ts';
const colorDate='2026-12-09T00:00:00.000Z';
const colorScope=projectId=>({ownerId:null,projectId});
async function prepareCompletedColorFixture(projectId,png){
 const canvas=new OffscreenCanvas(160,96);const ctx=canvas.getContext('2d');if(!ctx)throw new Error('실제 채색 fixture 캔버스가 없어요.');
 ctx.fillStyle='#ffffff';ctx.fillRect(0,0,160,96);ctx.strokeStyle='#0c0c0c';ctx.lineWidth=2;ctx.strokeRect(3,3,154,90);ctx.beginPath();ctx.moveTo(80,3);ctx.lineTo(80,93);ctx.stroke();
 const lineart=await canvas.convertToBlob({type:'image/png'});canvas.width=0;canvas.height=0;
 const source={...await readStoryColorSource(lineart,'복원할 실제 선화.png'),origin:{kind:'clipboard',capturedAtIso:colorDate}};
 const encoded=png.dataUrl.slice(png.dataUrl.indexOf(',')+1);const bytes=Uint8Array.from(atob(encoded),value=>value.charCodeAt(0));
 const reference=await readStoryColorSource(new Blob([bytes],{type:'image/png'}),'공유된 A 실제 참조.png');
 const palettes=STORY_COLOR_LABELS.map(label=>({...DEFAULT_CHARACTER_PALETTES[label],...(label==='A'?{reference}:{})}));
 const snapshot={id:crypto.randomUUID(),scope:colorScope(projectId),createdAtIso:colorDate,source,marks:[{label:'A',x:.25,y:.5},{label:'B',x:.75,y:.5}],palettes,settings:{...DEFAULT_STORY_COLOR_SETTINGS}};
 const local=await runStoryColorTask({type:'local',snapshot,retainedBytes:0});
 if(local.type!=='result'||!local.result.statistics?.painted)throw new Error('실제 로컬 Worker의 채색 결과가 없어요.');
 const baseJob={snapshot,phase:'complete',error:null,request:null,remoteJobId:null,artifact:null,result:local.result,revision:0,persisted:false};
 await storyColorStorage.save(snapshot.scope,baseJob,null);
 // 외부 추론은 호출하지 않는다. 명시적 AI 응답 원본을 실제 검증·합성 Worker로 처리한다.
 const firstAiReference={...reference,id:crypto.randomUUID(),name:'명시적 AI 완료 원본 fixture.png',provenance:{schemaVersion:1,origin:'ai-generated',provider:'explicit-browser-fixture',model:'not-a-live-model',sourceSha256:reference.sha256}};
 const aiSnapshot={...snapshot,id:crypto.randomUUID(),settings:{...snapshot.settings,mode:'ai',carryFirstAi:true},firstAiReference};
 const prepared={body:{requestId:aiSnapshot.id,projectId,targetStages:['coloring'],regionMask:{kind:'rect',x:0,y:0,width:160,height:96},characterId:null,sceneInstruction:'명시적 채색 응답 fixture, 네트워크 추론 없음',backgroundReferenceRef:null},sourceRect:{x:0,y:0,width:160,height:96},referenceWidth:160,referenceHeight:96};
 const receipt={jobId:'ls_'+('a'.repeat(64)),requestId:aiSnapshot.id,status:'complete',assets:[{id:'cloud-fixture-ai-color',stage:'coloring',base64:encoded,contentType:'image/png',width:160,height:96,provider:'explicit-browser-fixture',model:'not-a-live-model'}],failures:[],commercialRights:{status:'unknown',planAtGeneration:'free',commercialUseAllowed:null,retroactiveUpgradeAllowed:false,rightsNoticeKo:'실제 공급자 호출 없는 명시적 검증 응답입니다.'},settlement:{billingMode:'free-pool',quotedCredits:0,reservedCredits:0,committedCredits:0,releasedCredits:0,deliveredSheets:1},quality:{requested:'standard',applied:'provider-default',selectable:false}};
 const artifact=await storyColorAiArtifact(receipt,prepared,new AbortController().signal);
 const ai=await runStoryColorTask({type:'ai-result',snapshot:aiSnapshot,artifact,prepared,retainedBytes:local.result.bytes});
 if(ai.type!=='result'||ai.result.provenance.origin!=='ai-generated'||ai.result.layers[0]?.role!=='disclosure')throw new Error('실제 AI 응답 합성·출처 표기 결과가 없어요.');
 await storyColorStorage.save(snapshot.scope,{...baseJob,snapshot:aiSnapshot,artifact,result:ai.result,detachedComplete:true,archivedReferenceTransform:{sourceRect:prepared.sourceRect,referenceWidth:160,referenceHeight:96}},null);
 await storyColorStorage.save(snapshot.scope,{...baseJob,snapshot:{...snapshot,id:crypto.randomUUID()},phase:'prepared',result:null},null);
}
async function readCompletedColorFixture(projectId){
 const scope=colorScope(projectId);const jobs=await storyColorStorage.load(scope);const archive=await exportCompletedStoryColorArchive(scope);
 const cas=await acquireProductStudioAssetCasStore();const owner='studio-story-color-jobs-v1:'+storyColorScopeKey(scope);const refs=await cas.ownerRefs(owner);
 const assets=[];
 for(const asset of archive.assets){const stored=await cas.get(asset.hash,{verify:true});if(!stored)throw new Error('완료 채색 CAS 실제 파일 누락');assets.push({hash:asset.hash,bytes:asset.bytes,mime:asset.mime,actualHash:'sha256:'+await digest(stored),owned:refs.includes(asset.hash)});}
 const content={records:archive.manifest.records.map(({id,...record})=>record),assets:assets.map(({owned,...asset})=>asset)};
 return{content,refs,assets,jobs:jobs.map(job=>({id:job.snapshot.id,phase:job.phase,persisted:job.persisted,detachedComplete:job.detachedComplete??false,request:job.request!==null,remoteJobId:job.remoteJobId,firstAiJobId:job.snapshot.firstAiJobId??null})),archiveIds:archive.manifest.records.map(record=>record.id),contentKey:archive.contentKey};
}
let failColorRestoreWrite=false;
const restoreColorStorage=createStoryColorStorage({metadata:async()=>{const kv=(await acquireStudioLocalDatabase()).asAsyncKeyValueStore('studio-story-color-jobs-v1');return{...kv,set:async(key,value)=>{if(failColorRestoreWrite){failColorRestoreWrite=false;throw new DOMException('명시적 fixture 채색 SQLite 저장 용량 오류','QuotaExceededError');}return kv.set(key,value);}};}});
const restoreColorArchive=createStoryColorArchiveService({storage:restoreColorStorage});
`;
