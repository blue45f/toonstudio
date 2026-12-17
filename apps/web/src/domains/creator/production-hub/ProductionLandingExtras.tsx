import { GitCompareArrows, MessageSquareText } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useId } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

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

const LINK_CLASS = "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-fg-2 outline-none transition-colors hover:bg-raised hover:text-fg focus-visible:ring-2 focus-visible:ring-accent aria-expanded:bg-raised aria-expanded:text-fg motion-reduce:transition-none";

/**
 * 쪽 맨 아래 한 줄. 설문·집계·체험·긴 안내는 지우지 않고 여기서 연다.
 * 눌러서 열 때만 펼쳐지므로 쪽을 처음 열 때 화면이 튀거나 초점이 옮겨 가지 않는다.
 */
export function ProductionLandingExtras({ panels, open, onOpen }: ProductionLandingExtrasProps) {
  const bt = useBilingual("ProductionLandingExtras");
  const base = useId();
  return (
    <footer className="mt-8 border-t border-line pt-3">
      <nav aria-label={bt("더 보기", "More")} className="flex flex-wrap items-center gap-1">
        {panels.map((panel) => {
          const Icon = panel.icon;
          const expanded = open === panel.id;
          return (
            <button key={panel.id} type="button" className={LINK_CLASS} aria-expanded={expanded} aria-controls={`${base}-${panel.id}`}
              onClick={() => onOpen(expanded ? null : panel.id)}>
              <Icon className="size-4" aria-hidden="true" />{panel.label}
            </button>
          );
        })}
        <Link className={LINK_CLASS} to="/compare/studio#ai-collab-compare">
          <GitCompareArrows className="size-4" aria-hidden="true" />{bt("AI 비교", "AI compare")}
        </Link>
        <Link className={LINK_CLASS} to="/community/participate#community-team-pilot-demand">
          <MessageSquareText className="size-4" aria-hidden="true" />{bt("팀 설문", "Team survey")}
        </Link>
      </nav>
      {panels.map((panel) => {
        const expanded = open === panel.id;
        if (panel.mountWhenOpen && !expanded) return <div key={panel.id} id={`${base}-${panel.id}`} hidden />;
        return <div key={panel.id} id={`${base}-${panel.id}`} hidden={!expanded} className="mt-4">{panel.content}</div>;
      })}
    </footer>
  );
}
