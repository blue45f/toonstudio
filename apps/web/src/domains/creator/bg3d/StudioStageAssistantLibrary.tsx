"use no memo";
import { Boxes, FileBox, Images, ScanLine } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StudioBg3dAssistantGoal } from "./studio-bg3d-scene-assistant";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { STAGE_GENRES, type StageGenreChoice } from "./studio-stage-genre";
import { StudioStageCatalogPlacement, type AddStudioStageModels } from "./StudioStageCatalogPlacement";
import { StudioStagePanelProp } from "./StudioStagePanelProp";
import { StudioStageFilePlacement } from "./StudioStageGeneratedModel";
import type { StudioStagePreviewSurface } from "./StudioStageScenePreview";

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly goal: StudioBg3dAssistantGoal;
  readonly busy: boolean;
  readonly genre: StageGenreChoice | null;
  readonly onGenreChange: (next: StageGenreChoice | null) => void;
  readonly preview: StudioStagePreviewSurface | null;
  readonly onBrowse: () => void;
  readonly onFilePlaced: () => void;
  readonly onAdd: AddStudioStageModels;
  readonly children: ReactNode;
}

function GenrePicker({ genre, onGenreChange, busy, goal, catalog }: Pick<Props, "genre" | "onGenreChange" | "busy" | "goal"> & {
  readonly catalog: boolean;
}) {
  const bt = useBilingual("StudioStageAssistantLibrary");
  const select = useRef<HTMLSelectElement>(null);
  const description = useId();
  function genreHint() {
    if (genre?.id === "sci-fi") {
      if (goal !== "props") return bt("우주선과 우주복은 아직 없어요. ‘소품’에서 탐사 드론을 골라 보세요.",
        "No spacecraft or spacesuits yet. Try a survey drone in Props.");
      if (catalog) return bt("탐사 드론과 호버바이크는 ‘기본 소품’에 있어요.", "Find drones and hoverbikes in Basic props.");
    }
    if (genre?.id === "murim") {
      if (goal === "character") return bt("무사 복장이 없어 한복 차림의 인물을 추천해요.",
        "No martial arts uniforms yet. Try these characters in hanbok.");
      if (!catalog) return bt("‘공간과 소품’에서 대나무 연무장과 비급을 골라 보세요.", "Find a bamboo courtyard and a scroll in Sets and props.");
    }
    if (genre?.id === "joseon" && goal !== "character" && !catalog) {
      return bt("‘공간과 소품’에서 궁궐과 어보를 골라 보세요.", "Find the palace and royal seal in Sets and props.");
    }
    return null;
  }
  const hint = genreHint();
  return (
    <div className="grid min-w-0 gap-1 [word-break:keep-all]" data-studio-shortcut-boundary="true">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-fg">
          <span className="shrink-0">{bt("추천 장르", "Genre")}</span>
          <select ref={select} value={genre?.id ?? ""} data-select-native disabled={busy}
            aria-describedby={hint ? description : undefined}
            onChange={event => onGenreChange(STAGE_GENRES.find(item => item.id === event.currentTarget.value) ?? null)}
            className={cn("min-h-11 min-w-11 flex-1 rounded-xl border bg-field px-2 text-base font-medium disabled:opacity-60 md:text-sm",
              genre ? "border-accent text-fg" : "border-line text-fg-2", STUDIO_FOCUS_RING)}>
            <option value="">{bt("모든 장르", "All genres")}</option>
            {STAGE_GENRES.map(item => <option key={item.id} value={item.id}>{bt(item.label[0], item.label[1])}</option>)}
          </select>
        </label>
        {genre && <button type="button" disabled={busy}
          className={cn("min-h-11 min-w-11 rounded-lg px-2 text-xs font-semibold text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING)}
          onClick={() => { onGenreChange(null); select.current?.focus(); }}>
          {bt("장르 해제", "Clear genre")}
        </button>}
      </div>
      <p id={description} aria-live="polite" className="text-xs leading-relaxed text-fg-2 empty:hidden">{hint}</p>
    </div>
  );
}

/** 같은 캔버스에서 연출된 컷과 개별 편집이 가능한 묶음 중 하나만 보여 준다. */
export function StudioStageAssistantLibrary({
  h, goal, busy, genre, onGenreChange, preview, onBrowse, onAdd, onFilePlaced, children,
}: Props) {
  const bt = useBilingual("StudioStageAssistantLibrary");
  const [source, setSource] = useState<"scene" | "catalog" | "file" | "art">("scene");
  const [notice, setNotice] = useState("");
  if (h.placementActive || h.placementSession?.phase === "preview") {
    return <p className="scene-assistant__notice [word-break:keep-all]" role="status">
      {bt("다른 소재를 추가하려면 먼저 ‘이 위치에 배치’를 누르거나 배치를 취소해 주세요.",
        "Choose “Place here” or cancel the current placement before adding another asset.")}
    </p>;
  }
  if (!h.importMarketplaceModelFiles) return children;
  const showSources = goal !== "character" || Boolean(h.beginStageImport);
  const canLift = goal === "props" && Boolean(h.beginStageImport);
  const fromArt = canLift && source === "art";
  const file = Boolean(h.beginStageImport) && source === "file";
  const catalog = goal !== "character" && source === "catalog";
  const canPlaceFile = !busy && !h.frozenCut;

  const active = "bg-accent-soft text-fg shadow-sm ring-1 ring-inset ring-accent/60";
  const button = "flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold [word-break:keep-all] disabled:opacity-60";
  function change(next: typeof source) {
    if (busy || next === source) return;
    setSource(next);
    setNotice("");
    if (next !== "scene") onBrowse();
  }
  return <>
    {showSources && <div className={cn("grid gap-1 rounded-xl border border-line bg-panel p-1",
      h.beginStageImport && goal === "background" ? "grid-cols-[1fr_1fr_auto]" : "grid-cols-2")}
      role="group" aria-label={bt("소재 목록", "Asset library")}>
      <button type="button" aria-pressed={!catalog && !file && !fromArt} className={cn(button, STUDIO_FOCUS_RING, !catalog && !file && !fromArt ? active : "text-fg-2 hover:bg-raised")}
        disabled={busy} onClick={() => change("scene")}>
        <Images size={16} className="hidden shrink-0 sm:block" aria-hidden />
        {goal === "props" ? bt("기본 소품", "Basic props") : goal === "character" ? bt("기본 인물", "Cast") : bt("장면과 인물", "Scenes and cast")}
      </button>
      {goal !== "character" && <button type="button" aria-pressed={catalog} className={cn(button, STUDIO_FOCUS_RING, catalog ? active : "text-fg-2 hover:bg-raised")}
        disabled={busy} onClick={() => change("catalog")}>
        <Boxes size={16} className="hidden shrink-0 sm:block" aria-hidden />{bt("공간과 소품", "Sets and props")}
      </button>}
      {h.beginStageImport && <button type="button" aria-pressed={file}
        className={cn(button, STUDIO_FOCUS_RING, file ? active : "text-fg-2 hover:bg-raised")}
        disabled={!canPlaceFile} onClick={() => change("file")}>
        <FileBox size={16} className="hidden shrink-0 sm:block" aria-hidden />{bt("내 GLB", "My GLB")}
      </button>}
      {canLift && <button type="button" aria-pressed={fromArt}
        className={cn(button, STUDIO_FOCUS_RING, fromArt ? active : "text-fg-2 hover:bg-raised")}
        disabled={!canPlaceFile} onClick={() => change("art")}>
        <ScanLine size={16} className="hidden shrink-0 sm:block" aria-hidden />{bt("원고에서 추출", "From artwork")}
      </button>}
    </div>}
    {!file && !fromArt && <GenrePicker goal={goal} genre={genre} onGenreChange={onGenreChange} busy={busy} catalog={catalog} />}
    {fromArt ? <StudioStagePanelProp h={h} ready={canPlaceFile} onPlaced={onFilePlaced} />
      : file ? <StudioStageFilePlacement host={h} ready={canPlaceFile} onPlaced={onFilePlaced}
      initialRole={goal === "background" ? "set" : goal === "character" ? "character" : "prop"} /> : catalog ? (
      <section className="grid min-w-0 gap-2" aria-label={bt("공간과 소품", "Sets and props")}>
        {notice && <p className="scene-assistant__notice" role="status">{notice}</p>}
        <StudioStageCatalogPlacement h={h} busy={busy} genre={genre} profile={chooseStageAssetProfile(h)}
          preview={preview} browse={goal === "background" ? "sets" : "props"}
          onNotice={setNotice} onSpawnBundle={(label, models, isCurrent) => {
            setNotice("");
            return onAdd(label, models, isCurrent);
          }} />
      </section>
    ) : children}
  </>;
}
