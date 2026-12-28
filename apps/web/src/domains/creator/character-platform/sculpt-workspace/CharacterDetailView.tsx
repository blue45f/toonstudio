import { Focus, Undo2 } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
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
  const enter = {
    hair: bt("헤어 잠깐 확대", "Zoom in on hair temporarily"),
    face: bt("얼굴 잠깐 확대", "Zoom in on face temporarily"),
    hand: bt("손 잠깐 확대", "Zoom in on hand temporarily"),
    top: bt("상의·겉옷 잠깐 확대", "Zoom in on tops and outerwear temporarily"),
    bottom: bt("하의 잠깐 확대", "Zoom in on bottoms temporarily"),
    shoes: bt("신발 잠깐 확대", "Zoom in on shoes temporarily"),
  }[view.region];
  const label = active ? bt("원래 구도로 돌아가기", "Return to original view") : enter;
  const Icon = active ? Undo2 : Focus;
  const iconOnly = view.compactDetail && !floating;
  return (
    <button type="button" data-character-detail-view={active ? "return" : "inspect"}
      aria-label={label} title={active ? bt("저장·출력에는 원래 구도를 사용해요.", "Saving and exporting use the original view.") : label}
      disabled={view.locked} onClick={active ? view.restore : view.open}
      className={cn("inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-2 text-xs font-semibold disabled:cursor-not-allowed disabled:border-dashed disabled:bg-panel disabled:text-fg-2",
        STUDIO_FOCUS_RING, floating && "absolute right-20 top-1.5 z-30",
        active ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:bg-raised")}>
      <Icon className={iconOnly ? undefined : "hidden min-[361px]:block"} size={iconOnly ? 17 : 14} aria-hidden />
      {(!iconOnly || view.outfitViews) && <span data-compact-outfit-label={iconOnly || undefined}>
        {active ? bt("원래 구도", "Return") : bt("잠깐 확대", "Zoom in")}
      </span>}
    </button>
  );
}

/** 전신 프리셋과 구분되는 임시 얼굴 방향. 앞머리 전체를 보는 헤어 정면과 달리 양눈을 중심에 둔다. */
export function CharacterFaceAngles({ view }: { readonly view: CharacterDetailView }) {
  const bt = useBilingual("CharacterDetailView");
  const zoom = bt("얼굴 줌", "Face zoom");
  const angles = [
    { id: "left", label: bt("왼쪽", "Left"), name: bt("왼쪽 사선", "Left angle"), hint: bt("왼쪽 35°에서 얼굴 보기", "View face from 35° left") },
    { id: "front", label: zoom, name: zoom, hint: bt("얼굴 정면 보기", "View face from the front") },
    { id: "right", label: bt("오른쪽", "Right"), name: bt("오른쪽 사선", "Right angle"), hint: bt("오른쪽 35°에서 얼굴 보기", "View face from 35° right") },
  ] as const;
  return (
    <div role="group" aria-label={bt("얼굴 방향 비교", "Compare face angles")}
      className="inline-flex shrink-0 items-center rounded-full bg-raised">
      {angles.map(({ id, label, name, hint }) => (
        <button key={id} type="button" data-character-face-angle={id} title={hint}
          aria-label={name} aria-pressed={view.angle === id} disabled={view.locked}
          onClick={() => view.compareFace(id)}
          className={cn("inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-2 text-xs font-semibold disabled:cursor-not-allowed",
            STUDIO_FOCUS_RING, view.angle === id ? "bg-scrim text-on-scrim ring-1 ring-inset ring-accent" : "text-fg hover:bg-card")}>
          {label}
        </button>
      ))}
    </div>
  );
}
