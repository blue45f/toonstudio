/**
 * StudioBackgroundPanel — PicsArt-class background editor.
 * Tabs: 채우기 (fill) · 크기 (canvas resizer). Friendly copy, icons, recent, search.
 */
import {
  ChevronDown,
  Droplets,
  Grid3X3,
  Layers,
  Maximize2,
  Palette,
  Search,
  Compass,
  X,
  type LucideIcon,
} from "lucide-react";
import { Suspense, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";

import type { El } from "./studio-element-model";
import type { SeparatedAutoBgCrowdResult } from "./auto-bg-crowd/auto-bg-crowd-separated-layers";
import type { SeparatedAutoBgCrowdPlacement } from "./auto-bg-crowd/StudioAutoBgCrowdDrawerPanel";
import {
  findStudioBackgroundPreset,
  listStudioBackgroundPresets,
  planStudioBackgroundApply,
  STUDIO_BACKGROUND_CATEGORY_CHIPS,
  studioBackgroundPreviewCss,
  type StudioBackgroundApply,
  type StudioBackgroundCategory,
  type StudioBackgroundPreset,
} from "./workspace/background-presets";
import {
  StudioPhotoLtBackgroundPanel,
  type StudioPhotoLtBackgroundPlacement,
} from "./lt-convert/StudioPhotoLtBackgroundPanel";
import {
  rememberStudioBackgroundRecent,
} from "./workspace/background-recent";
import { svgToDataUrl } from "./contracts/character-model";
import { STUDIO_EASE, STUDIO_FOCUS_RING } from "./studio-panel-ui";
import {
  acquireProductStudioUiPreferencesRepository,
  type StudioUiPreferencesRepository,
} from "./studio-ui-preferences-sqlite";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const LazyStudioAutoBgCrowdDrawerPanel = lazyRetry(
  () => import("./auto-bg-crowd/StudioAutoBgCrowdDrawerPanel"),
  "StudioAutoBgCrowdDrawerPanel",
);

export type StudioBackgroundEditorTab = "fill" | "size";

export interface StudioBackgroundPanelProps {
  canvasW: number;
  canvasH: number;
  currentBg: string;
  /** Current gradient stops when page uses gradient fill (optional, for status). */
  currentBgGrad?: string[] | null;
  onApply: (payload: StudioBackgroundApply) => void;
  /** 배경·원경·중경·전경 4개 독립 레이어 분리 삽입 콜백. */
  onInsertSeparatedLayers?: (
    scene: SeparatedAutoBgCrowdResult,
    placement: SeparatedAutoBgCrowdPlacement,
  ) => boolean | void;
  /** 현재 캔버스 문서 요소 목록(선택). 자동 배경·군중이 활성 컷·인물·말풍선을 읽어 반영한다. */
  canvasElements?: readonly El[];
  selectedElementId?: string | null;
  marqueeIds?: readonly string[];
  /** 사진→선화 배경 배치 커밋. 지정하면 채우기 탭에 사진 LT 표면이 붙는다. */
  onPlacePhotoLtBackground?: (placement: StudioPhotoLtBackgroundPlacement) => void;
  /** Canvas size resizer slot (StudioCanvasResizer). */
  sizeSlot?: ReactNode;
  /** Initial tab. */
  initialTab?: StudioBackgroundEditorTab;
  /** Test seam; product defaults to the shared SQLite/OPFS preferences repository. */
  acquireUiPreferences?: () => Promise<StudioUiPreferencesRepository>;
  className?: string;
}

const CATEGORY_ICONS: Record<StudioBackgroundCategory, LucideIcon> = {
  all: Layers,
  solid: Palette,
  gradient: Droplets,
  pattern: Grid3X3,
  atmosphere: Compass,
};

function PreviewSwatch({
  preset,
  canvasW,
  canvasH,
  active,
}: {
  preset: StudioBackgroundPreset;
  canvasW: number;
  canvasH: number;
  active?: boolean;
}): ReactElement {
  if (preset.kind === "pattern" || preset.kind === "atmosphere") {
    const src = svgToDataUrl(preset.buildSvg(Math.min(120, canvasW), Math.min(160, canvasH)));
    return (
      <span
        className={cn(
          "block h-12 w-full overflow-hidden rounded-md border",
          active ? "border-on-accent/50" : "border-line/60"
        )}
        style={{
          backgroundImage: `url(${src})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      />
    );
  }
  return (
    <span
      className={cn(
        "block h-12 w-full rounded-md border",
        active ? "border-on-accent/50" : "border-line/60"
      )}
      style={{ background: studioBackgroundPreviewCss(preset) }}
    />
  );
}

function currentFillCss(bg: string, grad?: string[] | null): string {
  if (grad && grad.length >= 2) {
    return `linear-gradient(to bottom, ${grad.join(", ")})`;
  }
  return bg || "#f7f1e6";
}

export function StudioBackgroundPanel({
  canvasW,
  canvasH,
  currentBg,
  currentBgGrad = null,
  onApply,
  onInsertSeparatedLayers,
  canvasElements,
  selectedElementId,
  marqueeIds,
  onPlacePhotoLtBackground,
  sizeSlot,
  initialTab = "fill",
  acquireUiPreferences = acquireProductStudioUiPreferencesRepository,
  className,
}: StudioBackgroundPanelProps): ReactElement {
  const t = useT();
  const [tab, setTab] = useState<StudioBackgroundEditorTab>(initialTab);
  const [category, setCategory] = useState<StudioBackgroundCategory>("solid");
  const [query, setQuery] = useState("");
  const [customColor, setCustomColor] = useState(currentBg || "#f7f1e6");
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [autoBgCrowdOpen, setAutoBgCrowdOpen] = useState(false);
  const [preferenceAuthority, setPreferenceAuthority] = useState<
    "loading" | "sqlite-opfs" | "memory-only"
  >("loading");
  const preferenceRepositoryRef = useRef<StudioUiPreferencesRepository | null>(null);
  const recentDirtyRef = useRef(false);
  const preferenceMountedRef = useRef(true);

  useEffect(() => {
    preferenceMountedRef.current = true;
    return () => {
      preferenceMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void acquireUiPreferences()
      .then(async (repository) => {
        preferenceRepositoryRef.current = repository;
        const recent = await repository.loadBackgroundRecent();
        if (!active) return;
        setPreferenceAuthority("sqlite-opfs");
        if (!recentDirtyRef.current) setRecentIds(recent.ids);
      })
      .catch(() => {
        if (active) setPreferenceAuthority("memory-only");
      });
    return () => {
      active = false;
    };
  }, [acquireUiPreferences]);

  const items = listStudioBackgroundPresets(category, query);
  const recentItems = recentIds
    .map((id) => findStudioBackgroundPreset(id))
    .filter((p): p is StudioBackgroundPreset => Boolean(p));

  const quickColorChips = [
    { color: "#ffffff", label: "White", labelKey: "studio.background.quickColor.white", id: "s-white" },
    { color: "#f7f1e6", label: "Paper", labelKey: "studio.background.quickColor.paper", id: "s-paper" },
    { color: "#1a1410", label: "Ink", labelKey: "studio.background.quickColor.ink", id: "s-ink" },
    { color: "#c8e8ff", label: "Sky", labelKey: "studio.background.quickColor.sky", id: "s-sky" },
  ] as const;


  function localizeChipLabel(chip: { id: string; label: string; labelKey: string }) {
    const translated = t(chip.labelKey, chip.label);
    return translated === chip.labelKey ? chip.label : translated;
  }

  function localizePresetLabel(preset: StudioBackgroundPreset) {
    const key = `studio.background.preset.${preset.id}`;
    const translated = t(key, preset.label);
    return translated === key ? preset.label : translated;
  }

  function pick(preset: StudioBackgroundPreset) {
    recentDirtyRef.current = true;
    setRecentIds((current) => {
      const next = rememberStudioBackgroundRecent({ version: 1, ids: current }, preset.id);
      const save = preferenceRepositoryRef.current
        ? preferenceRepositoryRef.current.saveBackgroundRecent(next)
        : acquireUiPreferences().then((repository) => {
            preferenceRepositoryRef.current = repository;
            return repository.saveBackgroundRecent(next);
          });
      void save
        .then(() => {
          if (preferenceMountedRef.current) setPreferenceAuthority("sqlite-opfs");
        })
        .catch(() => {
          if (preferenceMountedRef.current) setPreferenceAuthority("memory-only");
        });
      return next.ids;
    });
    onApply(planStudioBackgroundApply(preset, canvasW, canvasH));
  }

  function pickCustom() {
    onApply({ kind: "solid", color: customColor, presetId: "custom-solid" });
  }

  return (
    <div
      className={cn("grid gap-2", className)}
      data-studio-background-panel="true"
      data-studio-ui-preferences-authority={preferenceAuthority}
    >
      {/* Friendly header */}
      <div className="flex items-start gap-2 rounded-xl border border-line bg-card px-2.5 py-2">
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
          {tab === "size" ? <Maximize2 size={16} aria-hidden /> : <Droplets size={16} aria-hidden />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[0.75rem] font-bold text-fg">{t("studio.background.title")}</p>
          <p className="text-xs leading-snug text-fg-3">
            {tab === "size"
              ? t("studio.background.subtitleSize")
              : t("studio.background.subtitleFill")}
          </p>
        </div>
        <span
          className="size-8 shrink-0 rounded-lg border border-line shadow-inner"
          style={{ background: currentFillCss(currentBg, currentBgGrad) }}
          title={t("studio.background.currentBackground")}
          aria-label={t("studio.background.currentBackgroundPreview")}
        />
      </div>

      {preferenceAuthority === "memory-only" ? (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-2 py-1 text-xs text-fg-2">
          최근 배경은 저장소를 다시 연결하기 전까지 이번 탭에서만 유지돼요.
        </p>
      ) : null}

      {/* Editor tabs */}
      <div
        className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-canvas/40 p-1"
        role="tablist"
        aria-label={t("studio.background.editorTabsAria")}
      >
        {(
          [
            {
              id: "fill" as const,
              label: t("studio.background.tab.fill"),
              labelKey: "studio.background.tab.fill",
              title: t("studio.background.tab.fillTitle"),
              Icon: Palette,
            },
            {
              id: "size" as const,
              label: t("studio.background.tab.size"),
              labelKey: "studio.background.tab.size",
              title: t("studio.background.tab.sizeTitle"),
              Icon: Maximize2,
            },
          ] as const
        ).map(({ id, label, Icon, title }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              title={title}
              onClick={() => setTab(id)}
              className={cn(
                "flex min-h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-bold",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
                active
                ? "bg-accent text-on-accent shadow-sm"
                : "text-fg-3 hover:bg-raised hover:text-fg"
              )}
            >
              <Icon size={14} aria-hidden />
              {label}
            </button>
          );
        })}
      </div>

      {tab === "size" ? (
        sizeSlot ?? (
          <div className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-xs text-fg-3">
            이 화면에서는 크기 설정을 열 수 없어요.
          </div>
        )
      ) : (
        <>
          {/* 사진 → 선화 배경 (사진 LT) */}
          {onPlacePhotoLtBackground ? (
            <StudioPhotoLtBackgroundPanel
              canvasW={canvasW}
              canvasH={canvasH}
              onPlace={onPlacePhotoLtBackground}
            />
          ) : null}

          {/* 어울리는 배경·군중 자동 그리기 (지연 마운트 진입점) */}
          <div
            className="rounded-xl border border-line bg-card/90 p-2"
            data-studio-auto-bg-crowd-entry="true"
          >
            <button
              type="button"
              aria-expanded={autoBgCrowdOpen}
              onClick={() => setAutoBgCrowdOpen((prev) => !prev)}
              className={cn(
                "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-bold text-fg [word-break:keep-all] transition-colors duration-150 hover:bg-raised motion-reduce:transition-none",
                STUDIO_FOCUS_RING,
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                  <Compass size={14} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block truncate">어울리는 배경·군중 자동 그리기</span>
                  <span className="block truncate text-xs font-normal text-fg-3">
                    장면 한 줄로 투시 배경과 엑스트라를 맞춰 그려요
                  </span>
                </span>
              </span>
              <ChevronDown
                size={14}
                aria-hidden
                className={cn(
                  "shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none",
                  autoBgCrowdOpen && "rotate-180",
                )}
              />
            </button>
            {autoBgCrowdOpen ? (
              <div className="mt-2 border-t border-line/70 pt-2">
                <Suspense
                  fallback={
                    <p role="status" className="px-2 py-3 text-xs text-fg-3">
                      배경·군중 자동 그리기 도구를 준비하는 중…
                    </p>
                  }
                >
                  <LazyStudioAutoBgCrowdDrawerPanel
                    canvasW={canvasW}
                    canvasH={canvasH}
                    onApply={onApply}
                    onInsertSeparatedLayers={onInsertSeparatedLayers}
                    canvasElements={canvasElements}
                    selectedElementId={selectedElementId}
                    marqueeIds={marqueeIds}
                  />
                </Suspense>
              </div>
            ) : null}
          </div>

          {/* Custom + quick solids */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-card/80 p-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-fg-2">
              <span>{t("studio.background.customColor")}</span>
              <input
                type="color"
                value={
                  customColor.startsWith("#") && customColor.length >= 7
                    ? customColor.slice(0, 7)
                    : "#f7f1e6"
                }
                onChange={(e) => setCustomColor(e.target.value)}
                className="h-9 w-11 cursor-pointer rounded-lg border border-line bg-transparent"
                aria-label={t("studio.background.customColorInputAria")}
              />
            </label>
            <button
              type="button"
              onClick={pickCustom}
              className={cn(
                "min-h-9 rounded-lg border border-accent bg-accent-soft px-3 text-xs font-bold text-accent",
                STUDIO_EASE,
                STUDIO_FOCUS_RING
              )}
            >
              {t("studio.background.apply")}
            </button>
            {quickColorChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                title={localizeChipLabel(chip)}
                aria-label={`${localizeChipLabel(chip)} ${t("studio.background.quickColorSuffix")}`}
                onClick={() => {
                  setCustomColor(chip.color);
                  onApply({ kind: "solid", color: chip.color, presetId: chip.id });
                }}
                className={cn(
                  "size-9 rounded-lg border border-line shadow-sm ring-offset-1 ring-offset-panel hover:ring-2 hover:ring-accent/50",
                  STUDIO_FOCUS_RING
                )}
                style={{ background: chip.color }}
              />
            ))}
          </div>

          <div className="relative">
            <Search
              className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("studio.background.searchPlaceholder")}
              className="min-h-10 w-full rounded-xl border border-line bg-card py-1.5 pl-9 pr-10 text-xs placeholder:text-fg-3 outline-none focus:border-accent focus:ring-1 focus:ring-accent/40"
              aria-label={t("studio.background.searchAria")}
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t("studio.background.searchClearAria")}
                className="absolute right-0 top-1/2 grid size-10 -translate-y-1/2 place-items-center text-fg-3 hover:bg-raised"
              >
                <X size={12} />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-1" role="tablist" aria-label={t("studio.background.categorySection")}>
            {STUDIO_BACKGROUND_CATEGORY_CHIPS.map((chip) => {
              const Icon = CATEGORY_ICONS[chip.id] ?? Layers;
              const active = category === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(chip.id)}
                  className={cn(
                    "inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold",
                    STUDIO_EASE,
                    STUDIO_FOCUS_RING,
                    active
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg"
                )}
                >
                  <Icon size={12} aria-hidden />
                  {localizeChipLabel(chip)}
                </button>
              );
            })}
          </div>

          {recentItems.length > 0 && !query ? (
            <>
              <p className="text-xs font-semibold text-fg-2">{t("studio.background.recent")}</p>
              <div className="grid grid-cols-4 gap-1.5">
                {recentItems.slice(0, 8).map((preset) => (
                  <button
                    key={`recent-${preset.id}`}
                    type="button"
                    title={localizePresetLabel(preset)}
                    onClick={() => pick(preset)}
                    className={cn(
                      "flex flex-col gap-0.5 rounded-xl border border-line bg-card p-1",
                      STUDIO_FOCUS_RING,
                      "hover:border-accent/45"
                  )}
                >
                  <PreviewSwatch preset={preset} canvasW={canvasW} canvasH={canvasH} />
                    <span className="truncate text-center text-xs text-fg-3">{localizePresetLabel(preset)}</span>
                  </button>
                ))}
              </div>
            </>
          ) : null}

          <p className="text-xs font-semibold text-fg-2">
            {localizeChipLabel(
              STUDIO_BACKGROUND_CATEGORY_CHIPS.find((c) => c.id === category) ?? {
                id: "all",
                label: "All",
                labelKey: "studio.background.category.all",
              }
            )}
            <span className="ml-1 tabular-nums font-normal text-fg-3">({items.length})</span>
          </p>

          {items.length === 0 ? (
            <div className="flex h-28 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line px-3 text-center">
              <Compass size={16} className="text-fg-3" aria-hidden />
              <p className="text-xs font-medium text-fg-2">{t("studio.background.empty.title")}</p>
              <p className="text-xs text-fg-3">{t("studio.background.empty.subtitle")}</p>
            </div>
          ) : (
            <div className="grid max-h-60 grid-cols-4 gap-1.5 overflow-y-auto pr-0.5">
              {items.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={localizePresetLabel(preset)}
                  onClick={() => pick(preset)}
                  data-studio-bg-preset={preset.id}
                  className={cn(
                    "flex flex-col gap-0.5 rounded-xl border border-line bg-card p-1",
                    STUDIO_EASE,
                    STUDIO_FOCUS_RING,
                    "hover:border-accent/50 hover:bg-raised"
                  )}
                >
                  <PreviewSwatch preset={preset} canvasW={canvasW} canvasH={canvasH} />
                  <span className="truncate text-center text-xs font-semibold text-fg-2">
                    {localizePresetLabel(preset)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
