import {
  ArrowRight,
  Bookmark,
  Box,
  Brush,
  CornerDownLeft,
  Grid2x2,
  Layers,
  Music,
  Search,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useModalFocus } from "@/shared/lib/use-modal-focus";

import {
  GLOBAL_ASSET_CATALOG,
  GLOBAL_ASSET_QUICK_HUBS,
  filterGlobalAssetCatalog,
  readPinnedGlobalAssetIds,
  readRecentGlobalAssetIds,
  recordRecentGlobalAssetId,
  togglePinnedGlobalAssetId,
  type GlobalAssetCatalogEntry,
  type GlobalAssetCategory,
  type GlobalAssetGenreFilter,
} from "./global-asset-search-index";
import "./global-asset-search-palette.css";

export interface GlobalAssetSearchPaletteProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onSelectAsset?: (asset: GlobalAssetCatalogEntry, targetHref: string) => void;
  readonly initialQuery?: string;
  readonly enableGlobalShortcut?: boolean;
  readonly onOpenRequest?: () => void;
}

const CATEGORY_TABS: readonly { readonly id: GlobalAssetCategory; readonly labelKo: string; readonly labelEn: string }[] =
  Object.freeze([
    { id: "all", labelKo: "전체", labelEn: "All" },
    { id: "3d-hero", labelKo: "3D 히어로", labelEn: "3D Heroes" },
    { id: "background", labelKo: "배경", labelEn: "Backgrounds" },
    { id: "brush", labelKo: "브러시", labelEn: "Brushes" },
    { id: "texture", labelKo: "텍스처", labelEn: "Textures" },
    { id: "pose", labelKo: "포즈", labelEn: "Poses" },
    { id: "sfx", labelKo: "효과음", labelEn: "SFX" },
  ]);

const GENRE_TABS: readonly { readonly id: GlobalAssetGenreFilter; readonly labelKo: string; readonly labelEn: string }[] =
  Object.freeze([
    { id: "all", labelKo: "전체 장르", labelEn: "All Genres" },
    { id: "로판", labelKo: "로판", labelEn: "Rofan" },
    { id: "서울·현대", labelKo: "서울·현대", labelEn: "Seoul / Modern" },
    { id: "무협", labelKo: "무협", labelEn: "Wuxia" },
    { id: "학원·일상", labelKo: "학원·일상", labelEn: "School / Slice" },
    { id: "공용", labelKo: "공용", labelEn: "Common" },
  ]);

function CategoryGlyph({ category }: { readonly category: GlobalAssetCatalogEntry["category"] }) {
  switch (category) {
    case "3d-hero": return <Box size={15} strokeWidth={1.8} aria-hidden="true" />;
    case "background": return <Layers size={15} strokeWidth={1.8} aria-hidden="true" />;
    case "brush": return <Brush size={15} strokeWidth={1.8} aria-hidden="true" />;
    case "texture": return <Grid2x2 size={15} strokeWidth={1.8} aria-hidden="true" />;
    case "pose": return <UserRound size={15} strokeWidth={1.8} aria-hidden="true" />;
    case "sfx": return <Music size={15} strokeWidth={1.8} aria-hidden="true" />;
  }
}

export function GlobalAssetSearchPalette({
  open,
  onClose,
  onSelectAsset,
  initialQuery = "",
  enableGlobalShortcut = false,
  onOpenRequest,
}: GlobalAssetSearchPaletteProps) {
  const bt = useBilingual("GlobalAssetSearchPalette");
  const isKo = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const navigate = useNavigate();

  const dialogTitleId = useId();
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  useModalFocus(backdropRef, open, { onEscape: onClose });

  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<GlobalAssetCategory>("all");
  const [genre, setGenre] = useState<GlobalAssetGenreFilter>("all");
  const [freeCommercialOnly, setFreeCommercialOnly] = useState(false);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<readonly string[]>(() => readPinnedGlobalAssetIds());
  const [recentIds, setRecentIds] = useState<readonly string[]>(() => readRecentGlobalAssetIds());
  const [activeIndex, setActiveIndex] = useState(0);

  const results = useMemo(
    () =>
      filterGlobalAssetCatalog(GLOBAL_ASSET_CATALOG, {
        query,
        category,
        genre,
        freeCommercialOnly,
        pinnedOnly,
        pinnedIds,
        recentIds,
      }),
    [query, category, genre, freeCommercialOnly, pinnedOnly, pinnedIds, recentIds],
  );
  const clampedActiveIndex = results.length === 0 ? -1 : Math.min(activeIndex, results.length - 1);

  const handleOpenDestination = useCallback(
    (asset: GlobalAssetCatalogEntry, targetHref: string) => {
      setRecentIds(recordRecentGlobalAssetId(asset.id));
      onSelectAsset?.(asset, targetHref);
      onClose();
      navigate(targetHref);
    },
    [navigate, onClose, onSelectAsset],
  );

  const handleTogglePin = useCallback((assetId: string) => {
    setPinnedIds(togglePinnedGlobalAssetId(assetId));
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (open && event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (!enableGlobalShortcut || !onOpenRequest) return;
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) onClose();
        else onOpenRequest();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enableGlobalShortcut, onClose, onOpenRequest, open]);

  useLayoutEffect(() => {
    // 첫 프레임부터 Escape가 바탕 안내 대신 열린 팔레트에 도착하게 한다.
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setPinnedIds(readPinnedGlobalAssetIds());
    setRecentIds(readRecentGlobalAssetIds());
  }, [open]);

  if (!open) return null;

  const activeItem = clampedActiveIndex >= 0 ? results[clampedActiveIndex] : undefined;

  const handleNavigationKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (results.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(results.length - 1);
    } else if (event.key === "Enter" && activeItem) {
      event.preventDefault();
      handleOpenDestination(activeItem, event.shiftKey ? activeItem.canvasHref : activeItem.href);
    }
  };

  return (
    <div ref={backdropRef} className="ts-cmdk-backdrop" data-testid="global-asset-search-backdrop">
      <button
        type="button"
        tabIndex={-1}
        className="ts-cmdk-dismiss-layer"
        aria-label={bt("소재 검색 배경 클릭으로 닫기", "Dismiss asset search dialog")}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogTitleId}
        data-testid="global-asset-search-dialog"
        className="ts-cmdk-dialog"
      >
        <div className="ts-cmdk-ribbon" aria-hidden="true" />
        <h2 id={dialogTitleId} className="sr-only">
          {bt("ToonStudio 통합 소재 검색 커맨드 팔레트", "ToonStudio Unified Asset Search Command Palette")}
        </h2>

        <div className="ts-cmdk-header">
          <Search size={18} strokeWidth={2} className="ts-cmdk-search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={activeItem ? `ts-cmdk-opt-${activeItem.id}` : undefined}
            aria-label={bt("소재 검색어 입력 (초성·한영·-제외어 지원)", "Search assets by Korean, Choseong, English or -exclude")}
            placeholder={bt(
              "3D 배경·로판·서울·무협·브러시·효과음 검색 (예: ㄹㅍ, 궁전, -효과음)",
              "Search 3D scenes, Rofan, Seoul, Wuxia, brushes, -sfx...",
            )}
            className="ts-cmdk-input"
            value={query}
            onKeyDown={handleNavigationKeyDown}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
          />
          <button type="button" className="ts-cmdk-close" onClick={onClose} aria-label={bt("소재 검색 닫기", "Close asset search")}>
            <X size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        <div className="ts-cmdk-filters">
          <div className="ts-cmdk-chip-row" role="group" aria-label={bt("소재 유형 필터", "Asset category filter")}>
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="ts-cmdk-chip"
                aria-pressed={category === tab.id}
                data-category-chip={tab.id}
                onClick={() => {
                  setCategory(tab.id);
                  setActiveIndex(0);
                }}
              >
                {isKo ? tab.labelKo : tab.labelEn}
              </button>
            ))}
          </div>

          <div className="ts-cmdk-chip-row">
            <button
              type="button"
              className="ts-cmdk-chip"
              data-pinned-toggle="true"
              aria-pressed={pinnedOnly}
              onClick={() => {
                setPinnedOnly((prev) => !prev);
                setActiveIndex(0);
              }}
            >
              <Bookmark size={14} strokeWidth={1.9} aria-hidden="true" />
              <span>{bt(`즐겨찾기 (${pinnedIds.length})`, `Pinned (${pinnedIds.length})`)}</span>
            </button>

            <button
              type="button"
              className="ts-cmdk-chip"
              data-license-toggle="true"
              aria-pressed={freeCommercialOnly}
              onClick={() => {
                setFreeCommercialOnly((prev) => !prev);
                setActiveIndex(0);
              }}
            >
              <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
              <span>{bt("상업 무료·CC0만", "Commercial Free / CC0 only")}</span>
            </button>
          </div>
        </div>

        <div className="ts-cmdk-filters" role="group" aria-label={bt("장르 필터", "Genre filter")}>
          <div className="ts-cmdk-chip-row">
            {GENRE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="ts-cmdk-chip"
                data-genre-chip={tab.id}
                aria-pressed={genre === tab.id}
                onClick={() => {
                  setGenre(tab.id);
                  setActiveIndex(0);
                }}
              >
                {isKo ? tab.labelKo : tab.labelEn}
              </button>
            ))}
          </div>
        </div>

        <nav className="ts-cmdk-hub-bar" aria-label={bt("소재 핵심 허브 바로 열기", "Quick open asset hubs")}>
          <span className="ts-cmdk-hub-label">{bt("바로 열기", "Quick jump")}:</span>
          {GLOBAL_ASSET_QUICK_HUBS.map((hub) => (
            <Link key={hub.id} href={hub.href} className="ts-cmdk-hub-link" onClick={onClose}>
              <span>{isKo ? hub.labelKo : hub.labelEn}</span>
              <ArrowRight size={13} strokeWidth={1.8} aria-hidden="true" />
            </Link>
          ))}
        </nav>

        <div id={listboxId} role="listbox" aria-label={bt("검색된 소재 목록", "Matching assets")} className="ts-cmdk-results">
          {results.length === 0 ? (
            <div className="ts-cmdk-empty" role="status">
              <p>{bt("조건에 맞는 소재가 없어요.", "No assets match this query.")}</p>
              <p>{bt("초성(ㄹㅍ·ㅅㅇ·ㅁㅎ)이나 영문 키워드로 다시 검색하거나 필터를 초기화해 보세요.", "Try another Korean/English keyword or reset filters.")}</p>
            </div>
          ) : (
            results.map((asset, index) => {
              const isActive = index === clampedActiveIndex;
              const isPinned = pinnedIds.includes(asset.id);
              const isRecent = recentIds.includes(asset.id);
              return (
                <div
                  key={asset.id}
                  id={`ts-cmdk-opt-${asset.id}`}
                  role="option"
                  tabIndex={isActive ? 0 : -1}
                  aria-selected={isActive}
                  data-active={isActive ? "true" : "false"}
                  data-asset-id={asset.id}
                  className="ts-cmdk-item"
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => handleOpenDestination(asset, asset.href)}
                  onKeyDown={handleNavigationKeyDown}
                >
                  <div className="ts-cmdk-item-main">
                    <div className="ts-cmdk-item-title-row">
                      <CategoryGlyph category={asset.category} />
                      <span className="ts-cmdk-item-title">{isKo ? asset.titleKo : asset.titleEn}</span>
                      <span className="ts-cmdk-badge" data-tone="safe">
                        <ShieldCheck size={12} strokeWidth={2} aria-hidden="true" />
                        {isKo ? asset.licenseLabelKo : asset.licenseLabelEn}
                      </span>
                      <span className="ts-cmdk-badge" data-tone="genre">{asset.genre}</span>
                      <span className="ts-cmdk-badge" data-tone="format">{asset.formatLabel}</span>
                      {isRecent ? (
                        <span className="ts-cmdk-badge" data-tone="genre">
                          {bt("최근 사용", "Recent")}
                        </span>
                      ) : null}
                    </div>
                    <p className="ts-cmdk-item-sub">{isKo ? asset.subtitleKo : asset.subtitleEn}</p>
                  </div>

                  <div className="ts-cmdk-item-actions">
                    <button
                      type="button"
                      className="ts-cmdk-action-btn"
                      aria-pressed={isPinned}
                      aria-label={
                        isPinned
                          ? bt(`${asset.titleKo} 즐겨찾기 해제`, `Unpin ${asset.titleEn}`)
                          : bt(`${asset.titleKo} 즐겨찾기 고정`, `Pin ${asset.titleEn}`)
                      }
                      onClick={(event) => {
                        event.stopPropagation();
                        handleTogglePin(asset.id);
                      }}
                    >
                      <Bookmark size={13} strokeWidth={1.9} aria-hidden="true" />
                      <span>{isPinned ? bt("고정됨", "Pinned") : bt("핀", "Pin")}</span>
                    </button>
                    <button
                      type="button"
                      className="ts-cmdk-action-btn"
                      data-primary="true"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleOpenDestination(asset, asset.canvasHref);
                      }}
                    >
                      <span>{bt("캔버스 열기", "Open canvas")}</span>
                      <CornerDownLeft size={13} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="ts-cmdk-action-btn"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleOpenDestination(asset, asset.hubHref);
                      }}
                    >
                      <span>{bt("작품 재료", "Project Assets")}</span>
                      <ArrowRight size={13} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <footer className="ts-cmdk-footer">
          <span role="status">{bt(`총 ${results.length}건 · 라이선스 검증 완료`, `${results.length} verified assets`)}</span>
          <span>
            <kbd className="ts-cmdk-kbd">↑↓</kbd> {bt("이동", "Move")} · <kbd className="ts-cmdk-kbd">Enter</kbd> {bt("열기", "Open")} ·{" "}
            <kbd className="ts-cmdk-kbd">Shift+Enter</kbd> {bt("캔버스 직행", "Canvas")} · <kbd className="ts-cmdk-kbd">Esc</kbd> {bt("닫기", "Close")}
          </span>
        </footer>
      </div>
    </div>
  );
}

export default GlobalAssetSearchPalette;
