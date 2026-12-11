import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } from "../studio-local-database-runtime";
import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { creativeReferenceBlob } from "../generative/creative-tools/creative-input";
import { comicReference,validateComicImageSize } from "./comic-image-io";

export interface ComicResult {
  id:string;title:string;createdAt:string;dataUrl:string;width:number;height:number;
  provenance?:StudioPublishAiProvenance | undefined;
}
const NS="studio-comic-image-history";
const docsLimit=40*1024*1024;
const invalid=()=>Error("기록 형식을 확인할 수 없습니다. 원래 기록은 보존했습니다.");
export const historyScope=(actor:string|null,session:string)=>JSON.stringify([actor,session]);
function clean(r:ComicResult):ComicResult {
  if(!r||typeof r!=="object"||typeof r.id!=="string"||!r.id||r.id.length>100||
    typeof r.title!=="string"||r.title.length>200||typeof r.dataUrl!=="string"||
    typeof r.createdAt!=="string"||!Number.isFinite(Date.parse(r.createdAt)))throw invalid();
  validateComicImageSize(r.width,r.height);
  creativeReferenceBlob(comicReference(r.dataUrl));
  const p=r.provenance;
  if (p && (!["generated","edited","other","translated"].includes(p.action) ||
    [p.provider,p.model,p.createdAt].some(v=>v!==undefined && (typeof v!=="string"||v.length>240)) ||
    (p.transport!==undefined && !["server","byok"].includes(p.transport)))) throw invalid();
  return {id:r.id,title:r.title,createdAt:r.createdAt,dataUrl:r.dataUrl,width:r.width,height:r.height,
    provenance:p?{action:p.action,provider:p.provider,model:p.model,createdAt:p.createdAt,transport:p.transport}:undefined};
}
export function decodeHistory(raw:string|null):ComicResult[]{
  if(raw===null)return [];
  if(raw.length>docsLimit)throw invalid();
  const value:unknown=JSON.parse(raw);
  if(!Array.isArray(value)||value.length>8)throw invalid();
  const entries=value.map(clean);
  if(new Set(entries.map(e=>e.id)).size!==entries.length)throw invalid();
  return entries;
}
function check(current:()=>boolean) {
  if(!current()) throw Error("세션이 바뀌었습니다.");
}
export async function changeHistory(key:string,current:()=>boolean,edit?:{add:ComicResult}|{remove:string}){
  check(current);
  await resetFailedStudioLocalDatabaseOwnership();
  const db=requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
  check(current);
  const previous=await db.kvGet(NS,key);
  check(current);
  const list=decodeHistory(previous);
  if(!edit)return list;
  if("add" in edit && list.some(r=>r.id===edit.add.id)){
    if(list.find(r=>r.id===edit.add.id)?.dataUrl!==edit.add.dataUrl)throw invalid();
    return list;
  }
  const next="add" in edit ? [clean(edit.add),...list]:list.filter(r=>r.id!==edit.remove);
  if(next.length>8)throw Error("기록이 8개입니다. 보관할 결과를 내려받고 빈 자리를 만들어 주세요.");
  const raw=JSON.stringify(next);
  if(new TextEncoder().encode(raw).length>docsLimit)throw Error("그림 기록이 40 MiB를 넘습니다.");
  check(current);
  if(!await db.kvCompareAndSet(NS,key,previous,raw) || await db.kvGet(NS,key)!==raw)
    throw Error("다른 창과 저장이 겹쳤습니다. 기록을 다시 불러오세요.");
  check(current);
  return next;
}
