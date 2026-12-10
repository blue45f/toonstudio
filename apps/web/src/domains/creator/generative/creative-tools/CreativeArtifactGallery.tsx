import { Copy, Download, Layers, Plus, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CREATIVE_BUTTON } from "./CreativeToolOptions";
import { CreativeLayerTransferActions, type CreativeLayersHandoff } from "./CreativeLayerTransferActions";
import type { CreativeArtifact } from "./creative-provider-schema";

interface Props {
  readonly artifacts: readonly CreativeArtifact[];
  readonly originId: string;
  readonly onReuse: (artifact: CreativeArtifact) => void;
  readonly onVideo: (artifact: CreativeArtifact, originId: string) => void;
  readonly onLayer: (artifact: CreativeArtifact, stage: "lineart" | "coloring") => void;
  readonly onLayers?: CreativeLayersHandoff | undefined;
  readonly transferKey?: string | undefined;
}

function downloadCreativeArtifact(artifact: CreativeArtifact): void {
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
  return artifact.kind === "text" ? <ArtifactText artifact={artifact} /> : artifact.kind === "image"
    ? <img ref={image} alt={artifact.name} className="max-h-80 w-full rounded-xl bg-panel object-contain" />
    : <video ref={video} controls muted playsInline preload="metadata" className="max-h-80 w-full rounded-xl bg-panel object-contain" />;
}

function ArtifactText({ artifact }: { readonly artifact: CreativeArtifact }) {
  const bt = useBilingual("studio.creative.caption");
  const [readResult, setReadResult] = useState<{ readonly blob: Blob; readonly text: string; readonly error?: string } | null>(null);
  const [copyResult, setCopyResult] = useState<{ readonly blob: Blob; readonly copied: boolean; readonly error?: string } | null>(null);
  const copySequence = useRef(0);
  useEffect(() => {
    let active = true;
    void artifact.blob.text().then((text) => { if (active) setReadResult({ blob: artifact.blob, text }); }).catch((cause: unknown) => {
      if (active) setReadResult({ blob: artifact.blob, text: "", error: cause instanceof Error ? cause.message : String(cause) });
    });
    return () => { active = false; copySequence.current += 1; };
  }, [artifact.blob]);
  const currentRead = readResult?.blob === artifact.blob ? readResult : null;
  const currentCopy = copyResult?.blob === artifact.blob ? copyResult : null;
  const text = currentRead?.text ?? "";
  const error = currentRead?.error || currentCopy?.error;
  async function copyDescription() {
    const sequence = ++copySequence.current;
    setCopyResult({ blob: artifact.blob, copied: false });
    try {
      const { copyText } = await import("@/shared/lib/copy-text");
      if (sequence !== copySequence.current) return;
      const copied = await copyText(text);
      if (sequence !== copySequence.current) return;
      setCopyResult({ blob: artifact.blob, copied, ...(copied ? {} : { error: bt("복사하지 못했어요. 텍스트 파일을 다운로드해 주세요.", "Could not copy. Download the text file instead.") }) });
    } catch (cause) {
      if (sequence === copySequence.current) setCopyResult({ blob: artifact.blob, copied: false, error: cause instanceof Error ? cause.message : String(cause) });
    }
  }
  return <div className="grid gap-3 rounded-xl bg-panel p-3">
    <p className="text-xs text-fg-3">{bt("이미지에서 추정한 설명이에요. 원래 사용한 프롬프트와 같지는 않을 수 있어요.", "This description is inferred from the image and may differ from the original prompt.")}</p>
    <p className="whitespace-pre-wrap text-sm leading-6 text-fg [overflow-wrap:anywhere]">{text || bt("설명을 읽는 중…", "Reading the description…")}</p>
    <button type="button" className={CREATIVE_BUTTON} disabled={!text} onClick={() => void copyDescription()}><Copy size={15} aria-hidden="true" />{currentCopy?.copied ? bt("복사됨", "Copied") : bt("설명 복사", "Copy description")}</button>
    {error ? <p role="alert" className="text-xs text-fg">{error}</p> : null}
  </div>;
}

export function CreativeArtifactGallery({ artifacts, originId, onReuse, onVideo, onLayer, onLayers, transferKey }: Props) {
  const bt = useBilingual("studio.creative.outputs");
  return <div className="min-w-0 space-y-4">
    {artifacts.some((artifact) => artifact.layerIndex !== undefined) ? <CreativeLayerTransferActions key={JSON.stringify([originId, transferKey])} artifacts={artifacts} onLayers={onLayers} /> : null}
    <ul className="grid min-w-0 gap-4">{artifacts.map((artifact, index) => <li key={artifact.name + ":" + index} className="grid min-w-0 gap-2 rounded-2xl border border-line p-3">
    <ArtifactPreview artifact={artifact} />
    <p className="text-xs text-fg-2 [overflow-wrap:anywhere]">{artifact.layerIndex === undefined ? artifact.name : bt(`레이어 ${artifact.layerIndex + 1} · ${artifact.name}`, `Layer ${artifact.layerIndex + 1} · ${artifact.name}`)} · {(artifact.blob.size / (1024 * 1024)).toFixed(1)} MiB</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={CREATIVE_BUTTON} onClick={() => downloadCreativeArtifact(artifact)}><Download size={15} aria-hidden="true" />{bt("다운로드", "Download")}</button>
      {artifact.kind !== "text" ? <button type="button" className={CREATIVE_BUTTON} onClick={() => onReuse(artifact)}><RefreshCw size={15} aria-hidden="true" />{bt("다음 작업의 참조로", "Use as a reference")}</button> : null}
      {artifact.kind === "video" ? <button type="button" className={CREATIVE_BUTTON} onClick={() => onVideo(artifact, originId)}><Plus size={15} aria-hidden="true" />{bt("영상 편집기로", "Open in video editor")}</button> : artifact.kind === "image" ? <>
        <button type="button" className={CREATIVE_BUTTON} onClick={() => onLayer(artifact, "lineart")}><Layers size={15} aria-hidden="true" />{bt("선화 작업실로", "Continue as line art")}</button>
        <button type="button" className={CREATIVE_BUTTON} onClick={() => onLayer(artifact, "coloring")}><Layers size={15} aria-hidden="true" />{bt("채색 작업실로", "Continue as color")}</button>
      </> : null}
    </div>
  </li>)}</ul></div>;
}
