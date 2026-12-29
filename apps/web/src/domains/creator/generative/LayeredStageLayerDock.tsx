import { ArrowDown, ArrowUp, Eye, EyeOff, Folder, Layers, Wand2 } from "lucide-react";
import { Suspense, useRef, useState } from "react";

import type { LayeredDrawingStage } from "@toonstudio/contracts/layered-stage-pipeline";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import { StudioDetailSection } from "../components/StudioDetailSection";

import { LayeredStageLayerThumbnail } from "./LayeredStageLayerThumbnail";
import type { LayeredStageDescriptionSource } from "./LayeredStageDescriptionHandoff";
import { MOOD_LIGHTING_PALETTES, type MoodLightingId, type WorkbenchLayer } from "./layered-stage-canvas-engine";
import { canMoveWorkbenchLayer, layerDepth } from "./layered-stage-layer-tree";

export type RegionGenerationMode = "sketch" | "lineart" | "coloring" | "lineart-and-coloring" | "background" | "crowd";
const DescriptionHandoff = lazyRetry(
  () => import("./LayeredStageDescriptionHandoff"),
  "LayeredStageDescriptionHandoff",
);
const SCENE_INSTRUCTION_LIMIT = 1400;
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

export interface LayeredStageLayerDockProps {
  readonly layers: readonly WorkbenchLayer[];
  readonly activeLayerId: string;
  readonly sceneInstruction: string;
  readonly descriptionSource?: LayeredStageDescriptionSource | undefined;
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
  const prompt = useRef<HTMLTextAreaElement>(null);
  const [descriptionDocument, setDescriptionDocument] = useState<string>();
  const source = props.descriptionSource;
  const descriptionOpen = source !== undefined && descriptionDocument === source.documentIdentity;

  function appendDescription(description: string) {
    if (props.locked || !source?.isCurrent()) return;
    const current = props.sceneInstruction;
    const alreadyAdded = current === description || current.endsWith("\n\n" + description);
    const next = alreadyAdded ? current : current.trim() ? current + "\n\n" + description : description;
    if (next.length > SCENE_INSTRUCTION_LIMIT) {
      return bt("설명을 더하면 지시문이 1,400자를 넘어요. 기존 글을 줄여 주세요.", "Adding the description would exceed 1,400 characters. Shorten the current instructions.");
    }
    if (!alreadyAdded) props.onSceneInstructionChange(next);
    prompt.current?.focus();
  }

  const modes: readonly { readonly id: RegionGenerationMode; readonly label: string }[] = [
    { id: "sketch", label: bt("스케치 초안 (1장)", "Sketch draft (1 image)") },
    { id: "lineart", label: bt("선화 생성 (1장)", "Generate line art (1 image)") },
    { id: "coloring", label: bt("채색 생성 (1장)", "Generate color (1 image)") },
    { id: "lineart-and-coloring", label: bt("선화+채색 동시 (2장)", "Line art and color (2 images)") },
    { id: "background", label: bt("영역 배경 추가 (1장)", "Generate background (1 image)") },
    { id: "crowd", label: bt("영역 군중 추가 (1장)", "Generate crowd (1 image)") },
  ];
  return (
    <aside className="min-w-0 rounded-2xl bg-panel p-3.5 [word-break:keep-all]" aria-label={bt("레이어와 영역 생성", "Layers and region generation")}>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-fg">
        <Layers size={16} aria-hidden="true" />
        {bt("레이어", "Layers")} ({props.layers.filter((layer) => layer.kind === "raster").length})
      </h3>
      <ol className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
        {props.layers.map((layer, index) => {
          const depth = layerDepth(layer, props.layers);
          return (
            <li key={layer.id} className={cn("min-w-0 rounded-xl p-1.5",
              layer.id === props.activeLayerId ? "bg-accent-soft ring-1 ring-inset ring-accent" : "hover:bg-raised")}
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
                  {layer.kind === "folder" ? <Folder size={20} className="mx-2 shrink-0" aria-hidden="true" />
                    : <LayeredStageLayerThumbnail layer={layer} />}
                  <span className="break-words">{layer.name}</span>
                </button>
              </div>
              {layer.id === props.activeLayerId ? <div className="mt-1 flex items-center gap-1">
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
              </div> : null}
            </li>
          );
        })}
      </ol>
      <StudioDetailSection title={bt("AI로 이어 그리기", "Continue with AI")} icon={<Wand2 size={16} />} className="mt-3">
        <label className="block space-y-1 text-xs text-fg-2">
          <span>{bt("바꾸고 싶은 모습", "Describe the change")}</span>
          <textarea ref={prompt} value={props.sceneInstruction} maxLength={SCENE_INSTRUCTION_LIMIT} rows={3} disabled={props.locked}
            onChange={(event) => props.onSceneInstructionChange(event.target.value)}
            className="w-full rounded-xl border border-line bg-card px-3 py-2 leading-5 text-fg focus-visible:outline-2 focus-visible:outline-accent" />
        </label>
        {source && <button type="button" className={BUTTON} aria-expanded={descriptionOpen} disabled={props.locked}
          onClick={() => setDescriptionDocument(descriptionOpen ? undefined : source.documentIdentity)}>
          {bt("저장한 이미지 설명 불러오기", "Open saved image descriptions")}
        </button>}
        {descriptionOpen && <Suspense fallback={<p role="status">{bt("이미지 설명을 여는 중…", "Opening image descriptions…")}</p>}>
          <DescriptionHandoff source={source} disabled={props.locked} onUseDescription={appendDescription} />
        </Suspense>}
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
          {bt("완료된 이미지는 새 레이어로 추가돼요.",
            "Delivered images are added as new layers.")}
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
      </StudioDetailSection>
    </aside>
  );
}
