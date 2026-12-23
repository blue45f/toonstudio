import { useEffect, useId, useRef, useState } from "react";
import { Clock3, Search, TrendingUp, X, type LucideIcon } from "lucide-react";

import type { MaterialAsset } from "../material-atlas/model";
import { RESOURCE_INPUT } from "../navigation";
import {
  TRENDING_MATERIAL_KEYWORDS,
  buildMaterialSuggestions,
  clearRecentMaterialSearches,
  getRecentMaterialSearches,
} from "./material-search-ux";
import "./material-discovery.css";
import { QueryInput } from "@/shared/components/QueryInput";

interface Props {
  value: string;
  assets: readonly MaterialAsset[];
  onChange: (value: string) => void;
  onSubmitSearch: (value: string) => void;
}

/** 자동완성·인기 검색어·최근 검색을 담은 소재 검색창. */
export function MaterialSearchAutocomplete({ value, assets, onChange, onSubmitSearch }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState<string[]>(() => getRecentMaterialSearches());
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputId = useId();
  const listId = `${inputId}-suggest`;
  const typed = value.trim();
  const suggestions = buildMaterialSuggestions(value, assets, 5);
  // 이미 적은 말과 위에 나온 추천은 최근 검색에서 되풀이하지 않는다.
  const shown = new Set([typed, ...suggestions.map((item) => item.value)].map((term) => term.toLowerCase()));
  const recentMatches = recent
    .filter((term) => term.toLowerCase().includes(typed.toLowerCase()) && !shown.has(term.toLowerCase()))
    .slice(0, 5);
  const trending = typed ? [] : TRENDING_MATERIAL_KEYWORDS.slice(0, 6).filter((term) => !recentMatches.includes(term));
  const options: string[] = [...suggestions.map((item) => item.value), ...trending, ...recentMatches];
  const showDropdown = open && options.length > 0;

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, []);
  useEffect(() => { setActive(-1); }, [value]);

  const search = (term: string) => {
    setOpen(false);
    onSubmitSearch(term);
    setRecent(getRecentMaterialSearches());
  };
  const choose = (term: string) => { onChange(term); search(term); };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && showDropdown) { event.preventDefault(); setOpen(false); }
    else if (event.key === "Enter") {
      event.preventDefault();
      const picked = showDropdown ? options[active] : undefined;
      if (picked) choose(picked);
      else if (typed) search(typed); // 고른 추천이 없으면 적은 말로 찾고, 결과를 가리던 목록을 닫는다.
      else setOpen(false);
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length) {
      event.preventDefault();
      if (!showDropdown) setOpen(true);
      else if (event.key === "ArrowDown") setActive((index) => (index + 1) % options.length);
      else setActive((index) => (index <= 0 ? options.length : index) - 1);
    }
  };
  const row = (term: string, index: number, Icon: LucideIcon, hint?: string) => <button type="button" key={term} role="option"
    id={`${listId}-${index}`} aria-selected={active === index} data-active={active === index} tabIndex={-1} onClick={() => choose(term)}>
    <Icon size={14} aria-hidden="true" className="text-fg-3" />{term}{hint && <span className="md-suggest-kind">{hint}</span>}</button>;

  return <div ref={wrapRef} className="md-search-wrap min-w-0">
    <label htmlFor={inputId} className="sr-only">검색어</label>
    <div className="relative">
      <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
      <QueryInput id={inputId} type="search" autoComplete="off" role="combobox" aria-expanded={showDropdown} aria-controls={listId}
        aria-activedescendant={showDropdown && options[active] ? `${listId}-${active}` : undefined}
        className={`${RESOURCE_INPUT} pl-9 pr-9`} value={value} maxLength={80}
        placeholder="대리석 바닥, 나무"
        onChange={(event) => { onChange(event.target.value); setOpen(true); }}
        onFocus={() => { setRecent(getRecentMaterialSearches()); setOpen(true); }}
        onKeyDown={onKeyDown} />
      {value && <button type="button" aria-label="검색어 지우기" onClick={() => onChange("")}
        className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-fg-3 hover:bg-raised hover:text-fg"><X size={15} aria-hidden="true" /></button>}
    </div>
    {showDropdown && <div className="md-suggest">
      <div id={listId} role="listbox" aria-label="검색어 제안">
        {suggestions.length > 0 && <div role="group" aria-label="추천 검색어">
          <p aria-hidden="true" className="md-suggest-section">추천 검색어</p>
          {suggestions.map(({ value: term, kind, count }, index) => row(term, index, Search, kind !== "title" && count > 0 ? `${count}개` : undefined))}
        </div>}
        {trending.length > 0 && <div role="group" aria-label="인기 검색어">
          <p aria-hidden="true" className="md-suggest-section">인기 검색어</p>
          {trending.map((term, index) => row(term, index, TrendingUp))}
        </div>}
        {recentMatches.length > 0 && <div role="group" aria-label="최근 검색어">
          <p aria-hidden="true" className="md-suggest-section">최근 검색어</p>
          {recentMatches.map((term, index) => row(term, suggestions.length + trending.length + index, Clock3))}
        </div>}
      </div>
      {recentMatches.length > 0 && <button type="button" className="md-suggest-clear" onClick={() => { clearRecentMaterialSearches(); setRecent([]); }}>
        <X size={14} aria-hidden="true" />최근 검색 지우기</button>}
    </div>}
  </div>;
}
