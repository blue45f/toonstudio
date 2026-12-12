import { ImagePlus, LoaderCircle, Play, X } from "lucide-react";
import { Suspense, useCallback, useEffect, useId, useRef, useState, type Ref } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { CreativeMaskEditor } from "./CreativeMaskEditor";
import { CreativeVideoMaskEditor } from "./CreativeVideoMaskEditor";
import { CREATIVE_BUTTON, CREATIVE_FIELD, CreativeToolOptions } from "./CreativeToolOptions";
import { assertCreativeReferenceTotal, readCreativeReference, resizeCreativeImage } from "./creative-input";
import { creativeModel } from "./creative-provider";
import type { CreativeArtifact, CreativeOperation, CreativeReference, CreativeRequest } from "./creative-provider-schema";
import type { CreativeTool } from "./creative-tool-catalog";
import { CREATIVE_PROMPT_LIMIT, creativeReferenceAccept, creativeReferenceLimit, creativeReferenceRole, DEFAULT_CREATIVE_OPTIONS } from "./creative-tool-options";
import { prepareCreativeToolRequest } from "./creative-tool-request";

const CreativePanorama = lazyRetry(
  () => import("./CreativePanorama").then(({ CreativePanorama }) => ({ default: CreativePanorama })),
  "CreativePanorama",
);
const CreativeClayRenderer = lazyRetry(
  () => import("./CreativeClayRenderer").then(({ CreativeClayRenderer }) => ({ default: CreativeClayRenderer })),
  "CreativeClayRenderer",
);
const CreativeDubbingSource = lazyRetry(
  () =>
    import("./CreativeDubbingSource").then(({ CreativeDubbingSource }) => ({ default: CreativeDubbingSource })),
  "CreativeDubbingSource",
);

interface Props {
  readonly projectId?: string | undefined;
  readonly tool: CreativeTool;
  readonly connected: boolean;
  readonly ready: boolean;
  readonly busy: boolean;
  readonly prompt: string;
  readonly onPromptChange: (prompt: string) => void;
  readonly promptRef?: Ref<HTMLTextAreaElement> | undefined;
  readonly initialReference?: CreativeReference | undefined;
  readonly onStart: (request: CreativeRequest) => Promise<string | null>;
  readonly onLocalResult: (artifact: CreativeArtifact) => void;
}

export function CreativeToolComposer(props: Props) {
  const { tool, connected, ready, busy, prompt, onPromptChange, promptRef, initialReference, onStart, onLocalResult } = props;
  const bt = useBilingual("studio.creative.composer");
  const [searchParams, setSearchParams] = useSearchParams();
  const id = useId();
  const [references, setReferences] = useState<readonly CreativeReference[]>(initialReference ? [initialReference] : []);
  const [mask, setMask] = useState<{ readonly sourceId: string; readonly reference: CreativeReference } | null>(null);
  const [options, setOptions] = useState({ ...DEFAULT_CREATIVE_OPTIONS,
    size: tool.action.kind === "provider" && tool.action.operation === "image-edit" ? "auto_2K" as const : DEFAULT_CREATIVE_OPTIONS.size,
    numFrames: tool.action.kind === "provider" && tool.action.operation === "video-inpaint" && initialReference?.durationSec ? Math.round(initialReference.durationSec * DEFAULT_CREATIVE_OPTIONS.frameRate) : DEFAULT_CREATIVE_OPTIONS.numFrames });
  const frames = tool.id === "video-create" && (searchParams.get("creativeMode") === "frames" ||
    (initialReference?.role === "first-frame" && references[0]?.id === initialReference.id));
  const [confirmedPrompt, setConfirmedPrompt] = useState<string | null>(null);
  const costConfirmed = confirmedPrompt === prompt;
  const updateMask = useCallback((next: CreativeReference | null) => { setMask(next ? { sourceId: references[0]?.id ?? "", reference: next } : null); setConfirmedPrompt(null); }, [references]);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [width, setWidth] = useState(initialReference?.width ?? 1024);
  const [height, setHeight] = useState(initialReference?.height ?? 1024);
  const [fit, setFit] = useState<"contain" | "cover">("contain");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => { controller.current?.abort(); }, []);

  const operation: CreativeOperation | "resize" | null = tool.action.kind === "provider"
    ? tool.id === "video-create" && frames ? "video-frames" : tool.action.operation
    : tool.action.kind === "resize" ? "resize" : null;
  const limit = operation ? creativeReferenceLimit(operation) : 0;
  const [dubbingBusy, setDubbingBusy] = useState(false);
  const disabled = reading || busy || dubbingBusy;
  const loading = <p role="status" className="mt-4 text-sm text-fg-2">{bt("도구를 열고 있어요.", "Loading tool…")}</p>;
  const source = references[0]?.kind === "image" ? references[0] : null;
  const videoSource = references[0]?.kind === "video" ? references[0] : null;
  const needsPrompt = operation !== "resize" && operation !== "image-remove-background" && operation !== "video-lipsync" && operation !== "visual-prompt";
  const model = operation && operation !== "resize" ? creativeModel(operation) : null;
  const workspaceHref = (() => {
    if (tool.action.kind !== "link") return "";
    const target = new URL(tool.action.href, "https://toonstudio.invalid");
    if (target.pathname === "/studio/generate") {
      for (const name of ["id", "projectId"] as const) { const value = searchParams.get(name); if (value) target.searchParams.set(name, value); }
    }
    return target.pathname + target.search + target.hash;
  })();

  async function addFiles(files: readonly File[]) {
    if (!operation || disabled) return;
    setError(""); setConfirmedPrompt(null);
    if (files.length + references.length > limit) { setError(bt(`입력은 최대 ${limit}개까지 추가할 수 있어요.`, `Add up to ${limit} inputs.`)); return; }
    const nextController = new AbortController(); controller.current?.abort(); controller.current = nextController;
    setReading(true);
    try {
      const added: CreativeReference[] = [];
      for (const file of files) {
        const reference = await readCreativeReference(file, "reference", nextController.signal);
        if ((operation === "video-lipsync" || operation === "avatar") && [...references, ...added].some((item) => item.kind === reference.kind)) {
          throw new Error(bt("화면과 음성은 각각 하나씩 넣어 주세요.", "Add one visual source and one audio track."));
        }
        added.push({ ...reference, role: creativeReferenceRole(operation, reference.kind, references.length + added.length) });
        assertCreativeReferenceTotal([...references, ...added]);
      }
      if (nextController.signal.aborted) return;
      const next = [...references, ...added]; setReferences(next); setMask(null);
      if (operation === "resize" && next[0]) { setWidth(next[0].width ?? 1024); setHeight(next[0].height ?? 1024); }
      if (operation === "video-inpaint" && next[0]?.durationSec) setOptions((previous) => ({ ...previous, numFrames: Math.round((next[0]?.durationSec ?? 0) * previous.frameRate) }));
    } catch (cause) {
      if (!nextController.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally { if (!nextController.signal.aborted) setReading(false); }
  }

  function changeDirection(nextFrames: boolean) {
    if (disabled || frames === nextFrames) return;
    setReferences([]);
    setMask(null);
    setConfirmedPrompt(null);
    setError("");
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextFrames) next.set("creativeMode", "frames");
      else next.delete("creativeMode");
      return next;
    }, { replace: true });
  }

  function attachAudio(reference: CreativeReference) {
    if (reference.kind !== "audio" || (operation !== "video-lipsync" && operation !== "avatar")) return;
    const next = [...references.filter((item) => item.kind !== "audio"), { ...reference, role: "source" as const }];
    setConfirmedPrompt(null);
    try {
      assertCreativeReferenceTotal(next);
      setReferences(next);
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }

  async function run() {
    if (!operation || disabled) return;
    if (operation !== "resize" && (!connected || !ready || !costConfirmed)) return;
    setError("");
    try {
      if (operation === "resize") {
        if (!source) throw new Error(bt("크기를 바꿀 이미지를 추가해 주세요.", "Add an image to resize."));
        const nextController = new AbortController(); controller.current?.abort(); controller.current = nextController;
        setReading(true);
        const artifact = await resizeCreativeImage(source, width, height, fit, nextController.signal);
        if (!nextController.signal.aborted) onLocalResult(artifact);
        if (!nextController.signal.aborted) setReading(false);
        return;
      }
      const currentMask = mask?.sourceId === references[0]?.id && (operation !== "video-inpaint" || references.length === 1) ? mask?.reference ?? null : null;
      const request = prepareCreativeToolRequest({ tool, operation, prompt, references, mask: currentMask, options, costConfirmed });
      const jobId = await onStart(request);
      if (jobId) setConfirmedPrompt(null);
    } catch (cause) {
      if (!controller.current?.signal.aborted) { setError(cause instanceof Error ? cause.message : String(cause)); setReading(false); }
    }
  }

  return <section aria-labelledby={id + "-title"} className="min-w-0 rounded-3xl border border-line bg-card p-4 sm:p-5">
    <h2 id={id + "-title"} className="text-lg font-bold text-fg">{bt(tool.title.ko, tool.title.en)}</h2>
    <p className="mt-1 text-sm leading-6 text-fg-2">{bt(tool.description.ko, tool.description.en)}</p>
    {operation === "video-lipsync" || operation === "avatar" ? <Suspense fallback={loading}>
      <CreativeDubbingSource projectId={props.projectId} sourceVideo={references.find((item) => item.kind === "video")}
        sourceAudio={references.find((item) => item.kind === "audio")} onAudio={attachAudio} disabled={reading || busy} onBusyChange={setDubbingBusy} />
    </Suspense> : null}
    {tool.action.kind === "panorama" ? <Suspense fallback={loading}><CreativePanorama initialReference={initialReference} onLocalResult={onLocalResult} /></Suspense>
      : tool.action.kind === "clay" ? <Suspense fallback={loading}><CreativeClayRenderer onLocalResult={onLocalResult} /></Suspense>
      : tool.action.kind === "link" ? <Link to={workspaceHref} className={CREATIVE_BUTTON + " mt-4"}>{bt("작업실 열기", "Open workspace")}</Link>
      : <form className="mt-4 grid gap-4" onChangeCapture={(event) => {
        if (!(event.target instanceof HTMLInputElement && event.target.name === "creative-cost-confirmation")) setConfirmedPrompt(null);
      }} onSubmit={(event) => { event.preventDefault(); void run(); }}>
        {tool.id === "video-create" ? <fieldset disabled={disabled} className="flex flex-wrap gap-2">
          <legend className="mb-2 text-xs font-semibold text-fg-2">{bt("연출 방식", "Direction mode")}</legend>
          <button type="button" className={CREATIVE_BUTTON} aria-pressed={!frames} onClick={() => changeDirection(false)}>{bt("참조로 만들기", "Use references")}</button>
          <button type="button" className={CREATIVE_BUTTON} aria-pressed={frames} onClick={() => changeDirection(true)}>{bt("첫·끝 프레임", "First and last frames")}</button>
        </fieldset> : null}
        {operation && limit > 0 ? <div className="grid gap-3">
          <label htmlFor={id + "-files"} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-fg"><ImagePlus size={17} aria-hidden="true" />{bt("참조 파일", "Reference files")} · {references.length}/{limit}</label>
          <input id={id + "-files"} type="file" multiple={limit > 1} accept={creativeReferenceAccept(operation)} disabled={disabled || references.length >= limit} onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void addFiles(files); }} className={CREATIVE_FIELD + " file:mr-2 file:rounded-lg file:border-0 file:bg-card file:px-2 file:py-1 file:text-fg"} />
          {operation === "video-frames" ? <p className="text-xs leading-5 text-fg-3">{bt("첫 장은 시작, 두 번째 장은 끝 장면이에요.", "The first image starts the clip; the second ends it.")}</p> : null}
          {operation === "video-inpaint" ? <p className="text-xs leading-5 text-fg-3">{bt("20초 이하 원본 영상을 넣은 뒤 아래에서 구간·영역 마스크를 만들거나, 같은 크기·길이의 외부 흑백 마스크 영상을 두 번째 파일로 추가해 주세요. 흰 부분은 수정, 검은 부분은 유지하도록 요청해요.", "Add a source clip up to 20s, then create an interval and region mask below or add a matching external black-and-white mask as the second file. White requests edits; black requests preservation.")}</p> : null}
          {operation === "video-reference" ? <p className="text-xs leading-5 text-fg-3">{bt("이미지 9개 · 영상 3개 · 오디오 3개, 합계 12개까지. 영상은 합계 2~15초, 오디오는 합계 15초까지예요. 설명에 @Image1, @Video1, @Audio1을 쓸 수 있어요.", "Up to 9 images, 3 videos and 3 audio files, 12 total. Videos total 2–15s; audio totals up to 15s. Reference @Image1, @Video1 or @Audio1 in your prompt.")}</p> : null}
          {operation === "avatar" ? <p className="text-xs text-fg-3">{bt("인물 이미지 한 장과 말소리 파일 하나를 추가해 주세요.", "Add one portrait and one speech audio file.")}</p> : null}
          {operation === "video-lipsync" ? <p className="text-xs leading-5 text-fg-3">{bt("원본 영상 한 개와 사용할 음성 한 개를 확인한 뒤 입 모양을 맞춰 주세요.", "Check your video and audio track before running lip sync.")}</p> : null}
          {references.length ? <ul className="grid gap-2 sm:grid-cols-2">{references.map((reference, index) => <li key={reference.id} className="flex min-w-0 items-center gap-2 rounded-xl border border-line p-2">
            {reference.kind === "image" ? <img src={reference.dataUrl} alt="" className="size-14 rounded-lg object-cover" /> : <span className="rounded-lg bg-panel p-2 text-xs text-fg-2">{reference.kind === "video" ? bt("영상", "Video") : bt("소리", "Audio")}</span>}
            <span className="min-w-0 flex-1 truncate text-xs text-fg">{operation === "video-inpaint" ? index === 0 ? bt("원본 영상", "Source video") : bt("영상 마스크", "Video mask") : operation === "video-frames" ? index === 0 ? bt("첫 프레임", "First frame") : bt("끝 프레임", "Last frame") : `@${reference.kind === "image" ? "Image" : reference.kind === "video" ? "Video" : "Audio"}${references.slice(0, index + 1).filter((r) => r.kind === reference.kind).length}`}<br />{reference.name}</span>
            <button type="button" disabled={disabled} aria-label={bt(reference.name + " 제거", "Remove " + reference.name)} className={CREATIVE_BUTTON + " min-w-11 px-2"} onClick={() => { setReferences((previous) => operation === "video-inpaint" && index === 0 ? [] : previous.filter((r) => r.id !== reference.id)); setMask(null); setConfirmedPrompt(null); }}><X size={16} aria-hidden="true" /></button>
          </li>)}</ul> : null}
          {reading ? <p role="status" className="text-xs text-fg-2">{bt("파일을 확인하는 중…", "Checking files…")}</p> : null}
        </div> : null}
        {operation === "image-inpaint" ? <CreativeMaskEditor source={source} disabled={disabled} onMaskChange={updateMask} /> : null}
        {operation === "video-inpaint" ? references.length < 2 ? <CreativeVideoMaskEditor source={videoSource} disabled={disabled} onMaskChange={updateMask} />
          : <p className="text-xs leading-5 text-fg-2">{bt("업로드한 두 번째 영상을 마스크로 사용해요. 구간과 영역을 직접 선택하려면 해당 마스크 파일을 제거해 주세요.", "The second uploaded video is used as the mask. Remove that mask file to author an interval and region here.")}</p> : null}
        {operation === "resize" ? <fieldset disabled={disabled} className="grid grid-cols-2 gap-3">
          <legend className="mb-2 text-xs font-semibold text-fg-2">{bt("출력 크기 · 최대 1,600만 픽셀", "Output size · up to 16 megapixels")}</legend>
          <label className="grid gap-1 text-xs text-fg-2">{bt("가로", "Width")}<input type="number" min={1} max={8192} step={1} value={width} onChange={(e) => setWidth(Number(e.target.value))} className={CREATIVE_FIELD} /></label>
          <label className="grid gap-1 text-xs text-fg-2">{bt("세로", "Height")}<input type="number" min={1} max={8192} step={1} value={height} onChange={(e) => setHeight(Number(e.target.value))} className={CREATIVE_FIELD} /></label>
          <label className="col-span-2 grid gap-1 text-xs text-fg-2">{bt("원본 배치", "Image fit")}<select value={fit} onChange={(e) => { if (e.target.value === "contain" || e.target.value === "cover") setFit(e.target.value); }} className={CREATIVE_FIELD}><option value="contain">{bt("전체 보이기 · 투명 여백", "Contain · transparent padding")}</option><option value="cover">{bt("화면 채우기 · 가장자리 자르기", "Cover · crop edges")}</option></select></label>
        </fieldset> : null}
        {needsPrompt ? <label className="grid gap-1.5 text-sm font-semibold text-fg">{bt("만들고 싶은 장면", "Describe the result")}
          <textarea ref={promptRef} value={prompt} onChange={(event) => onPromptChange(event.target.value)} maxLength={operation === "image-expand" ? 500 : CREATIVE_PROMPT_LIMIT} rows={4} disabled={disabled} className={CREATIVE_FIELD + " resize-y leading-6"} placeholder={bt("인물·배경·움직임과 유지할 부분을 적어 주세요.", "Describe the subject, setting, motion and details to preserve.")} />
        </label> : null}
        {operation && operation !== "resize" ? <CreativeToolOptions operation={operation} value={options} onChange={setOptions} disabled={disabled} /> : null}
        {tool.id === "video-recreate" || tool.id === "camera-angles" || tool.id === "relight" || tool.id === "image-localize" ? <p className="text-xs leading-5 text-fg-3">{bt("참조를 바탕으로 새 결과를 생성해요. 원본의 모든 물체·글자·3D 위치가 정확히 유지되는지는 결과에서 확인해 주세요.", "Generates a new result from your reference. Review objects, text and spatial consistency in the output.")}</p> : null}
        {model ? <div className="grid gap-2 border-t border-line pt-3">
          <a href={model.docs} target="_blank" rel="noreferrer" className="min-h-11 py-2 text-xs text-accent underline">{model.label} · {bt("공급자 요금·조건", "Provider pricing and terms")}</a>
          {!connected ? <Link to="/settings/ai" className={CREATIVE_BUTTON}>{bt("개인 Fal 키 연결", "Connect your Fal key")}</Link> : <label className="flex min-h-11 items-start gap-2 py-2 text-sm leading-5 text-fg"><input type="checkbox" name="creative-cost-confirmation" checked={costConfirmed} onChange={(event) => setConfirmedPrompt(event.target.checked ? prompt : null)} disabled={disabled} className="mt-1 size-4 shrink-0 accent-accent" />{bt("내 Fal 계정의 유료 실행과 참조 파일 전송을 확인했어요.", "I confirm the paid run and sending reference files through my Fal account.")}</label>}
        </div> : null}
        {error ? <p role="alert" className="rounded-xl bg-bad/10 p-3 text-sm leading-6 text-fg">{error}</p> : null}
        <button type="submit" disabled={disabled || (operation !== "resize" && (!connected || !ready || !costConfirmed))} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-bold text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45">
          {disabled ? <LoaderCircle size={17} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}{operation === "resize" ? bt("크기 바꾸기", "Resize image") : bt("만들기", "Create")}
        </button>
      </form>}
  </section>;
}
