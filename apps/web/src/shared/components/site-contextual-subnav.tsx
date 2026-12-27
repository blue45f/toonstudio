import { useLocation } from "react-router-dom";

import {
  resolveCreationJourneyGroupIdForPath,
  resolveCreationJourneyGroupMeta,
  sortItemsByCreationJourney,
} from "@/shared/components/creation-journey-groups";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { canonicalSitePath } from "@/shared/lib/site-route-authority";
import {
  resolveContextualSubNavForPath,
  type ContextualSubNavGroup,
} from "@/shared/navigation/webtoon-platform-router-ux-model";

/**
 * 이웃 화면으로 건너가는 이름표 하나.
 * 이 묶음의 첫 마디 이름이 보이고, 지금 화면이 묶음 안에 있으면 그 화면 이름으로 바뀐다. 누르면 나머지가 열린다.
 */
export function SiteContextualSubNav({
  pathnameOverride,
  groupOverride,
  className,
}: {
  readonly pathnameOverride?: string;
  readonly groupOverride?: ContextualSubNavGroup;
  readonly className?: string;
} = {}) {
  useBilingualI18nRevision();
  const { pathname: currentPathname, search: currentSearch } = useLocation();
  const pathname = canonicalSitePath(pathnameOverride ?? currentPathname);
  const lang = useI18n((state) => state.lang);
  const isKo = lang.toLowerCase().startsWith("ko");

  const group = groupOverride ?? resolveContextualSubNavForPath(pathname);
  if (!group || group.items.length < 2) return null;

  const currentSearchString = pathnameOverride?.includes("?")
    ? pathnameOverride.slice(pathnameOverride.indexOf("?"))
    : pathname === canonicalSitePath(currentPathname) ? currentSearch : "";
  const search = new URLSearchParams(currentSearchString);
  // 같은 경로의 서재 탭은 쿼리까지 비교하고, 가장 구체적인 목적지 하나만 현재 위치로 표시한다.
  const currentItem = group.items.filter((item) => {
    const itemPath = canonicalSitePath(item.href);
    const pathMatches = item.exact ? pathname === itemPath
      : pathname === itemPath || pathname.startsWith(`${itemPath}/`);
    const params = new URLSearchParams(item.href.split("?")[1]);
    return pathMatches && [...params].every(([key, value]) => search.get(key) === value);
  }).sort((left, right) => right.href.length - left.href.length)[0];

  const title = isKo ? group.koTitle : group.enTitle;
  // 이름표에는 첫 마디만: "커뮤니티 · 갤러리 · 홍보" → "커뮤니티".
  const shortTitle = title.split(" · ")[0] ?? title;
  const activeJourneyGroupId = resolveCreationJourneyGroupIdForPath(
    currentItem?.href ?? pathname,
  );
  const groupedItems = sortItemsByCreationJourney(
    group.items,
    activeJourneyGroupId ?? "assets-learn",
  );

  return (
    <div
      data-contextual-subnav={group.id}
      data-journey-group={activeJourneyGroupId ?? undefined}
      className={className}
    >
      <SceneSwitch
        label={shortTitle}
        items={groupedItems.map(({ item, groupId }) => {
          const meta = resolveCreationJourneyGroupMeta(groupId);
          return {
            id: item.id,
            label: isKo ? item.koLabel : item.enLabel,
            group: isKo ? meta.koLabel : meta.enLabel,
            to: item.href,
            active: item === currentItem,
          };
        })}
      />
    </div>
  );
}
