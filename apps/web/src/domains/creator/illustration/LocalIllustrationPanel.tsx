import { useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { creativeTool } from "../generative/creative-tools/creative-tool-catalog";
import type { RegionRectBounds, WorkbenchDocumentState, WorkbenchLayer } from "../generative/layered-stage-canvas-engine";
import { runLocalIllustrationOperation, type LocalIllustrationResult } from "./illustration-local-operations";
import { IllustrationReceiptPanel } from "./IllustrationReceiptPanel";
import { assertIllustrationDimensions } from "./illustration-raster";
import { captureIllustrationSource, prepareIllustrationLayers } from "./illustration-workbench-bridge";

const tools = { "separate-layers": "layer-separate", "remove-background": "background-remove", upscale: "creative-upscale" } as const;
type Tool = keyof typeof tools;

interface Preview {
  result: LocalIllustrationResult;
  target: RegionRectBounds;
  label: string;
}

export default function LocalIllustrationPanel({ artwork, region, locked, onApply }: {
  artwork: WorkbenchDocumentState;
  region: RegionRectBounds;
  locked: boolean;
  onApply: (layers: readonly WorkbenchLayer[]) => void;
}) {
  const bt = useBilingual("LocalIllustrationPanel");
  const [selectionOnly, setSelectionOnly] = useState(true);
  const [tool, setTool] = useState<Tool>("separate-layers");
  const [factor, setFactor] = useState<2 | 4>(2);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => operation.current?.abort(), []);
  useLayoutEffect(() => { if (locked) operation.current?.abort(); }, [locked]);
  const title = (id: Tool) => {
    const { ko, en } = creativeTool(tools[id]).title;
    return bt(ko, en);
  };

  async function process(apply: boolean) {
    if (operation.current || locked) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError("");
    try {
      if (apply && preview) {
        const layers = await prepareIllustrationLayers(artwork, preview.result, preview.target, preview.label, controller.signal);
        controller.signal.throwIfAborted();
        onApply(layers);
      } else {
        setPreview(null);
        const target: RegionRectBounds = selectionOnly ? { ...region }
          : { kind: "rect", x: 0, y: 0, width: artwork.canvasWidth, height: artwork.canvasHeight };
        assertIllustrationDimensions(target.width, target.height);
        const source = captureIllustrationSource(artwork, target);
        const result = await runLocalIllustrationOperation({ tool, sourceDataUrl: source.dataUrl, signal: controller.signal,
          options: { separateBackground: false, transparentOutput: true, upscaleFactor: factor,
            lightAzimuth: 45, lightElevation: 45, lightStrength: 0.5, shadowStyle: "soft" } });
        controller.signal.throwIfAborted();
        setPreview({ target, result, label: title(tool) });
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : bt("이미지 처리에 실패했어요.", "Image processing failed."));
    } finally {
      operation.current = null;
      setBusy(false);
    }
  }

  const recoveryTarget: RegionRectBounds = selectionOnly ? region : { kind: "rect", x: 0, y: 0, width: artwork.canvasWidth, height: artwork.canvasHeight };
  return <fieldset disabled={locked || busy} aria-busy={busy} className="my-3 flex flex-wrap items-center gap-3 rounded-xl border border-line p-3 text-sm">
    <legend>{bt("기기에서 작화", "On-device illustration")}</legend>
    <label>{bt("입력", "Source")} <select className="min-h-11" value={selectionOnly ? "region" : "canvas"}
      onChange={event => { setSelectionOnly(event.target.value === "region"); setPreview(null); }}>
      <option value="region">{bt("선택 영역", "Selection")}</option><option value="canvas">{bt("현재 원고 전체", "Entire canvas")}</option>
    </select></label>
    <label>{bt("도구", "Tool")} <select className="min-h-11" value={tool}
      onChange={event => { setTool(event.target.value as Tool); setPreview(null); }}>
      {(Object.keys(tools) as Tool[]).map(id => <option key={id} value={id}>{title(id)}</option>)}
    </select></label>
    {tool === "upscale" && <label>{bt("배율", "Scale")} <select className="min-h-11" value={factor}
      onChange={event => { setFactor(event.target.value === "4" ? 4 : 2); setPreview(null); }}>
      <option value="2">2×</option><option value="4">4×</option></select></label>}
    <button className="min-h-11" type="button" onClick={() => void process(false)}>{bt("결과 미리보기", "Preview result")}</button>
    {busy && <span role="status">{bt("이미지 처리 중…", "Processing image…")}</span>}
    {error && <p role="alert">{error}</p>}
    {preview && <div className="w-full">
      <img className="max-h-64 max-w-full object-contain" src={preview.result.previewDataUrl} alt={preview.label} />
      <p>{preview.result.model} · {preview.result.layers.length}{bt("개 레이어", " layers")}</p>
      <p>{bt("적용 위치", "Placement")} ({preview.target.x}, {preview.target.y}) · {preview.target.width} × {preview.target.height} px</p>
      {tool === "upscale" && <a className="inline-flex min-h-11 items-center" download="upscaled.png" href={preview.result.layers[0]?.dataUrl}>{bt("확대한 PNG 저장", "Download enlarged PNG")}</a>}
      <button className="min-h-11 px-3" type="button" onClick={() => void process(true)}>{bt("원고에 새 레이어로 적용", "Apply as new layers")}</button>
    </div>}
    <IllustrationReceiptPanel key={JSON.stringify(recoveryTarget)} locked={locked || busy}
      onApply={async (image, guard) => {
        const layers = await prepareIllustrationLayers(artwork, { layers: [image], model: "fal" }, recoveryTarget, image.name, guard.signal);
        guard.assertCurrent(); onApply(layers);
      }} />
  </fieldset>;
}
