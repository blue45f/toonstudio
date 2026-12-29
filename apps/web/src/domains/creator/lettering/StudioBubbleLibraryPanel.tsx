import { Clock3, Search, Star, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { BubbleVariant } from "../studio-assets";
import { writeStudioInsertDragPayload } from "../workspace/insert-drag-writer";

import { StudioBubbleVariantGlyph } from "./StudioBubbleVariantGlyph";
import {
  BUBBLE_LIBRARY_QUERY_LIMIT,
  buildBubbleLibrarySections,
  countUniqueBubbleLibraryVariants,
  getBubbleLibraryVariant,
  type BubbleLibraryPreferences,
} from "./studio-bubble-library";
import { studioBubbleVariantHint, studioBubbleVariantName } from "./studio-bubble-variant-names";

import { useT } from "@/shared/lib/i18n";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./studio-bubble-tool-i18n";
import "./studio-bubble-library-panel.css";

export interface StudioBubbleLibraryPanelProps {
  readonly preferences: BubbleLibraryPreferences;
  readonly insertionDisabled?: boolean;
  readonly onInsertBubble: (id: BubbleVariant) => void;
  readonly onMarkBubbleUsed: (id: BubbleVariant) => void;
  readonly onToggleFavorite: (id: BubbleVariant) => void;
}

function localizeText(t: (key: string, fallback?: string) => string, fallback: string, key: string): string {
  const translated = t(key, fallback);
  return translated === key ? fallback : translated;
}

export function StudioBubbleLibraryPanel({
  preferences,
  insertionDisabled = false,
  onInsertBubble,
  onMarkBubbleUsed,
  onToggleFavorite,
}: StudioBubbleLibraryPanelProps) {
  const t = useT();
  const bt = useBilingual("StudioBubbleLibraryPanel");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const filterRef = useRef<HTMLButtonElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const focusFavorite = useRef<BubbleVariant | null>(null);
  const dragging = useRef<BubbleVariant | null>(null);
  const [query, setQuery] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const sections = useMemo(() => {
    const options = { query, favoritesOnly, preferences };
    const matches = buildBubbleLibrarySections(options);
    if (matches.length || !query.trim()) return matches;

    // 기존 초성·동의어 검색에 없는 번역 이름과 쓰임으로도 찾을 수 있다.
    const term = query.trim().normalize("NFKC").toLowerCase();
    return buildBubbleLibrarySections({ ...options, query: "" }).flatMap((section) => {
      const variants = section.variants.filter(({ id }) =>
        [studioBubbleVariantName(bt, id), studioBubbleVariantHint(bt, id)]
          .some((text) => text.normalize("NFKC").toLowerCase().includes(term)),
      );
      return variants.length ? [{ ...section, variants }] : [];
    });
  }, [bt, favoritesOnly, preferences, query]);

  useEffect(() => {
    if (insertionDisabled) dragging.current = null;
  }, [insertionDisabled]);

  // 별을 누르면 항목이 다른 구역으로 옮겨진다. 필터에서 사라졌다면 필터로 돌아간다.
  useEffect(() => {
    const id = focusFavorite.current;
    if (!id) return;
    focusFavorite.current = null;
    const moved = resultsRef.current?.querySelector<HTMLButtonElement>(`[data-studio-bubble-favorite="${id}"]`);
    (moved ?? filterRef.current)?.focus();
  }, [preferences.favoriteIds]);

  const last = getBubbleLibraryVariant(preferences.recentIds[0]);
  const repeatLabel = localizeText(t, "최근 다시 넣기", "studio.bubble.library.repeatLast");
  const favoritesLabel = localizeText(t, "즐겨찾기", "studio.bubble.library.favorites");
  const sectionNames: Readonly<Record<string, string>> = {
    favorites: favoritesLabel,
    recent: bt("최근 사용", "Recently used"),
    "group:대사": bt("대사", "Dialogue"),
    "group:감정": bt("감정", "Emotions"),
    "group:연출·UI": bt("연출·UI", "Effects & UI"),
    "group:other": bt("기타", "Other"),
  };
  const chooseHint = insertionDisabled
    ? bt("편집이 잠겨 있어요.", "Editing is locked.")
    : localizeText(t, bt("클릭·탭하면 선택 컷/현재 화면에, 끌면 놓은 위치에 추가돼요",
      "Click or tap to insert, or drag to place."), "studio.bubble.chooseHint");
  const clearSearch = () => {
    setQuery("");
    searchInputRef.current?.focus();
  };

  return (
    <div className="studio-bubble-library" lang={getCurrentUiLocale()}>
      <div role="search" className="studio-bubble-library__search">
        <Search size={16} aria-hidden />
        <input
          ref={searchInputRef}
          data-studio-bubble-library-search="true"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === "Escape" && query) {
              event.preventDefault();
              event.stopPropagation();
              clearSearch();
            } else if (event.key === "ArrowDown" && !event.altKey && !event.ctrlKey && !event.metaKey) {
              event.preventDefault();
              event.stopPropagation();
              resultsRef.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
            }
          }}
          maxLength={BUBBLE_LIBRARY_QUERY_LIMIT}
          autoComplete="off"
          aria-label={localizeText(t, "말풍선 이름, 감정 또는 용도 검색", "studio.bubble.library.searchAria")}
          aria-controls="studio-bubble-library-results"
          aria-keyshortcuts="/"
          placeholder={localizeText(t, "이름·감정·용도 검색", "studio.bubble.library.searchPlaceholder")}
        />
        {query ? (
          <button type="button" onClick={clearSearch}
            aria-label={localizeText(t, "말풍선 검색어 지우기", "studio.bubble.library.clearSearch")}>
            <X size={17} aria-hidden />
          </button>
        ) : <kbd aria-hidden>/</kbd>}
      </div>

      <div className="studio-bubble-library__tools">
        <button
          type="button"
          ref={filterRef}
          data-studio-bubble-favorites-filter="true"
          aria-pressed={favoritesOnly}
          aria-controls="studio-bubble-library-results"
          onClick={() => setFavoritesOnly((current) => !current)}
        >
          <Star size={16} aria-hidden fill={favoritesOnly ? "currentColor" : "none"} />
          {favoritesLabel} {preferences.favoriteIds.length}
        </button>
        {last ? (
          <button
            type="button"
            disabled={insertionDisabled}
            data-studio-bubble-repeat-last={last.id}
            onClick={() => onInsertBubble(last.id)}
            aria-label={`${repeatLabel} · ${studioBubbleVariantName(bt, last.id)}`}
            title={insertionDisabled ? chooseHint : `${repeatLabel} · ${studioBubbleVariantName(bt, last.id)}`}
          >
            <Clock3 size={16} aria-hidden />
            <span>{repeatLabel}</span>
            <StudioBubbleVariantGlyph variant={last.id} className="studio-bubble-library__last" />
          </button>
        ) : null}
        <span role="status" aria-live="polite" aria-atomic="true" data-studio-bubble-result-count="true">
          {countUniqueBubbleLibraryVariants(sections)}{localizeText(t, "개", "studio.bubble.library.countSuffix")}
        </span>
      </div>

      <div
        ref={resultsRef}
        id="studio-bubble-library-results"
        role="group"
        aria-label={localizeText(t, bt("말풍선 종류", "Bubble types"), "studio.bubble.kindMenuAria")}
      >
        {sections.length > 0 ? (
          sections.map((section, index) => (
            <section key={section.id} role="group" aria-labelledby={`studio-bubble-section-${index}`}>
              <h3 id={`studio-bubble-section-${index}`}>
                {section.kind === "favorite" ? <Star size={14} aria-hidden fill="currentColor" /> : null}
                {section.kind === "recent" ? <Clock3 size={14} aria-hidden /> : null}
                {sectionNames[section.id] ?? section.label}
              </h3>
              <div role="list" aria-labelledby={`studio-bubble-section-${index}`}>
                {section.variants.map(({ id }) => {
                  const favorite = preferences.favoriteIds.includes(id);
                  const name = studioBubbleVariantName(bt, id);
                  const hint = studioBubbleVariantHint(bt, id);
                  const toggleLabel = localizeText(
                    t,
                    favorite ? "즐겨찾기 해제" : "즐겨찾기에 추가",
                    favorite ? "studio.bubble.library.unfavorite" : "studio.bubble.library.favorite",
                  );
                  return (
                    <div key={id} role="listitem" data-studio-bubble-variant={id}>
                      <button
                        type="button"
                        className="studio-bubble-library__insert"
                        disabled={insertionDisabled}
                        draggable={!insertionDisabled}
                        onClick={() => onInsertBubble(id)}
                        onDragStart={(event) => {
                          if (insertionDisabled) {
                            event.preventDefault();
                            return;
                          }
                          writeStudioInsertDragPayload(event.dataTransfer, { kind: "bubble", variant: id });
                          dragging.current = id;
                        }}
                        onDragEnd={(event) => {
                          const startedHere = dragging.current === id;
                          dragging.current = null;
                          if (startedHere && !insertionDisabled && event.dataTransfer.dropEffect !== "none") {
                            onMarkBubbleUsed(id);
                          }
                        }}
                        aria-describedby="studio-bubble-placement-help"
                        title={`${name} · ${hint} — ${chooseHint}`}
                      >
                        <StudioBubbleVariantGlyph variant={id} className="studio-bubble-library__glyph" />
                        {name}
                      </button>
                      <button
                        type="button"
                        data-studio-bubble-favorite={id}
                        aria-pressed={favorite}
                        aria-label={`${name} · ${toggleLabel}`}
                        title={toggleLabel}
                        onClick={(event) => {
                          if (document.activeElement === event.currentTarget) focusFavorite.current = id;
                          onToggleFavorite(id);
                        }}
                      >
                        <Star size={17} aria-hidden fill={favorite ? "currentColor" : "none"} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        ) : (
          <div className="studio-bubble-library__empty">
            <strong>
              {localizeText(
                t,
                favoritesOnly ? "조건에 맞는 즐겨찾기가 없어요" : "검색 결과가 없어요",
                favoritesOnly ? "studio.bubble.library.emptyFavorites" : "studio.bubble.library.emptySearch",
              )}
            </strong>
            <p>{localizeText(t, "감정·용도·한국어/영어 키워드로 다시 찾아보세요.", "studio.bubble.library.emptyHint")}</p>
            <button
              type="button"
              onClick={() => {
                setFavoritesOnly(false);
                clearSearch();
              }}
            >
              {localizeText(t, "전체 말풍선 보기", "studio.bubble.library.reset")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
