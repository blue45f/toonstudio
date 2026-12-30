import { ChevronRight, LayoutGrid } from "lucide-react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { expandedToolName } from "../shortcuts/studio-expanded-tool-names";
import { expandedToolIsPanel, type StudioExpandedToolCardModel } from "../studio-cuttoon-editor/studio-expanded-tools-catalog";

export function StudioCommandSearchProResult({ cards, onShow }: {
  readonly cards: readonly StudioExpandedToolCardModel[];
  readonly onShow: () => void;
}) {
  const bt = useBilingual("studio.proSearch");
  const first = cards[0];
  if (!first) return null;
  const name = expandedToolName(first.command);
  const panels = cards.filter(expandedToolIsPanel).length;
  const samples = cards.filter((card) => card.status === "engine-ready" && !expandedToolIsPanel(card)).length;
  const count = [
    panels && bt(`작업 패널 ${panels}개`, `${panels} tool ${panels === 1 ? "panel" : "panels"}`),
    samples && bt(`예시 ${samples}개`, `${samples} ${samples === 1 ? "sample" : "samples"}`),
  ].filter(Boolean).join(" · ");
  return (
    <button type="button" data-studio-pro-search="true" onClick={onShow}
      className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-line bg-card px-3 py-2.5 text-left text-fg hover:border-accent hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
      <ActionIcon icon={LayoutGrid} glyph={name.glyph} size={24} />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="block text-sm font-semibold">{bt(name.ko, name.en)}</span>
        <span className="block text-xs text-fg-2">{count}</span>
      </span>
      <span className="shrink-0 text-xs font-semibold text-accent">
        {bt("전문 도구에서 보기", "View in pro tools")}
      </span>
      <ChevronRight aria-hidden className="shrink-0 text-accent" size={16} />
    </button>
  );
}
