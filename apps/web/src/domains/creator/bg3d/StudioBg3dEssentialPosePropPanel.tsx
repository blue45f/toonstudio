import { useEffect, useMemo, useRef, useState } from "react";

import { isStudioPropModelSelectable } from "../vrm/studio-vrm-prop-quality-policy";
import {
  STUDIO_BG3D_ESSENTIAL_ASSET_CATEGORIES,
  fetchStudioBg3dEssentialGlbAsFile,
  listStudioBg3dEssentialAssetsByCategory,
  resolveStudioBg3dRefinedV8PropCounterpart,
  searchStudioBg3dEssentialAssets,
  type StudioBg3dEssentialAssetCategory,
  type StudioBg3dEssentialAssetEntry,
} from "./studio-bg3d-essential-pose-prop-catalog";

import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioBg3dEssentialPosePropPanelProps {
  readonly disabled?: boolean;
  readonly defaultExpanded?: boolean;
  readonly directPlacement?: boolean;
  readonly onFile: (file: File, entry: StudioBg3dEssentialAssetEntry, signal: AbortSignal) => void | Promise<boolean>;
  readonly onBusyChange?: (busy: boolean) => void;
}

function hasPreviewSource(url: string): url is `/assets/3d/${string}.glb` {
  return /^\/assets\/3d\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.glb$/u.test(url);
}

// 전용 이미지가 없는 원본은 선택한 GLB 하나만 그린다. 미리보기 로딩 실패가 가져오기를 막지 않게 한다.
function SelectedModelPreview({ url, id, name }: {
  readonly url: `/assets/3d/${string}.glb`;
  readonly id: string;
  readonly name: string;
}) {
  const bt = useBilingual("StudioBg3dEssentialPosePropPanel");
  const [surface, setSurface] = useState<typeof import("../StudioUnifiedAssetPreviewSurface") | "failed" | null>(null);
  useEffect(() => {
    let active = true;
    void import("../StudioUnifiedAssetPreviewSurface").then(
      (module) => { if (active) setSurface(module); },
      () => { if (active) setSurface("failed"); },
    );
    return () => { active = false; };
  }, []);
  const preview = useMemo(() => ({
    kind: "three",
    source: { kind: "gltf", url, propId: id },
    cacheKey: `gltf:${url}`,
    alt: name,
    facts: [],
  } as const), [url, id, name]);
  if (!surface || surface === "failed") {
    return (
      <p role="status" className="text-xs text-fg-2">
        {surface === "failed"
          ? bt("미리보기를 열지 못했어요. 닫고 다시 열거나 바로 가져올 수 있어요.", "Preview unavailable. Close and reopen to retry, or import the model directly.")
          : bt("모델을 불러오는 중…", "Loading model…")}
      </p>
    );
  }
  const { StudioUnifiedAssetPreviewSurface } = surface;
  return <div className="h-48 min-w-0"><StudioUnifiedAssetPreviewSurface preview={preview} mode="thumbnail" retainThumbnailRenderer /></div>;
}

function isSelectable(entry: StudioBg3dEssentialAssetEntry): boolean {
  return isStudioPropModelSelectable(entry.glbUrl);
}

// 복원용 원본 카탈로그는 유지하고, 분류별 안내와 검색에는 새로 고를 수 있는 모델만 센다.
const SELECTABLE_CATEGORIES = STUDIO_BG3D_ESSENTIAL_ASSET_CATEGORIES.map((category) => {
  const entries = listStudioBg3dEssentialAssetsByCategory(category.id);
  const count = entries.filter(isSelectable).length;
  return {
    ...category,
    count,
    descriptionKo: category.descriptionKo.replace(`${entries.length}종`, `${count}종`),
  };
});
const SELECTABLE_COUNT = SELECTABLE_CATEGORIES.reduce((sum, category) => sum + category.count, 0);
const BUTTON = "min-h-11 min-w-11 rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45";
const SECONDARY = cx(BUTTON, "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg");

export function StudioBg3dEssentialPosePropPanel({
  disabled = false,
  defaultExpanded = false,
  directPlacement = true,
  onFile,
  onBusyChange,
}: StudioBg3dEssentialPosePropPanelProps) {
  const bt = useBilingual("StudioBg3dEssentialPosePropPanel");
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [category, setCategory] = useState<StudioBg3dEssentialAssetCategory | null>(null);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [previewEntry, setPreviewEntry] = useState<StudioBg3dEssentialAssetEntry | null>(null);
  const pendingImport = useRef<AbortController | null>(null);
  useEffect(() => () => {
    if (pendingImport.current) {
      pendingImport.current.abort();
      pendingImport.current = null;
      onBusyChange?.(false);
    }
  }, [onBusyChange]);

  const visibleAssets = expanded ? searchStudioBg3dEssentialAssets(category, query).filter(isSelectable) : [];
  const visibleIds = new Set(visibleAssets.map((entry) => entry.id));
  const locked = disabled || busyId !== null;
  const assetName = (entry: StudioBg3dEssentialAssetEntry) => {
    const label = bt(entry.labelKo, entry.labelEn);
    if (entry.category === "refined-v8-prop-3d") return bt(`${label} · 정밀형`, `${label} · Detailed`);
    if (resolveStudioBg3dRefinedV8PropCounterpart(entry)) return bt(`${label} · 원본`, `${label} · Original`);
    return label;
  };
  const action = (entry: StudioBg3dEssentialAssetEntry) => {
    if (!directPlacement) return bt("파일 가져오기", "Import file");
    return entry.mount === "floor" ? bt("바닥에 배치", "Place on floor") : bt("자유 배치", "Place freely");
  };

  const handleImport = async (entry: StudioBg3dEssentialAssetEntry) => {
    if (disabled || pendingImport.current || !isSelectable(entry)) return;
    const controller = new AbortController();
    pendingImport.current = controller;
    setPreviewEntry(null);
    setBusyId(entry.id);
    onBusyChange?.(true);
    const name = assetName(entry);
    setStatusMessage(bt(`${name} 모델을 준비하고 있어요.`, `Preparing ${name}.`));
    try {
      const file = await fetchStudioBg3dEssentialGlbAsFile(entry, fetch, controller.signal);
      if (controller.signal.aborted) return;
      const imported = await onFile(file, entry, controller.signal);
      if (controller.signal.aborted) return;
      if (imported === false) {
        setStatusMessage(bt(`${name} 가져오기를 마치지 못했어요. 모델 목록의 안내를 확인해 주세요.`, `Could not import ${name}. Check the model list for details.`));
      } else {
        setStatusMessage(imported
          ? bt(`${name} 모델을 가져왔어요.`, `Imported ${name}.`)
          : bt(`${name} 모델을 가져오기 경로로 전달했어요.`, `Sent ${name} for import.`));
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setStatusMessage(error instanceof Error ? error.message : bt(`${name} 모델을 가져오지 못했어요.`, `Could not import ${name}.`));
    } finally {
      if (pendingImport.current === controller) {
        pendingImport.current = null;
        setBusyId(null);
        onBusyChange?.(false);
      }
    }
  };

  const renderFilter = (id: StudioBg3dEssentialAssetCategory | null, label: string, count: number, title?: string) => (
    <button
      key={id ?? "all"}
      type="button"
      disabled={locked}
      aria-pressed={category === id}
      data-testid={`bg3d-essential-cat-${id ?? "all"}`}
      title={title}
      onClick={() => { setCategory(id); setPreviewEntry(null); }}
      className={cx(BUTTON, "max-w-full rounded-full", category === id
        ? "border-accent/60 bg-accent-soft text-accent"
        : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg")}
    >
      {label} ({count})
    </button>
  );

  return (
    <section
      data-testid="bg3d-essential-pose-prop-panel"
      aria-label={bt("포즈·소품 라이브러리", "Pose and prop library")}
      className="mt-3 min-w-0 rounded-xl border border-line bg-card/85 p-3 tabular-nums [overflow-wrap:anywhere] [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-xs font-bold text-fg">
            {bt(`3D 포즈와 소품 ${SELECTABLE_COUNT}종`, `${SELECTABLE_COUNT} 3D poses and props`)}
          </h4>
          <p className="mt-0.5 text-xs text-fg-2">
            {bt("포즈 3면도와 소품 미리보기", "Pose sheets and prop previews")} · CC0-1.0
          </p>
        </div>
        <button
          type="button"
          disabled={disabled && busyId === null}
          aria-expanded={expanded}
          data-testid="bg3d-essential-pose-prop-toggle"
          onClick={() => { setExpanded(!expanded); setPreviewEntry(null); }}
          className={SECONDARY}
        >
          {expanded ? bt("카탈로그 접기", "Close catalog") : bt(`포즈·소품 ${SELECTABLE_COUNT}종 열기`, `Browse ${SELECTABLE_COUNT} poses and props`)}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2.5 space-y-2.5 border-t border-line/70 pt-2.5">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("포즈·소품 분류 필터", "Filter poses and props")}>
            {renderFilter(null, bt("전체", "All"), SELECTABLE_COUNT)}
            {SELECTABLE_CATEGORIES.map((cat) => renderFilter(
              cat.id, bt(cat.labelKo, cat.labelEn), cat.count, bt(cat.descriptionKo, cat.labelEn),
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              disabled={locked}
              aria-label={bt("포즈·소품 이름 검색", "Search poses and props by name")}
              data-testid="bg3d-essential-search-input"
              placeholder={bt("칠판, 우편함, 책상", "Blackboard, mailbox, desk")}
              onChange={(event) => { setQuery(event.target.value); setPreviewEntry(null); }}
              className="min-h-11 min-w-0 flex-[1_1_9rem] rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            />
            <span aria-live="polite" className="text-xs text-fg-2">
              {bt(`${visibleAssets.length}종 표시`, `${visibleAssets.length} results`)}
            </span>
          </div>
          {!visibleAssets.length ? (
            <p className="text-xs text-fg-2">{bt("다른 이름을 입력하거나 분류를 바꿔 보세요.", "Try a different name or category.")}</p>
          ) : null}

          <div
            className="grid max-h-96 grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-2 overflow-y-auto p-1"
            role="group"
            aria-label={bt("포즈 마네킹 및 필수 소품 목록", "Pose mannequins and props")}
          >
            {visibleAssets.map((entry) => {
              const name = assetName(entry);
              const cat = SELECTABLE_CATEGORIES.find(({ id }) => id === entry.category);
              const refined = resolveStudioBg3dRefinedV8PropCounterpart(entry);
              const showingPreview = previewEntry?.id === entry.id;
              const previewAction = entry.turnaround2dUrl ? bt("3면도", "Pose sheet") : bt("미리보기", "Preview");
              return (
                <div
                  key={entry.id}
                  data-testid={`bg3d-essential-item-${entry.id}`}
                  className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-panel p-2.5 transition-colors hover:border-accent/45"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {entry.previewUrl ? (
                      <img
                        src={entry.previewUrl}
                        alt={name}
                        loading="lazy"
                        decoding="async"
                        className="size-16 shrink-0 rounded-md border border-line/75 bg-card p-0.5 object-contain"
                      />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold leading-relaxed text-fg">{name}</p>
                      {cat ? <p className="text-xs text-fg-2">{entry.license} · {bt(cat.labelKo, cat.labelEn)}</p> : null}
                    </div>
                  </div>

                  <div className="mt-auto flex flex-wrap items-stretch gap-1.5">
                    {entry.turnaround2dUrl || (!entry.previewUrl && hasPreviewSource(entry.glbUrl)) ? (
                      <button
                        type="button"
                        disabled={locked}
                        aria-label={`${name} · ${showingPreview ? bt(`${previewAction} 닫기`, `Close ${previewAction}`) : previewAction}`}
                        aria-expanded={showingPreview}
                        data-testid={entry.turnaround2dUrl
                          ? `bg3d-essential-turnaround-btn-${entry.id}`
                          : `bg3d-essential-preview-${entry.id}`}
                        onClick={() => setPreviewEntry(showingPreview ? null : entry)}
                        className={cx(SECONDARY, "flex-auto")}
                      >
                        {showingPreview ? bt("닫기", "Close") : previewAction}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={locked}
                      aria-label={`${name} · ${action(entry)}`}
                      data-testid={`bg3d-essential-import-${entry.id}`}
                      onClick={() => void handleImport(entry)}
                      className={cx(BUTTON, "flex-auto border-accent/50 bg-accent-soft text-accent hover:bg-accent/20")}
                    >
                      {busyId === entry.id ? bt("전달 중…", "Importing…") : action(entry)}
                    </button>
                  </div>

                  {showingPreview && entry.turnaround2dUrl ? (
                    <img
                      data-testid="bg3d-essential-turnaround-viewer"
                      src={entry.turnaround2dUrl}
                      alt={bt(`${name} 3면도 데생 가이드 (정면, 측면, 후면)`, `${name} pose sheet (front, side, back)`)}
                      className="max-h-44 w-full rounded border border-line/60 bg-card object-contain"
                    />
                  ) : null}
                  {showingPreview && !entry.previewUrl && hasPreviewSource(entry.glbUrl) ? (
                    <SelectedModelPreview id={entry.id} url={entry.glbUrl} name={name} />
                  ) : null}

                  {refined && isSelectable(refined) && !visibleIds.has(refined.id) ? (
                    <button
                      type="button"
                      disabled={locked}
                      data-testid={`bg3d-essential-upgrade-v8-${entry.id}`}
                      aria-label={`${assetName(refined)} · ${action(refined)}`}
                      onClick={() => void handleImport(refined)}
                      className={cx(SECONDARY, "flex items-center gap-2 text-left")}
                    >
                      {refined.previewUrl ? (
                        <img src={refined.previewUrl} alt="" loading="lazy" decoding="async" className="size-14 shrink-0 object-contain" />
                      ) : null}
                      <span className="min-w-0">
                        {assetName(refined)}
                        <span className="block text-accent">{busyId === refined.id ? bt("전달 중…", "Importing…") : action(refined)}</span>
                      </span>
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>

          {statusMessage ? (
            <p role="status" data-testid="bg3d-essential-status" className="text-xs text-fg-2">
              {statusMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
