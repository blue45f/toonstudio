import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";

import { RESOURCE_MENU_GROUPS, RESOURCE_PAGES, resourceMenuGroupPages } from "./navigation";

import "@/shared/components/scene/scene.css";
import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveResearchPinboardFilter } from "@/shared/lib/unified-surface-governance";

function normalizeTerm(value: string) {
  return value.normalize("NFKC").toLowerCase().trim();
}

/**
 * 그림 귀퉁이의 이름표 하나. 누르면 자료실의 모든 화면을 찾아 옮겨 갈 수 있다.
 * `control`을 주면 이름표 없이 창만 두고, 여는 일은 머리의 더보기가 맡는다.
 */
export function ResearchNavigation({ pathname, control }: {
  readonly pathname: string;
  readonly control?: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void };
}) {
  const bt = useBilingual("ResearchNavigation");
  const field = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = control ? control.open : ownOpen;
  const setOpen = control ? control.onOpenChange : setOwnOpen;
  const [query, setQuery] = useState("");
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

  const leave = () => setOpen(false);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {control ? null : <Dialog.Trigger asChild>
        <button
          type="button"
          className="more-menu__trigger scene-switch"
          data-named="true"
          data-research-task-menu=""
          aria-label={bt("자료실, 다른 화면으로", "Library, go to another page")}
        >
          <span>{bt("자료실", "Library")}</span>
          <ChevronDown size={16} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className="more-menu__scrim" />
        <Dialog.Content
          className="research-menu-panel research-task-menu"
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            // 이름표가 없으면 Radix가 돌아갈 곳을 모른다. 창을 연 더보기로 돌려준다.
            if (!control) return;
            event.preventDefault();
            opener.current?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(event) => {
            // 한글 조합 중의 Escape는 입력기 몫이고, 찾는 말이 있으면 먼저 그 말만 지운다.
            if (event.isComposing) event.preventDefault();
            else if (query && event.target === field.current) {
              event.preventDefault();
              setQuery("");
            }
          }}
        >
          <Dialog.Title className="sr-only">{bt("자료실", "Library")}</Dialog.Title>
      <nav aria-label={bt("창작 리서치 메뉴", "Creative research menu")}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Link to="/research" onClick={leave} aria-current={pathname === "/research" ? "page" : undefined} className="flex min-h-11 items-center rounded-lg px-3 text-sm font-bold text-accent hover:bg-accent-soft">{bt("리서치 데스크", "Research desk")}</Link>
          {pinboardProjection ? (
            <Link
              to={pinboardProjection.canonicalHref}
              onClick={leave}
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
              onClick={leave}
              aria-current={current?.path === page.path ? "page" : undefined}
              aria-label={tx(page.title)}
            >
              {tx(page.title)}
              {phrase && <span>{tx(page.description)}</span>}
            </Link>
          ))}
        </div>
      </nav>
          <Dialog.Close className="research-menu-panel__close" aria-label={bt("닫기", "Close")}><X size={20} aria-hidden="true" /></Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
