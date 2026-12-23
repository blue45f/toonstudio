import { X } from "lucide-react";

import { DISCOVER_TAG_FINDER_CHIPS, type TagTriggerFilterState } from "./discover-tag-trigger-finder";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { PLATFORMS } from "@/shared/lib/platforms";
import { AGE_LABEL, STATUS_LABEL, TYPE_LABEL } from "@/shared/lib/taxonomy";
import { EMPTY_TITLE_FILTERS, PRICING_OPTIONS, countActiveTitleFilters, type TitleFilterState } from "@/shared/lib/title-filters";

interface Props {
  readonly filters: TitleFilterState;
  readonly finder: TagTriggerFilterState;
  readonly onChange: (next: TitleFilterState) => void;
  readonly onRemoveFinder: (id: string, excluded: boolean) => void;
  readonly onEmpty: () => void;
}

interface Chip {
  readonly key: string;
  readonly label: string;
  readonly remove: () => void;
}

const statusLabels = { ongoing: "Ongoing", completed: "Completed", hiatus: "On hiatus" };
const priceLabels = { free: "Free", "wait-free": "Wait for free", paid: "Paid", subscription: "Subscription" };

/** 필터 창에서 고른 조건을 목록 위에 드러내고 바로 뺀다. 상세 조건을 초기화해도 기피 소재는 직접 해제할 때까지 유지한다. */
export function ExploreActiveFilters({ filters, finder, onChange, onRemoveFinder, onEmpty }: Props) {
  const t = useBilingual("ExplorePage");
  const chips: Chip[] = [];
  const add = (key: string, label: string, patch: Partial<TitleFilterState>) => {
    chips.push({ key, label, remove: () => onChange({ ...filters, ...patch }) });
  };

  for (const genre of filters.genres) {
    add(`genre-${genre}`, genre, { genres: filters.genres.filter((value) => value !== genre) });
  }
  for (const type of filters.types) {
    add(`type-${type}`, t(TYPE_LABEL[type], type === "webtoon" ? "Webtoons" : "Web novels"),
      { types: filters.types.filter((value) => value !== type) });
  }
  for (const value of filters.status) {
    add(`status-${value}`, t(STATUS_LABEL[value], statusLabels[value]),
      { status: filters.status.filter((entry) => entry !== value) });
  }
  for (const value of filters.ages) {
    add(`age-${value}`, value === "all" ? t("전체이용가", "All ages") : t(AGE_LABEL[value], `${value}+`),
      { ages: filters.ages.filter((entry) => entry !== value) });
  }
  for (const value of filters.pricing) {
    const ko = PRICING_OPTIONS.find((option) => option.value === value)?.label ?? value;
    add(`pricing-${value}`, t(ko, priceLabels[value]), { pricing: filters.pricing.filter((entry) => entry !== value) });
  }
  for (const platform of filters.platforms) {
    add(`platform-${platform}`, PLATFORMS[platform]?.short ?? platform,
      { platforms: filters.platforms.filter((entry) => entry !== platform) });
  }
  for (const tag of filters.tags) {
    add(`tag-${tag}`, `#${tag}`, { tags: filters.tags.filter((entry) => entry !== tag) });
  }
  if (filters.minRating) {
    add("rating", t(`평점 ${filters.minRating}+`, `Rating ${filters.minRating}+`), { minRating: 0 });
  }
  if (filters.yearRange) {
    const [min, max] = filters.yearRange;
    const years = max === 9999 ? `${min}+` : min === 0 ? `–${max}` : `${min}–${max}`;
    add("year", t(`연재 시작 ${years}`, `First published ${years}`), { yearRange: null });
  }
  if (filters.savedOnly) add("saved", t("찜한 작품만", "Saved only"), { savedOnly: false });
  if (filters.adaptedOnly) add("adapted", t("원작 연결", "Adaptations"), { adaptedOnly: false });

  for (const { id, labelKo, labelEn, axis } of DISCOVER_TAG_FINDER_CHIPS) {
    const excluded = axis === "trigger-exclude";
    if ((excluded ? finder.excludeTriggerIds : finder.includeTagIds).includes(id)) {
      chips.push({ key: id, label: t(labelKo, labelEn), remove: () => onRemoveFinder(id, excluded) });
    }
  }

  const canReset = countActiveTitleFilters(filters) > 1;
  if (!chips.length && !canReset) return null;
  return (
    <div className="explore-room-applied" role="group" aria-label={t("적용 중인 조건", "Applied filters")}>
      {chips.map(({ key, label, remove }) => (
        <button key={key} type="button" className="min-h-12"
          aria-label={t(`${label} 해제`, `Remove ${label}`)}
          onClick={({ currentTarget }) => {
            const controls = Array.from(currentTarget.parentElement?.querySelectorAll("button[data-filter]") ?? []);
            const index = controls.indexOf(currentTarget);
            const neighbor = controls[index + 1] ?? controls[index - 1];
            if (neighbor instanceof HTMLButtonElement) neighbor.focus({ preventScroll: true });
            else onEmpty();
            remove();
          }}
          data-filter={key}
        >
          <span>{label}</span><X size={14} aria-hidden="true" />
        </button>
      ))}
      {canReset && (
        <button type="button" className="explore-room-reset min-h-12"
          onClick={() => { onEmpty(); onChange(EMPTY_TITLE_FILTERS); }}>
          {t("필터 전체 초기화", "Clear all filters")}
        </button>
      )}
    </div>
  );
}
