import { Focus, Undo2 } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import "./character-detail-view.css";

import type { CharacterDetailView } from "./useCharacterDetailView";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export function CharacterDetailViewButton({ view, floating = false }: {
  readonly view: CharacterDetailView; readonly floating?: boolean;
}) {
  const bt = useBilingual("CharacterDetailView");
  if (!view.region) return null;
  const active = Boolean(view.presetId);
  const enter = view.region === "hair" ? bt("헤어 잠깐 확대", "Zoom in on hair temporarily")
    : view.region === "face" ? bt("얼굴 잠깐 확대", "Zoom in on face temporarily") : bt("손 잠깐 확대", "Zoom in on hand temporarily");
  const label = active ? bt("원래 구도로 돌아가기", "Return to original view") : enter;
  const Icon = active ? Undo2 : Focus;
  return (
    <button type="button" data-character-detail-view={active ? "return" : "inspect"}
      aria-label={label} title={active ? bt("저장·출력에는 원래 구도를 사용해요.", "Saving and exporting use the original view.") : label}
      disabled={view.locked} onClick={active ? view.restore : view.open}
      className={cn("inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-2 text-xs font-semibold disabled:opacity-50",
        STUDIO_FOCUS_RING, floating && "absolute right-20 top-1.5 z-30",
        active ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:bg-raised")}>
      <Icon className="hidden min-[361px]:block" size={14} aria-hidden />
      {active ? bt("원래 구도", "Return") : bt("잠깐 확대", "Zoom in")}
    </button>
  );
}
