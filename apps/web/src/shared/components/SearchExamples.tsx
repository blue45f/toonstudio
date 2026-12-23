import { Search } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import "./search-examples.css";

export interface SearchExample {
  readonly label: string;
  readonly onPick: () => void;
}

/** 손가락 화면에서는 고른 뒤 자판을 내려 결과가 보이게 한다. */
const touchScreen = () => typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

/**
 * 글 입력 칸 하나를 감싼다. 빈 칸에 초점이 오면 예시가 아래로 열리고(↓ 옮기기 · Enter 고르기 · Esc 닫기),
 * 글이 있을 때만 칸 안쪽 끝에 찾기 단추가 나온다. 단추가 없어도 Enter는 늘 폼을 보낸다.
 */
export function SearchExamples({ filled, examples, submitLabel, disabled, className, children }: {
  readonly filled: boolean;
  readonly examples: readonly SearchExample[];
  readonly submitLabel: string;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const bt = useBilingual("SearchExamples");
  const [open, setOpen] = useState(false);
  const showing = open && !filled && examples.length > 0;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || filled) return;
    const input = event.currentTarget.querySelector("input");
    if (event.key === "Escape") {
      if (!showing) return;
      event.preventDefault();
      event.stopPropagation();
      input?.focus();
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown" && event.target === input && !showing) {
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (!showing || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-search-example]")];
    const current = items.findIndex((item) => item === event.target);
    if (current < 0 && event.key !== "ArrowDown") return;
    event.preventDefault();
    if (event.key === "ArrowUp" && current === 0) { input?.focus(); return; }
    const next = event.key === "Home" ? 0
      : event.key === "End" ? items.length - 1
        : event.key === "ArrowUp" ? current - 1 : (current + 1) % items.length;
    items[next]?.focus();
  };

  return (
    <div role="presentation" className={className ? `search-examples ${className}` : "search-examples"} data-filled={filled || undefined}
      onFocus={(event) => { if (event.target instanceof HTMLInputElement) setOpen(true); }}
      onInput={() => setOpen(true)}
      onClick={(event) => { if (event.target instanceof HTMLInputElement) setOpen(true); }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={onKeyDown}>
      {children}
      {filled ? (
        <button type="submit" className="search-examples__go" disabled={disabled} aria-label={submitLabel}>
          <Search size={20} aria-hidden="true" />
        </button>
      ) : null}
      {showing ? (
        <div role="group" aria-label={bt("추천 검색어", "Suggested searches")} className="search-examples__list">
          {examples.map((example) => (
            <button key={example.label} type="button" data-search-example="" className="search-examples__item"
              // 누르는 동안 칸의 초점을 지킨다. 초점을 잃으면 목록이 먼저 닫혀 누른 것이 사라진다.
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                const input = event.currentTarget.closest(".search-examples")?.querySelector("input");
                // 키보드로 고르면(detail 0) 손가락 화면이라도 초점을 칸에 남긴다.
                if (event.detail > 0 && touchScreen()) input?.blur();
                else input?.focus();
                setOpen(false);
                example.onPick();
              }}>
              <Search size={16} aria-hidden="true" />{example.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
