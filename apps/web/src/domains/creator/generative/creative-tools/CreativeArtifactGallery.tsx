import { Copy, Download, Layers, PenTool, Plus, RefreshCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CREATIVE_BUTTON } from "./CreativeToolOptions";
import { CreativeLayerTransferActions, type CreativeLayersHandoff } from "./CreativeLayerTransferActions";
import type { CreativeArtifact } from "./creative-provider-schema";

interface Props {
  readonly artifacts: readonly CreativeArtifact[];
  readonly originId: string;
  readonly onBoard?: ((artifact: CreativeArtifact) => void) | undefined;
  readonly onReuse?: ((artifact: CreativeArtifact) => void) | undefined;
  readonly onComicImage?: ((artifact: CreativeArtifact) => void) | undefined;
  readonly onVideo?: ((artifact: CreativeArtifact, originId: string) => void) | undefined;
  readonly onLayer?: ((artifact: CreativeArtifact, stage: "lineart" | "coloring") => void) | undefined;
  readonly onLayers?: CreativeLayersHandoff | undefined;
  readonly transferKey?: string | undefined;
  readonly onLineart?: ((artifact: CreativeArtifact) => void) | undefined;
  readonly onUseDescription?: ((text: string) => void) | undefined;
}

function downloadCreativeArtifact(artifact: CreativeArtifact): void {
  const url = URL.createObjectURL(artifact.blob);
  const link = document.createElement("a"); link.href = url; link.download = artifact.name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function ArtifactPreview({ artifact, onUseDescription }: Pick<Props, "onUseDescription"> & { readonly artifact: CreativeArtifact }) {
  const image = useRef<HTMLImageElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = artifact.kind === "image" ? image.current : video.current;
    if (!element) return;
    const url = URL.createObjectURL(artifact.blob); element.src = url;
    return () => { element.removeAttribute("src"); if (element instanceof HTMLVideoElement) element.load(); URL.revokeObjectURL(url); };
  }, [artifact]);
  return artifact.kind === "text" ? <ArtifactText artifact={artifact} onUseDescription={onUseDescription} /> : artifact.kind === "image"
    ? <img ref={image} alt={artifact.name} className="max-h-80 w-full rounded-xl bg-panel object-contain" />
    : <video ref={video} controls muted playsInline preload="metadata" className="max-h-80 w-full rounded-xl bg-panel object-contain" />;
}

function ArtifactText({ artifact, onUseDescription }: Pick<Props, "onUseDescription"> & { readonly artifact: CreativeArtifact }) {
  const bt = useBilingual("studio.creative.caption");
  const [readResult, setReadResult] = useState<{ readonly blob: Blob; readonly text: string; readonly error?: string } | null>(null);
  const [copyResult, setCopyResult] = useState<{ readonly blob: Blob; readonly copied: boolean; readonly error?: string } | null>(null);
  const copyRequest = useRef<AbortController | null>(null);
  // 다른 결과나 대본으로 이동한 뒤 옛 설명을 다시 복사하지 않는다.
  useLayoutEffect(() => () => copyRequest.current?.abort(), [artifact.blob]);
  useEffect(() => {
    let active = true;
    void artifact.blob.text().then((text) => { if (active) setReadResult({ blob: artifact.blob, text }); }).catch((cause: unknown) => {
      if (active) setReadResult({ blob: artifact.blob, text: "", error: cause instanceof Error ? cause.message : String(cause) });
    });
    return () => { active = false; };
  }, [artifact.blob]);
  const currentRead = readResult?.blob === artifact.blob ? readResult : null;
  const currentCopy = copyResult?.blob === artifact.blob ? copyResult : null;
  const text = currentRead?.text ?? "";
  const description = text.trim();
  const error = currentRead?.error || currentCopy?.error;
  async function copyDescription() {
    copyRequest.current?.abort();
    const request = new AbortController();
    copyRequest.current = request;
    setCopyResult({ blob: artifact.blob, copied: false });
    try {
      const copied = await copyText(text, request.signal);
      if (request.signal.aborted) return;
      setCopyResult({ blob: artifact.blob, copied, ...(copied ? {} : { error: bt("복사하지 못했어요. 텍스트 파일을 다운로드해 주세요.", "Could not copy. Download the text file instead.") }) });
    } catch (cause) {
      if (!request.signal.aborted) setCopyResult({ blob: artifact.blob, copied: false, error: cause instanceof Error ? cause.message : String(cause) });
    }
  }
  return <div className="grid gap-3 rounded-xl bg-panel p-3">
    <p className="text-xs text-fg-3">{bt("이미지에서 추정한 설명이에요. 원래 사용한 프롬프트와 같지는 않을 수 있어요.", "This description is inferred from the image and may differ from the original prompt.")}</p>
    <p className="whitespace-pre-wrap text-sm leading-6 text-fg [overflow-wrap:anywhere]">{text || bt("설명을 읽는 중…", "Reading the description…")}</p>
    <div className="flex min-w-0 flex-wrap gap-2">
      {onUseDescription ? <button type="button" className={CREATIVE_BUTTON} disabled={!description} onClick={() => onUseDescription(description)}>{bt("이미지 프롬프트에 추가", "Add to image prompt")}</button> : null}
      <button type="button" className={CREATIVE_BUTTON} disabled={!text} onClick={() => void copyDescription()}><Copy size={15} aria-hidden="true" />{currentCopy?.copied ? bt("복사됨", "Copied") : bt("설명 복사", "Copy description")}</button>
    </div>
    {error ? <p role="alert" className="text-xs text-fg">{error}</p> : null}
  </div>;
}

export function CreativeArtifactGallery({ artifacts, originId, onBoard, onReuse, onComicImage, onVideo, onLayer, onLayers, transferKey, onLineart, onUseDescription }: Props) {
  const bt = useBilingual("studio.creative.outputs");
  return <div className="min-w-0 space-y-4">
    {artifacts.some((artifact) => artifact.layerIndex !== undefined) ? <CreativeLayerTransferActions key={JSON.stringify([originId, transferKey])} artifacts={artifacts} onLayers={onLayers} /> : null}
    <ul className="grid min-w-0 gap-4">{artifacts.map((artifact, index) => <li key={artifact.name + ":" + index} className="grid min-w-0 gap-2 rounded-2xl border border-line p-3">
    <ArtifactPreview artifact={artifact} onUseDescription={onUseDescription} />
    <p className="text-xs text-fg-2 [overflow-wrap:anywhere]">{artifact.layerIndex === undefined ? artifact.name : bt(`레이어 ${artifact.layerIndex + 1} · ${artifact.name}`, `Layer ${artifact.layerIndex + 1} · ${artifact.name}`)} · {(artifact.blob.size / (1024 * 1024)).toFixed(1)} MiB</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={CREATIVE_BUTTON} onClick={() => downloadCreativeArtifact(artifact)}><Download size={15} aria-hidden="true" />{bt("다운로드", "Download")}</button>
      {artifact.kind === "image" && onComicImage ? <button type="button" className={CREATIVE_BUTTON} onClick={()=>onComicImage(artifact)}>{bt("컷 후보로 검토","Review for a panel")}</button> : null}
      {artifact.kind !== "text" && onReuse ? <button type="button" className={CREATIVE_BUTTON} onClick={() => onReuse(artifact)}><RefreshCw size={15} aria-hidden="true" />{bt("다음 작업의 참조로", "Use as a reference")}</button> : null}
      {artifact.kind === "video" && onVideo ? <button type="button" className={CREATIVE_BUTTON} onClick={() => onVideo(artifact, originId)}><Plus size={15} aria-hidden="true" />{bt("영상 편집기로", "Open in video editor")}</button> : artifact.kind === "image" ? <>
        {onBoard ? <button type="button" className={CREATIVE_BUTTON} onClick={() => onBoard(artifact)}><Plus size={15} aria-hidden="true" />{bt("창작 보드로", "Send to board")}</button> : null}
        {onLayer ? <button type="button" className={CREATIVE_BUTTON} onClick={() => onLayer(artifact, "lineart")}><Layers size={15} aria-hidden="true" />{bt("선화 작업실로", "Continue as line art")}</button> : null}
        {onLayer ? <button type="button" className={CREATIVE_BUTTON} onClick={() => onLayer(artifact, "coloring")}><Layers size={15} aria-hidden="true" />{bt("채색 작업실로", "Continue as color")}</button> : null}
        <button type="button" className={CREATIVE_BUTTON} disabled={!onLineart} onClick={() => onLineart?.(artifact)}><PenTool size={15} aria-hidden="true" />{bt("편집 가능한 선화로 보내기", "Send for editable line art tracing")}</button>
      </> : null}
    </div>
    {artifact.kind === "image" ? <p className="text-xs leading-5 text-fg-3">{onLineart ? bt("기존 원고를 고른 뒤 현재 페이지에서 단색 선화로 트레이싱해요.", "Choose an existing manuscript, then trace single-color line art on its current page.") : bt("선화 전달은 로그인한 계정에서 사용할 수 있어요. 원본은 다운로드할 수 있어요.", "Sign in to hand off line art. The original remains available to download.")}</p> : null}
  </li>)}</ul></div>;
}
