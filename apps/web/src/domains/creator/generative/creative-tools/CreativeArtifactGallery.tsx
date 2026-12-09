import { Download, Layers, Plus, RefreshCw } from "lucide-react";
import { useEffect, useRef } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CREATIVE_BUTTON } from "./CreativeToolOptions";
import type { CreativeArtifact } from "./creative-provider-schema";

interface Props {
  readonly artifacts: readonly CreativeArtifact[];
  readonly originId: string;
  readonly onReuse: (artifact: CreativeArtifact) => void;
  readonly onVideo: (artifact: CreativeArtifact, originId: string) => void;
  readonly onLayer: (artifact: CreativeArtifact, stage: "lineart" | "coloring") => void;
}

export function downloadCreativeArtifact(artifact: CreativeArtifact): void {
  const url = URL.createObjectURL(artifact.blob);
  const link = document.createElement("a"); link.href = url; link.download = artifact.name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function ArtifactPreview({ artifact }: { readonly artifact: CreativeArtifact }) {
  const image = useRef<HTMLImageElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = artifact.kind === "image" ? image.current : video.current;
    if (!element) return;
    const url = URL.createObjectURL(artifact.blob); element.src = url;
    return () => { element.removeAttribute("src"); if (element instanceof HTMLVideoElement) element.load(); URL.revokeObjectURL(url); };
  }, [artifact]);
  return artifact.kind === "image"
    ? <img ref={image} alt={artifact.name} className="max-h-80 w-full rounded-xl bg-panel object-contain" />
    : <video ref={video} controls playsInline preload="metadata" className="max-h-80 w-full rounded-xl bg-panel object-contain" />;
}

export function CreativeArtifactGallery({ artifacts, originId, onReuse, onVideo, onLayer }: Props) {
  const bt = useBilingual("studio.creative.outputs");
  return <ul className="grid min-w-0 gap-4">{artifacts.map((artifact, index) => <li key={artifact.name + ":" + index} className="grid min-w-0 gap-2 rounded-2xl border border-line p-3">
    <ArtifactPreview artifact={artifact} />
    <p className="text-xs text-fg-2 [overflow-wrap:anywhere]">{artifact.layerIndex === undefined ? artifact.name : bt(`레이어 ${artifact.layerIndex + 1} · ${artifact.name}`, `Layer ${artifact.layerIndex + 1} · ${artifact.name}`)} · {(artifact.blob.size / (1024 * 1024)).toFixed(1)} MiB</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={CREATIVE_BUTTON} onClick={() => downloadCreativeArtifact(artifact)}><Download size={15} aria-hidden="true" />{bt("다운로드", "Download")}</button>
      <button type="button" className={CREATIVE_BUTTON} onClick={() => onReuse(artifact)}><RefreshCw size={15} aria-hidden="true" />{bt("다음 작업의 참조로", "Use as a reference")}</button>
      {artifact.kind === "video" ? <button type="button" className={CREATIVE_BUTTON} onClick={() => onVideo(artifact, originId)}><Plus size={15} aria-hidden="true" />{bt("영상 편집기로", "Open in video editor")}</button> : <>
        <button type="button" className={CREATIVE_BUTTON} onClick={() => onLayer(artifact, "lineart")}><Layers size={15} aria-hidden="true" />{bt("선화 작업실로", "Continue as line art")}</button>
        <button type="button" className={CREATIVE_BUTTON} onClick={() => onLayer(artifact, "coloring")}><Layers size={15} aria-hidden="true" />{bt("채색 작업실로", "Continue as color")}</button>
      </>}
    </div>
  </li>)}</ul>;
}
