import { GitCompareArrows, MessageSquareText } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useId } from "react";
import type { ReactNode } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type ExtraPanelId = "overview" | "review" | "pins" | "flow" | "quality";

export interface ExtraPanel {
  readonly id: ExtraPanelId;
  readonly icon: LucideIcon;
  readonly label: string;
  readonly content: ReactNode;
  /** 무거운 체험은 연 뒤에만 그린다. 가벼운 것은 미리 그려 두고 숨긴다. */
  readonly mountWhenOpen?: boolean;
}

interface ProductionLandingExtrasProps {
  readonly panels: readonly ExtraPanel[];
  readonly open: ExtraPanelId | null;
  readonly onOpen: (id: ExtraPanelId | null) => void;
}

/**
 * 쪽 맨 아래 이름표 하나. 설문·집계·체험·긴 안내는 지우지 않고 여기서 연다. 펼친 것이 있으면 그 이름이 보인다.
 * 눌러서 열 때만 펼쳐지므로 쪽을 처음 열 때 화면이 튀거나 초점이 옮겨 가지 않는다.
 */
export function ProductionLandingExtras({ panels, open, onOpen }: ProductionLandingExtrasProps) {
  const bt = useBilingual("ProductionLandingExtras");
  const base = useId();
  const menuLabel = bt("제작 도구", "Production tools");
  const opened = panels.find((panel) => panel.id === open);
  return (
    <footer className="mt-8 border-t border-line pt-3">
      <nav aria-label={menuLabel}>
        <MoreMenu
          label={opened ? `${opened.label}, ${menuLabel}` : menuLabel}
          text={opened?.label ?? menuLabel}
          items={[
            ...panels.map((panel) => ({
              id: panel.id, label: panel.label, icon: panel.icon, active: open === panel.id,
              onSelect: () => onOpen(open === panel.id ? null : panel.id),
            })),
            { id: "ai-compare", label: bt("AI 비교", "AI compare"), icon: GitCompareArrows, to: "/compare/studio#ai-collab-compare" },
            { id: "team-survey", label: bt("팀 설문", "Team survey"), icon: MessageSquareText, to: "/community/participate#community-team-pilot-demand" },
          ]}
        />
      </nav>
      {panels.map((panel) => {
        const expanded = open === panel.id;
        if (panel.mountWhenOpen && !expanded) return <div key={panel.id} id={`${base}-${panel.id}`} hidden />;
        return <div key={panel.id} id={`${base}-${panel.id}`} role="region" aria-label={panel.label} hidden={!expanded} className="mt-4">{panel.content}</div>;
      })}
    </footer>
  );
}
