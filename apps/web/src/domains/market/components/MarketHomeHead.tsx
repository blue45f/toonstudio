import { Check, Shapes, ShieldCheck, SlidersHorizontal, Target, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { MARKET_RIGHTS_MARKS } from "../models/market-kind-tiles";
import { MARKET_BEGINNER_GOALS, type MarketBeginnerGoal, type MarketBeginnerGoalId } from "../models/market-beginner-starter";
import type { MarketRightsFilterId } from "../pages/market-home-csv";
import { MarketHomeSearch } from "./MarketHomeSearch";
import "./market-home-head.css";

import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtrasDock } from "@/shared/components/scene/PageExtras";
import { usePageExtrasMenu } from "@/shared/components/scene/use-page-extras-menu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { MarketEcosystemPresetId } from "@/shared/navigation/webtoon-platform-router-ux-model";

const PRESET_MARKS: Record<Exclude<MarketEcosystemPresetId, "all">, readonly [string, string]> = {
  "brush-2d": ["브러시", "Brushes"],
  "bg-3d": ["3D 배경", "3D scenes"],
  "char-pose-3d": ["3D 인물", "3D figures"],
  "tone-sfx": ["톤·효과", "Tone · SFX"],
  "free-point": ["추천", "Picks"],
};

function MarketRightsShape({ shape }: { readonly shape: (typeof MARKET_RIGHTS_MARKS)[number]["shape"] }) {
  return (
    <svg className="market-home-head__shape" data-shape={shape} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      {shape === "circle" ? <circle cx="6" cy="6" r="5" /> : null}
      {shape === "square" ? <rect x="1.5" y="1.5" width="9" height="9" /> : null}
      {shape === "triangle" ? <path d="M6 1 11 11H1Z" /> : null}
      {shape === "diamond" ? <path d="M6 0.5 11.5 6 6 11.5 0.5 6Z" /> : null}
    </svg>
  );
}

function Mark({ label, clearLabel, onClear, children }: {
  readonly label: string;
  readonly clearLabel: string;
  readonly onClear: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <li>
      <button type="button" className="market-home-head__mark" onClick={onClear} aria-label={clearLabel}>
        {children}
        <span>{label}</span>
        <X size={14} aria-hidden="true" />
      </button>
    </li>
  );
}

export interface MarketHomeHeadProps {
  readonly searchDraft: string;
  readonly onSearchDraft: (value: string) => void;
  readonly rights: MarketRightsFilterId;
  readonly onRights: (next: MarketRightsFilterId) => void;
  readonly presetId: MarketEcosystemPresetId;
  readonly onPreset: (next: MarketEcosystemPresetId) => void;
  readonly onClearPreset: () => void;
  readonly goalId: MarketBeginnerGoalId | null;
  readonly onGoal: (goal: MarketBeginnerGoal) => void;
  readonly onClearGoal: () => void;
  /** 종류·이용 조건·추천 목표를 한 번에 지운다. */
  readonly onClearAll: () => void;
  readonly more: readonly MoreItem[];
}

/**
 * 마켓 머리: 제목 하나, 돋보기 한 칸, 더보기 하나. 거르기는 더보기의 첫 항목이다.
 * 한 번 열었거나 켜진 조건이 있으면 거르기 단추가 따로 나와 다음부터 바로 열린다.
 * 켜진 조건만 모양이 다른 작은 표식으로 아래에 남는다.
 */
export function MarketHomeHead({
  searchDraft, onSearchDraft, rights, onRights, presetId, onPreset, onClearPreset, goalId, onGoal, onClearGoal, onClearAll, more,
}: MarketHomeHeadProps) {
  const t = useBilingual("MarketHomeHead");
  const activeRights = MARKET_RIGHTS_MARKS.find((mark) => mark.id === rights);
  const activeGoal = MARKET_BEGINNER_GOALS.find((goal) => goal.id === goalId) ?? null;
  const presetMark = presetId === "all" || activeGoal ? null : PRESET_MARKS[presetId];

  const extras = usePageExtrasMenu();

  const hasMarks = Boolean(activeRights) || Boolean(activeGoal) || presetMark !== null;
  // 한 번 나온 거르기 단추는 조건을 모두 지워도 남는다. 목록을 닫을 때 초점이 돌아갈 자리다.
  const [showFilter, setShowFilter] = useState(hasMarks);
  const [filterRequested, setFilterRequested] = useState(false);
  if (hasMarks && !showFilter) setShowFilter(true);
  const filterEntry: MoreItem = { id: "filter", label: t("거르기", "Filter"), icon: SlidersHorizontal, opensPanel: true, onSelect: () => { setFilterRequested(true); setShowFilter(true); } };

  // 한 목록 안에서 무리를 아이콘으로 나눈다: 방패=이용 조건, 도형=종류, 과녁=추천 목표. 켜진 것은 체크.
  const filterItems: MoreItem[] = [
    { label: t("전체", "All"), icon: hasMarks ? undefined : Check, active: !hasMarks, onSelect: onClearAll },
    ...MARKET_RIGHTS_MARKS.map((mark) => ({
      label: t(mark.ko, mark.en),
      icon: rights === mark.id && !activeGoal ? Check : ShieldCheck,
      active: rights === mark.id && !activeGoal,
      onSelect: () => onRights(rights === mark.id && !activeGoal ? "all" : mark.id),
    })),
    ...(Object.keys(PRESET_MARKS) as Exclude<MarketEcosystemPresetId, "all">[]).map((id) => ({
      label: t(PRESET_MARKS[id][0], PRESET_MARKS[id][1]),
      icon: presetId === id && !activeGoal ? Check : Shapes,
      active: presetId === id && !activeGoal,
      onSelect: () => onPreset(presetId === id && !activeGoal ? "all" : id),
    })),
    ...MARKET_BEGINNER_GOALS.map((goal) => ({
      label: t(goal.labelKo, goal.labelEn),
      icon: goal.id === goalId ? Check : Target,
      active: goal.id === goalId,
      onSelect: () => (goal.id === goalId ? onClearGoal() : onGoal(goal)),
    })),
  ];

  return (
    <header className="market-home-head">
      <div className="market-home-head__row">
        <h1 className="market-home-head__title" tabIndex={-1}>{t("소재 마켓", "Materials")}</h1>
        <MarketHomeSearch className="market-home-head__search" queryValue={searchDraft} onQueryChange={onSearchDraft} />
        <div className="market-home-head__tools">
          {showFilter ? <MoreMenu label={t("거르기", "Filter")} icon={SlidersHorizontal} items={filterItems} className="market-home-head__filter" defaultOpen={filterRequested} /> : null}
          <MoreMenu label={t("더보기", "More")} items={extras.append(showFilter ? more : [filterEntry, ...more])} />
        </div>
      </div>
      {hasMarks ? (
        <ul className="market-home-head__marks" aria-label={t("켜진 조건", "Active filters")} data-testid="market-active-marks">
          {activeGoal ? (
            <Mark label={t(activeGoal.shortKo, activeGoal.shortEn)} clearLabel={t("선택 해제", "Clear goal")} onClear={onClearGoal}>
              <Target size={14} aria-hidden="true" />
            </Mark>
          ) : null}
          {presetMark ? (
            <Mark label={t(presetMark[0], presetMark[1])} clearLabel={t(`${presetMark[0]} 해제`, `Clear ${presetMark[1]}`)} onClear={onClearPreset} />
          ) : null}
          {activeRights && !activeGoal ? (
            <Mark label={t(activeRights.ko, activeRights.en)} clearLabel={t(`${activeRights.ko} 해제`, `Clear ${activeRights.en}`)} onClear={() => onRights("all")}>
              <MarketRightsShape shape={activeRights.shape} />
            </Mark>
          ) : null}
        </ul>
      ) : null}
      <PageExtrasDock control={extras.control} inMenu={more.length > 0} />
    </header>
  );
}
