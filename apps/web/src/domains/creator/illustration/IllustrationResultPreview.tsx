import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { downloadIllustrationPng } from "./illustration-result-assets";
import type { IllustrationPreview } from "./use-illustration-tool-runner";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg-2 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45";

export function IllustrationResultPreview({ preview, busy, stale, applied, onApply, onUseSource, onError }: {
  readonly preview: IllustrationPreview;
  readonly busy: boolean;
  readonly stale: boolean;
  readonly applied: boolean;
  readonly onApply: () => void;
  readonly onUseSource: (dataUrl: string) => void;
  readonly onError: (error: string) => void;
}) {
  const bt = useBilingual("IllustrationResultPreview");
  const [compare, setCompare] = useState(false);
  const [split, setSplit] = useState(50);
  const result = preview.result;
  const image = result.previewDataUrl ?? result.layers[0]?.dataUrl;
  const download = (dataUrl: string, name: string) => {
    void downloadIllustrationPng(dataUrl, name).catch((cause: unknown) => onError(cause instanceof Error ? cause.message : bt("PNG를 저장하지 못했어요.", "Could not save the PNG.")));
  };

  return <section aria-label={bt("작화 결과 미리보기", "Illustration result preview")} className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-semibold text-fg">{bt("결과 미리보기", "Result preview")}</h4>
      {preview.sourceDataUrl ? <button type="button" className={BUTTON} aria-pressed={compare} onClick={() => setCompare((old) => !old)}>
        {bt("원본과 비교", "Compare with source")}</button> : null}
    </div>
    {image ? <div className="relative isolate aspect-[4/3] max-h-96 w-full overflow-hidden rounded-xl border border-line bg-white">
      <img src={image} alt={bt("처리된 작화 결과", "Processed illustration")} className="size-full object-contain" />
      {compare && preview.sourceDataUrl ? <div className="absolute inset-0 bg-white" style={{ clipPath: "inset(0 " + (100 - split) + "% 0 0)" }}>
        <img src={preview.sourceDataUrl} alt={bt("처리 전 원본", "Original illustration")} className="size-full object-contain" />
      </div> : null}
    </div> : null}
    {compare ? <label className="flex items-center gap-3 text-xs text-fg-2">
      <span>{bt("원본 비율", "Source portion")}</span>
      <input type="range" min={0} max={100} value={split} onChange={(event) => setSplit(Number(event.target.value))} className="min-h-11 min-w-0 flex-1 accent-accent" />
      <span>{split}%</span>
    </label> : null}
    <p className="text-xs leading-5 text-fg-2">{result.layers.length}{bt("개 레이어", " layers")} · {result.model}</p>
    {result.note ? <p className="text-xs leading-5 text-fg-2">{result.note}</p> : null}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON + " border-accent text-fg"} disabled={busy || stale || applied} onClick={onApply}>
        {applied ? bt("레이어에 적용됨", "Applied to layers") : bt("원고에 레이어로 적용", "Apply as artwork layers")}</button>
      {image ? <>
        <button type="button" className={BUTTON} onClick={() => download(image, preview.label)}>{bt("결과 PNG 저장", "Save result PNG")}</button>
        <button type="button" className={BUTTON} disabled={busy} onClick={() => onUseSource(image)}>{bt("이 결과로 계속", "Continue with this result")}</button>
      </> : null}
    </div>
    {stale && !applied ? <p role="status" className="text-xs leading-5 text-fg-2">{bt("원고가 변경되어 이 결과를 바로 적용할 수 없어요. PNG로 저장하거나 다음 작업의 원본으로 사용할 수 있어요.", "The artwork changed. Save this result as a PNG or use it as the source for another operation.")}</p> : null}
    {result.layers.length > 1 ? <div className="flex flex-wrap gap-2" aria-label={bt("레이어별 PNG 저장", "Save individual layer PNGs")}>
      {result.layers.map((layer, index) => <button key={index} type="button" className={BUTTON} onClick={() => download(layer.dataUrl, layer.name)}>
        {layer.name} PNG</button>)}
    </div> : null}
  </section>;
}
