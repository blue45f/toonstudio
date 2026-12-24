import { ArrowRight } from "lucide-react";

import type { StudioInspectorFocusTarget } from "../studio-inspector-focus";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type StudioLayerEffectShortcutTarget = Extract<StudioInspectorFocusTarget, "image.layer-style" | "image.smart-filters">;

const BUTTON = "inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-2.5 text-xs font-medium text-fg-2 transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent lg:min-h-8 pointer-coarse:min-h-11";

/** 그림자, 빛 번짐, 엠보스는 이미지 속성에 이미 있다. 레이어 탭에서 찾는 사람을 그 조절기로 데려간다. */
export function StudioLayerEffectShortcuts({ onOpen }: { readonly onOpen: (target: StudioLayerEffectShortcutTarget) => void }) {
  const bt = useBilingual("studio.layerEffects");
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 text-xs text-fg-2 [word-break:keep-all]" data-studio-layer-effect-shortcuts="true">
      <p className="leading-relaxed">
        {bt("그림자와 빛 번짐은 레이어 스타일에, 엠보스는 스마트 필터에 있어요.", "Shadow and glow are in Layer style. Emboss is in Smart filters.")}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={BUTTON} onClick={() => onOpen("image.layer-style")}>
          {bt("레이어 스타일 열기", "Open Layer style")}<ArrowRight size={13} aria-hidden />
        </button>
        <button type="button" className={BUTTON} onClick={() => onOpen("image.smart-filters")}>
          {bt("스마트 필터 열기", "Open Smart filters")}<ArrowRight size={13} aria-hidden />
        </button>
      </div>
    </div>
  );
}
