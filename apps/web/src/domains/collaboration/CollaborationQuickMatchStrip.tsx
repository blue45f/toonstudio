import {
  ArrowDown,
  Box,
  CheckCircle2,
  Flame,
  PenLine,
  RotateCcw,
  Sparkles,
  UsersRound,
} from "lucide-react";

import Link from "@/shared/navigation/router-link";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  COLLABORATION_QUICK_MATCH_SCENARIOS,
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
      return <Sparkles size={16} aria-hidden="true" />;
  }
}

export interface CollaborationQuickMatchStripProps {
  readonly params: URLSearchParams;
  readonly onSelectScenario: (scenario: CollaborationQuickMatchScenario) => void;
  readonly onResetFilters: () => void;
}

/**
 * "상황으로 찾기" 줄. 상황 하나를 누르면 `type`과 `role` 파라미터를 함께 적용하고,
 * 거래 전에 정할 세 가지와 예시 공고 작성 링크를 보여 준다.
 */
export function CollaborationQuickMatchStrip({
  params,
  onSelectScenario,
  onResetFilters,
}: CollaborationQuickMatchStripProps) {
  const bt = useBilingual(SCOPE);
  const activeScenario = resolveActiveQuickMatchScenario(params);
  const hasFilters = hasActiveCollaborationFilters(params);

  return (
    <section
      aria-labelledby="collaboration-quick-match-title"
      data-testid="collaboration-quick-match-strip"
      className="collab-qm-shell mt-6 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2
            id="collaboration-quick-match-title"
            className="text-base font-semibold text-fg [word-break:keep-all]"
          >
            {bt("상황으로 찾기", "Find by situation")}
          </h2>
          <p className="mt-1 text-xs leading-6 text-fg-3 [word-break:keep-all]">
            {bt(
              "상황을 고르면 공고 종류와 작업 분야가 함께 걸러지고, 거래 전에 정할 세 가지를 보여 줘요.",
              "Pick a situation to filter by post type and role, and see three things to agree on first.",
            )}
          </p>
        </div>

        {hasFilters ? (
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

      <div
        role="group"
        aria-label={bt("상황 고르기", "Pick a situation")}
        className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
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
              <div className="flex w-full items-center justify-between gap-2">
                <span className="collab-qm-badge">
                  <ScenarioIcon id={scenario.id} />
                  <span>{bt(scenario.badgeKo, scenario.badgeEn)}</span>
                </span>
                {isActive ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>{bt("적용됨", "Active")}</span>
                  </span>
                ) : null}
              </div>

              <span className="text-sm font-semibold leading-snug text-fg">
                {bt(scenario.titleKo, scenario.titleEn)}
              </span>
              <span className="text-xs leading-relaxed text-fg-2">
                {bt(scenario.subtitleKo, scenario.subtitleEn)}
              </span>
            </button>
          );
        })}
      </div>

      {activeScenario && (
        <div
          data-testid="collaboration-quick-match-active-guide"
          data-tone={activeScenario.tone}
          className="collab-qm-guide mt-4 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-fg-2 [word-break:keep-all]">
                {bt(
                  `거래 전에 정할 것 · ${activeScenario.titleKo}`,
                  `Agree on these first · ${activeScenario.titleEn}`,
                )}
              </p>
            </div>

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
                href="#collaboration-results"
                className={`${collabButton} text-xs [word-break:keep-all]`}
              >
                <ArrowDown size={15} aria-hidden="true" />
                <span>{bt("필터된 공고 보기", "Jump to matching posts")}</span>
              </a>
            </div>
          </div>

          <ol className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {activeScenario.checkpoints.map((point) => (
              <li
                key={point.step}
                className="rounded-xl border border-line bg-panel/90 p-3"
              >
                <div className="flex items-center gap-2">
                  <span className="collab-qm-step-chip tabular-nums">
                    {point.step}
                  </span>
                  <span className="text-xs font-semibold text-fg [word-break:keep-all]">
                    {bt(point.labelKo, point.labelEn)}
                  </span>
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
