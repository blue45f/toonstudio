import { ArrowLeft, Check, LayoutGrid, List, Plus, Search, UserRound, UserRoundPlus, X } from "lucide-react";
import { useId, useRef, useState } from "react";

import { resolveVrmLibraryEntryDisplayName } from "../../vrm/studio-vrm-display-name";
import { CharacterAssetLibraryControls, type CharacterAssetLibraryActions } from "./CharacterAssetLibraryControls";
import { characterNameMatches, movePortraitFocus } from "./character-portrait-navigation";
import { CharacterShaperSavedVariants } from "./CharacterSculptSavedVariants";
import { discoverCharacterLibrary } from "./character-sculpt-reference-model";
import "./character-portrait-library.css";

import type { CharacterLibraryCollection } from "./character-sculpt-reference-model";
import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";

import { useI18n, useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 등록된 모델의 썸네일만 쓴다. 실패한 이미지를 가상의 고품질 모델로 대체하지 않는다. */
function CharacterPortrait({ entry }: { readonly entry: VrmLibraryEntry }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return <span className="character-library__portrait" data-character-portrait-source={entry.source}>
    {entry.thumbnail && entry.thumbnail !== failedUrl ? (
      <img src={entry.thumbnail} alt="" loading="lazy" decoding="async" draggable={false}
        onError={() => setFailedUrl(entry.thumbnail)} />
    ) : <UserRound size={25} aria-hidden />}
  </span>;
}

export function CharacterShaperLibrary({ h, binding, assets, onCreate, onBack }: {
  readonly onBack?: () => void;
  readonly onCreate: () => void;
  readonly assets?: CharacterAssetLibraryActions;
  readonly h: StudioVrmPoserHost;
  readonly binding: Pick<CharacterShaperBinding, "busyReason" | "compareActive" | "previewEntryId" | "cancelPreview">;
}) {
  const t = useT();
  const bt = useBilingual("CharacterShaperLibrary");
  const locale = useI18n((state) => state.lang);
  const [query, setQuery] = useState("");
  const [collection, setCollection] = useState<CharacterLibraryCollection>("all");
  const [grid, setGrid] = useState(true);
  const viewLabel = grid ? bt("목록으로 보기", "Show list") : bt("얼굴로 보기", "Show portraits");
  const hintId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const entries: readonly VrmLibraryEntry[] = Array.isArray(h.libraryEntries) ? h.libraryEntries : [];
  // 표시 이름과 원본 파일 이름을 모두 찾되, 로더에는 등록된 객체를 그대로 전달한다.
  const visible = discoverCharacterLibrary(entries, "", collection)
    .map(entry => ({ entry, name: resolveVrmLibraryEntryDisplayName(entry, locale) }))
    .filter(({ entry, name }) => !query || characterNameMatches(name, query) || characterNameMatches(entry.name, query));
  const saved = assets?.entries.filter(asset => characterNameMatches(asset.name, query)) ?? [];
  const showVariants = collection === "mine" || Boolean(query.trim());
  const variantCount = showVariants
    ? Object.keys(h.savedFullStates ?? {}).filter(name => characterNameMatches(name, query)).length
    : 0;
  const locked = h.status === "loading" || binding.busyReason !== null || binding.compareActive || Boolean(assets?.busy)
    || Boolean(h.isCapturing || h.isThumbnailCapturing || h.isSharingPose || h.texturePaintModeSelected);
  const resetScroll = () => {
    const region = scrollRef.current;
    if (!region) return;
    const viewport = region.closest<HTMLElement>("[data-character-library-scroll]") ?? region;
    viewport.scrollTop = 0;
  };
  const clearSearch = () => {
    resetScroll();
    setQuery("");
    searchRef.current?.focus();
  };

  const actions = (
    <div className="character-library__footer" data-library-actions-top={onBack ? "true" : undefined}>
      {onBack && <button type="button" className="character-library__import" onClick={onBack}
        title={bt("부위 편집으로 돌아가기", "Back to editing")} aria-label={bt("부위 편집으로 돌아가기", "Back to editing")}>
        <ArrowLeft size={17} aria-hidden />
      </button>}
      <button type="button" className="character-library__import font-semibold"
        disabled={locked || Boolean(h.vrmCreativeReadOnly || h.broadcastPreviewActive || h.cutPaintSession || h.isUploading) || typeof h.handleGeneratedVrmFile !== "function"}
        onClick={onCreate}>
        <UserRoundPlus size={17} aria-hidden />{bt("캐릭터 만들기", "Create character")}
      </button>
      <button type="button" className="character-library__import" disabled={locked} onClick={() => fileRef.current?.click()}>
        <Plus size={17} aria-hidden />{t("studio.character.library.import", "캐릭터 가져오기")}
      </button>
      <input ref={fileRef} type="file" accept=".vrm" multiple className="sr-only" tabIndex={-1}
        aria-label={t("studio.character.library.importFile", "캐릭터 파일(VRM) 가져오기")}
        disabled={locked} onChange={(event) => {
          if (locked) return;
          binding.cancelPreview?.();
          void h.handleFileChange?.(event);
        }} />
      <p id={hintId} className="sr-only">{t("studio.character.library.localHint", "내 모델과 저장한 캐릭터로 이어서 작업하세요.")}</p>
    </div>
  );
  return <aside data-character-library="true" data-character-library-view={grid ? "grid" : "list"}
    aria-label={t("studio.character.library.title", "캐릭터 라이브러리")} aria-describedby={hintId}
    className="character-library">
    {onBack && actions}
    <header className="character-library__header">
      <div className="character-library__heading">
        <h3>{t("studio.character.library.characters", "캐릭터")}</h3>
        <span aria-live="polite">{saved.length + visible.length + variantCount}</span>
        <button type="button" className="character-library__view" aria-label={viewLabel} title={viewLabel}
          onClick={() => { resetScroll(); setGrid(value => !value); }}>
          {grid ? <List size={18} aria-hidden /> : <LayoutGrid size={18} aria-hidden />}
        </button>
      </div>
      <div role="group" aria-label={t("studio.character.library.collection", "캐릭터 모아보기")} className="character-library__collections">
        <button type="button" aria-pressed={collection === "all"} onClick={() => { resetScroll(); setCollection("all"); }}>{t("studio.character.library.all", "전체 캐릭터")}</button>
        <button type="button" aria-pressed={collection === "mine"} onClick={() => { resetScroll(); setCollection("mine"); }}>{t("studio.character.library.mine", "내 캐릭터")}</button>
      </div>
      <div className="character-library__search"><Search size={14} aria-hidden />
        <input ref={searchRef} type="text" aria-label={t("studio.character.library.search", "캐릭터 검색")} value={query}
          maxLength={120} autoComplete="off" enterKeyHint="search" data-character-shaper-search="true"
          placeholder={bt("이름·초성 검색", "Find by name")}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === "Escape" && query) {
              event.preventDefault();
              event.stopPropagation();
              clearSearch();
            } else if (event.key === "ArrowDown" && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
              const first = scrollRef.current?.querySelector<HTMLElement>(
                ".character-library__list button:enabled, [data-character-variant-select]:enabled",
              );
              if (first) { event.preventDefault(); first.focus(); }
            }
          }}
          onChange={event => { resetScroll(); setQuery(event.currentTarget.value); }} />
        {query && <button type="button" aria-label={bt("캐릭터 검색 지우기", "Clear character search")} onClick={clearSearch}>
          <X size={16} aria-hidden />
        </button>}
      </div>
    </header>
    <div ref={scrollRef} className="character-library__scroll">
      {assets && <CharacterAssetLibraryControls assets={assets} disabled={locked || Boolean(binding.previewEntryId)}
        showSave={!onBack || collection === "mine"} query={query} matches={saved} />}
      <CharacterShaperSavedVariants h={h} disabled={locked || Boolean(binding.previewEntryId)} query={query} visible={showVariants} />
      {visible.length > 0 && saved.length + variantCount > 0 && <h4 className="character-library__section-title">{bt("원본 모델", "Source models")}</h4>}
      {visible.length ? <ul className="character-library__list" aria-label={bt("캐릭터 모델", "Character models")}>
        {visible.map(({ entry, name }, index) => {
          const sourceId = `${hintId}-source-${index}`;
          const selected = entry.id === h.activeModelId;
          const source = entry.source === "sample" ? t("studio.character.library.bundled", "기본 캐릭터") : t("studio.character.library.imported", "가져온 캐릭터");
          return <li key={entry.id}><button type="button" data-character-library-entry={entry.id}
            aria-label={`${t("studio.character.library.select", "캐릭터 선택")}: ${name}`}
            aria-pressed={selected} aria-describedby={sourceId} onKeyDown={movePortraitFocus} disabled={locked}
            title={binding.busyReason ?? name}
            onClick={() => {
              if (locked || selected) return;
              binding.cancelPreview?.();
              h.loadModelFromLibraryEntry(entry);
            }}>
            <CharacterPortrait entry={entry} />
            <span className="character-library__name"><strong>{name}</strong><small id={sourceId} className={grid ? "sr-only" : undefined}>{source}</small></span>
            {selected ? <Check size={14} aria-hidden className="character-library__check" /> : null}
          </button></li>;
        })}
      </ul> : !saved.length && !variantCount && !assets?.error && <p role="status" className="character-library__empty">{query.trim()
        ? t("studio.character.library.noResults", "일치하는 캐릭터가 없어요.")
        : t("studio.character.library.empty", "내 VRM 파일을 가져와 캐릭터를 추가하세요. 캐릭터 파일이 없다면 기본 캐릭터부터 시작해 보세요.")}</p>}
    </div>
    {!onBack && actions}
  </aside>;
}
