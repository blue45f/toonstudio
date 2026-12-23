import { QueryInput } from "@/shared/components/QueryInput";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { MY_SPACE_CATEGORIES, filterMySpaceDestinations, isMySpaceCategory } from "./my-space-destinations";
import type { MySpaceCategory } from "./my-space-destinations";

export interface MySpaceFinderProps {
  readonly role: string;
  readonly query: string;
  readonly onRole: (role: MySpaceCategory) => void;
  readonly onQuery: (query: string) => void;
  readonly onClose: () => void;
  readonly onReset: () => void;
  readonly focusOnOpen?: boolean;
}

/** 더보기의 "찾기"로 여는 바로가기 찾기. 주소의 role·q가 단일 출처라 공유한 주소에서 같은 결과가 열린다. */
export function MySpaceFinder({ role, query, onRole, onQuery, onClose, onReset, focusOnOpen = false }: MySpaceFinderProps) {
  const bt = useBilingual("MySpaceHubPage");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const chipRefs = useRef<Partial<Record<MySpaceCategory, HTMLButtonElement | null>>>({});
  const results = filterMySpaceDestinations(role, query);
  const activeRole: MySpaceCategory = isMySpaceCategory(role) ? role : "all";
  const labels: Record<MySpaceCategory, string> = {
    all: bt("전체", "All"), reader: bt("읽기", "Reading"), creator: bt("창작", "Creating"), account: bt("계정", "Account"),
  };

  useEffect(() => {
    if (!focusOnOpen) return undefined;
    // 더보기가 닫히며 초점을 단추로 돌려준 뒤에 입력칸으로 옮긴다.
    inputRef.current?.focus();
    const timer = window.setTimeout(() => {
      if (document.activeElement !== inputRef.current) inputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [focusOnOpen]);

  const pick = (next: MySpaceCategory) => {
    onRole(next);
    chipRefs.current[next]?.focus();
  };
  const onChipKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const index = MY_SPACE_CATEGORIES.indexOf(activeRole);
    const last = MY_SPACE_CATEGORIES.length - 1;
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? MY_SPACE_CATEGORIES[(index + 1) % MY_SPACE_CATEGORIES.length]
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? MY_SPACE_CATEGORIES[(index - 1 + MY_SPACE_CATEGORIES.length) % MY_SPACE_CATEGORIES.length]
        : event.key === "Home" ? MY_SPACE_CATEGORIES[0] : event.key === "End" ? MY_SPACE_CATEGORIES[last] : undefined;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (!next) return;
    event.preventDefault();
    pick(next);
  };

  return (
    <section className="my-finder" aria-label={bt("바로가기 찾기", "Find a shortcut")} data-testid="my-space-finder">
      <div className="my-finder__bar">
        <QueryInput
          ref={inputRef}
          id="my-space-destination-search"
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
          aria-label={bt("바로가기 찾기", "Find a shortcut")}
          placeholder={bt("찾기", "Find")}
          data-testid="my-space-destination-search"
          className="my-finder__input"
        />
        <button type="button" className="my-finder__close" onClick={onClose} aria-label={bt("찾기 닫기", "Close search")} data-testid="my-space-finder-close">
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div role="group" aria-label={bt("묶음", "Group")} className="my-finder__chips">
        {MY_SPACE_CATEGORIES.map((id) => (
          <button
            key={id}
            ref={(node) => { chipRefs.current[id] = node; }}
            type="button"
            data-testid={`my-space-role-filter-${id}`}
            aria-pressed={activeRole === id}
            onClick={() => pick(id)}
            onKeyDown={onChipKey}
            className="my-finder__chip"
          >
            {labels[id]}
          </button>
        ))}
      </div>
      <p className="sr-only" aria-live="polite" data-testid="my-space-filter-status">{`${results.length}`}</p>
      {results.length > 0 ? (
        <ul className="my-finder__list" data-testid="my-space-finder-results">
          {results.map((entry) => (
            <li key={entry.href}>
              <Link href={entry.href} className="my-finder__item">{bt(entry.ko, entry.en)}</Link>
            </li>
          ))}
        </ul>
      ) : (
        <div role="status" className="my-finder__empty" data-testid="my-space-filter-empty">
          <span aria-hidden="true">0</span>
          <button type="button" data-testid="my-space-filter-reset" className="my-finder__chip" onClick={() => { onReset(); chipRefs.current.all?.focus(); }}>
            {bt("전체 보기", "Show all")}
          </button>
        </div>
      )}
    </section>
  );
}
