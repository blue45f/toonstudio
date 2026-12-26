"use no memo";
import { Boxes, Images } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StudioBg3dAssistantGoal } from "./studio-bg3d-scene-assistant";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { StudioStageCatalogPlacement, type AddStudioStageModels } from "./StudioStageCatalogPlacement";
import type { StudioStagePreviewSurface } from "./StudioStageScenePreview";

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly goal: StudioBg3dAssistantGoal;
  readonly busy: boolean;
  readonly preview: StudioStagePreviewSurface | null;
  readonly onBrowse: () => void;
  readonly onAdd: AddStudioStageModels;
  readonly children: ReactNode;
}

/** 같은 캔버스에서 연출된 컷과 개별 편집이 가능한 묶음 중 하나만 보여 준다. */
export function StudioStageAssistantLibrary({ h, goal, busy, preview, onBrowse, onAdd, children }: Props) {
  const bt = useBilingual("StudioStageAssistantLibrary");
  const [catalog, setCatalog] = useState(false);
  const [notice, setNotice] = useState("");
  if (goal === "character" || !h.importMarketplaceModelFiles) return children;

  const active = "bg-accent-soft text-fg shadow-sm ring-1 ring-inset ring-accent/60";
  const button = "flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold [word-break:keep-all] disabled:opacity-60";
  function change(next: boolean) {
    if (busy || next === catalog) return;
    setCatalog(next);
    setNotice("");
    if (next) onBrowse();
  }
  return <>
    <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-panel p-1"
      role="group" aria-label={bt("소재 목록", "Asset library")}>
      <button type="button" aria-pressed={!catalog} className={cn(button, STUDIO_FOCUS_RING, !catalog ? active : "text-fg-2 hover:bg-raised")}
        disabled={busy} onClick={() => change(false)}>
        <Images size={16} className="shrink-0" aria-hidden />
        {goal === "props" ? bt("기본 소품", "Basic props") : bt("장면과 인물", "Scenes and cast")}
      </button>
      <button type="button" aria-pressed={catalog} className={cn(button, STUDIO_FOCUS_RING, catalog ? active : "text-fg-2 hover:bg-raised")}
        disabled={busy} onClick={() => change(true)}>
        <Boxes size={16} className="shrink-0" aria-hidden />{bt("공간과 소품", "Sets and props")}
      </button>
    </div>
    {catalog ? (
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
