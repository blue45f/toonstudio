import { Suspense, useEffect, useRef, useState } from "react";
import { useApp } from "@/shared/lib/store";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import type { StudioAiComicDirectorSessionDocument as Session } from "../ai/studio-ai-comic-director-session";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { StudioAiConnectionBadge } from "../ai/StudioAiConnectionBadge";
import { useStudioPersonalImageRoute } from "../ai/studio-ai-personal-image-route";
import type { StudioAiResolvedImageReference } from "../ai/studio-ai-reference-images";
import { choices, roles, runComicImage, sizes } from "./comic-image-task";
import { applicationCopy, checkedComicImage, readComicImage } from "./comic-image-io";
import type { ComicImageRecovery, ComicImageReview } from "../ai/use-director-pending-image";
import { COMIC_HISTORY_LIMIT, changeHistory, comicHistoryBackup, readComicHistoryBackup, historyScope, type ComicResult } from "./comic-image-history";
import { appendComicPage, registerCast, reviewComicResult, type ComicUpdate } from "./comic-image-review";
import { comicTools, groups, type ComicTool } from "./comic-tool-catalog";

const CloudHistory=lazyRetry(()=>import("./ComicHistoryCloud"),"ComicHistoryCloud");
const Guide=lazyRetry(()=>import("./paper/ComicGuideEditor"),"ComicGuideEditor");
const LocationPicker=lazyRetry(()=>import("./paper/ComicLocationPicker"),"ComicLocationPicker");
const Panorama=lazyRetry(()=>import("./paper/PanoramaView"),"PanoramaView");
const Paint=lazyRetry(()=>import("./paint/ComicPaintEditor"),"ComicPaintEditor");
const Media=lazyRetry(()=>import("./ComicMedia"),"ComicMedia");
const Writing=lazyRetry(()=>import("../story-tools/StudioStoryToolsPanel").then(m=>({default:m.StudioStoryToolsPanel})),"StudioStoryToolsPanel");
const button="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent aria-pressed:border-accent aria-pressed:bg-accent-soft disabled:opacity-50";
const field="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg";
const primary=button+" bg-accent text-on-accent hover:opacity-90";
const grid="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2";
type Props={recovery?:ComicImageRecovery | undefined;session:Session; disabled:boolean; onUpdate:ComicUpdate;onStory:(issued:Session,text:string)=>boolean};
const uid=()=>createSecureRandomUuid("결과 식별자를 만들 수 없습니다.");
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);
type ImageData = Pick<ComicResult,"dataUrl"|"width"|"height"|"provenance">;
export default function StudioComicImageTools({session,disabled,onUpdate,onStory,recovery}:Props) {
  const bt=useBilingual("StudioComicImageTools");
  const [auth]=useState(captureStudioComicAuthScope);
  const sameAccount=useApp(state=>state.userId===auth.userId && state.authGeneration===auth.authGeneration && state.sessionToken===auth.sessionToken);
  const current=()=>studioComicAuthScopeIsCurrent(auth);
  const key=historyScope(auth.userId,session.id);
  const configured=useStudioPersonalImageRoute();
  const [tool,selectTool]=useState<ComicTool>(comicTools.find(t=>t.id==="quick-comic-generator")??comicTools[0]);
  const [category,setCategory]=useState("panel");
  const [search,setSearch]=useState("");
  const [source,setSource]=useState<ComicResult|null>(null);
  const [refs,setRefs]=useState<StudioAiResolvedImageReference[]>([]);
  const [guide,setGuide]=useState<string>();
  const [option,setOption]=useState("");
  const [size,setSize]=useState(sizes[0]);
  const [style,setStyle]=useState("");
  const [prompt,setPrompt]=useState("");
  const [cast,setCast]=useState("");
  const [toneAI,setToneAI]=useState(false);
  const [density,setDensity]=useState(40);
  const [rotation,setRotation]=useState(0);
  const [tilt,setTilt]=useState(0);
  const [zoom,setZoom]=useState(1);
  const [original,setOriginal]=useState("Auto");
  const [target,setTarget]=useState("한국어");
  const [cloudOpen,setCloudOpen]=useState(false);
  const [history,setHistory]=useState<ComicResult[]>([]);
  const [savedResult,setResult]=useState<ComicImageReview|null>(null);
  const [localPending,setLocalPending]=useState<ComicImageReview|null>(null);
  const pending=recovery ? recovery.pending : localPending;
  const preserve=recovery?.preserve ?? setLocalPending;
  const unsaved=Boolean(pending);
  const result=pending ?? savedResult;
  const full=history.length>=COMIC_HISTORY_LIMIT;
  const [scene,setScene]=useState(0);
  const [edge,setEdge]=useState(1024);
  const [quality,setQuality]=useState(80);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const request=useRef<AbortController|null>(null);
  const alive=useRef(false);
  const generation=useRef(0);
  const {id,engine}=tool;
  const paint=engine==="collage"||engine==="lettering"||(engine==="tone"&&!toneAI);
  const media=engine==="inpaint"||engine==="layers"||engine==="video";
  const guided=engine==="pose"||engine==="page";
  const ai=engine!=="writing"&&!media&&!paint;
  const needsSource=engine==="pose"||engine==="edit"||engine==="tone"||engine==="lettering";
  const lock=disabled||busy;
  const title=bt(tool.ko,tool.en);
  const item=result?.item;
  const options=choices(id);
  const visible=comicTools.filter(t=>search.trim() ? [t.id,t.ko,t.en].join(" ").toLowerCase().includes(search.trim().toLowerCase()) : t.group===category);
  useEffect(()=>{
    alive.current=true;
    const seq=++generation.current;
    const active=()=>alive.current && seq===generation.current && studioComicAuthScopeIsCurrent(auth);
    void changeHistory(key,active).then(list=>{if(active())setHistory(list);}).catch(()=>{if(active())setError(bt("기록을 읽지 못했습니다. 결과는 직접 저장할 수 있습니다.","History unavailable. You can still download results."));});
    return ()=>{alive.current=false;request.current?.abort();};
  },[key,auth,bt]);
  useEffect(()=>{
    if (!unsaved || recovery)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[unsaved,recovery]);
  function select(next:ComicTool){
    if (lock||tool===next)return;
    selectTool(next);setRefs([]);setGuide(undefined);setOption(choices(next.id)[0]??"");setToneAI(false);setPrompt("");setNotice("");setError("");
  }
  async function execute(work:(signal:AbortSignal)=>Promise<void>){
    if(disabled || request.current || !current() || !alive.current)return;
    const controller=new AbortController();
    request.current=controller;
    const stop=abortOnStudioComicAuthScopeChange(auth,controller);
    setBusy(true);setError("");setNotice("");
    try {await work(controller.signal);}
    catch(e){if(alive.current&&current())setError(controller.signal.aborted?bt("작업을 취소했습니다.","Cancelled."):errorText(e));}
    finally {stop();request.current=null;if(alive.current)setBusy(false);}
  }
  async function save(review:ComicImageReview){
    ++generation.current;
    const list=await changeHistory(key,()=>alive.current&&current(),{add:review.item});
    if(alive.current&&current()){setHistory(list);setResult(review);preserve(null);}
  }
  function create(work:(signal:AbortSignal)=>Promise<ImageData>,label=title){
    if(unsaved)return;
    void execute(async signal=>{
      const data=await work(signal);
      signal.throwIfAborted();
      if(!current()||!alive.current)return;
      const entry={...data,title:label,id:uid(),createdAt:new Date().toISOString()};
      const review={item:entry,issued:session};
      preserve(review);
      await save(review);
    });
  }
  function apply(issued:Session,prepare:()=>Parameters<ComicUpdate>[1]){
    setError("");setNotice("");
    try{
      if(lock||issued!==session||!current()||!onUpdate(issued,prepare())) throw Error(bt("원고가 바뀌었습니다. 현재 컷을 확인한 뒤 다시 검토하세요.","Draft changed. Review the current panel again."));
      setNotice(bt("원고에 반영했습니다. 저장 상태를 확인하세요.","Applied. Check the save status."));
    }catch(e){setError(errorText(e));}
  }
  function upload(file:File|undefined,role?:typeof roles[number]){
    if(!file)return;
    void execute(async signal=>{
      const dataUrl=await readComicImage(file,signal);
      if(role){
        setRefs(old=>[...old.filter(r=>r.role!==role),{referenceId:uid(),role,dataUrl}]);
      } else {
        const image=await checkedComicImage(dataUrl,signal);
        const match=history.find(r=>r.dataUrl===dataUrl)??session.scenes.find(s=>s.imageDataUrl===dataUrl);
        const provenance=match&&("imageDataUrl" in match?match.imageProvenance:"provenance" in match?match.provenance:undefined);
        setSource({...image,provenance,id:uid(),title:file.name,createdAt:new Date().toISOString()});
      }
    });
  }
  async function mergeBackup(images:ComicResult[], signal:AbortSignal) {
    const active = () => alive.current && current() && !signal.aborted;
    if (!active() || !window.confirm(bt(
      `이미지 ${images.length}개를 이 원고의 기록에 합칠까요? 기존 기록과 같은 항목은 건너뜁니다.`,
      `Merge ${images.length} images into this draft's history? Identical entries will be skipped.`,
    ))) return;
    ++generation.current;
    const list = await changeHistory(key, active, { restore: images });
    if (active()) {
      setHistory(list);
      setNotice(bt("백업을 확인하고 이 기기의 기록에 합쳤습니다.", "Backup verified and merged into this device’s history."));
    }
  }
  function restoreBackup(file: File | undefined) {
    if (file) void execute(async signal => mergeBackup(await readComicHistoryBackup(file, signal), signal));
  }
  function exportBackup() {
    void execute(async signal => {
      const { downloadBlob } = await import("../export/studio-export");
      signal.throwIfAborted();
      if (alive.current && current()) downloadBlob(comicHistoryBackup(history), "comic-images.json");
    });
  }
  const sceneItem=session.scenes[scene];
  const input={toolId:id,source:source?.dataUrl??"",guide,prompt,style,size,option,density,rotation,tilt,zoom,sourceLanguage:original,targetLanguage:target,references:refs};
  const slider=(ko:string,en:string,value:number,set:(v:number)=>void,min:number,max:number,step=1)=>
    <label>{bt(ko,en)} · {value}<input type="range" className="block min-h-11 w-full" value={value} min={min} max={max} step={step} onChange={e=>set(Number(e.target.value))}/></label>;

  if(!sameAccount) return <p role="alert">{bt("계정이 바뀌었습니다. 새 계정에서 원고를 다시 여세요.","Account changed. Reopen the draft in your current account.")}</p>;
  return <section className="grid min-w-0 grid-cols-1 gap-4 rounded-2xl bg-panel text-sm text-fg [overflow-wrap:anywhere] [word-break:keep-all]" aria-label={bt("만화 도구 모음","Comic tools")}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-bold">{bt("만화 제작","Comic production")} · {comicTools.length}</h3>
      <input className={field+" sm:max-w-60"} aria-label={bt("도구 검색","Search tools")} placeholder={bt("도구 검색","Search tools")} value={search} onChange={e=>setSearch(e.target.value)}/></div>
    <div className="flex flex-wrap gap-1">{groups.map(([value,ko,en])=><button key={value} type="button" className={button}
      aria-pressed={!search&&category===value} onClick={()=>{setCategory(value);setSearch("");}}>{bt(ko,en)}</button>)}</div>
    <div className="grid max-h-[196px] min-w-0 grid-cols-2 gap-1 overflow-y-auto p-1 sm:grid-cols-3">{visible.map(t=>
      <button key={t.id} type="button" className={button} disabled={lock} aria-pressed={id===t.id} onClick={()=>select(t)}>{bt(t.ko,t.en)}</button>)}
      {!visible.length&&<p role="status">{bt("검색 결과가 없습니다.","No matches.")}</p>}</div>
    <header className="flex flex-wrap items-center gap-2"><strong className="text-base">{title}</strong>
      {paint||guided?<StudioAiConnectionBadge kind="local"/>:null}{ai&&<StudioAiConnectionBadge configured={configured}/>}</header>
    {full&&<p role="status" className="rounded-xl border border-line p-3">
      {bt("기록 8칸을 모두 사용했습니다. 아래에서 보관할 이미지를 내려받고 기록을 한 개 삭제하면 다시 저장할 수 있습니다.",
        "All 8 slots are in use. Download the images you want to keep and remove a history item to save again.")}
    </p>}
    <Suspense fallback={<p role="status">{bt("도구 여는 중…","Opening…")}</p>}>
    {engine==="writing"?<>
      <Writing key={id} session={session} disabled={lock} onApply={onStory} initialPresetId={tool.instruction}/>
      {id==="character-cast-from-sentence"&&<div className="grid gap-2">
        <label>{bt("추출 결과를 확인하고 한 줄에 한 명씩 이름 | 외형을 입력하세요.","Review the cast and enter one name | appearance per line.")}
          <textarea className={field} rows={3} value={cast} onChange={e=>setCast(e.target.value)}/></label>
        <button className={button} type="button" disabled={lock||!cast.trim()} onClick={()=>apply(session,()=>registerCast(session,cast))}>{bt("인물 기준에 추가","Add to cast")}</button>
      </div>}
    </>:<>
      {engine==="tone"&&<button className={button} type="button" aria-pressed={toneAI} disabled={lock} onClick={()=>setToneAI(!toneAI)}>{toneAI?bt("수동 마스크로 전환","Switch to mask"):bt("AI 자동 배치로 전환","Switch to AI")}</button>}
      {session.scenes.length>0&&<label>{bt("작업할 컷","Panel")}<select className={field} value={scene} disabled={lock} onChange={e=>setScene(Number(e.target.value))}>
        {session.scenes.map((s,i)=><option key={i} value={i}>{i+1} · {s.summary}</option>)}</select></label>}
      {(needsSource||media||paint)&&<div className="grid min-w-0 gap-2 rounded-xl border border-line bg-card p-3">
        <label>{bt("원본 이미지","Source image")}<input className={field+" max-w-full px-1"} type="file" accept="image/png,image/jpeg,image/webp" disabled={lock} onChange={e=>{upload(e.currentTarget.files?.[0]);e.currentTarget.value="";}}/></label>
        {sceneItem?.imageDataUrl&&<button type="button" disabled={lock} className={button} onClick={()=>void execute(async signal=>{
          const data=await checkedComicImage(sceneItem.imageDataUrl??"",signal);
          setSource({...data,id:uid(),title:sceneItem.summary,createdAt:new Date().toISOString(),provenance:sceneItem.imageProvenance});
        })}>{bt("선택한 컷을 원본으로","Use selected panel")}</button>}
        {source&&<div className="flex flex-wrap items-center gap-2"><img src={source.dataUrl} alt={bt("원본","Original")} className="h-16 w-16 rounded-lg object-contain"/>
          {source.width} × {source.height}<button type="button" className={button} disabled={lock} onClick={()=>setSource(null)}>{bt("원본 해제","Clear source")}</button></div>}
      </div>}
      {id==="street-view-comic"&&<LocationPicker disabled={lock||unsaved} onSelect={file=>upload(file)}/>}
      {id==="street-view-comic"&&source&&<Panorama key={source.id} source={source.dataUrl} disabled={lock||unsaved}
        onCapture={url=>create(async signal=>({...await checkedComicImage(url,signal),provenance:source.provenance}),bt("파노라마 구도","Panorama crop"))}/>}
      {media&&(engine==="layers"||engine==="video"||engine==="inpaint")&&<Media key={id+source?.id} mode={engine} source={source} ownerId={auth.userId??"local"} projectId={session.id}
        disabled={lock||unsaved} onImage={blob=>create(async signal=>({...await checkedComicImage(await readComicImage(new File([blob],"result",{type:blob.type}),signal),signal),
          provenance:{provider:"fal.ai",action:"edited",transport:"byok",createdAt:new Date().toISOString()}}),bt("미디어 결과","Media result"))}/>}
      {paint&&(engine==="collage"||engine==="tone"||engine==="lettering")&&source&&<Paint key={id+source.id} mode={engine} source={source.dataUrl}
        preset={id.endsWith("-sfx")?"sfx":id.endsWith("-webtoon")?"webtoon":"manga"} disabled={lock||unsaved}
        onResult={url=>create(async signal=>({...await checkedComicImage(url,signal),provenance:source.provenance}))}/>}
      {guided&&<Guide key={id} mode={engine} action={id.endsWith("-action")} disabled={lock||unsaved} onGuide={setGuide} onPrompt={setPrompt}
        onPanels={panels=>apply(session,()=>appendComicPage(session,panels))}/>}
      {ai&&<fieldset disabled={lock} className="grid min-w-0 gap-3">
        {options.length>0&&<label>{bt("세부 설정","Options")}<select className={field} value={option} onChange={e=>setOption(e.target.value)}>{options.map(v=><option key={v}>{v}</option>)}</select></label>}
        {id==="camera-angle"&&<>{slider("회전","Orbit",rotation,setRotation,-180,180)}{slider("기울기","Tilt",tilt,setTilt,-90,90)}{slider("배율","Zoom",zoom,setZoom,0.5,4,0.1)}</>}
        {engine==="tone"&&slider("농도","Density",density,setDensity,0,100)}
        {id==="comic-translator"&&<div className={grid}><label>{bt("원문 언어","From")}<input className={field} value={original} maxLength={40} onChange={e=>setOriginal(e.target.value)}/></label>
          <label>{bt("번역 언어","To")}<input className={field} value={target} maxLength={40} onChange={e=>setTarget(e.target.value)}/></label></div>}
        <label>{bt("그림 지시문","Image instructions")}<textarea className={field} rows={3} maxLength={6000} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
        <div className={grid}><label>{bt("화풍","Style")}<input className={field} maxLength={160} value={style} onChange={e=>setStyle(e.target.value)}/></label>
        {engine==="generate"&&!refs.length&&<label>{bt("크기","Size")}<select className={field} value={size} onChange={e=>setSize(sizes.find(s=>s===e.target.value)??sizes[0])}>{sizes.map(v=><option key={v}>{v}</option>)}</select></label>}</div>
        <details><summary className="min-h-11 cursor-pointer py-3">{bt("참조 이미지","References")} · {refs.length}/4</summary>
          <div className={grid}>{roles.map((role,i)=>{
            const ref=refs.find(r=>r.role===role);
            return <div key={role} className="min-w-0"><label>{bt(["인물","화풍","소품","장소"][i],role)}
              <input type="file" className={field+" max-w-full px-1"} accept="image/png,image/jpeg,image/webp" onChange={e=>{upload(e.currentTarget.files?.[0],role);e.currentTarget.value="";}}/></label>
              {ref&&<button type="button" className={button} onClick={()=>setRefs(refs.filter(r=>r!==ref))}><img className="h-12 w-12 object-contain" alt={role} src={ref.dataUrl}/>{bt("제거","Remove")}</button>}</div>;
          })}</div>
        </details>
        {!configured&&<a className={button} href="/settings/ai">{bt("이미지 AI 연결 설정","Connect image AI")}</a>}
        <button type="button" disabled={full||unsaved||!configured||(guided&&!guide)||(needsSource&&!source)} className={primary} onClick={()=>create(signal=>runComicImage(input,signal))}>
          {bt("연결한 AI로 생성","Generate with connected AI")}</button>
      </fieldset>}
    </>}
    </Suspense>
    {busy&&<button type="button" className={button} onClick={()=>request.current?.abort()}>{bt("처리 중 · 취소","Working · Cancel")}</button>}
    {error&&<p role="alert" className="text-bad">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {result&&item&&<section className="grid min-w-0 gap-3 rounded-xl border border-line bg-card p-3">
      <h4 className="font-bold">{item.title} · {item.width} × {item.height}</h4>
      <img src={item.dataUrl} className="max-h-80 w-full rounded-lg object-contain" alt={bt("검토할 결과","Preview")}/>
      <a href={item.dataUrl} download={item.title+"."+item.dataUrl.slice(11,item.dataUrl.indexOf(";"))} className={button}>{bt("이미지 다운로드","Download image")}</a>
      {unsaved?<><p role="alert">{bt("아직 저장되지 않았습니다. 다운로드하거나 저장을 다시 시도하세요.","Not saved yet. Download or retry.")}</p>
        <div className={grid}><button type="button" disabled={lock} className={button} onClick={()=>void execute(()=>save(result))}>{bt("저장 재시도","Retry save")}</button>
        <button type="button" disabled={lock} className={button} onClick={()=>{if(window.confirm(bt("미저장 결과를 버릴까요?","Discard unsaved output?"))){preserve(null);setResult(null);}}}>{bt("미저장 결과 버리기","Discard unsaved result")}</button></div></>:
        <fieldset disabled={lock} className="grid min-w-0 gap-2">
          <button type="button" className={button} onClick={()=>{setSource(item);setNotice(bt("결과를 편집 원본으로 선택했습니다.","Selected as source."));}}>{bt("다음 편집의 원본으로","Use for next edit")}</button>
          {session!==result.issued?<button type="button" className={button} onClick={()=>setResult({item,issued:session})}>{bt("원고 변경됨 · 현재 내용으로 재검토","Draft changed · Review again")}</button>:<div className={grid}>
            <button type="button" className={button} disabled={!sceneItem||Boolean(session.cover)} onClick={()=>apply(result.issued,()=>reviewComicResult(session,item,scene))}>{scene+1}{bt("컷 후보에 추가"," · Add candidate")}</button>
            <button type="button" className={button} disabled={Boolean(session.cover)} onClick={()=>apply(result.issued,()=>reviewComicResult(session,item,-1))}>{bt("새 컷으로 추가","Append panel")}</button></div>}
          <details><summary className="min-h-11 cursor-pointer py-3">{bt("원본을 유지하고 적용 사본 만들기","Create a smaller copy")}</summary>
            <div className={grid}><label>{bt("긴 변","Long edge")}<select className={field} value={edge} onChange={e=>setEdge(Number(e.target.value))}>{[768,1024,1536].map(n=><option key={n} value={n}>{n} px</option>)}</select></label>
            <label>{bt("품질","Quality")}<select className={field} value={quality} onChange={e=>setQuality(Number(e.target.value))}>{[70,80,90].map(n=><option key={n} value={n}>{n}%</option>)}</select></label></div>
            <button type="button" className={button} onClick={()=>create(async signal=>({...await applicationCopy(item.dataUrl,edge,quality,signal),provenance:item.provenance}),item.title+" · WebP")}>{bt("WebP 사본 저장","Save WebP copy")}</button>
          </details>
        </fieldset>}
    </section>}
    <div className="flex flex-wrap items-center justify-between gap-2"><strong>{bt("이 기기의 기록","On this device")} · {history.length}/{COMIC_HISTORY_LIMIT}</strong>
      <button type="button" className={button} disabled={lock} onClick={()=>void execute(async()=>{++generation.current;setHistory(await changeHistory(key,current));})}>{bt("기록 새로고침","Reload history")}</button></div>
    <details className="min-w-0 rounded-xl border border-line px-3">
      <summary className="min-h-11 cursor-pointer py-3">{bt("기록 백업과 복원", "Back up or restore history")}</summary>
      <p className="mb-2">{bt("저장된 이미지와 제작 출처가 파일에 포함됩니다. 다른 기기에서 이 파일을 불러오면 기존 기록과 합쳐집니다.",
        "This file includes saved images and their credits. Import it on another device to merge histories.")}</p>
      <div className="grid min-w-0 gap-2 pb-3">
        <button type="button" className={button} disabled={lock || !history.length} onClick={exportBackup}>{bt("기록 파일 다운로드", "Download history file")}</button>
        <label>{bt("기록 파일 불러오기", "Import history file")}
          <input className={field+" max-w-full px-1"} type="file" accept=".json,application/json" disabled={lock}
            onChange={e=>{restoreBackup(e.currentTarget.files?.[0]);e.currentTarget.value="";}}/>
        </label>
        {auth.userId ? <>
          <button className={button} type="button" disabled={lock} aria-expanded={cloudOpen} onClick={()=>setCloudOpen(v=>!v)}>
            {bt("개인 드라이브 백업과 복원", "Personal drive backup and restore")}
          </button>
          {cloudOpen && <Suspense fallback={<p role="status">{bt("저장소 여는 중…","Opening storage…")}</p>}>
            <CloudHistory key={key} ownerId={auth.userId} history={history} disabled={lock} execute={execute}
              current={()=>alive.current && current()} merge={mergeBackup}/>
          </Suspense>}
        </> : <p className="text-fg-2">{bt("로그인하면 개인 드라이브로도 기록을 옮길 수 있어요.", "Sign in to transfer history with a personal drive.")}</p>}
      </div>
    </details>
    {history.map(r=><div className="flex min-w-0 flex-wrap gap-2" key={r.id}>
      <button className={button} type="button" disabled={lock||unsaved} onClick={()=>setResult({item:r,issued:session})}><img src={r.dataUrl} alt="" className="h-12 w-12 object-contain"/>{r.title}</button>
      <button className={button} type="button" disabled={lock} onClick={()=>{if(window.confirm(bt("이 기기에서 이 결과를 삭제할까요?","Remove this result from this device?")))void execute(async()=>{
        ++generation.current;setHistory(await changeHistory(key,current,{remove:r.id}));if(r.id===item?.id&&!unsaved)setResult(null);
      });}}>{bt("삭제","Delete")}</button>
    </div>)}
  </section>;
}
