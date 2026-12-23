import { Search } from "lucide-react";

import { RESOURCE_BUTTON } from "./navigation";
import { RESOURCE_SEARCH_CONFIG, type ResourceSearchProvider } from "./resource-search-config";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 검색 전·빈 결과용 조용한 선 아이콘 마커. */
export function EmptySearchArt() {
  return (
    <span aria-hidden="true" className="mb-3 grid size-10 place-items-center rounded-lg border border-line bg-card text-fg-3">
      <Search size={18} strokeWidth={1.75} />
    </span>
  );
}

/** 누르면 바로 찾는 말. 검색 칸 아래 한 줄로 둔다. */
export function ResourceExampleQueries({ provider, onRunSearch, except }: {
  readonly provider: ResourceSearchProvider;
  readonly onRunSearch: (q: string) => void;
  /** 지금 찾은 말은 다시 권하지 않는다. */
  readonly except?: string;
}) {
  const bt = useBilingual("ResourceExampleQueries");
  return (
    <div role="group" aria-label={bt("추천 검색어", "Suggested searches")} className="resource-example-queries">
      {RESOURCE_SEARCH_CONFIG[provider].examples.filter((value) => value !== except).map((value) => (
        <button key={value} type="button" className={RESOURCE_BUTTON} onClick={() => onRunSearch(value)}>{value}</button>
      ))}
    </div>
  );
}

/**
 * 검색 전 정직한 빈 상태 — 추천 검색어만 둔다. 대표 자료를 확인하지 못했을 때 타일을 꾸며 내지 않는다.
 * apiNote는 "검색할 때만 가져온다"는 안내를 붙일 때만 true다. 큐레이션·
 * 카테고리 확인을 이미 시도한 표면(Poly Haven 카테고리 가이드)은 false로 둔다.
 */
export function ResourcePreSearchFallback({ provider, onRunSearch, apiNote }: { provider: ResourceSearchProvider; onRunSearch: (q: string) => void; apiNote: boolean }) {
  const bt = useBilingual("ResourcePreSearchFallback");
  return (
    <div data-resource-pre-search="">
      <ResourceExampleQueries provider={provider} onRunSearch={onRunSearch} />
      {apiNote && <PageExtra><p className="m-0 text-xs text-fg-2">{bt("검색할 때만 제공처에서 결과를 가져와요.", "Results are fetched from the source only when you search.")}</p></PageExtra>}
    </div>
  );
}
