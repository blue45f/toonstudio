import { ArrowDown, ArrowUp, Eye, EyeOff, Folder, Layers, Wand2 } from "lucide-react";

import type { LayeredDrawingStage } from "@toonstudio/contracts/layered-stage-pipeline";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { MOOD_LIGHTING_PALETTES, type MoodLightingId, type WorkbenchLayer } from "./layered-stage-canvas-engine";
import { canMoveWorkbenchLayer, layerDepth } from "./layered-stage-layer-tree";

export type RegionGenerationMode = "lineart" | "coloring" | "lineart-and-coloring" | "background";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

export interface LayeredStageLayerDockProps {
  readonly layers: readonly WorkbenchLayer[];
  readonly activeLayerId: string;
  readonly sceneInstruction: string;
  readonly moodId: MoodLightingId;
  readonly locked: boolean;
  readonly generationDisabledReason: string | null;
  readonly onSceneInstructionChange: (value: string) => void;
  readonly onMoodChange: (moodId: MoodLightingId) => void;
  readonly onGenerateRegion: (mode: RegionGenerationMode) => void;
  readonly onSelectLayer: (layerId: string, stage: LayeredDrawingStage) => void;
  readonly onToggleVisibility: (layerId: string) => void;
  readonly onMoveLayer: (index: number, delta: -1 | 1) => void;
  readonly onChangeLayerOpacity: (layerId: string, opacity: number) => void;
}

export function LayeredStageLayerDock(props: LayeredStageLayerDockProps) {
  const bt = useBilingual("LayeredStageLayerDock");
  const disabled = props.locked || props.generationDisabledReason !== null;
  const modes: readonly { readonly id: RegionGenerationMode; readonly label: string }[] = [
    { id: "lineart", label: bt("선화 생성 (1장)", "Generate line art (1 image)") },
    { id: "coloring", label: bt("채색 생성 (1장)", "Generate color (1 image)") },
    { id: "lineart-and-coloring", label: bt("선화+채색 동시 (2장)", "Line art and color (2 images)") },
    { id: "background", label: bt("영역 배경 추가 (1장)", "Generate background (1 image)") },
  ];
  return (
    <aside className="min-w-0 rounded-2xl bg-panel p-3.5" aria-label={bt("레이어와 영역 생성", "Layers and region generation")}>
      <div className="space-y-3 border-b border-line pb-4">
        <h3 className="text-sm font-bold text-fg">{bt("선택 영역 AI 생성", "Generate within the selected region")}</h3>
        <label className="block space-y-1 text-xs text-fg-2">
          <span>{bt("장면별 연출 및 의상·배경 요청사항", "Scene, clothing and background instructions")}</span>
          <textarea value={props.sceneInstruction} maxLength={1400} rows={3} disabled={props.locked}
            onChange={(event) => props.onSceneInstructionChange(event.target.value)}
            className="w-full rounded-xl border border-line bg-card px-3 py-2 leading-5 text-fg focus-visible:outline-2 focus-visible:outline-accent" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-fg-2">
          <span>{bt("조명·배경 분위기", "Lighting and atmosphere")}</span>
          <select value={props.moodId} disabled={props.locked}
            onChange={(event) => {
              const selected = MOOD_LIGHTING_PALETTES.find((mood) => mood.id === event.target.value);
              if (selected) props.onMoodChange(selected.id);
            }}
            className="min-h-11 rounded-xl border border-line bg-card px-2 text-fg">
            {MOOD_LIGHTING_PALETTES.map((mood) => <option key={mood.id} value={mood.id}>{bt(mood.labelKo, mood.labelEn)}</option>)}
          </select>
        </label>
        <p className="text-xs leading-5 text-fg-2">
          {bt("제공자의 기본 품질을 사용해요. 결과는 별도 레이어로 추가되며 서버가 확인한 전달 내역만 표시해요.",
            "Uses the provider's default quality. Delivered images become separate layers with server-verified results.")}
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {modes.map((mode) => (
            <button key={mode.id} type="button" className={BUTTON} disabled={disabled}
              onClick={() => props.onGenerateRegion(mode.id)} title={props.generationDisabledReason ?? undefined}>
              <Wand2 size={14} aria-hidden="true" />{mode.label}
            </button>
          ))}
        </div>
        {props.generationDisabledReason ? <p className="text-xs leading-5 text-fg-2">{props.generationDisabledReason}</p> : null}
      </div>
      <h3 className="my-3 flex items-center gap-2 text-sm font-bold text-fg">
        <Layers size={16} aria-hidden="true" />
        {bt("분리 레이어", "Separate layers")} ({props.layers.filter((layer) => layer.kind === "raster").length})
      </h3>
      <ol className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
        {props.layers.map((layer, index) => {
          const depth = layerDepth(layer, props.layers);
          return (
            <li key={layer.id} className={cn("min-w-0 rounded-xl border p-2",
              layer.id === props.activeLayerId ? "border-accent bg-accent-soft" : "border-line bg-card")}
              style={{ marginInlineStart: Math.min(depth, 4) * 8 }}>
              <div className="flex min-w-0 gap-1">
                <button type="button" className={BUTTON} disabled={props.locked}
                  aria-label={layer.name + (layer.visible ? bt(" 숨기기", " Hide") : bt(" 표시", " Show"))}
                  onClick={() => props.onToggleVisibility(layer.id)}>
                  {layer.visible ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
                </button>
                <button type="button" disabled={props.locked} aria-pressed={props.activeLayerId === layer.id}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-1 rounded-lg px-1 text-left text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent"
                  onClick={() => props.onSelectLayer(layer.id, layer.stage)}>
                  {layer.kind === "folder" ? <Folder size={14} className="shrink-0" aria-hidden="true" /> : null}
                  <span className="break-words">{layer.name}</span>
                </button>
              </div>
              <div className="mt-1 flex items-center gap-1">
                <label className="min-w-0 flex-1 text-xs text-fg-2">
                  <span className="sr-only">{layer.name + bt(" 불투명도", " opacity")}</span>
                  <input type="range" min={0} max={100} value={Math.round(layer.opacity * 100)}
                    disabled={props.locked} className="min-h-11 w-full accent-accent"
                    onChange={(event) => props.onChangeLayerOpacity(layer.id, Number(event.target.value) / 100)} />
                </label>
                <span className="w-9 text-right text-xs tabular-nums text-fg-2">{Math.round(layer.opacity * 100)}%</span>
                <button type="button" className={BUTTON} disabled={props.locked || !canMoveWorkbenchLayer(props.layers, index, -1)}
                  aria-label={layer.name + bt(" 위로", " Move up")} onClick={() => props.onMoveLayer(index, -1)}>
                  <ArrowUp size={14} aria-hidden="true" />
                </button>
                <button type="button" className={BUTTON} disabled={props.locked || !canMoveWorkbenchLayer(props.layers, index, 1)}
                  aria-label={layer.name + bt(" 아래로", " Move down")} onClick={() => props.onMoveLayer(index, 1)}>
                  <ArrowDown size={14} aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
