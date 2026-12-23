import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import {
  ArrowDown,
  Box,
  CheckCircle2,
  Flame,
  PenLine,
  RotateCcw,
  Compass,
  UsersRound,
} from "lucide-react";

import Link from "@/shared/navigation/router-link";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  COLLABORATION_QUICK_MATCH_SCENARIOS,
  countActiveCollaborationFilters,
  hasActiveCollaborationFilters,
  resolveActiveQuickMatchScenario,
  type CollaborationQuickMatchId,
  type CollaborationQuickMatchScenario,
} from "./collaboration-quick-match";
import { collabButton } from "./collaboration-ui";

import "./collaboration-quick-match.css";

const SCOPE = "domains.collaboration.CollaborationQuickMatchStrip";

function ScenarioIcon({ id }: { readonly id: CollaborationQuickMatchId }) {
  switch (id) {
    case "deadline-ink-assist":
      return <Flame size={16} aria-hidden="true" />;
    case "background-3d-cut":
      return <Box size={16} aria-hidden="true" />;
    case "longterm-serial-partner":
      return <UsersRound size={16} aria-hidden="true" />;
    case "portfolio-availability":
      return <Compass size={16} aria-hidden="true" />;
  }
}

export interface CollaborationQuickMatchStripProps {
  readonly params: URLSearchParams;
  readonly onSelectScenario: (scenario: CollaborationQuickMatchScenario) => void;
  readonly onResetFilters: () => void;
  /** 필터를 펼쳤을 때만 상황 카드를 보인다. 고른 상황이 있으면 접어도 남는다. */
  readonly picking: boolean;
  /** "필터된 공고 보기"가 데려갈 공고 목록의 id */
  readonly listAnchorId?: string;
}

/**
 * "상황으로 찾기" 줄. 상황 하나를 누르면 `type`과 `role` 파라미터를 함께 적용하고,
 * 거래 전에 정할 세 가지를 이어진 단계 도식으로 보여 준다.
 * 바깥 카드 없이 구분선으로 묶고, 상황 카드는 폰에서 가로로 넘기는 한 줄이다.
 */
export function CollaborationQuickMatchStrip({
  params,
  onSelectScenario,
  onResetFilters,
  picking,
  listAnchorId = "collaboration-list",
}: CollaborationQuickMatchStripProps) {
  const bt = useBilingual(SCOPE);
  const activeScenario = resolveActiveQuickMatchScenario(params);
  // 조건이 하나뿐이면 그 조건의 이름표에서 풀면 된다. 한 번에 푸는 단추는 둘부터 나온다.
  const canReset = activeScenario ? hasActiveCollaborationFilters(params) : countActiveCollaborationFilters(params) > 1;
  if (!picking && !activeScenario && !canReset) return null;

  return (
    <section
      aria-label={bt("상황으로 찾기", "Find by situation")}
      data-testid="collaboration-quick-match-strip"
      className="mt-3"
    >
      <div className="flex justify-end">
        {canReset ? (
          <button
            type="button"
            data-testid="collaboration-quick-match-reset"
            onClick={onResetFilters}
            className={`${collabButton} shrink-0 text-xs [word-break:keep-all]`}
          >
            <RotateCcw size={15} aria-hidden="true" />
            <span>{bt("필터 초기화", "Reset filters")}</span>
          </button>
        ) : null}
      </div>

      {picking || activeScenario ? (
      <SiteDisclosure title={bt("상황으로 찾기", "Find by situation")} badge={COLLABORATION_QUICK_MATCH_SCENARIOS.length} defaultOpen>
      <div
        role="group"
        aria-label={bt("상황 고르기", "Pick a situation")}
        className="collab-qm-rail mt-3"
      >
        {COLLABORATION_QUICK_MATCH_SCENARIOS.map((scenario) => {
          const isActive = activeScenario?.id === scenario.id;
          return (
            <button
              key={scenario.id}
              type="button"
              aria-pressed={isActive}
              data-quick-match-id={scenario.id}
              data-tone={scenario.tone}
              onClick={() => onSelectScenario(scenario)}
              className="collab-qm-card min-h-11 p-4 [word-break:keep-all]"
            >
              <span className="flex w-full items-start justify-between gap-2">
                <span className="collab-qm-badge">
                  <ScenarioIcon id={scenario.id} />
                  <span>{bt(scenario.badgeKo, scenario.badgeEn)}</span>
                </span>
                {isActive ? (
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-accent">
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>{bt("적용됨", "Active")}</span>
                  </span>
                ) : null}
              </span>

              <span className="text-sm font-semibold leading-snug text-fg">
                {bt(scenario.titleKo, scenario.titleEn)}
              </span>
              <span className="line-clamp-2 text-xs leading-relaxed text-fg-2">
                {bt(scenario.subtitleKo, scenario.subtitleEn)}
              </span>
            </button>
          );
        })}
      </div>
      </SiteDisclosure>
      ) : null}

      {activeScenario && (
        <div
          data-testid="collaboration-quick-match-active-guide"
          data-tone={activeScenario.tone}
          className="collab-qm-guide mt-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 basis-full text-xs font-semibold text-fg-2 [word-break:keep-all] sm:flex-1 sm:basis-auto">
              {bt("거래 전에 정할 것", "Agree on these first")}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={activeScenario.composeHref}
                data-testid="collaboration-quick-match-compose-cta"
                className={`${collabButton} text-xs [word-break:keep-all]`}
              >
                <PenLine size={15} aria-hidden="true" />
                <span>{bt("예시로 공고 쓰기", "Write a post from this example")}</span>
              </Link>
              <a
                href={`#${listAnchorId}`}
                className={`${collabButton} text-xs [word-break:keep-all]`}
              >
                <ArrowDown size={15} aria-hidden="true" />
                <span>{bt("필터된 공고 보기", "Jump to matching posts")}</span>
              </a>
            </div>
          </div>

          <ol className="collab-qm-steps mt-3">
            {activeScenario.checkpoints.map((point, index) => (
              <li key={point.step} className="collab-qm-step">
                <div className="flex items-center gap-2">
                  <span className="collab-qm-step-chip tabular-nums" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="text-xs font-semibold text-fg [word-break:keep-all]">
                    {bt(point.labelKo, point.labelEn)}
                  </span>
                  {index < activeScenario.checkpoints.length - 1 ? (
                    <span aria-hidden="true" className="collab-qm-step-link" />
                  ) : null}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                  {bt(point.detailKo, point.detailEn)}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
