import { useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { creativeTool } from "../generative/creative-tools/creative-tool-catalog";
import type { RegionRectBounds, WorkbenchDocumentState, WorkbenchLayer } from "../generative/layered-stage-canvas-engine";
import { runLocalIllustrationOperation, type LocalIllustrationOptions, type LocalIllustrationResult } from "./illustration-local-operations";
import { IllustrationReceiptPanel } from "./IllustrationReceiptPanel";
import { assertIllustrationDimensions } from "./illustration-raster";
import { captureIllustrationSource, prepareIllustrationLayers } from "./illustration-workbench-bridge";

const tools = {
  "separate-layers": "layer-separate",
  "remove-background": "background-remove",
  upscale: "creative-upscale",
  shading: null,
  "blue-sketch": null,
  "clean-lineart": null,
} as const;
type Tool = keyof typeof tools;
const QUICK_ACTION_BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

const lightSliders = [
  { key: "lightAzimuth", ko: "광원 방향", en: "Light direction", max: 360, step: 5, unit: "°" },
  { key: "lightElevation", ko: "광원 높이", en: "Light elevation", max: 90, step: 5, unit: "°" },
  { key: "lightStrength", ko: "광원 세기", en: "Light intensity", max: 1, step: 0.05, unit: "" },
] as const;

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
  const [options, setOptions] = useState<LocalIllustrationOptions>({
    separateBackground: false, transparentOutput: true, upscaleFactor: 2,
    lightAzimuth: 45, lightElevation: 45, lightStrength: 0.5, shadowStyle: "soft",
  });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef<AbortController | null>(null);
  const target: RegionRectBounds = selectionOnly ? region
    : { kind: "rect", x: 0, y: 0, width: artwork.canvasWidth, height: artwork.canvasHeight };
  const { x, y, width, height } = target;
  useLayoutEffect(() => {
    setPreview(null);
    return () => operation.current?.abort();
  }, [x, y, width, height]);
  useLayoutEffect(() => { if (locked) operation.current?.abort(); }, [locked]);
  const title = (id: Tool) => {
    if (id === "shading") return bt("명암 넣기", "Add shading");
    if (id === "blue-sketch") return bt("청색 스케치", "Blue sketch");
    if (id === "clean-lineart") return bt("청색 제거 선화", "Clean line art");
    const catalogId = tools[id];
    const { ko, en } = creativeTool(catalogId).title;
    return bt(ko, en);
  };

  function changeOptions(patch: Partial<LocalIllustrationOptions>) {
    setOptions(previous => ({ ...previous, ...patch }));
    setPreview(null);
    setError("");
  }

  async function process(apply: boolean, overrideTool?: Tool) {
    if (operation.current || locked) return;
    const activeTool = overrideTool ?? tool;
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
        assertIllustrationDimensions(target.width, target.height);
        const source = captureIllustrationSource(artwork, target);
        const result = await runLocalIllustrationOperation({ tool: activeTool, sourceDataUrl: source.dataUrl, options, signal: controller.signal });
        controller.signal.throwIfAborted();
        setPreview({ target, result, label: title(activeTool) });
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : bt("이미지 처리에 실패했어요.", "Image processing failed."));
    } finally {
      operation.current = null;
      setBusy(false);
    }
  }

  const recoveryTarget = target;
  return <fieldset disabled={locked || busy} aria-busy={busy} className="my-3 flex flex-wrap items-center gap-3 rounded-xl border border-line p-3 text-sm [word-break:keep-all]">
    <legend>{bt("기기에서 작화", "On-device illustration")}</legend>
    <div className="flex w-full flex-wrap gap-2">
      <button className={QUICK_ACTION_BUTTON} type="button" onClick={() => { setTool("blue-sketch"); void process(false, "blue-sketch"); }}>
        {bt("청색 스케치 변환", "Convert to blue sketch")}
      </button>
      <button className={QUICK_ACTION_BUTTON} type="button" onClick={() => { setTool("clean-lineart"); void process(false, "clean-lineart"); }}>
        {bt("청색 제거 선화 정리", "Clean line art (remove blue)")}
      </button>
    </div>
    <label>{bt("입력", "Source")} <select className="min-h-11" value={selectionOnly ? "region" : "canvas"}
      onChange={event => { setSelectionOnly(event.target.value === "region"); setPreview(null); }}>
      <option value="region">{bt("선택 영역", "Selection")}</option><option value="canvas">{bt("현재 원고 전체", "Entire canvas")}</option>
    </select></label>
    <label>{bt("도구", "Tool")} <select className="min-h-11" value={tool}
      onChange={event => { setTool(event.target.value as Tool); setPreview(null); }}>
      {(Object.keys(tools) as Tool[]).map(id => <option key={id} value={id}>{title(id)}</option>)}
    </select></label>
    {tool === "separate-layers" && <label className="inline-flex min-h-11 items-center gap-2">
      <input type="checkbox" checked={options.separateBackground}
        onChange={event => changeOptions({ separateBackground: event.target.checked })} />
      {bt("인물·배경 함께 분리", "Separate foreground and background")}
    </label>}
    {tool === "upscale" && <label>{bt("배율", "Scale")} <select className="min-h-11" value={options.upscaleFactor}
      onChange={event => changeOptions({ upscaleFactor: event.target.value === "4" ? 4 : 2 })}>
      <option value="2">2×</option><option value="4">4×</option></select></label>}
    {tool === "shading" && <div className="flex w-full flex-wrap items-end gap-3">
      {lightSliders.map(({ key, ko, en, max, step, unit }) => <label key={key} className="grid">
        <span>{bt(ko, en)}</span>
        <span aria-hidden="true">{options[key]}{unit}</span>
        <input type="range" className="min-h-11 w-full" min={0} max={max} step={step} value={options[key]}
          onChange={event => changeOptions({ [key]: event.target.valueAsNumber })} />
      </label>)}
      <label>{bt("그림자 표현", "Shadow style")} <select className="min-h-11" value={options.shadowStyle}
        onChange={event => changeOptions({ shadowStyle: event.target.value === "cel" ? "cel" : "soft" })}>
        <option value="soft">{bt("부드러운 명암", "Soft shading")}</option>
        <option value="cel">{bt("셀 명암", "Cel shading")}</option>
      </select></label>
      <p className="w-full text-fg-3">{bt("그림의 실루엣을 기준으로 명암을 계산해요.", "Shading is calculated from the artwork silhouette.")}</p>
    </div>}
    <button className="min-h-11" type="button" onClick={() => void process(false)}>{bt("결과 미리보기", "Preview result")}</button>
    {busy && <span role="status">{bt("이미지 처리 중…", "Processing image…")}</span>}
    {error && <p role="alert">{error}</p>}
    {preview && <div className="w-full">
      <img className="max-h-64 max-w-full object-contain" src={preview.result.previewDataUrl} alt={preview.label} />
      <p>{preview.result.model} · {preview.result.layers.length}{bt("개 레이어", " layers")}</p>
      <p>{bt("적용 위치", "Placement")} ({preview.target.x}, {preview.target.y}) · {preview.target.width} × {preview.target.height} px</p>
      {tool === "upscale" && <a className="inline-flex min-h-11 items-center" download="upscaled.png" href={preview.result.layers[0]?.dataUrl}>{bt("확대한 PNG 저장", "Download enlarged PNG")}</a>}
      {tool !== "upscale" && <details>
        <summary className="min-h-11 cursor-pointer content-center">{bt("레이어별 PNG 저장", "Download individual layers as PNG")}</summary>
        <ul className="flex flex-wrap gap-x-3">{preview.result.layers.map(layer => <li key={layer.name}>
          <a className="inline-flex min-h-11 items-center underline" download={layer.name + ".png"} href={layer.dataUrl}>{layer.name} PNG</a>
        </li>)}</ul>
      </details>}
      <button className="min-h-11 px-3" type="button" onClick={() => void process(true)}>{bt("원고에 새 레이어로 적용", "Apply as new layers")}</button>
    </div>}
    <IllustrationReceiptPanel key={JSON.stringify(recoveryTarget)} locked={locked || busy}
      onApply={async (image, guard) => {
        const layers = await prepareIllustrationLayers(artwork, { layers: [image], model: "fal" }, recoveryTarget, image.name, guard.signal);
        guard.assertCurrent(); onApply(layers);
      }} />
  </fieldset>;
}
