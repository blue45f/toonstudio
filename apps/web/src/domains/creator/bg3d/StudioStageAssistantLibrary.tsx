"use no memo";
import { Boxes, FileBox, Images } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StudioBg3dAssistantGoal } from "./studio-bg3d-scene-assistant";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { StudioStageCatalogPlacement, type AddStudioStageModels } from "./StudioStageCatalogPlacement";
import { StudioStageFilePlacement } from "./StudioStageGeneratedModel";
import type { StudioStagePreviewSurface } from "./StudioStageScenePreview";

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly goal: StudioBg3dAssistantGoal;
  readonly busy: boolean;
  readonly preview: StudioStagePreviewSurface | null;
  readonly onBrowse: () => void;
  readonly onFilePlaced: () => void;
  readonly onAdd: AddStudioStageModels;
  readonly children: ReactNode;
}

/** 같은 캔버스에서 연출된 컷과 개별 편집이 가능한 묶음 중 하나만 보여 준다. */
export function StudioStageAssistantLibrary({ h, goal, busy, preview, onBrowse, onAdd, onFilePlaced, children }: Props) {
  const bt = useBilingual("StudioStageAssistantLibrary");
  const [source, setSource] = useState<"scene" | "catalog" | "file">("scene");
  const [notice, setNotice] = useState("");
  if (h.placementActive || h.placementSession?.phase === "preview") {
    return <p className="scene-assistant__notice [word-break:keep-all]" role="status">
      {bt("다른 소재를 추가하려면 먼저 ‘이 위치에 배치’를 누르거나 배치를 취소해 주세요.",
        "Choose “Place here” or cancel the current placement before adding another asset.")}
    </p>;
  }
  if (!h.importMarketplaceModelFiles || (goal === "character" && !h.beginStageImport)) return children;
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
    <div className={cn("grid gap-1 rounded-xl border border-line bg-panel p-1",
      h.beginStageImport && goal !== "character" ? "grid-cols-[1fr_1fr_auto]" : "grid-cols-2")}
      role="group" aria-label={bt("소재 목록", "Asset library")}>
      <button type="button" aria-pressed={!catalog && !file} className={cn(button, STUDIO_FOCUS_RING, !catalog && !file ? active : "text-fg-2 hover:bg-raised")}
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
    </div>
    {file ? <StudioStageFilePlacement host={h} ready={canPlaceFile} onPlaced={onFilePlaced}
      initialRole={goal === "background" ? "set" : goal === "character" ? "character" : "prop"} /> : catalog ? (
      <section className="grid min-w-0 gap-2" aria-label={bt("공간과 소품", "Sets and props")}>
        {notice && <p className="scene-assistant__notice" role="status">{notice}</p>}
        <StudioStageCatalogPlacement h={h} busy={busy} profile={chooseStageAssetProfile(h)}
          preview={preview} browse={goal === "background" ? "sets" : "props"}
          onNotice={setNotice} onSpawnBundle={(label, models, isCurrent) => {
            setNotice("");
            return onAdd(label, models, isCurrent);
          }} />
      </section>
    ) : children}
  </>;
}
