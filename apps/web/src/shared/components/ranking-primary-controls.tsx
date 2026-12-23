import { Flag, Flame, Gem, Heart, SlidersHorizontal, Sprout, Star, TrendingUp, Waves } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { PERIODS, RANK_AXES, type RankAxis, type RankPeriod } from "@/shared/lib/ranking";

import { RANK_AXIS_EN } from "./ranking-axis-names";
import "./ranking-primary-controls.css";

interface RankingPrimaryControlsProps {
  axis: RankAxis;
  onAxisChange: (axis: RankAxis) => void;
  filtersOpen: boolean;
  filterCount: number;
  onToggleFilters: () => void;
}

/** 기준마다 걸리는 그림과 표시. 한 목록에서 같은 그림을 두 번 쓰지 않는다. */
const AXIS_FACES: Readonly<Record<RankAxis, { readonly icon: LucideIcon; readonly scene: SceneId }>> = {
  popular: { icon: Flame, scene: "podium" },
  trending: { icon: TrendingUp, scene: "leap" },
  favorites: { icon: Heart, scene: "letters" },
  rating: { icon: Star, scene: "badge" },
  hidden: { icon: Gem, scene: "chest" },
  binge: { icon: Waves, scene: "scroll" },
  completed: { icon: Flag, scene: "summit" },
  rookie: { icon: Sprout, scene: "grow" },
};

const PERIOD_EN: Readonly<Record<RankPeriod, string>> = { daily: "Daily", weekly: "Weekly", monthly: "Monthly", all: "All time" };

/** 여덟 기준은 지금 기준이 적힌 이름표 하나로, 기간·플랫폼과 나머지 조건은 거르기 하나로 고른다. */
export function RankingPrimaryControls({
  axis, onAxisChange, filtersOpen, filterCount, onToggleFilters,
}: RankingPrimaryControlsProps) {
  const bt = useBilingual("RankingBoard");
  const axes = RANK_AXES.map((entry) => ({ key: entry.key, label: bt(entry.label, RANK_AXIS_EN[entry.key].label) }));
  const current = axes.find((entry) => entry.key === axis)?.label ?? "";

  return (
    <section className="ranking-primary-controls" aria-label={bt("랭킹 조건", "Ranking controls")}>
      <MoreMenu
        className="ranking-primary-axis"
        label={`${bt("랭킹 기준", "Ranking criterion")}: ${current}`}
        text={current}
        items={axes.map((entry) => ({
          id: entry.key,
          label: entry.label,
          icon: AXIS_FACES[entry.key].icon,
          scene: AXIS_FACES[entry.key].scene,
          active: axis === entry.key,
          onSelect: () => { if (entry.key !== axis) onAxisChange(entry.key); },
        }))}
      />
      <button type="button" className="ranking-primary-filter" onClick={onToggleFilters} aria-expanded={filtersOpen} aria-controls="ranking-client-filters">
        <SlidersHorizontal size={16} aria-hidden="true" />
        {bt("거르기", "Filter")}
        {filterCount > 0 ? <span className="ranking-primary-filter-count">{filterCount}</span> : null}
      </button>
    </section>
  );
}

/** 거르기 안의 기간. */
export function RankingPeriodSelect({ period, onPeriodChange }: {
  period: RankPeriod;
  onPeriodChange: (period: RankPeriod) => void;
}) {
  const bt = useBilingual("RankingBoard");
  return (
    <select
      aria-label={bt("랭킹 기간", "Ranking period")}
      className="ranking-primary-period"
      value={period}
      onChange={(event) => {
        const selected = PERIODS.find((entry) => entry.key === event.target.value);
        if (selected) onPeriodChange(selected.key);
      }}
    >
      {PERIODS.map((entry) => <option key={entry.key} value={entry.key}>{bt(entry.label, PERIOD_EN[entry.key])}</option>)}
    </select>
  );
}
