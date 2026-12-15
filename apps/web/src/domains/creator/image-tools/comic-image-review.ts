import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { layoutScenarioPanels, manualScenarioBubbles, scenarioPanelAspect, type ScenarioFrameRect } from "../workspace/scenario-layout";
import { COMIC_SCRIPT_PAGE_HEIGHT, COMIC_SCRIPT_PAGE_WIDTH, comicScriptFramesOverlap, isComicScriptFrame } from "../ai/studio-comic-script-source";
import type { StudioAiComicDirectorSessionDocument as Session } from "../ai/studio-ai-comic-director-session";
import { DEFAULT_STUDIO_COMIC_CREATION_SETTINGS } from "../ai/studio-comic-creation-settings";
import { reviewStudioComicPanelDraft } from "../ai/studio-comic-draft-review";
import { appendScenarioImageCandidate, scenarioImageCandidates, scenarioImageInputFingerprint,
  scenarioImageReferenceSignature, STUDIO_SCENARIO_IMAGE_MAX_RETAINED_CANDIDATES } from "../ai/studio-scenario-candidate-workflow";
import type { DirectorDraftPatch } from "../ai/studio-director-draft-sync";
import type { ComicResult } from "./comic-image-history";

export interface PagePanel {description:string;dialogue:string;frame?:ScenarioFrameRect}
export type ComicUpdate = (issued:Session,patch:DirectorDraftPatch)=>boolean;
export function checkPatch(session:Session,patch:DirectorDraftPatch) {
  if(new TextEncoder().encode(JSON.stringify({...session,...patch})).byteLength>2097152)
    throw Error("원고가 2 MiB를 넘습니다. 더 작은 적용 사본을 만들어 주세요.");
  return patch;
}

export function appendComicPage(session:Session, panels:PagePanel[]) {
  const page=1+Math.max(0,...session.scenes.map(s=>s.sourceScript?.page??0));
  if(page>9999 || panels.length>24 || !panels.length) throw Error("페이지와 컷 수를 확인하세요.");
  const settings=session.creationSettings??DEFAULT_STUDIO_COMIC_CREATION_SETTINGS;
  const occupied:ScenarioFrameRect[]=[];
  if (panels.some(p=>p.frame) && panels.some(p=>!p.frame)) throw Error("모든 컷의 위치를 지정하거나 자동 배치를 선택하세요.");
  const incoming=panels.map(({description,dialogue,frame},i)=>{
    if (!description.trim() || description.length>4000 || dialogue.length>4000) throw Error("각 컷의 장면을 입력하고 분량을 확인하세요.");
    const sourceScript = {version:1 as const,page,panel:i+1,text:description+"\n"+dialogue};
    const scene=layoutScenarioPanels(occupied,COMIC_SCRIPT_PAGE_WIDTH,COMIC_SCRIPT_PAGE_HEIGHT,[{imagePrompt:description, dialogue,comicArtStyleId:settings.artStyleId,
      summary:page+"p · "+(i+1),sourceScript}]).panels[0];
    if (frame === undefined) { occupied.push(scene.frame); return scene; }
    if (!isComicScriptFrame(frame)) throw Error("컷이 페이지를 벗어납니다.");
    const {x,y,width,height}=frame;
    if(panels.slice(0,i).some(p=>p.frame && comicScriptFramesOverlap(p.frame, frame)))
      throw Error("겹친 컷을 정리해 주세요.");
    const bubbles=manualScenarioBubbles(frame,dialogue);
    if (!bubbles) throw Error((i+1)+"컷의 대사가 너무 깁니다. 컷을 넓히거나 대사를 나눠 주세요.");
    return {...scene,sourceScript:{...sourceScript,manualFrame:{x,y,width,height}},frame,aspect:scenarioPanelAspect(width,height),
      bubbles:bubbles.map(b=>({...b,x:x+b.x,y:y+b.y}))};
  });
  return reviewStudioComicPanelDraft(session,session,{kind:"authored-script",creationSettings:settings,scenes:incoming,
    characterDescription:session.characterDescription,provenance:session.planningProvenance??null},"append");
}

export function reviewComicResult(session:Session, result:ComicResult, index:number) {
  if (session.cover || !Number.isInteger(index) || index < -1 || index>=session.scenes.length) throw Error("본편의 컷을 다시 선택하세요.");
  const base=index===-1 ? appendComicPage(session,[{description:result.title,dialogue:""}]) : {};
  const scenes=[...("scenes" in base && base.scenes ? base.scenes : session.scenes)];
  const target=index===-1?scenes.length-1:index;
  const scene=scenes[target];
  if (scenes.some(s=>scenarioImageCandidates(s).some(c=>c.id===result.id))) throw Error("이미 원고에 반영한 결과입니다.");
  if (scenarioImageCandidates(scene).length>=STUDIO_SCENARIO_IMAGE_MAX_RETAINED_CANDIDATES) throw Error("컷별 후보는 12개까지 보관합니다. 새 컷으로 추가하세요.");
  const next=appendScenarioImageCandidate(scene,{id:result.id,imageDataUrl:result.dataUrl, imageProvenance:result.provenance,
    inputFingerprint:scenarioImageInputFingerprint(scene,scenarioImageReferenceSignature(session.imageReferences?.references??[])),createdAt:result.createdAt});
  delete next.approvedImageCandidateId; delete next.qualityReport; delete next.layerManifest; delete next.approvalRevision;
  scenes[target]=next;
  return checkPatch(session,{...base,scenes,approval:null});
}

export function registerCast(session:Session,text:string) {
  const rows=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const names=new Set(session.visualBible.entries.filter(e=>e.kind==="character").map(e=>e.name.normalize("NFKC").trim()));
  if(!rows.length||rows.length>24) throw Error("한 번에 1~24명의 이름을 입력하세요.");
  const uid=()=>createSecureRandomUuid("인물 식별자를 만들 수 없습니다.");
  const entries=rows.map(row=>{
    const [first,...notes]=row.split("|");
    const name=first.normalize("NFKC").trim();
    const description=notes.join("|").trim();
    if(!name||name.length>80||description.length>500||names.has(name)) throw Error("중복된 이름이나 긴 설명을 확인하세요.");
    names.add(name);
    return {id:uid(),kind:"character" as const,name,version:"v1",referenceAssetIds:[],rightsStatus:"review_required" as const,canSendToExternalProvider:false,
      constraints:description?[{id:uid(),field:"appearance",strength:"prefer_keep" as const,description,source:"user" as const}]:[]};
  });
  return checkPatch(session,{visualBible:{...session.visualBible,entries:[...session.visualBible.entries,...entries],
    revision:session.visualBible.revision+1,updatedAt:new Date().toISOString()},approval:null});
}
