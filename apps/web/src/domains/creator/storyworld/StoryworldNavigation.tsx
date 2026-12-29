import { ChevronDown } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StoryworldSection, StoryworldSectionGroup, StoryworldTab } from "./use-storyworld-sections";

const ADVANCED_TABS: readonly StoryworldTab[] = ["json", "ip-expansion", "capabilities"];

interface NavigationProps {
  readonly active: StoryworldTab;
  readonly tabs: Record<StoryworldTab, StoryworldSection>;
  readonly issueCount: number;
  readonly onSelect: (id: StoryworldTab) => void;
}

export function StoryworldNavigation({ active, tabs, groups, issueCount, onSelect }: NavigationProps & { readonly groups: readonly StoryworldSectionGroup[] }) {
  const t = useBilingual("storyworld");
  const [showTools, setShowTools] = useState(false);
  return (
    <>
      <nav aria-label={t("스토리월드 랩 섹션", "Storyworld sections")}>
        {groups.map(({ label, short, tabs: ids, icon: Icon }) => {
          const current = ids.includes(active);
          const count = ids.includes("issues") ? issueCount : 0;
          return (
            <button
              aria-current={current ? "page" : undefined}
              className="min-h-11"
              key={ids[0]}
              onClick={() => { if (!current) onSelect(ids[0]); }}
              type="button"
            >
              <Icon aria-hidden size={18} />
              <span className="hidden min-[901px]:inline">{label}</span>
              <span className="min-[901px]:hidden">{short}</span>
              {count > 0 && <em className="hidden min-[901px]:inline">{count}</em>}
            </button>
          );
        })}
      </nav>
      <details
        className="storyworld-advanced-drawer"
        data-storyworld-advanced-drawer="true"
        open={showTools || ADVANCED_TABS.includes(active)}
        onToggle={(event) => setShowTools(event.currentTarget.open)}
      >
        <summary className="storyworld-advanced-drawer__summary min-h-11">
          <span>{t("도구 더보기", "More tools")}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </summary>
        <div className="storyworld-advanced-drawer__list" role="group" aria-label={t("고급 및 설정 파일", "Advanced tools and settings")}>
          {ADVANCED_TABS.map((id) => {
            const { label, icon: Icon } = tabs[id];
            return (
              <button
                aria-current={active === id ? "page" : undefined}
                className="storyworld-advanced-drawer__item min-h-11"
                key={id}
                onClick={() => onSelect(id)}
                type="button"
              >
                <Icon aria-hidden size={16} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </details>
    </>
  );
}

export function StoryworldSubtabs({ active, contentId, group, tabs, issueCount, onSelect }: NavigationProps & {
  readonly group: StoryworldSectionGroup;
  readonly contentId: string;
}) {
  const t = useBilingual("storyworld");
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = group.tabs.length;
    const position = {
      ArrowRight: (index + 1) % count,
      ArrowLeft: (index + count - 1) % count,
      Home: 0,
      End: count - 1,
    };
    if (event.altKey || event.ctrlKey || event.metaKey || !Object.hasOwn(position, event.key)) return;
    event.preventDefault();
    const next = group.tabs[position[event.key as keyof typeof position]];
    if (!next) return;
    onSelect(next);
    document.getElementById(`${contentId}-${next}`)?.focus();
  };
  return (
    <div className="storyworld-subtabs" role="tablist" aria-label={t(`${group.label} 세부 보기`, `${group.label} views`)}>
      {group.tabs.map((id, index) => {
        const { label, icon: Icon } = tabs[id];
        return (
          <button
            key={id}
            id={`${contentId}-${id}`}
            type="button"
            role="tab"
            aria-controls={contentId}
            aria-selected={active === id}
            tabIndex={active === id ? 0 : -1}
            onClick={() => onSelect(id)}
            onKeyDown={(event) => move(event, index)}
            className="storyworld-subtab min-h-11"
          >
            <Icon aria-hidden size={15} />
            <span>{label}</span>
            {id === "issues" && issueCount > 0 && <em>{issueCount}</em>}
          </button>
        );
      })}
    </div>
  );
}
