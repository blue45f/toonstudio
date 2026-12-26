import { Check, Handshake, Megaphone, UsersRound } from "lucide-react";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const SCOPE = "domains.collaboration.CollaborationBoardPage";

const WORKFLOW_CARDS: readonly {
  readonly type: "team" | "commission" | "available";
  readonly scene: SceneId;
  readonly icon: typeof UsersRound;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly descKo: string;
  readonly descEn: string;
}[] = [
  {
    type: "team",
    scene: "crew",
    icon: UsersRound,
    titleKo: "팀원 모집",
    titleEn: "Hire teammates",
    descKo: "함께 연재할 동료를 구해요",
    descEn: "Find teammates for your series",
  },
  {
    type: "commission",
    scene: "baton",
    icon: Handshake,
    titleKo: "작업 의뢰",
    titleEn: "Commission work",
    descKo: "선화·채색·배경 공정을 맡겨요",
    descEn: "Commission ink, color, or scenes",
  },
  {
    type: "available",
    scene: "brushes",
    icon: Megaphone,
    titleKo: "작업자 홍보",
    titleEn: "Promote yourself",
    descKo: "맡을 수 있는 공정과 일정을 알려요",
    descEn: "Share your craft and availability",
  },
];

interface CollaborationWorkflowCardsProps {
  readonly activeCategoryType?: string;
  readonly onChooseCategory: (type: "team" | "commission" | "available") => void;
}

/** 협업 첫 화면의 3대 핵심 진입 카드: 팀원 모집·작업 의뢰·작업자 홍보. */
export function CollaborationWorkflowCards({
  activeCategoryType,
  onChooseCategory,
}: CollaborationWorkflowCardsProps) {
  const bt = useBilingual(SCOPE);

  return (
    <section
      aria-label={bt("협업 시작 경로", "Collaboration paths")}
      data-testid="collab-workflow-cards"
      className="mt-4 [word-break:keep-all]"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {WORKFLOW_CARDS.map((card) => {
          const Icon = card.icon;
          const active = activeCategoryType === card.type;
          return (
            <button
              key={card.type}
              type="button"
              data-testid={`collab-workflow-card-${card.type}`}
              aria-pressed={active}
              onClick={() => onChooseCategory(card.type)}
              className={`group flex min-h-11 flex-col overflow-hidden rounded-2xl border text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                active
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line bg-card text-fg hover:border-accent"
              }`}
            >
              <div className="w-full overflow-hidden bg-raised">
                <ScenePanel scene={card.scene} ratio="wide" decorative />
              </div>
              <div className="flex flex-1 flex-col gap-1 p-3.5">
                <span className="flex items-center justify-between gap-2 text-sm font-bold text-fg">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon size={15} aria-hidden="true" className="shrink-0 text-accent" />
                    <span>{bt(card.titleKo, card.titleEn)}</span>
                  </span>
                  {active ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent">
                      <Check size={14} aria-hidden="true" />
                      <span>{bt("선택됨", "Active")}</span>
                    </span>
                  ) : null}
                </span>
                <span className="text-xs leading-relaxed text-fg-2">
                  {bt(card.descKo, card.descEn)}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
