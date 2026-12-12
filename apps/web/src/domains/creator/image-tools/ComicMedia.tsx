import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { ComicVideoDirections } from "./ComicVideoDirections";
import { loadStudioFalApiKey } from "../ai/studio-lora-fal";
import { studioLoraAccountScope, subscribeStudioLoraConnection } from "../ai/studio-lora-job-scope";
import { CreativeJobHistory } from "../generative/creative-tools/CreativeJobHistory";
import { CreativeToolComposer } from "../generative/creative-tools/CreativeToolComposer";
import { createCreativeJobManager, type CreativeJobSnapshot } from "../generative/creative-tools/creative-job-manager";
import type { CreativeArtifact, CreativeReference } from "../generative/creative-tools/creative-provider-schema";
import { creativeTool } from "../generative/creative-tools/creative-tool-catalog";

interface Props {
  readonly mode: "inpaint" | "layers" | "video";
  readonly source: { id: string; dataUrl: string; width: number; height: number } | null;
  readonly disabled: boolean;
  readonly ownerId: string;
  readonly projectId: string;
  readonly onImage: (image: Blob) => void;
}
const tools = { inpaint: "smart-edit", layers: "layer-separate", video: "video-create" };
const ComicPanelVideo = lazyRetry(() => import("./ComicPanelVideo"), "ComicPanelVideo");
const empty: CreativeJobSnapshot = { ready: false, busy: false, jobs: [], error: "" };
const emptySnapshot = () => empty;
const noSubscribe = () => () => undefined;
const readKey = () => loadStudioFalApiKey();
const serverKey = () => "";

export default function ComicMedia(props: Props) {
  const apiKey = useSyncExternalStore(subscribeStudioLoraConnection, readKey, serverKey);
  const scope = JSON.stringify([props.ownerId, props.projectId, studioLoraAccountScope(apiKey, props.ownerId)]);
  return props.mode === "video"
    ? <VideoMode key={scope} {...props} apiKey={apiKey} />
    : <Session key={scope} {...props} apiKey={apiKey} />;
}

function VideoMode(props: Props & { readonly apiKey: string }) {
  const bt = useBilingual("studio.comic.media");
  const [single, setSingle] = useState(true);
  const toggle = "min-h-11 min-w-11 rounded-xl border border-line px-3 py-2 text-sm font-semibold aria-pressed:border-accent aria-pressed:bg-accent-soft disabled:opacity-50";
  return <div className="grid min-w-0 gap-4 [word-break:keep-all] [overflow-wrap:anywhere]">
    <div role="group" aria-label={bt("영상 생성 방식", "Video generation mode")} className="flex flex-wrap gap-2">
      <button type="button" className={toggle} aria-pressed={single} disabled={props.disabled}
        onClick={() => setSingle(true)}>{bt("한 컷으로 5초 영상", "5 seconds from one panel")}</button>
      <button type="button" className={toggle} aria-pressed={!single} disabled={props.disabled}
        onClick={() => setSingle(false)}>{bt("시작·끝 프레임 또는 참조", "First and last frames or references")}</button>
    </div>
    {single
      ? <ComicPanelVideo key={props.source?.id} apiKey={props.apiKey} ownerId={props.ownerId}
          projectId={props.projectId} source={props.source} disabled={props.disabled} />
      : <Session {...props} />}
  </div>;
}

function Session({ ownerId, projectId, mode, source, apiKey, disabled, onImage }: Props & { apiKey: string }) {
  const bt = useBilingual("studio.comic.media");
  const [prompt, setPrompt] = useState("");
  const manager = useMemo(() => apiKey ? createCreativeJobManager({
    ownerId, projectId, key: () => apiKey === readKey() ? apiKey : "",
  }) : null, [apiKey, ownerId, projectId]);
  const snapshot = useSyncExternalStore(manager?.subscribe ?? noSubscribe, manager?.getSnapshot ?? emptySnapshot, emptySnapshot);
  useEffect(() => {
    void manager?.initialize();
    return () => manager?.dispose();
  }, [manager]);
  useEffect(() => {
    if (!manager || !snapshot.ready) return;
    let cursor = 0;
    const poll = () => {
      if (document.visibilityState === "hidden" || readKey() !== apiKey) return;
      const current = manager.getSnapshot();
      if (current.busy) return;
      const pending = current.jobs.filter(job => job.providerRequestId && ["queued", "running", "cancel-requested"].includes(job.state));
      if (pending.length) void manager.refresh(pending[cursor++ % pending.length].id);
    };
    const timer = window.setInterval(poll, 15_000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [manager, apiKey, snapshot.ready]);

  const tool = creativeTool(tools[mode]);
  const reference: CreativeReference | undefined = source ? {
    id: source.id, kind: "image", role: mode === "video" ? "first-frame" : "source", name: bt("원본 컷", "Source panel"),
    dataUrl: source.dataUrl, width: source.width, height: source.height,
  } : undefined;
  function review(artifact: CreativeArtifact) {
    if (!disabled && artifact.kind === "image" && apiKey && apiKey === readKey()) onImage(artifact.blob);
  }
  return <div className="grid min-w-0 gap-4 [word-break:keep-all] [overflow-wrap:anywhere]">
    {snapshot.error && <p role="alert" className="text-sm text-fg">{snapshot.error}</p>}
    {mode === "video" && <ComicVideoDirections disabled={disabled || snapshot.busy} prompt={prompt} onChange={setPrompt} />}
    <CreativeToolComposer key={JSON.stringify([tool.id, reference?.id])}
      tool={tool} prompt={prompt} onPromptChange={setPrompt} connected={Boolean(apiKey)}
      ready={snapshot.ready && !snapshot.legacyImportAvailable} busy={disabled || snapshot.busy}
      initialReference={reference}
      onStart={request => !disabled && manager && apiKey === readKey() ? manager.start(request) : Promise.resolve(null)}
      onLocalResult={review} />
    {manager && <CreativeJobHistory manager={manager} snapshot={snapshot}
      onComicImage={disabled ? undefined : review} />}
  </div>;
}
