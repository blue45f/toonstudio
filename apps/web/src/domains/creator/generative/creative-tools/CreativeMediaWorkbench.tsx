import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { IncomingBoardImage } from "../creative-workspace/creative-board-handoff";
import { loadStudioFalApiKey } from "../../ai/studio-lora-fal";
import { studioLoraAccountScope, subscribeStudioLoraConnection } from "../../ai/studio-lora-job-scope";
import { studioLineartHandoffs } from "./creative-lineart-handoff";
import { CreativeArtifactGallery } from "./CreativeArtifactGallery";
import { CreativeJobHistory } from "./CreativeJobHistory";
import type { CreativeLayersHandoff } from "./CreativeLayerTransferActions";
import { CreativeToolCatalog } from "./CreativeToolCatalog";
import { CreativeToolComposer } from "./CreativeToolComposer";
import { CREATIVE_BUTTON } from "./CreativeToolOptions";
import { readCreativeReference } from "./creative-input";
import { createCreativeJobManager } from "./creative-job-manager";
import type { CreativeArtifact, CreativeReference } from "./creative-provider-schema";
import { CREATIVE_TOOLS, creativeTool, type CreativeTool } from "./creative-tool-catalog";
import { CREATIVE_PROMPT_LIMIT, creativeReferenceAccept, creativeReferenceLimit } from "./creative-tool-options";

interface Props {
  readonly ownerId: string;
  readonly projectId: string;
  readonly onBoard?: ((image: IncomingBoardImage) => void) | undefined;
  readonly onVideo: (artifact: CreativeArtifact, originId: string, local?: boolean) => void;
  readonly onLayer: (artifact: CreativeArtifact, stage: "lineart" | "coloring", signal: AbortSignal) => Promise<void>;
  readonly onLayers?: CreativeLayersHandoff | undefined;
}
type Snapshot = ReturnType<ReturnType<typeof createCreativeJobManager>["getSnapshot"]>;
const EMPTY: Snapshot = { ready: false, busy: false, jobs: [], error: "" };
const noSubscribe = () => () => undefined;
const emptySnapshot = () => EMPTY;
const readKey = () => loadStudioFalApiKey();
const serverKey = () => "";
const IMAGE_PROMPT_TOOL = creativeTool("image-create");
const IMAGE_PROMPT_KEY = IMAGE_PROMPT_TOOL.id + ":new";

export function CreativeMediaWorkbench(props: Props) {
  const apiKey = useSyncExternalStore(subscribeStudioLoraConnection, readKey, serverKey);
  const scope = JSON.stringify([props.ownerId, props.projectId, studioLoraAccountScope(apiKey, props.ownerId)]);
  return <CreativeWorkbenchSession key={scope} {...props} apiKey={apiKey} />;
}

function referenceForTool(tool: CreativeTool, reference: CreativeReference | null): CreativeReference | undefined {
  if (tool.action.kind === "panorama" && reference?.kind === "image" && reference.height && reference.width === 2 * reference.height) return reference;
  if (!reference || (tool.action.kind !== "provider" && tool.action.kind !== "resize")) return undefined;
  const operation = tool.action.kind === "resize" ? "resize" : tool.action.operation;
  if (!creativeReferenceLimit(operation)) return undefined;
  const mime = reference.dataUrl.slice(5, reference.dataUrl.indexOf(";"));
  return creativeReferenceAccept(operation).split(",").includes(mime) ? reference : undefined;
}

function CreativeWorkbenchSession({ ownerId, projectId, apiKey, onBoard, onVideo, onLayer, onLayers }: Props & { readonly apiKey: string }) {
  const bt = useBilingual("studio.creative.workbench");
  const location = useLocation();
  const currentLocation = useRef(location); currentLocation.current = location;
  const [params, setParams] = useSearchParams();
  const toolId = params.get("tool");
  const tool = creativeTool(CREATIVE_TOOLS.some((item) => item.id === toolId) && toolId ? toolId : "image-create");
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const imagePromptInput = useRef<HTMLTextAreaElement>(null);
  const focusImagePromptOnOpen = useRef(false);
  const [incoming, setIncoming] = useState<CreativeReference | null>(null);
  const [localArtifact, setLocalArtifact] = useState<CreativeArtifact | null>(null);
  const [localError, setLocalError] = useState("");
  const [notice, setNotice] = useState("");
  const handoff = useRef<AbortController | null>(null);
  const lineartTransfer = useRef<string | null>(null);
  const keepLineartOnExit = useRef(false);
  const [lineartId, setLineartId] = useState<string | null>(null);
  const currentKey = useRef(apiKey); currentKey.current = apiKey;
  const manager = useMemo(() => apiKey ? createCreativeJobManager({ ownerId, projectId, key: () => currentKey.current === readKey() ? currentKey.current : "" }) : null, [ownerId, projectId, apiKey]);
  const snapshot = useSyncExternalStore(manager?.subscribe ?? noSubscribe, manager?.getSnapshot ?? emptySnapshot, emptySnapshot);
  useEffect(() => { void manager?.initialize(); return () => { manager?.dispose(); handoff.current?.abort(); }; }, [manager]);
  useLayoutEffect(() => () => {
    if (lineartTransfer.current && !keepLineartOnExit.current) studioLineartHandoffs.discard(lineartTransfer.current, ownerId);
  }, [ownerId, projectId]);
  // 상위 탭·뒤로가기·앵커 이동과 세션 해제도 이전 전달을 같은 커밋에서 취소한다.
  useLayoutEffect(() => () => { handoff.current?.abort(); }, [location]);
  useEffect(() => {
    if (!manager || !snapshot.ready) return;
    const poll = () => {
      if (document.visibilityState === "hidden") return;
      const current = manager.getSnapshot();
      if (current.busy) return;
      const job = current.jobs.find((item) => item.providerRequestId && ["queued", "running", "cancel-requested"].includes(item.state));
      if (job) void manager.refresh(job.id);
    };
    const interval = window.setInterval(poll, 15_000); document.addEventListener("visibilitychange", poll);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", poll); };
  }, [manager, snapshot.ready]);

  useEffect(() => {
    if (tool.id === IMAGE_PROMPT_TOOL.id && focusImagePromptOnOpen.current) {
      focusImagePromptOnOpen.current = false;
      imagePromptInput.current?.focus();
    }
  }, [tool.id]);

  const select = (selected: CreativeTool, resetDirection = false) => {
    focusImagePromptOnOpen.current = false;
    handoff.current?.abort();
    setLocalError(""); setNotice("");
    setParams((previous) => { const next = new URLSearchParams(previous); next.set("view", "tools"); next.set("tool", selected.id);
      if (resetDirection || selected.id !== "video-create" || selected.id !== tool.id) next.delete("creativeMode");
      return next; }, { replace: true });
  };
  function useDescription(description: string) {
    if (apiKey !== readKey() || currentLocation.current !== location) return;
    const current = prompts[IMAGE_PROMPT_KEY] ?? "";
    const alreadyAdded = current === description || current.endsWith("\n\n" + description);
    const next = alreadyAdded ? current : current.trim() ? current + "\n\n" + description : description;
    if (next.length > CREATIVE_PROMPT_LIMIT) {
      setNotice("");
      setLocalError(bt("이미지 프롬프트에 설명을 더하면 2,000자를 넘어요. 초안을 줄이거나 복사한 설명에서 필요한 부분만 붙여 넣어 주세요.", "Adding the description would exceed the 2,000-character image prompt limit. Shorten the draft or copy and paste the part you need."));
      return;
    }
    if (next !== current) setPrompts((previous) => ({ ...previous, [IMAGE_PROMPT_KEY]: next }));
    if (tool.id === IMAGE_PROMPT_TOOL.id) imagePromptInput.current?.focus();
    else {
      select(IMAGE_PROMPT_TOOL);
      focusImagePromptOnOpen.current = true;
    }
    setLocalError("");
    setNotice(alreadyAdded ? bt("이미지 프롬프트에 이미 들어 있어요.", "This description is already in the image prompt.")
      : bt("설명을 이미지 프롬프트에 넣었어요.", "Description added to the image prompt."));
  }
  const isCurrentHandoff = (controller: AbortController, origin: typeof location) =>
    handoff.current === controller && !controller.signal.aborted && currentLocation.current === origin && apiKey === readKey();
  async function reuse(artifact: CreativeArtifact, local = false) {
    handoff.current?.abort(); const controller = new AbortController(); handoff.current = controller;
    const origin = location;
    setLocalError(""); setNotice("");
    try {
      const reference = await readCreativeReference(new File([artifact.blob], artifact.name, { type: artifact.blob.type }), "source", controller.signal);
      if (!isCurrentHandoff(controller, origin)) return;
      setIncoming(reference); select(creativeTool(artifact.kind === "image" ? "image-recreate" : local ? "video-create" : "video-extend"), true);
      setNotice(bt("결과를 참조로 연결했어요. 원하는 도구를 골라 이어서 만들 수 있어요.", "The result is now a reference. Choose a compatible tool to continue."));
    } catch (cause) { if (isCurrentHandoff(controller, origin)) setLocalError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (handoff.current === controller) handoff.current = null; }
  }
  async function continueLayer(artifact: CreativeArtifact, stage: "lineart" | "coloring") {
    handoff.current?.abort(); const controller = new AbortController(); handoff.current = controller;
    const origin = location;
    setLocalError("");
    try { await onLayer(artifact, stage, controller.signal); }
    catch (cause) { if (isCurrentHandoff(controller, origin)) setLocalError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (handoff.current === controller) handoff.current = null; }
  }
  async function continueLayers(file: File, signal: AbortSignal) {
    if (!onLayers) return;
    signal.throwIfAborted();
    handoff.current?.abort(); const controller = new AbortController(); handoff.current = controller;
    const abort = () => controller.abort(); signal.addEventListener("abort", abort, { once: true });
    const origin = location;
    try {
      if (!isCurrentHandoff(controller, origin)) throw new DOMException("작업 범위가 바뀌었어요.", "AbortError");
      await onLayers(file, controller.signal);
    } finally {
      signal.removeEventListener("abort", abort);
      if (handoff.current === controller) handoff.current = null;
    }
  }
  function continueBoard(artifact: CreativeArtifact, prompt?: string, model?: string) {
    if (!onBoard || artifact.kind !== "image" || apiKey !== readKey() || location !== currentLocation.current) return;
    handoff.current?.abort();
    setLocalError(""); setNotice("");
    try {
      onBoard({ id: crypto.randomUUID(), blob: artifact.blob, name: artifact.name, prompt, model, provider: model ? "fal" : undefined });
    } catch (cause) { setLocalError(cause instanceof Error ? cause.message : String(cause)); }
  }
  function continueLineart(artifact: CreativeArtifact) {
    handoff.current?.abort(); setLocalError(""); setNotice("");
    if (artifact.kind !== "image" || apiKey !== readKey()) return;
    try {
      const pending = studioLineartHandoffs.prepare({ ownerId, sourceProjectId: projectId, blob: artifact.blob, name: artifact.name });
      lineartTransfer.current = pending.id; keepLineartOnExit.current = false; setLineartId(pending.id);
    } catch (cause) { setLocalError(cause instanceof Error ? cause.message : String(cause)); }
  }
  const lineartAction = ownerId.trim() && ownerId !== "local" && projectId.trim() ? continueLineart : undefined;
  const pendingLineart = lineartId ? studioLineartHandoffs.get(lineartId, ownerId) : null;
  const frameMode = tool.id === "video-create" && params.get("creativeMode") === "frames";
  const initialReference = referenceForTool(tool, frameMode && incoming?.kind !== "image" ? null : incoming);
  const composerKey = tool.id + ":" + (initialReference?.id ?? "new");
  const sessionKey = frameMode ? composerKey + ":frames" : composerKey;
  return <div data-testid="creative-media-workbench" className="min-w-0 space-y-5 break-keep">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-semibold text-accent">{bt("제작 도구", "Creative tools")}</p><h2 className="mt-1 text-2xl font-bold text-fg">{bt("한 장에서 다음 장면으로", "From one frame to the next")}</h2></div>
      {incoming ? <button type="button" className={CREATIVE_BUTTON} onClick={() => { handoff.current?.abort(); setIncoming(null); setNotice(""); }}>{bt("연결한 참조 지우기", "Clear linked reference")}</button> : null}
    </header>
    <CreativeToolCatalog selected={tool.id} onSelect={select} />
    {snapshot.error || localError ? <p role="alert" className="rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm leading-6 text-fg [overflow-wrap:anywhere]">{localError || snapshot.error}</p> : null}
    {notice ? <p role="status" className="rounded-xl bg-accent-soft p-3 text-sm text-fg">{notice}</p> : null}
    {pendingLineart ? <section className="grid gap-2 rounded-xl border border-line bg-panel p-3" aria-label={bt("선화 전달 준비", "Line art handoff ready")}>
      <p role="status" className="text-sm leading-6 text-fg">{bt("작품 목록에서 기존 원고를 열고 '이 페이지에 추가'를 눌러 주세요. 이 탭에서 10분간 전달을 기다려요. 새로고침하면 대기는 사라지고 원본 작업은 유지됩니다.", "Open an existing manuscript from your work library and choose 'Add to this page'. The handoff waits ten minutes in this tab. Reloading clears the handoff and preserves the original job.")}</p>
      <div className="flex flex-wrap gap-2"><Link to="/studio" className={CREATIVE_BUTTON} onClick={() => { keepLineartOnExit.current = true; }}>{bt("원고 고르기", "Choose a manuscript")}</Link>
        <button type="button" className={CREATIVE_BUTTON} onClick={() => { studioLineartHandoffs.discard(pendingLineart.id, ownerId); lineartTransfer.current = null; setLineartId(null); }}>{bt("전달 취소", "Cancel handoff")}</button></div>
    </section> : null}
    <div className="grid min-w-0 gap-5 xl:grid-cols-2">
      <CreativeToolComposer key={sessionKey} projectId={projectId} tool={tool} prompt={prompts[composerKey] ?? ""}
        onPromptChange={(prompt) => setPrompts((previous) => ({ ...previous, [composerKey]: prompt }))}
        promptRef={tool.id === IMAGE_PROMPT_TOOL.id ? imagePromptInput : undefined} connected={Boolean(apiKey)} ready={snapshot.ready && !snapshot.legacyImportAvailable} busy={snapshot.busy} initialReference={initialReference} onStart={(request) => manager?.start(request) ?? Promise.resolve(null)} onLocalResult={(artifact) => { setLocalArtifact(artifact); setNotice(bt("이 기기에서 만들었어요. 결과를 다운로드하거나 다음 작업으로 이어갈 수 있어요.", "Created on this device. Download the result or continue to another tool.")); }} />
      <div className="min-w-0 space-y-5">
        {localArtifact ? <section aria-label={bt("기기에서 만든 결과", "Local output")} className="space-y-3 rounded-3xl border border-line bg-card p-4"><h2 className="text-lg font-bold text-fg">{bt("기기에서 만든 결과", "Local output")}</h2><CreativeArtifactGallery artifacts={[localArtifact]} originId="local-render" onBoard={onBoard ? continueBoard : undefined} onReuse={(artifact) => void reuse(artifact, true)} onVideo={(artifact, id) => onVideo(artifact, id, true)} onLayer={(artifact, stage) => void continueLayer(artifact, stage)} onLineart={lineartAction} /></section> : null}
        {manager ? <CreativeJobHistory onBoard={onBoard ? continueBoard : undefined} manager={manager} snapshot={snapshot} onReuse={(artifact) => void reuse(artifact)} onVideo={onVideo} onLayer={(artifact, stage) => void continueLayer(artifact, stage)} onLineart={lineartAction} onLayers={onLayers ? continueLayers : undefined} onUseDescription={useDescription} transferKey={location.key} /> : <section className="rounded-3xl border border-dashed border-line p-6"><h2 className="font-semibold text-fg">{bt("내 연결로 제작하기", "Create with your connection")}</h2><p className="mt-2 text-sm leading-6 text-fg-2">{bt("개인 Fal 키를 연결하면 AI 도구와 저장된 작업을 사용할 수 있어요. 크기 변경, 파노라마, 클레이 렌더는 키 없이 사용할 수 있어요.", "Connect your Fal key to use AI tools and saved jobs. Resize images, project panoramas and render clay models without a key.")}</p></section>}
      </div>
    </div>
  </div>;
}

export default CreativeMediaWorkbench;
