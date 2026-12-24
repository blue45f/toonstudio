import { Check, Folder, Frame, Image as ImageIcon, Lock, MessageCircle, Pencil, Sticker, Type as TypeIcon, type LucideIcon } from "lucide-react";

import type { El } from "../studio-element-model";
import type { ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioLayerHere {
  readonly elementId: string;
  readonly name: string;
  /** 그룹에 든 것이면 `group`. */
  readonly kind: El["type"] | "group";
  readonly locked: boolean;
  readonly selected: boolean;
}

const ICONS: Partial<Record<StudioLayerHere["kind"], LucideIcon>> = {
  group: Folder, frame: Frame, image: ImageIcon, draw: Pencil, text: TypeIcon, bubble: MessageCircle,
};

/** 오른쪽 단추 메뉴의 «여기 겹친 레이어». 하나뿐이면 이미 눌러서 고른 것이므로 나오지 않는다. */
export function StudioLayersHere({ layers, onPick }: { readonly layers: readonly StudioLayerHere[]; readonly onPick: (elementId: string) => void }): ReactElement | null {
  const bt = useBilingual("studio.layersHere");
  if (layers.length < 2) return null;
  const title = bt("여기 겹친 레이어", "Layers at this spot");
  return (
    <div role="group" aria-label={title} data-studio-layers-here="true" className="mb-1 border-b border-line pb-1">
      <p aria-hidden="true" className="px-2.5 pb-0.5 pt-1 text-xs font-semibold text-fg-2">{title}</p>
      <div className="max-h-56 max-w-72 overflow-y-auto overscroll-contain">
        {layers.map(({ elementId, name, kind, locked, selected }) => {
          const Icon = ICONS[kind] ?? Sticker;
          return (
            <button key={elementId} type="button" role="menuitemradio" aria-checked={selected} tabIndex={-1} onClick={() => onPick(elementId)}
              className="flex min-h-11 w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-fg hover:bg-raised">
              <Icon size={14} aria-hidden className="shrink-0 text-fg-2" />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {locked ? <Lock size={12} aria-label={bt("잠김", "Locked")} className="shrink-0 text-fg-3" /> : null}
              <Check size={14} aria-hidden className={selected ? "shrink-0 text-accent" : "invisible shrink-0"} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
