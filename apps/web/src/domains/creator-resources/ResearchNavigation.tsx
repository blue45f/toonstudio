import { ChevronDown, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { RESOURCE_MENU_GROUPS, RESOURCE_PAGES, resourceMenuGroupPages } from "./navigation";

import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveResearchPinboardFilter } from "@/shared/lib/unified-surface-governance";

function normalizeTerm(value: string) {
  return value.normalize("NFKC").toLowerCase().trim();
}

/** 자료를 찾는 본문 앞에는 현재 위치와 메뉴 진입점 하나만 둔다. */
export function ResearchNavigation({ pathname }: { readonly pathname: string }) {
  const bt = useBilingual("ResearchNavigation");
  const menu = useRef<HTMLDetailsElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const element = menu.current;
    if (!element) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !element.open || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.target === field.current && field.current?.value) {
        setQuery("");
        return;
      }
      element.open = false;
      element.querySelector("summary")?.focus({ preventScroll: true });
    };
    element.addEventListener("keydown", onKeyDown);
    return () => element.removeEventListener("keydown", onKeyDown);
  }, []);
  const tx = (value: string) => translateCurrentStaticSourceText("domains.creator.resources.ResourceLayout", "ko", value);
  const current = RESOURCE_PAGES.filter((page) => pathname === page.path || pathname.startsWith(`${page.path}/`))
    .sort((left, right) => right.path.length - left.path.length)[0];
  const initial = RESOURCE_MENU_GROUPS.find((group) => group.paths.includes(current?.path ?? "")) ?? RESOURCE_MENU_GROUPS[0];
  const [groupId, setGroupId] = useState(initial.id);
  const group = RESOURCE_MENU_GROUPS.find((item) => item.id === groupId) ?? initial;
  const pinboardProjection = pathname !== "/research" ? resolveResearchPinboardFilter(pathname) : null;
  const phrase = normalizeTerm(query);
  const words = phrase.split(/\s+/u);
  const pages = phrase
    ? RESOURCE_PAGES.slice(1).filter((page) => {
        const terms = normalizeTerm([page.title, page.description, tx(page.title), tx(page.description), page.path].join(" "));
        return words.every((word) => terms.includes(word));
      })
    : resourceMenuGroupPages(group);

  return (
    <details ref={menu} className="research-task-menu group/research" data-research-task-menu data-resource-search-menu>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2"><Search size={17} aria-hidden="true" />{bt("리서치 메뉴", "Research menu")}</span>
        <span className="ml-auto truncate text-xs font-medium text-fg-2">{current ? tx(current.title) : null}</span>
        <ChevronDown size={16} className="shrink-0 transition-transform group-open/research:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <nav aria-label={bt("창작 리서치 메뉴", "Creative research menu")} className="mt-2 rounded-xl border border-line bg-panel p-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Link to="/research" aria-current={pathname === "/research" ? "page" : undefined} className="flex min-h-11 items-center rounded-lg px-3 text-sm font-bold text-accent hover:bg-accent-soft">{bt("리서치 데스크", "Research desk")}</Link>
          {pinboardProjection ? (
            <Link
              to={pinboardProjection.canonicalHref}
              data-testid="research-pinboard-projection-link"
              className="flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-bold text-fg-2 hover:border-accent/60 hover:text-accent"
            >
              {bt(
                `통합 핀보드 필터로 보기 (${pinboardProjection.labelKo})`,
                `Open in unified pinboard (${pinboardProjection.category})`,
              )}
            </Link>
          ) : null}
        </div>
        <div className="research-finder">
          <Search size={16} aria-hidden="true" />
          <input
            ref={field}
            type="search"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            aria-label={bt("자료실 메뉴 찾기", "Find a research tool")}
            placeholder={bt("출처나 소재로 찾기 · NASA, 복식, HDRI", "Find a source or material · NASA, costumes, HDRI")}
          />
          {query && (
            <button
              type="button"
              aria-label={bt("메뉴 검색 지우기", "Clear menu search")}
              onClick={() => { setQuery(""); field.current?.focus(); }}
            >
              <X size={17} aria-hidden="true" />
            </button>
          )}
        </div>
        <div role="group" aria-label={bt("리서치 메뉴 묶음", "Research menu groups")} className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {RESOURCE_MENU_GROUPS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={!phrase && group.id === item.id}
              onClick={() => { setGroupId(item.id); setQuery(""); }}
            >
              {bt(...item.title)}
            </button>
          ))}
        </div>
        <p role="status" className="research-finder-status">
          {phrase ? (pages.length
            ? bt(`전체 메뉴에서 ${pages.length}개 찾음`, `${pages.length} found across all groups`)
            : bt("다른 출처명을 입력하거나 위에서 분야를 골라 보세요.", "Try a different source or choose a group above.")) : null}
        </p>
        <div className="research-finder-links grid sm:grid-cols-2 lg:grid-cols-3">
          {pages.map((page) => (
            <Link
              key={page.path}
              to={page.path}
              aria-current={current?.path === page.path ? "page" : undefined}
              aria-label={tx(page.title)}
            >
              {tx(page.title)}
              {phrase && <span>{tx(page.description)}</span>}
            </Link>
          ))}
        </div>
      </nav>
    </details>
  );
}
