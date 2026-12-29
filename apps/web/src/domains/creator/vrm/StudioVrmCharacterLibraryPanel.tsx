import { creatorStorageText } from "../storage-feedback/studio-device-storage-copy";
import {
  AlertTriangle,
  ChevronDown,
  ExternalLink,
  Lightbulb,
  HardDrive,
  Loader2,
  Paintbrush,
  Search,
  Compass,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEventHandler } from "react";

import { useStudioVrmLicenseText } from "./studio-vrm-license-i18n";
import { presentStudioVrmLicenseAuthority } from "./studio-vrm-license-product-gate";
import { useBundledLicenseText, useCharacterLibraryText } from "./studio-vrm-character-library-i18n";
import { filterStudioVrmProductionLibraryEntries } from "./studio-vrm-production-catalog";
import { resolveVrmLibraryEntryDisplayName } from "./studio-vrm-display-name";
import { StudioVrmCharacterPreviewImage } from "./StudioVrmCharacterPreviewImage";
import { Studio3dLocalLimitNotice } from "../components/Studio3dLocalLimitNotice";
import { buildFallbackVrmLibraryThumbnail, type VrmLibraryEntry } from "./vrm-library";

import { useI18n, useT } from "@/shared/lib/i18n";

import "../studio-vrm-panel-status-i18n";

const LIBRARY_BATCH_SIZE = 12;
/** Prefetch margin so the next batch starts before the user hits the list end. */
const LIBRARY_INFINITE_ROOT_MARGIN = "280px 0px";

const CONTROL_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none";

const EXTERNAL_RESOURCE_LINK =
  "flex min-h-11 items-center justify-between gap-2 rounded-lg bg-panel/70 px-3 py-2 text-xs text-fg [word-break:keep-all] transition-[background-color,color] duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

const DISCLOSURE_SUMMARY =
  "flex min-h-11 cursor-pointer list-none items-center gap-1.5 py-2 text-xs font-bold [word-break:keep-all] transition-[color] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden";

function formatVrmByteSize(byteSize?: number): string | null {
  if (typeof byteSize !== "number" || !Number.isFinite(byteSize) || byteSize <= 0) {
    return null;
  }
  if (byteSize < 1_024) return `${Math.round(byteSize)} B`;
  if (byteSize < 1_024 * 1_024) return `${(byteSize / 1_024).toFixed(1)} KB`;
  if (byteSize < 1_024 * 1_024 * 1_024) return `${(byteSize / (1_024 * 1_024)).toFixed(1)} MB`;
  return `${(byteSize / (1_024 * 1_024 * 1_024)).toFixed(2)} GB`;
}

/**
 * Nearest overflow-y scrollport, if any. Side-panel lists scroll inside an aside rather than the
 * document, so IntersectionObserver must use that root or the sentinel never re-fires.
 */
function resolveScrollParent(node: HTMLElement | null): Element | null {
  let current = node?.parentElement ?? null;
  while (current) {
    const { overflowY } = globalThis.getComputedStyle?.(current) ?? { overflowY: "" };
    if (
      overflowY === "auto"
      || overflowY === "scroll"
      || overflowY === "overlay"
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

type StudioVrmCharacterLibraryPanelProps = {
  hidden: boolean;
  entries: readonly VrmLibraryEntry[];
  recentCharacterIds: readonly string[];
  libraryStatus: "loading" | "ready" | "error";
  libraryError: string;
  activeModelId: string;
  deletingModelId: string | null;
  modelStatus: "empty" | "loading" | "ready" | "error";
  isUploading: boolean;
  onFileChange: ChangeEventHandler<HTMLInputElement>;
  onSelect: (entry: VrmLibraryEntry) => void;
  onDelete: (entry: VrmLibraryEntry) => void;
  onCollapse: () => void;
  onRetry: () => void;
  hasMoreEntries?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  onVisibleWindowChange?: (entries: readonly VrmLibraryEntry[]) => void;
};

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function normalizeCharacterSearchText(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase();
}

export function StudioVrmCharacterLibraryPanel({
  hidden,
  entries,
  recentCharacterIds,
  libraryStatus,
  libraryError,
  activeModelId,
  deletingModelId,
  modelStatus,
  isUploading,
  onFileChange,
  onSelect,
  onDelete,
  onCollapse,
  onRetry,
  hasMoreEntries = false,
  isLoadingMore = false,
  onLoadMore,
  onVisibleWindowChange,
}: StudioVrmCharacterLibraryPanelProps) {
  const locale = useI18n((state) => state.lang);
  const t = useT();
  const text = useCharacterLibraryText();
  const licenseText = useStudioVrmLicenseText();
  const bundledLicenseText = useBundledLicenseText();
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(LIBRARY_BATCH_SIZE);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const loadMorePendingRef = useRef(false);
  const loadMoreActionRef = useRef<() => void>(() => undefined);

  const catalogEntries = filterStudioVrmProductionLibraryEntries(entries, [activeModelId]);
  const displayNameOf = (entry: VrmLibraryEntry) =>
    resolveVrmLibraryEntryDisplayName(entry, locale);
  const entryById = new Map(catalogEntries.map((entry) => [entry.id, entry] as const));
  const recentEntries = recentCharacterIds
    .map((id) => entryById.get(id))
    .filter((entry): entry is VrmLibraryEntry => entry !== undefined)
    .slice(0, 6);
  const normalizedQuery = normalizeCharacterSearchText(query);
  const showRecent = !normalizedQuery && recentEntries.some((entry) => entry.id !== activeModelId || modelStatus !== "ready");
  const filteredEntries = catalogEntries.filter((entry) => {
    const localizedName = displayNameOf(entry);
    return normalizeCharacterSearchText(localizedName).includes(normalizedQuery)
      || normalizeCharacterSearchText(entry.name).includes(normalizedQuery);
  });
  const visibleEntries = filteredEntries.slice(0, visibleCount);
  const visibleWindowEntries = visibleEntries.slice(-LIBRARY_BATCH_SIZE);
  const visibleWindowKey = visibleWindowEntries.map((entry) => entry.id).join("\u0000");
  const hiddenEntryCount = Math.max(0, filteredEntries.length - visibleEntries.length);
  const canExpandLocal = hiddenEntryCount > 0;
  const canFetchRemote = !canExpandLocal && hasMoreEntries && typeof onLoadMore === "function";
  const hasMoreToReveal = canExpandLocal || canFetchRemote;
  const hasUploadedModels = catalogEntries.some((entry) => entry.source !== "sample");

  // Search is a new filtered list — always restart from the first progressive window.
  useEffect(() => {
    setVisibleCount(LIBRARY_BATCH_SIZE);
    loadMorePendingRef.current = false;
  }, [locale, normalizedQuery]);

  useEffect(() => {
    if (!hidden) onVisibleWindowChange?.(visibleWindowEntries);
  }, [hidden, onVisibleWindowChange, visibleWindowEntries, visibleWindowKey]);

  const expandLocalBatch = () => {
    setVisibleCount((count) => count + LIBRARY_BATCH_SIZE);
  };

  const revealMoreCharacters = () => {
    if (canExpandLocal) {
      expandLocalBatch();
      return;
    }
    if (canFetchRemote && !isLoadingMore) {
      onLoadMore?.();
    }
  };

  loadMoreActionRef.current = revealMoreCharacters;

  // Infinite scroll — Explore/brush-library style sentinel. Button remains an a11y/manual fallback.
  useEffect(() => {
    loadMorePendingRef.current = false;
    const sentinel = loadMoreSentinelRef.current;
    if (
      hidden
      || !hasMoreToReveal
      || !sentinel
      || typeof globalThis.IntersectionObserver !== "function"
    ) {
      return;
    }

    const observer = new globalThis.IntersectionObserver(
      (entries) => {
        if (
          loadMorePendingRef.current
          || isLoadingMore
          || !entries.some((entry) => entry.isIntersecting)
        ) {
          return;
        }
        loadMorePendingRef.current = true;
        loadMoreActionRef.current();
      },
      {
        root: resolveScrollParent(sentinel),
        rootMargin: LIBRARY_INFINITE_ROOT_MARGIN,
        threshold: 0,
      },
    );
    observer.observe(sentinel);
    return () => {
      observer.disconnect();
      loadMorePendingRef.current = false;
    };
  }, [
    canExpandLocal,
    canFetchRemote,
    filteredEntries.length,
    hasMoreToReveal,
    hidden,
    isLoadingMore,
    visibleCount,
    visibleEntries.length,
  ]);

  return (
    <section
      id="vrm-character-section-library"
      role="tabpanel"
      aria-labelledby="vrm-character-subtab-library"
      aria-busy={libraryStatus === "loading" || isUploading}
      className="[word-break:keep-all]"
      hidden={hidden}
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
          <Upload size={15} className="shrink-0 text-accent" aria-hidden />
          {text("title")}
        </h3>
        <span className="shrink-0 text-xs text-fg-3 tabular-nums [word-break:keep-all]" aria-live="polite">
          {text("shown", { visible: visibleEntries.length, total: filteredEntries.length })}
        </span>
      </div>
      <input
        ref={fileInputRef}
        accept=".vrm"
        aria-label={text("chooseFile")}
        className="sr-only"
        multiple
        type="file"
        onChange={onFileChange}
      />
      <div className="flex min-w-0 items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setVisibleCount(LIBRARY_BATCH_SIZE);
            }}
            placeholder={text("searchPlaceholder")}
            aria-label={text("search")}
            spellCheck={false}
            className="min-h-11 w-full rounded-lg border border-line bg-card py-2 pl-8 pr-2.5 text-base sm:text-xs text-fg placeholder:text-fg-3 transition-[border-color,background-color] duration-150 focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          />
        </div>
        <button
          type="button"
          className={cx(CONTROL_BUTTON, "shrink-0 border-line bg-card text-fg hover:bg-raised")}
          disabled={isUploading}
          onClick={() => fileInputRef.current?.click()}
        >
          {isUploading ? <Loader2 className="animate-spin motion-reduce:animate-none" size={14} aria-hidden /> : <Upload size={14} aria-hidden />}
          {text("upload")}
        </button>
      </div>
      <details className="group/conditions mt-1 px-1">
        <summary className={cx(DISCLOSURE_SUMMARY, "text-fg-2 hover:text-fg")}>
          <HardDrive size={14} aria-hidden />
          {text("conditions")}
          <ChevronDown size={14} className="ml-auto shrink-0 transition-transform duration-150 group-open/conditions:rotate-180 motion-reduce:transition-none" aria-hidden />
        </summary>
        <div className="tabular-nums">
          <Studio3dLocalLimitNotice inline />
        </div>
        <p className="mt-2 px-0.5 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
          {text("policy")}
        </p>
        {!hasUploadedModels ? (
          <p className="mt-2.5 rounded-lg bg-panel/60 px-3 py-2 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
            {t("studio.vrmPanelStatus.characterLibrary.uploadedEmpty", "업로드한 캐릭터가 아직 없어요. 루미로 바로 테스트하거나, 여러 장르의 캐릭터를 만들어 업로드하세요.")}
          </p>
        ) : null}
      </details>

      {libraryStatus === "error" && libraryError ? (
        <div className="mt-2 rounded-xl border border-line bg-card/70 px-3 py-2 text-xs leading-relaxed text-fg-3 [word-break:keep-all]" role="alert">
          <p>
            <AlertTriangle className="mr-1 inline align-[-2px] text-accent" size={14} aria-hidden />
            {libraryError}
          </p>
          <button
            type="button"
            className={cx(CONTROL_BUTTON, "mt-2 w-full border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
            disabled={isLoadingMore}
            onClick={onRetry}
          >
            {isLoadingMore ? <Loader2 className="animate-spin motion-reduce:animate-none" size={14} aria-hidden /> : null}
            {text("reload")}
          </button>
        </div>
      ) : null}

      {showRecent ? (
        <div className="mt-1 flex items-center gap-2">
          <p className="shrink-0 text-xs font-bold text-fg-3 [word-break:keep-all]">{text("recent")}</p>
          <div className="flex min-w-0 flex-wrap gap-1.5 [overflow-wrap:anywhere]">
            {recentEntries.map((entry) => {
              const isActive = entry.id === activeModelId;
              const displayName = displayNameOf(entry);
              return (
                <button
                  key={`recent-${entry.id}`}
                  type="button"
                  aria-pressed={isActive}
                  disabled={isActive && (modelStatus === "loading" || modelStatus === "ready")}
                  className={cx(
                    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border px-3 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed motion-reduce:transition-none",
                    isActive
                      ? "border-accent/55 bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                  onClick={() => onSelect(entry)}
                >
                  {displayName}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="mt-1 grid grid-cols-2 gap-2">
        {libraryStatus === "loading" ? (
          <div className="col-span-2 rounded-xl border border-line bg-card/60 px-3 py-4 text-center text-xs text-fg-3 [word-break:keep-all]">
            {t("studio.vrmPanelStatus.characterLibrary.loadingCharacters", "저장된 캐릭터를 불러오는 중이에요.")}
          </div>
        ) : null}

        {catalogEntries.length > 0 && filteredEntries.length === 0 ? (
          <div className="col-span-2 rounded-xl border border-line bg-card/60 px-3 py-4 text-center text-xs text-fg-3 [word-break:keep-all]">
            {text("noMatch", { query })}
          </div>
        ) : null}

        {visibleEntries.map((entry) => {
          const isActive = entry.id === activeModelId;
          const isDeleting = deletingModelId === entry.id;
          const displayName = displayNameOf(entry);
          const formattedByteSize = formatVrmByteSize(entry.byteSize);
          const licensePresentation = entry.source === "sample"
            ? null
            : presentStudioVrmLicenseAuthority(entry.licenseAuthority, licenseText);
          // 번들 모델은 임베드 메타 검사 receipt가 없어 위 표시에 닿지 않는다.
          // 고지 의무가 있는 번들 모델(AliciaSolid 등)만 카탈로그가 실은 licenseNotice를 표시한다.
          const bundledLicenseNotice = entry.source === "sample"
            ? entry.licenseNotice
            : undefined;

          return (
            <div
              key={entry.id}
              className={cx(
                "relative overflow-hidden rounded-xl border transition-[background-color,border-color] duration-150 motion-reduce:transition-none",
                isActive ? "border-accent/60 bg-accent-soft" : "border-line bg-card hover:bg-raised",
              )}
            >
              <button
                type="button"
                aria-label={text("select", { name: displayName })}
                aria-pressed={isActive}
                className="grid min-h-[6.25rem] w-full grid-rows-[4.5rem_auto] gap-2 px-2.5 py-2 text-left [word-break:keep-all] transition-[background-color,color] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent motion-reduce:transition-none"
                disabled={isActive && (modelStatus === "loading" || modelStatus === "ready")}
                onClick={() => onSelect(entry)}
              >
                <span className="grid h-[4.5rem] place-items-center overflow-hidden rounded-lg bg-panel">
                  <StudioVrmCharacterPreviewImage
                    alt=""
                    className="object-contain"
                    fallbackSrc={buildFallbackVrmLibraryThumbnail(displayName, entry.id)}
                    src={entry.thumbnail}
                  />
                </span>
                <span className="min-w-0">
                  <span className={cx(locale.startsWith("ko") ? "block truncate" : "line-clamp-2 break-words", "text-xs font-bold text-fg [word-break:keep-all]")}>{displayName}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span
                      className={cx(
                        "inline-flex rounded-full px-1.5 py-0.5 text-xs font-bold [word-break:keep-all]",
                        isActive ? "bg-accent text-on-accent" : "bg-raised text-fg-3",
                      )}
                    >
                      {entry.source === "sample"
                        ? creatorStorageText("기본 제공", "Included")
                        : entry.source === "memory"
                          ? creatorStorageText("현재 탭에만 유지", "This tab only")
                          : creatorStorageText("이 기기", "This device")}
                    </span>
                    {formattedByteSize ? (
                      <span
                        className="text-xs font-medium text-fg-3 tabular-nums"
                        data-vrm-byte-size={entry.byteSize}
                      >
                        {formattedByteSize}
                      </span>
                    ) : null}
                  </span>
                </span>
              </button>

              {licensePresentation ? (
                <details
                  className="group/license border-t border-line/60 bg-panel/50 px-2.5 text-xs [word-break:keep-all]"
                  data-studio-vrm-license-authority={licensePresentation.tone}
                >
                  <summary
                    className={cx(
                      DISCLOSURE_SUMMARY,
                      "gap-1 focus-visible:outline-offset-[-2px]",
                      licensePresentation.tone === "positive"
                        ? "text-success"
                        : licensePresentation.tone === "blocking"
                          ? "text-danger"
                          : "text-accent",
                    )}
                  >
                    <AlertTriangle size={12} className="shrink-0" aria-hidden />
                    <span className="min-w-0 [word-break:keep-all]">{licensePresentation.badge}</span>
                    <ChevronDown
                      className="ml-auto shrink-0 transition-transform duration-150 group-open/license:rotate-180 motion-reduce:transition-none"
                      size={12}
                      aria-hidden
                    />
                  </summary>
                  <div className="pb-2">
                    <p className="leading-relaxed text-fg-2 [word-break:keep-all]">
                      {licensePresentation.summary}
                    </p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-3.5 text-fg-3 [word-break:keep-all]">
                      {licensePresentation.details.map((detail) => (
                        <li key={detail}>{detail}</li>
                      ))}
                    </ul>
                    {licensePresentation.licenseUrl ? (
                      <a
                        href={licensePresentation.licenseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex min-h-11 items-center gap-1 font-semibold text-accent underline-offset-2 [word-break:keep-all] transition-[color] duration-150 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                      >
                        {text("licenseDocument")} <ExternalLink size={11} className="shrink-0" aria-hidden />
                      </a>
                    ) : null}
                  </div>
                </details>
              ) : null}

              {bundledLicenseNotice ? (
                <details
                  className="group/bundled-license border-t border-line/60 bg-panel/50 px-2.5 text-xs [word-break:keep-all]"
                  data-studio-vrm-bundled-license-notice={entry.id}
                >
                  <summary
                    className={cx(
                      DISCLOSURE_SUMMARY,
                      "gap-1 text-accent focus-visible:outline-offset-[-2px]",
                    )}
                  >
                    <AlertTriangle size={12} className="shrink-0" aria-hidden />
                    <span className="min-w-0 [word-break:keep-all]">{bundledLicenseText(`${entry.id}.label`)}</span>
                    <ChevronDown
                      className="ml-auto shrink-0 transition-transform duration-150 group-open/bundled-license:rotate-180 motion-reduce:transition-none"
                      size={12}
                      aria-hidden
                    />
                  </summary>
                  <div className="pb-2">
                    <p className="leading-relaxed text-fg-2 [word-break:keep-all]">
                      {bundledLicenseText(`${entry.id}.summary`)}
                    </p>
                    <a
                      href={bundledLicenseNotice.licenseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex min-h-11 items-center gap-1 font-semibold text-accent underline-offset-2 [word-break:keep-all] transition-[color] duration-150 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                    >
                      {text("licenseDocument")} <ExternalLink size={11} className="shrink-0" aria-hidden />
                    </a>
                  </div>
                </details>
              ) : null}

              {entry.source !== "sample" ? (
                <button
                  type="button"
                  aria-label={text("remove", { name: displayName })}
                  className="absolute right-1.5 top-1.5 grid size-11 place-items-center rounded-lg border border-line bg-panel/90 text-fg-3 transition-[background-color,border-color,color] duration-150 hover:bg-raised hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45 motion-reduce:transition-none"
                  disabled={isDeleting}
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(entry);
                  }}
                >
                  {isDeleting ? <Loader2 className="animate-spin motion-reduce:animate-none" size={13} aria-hidden /> : <Trash2 size={13} aria-hidden />}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {hasMoreToReveal ? (
        <div
          ref={loadMoreSentinelRef}
          className="mt-3 space-y-2"
          data-studio-character-library-load-more
        >
          <p className="text-center text-xs text-fg-3 tabular-nums [word-break:keep-all]" aria-live="polite">
            {isLoadingMore
              ? t("studio.vrmPanelStatus.characterLibrary.loadingMore", "다음 캐릭터를 불러오는 중…")
              : canExpandLocal
                ? text("scrollForMore", { count: hiddenEntryCount })
                : text("scrollForSaved")}
          </p>
          {/* Manual fallback for keyboard / reduced-motion / IO-less environments (Explore 동일). */}
          <button
            type="button"
            className={cx(
              CONTROL_BUTTON,
              "w-full border-line bg-card text-fg-2 tabular-nums hover:bg-raised hover:text-fg",
            )}
            disabled={isLoadingMore && canFetchRemote}
            aria-busy={isLoadingMore || undefined}
            onClick={revealMoreCharacters}
          >
            {isLoadingMore ? <Loader2 className="animate-spin motion-reduce:animate-none" size={14} aria-hidden /> : null}
            {canExpandLocal
              ? (
                <>
                  {text("showMore", { count: Math.min(LIBRARY_BATCH_SIZE, hiddenEntryCount) })}
                  <span className="text-fg-3 tabular-nums">{text("remaining", { count: hiddenEntryCount })}</span>
                </>
              )
              : t("studio.vrmPanelStatus.characterLibrary.loadNextPage", "저장된 캐릭터 다음 페이지 불러오기")}
          </button>
        </div>
      ) : filteredEntries.length > LIBRARY_BATCH_SIZE ? (
        <button
          type="button"
          className={cx(CONTROL_BUTTON, "mt-3 w-full border-line bg-card text-fg-2 tabular-nums hover:bg-raised hover:text-fg")}
          onClick={() => {
            setVisibleCount(LIBRARY_BATCH_SIZE);
            onCollapse();
          }}
        >
          {text("showFirst", { count: LIBRARY_BATCH_SIZE })}
        </button>
      ) : null}

      <div className="mt-3 divide-y divide-line/60 rounded-xl border border-line bg-card/60">
        <details className="group/free-vrm px-3">
          <summary className={cx(DISCLOSURE_SUMMARY, "text-accent")}>
            <Compass size={13} className="shrink-0" aria-hidden />
            <span className="min-w-0 [word-break:keep-all]">{text("findFree")}</span>
            <ChevronDown
              size={13}
              className="ml-auto shrink-0 transition-transform duration-150 group-open/free-vrm:rotate-180 motion-reduce:transition-none"
              aria-hidden
            />
          </summary>
          <div className="pb-3 pt-1">
            <p className="text-xs leading-normal text-fg-2 [word-break:keep-all]">
              {text("findFreeIntro")}
            </p>
            <div className="mt-2 space-y-1.5">
              <a
                href="https://hub.vroid.com"
                target="_blank"
                rel="noopener noreferrer"
                className={EXTERNAL_RESOURCE_LINK}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="flex items-center gap-1 text-xs font-bold text-fg">
                    VRoid Hub <ExternalLink size={11} className="shrink-0 opacity-60" aria-hidden />
                  </span>
                  <span className="truncate text-xs text-fg-3">
                    {text("hubDescription")}
                  </span>
                </span>
              </a>
              <a
                href="https://booth.pm/ko/search/VRM?max_price=0"
                target="_blank"
                rel="noopener noreferrer"
                className={EXTERNAL_RESOURCE_LINK}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="flex items-center gap-1 text-xs font-bold text-fg">
                    {text("boothName")} <ExternalLink size={11} className="shrink-0 opacity-60" aria-hidden />
                  </span>
                  <span className="truncate text-xs text-fg-3">
                    {text("boothDescription")}
                  </span>
                </span>
              </a>
            </div>
          </div>
        </details>

        <details className="group/authoring px-3">
          <summary className={cx(DISCLOSURE_SUMMARY, "text-fg")}>
            <Paintbrush size={13} className="shrink-0 text-accent" aria-hidden />
            <span className="min-w-0 [word-break:keep-all]">{text("authoring")}</span>
            <ChevronDown
              size={13}
              className="ml-auto shrink-0 text-fg-3 transition-transform duration-150 group-open/authoring:rotate-180 motion-reduce:transition-none"
              aria-hidden
            />
          </summary>
          <div className="pb-3 pt-1">
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {text("authoringIntro")}
            </p>

            <div className="mt-2.5 space-y-1.5 border-t border-line/60 pt-2.5 text-xs text-fg-3 [word-break:keep-all]">
              <p className="flex items-center gap-1 font-bold text-fg">
                <Lightbulb size={13} className="shrink-0 text-accent" aria-hidden />
                {text("guideTitle")}
              </p>
              <ol className="list-decimal space-y-1 pl-4 tabular-nums">
                <li>{text("guideInstall")}</li>
                <li>{text("guideCustomize")}</li>
                <li>{text("guideExportBefore")}{" "}<span className="font-bold text-fg">Export as VRM</span>{text("guideExportAfter")}</li>
                <li>{text("guideUploadBefore")}{" "}<span className="font-semibold text-accent">{text("guideUploadFile")}</span>{text("guideUploadAfter")}</li>
              </ol>
            </div>

            <a
              href="https://vroid.com/studio"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2.5 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-raised px-3 py-2 text-xs font-bold text-fg [word-break:keep-all] transition-[background-color,color] duration-150 hover:bg-line focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              {text("authoringDownload")} <ExternalLink size={11} className="shrink-0 opacity-70" aria-hidden />
            </a>
          </div>
        </details>
      </div>
    </section>
  );
}
