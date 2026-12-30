import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const TABS = [
  { id: "proceduralBubble", tool: "bubble", ko: "말풍선", en: "Bubbles" },
  { id: "smartCharacter", tool: "character", ko: "캐릭터", en: "Character" },
  { id: "editableCut", tool: "frame", ko: "컷·대지", en: "Panel & size" },
] as const;

export type BubbleVectorTab = (typeof TABS)[number]["id"];

export function StudioBubbleVectorTabBar({ prefix, active, onSelect }: {
  readonly prefix: string;
  readonly active: BubbleVectorTab;
  readonly onSelect: (tab: BubbleVectorTab) => void;
}) {
  const pick = useBilingual("studio.smartEditorInsertion");
  return (
    <div role="tablist" aria-label={pick("벡터 도구", "Vector tools")} className="studio-bubble-vector-tabs">
      {TABS.map(({ id, tool, ko, en }, index) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`${prefix}-tab-${id}`}
          aria-controls={`${prefix}-panel-${id}`}
          aria-selected={active === id}
          tabIndex={active === id ? 0 : -1}
          onClick={() => onSelect(id)}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            const count = TABS.length;
            const next = event.key === "ArrowRight" ? (index + 1) % count
              : event.key === "ArrowLeft" ? (index + count - 1) % count
              : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : -1;
            const target = TABS[next];
            if (!target) return;
            event.preventDefault();
            event.stopPropagation();
            onSelect(target.id);
            event.currentTarget.ownerDocument.getElementById(`${prefix}-tab-${target.id}`)?.focus();
          }}
        >
          <StudioToolArtwork tool={tool} />
          <span>{pick(ko, en)}</span>
        </button>
      ))}
    </div>
  );
}
