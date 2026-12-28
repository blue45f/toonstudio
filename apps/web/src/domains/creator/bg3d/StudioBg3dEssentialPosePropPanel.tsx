import { useEffect, useRef, useState } from "react";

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

export interface StudioBg3dEssentialPosePropPanelProps {
  readonly disabled?: boolean;
  readonly defaultExpanded?: boolean;
  readonly onFile: (file: File, entry: StudioBg3dEssentialAssetEntry, signal: AbortSignal) => void | Promise<boolean>;
  readonly onBusyChange?: (busy: boolean) => void;
}

function categoryShortLabel(category: StudioBg3dEssentialAssetCategory): string {
  switch (category) {
    case "pose-3d":
      return "3D 포즈";
    case "essential-prop-3d":
      return "건축 소품";
    case "refined-v8-prop-3d":
      return "V8 히어로";
    case "kitbash-v9-prop-3d":
      return "V9 킷배시";
    case "kitbash-v10-prop-3d":
      return "V10 배경소품";
    case "kitbash-v11-prop-3d":
      return "V11 상부배경";
    case "blender-hero-v12-prop-3d":
      return "V12 히어로";
    case "blender-modeler-kit-v13-prop-3d":
      return "V13 모델러";
    case "blender-precision-bg-v14-prop-3d":
      return "V14 정밀배경";
    case "blender-artisan-v15-prop-3d":
      return "V15 아티잔";
    case "blender-lumiere-v16-prop-3d":
      return "V16 뤼미에르";
    case "meshy-hero-v1-prop-3d":
      return "Meshy V1";
    case "original-scene-prop-3d":
      return "배경·가구";
    case "original-hand-wear-prop-3d":
      return "일상·착용";
  }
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
const CATEGORY_SUMMARY = SELECTABLE_CATEGORIES.map(({ id, count }) => `${categoryShortLabel(id)} ${count}종`).join(" · ");

export function StudioBg3dEssentialPosePropPanel({
  disabled = false,
  defaultExpanded = false,
  onFile,
  onBusyChange,
}: StudioBg3dEssentialPosePropPanelProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [category, setCategory] = useState<StudioBg3dEssentialAssetCategory | null>(null);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [activeTurnaroundEntry, setActiveTurnaroundEntry] =
    useState<StudioBg3dEssentialAssetEntry | null>(null);
  const pendingImport = useRef<AbortController | null>(null);
  useEffect(() => () => {
    if (pendingImport.current) {
      pendingImport.current.abort();
      pendingImport.current = null;
      onBusyChange?.(false);
    }
  }, [onBusyChange]);

  const visibleAssets = searchStudioBg3dEssentialAssets(category, query).filter(isSelectable);

  const handleImport = async (entry: StudioBg3dEssentialAssetEntry) => {
    if (disabled || pendingImport.current || !isSelectable(entry)) return;
    const controller = new AbortController();
    pendingImport.current = controller;
    setBusyId(entry.id);
    onBusyChange?.(true);
    setStatusMessage(`${entry.labelKo} GLB 모델을 준비하고 있어요...`);
    try {
      const file = await fetchStudioBg3dEssentialGlbAsFile(entry, fetch, controller.signal);
      if (controller.signal.aborted) return;
      const imported = await onFile(file, entry, controller.signal);
      if (controller.signal.aborted) return;
      if (imported === false) {
        setStatusMessage(`${entry.labelKo} 가져오기를 마치지 못했어요. 모델 목록의 안내를 확인해 주세요.`);
      } else {
        setStatusMessage(imported ? `${entry.labelKo} 모델을 가져왔어요.` : `${entry.labelKo} 모델을 가져오기 경로로 전달했어요.`);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setStatusMessage(
        error instanceof Error ? error.message : `${entry.labelKo} 모델을 가져오지 못했어요.`,
      );
    } finally {
      if (pendingImport.current === controller) {
        pendingImport.current = null;
        setBusyId(null);
        onBusyChange?.(false);
      }
    }
  };

  return (
    <section
      data-testid="bg3d-essential-pose-prop-panel"
      aria-label="필수 포즈 마네킹 및 히어로 소품 라이브러리"
      className="mt-3 rounded-xl border border-line bg-card/85 p-3 tabular-nums"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-fg">
            3D 인체 포즈 마네킹 · 필수 건축/히어로/오리지널 소품 ({SELECTABLE_COUNT}종)
          </h4>
          <p className="mt-0.5 text-xs text-fg-3">
            {CATEGORY_SUMMARY} (CC0 1.0)
          </p>
        </div>
        <button
          type="button"
          disabled={disabled && busyId === null}
          aria-expanded={expanded}
          data-testid="bg3d-essential-pose-prop-toggle"
          onClick={() => setExpanded((prev) => !prev)}
          className="min-h-11 shrink-0 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-45"
        >
          {expanded ? "카탈로그 접기" : `포즈·소품 ${SELECTABLE_COUNT}종 열기`}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2.5 space-y-2.5 border-t border-line/70 pt-2.5">
          {/* Category Filter Chips */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="포즈·소품 분류 필터">
            <button
              type="button"
              disabled={disabled || busyId !== null}
              aria-pressed={category === null}
              data-testid="bg3d-essential-cat-all"
              onClick={() => setCategory(null)}
              className={cx(
                "min-h-11 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                category === null
                  ? "border-accent/60 bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-3 hover:bg-raised hover:text-fg",
              )}
            >
              전체 ({SELECTABLE_COUNT})
            </button>
            {SELECTABLE_CATEGORIES.map((cat) => {
              return (
                <button
                  key={cat.id}
                  type="button"
                  disabled={disabled || busyId !== null}
                  aria-pressed={category === cat.id}
                  data-testid={`bg3d-essential-cat-${cat.id}`}
                  title={cat.descriptionKo}
                  onClick={() => setCategory(cat.id)}
                  className={cx(
                    "min-h-11 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                    category === cat.id
                      ? "border-accent/60 bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-3 hover:bg-raised hover:text-fg",
                  )}
                >
                  {cat.labelKo} ({cat.count})
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="search"
              value={query}
              disabled={disabled || busyId !== null}
              aria-label="포즈·소품 이름 검색"
              data-testid="bg3d-essential-search-input"
              placeholder="흉상, 에스프레소, 칠판, 책상, 소파, 포장마차, 카타나..."
              onChange={(event) => setQuery(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            />
            <span className="shrink-0 text-xs text-fg-3">
              {visibleAssets.length}종 표시
            </span>
          </div>

          {activeTurnaroundEntry?.turnaround2dUrl ? (
            <div
              data-testid="bg3d-essential-turnaround-viewer"
              className="rounded-lg border border-accent/40 bg-panel p-2"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-fg">
                  {activeTurnaroundEntry.labelKo} · 3면도 데생 가이드 (정면, 측면, 후면)
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTurnaroundEntry(null)}
                  className="text-xs font-semibold text-fg-3 hover:text-fg"
                >
                  닫기
                </button>
              </div>
              <img
                src={activeTurnaroundEntry.turnaround2dUrl}
                alt={`${activeTurnaroundEntry.labelKo} 3면도 데생 가이드`}
                className="max-h-36 w-full rounded border border-line/60 bg-card object-contain"
              />
            </div>
          ) : null}

          <div
            className="grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto pr-1"
            role="group"
            aria-label="포즈 마네킹 및 필수 소품 목록"
          >
            {visibleAssets.map((entry) => {
              const isBusy = busyId === entry.id;
              const refinedCounterpart = resolveStudioBg3dRefinedV8PropCounterpart(entry);
              return (
                <div
                  key={entry.id}
                  data-testid={`bg3d-essential-item-${entry.id}`}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-line bg-panel p-2.5 transition-colors hover:border-accent/45"
                >
                  <div className="flex items-center gap-2">
                    {entry.previewUrl ? (
                      <img
                        src={entry.previewUrl}
                        alt={entry.labelKo}
                        loading="lazy"
                        className="size-12 shrink-0 rounded-md border border-line/75 bg-card p-0.5 object-contain"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="grid size-10 shrink-0 place-items-center rounded border border-line/60 bg-card text-xs font-bold text-accent"
                      >
                        GLB
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-fg">{entry.labelKo}</p>
                      <p className="truncate text-xs text-fg-3">
                        {entry.license} · {categoryShortLabel(entry.category)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={disabled || busyId !== null}
                      data-testid={`bg3d-essential-import-${entry.id}`}
                      onClick={() => void handleImport(entry)}
                      className="min-h-11 flex-1 rounded border border-accent/50 bg-accent-soft px-2 py-1.5 text-xs font-bold text-accent transition-colors hover:bg-accent/20 disabled:opacity-45"
                    >
                      {isBusy ? "전달 중..." : "3D 장면에 가져오기"}
                    </button>
                    {refinedCounterpart ? (
                      <button
                        type="button"
                        disabled={disabled || busyId !== null}
                        data-testid={`bg3d-essential-upgrade-v8-${entry.id}`}
                        title={`${refinedCounterpart.labelKo} 고품질 히어로 모델로 가져오기`}
                        onClick={() => void handleImport(refinedCounterpart)}
                        className="min-h-11 min-w-11 rounded border border-accent/40 bg-card px-2 py-1.5 text-xs font-semibold text-accent hover:bg-accent-soft disabled:opacity-45"
                      >
                        V8 고품질본
                      </button>
                    ) : null}
                    {entry.turnaround2dUrl ? (
                      <button
                        type="button"
                        data-testid={`bg3d-essential-turnaround-btn-${entry.id}`}
                        title="정면, 측면, 후면 3면도 데생 가이드 보기"
                        onClick={() =>
                          setActiveTurnaroundEntry((prev) =>
                            prev?.id === entry.id ? null : entry,
                          )
                        }
                        className="min-h-11 min-w-11 rounded border border-line bg-card px-2 py-1.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
                      >
                        3면도
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {statusMessage ? (
            <p
              role="status"
              data-testid="bg3d-essential-status"
              className="text-xs text-fg-3"
            >
              {statusMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
