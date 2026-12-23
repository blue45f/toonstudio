import { ArrowDownWideNarrow, Flame, Hash, RefreshCw, Timer, UserRound } from "lucide-react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import { KIND_ITEMS, type FanCafeKindFilter } from "./fan-cafe-constants";

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("FanCafePanel", ko, en);

export type FanCafeSort = "popular" | "recent";

export interface FanCafeFeedMenuProps {
  readonly kind: FanCafeKindFilter;
  readonly onKind: (kind: FanCafeKindFilter) => void;
  readonly sort: FanCafeSort;
  readonly onSort: (sort: FanCafeSort) => void;
  /** 로그인했을 때만 준다. */
  readonly mine?: { readonly checked: boolean; readonly onChange: (checked: boolean) => void };
  readonly autoRefresh: boolean;
  readonly onAutoRefresh: (enabled: boolean) => void;
  readonly onRefresh: () => void;
  readonly tags: readonly (readonly [tag: string, count: number])[];
  readonly selectedTag: string | null;
  readonly onTag: (tag: string | null) => void;
}

/** 갈래·정렬·내 글·새로고침은 이름표 하나, 태그는 글에 달렸을 때만 이름표 하나. 단추에는 지금 고른 값이 적힌다. */
export function FanCafeFeedMenu({
  kind, onKind, sort, onSort, mine, autoRefresh, onAutoRefresh, onRefresh, tags, selectedTag, onTag,
}: FanCafeFeedMenuProps) {
  const kindItem = KIND_ITEMS.find((item) => item.value === kind);
  const chosen = [
    ...(kind !== "all" && kindItem ? [bi(kindItem.label, kindItem.labelEn)] : []),
    ...(mine?.checked ? [bi("내 글", "Mine")] : []),
    ...(sort === "popular" ? [bi("인기순", "Popular")] : []),
  ];
  const choices = bi("글 갈래와 정렬", "Post types and order");
  return (
    <>
      <MoreMenu
        label={chosen.length ? `${choices}: ${chosen.join(", ")}` : choices}
        text={chosen.length ? chosen.join(" · ") : bi("갈래", "Topics")}
        items={[
          ...KIND_ITEMS.map((item) => ({
            id: item.value, label: bi(item.label, item.labelEn), scene: item.scene,
            active: kind === item.value, onSelect: () => { if (kind !== item.value) onKind(item.value); },
          })),
          { id: "recent", label: bi("최신순", "Newest"), icon: ArrowDownWideNarrow, active: sort === "recent", onSelect: () => { if (sort !== "recent") onSort("recent"); } },
          { id: "popular", label: bi("인기순", "Popular"), icon: Flame, active: sort === "popular", onSelect: () => { if (sort !== "popular") onSort("popular"); } },
          ...(mine ? [{ id: "mine", label: bi("내 글만 보기", "Only my posts"), icon: UserRound, active: mine.checked, onSelect: () => mine.onChange(!mine.checked) }] : []),
          { id: "auto", label: bi("자동 갱신", "Auto sync"), icon: Timer, active: autoRefresh, onSelect: () => onAutoRefresh(!autoRefresh) },
          { id: "refresh", label: bi("새로고침", "Refresh"), icon: RefreshCw, onSelect: onRefresh },
        ]}
      />
      {tags.length > 0 ? (
        <MoreMenu
          label={selectedTag ? `${bi("태그", "Tags")}: #${selectedTag}` : bi("태그", "Tags")}
          text={selectedTag ? `#${selectedTag}` : bi("태그", "Tags")}
          items={tags.map(([tag, count]) => ({
            id: tag, label: `#${tag} ${count}`, icon: Hash, active: selectedTag === tag,
            onSelect: () => onTag(selectedTag === tag ? null : tag),
          }))}
        />
      ) : null}
    </>
  );
}
