import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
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
const shots = [
  ["랩 퍼포먼스", "Rap performance", "Steady medium shot. The performer raps to the beat. Cut to a slow side track on the last bar, keeping the same face and clothes."],
  ["인물 뮤직비디오", "Portrait music video", "Keep the subject and background from the portrait. Start with a close-up, drift sideways on the beat, and end on the original expression."],
  ["시네마틱", "Cinematic reveal", "Open on a foreground detail, rack focus to the subject, and slowly pull back to reveal the setting. One unbroken take."],
  ["반려동물 모험", "Pet adventure", "Use the pet in the reference. Keep its markings and natural proportions. A tiny cape flutters as it walks through a castle gate at sunrise."],
  ["설경 타임랩스", "Snow time-lapse", "Hold the camera still. A dusting of snow settles on the still mountain sculpture as the evening sky fades into a starry night."],
] as const;
const empty: CreativeJobSnapshot = { ready: false, busy: false, jobs: [], error: "" };
const emptySnapshot = () => empty;
const noSubscribe = () => () => undefined;
const readKey = () => loadStudioFalApiKey();
const serverKey = () => "";

export default function ComicMedia(props: Props) {
  const apiKey = useSyncExternalStore(subscribeStudioLoraConnection, readKey, serverKey);
  const scope = JSON.stringify([props.ownerId, props.projectId, studioLoraAccountScope(apiKey, props.ownerId)]);
  return <Session key={scope} {...props} apiKey={apiKey} />;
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
    {mode === "video" && <fieldset disabled={disabled || snapshot.busy} className="flex min-w-0 flex-wrap gap-2">
      <legend className="mb-2 text-sm font-semibold">{bt("연출 문구 추가", "Insert a shot description")}</legend>
      {shots.map(([ko,en,direction]) => <button key={en} type="button"
        className="min-h-11 min-w-11 rounded-xl border border-line px-3 py-2 text-sm disabled:opacity-50"
        disabled={prompt.includes(direction) || prompt.length + direction.length + 1 > 2000}
        onClick={() => setPrompt(old => [old.trim(), direction].filter(Boolean).join("\n"))}>{bt(ko,en)}</button>)}
    </fieldset>}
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
