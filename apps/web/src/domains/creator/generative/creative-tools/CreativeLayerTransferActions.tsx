import { Download, Layers, LoaderCircle, Square } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CREATIVE_BUTTON, CREATIVE_FIELD } from "./CreativeToolOptions";
import type { CreativeLayerOrder } from "./creative-layer-document";
import type { CreativeArtifact } from "./creative-provider-schema";

export type CreativeLayersHandoff = (file: File, signal: AbortSignal) => Promise<void>;
interface Props {
  readonly artifacts: readonly CreativeArtifact[];
  readonly onLayers?: CreativeLayersHandoff | undefined;
}
interface ResultState {
  readonly artifacts: readonly CreativeArtifact[];
  readonly busy: boolean;
  readonly error: string;
  readonly notice: string;
}

export function CreativeLayerTransferActions({ artifacts, onLayers }: Props) {
  const bt = useBilingual("studio.creative.layerTransfer");
  const id = useId();
  const [order, setOrder] = useState<CreativeLayerOrder>("first-at-bottom");
  const [result, setResult] = useState<ResultState | null>(null);
  const active = useRef<AbortController | null>(null);
  const currentArtifacts = useRef(artifacts); currentArtifacts.current = artifacts;
  useLayoutEffect(() => () => { active.current?.abort(); active.current = null; }, [artifacts]);
  const currentResult = result?.artifacts === artifacts ? result : null;
  const busy = currentResult?.busy === true;

  async function prepare(target: "download" | "workbench") {
    if (active.current || target === "workbench" && !onLayers) return;
    const controller = new AbortController(); active.current = controller;
    const current = () => active.current === controller && !controller.signal.aborted && currentArtifacts.current === artifacts;
    setResult({ artifacts, busy: true, error: "", notice: "" });
    try {
      const { createCreativeLayerPsd } = await import("./creative-layer-document");
      controller.signal.throwIfAborted();
      const file = await createCreativeLayerPsd(artifacts, order, controller.signal);
      if (!current()) return;
      if (target === "workbench" && onLayers) {
        await onLayers(file, controller.signal);
      } else {
        const url = URL.createObjectURL(file);
        try {
          const link = document.createElement("a"); link.href = url; link.download = file.name; link.click();
        } finally { window.setTimeout(() => URL.revokeObjectURL(url), 30_000); }
      }
      if (current()) setResult({ artifacts, busy: false, error: "", notice: target === "workbench"
        ? bt("레이어 작업실에 가져오기를 준비했어요. 작업실에서 적용할 수 있어요.", "Prepared a layered import. Apply it in the layer workbench.")
        : bt("레이어 PSD 다운로드를 요청했어요. 개별 원본은 작업 기록에 그대로 있어요.", "Requested the layered PSD download. Individual originals remain in the job history.") });
    } catch (cause) {
      if (current()) setResult(cause instanceof Error && cause.name === "AbortError"
        ? { artifacts, busy: false, error: "", notice: bt("파일 전달을 중단했어요. 원본 결과는 그대로 있어요.", "Stopped transferring the file. Originals are unchanged.") }
        : { artifacts, busy: false, notice: "", error: cause instanceof Error ? cause.message : String(cause) });
    } finally { if (active.current === controller) active.current = null; }
  }

  return <section aria-label={bt("분리한 레이어 함께 사용", "Use separated layers together")} className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3">
    <h3 className="flex items-center gap-2 font-semibold text-fg"><Layers size={18} aria-hidden="true" />{bt("레이어 함께 사용", "Use layers together")}</h3>
    <label htmlFor={id} className="grid gap-1.5 text-xs font-semibold text-fg-2">{bt("레이어 겹침 순서", "Layer stacking order")}
      <select id={id} className={CREATIVE_FIELD} value={order} disabled={busy} onChange={(event) => {
        const next = event.target.value;
        if (next === "first-at-bottom" || next === "first-at-top") { setOrder(next); setResult(null); }
      }}>
        <option value="first-at-bottom">{bt("레이어 1을 맨 아래에", "Layer 1 at the bottom")}</option>
        <option value="first-at-top">{bt("레이어 1을 맨 위에", "Layer 1 at the top")}</option>
      </select>
    </label>
    <p className="text-xs leading-5 text-fg-2 [overflow-wrap:anywhere]">{bt("같은 크기의 결과를 8비트 이미지 레이어로 묶어요. 원본 크기와 투명도를 유지하며 자동 확대·축소하지 않아요. 겹침 순서는 직접 선택할 수 있어요.", "Combine matching-size outputs as 8-bit image layers, keeping dimensions and transparency without resizing. Choose the stacking order.")}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={CREATIVE_BUTTON} disabled={busy} onClick={() => void prepare("download")}><Download size={15} aria-hidden="true" />{bt("전체 레이어 PSD", "Download layered PSD")}</button>
      {onLayers ? <button type="button" className={CREATIVE_BUTTON} disabled={busy} onClick={() => void prepare("workbench")}><Layers size={15} aria-hidden="true" />{bt("레이어 작업실로", "Open layers in workbench")}</button> : null}
      {busy ? <button type="button" className={CREATIVE_BUTTON} onClick={() => {
        active.current?.abort(); active.current = null;
        setResult({ artifacts, busy: false, error: "", notice: bt("파일 만들기를 중단했어요. 원본 결과는 그대로 있어요.", "Stopped preparing the file. Originals are unchanged.") });
      }}><Square size={15} aria-hidden="true" />{bt("파일 만들기 중단", "Stop preparing file")}</button> : null}
    </div>
    {busy ? <p role="status" className="flex items-center gap-2 text-sm text-fg-2"><LoaderCircle size={15} aria-hidden="true" className="motion-safe:animate-spin" />{bt("레이어 파일을 만드는 중…", "Preparing layers…")}</p> : null}
    {currentResult?.notice ? <p role="status" className="text-sm leading-6 text-fg-2">{currentResult.notice}</p> : null}
    {currentResult?.error ? <p role="alert" className="text-sm leading-6 text-fg [overflow-wrap:anywhere]">{currentResult.error}</p> : null}
  </section>;
}
