import { AGE_LABEL_KEY, STATUS_LABEL_KEY, WORK_TYPE_LABEL_KEY } from "./search-explorer-constants";

import { PLATFORM_LIST } from "@/shared/lib/platforms";
import type { TitleFilterState } from "@/shared/lib/title-filters";

/** 켜 둔 조건 하나. 누르면 without을 적용해 그 조건만 끈다. */
export interface SearchFilterToken {
  readonly key: string;
  readonly label: string;
  readonly without: (filters: TitleFilterState) => TitleFilterState;
}

type ListKey = "types" | "genres" | "tags" | "status" | "platforms" | "ages";

function listTokens<K extends ListKey>(
  filters: TitleFilterState,
  key: K,
  label: (value: TitleFilterState[K][number]) => string | undefined,
): SearchFilterToken[] {
  const values: readonly TitleFilterState[K][number][] = filters[key];
  return values.flatMap((value) => {
    const text = label(value);
    return text === undefined ? [] : [{
      key: `${key}:${value}`,
      label: text,
      without: (current: TitleFilterState) => ({
        ...current,
        [key]: (current[key] as readonly TitleFilterState[K][number][]).filter((entry) => entry !== value),
      }),
    }];
  });
}

export function buildSearchFilterTokens(
  filters: TitleFilterState,
  freeOnly: boolean,
  t: (key: string) => string,
): SearchFilterToken[] {
  const tokens: SearchFilterToken[] = [
    ...listTokens(filters, "types", (value) => t(WORK_TYPE_LABEL_KEY[value])),
    ...listTokens(filters, "genres", (value) => value),
    ...listTokens(filters, "tags", (value) => `#${value}`),
    ...listTokens(filters, "status", (value) => t(STATUS_LABEL_KEY[value])),
    ...listTokens(filters, "platforms", (value) => PLATFORM_LIST.find((platform) => platform.id === value)?.name),
    ...listTokens(filters, "ages", (value) => t(AGE_LABEL_KEY[value])),
  ];
  if (filters.minRating > 0) {
    tokens.push({ key: "minRating", label: `${filters.minRating}★+`, without: (current) => ({ ...current, minRating: 0 }) });
  }
  if (filters.yearRange) {
    const [from, to] = filters.yearRange;
    tokens.push({
      key: "year",
      label: from === 0 ? t("search.explorer.year.upto2013") : `${from}-${to}`,
      without: (current) => ({ ...current, yearRange: null }),
    });
  }
  if (freeOnly) {
    tokens.push({ key: "freeOnly", label: t("search.explorer.option.freeOnly"), without: (current) => ({ ...current, pricing: [] }) });
  }
  if (filters.adaptedOnly) {
    tokens.push({ key: "adaptedOnly", label: t("search.explorer.option.adapted"), without: (current) => ({ ...current, adaptedOnly: false }) });
  }
  if (filters.savedOnly) {
    tokens.push({ key: "savedOnly", label: t("search.explorer.savedOnly"), without: (current) => ({ ...current, savedOnly: false }) });
  }
  return tokens;
}
