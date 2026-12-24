import { useStudioFilterTargetDescription, type StudioFilterTargetKind } from "./studio-filter-target-presentation";
import { ChevronDown, Clock3, Search, SlidersHorizontal, Star, X } from "lucide-react";
import { StudioFilterCompareAndQuickBar } from "./StudioFilterCompareAndQuickBar";
import { StudioFilterFocusPad, StudioFilterSeedButton } from "./StudioFilterSeedAndCenterControls";
import { useStudioFilterDraftHistory } from "./useStudioFilterDraftHistory";
import { StudioFilterCanvasScrubHint } from "./StudioFilterCanvasScrubHint";
import { useStudioFilterCanvasScrub } from "./useStudioFilterCanvasScrub";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type RefObject,
} from "react";

import {
  createStudioEffectId,
  isStudioEffectFavorite,
  rememberStudioEffectRecent,
  normalizeStudioEffectFavoriteState,
  toggleStudioEffectFavorite,
  type StudioEffectFavoriteState,
} from "../workspace/effect-favorites";
import {
  STUDIO_EASE,
  STUDIO_FOCUS_RING,
  studioSegmentChipClass,
} from "../studio-panel-ui";
import {
  acquireProductStudioUiPreferencesRepository,
  type StudioUiPreferencesRepository,
} from "../studio-ui-preferences-sqlite";
import { StudioCurvePanel } from "../workspace/StudioCurvePanel";
import { useStudioHistogramSource } from "../workspace/useStudioHistogramSource";
import { useStudioModalSheet } from "../workspace/useStudioModalSheet";

import {
  STUDIO_FILTER_DIALOG_CATALOG,
  searchStudioFilterDialogCatalog,
  studioFilterDialogPreviewStyle,
  type StudioFilterCatalogGroup,
  type StudioFilterDialogCatalogEntry,
} from "./studio-filter-catalog";
import { studioFilterGroupDisplayLabel } from "./studio-filter-catalog-meta";
import {
  clampStudioFilterDialogOffset,
  readAppliedStudioFilterDialogOffset,
  type StudioFilterDialogOffset,
} from "./studio-filter-dialog-offset";
import {
  acquireProductFilterLibraryRepository,
  subscribeStudioFilterLibraryChanges,
  type ProductFilterLibraryAuthority,
  type ProductFilterLibraryRepository,
  type StudioFilterLibraryPage,
  type StudioFilterLibraryPreset,
} from "./studio-filter-library-sqlite-repository";
import {
  STUDIO_FILTER_LABELS,
  cloneStudioFilterDraft,
  createStudioFilterDraft,
  isStudioFilterPackDraft,
  studioFilterDraftToPatch,
  type StudioFilterDraft,
  type StudioFilterKind,
  type StudioFilterPackDraft,
} from "./studio-filter-menu";
import { STUDIO_FILTER_DIALOG_GROUP_ORDER } from "./studio-filter-menu-groups";
import { studioFilterDescription, studioFilterParamName, studioFilterTitle } from "./studio-filter-names";
import {
  STUDIO_FILTER_PACK_DEFS,
  isStudioFilterPackKind,
  type StudioFilterPackValues,
} from "./studio-filter-pack";
import { isStudioFilterUnionWaveKind } from "./studio-filter-union-wave";
import { frozenStatus4Text } from "../studio-media-poser-status-i18n";

import type { ImageFilterFields } from "../render/studio-konva-filter-fields";
import type { CurvePoint, CurveRgbChannels } from "../workspace/curves";
import type { StudioSelectionFilterMaskScope } from "../selection/selection-filter-mask-transaction";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type FilterPatch = Partial<ImageFilterFields>;

const STUDIO_FILTER_LIBRARY_DIALOG_PAGE_SIZE = 128;

export type StudioFilterApplicationScope = "whole" | StudioSelectionFilterMaskScope;

type StudioFilterGalleryView =
  | "all"
  | "favorites"
  | "recent"
  | StudioFilterCatalogGroup;

/**
 * Must track the gallery grid's `grid-cols-2`: ArrowUp/ArrowDown move by exactly one visual row, so
 * a column count that disagrees with the class silently makes vertical arrows jump the wrong rows.
 */
const STUDIO_FILTER_GALLERY_COLUMNS = 2;

const STUDIO_FILTER_GALLERY_VIEWS: readonly StudioFilterGalleryView[] = ["all", "favorites", "recent", ...STUDIO_FILTER_DIALOG_GROUP_ORDER];

function studioFilterEffectId(kind: StudioFilterKind) {
  return createStudioEffectId("filter", kind);
}

function filterGalleryItems(
  query: string,
  view: StudioFilterGalleryView,
  favoriteState: StudioEffectFavoriteState,
): readonly StudioFilterDialogCatalogEntry[] {
  const searched = searchStudioFilterDialogCatalog(query);
  if (view === "all") return searched;
  if (view === "favorites") {
    return searched.filter((entry) =>
      isStudioEffectFavorite(favoriteState, studioFilterEffectId(entry.kind)),
    );
  }
  if (view === "recent") {
    const recentOrder = new Map(
      favoriteState.recent.map((effectId, index) => [effectId, index]),
    );
    return searched
      .filter((entry) => recentOrder.has(studioFilterEffectId(entry.kind)))
      .toSorted(
        (left, right) =>
          recentOrder.get(studioFilterEffectId(left.kind))! -
          recentOrder.get(studioFilterEffectId(right.kind))!,
      );
  }
  return searched.filter((entry) => entry.group === view);
}

interface StudioFilterDialogProps {
  activeKey: string;
  kind: StudioFilterKind;
  image: ImageFilterFields;
  /** 선택 이미지의 src — 있으면 색상 커브 위에 히스토그램을 그린다(페이지 합성 대상이면 생략). */
  imageSrc?: string | null;
  initialDraft?: StudioFilterDraft;
  rootRef: RefObject<HTMLElement | null>;
  targetKind?: StudioFilterTargetKind;
  mutationLocked?: boolean;
  mutationLockReason?: string;
  applying?: boolean;
  applicationError?: string | null;
  /** A usable pixel selection captured for this image-filter session. */
  selectionAvailable?: boolean;
  selectionFeatherPx?: number;
  selectionInverted?: boolean;
  onPreview: (patch: FilterPatch | null) => void;
  onApply: (
    patch: FilterPatch,
    draft: StudioFilterDraft,
    scope: StudioFilterApplicationScope,
  ) => void;
  onClose: () => void;
  /** Tests may inject a repository; product defaults to the shared OPFS SQLite runtime. */
  acquireFilterLibrary?: () => Promise<ProductFilterLibraryRepository>;
  /** Test seam; product defaults to the shared SQLite/OPFS UI-preference authority. */
  acquireUiPreferences?: () => Promise<StudioUiPreferencesRepository>;
  /** 선화 벡터 추출 시 상위로 SVG pathData 를 전달한다. */
  onExtractedVectorPath?: (pathData: string) => void;
}

interface NumberControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  autofocus?: boolean;
  onChange: (value: number) => void;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function committedNumberDraft(rawValue: string, fallback: number, min: number, max: number): number {
  const normalized = rawValue.trim().replace(",", ".");
  if (normalized === "" || normalized === "-" || normalized === "." || normalized === "-.") {
    return clamp(fallback, min, max);
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? clamp(parsed, min, max) : clamp(fallback, min, max);
}

function isEditableNumberDraft(rawValue: string): boolean {
  return /^-?(?:\d+)?(?:[.,]\d*)?$/.test(rawValue);
}

function NumberControl({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  autofocus,
  onChange,
}: NumberControlProps): ReactElement {
  const bt = useBilingual("studio.filterDialog");
  const name = studioFilterParamName(bt, label);
  const numberName = formatI18nTemplate(bt("{name} 숫자", "{name} value"), { name });
  const id = `studio-filter-${label.replace(/\s+/g, "-")}`;
  const [numberDraft, setNumberDraft] = useState<string | null>(null);
  const commitNumberDraft = (rawValue: string) => {
    const committed = committedNumberDraft(rawValue, value, min, max);
    setNumberDraft(null);
    if (committed !== value) onChange(committed);
  };
  const updateRange = (rawValue: string) => {
    const committed = clamp(Number(rawValue), min, max);
    setNumberDraft(null);
    onChange(committed);
  };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-x-3 gap-y-2 min-[420px]:grid-cols-[minmax(5rem,1fr)_minmax(0,2fr)_5.5rem]">
      <label htmlFor={id} className="col-span-2 text-xs font-semibold text-fg-2 min-[420px]:col-span-1">
        {name}
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => updateRange(event.target.value)}
        // The unit lives in a plain span beside the numeric field, which no screen reader ties to
        // the slider — "반지름 24" alone does not say 24 of what.
        aria-valuetext={suffix ? `${value}${suffix}` : undefined}
        className="h-11 w-full cursor-pointer accent-accent sm:h-8 pointer-coarse:h-11"
        data-autofocus={autofocus ? "true" : undefined}
      />
      <label className="flex min-h-11 items-center rounded-xl border border-line bg-card px-2 focus-within:border-accent sm:min-h-10 pointer-coarse:min-h-11">
        <span className="sr-only">{numberName}</span>
        <input
          type="text"
          inputMode="decimal"
          value={numberDraft ?? String(value)}
          onFocus={(event) => setNumberDraft(event.currentTarget.value)}
          onChange={(event) => {
            if (isEditableNumberDraft(event.target.value)) setNumberDraft(event.target.value);
          }}
          onBlur={(event) => commitNumberDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitNumberDraft(event.currentTarget.value);
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-right text-xs font-semibold tabular-nums text-fg outline-none"
          aria-label={numberName}
        />
        {suffix ? <span className="ml-1 text-xs text-fg-3">{suffix}</span> : null}
      </label>
    </div>
  );
}

interface ColorControlProps {
  label: string;
  value: string;
  autofocus?: boolean;
  onChange: (value: string) => void;
}

// 듀오톤 등 색상 파라미터용 — 네이티브 색상 피커 + 현재 헥스 값 표시.
function ColorControl({ label, value, autofocus, onChange }: ColorControlProps): ReactElement {
  const bt = useBilingual("studio.filterDialog");
  const name = studioFilterParamName(bt, label);
  const id = `studio-filter-${label.replace(/\s+/g, "-")}`;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-x-3 gap-y-2">
      <label htmlFor={id} className="text-xs font-semibold text-fg-2">
        {name}
      </label>
      <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-2 focus-within:border-accent sm:min-h-10 pointer-coarse:min-h-11">
        <input
          id={id}
          type="color"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="size-6 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
          data-autofocus={autofocus ? "true" : undefined}
          aria-label={name}
        />
        <span className="min-w-0 flex-1 text-right text-xs font-semibold tabular-nums text-fg">
          {value}
        </span>
      </label>
    </div>
  );
}

interface FilterPackControlsProps {
  draft: StudioFilterPackDraft;
  onChange: (values: StudioFilterPackValues) => void;
}

// 필터 팩 종류 — studio-filter-pack의 파라미터 스키마로 컨트롤을 데이터 기반 렌더링.
function FilterPackControls({ draft, onChange }: FilterPackControlsProps): ReactElement {
  const bt = useBilingual("studio.filterDialog");
  const def = STUDIO_FILTER_PACK_DEFS[draft.kind];
  const setValue = (key: string, value: number | string) => {
    onChange({ ...draft.values, [key]: value });
  };
  const xParam = def.params.find((p) => p.key === "focusCenterX" || p.key === "centerX");
  const yParam = def.params.find((p) => p.key === "focusCenterY" || p.key === "centerY");
  const padX = xParam
    ? (typeof draft.values[xParam.key] === "number" ? Number(draft.values[xParam.key]) : Number(def.defaults[xParam.key]))
    : 50;
  const padY = yParam
    ? (typeof draft.values[yParam.key] === "number" ? Number(draft.values[yParam.key]) : Number(def.defaults[yParam.key]))
    : 50;
  return (
    <>
      {xParam && yParam ? (
        <StudioFilterFocusPad
          label={bt("중심·초점 위치", "Center · focus")}
          ariaLabel={bt("필터 중심 위치 지정", "Set the center point")}
          xRatio={padX / 100}
          yRatio={padY / 100}
          onSelectRatio={(rx, ry) => onChange({ ...draft.values, [xParam.key]: Math.round(rx * 100), [yParam.key]: Math.round(ry * 100) })}
        />
      ) : null}
      {def.params.map((param, index) => {
        if (param.control === "color") {
          const raw = draft.values[param.key];
          const fallback = def.defaults[param.key];
          return (
            <ColorControl
              key={param.key}
              label={param.label}
              value={typeof raw === "string" ? raw : String(fallback)}
              autofocus={index === 0}
              onChange={(value) => setValue(param.key, value)}
            />
          );
        }
        const raw = draft.values[param.key];
        const fallback = def.defaults[param.key];
        const numVal = typeof raw === "number" ? raw : Number(fallback);
        if (param.key === "seed") {
          return (
            <StudioFilterSeedButton
              key={param.key}
              seed={Math.round(numVal)}
              maxSeed={10_000}
              onReshuffle={(nextSeed) => setValue(param.key, nextSeed)}
            />
          );
        }
        return (
          <NumberControl
            key={param.key}
            label={param.label}
            min={param.min}
            max={param.max}
            step={param.step ?? 1}
            {...(param.suffix ? { suffix: param.suffix } : {})}
            value={numVal}
            autofocus={index === 0}
            onChange={(value) => setValue(param.key, value)}
          />
        );
      })}
    </>
  );
}

function defaultDraft(kind: StudioFilterKind): StudioFilterDraft {
  return createStudioFilterDraft(kind, {});
}

/** 상단 메뉴·툴바처럼 원고 단축키를 삼키는 표면. 여기로 포커스를 돌려주면 ⌘Z가 죽는다. */
const STUDIO_SHORTCUT_BOUNDARY_SELECTOR =
  "[data-studio-shortcut-boundary='true'], [aria-modal='true']";

/** 스크림 자체의 페인트 — 위치는 밴드마다 인라인 style이 정한다. */
const STUDIO_FILTER_SCRIM_PAINT =
  "absolute bg-[oklch(0.08_0.01_70/0.78)] backdrop-blur-sm";

interface StudioFilterPreviewCutout {
  height: number;
  left: number;
  top: number;
  width: number;
}

function sameCutout(
  left: StudioFilterPreviewCutout | null,
  right: StudioFilterPreviewCutout | null,
): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.top === right.top &&
    left.left === right.left &&
    left.width === right.width &&
    left.height === right.height
  );
}

/** 뷰포트 좌표 사각형을 정수 px로 스냅한다(서브픽셀 잔상 방지). */
function cutoutFromRect(rect: DOMRect): StudioFilterPreviewCutout | null {
  if (!(rect.width > 0) || !(rect.height > 0)) return null;
  const top = Math.floor(rect.top);
  const left = Math.floor(rect.left);
  return {
    height: Math.ceil(rect.bottom) - top,
    left,
    top,
    width: Math.ceil(rect.right) - left,
  };
}

/**
 * 캔버스 구멍을 뺀 스크림 밴드(위/아래/왼/오른). 모달 바깥이 비활성이라는 신호는 그대로 두면서
 * 풀해상도로 계산된 미리보기를 아티스트가 실제로 볼 수 있게 캔버스 영역만 칠하지 않는다.
 */
function studioFilterScrimBands(
  cutout: StudioFilterPreviewCutout,
): readonly { key: string; style: CSSProperties }[] {
  const bottom = cutout.top + cutout.height;
  const right = cutout.left + cutout.width;
  return [
    { key: "top", style: { top: 0, left: 0, right: 0, height: Math.max(0, cutout.top) } },
    { key: "bottom", style: { top: Math.max(0, bottom), left: 0, right: 0, bottom: 0 } },
    {
      key: "left",
      style: {
        top: Math.max(0, cutout.top),
        left: 0,
        width: Math.max(0, cutout.left),
        height: cutout.height,
      },
    },
    {
      key: "right",
      style: {
        top: Math.max(0, cutout.top),
        left: Math.max(0, right),
        right: 0,
        height: cutout.height,
      },
    },
  ].filter((band) => band.style.height !== 0 && band.style.width !== 0);
}

/**
 * Where the artist last parked the panel, remembered for the whole studio session.
 *
 * The dialog is centred, so it lands squarely on the part of the page it is previewing — exactly the
 * pixels the artist opened it to judge. Desktop paint apps solve this by letting the panel be moved,
 * and the position has to survive closing and reopening or it has to be re-dragged for every filter.
 * It is deliberately not persisted to disk: a remembered offset from another window size would drop
 * the panel somewhere unhelpful, and the clamp (studio-filter-dialog-offset.ts) only guards the
 * current viewport.
 */
let studioFilterDialogOffset: StudioFilterDialogOffset = { x: 0, y: 0 };

export function StudioFilterDialog({
  activeKey,
  kind,
  image,
  imageSrc,
  initialDraft,
  rootRef,
  targetKind = "image",
  mutationLocked = false,
  mutationLockReason,
  applying = false,
  applicationError,
  selectionAvailable = false,
  selectionFeatherPx = 0,
  selectionInverted = false,
  onPreview,
  onApply,
  onClose,
  acquireFilterLibrary = acquireProductFilterLibraryRepository,
  acquireUiPreferences = acquireProductStudioUiPreferencesRepository,
  onExtractedVectorPath,
}: StudioFilterDialogProps): ReactElement {
  const bt = useBilingual("studio.filterDialog");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const nameOf = (filter: StudioFilterKind) => studioFilterTitle(bt, filter, STUDIO_FILTER_LABELS[filter]);
  const dialogRef = useRef<HTMLElement>(null);
  // 히스토그램 원본 — src 키 LRU 캐시(디코드는 다이얼로그 세션당 최대 1회).
  const histogramSource = useStudioHistogramSource(imageSrc);
  const [activeKind, setActiveKind] = useState<StudioFilterKind>(kind);
  const { draft, setDraft, resetDraftHistory, draftHistory } = useStudioFilterDraftHistory(applying, dialogRef, () =>
    initialDraft && initialDraft.kind === kind
      ? cloneStudioFilterDraft(initialDraft)
      : createStudioFilterDraft(kind, image),
  );
  const targetDescription = useStudioFilterTargetDescription(targetKind);
  const canUseSelectionScope = targetKind === "image" && selectionAvailable;
  const [applicationScope, setApplicationScope] = useState<StudioFilterApplicationScope>(
    () => canUseSelectionScope ? "inside" : "whole",
  );
  const [previewEnabled, setPreviewEnabled] = useState(true);
  // Held down, the canvas drops back to the untouched page so the artist can see what the filter is
  // actually costing. Separate from `previewEnabled` because it must never survive the pointer.
  const [comparingOriginal, setComparingOriginal] = useState(false);
  const [dialogOffset, setDialogOffset] = useState<StudioFilterDialogOffset>(
    () => studioFilterDialogOffset,
  );
  const dragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const galleryToggleRef = useRef<HTMLButtonElement>(null);
  const galleryPickPendingFocusRef = useRef(false);
  // Announced only after a gallery pick. The dialog's own title changes too, but a title is not a
  // live region, so nothing told a screen reader that the filter under the sliders is now different.
  const [galleryPickAnnouncement, setGalleryPickAnnouncement] = useState("");
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryQuery, setGalleryQuery] = useState("");
  const [galleryView, setGalleryView] = useState<StudioFilterGalleryView>("all");
  const [galleryFocusKind, setGalleryFocusKind] = useState<StudioFilterKind | null>(null);
  const [effectFavoriteState, setEffectFavoriteState] = useState(() =>
    rememberStudioEffectRecent(
      normalizeStudioEffectFavoriteState(),
      studioFilterEffectId(kind),
    ),
  );
  const effectFavoriteStateRef = useRef(effectFavoriteState);
  const effectPreferenceDirtyRef = useRef(false);
  const effectPreferenceRepositoryRef = useRef<StudioUiPreferencesRepository | null>(null);
  const effectPreferenceMountedRef = useRef(true);
  const [effectPreferenceAuthority, setEffectPreferenceAuthority] = useState<
    "loading" | "sqlite-opfs" | "memory-only"
  >("loading");
  const [installedCreatorPresets, setInstalledCreatorPresets] = useState<
    readonly StudioFilterLibraryPreset[]
  >([]);
  const [filterLibraryCursor, setFilterLibraryCursor] = useState<
    StudioFilterLibraryPage["nextCursor"]
  >(null);
  const [filterLibraryHasMore, setFilterLibraryHasMore] = useState(false);
  const [filterLibraryTotalCount, setFilterLibraryTotalCount] = useState(0);
  const [filterLibraryPageLoading, setFilterLibraryPageLoading] = useState(false);
  const filterLibraryProductRef = useRef<ProductFilterLibraryRepository | null>(null);
  const filterLibraryQueryGenerationRef = useRef(0);
  const [filterLibraryAuthority, setFilterLibraryAuthority] = useState<
    ProductFilterLibraryAuthority | "loading" | "error"
  >("loading");
  const installedPackPresets = isStudioFilterPackKind(activeKind)
    ? installedCreatorPresets.filter((preset) => preset.engine === activeKind)
    : [];
  const visibleGalleryItems = filterGalleryItems(
    galleryQuery,
    galleryView,
    effectFavoriteState,
  );
  /**
   * The one card that carries the grid's tab stop. Search re-filters on every keystroke, so the
   * remembered card disappears constantly — falling back to the active filter and then to the first
   * result keeps the grid tabbable instead of stranding it with no reachable entry at all.
   */
  const rovingGalleryKind =
    visibleGalleryItems.some((entry) => entry.kind === galleryFocusKind)
      ? galleryFocusKind
      : visibleGalleryItems.some((entry) => entry.kind === activeKind)
        ? activeKind
        : visibleGalleryItems[0]?.kind ?? null;
  const reportPreview = useEffectEvent(onPreview);
  // 미리보기가 켜져 있을 때 스크림에서 제외할 캔버스 영역(뷰포트 좌표). 측정 불가면 null → 통짜 스크림.
  const [previewCutout, setPreviewCutout] = useState<StudioFilterPreviewCutout | null>(null);
  const canvasScrub = useStudioFilterCanvasScrub({ cutout: previewCutout, draft, disabled: applying, onChange: setDraft, onClose });

  useEffect(() => {
    effectPreferenceMountedRef.current = true;
    return () => {
      effectPreferenceMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void acquireUiPreferences()
      .then(async (repository) => {
        effectPreferenceRepositoryRef.current = repository;
        const loaded = await repository.loadEffectFavorites();
        const hydrated = effectPreferenceDirtyRef.current
          ? effectFavoriteStateRef.current
          : rememberStudioEffectRecent(loaded, studioFilterEffectId(kind));
        if (!effectPreferenceDirtyRef.current && active) {
          effectFavoriteStateRef.current = hydrated;
          setEffectFavoriteState(hydrated);
        }
        await repository.saveEffectFavorites(hydrated);
        if (active) setEffectPreferenceAuthority("sqlite-opfs");
      })
      .catch(() => {
        if (active) setEffectPreferenceAuthority("memory-only");
      });
    return () => {
      active = false;
    };
  }, [acquireUiPreferences, kind]);

  useEffect(() => {
    let active = true;
    const generation = filterLibraryQueryGenerationRef.current + 1;
    filterLibraryQueryGenerationRef.current = generation;
    async function loadInstalledPresets(): Promise<void> {
      if (!isStudioFilterPackKind(activeKind)) {
        setInstalledCreatorPresets([]);
        setFilterLibraryCursor(null);
        setFilterLibraryHasMore(false);
        setFilterLibraryTotalCount(0);
        return;
      }
      setFilterLibraryAuthority("loading");
      try {
        const product = await acquireFilterLibrary();
        const page = await product.repository.query({
          cursor: null,
          engine: activeKind,
          limit: STUDIO_FILTER_LIBRARY_DIALOG_PAGE_SIZE,
        });
        if (!active || filterLibraryQueryGenerationRef.current !== generation) return;
        filterLibraryProductRef.current = product;
        setInstalledCreatorPresets(page.items);
        setFilterLibraryCursor(page.nextCursor);
        setFilterLibraryHasMore(page.hasMore);
        setFilterLibraryTotalCount(page.totalCount);
        setFilterLibraryAuthority(product.authority);
      } catch {
        if (!active || filterLibraryQueryGenerationRef.current !== generation) return;
        setInstalledCreatorPresets([]);
        setFilterLibraryCursor(null);
        setFilterLibraryHasMore(false);
        setFilterLibraryTotalCount(0);
        setFilterLibraryAuthority("error");
      }
    }
    void loadInstalledPresets();
    const unsubscribe = subscribeStudioFilterLibraryChanges(() => {
      void loadInstalledPresets();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [acquireFilterLibrary, activeKind]);

  async function loadMoreInstalledFilterPresets(): Promise<void> {
    if (
      filterLibraryPageLoading
      || !filterLibraryHasMore
      || filterLibraryCursor === null
      || !isStudioFilterPackKind(activeKind)
    ) return;
    const product = filterLibraryProductRef.current;
    if (!product) return;
    const generation = filterLibraryQueryGenerationRef.current;
    setFilterLibraryPageLoading(true);
    try {
      const page = await product.repository.query({
        cursor: filterLibraryCursor,
        engine: activeKind,
        limit: STUDIO_FILTER_LIBRARY_DIALOG_PAGE_SIZE,
      });
      if (filterLibraryQueryGenerationRef.current !== generation) return;
      setInstalledCreatorPresets((current) => {
        const ids = new Set(current.map((preset) => preset.id));
        return [...current, ...page.items.filter((preset) => !ids.has(preset.id))];
      });
      setFilterLibraryCursor(page.nextCursor);
      setFilterLibraryHasMore(page.hasMore);
      setFilterLibraryTotalCount(page.totalCount);
    } catch {
      if (filterLibraryQueryGenerationRef.current === generation) {
        setFilterLibraryAuthority("error");
      }
    } finally {
      if (filterLibraryQueryGenerationRef.current === generation) {
        setFilterLibraryPageLoading(false);
      }
    }
  }

  useStudioModalSheet({
    activeKey,
    dialogRef,
    onDismiss: onClose,
    resolveInitialFocus: (dialog) => dialog.querySelector<HTMLElement>("[data-autofocus='true']"),
    /**
     * 이 다이얼로그는 상단 메뉴에서 열리고, 메뉴 트리거는 단축키 경계 안에 있다. 기본 복귀 규칙대로
     * 트리거로 포커스를 돌려주면 이미 닫힌 메뉴가 키보드 소유권을 쥐고 적용 직후 ⌘Z가 통째로 막힌다.
     * 모달은 "연 자리"로 돌아가야 하고 여기서 그 자리는 작업 캔버스다.
     */
    resolveReturnFocus: () => {
      const root = rootRef.current;
      const ownerDocument = root?.ownerDocument ?? globalThis.document ?? null;
      if (!ownerDocument) return null;
      const launcher = ownerDocument.activeElement;
      const launcherSwallowsShortcuts =
        launcher !== null &&
        typeof (launcher as HTMLElement).closest === "function" &&
        (launcher as HTMLElement).closest(STUDIO_SHORTCUT_BOUNDARY_SELECTOR) !== null;
      if (!launcherSwallowsShortcuts) return null;
      return (root ?? ownerDocument).querySelector<HTMLElement>(
        "[data-studio-canvas-viewport]",
      );
    },
    rootRef,
  });

  useEffect(() => {
    if (!previewEnabled) {
      setPreviewCutout(null);
      return;
    }
    const root = rootRef.current;
    const ownerDocument = root?.ownerDocument ?? globalThis.document ?? null;
    const view = ownerDocument?.defaultView ?? null;
    const viewport = (root ?? ownerDocument)?.querySelector<HTMLElement>(
      "[data-studio-canvas-viewport]",
    );
    if (!view || !viewport) return;
    let frame: number | null = null;
    const measure = () => {
      frame = null;
      const next = cutoutFromRect(viewport.getBoundingClientRect());
      setPreviewCutout((current) => (sameCutout(current, next) ? current : next));
    };
    const schedule = () => {
      if (frame !== null) return;
      frame = view.requestAnimationFrame(measure);
    };
    measure();
    const observer =
      typeof view.ResizeObserver === "function" ? new view.ResizeObserver(schedule) : null;
    observer?.observe(viewport);
    view.addEventListener("resize", schedule);
    view.addEventListener("scroll", schedule, true);
    return () => {
      if (frame !== null) view.cancelAnimationFrame(frame);
      observer?.disconnect();
      view.removeEventListener("resize", schedule);
      view.removeEventListener("scroll", schedule, true);
    };
  }, [previewEnabled, rootRef]);

  useEffect(() => {
    let frameId: number | null = null;
    frameId = requestAnimationFrame(() => {
      reportPreview(
        previewEnabled && !comparingOriginal ? studioFilterDraftToPatch(draft) : null,
      );
    });
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [comparingOriginal, draft, previewEnabled]);

  useEffect(() => {
    if (!galleryPickPendingFocusRef.current) return;
    galleryPickPendingFocusRef.current = false;
    // Choosing a filter collapses the gallery, which unmounts the card that had focus. The browser
    // then drops focus to <body>: the next Tab restarts from the top of the page, and a screen
    // reader is left outside the dialog with no word that the filter changed. Hand focus to the
    // browse toggle, which sits right where the gallery was and is what the artist would reopen.
    galleryToggleRef.current?.focus({ preventScroll: true });
  }, [activeKind]);

  useEffect(() => {
    if (!comparingOriginal) return;
    const view = dialogRef.current?.ownerDocument.defaultView ?? null;
    if (!view) return;
    // The hold happens on a control inside a focus-trapped modal, where neither pointer capture nor
    // the button's own blur survives the press — the modal takes focus back and the hold ended on
    // the very next frame, so the canvas never actually reverted. Whatever ends the press instead
    // reaches the window: the release, a cancelled pointer, or focus leaving the tab mid-hold.
    const release = () => setComparingOriginal(false);
    const releaseOnKey = (event: KeyboardEvent) => {
      if (event.key === " " || event.key === "Enter") release();
    };
    view.addEventListener("pointerup", release);
    view.addEventListener("pointercancel", release);
    view.addEventListener("keyup", releaseOnKey);
    view.addEventListener("blur", release);
    return () => {
      view.removeEventListener("pointerup", release);
      view.removeEventListener("pointercancel", release);
      view.removeEventListener("keyup", releaseOnKey);
      view.removeEventListener("blur", release);
    };
  }, [comparingOriginal]);

  useEffect(() => {
    if (!canUseSelectionScope && applicationScope !== "whole") {
      setApplicationScope("whole");
    }
  }, [applicationScope, canUseSelectionScope]);

  useEffect(() => () => reportPreview(null), []);

  const updateEffectFavoriteState = (
    update: (current: StudioEffectFavoriteState) => StudioEffectFavoriteState,
  ): void => {
    const next = update(effectFavoriteStateRef.current);
    effectFavoriteStateRef.current = next;
    effectPreferenceDirtyRef.current = true;
    setEffectFavoriteState(next);
    const save = effectPreferenceRepositoryRef.current
      ? effectPreferenceRepositoryRef.current.saveEffectFavorites(next)
      : acquireUiPreferences().then((repository) => {
          effectPreferenceRepositoryRef.current = repository;
          return repository.saveEffectFavorites(next);
        });
    void save
      .then(() => {
        if (effectPreferenceMountedRef.current) setEffectPreferenceAuthority("sqlite-opfs");
      })
      .catch(() => {
        if (effectPreferenceMountedRef.current) setEffectPreferenceAuthority("memory-only");
      });
  };

  const title = nameOf(activeKind);
  const commitDialogOffset = (next: StudioFilterDialogOffset) => {
    const node = dialogRef.current;
    const view = node?.ownerDocument.defaultView ?? null;
    const clamped = node && view
      ? clampStudioFilterDialogOffset(next, readAppliedStudioFilterDialogOffset(node), node.getBoundingClientRect(), {
        width: view.innerWidth,
        height: view.innerHeight,
      })
      : next;
    studioFilterDialogOffset = clamped;
    setDialogOffset(clamped);
  };
  const startDialogDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || event.isPrimary === false || dragRef.current) return;
    // 닫기 버튼의 클릭 대상이 제목 영역으로 바뀌지 않도록 독립 컨트롤은 캡처하지 않는다.
    if (event.target instanceof Element
      && event.target.closest("button, a[href], input, select, textarea")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX - dialogOffset.x,
      y: event.clientY - dialogOffset.y,
    };
  };
  const moveDialogDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    commitDialogOffset({ x: event.clientX - drag.x, y: event.clientY - drag.y });
  };
  const endDialogDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };
  /** Arrow keys move the panel and Enter re-centres it, so the handle is not pointer-only. */
  const nudgeDialogWithKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      commitDialogOffset({ x: 0, y: 0 });
      return;
    }
    const step = event.shiftKey ? 48 : 12;
    const delta =
      event.key === "ArrowLeft"
        ? { x: -step, y: 0 }
        : event.key === "ArrowRight"
          ? { x: step, y: 0 }
          : event.key === "ArrowUp"
            ? { x: 0, y: -step }
            : event.key === "ArrowDown"
              ? { x: 0, y: step }
              : null;
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    commitDialogOffset({ x: dialogOffset.x + delta.x, y: dialogOffset.y + delta.y });
  };
  const reclampDialogOffset = useEffectEvent(() => {
    commitDialogOffset(studioFilterDialogOffset);
  });

  useEffect(() => {
    const node = dialogRef.current;
    const view = node?.ownerDocument.defaultView ?? null;
    if (!node || !view) return;
    // Opening the gallery roughly doubles the panel's height, and the window can be resized under a
    // parked panel. Either can push 적용 past an edge, so re-clamp rather than strand the button.
    const observer =
      typeof view.ResizeObserver === "function"
        ? new view.ResizeObserver(() => reclampDialogOffset())
        : null;
    observer?.observe(node);
    const onResize = () => reclampDialogOffset();
    view.addEventListener("resize", onResize);
    return () => {
      observer?.disconnect();
      view.removeEventListener("resize", onResize);
    };
  }, []);

  const resetDraft = () => { if (!applying) setDraft(defaultDraft(activeKind)); };
  const selectGalleryFilter = (nextKind: StudioFilterKind) => {
    if (applying) return;
    setActiveKind(nextKind);
    resetDraftHistory(createStudioFilterDraft(nextKind, image));
    updateEffectFavoriteState((current) =>
      rememberStudioEffectRecent(current, studioFilterEffectId(nextKind)),
    );
    setGalleryOpen(false);
    setGalleryFocusKind(nextKind);
    galleryPickPendingFocusRef.current = true;
    setGalleryPickAnnouncement(frozenStatus4Text("studio.frozenStatus4.filter.gallerySwitched", { label: nameOf(nextKind) }, "{label} 필터로 바꿨어요"));
  };
  /** Roving focus inside the category radiogroup — one tab stop, arrows to move between chips. */
  const moveGalleryViewWithKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    const jump = event.key === "Home" ? 0 : event.key === "End" ? -1 : null;
    if (step === 0 && jump === null) return;
    event.preventDefault();
    const views = STUDIO_FILTER_GALLERY_VIEWS;
    const current = views.indexOf(galleryView);
    const nextIndex = jump === null
      ? (current + step + views.length) % views.length
      : jump === 0 ? 0 : views.length - 1;
    const next = views[nextIndex];
    if (!next) return;
    setGalleryView(next);
    // The handler sits on each radio rather than the group, because a keydown on a container that
    // is not itself focusable is a listener nothing can ever reach by keyboard.
    event.currentTarget.parentElement
      ?.querySelector<HTMLElement>(`[data-studio-filter-gallery-view="${next}"]`)
      ?.focus({ preventScroll: false });
  };
  /**
   * Arrow movement inside the card grid, so the gallery costs one tab stop instead of one per card.
   * Left/Right wrap along reading order, matching the category radiogroup the artist just came from.
   * Up/Down clamp instead: the grid scrolls, and wrapping ArrowDown off the bottom row would
   * teleport the focus two dozen rows up rather than doing the harmless nothing a clamp does.
   */
  const moveGalleryCardWithKey = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    const lastIndex = visibleGalleryItems.length - 1;
    if (lastIndex < 0) return;
    const columns = STUDIO_FILTER_GALLERY_COLUMNS;
    let nextIndex: number;
    if (event.key === "ArrowRight") nextIndex = currentIndex === lastIndex ? 0 : currentIndex + 1;
    else if (event.key === "ArrowLeft") nextIndex = currentIndex === 0 ? lastIndex : currentIndex - 1;
    else if (event.key === "ArrowDown") nextIndex = Math.min(currentIndex + columns, lastIndex);
    else if (event.key === "ArrowUp") nextIndex = Math.max(currentIndex - columns, 0);
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = lastIndex;
    else return;
    const next = visibleGalleryItems[nextIndex];
    if (!next) return;
    event.preventDefault();
    setGalleryFocusKind(next.kind);
    const nextCard = event.currentTarget
      .closest("[data-studio-filter-gallery-grid]")
      ?.querySelector<HTMLButtonElement>(`[data-studio-filter-gallery-card="${next.kind}"]`);
    nextCard?.focus({ preventScroll: true });
    // jsdom has no scrollIntoView; the optional call keeps the unit tests on the real handler.
    nextCard?.scrollIntoView?.({ block: "nearest" });
  };

  const toggleGalleryFavorite = (nextKind: StudioFilterKind) => {
    updateEffectFavoriteState((current) =>
      toggleStudioEffectFavorite(current, studioFilterEffectId(nextKind)),
    );
  };
  const lockMessage = mutationLockReason ?? frozenStatus4Text("studio.frozenStatus4.filter.locked", "선택한 이미지 또는 문서가 잠겨 있어 적용할 수 없어요. 잠금을 해제하면 현재 미리보기 값을 적용할 수 있어요.");
  const descriptionId = "studio-filter-dialog-description";
  const compositeNoticeId = "studio-filter-composite-notice";
  const lockMessageId = "studio-filter-lock-message";
  const applicationErrorId = "studio-filter-application-error";
  const describedBy = [
    descriptionId,
    targetKind === "page-composite" ? compositeNoticeId : null,
    mutationLocked ? lockMessageId : null,
    applicationError ? applicationErrorId : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center p-2 sm:p-4">
      {/*
        스크림은 페인트만 밴드로 쪼갠다 — 클릭 캐처는 여전히 화면 전체를 덮는 이 버튼 하나이므로
        캔버스 구멍을 클릭해도 예전과 똑같이 다이얼로그가 닫히고, 뒤 캔버스로 입력이 새지 않는다.
      */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        data-studio-modal-backdrop="true"
        data-studio-filter-preview-cutout={previewCutout ? "true" : undefined}
        {...canvasScrub.handlers}
        className="absolute inset-0 cursor-default"
      >
        {previewCutout ? (
          <>
            {studioFilterScrimBands(previewCutout).map((band) => (
              <span key={band.key} className={STUDIO_FILTER_SCRIM_PAINT} style={band.style} />
            ))}
            <span
              className={cn("absolute rounded-sm ring-1 ring-accent/45", canvasScrub.target && "cursor-ew-resize touch-none")}
              style={{
                top: previewCutout.top,
                left: previewCutout.left,
                width: previewCutout.width,
                height: previewCutout.height,
              }}
            />
            <StudioFilterCanvasScrubHint cutout={previewCutout} draft={draft} target={canvasScrub.target} readout={canvasScrub.readout} />
          </>
        ) : (
          <span className={cn(STUDIO_FILTER_SCRIM_PAINT, "inset-0")} />
        )}
      </button>
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="studio-filter-dialog-title"
        aria-describedby={describedBy}
        aria-busy={applying || undefined}
        data-studio-shortcut-boundary="true"
        data-studio-ui-preferences-authority={effectPreferenceAuthority}
        tabIndex={-1}
        className="relative flex max-h-[min(86dvh,42rem)] w-[min(34rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-2xl border border-line-strong bg-panel text-fg shadow-2xl"
        // `translate`, not `transform`: the shared modal entrance animation is `both`-filled, so it
        // holds `transform: translate3d(0,0,0)` for the life of the dialog and would silently win.
        style={
          dialogOffset.x === 0 && dialogOffset.y === 0
            ? undefined
            : { translate: `${dialogOffset.x}px ${dialogOffset.y}px` }
        }
      >
        <header
          onPointerDown={startDialogDrag}
          onPointerMove={moveDialogDrag}
          onPointerUp={endDialogDrag}
          onPointerCancel={endDialogDrag}
          onLostPointerCapture={endDialogDrag}
          className="flex shrink-0 touch-none select-none items-center gap-3 border-b border-line px-4 py-3"
        >
          <span
            role="button"
            tabIndex={0}
            aria-label={bt("필터 창 옮기기: 끌어서 이동, 방향키로 조금씩 이동, Enter로 가운데 정렬", "Move the filter window: drag, use the arrow keys for small steps, or press Enter to center it")}
            onKeyDown={nudgeDialogWithKey}
            className={cn(
              "grid size-11 shrink-0 cursor-grab place-items-center rounded-xl border border-accent/35 bg-accent-soft text-accent active:cursor-grabbing sm:size-9 pointer-coarse:size-11",
              STUDIO_FOCUS_RING,
            )}
          >
            <SlidersHorizontal size={17} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="studio-filter-dialog-title" className="truncate text-sm font-bold tracking-tight text-fg">
              {title}
            </h2>
            <p id={descriptionId} className="mt-0.5 text-xs leading-relaxed text-fg-3">
              {targetDescription}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={say("{name} 닫기", "Close {name}", { name: title })}
            className={cn(
              "grid size-11 shrink-0 place-items-center rounded-xl text-fg-3 hover:bg-raised hover:text-fg sm:size-10 pointer-coarse:size-11",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
            )}
          >
            <X size={17} aria-hidden />
          </button>
        </header>

        <div data-studio-filter-scroll-region="true" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-width:thin]">
          <div className="space-y-4">
            {effectPreferenceAuthority === "memory-only" ? (
              <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-xs text-fg-2">
                {bt("이 기기에 저장하지 못해 즐겨찾기와 최근 필터는 이번 탭에서만 유지돼요.", "Favorites and recent filters can't be saved on this device, so they last only in this tab.")}
              </p>
            ) : null}
            {/*
              A live region by attribute rather than role="status": the memory-only preferences
              warning below already owns that role, and a second one made "the dialog's status"
              ambiguous to anything querying by role. aria-live + aria-atomic is what role="status"
              resolves to anyway, so screen-reader behaviour is unchanged.
            */}
            <p aria-live="polite" aria-atomic="true" className="sr-only">
              {galleryPickAnnouncement}
            </p>
            <section
              aria-label={bt("필터 갤러리", "Filter list")}
              className="min-w-0 overflow-hidden rounded-xl border border-line bg-card/45"
            >
              <button
                ref={galleryToggleRef}
                type="button"
                aria-expanded={galleryOpen}
                aria-controls="studio-filter-gallery-content"
                onClick={() => setGalleryOpen((open) => !open)}
                className={cn(
                  "flex min-h-11 w-full min-w-0 items-center gap-2 px-3 text-left text-xs font-semibold text-fg hover:bg-raised",
                  STUDIO_EASE,
                  STUDIO_FOCUS_RING,
                )}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                  <SlidersHorizontal size={15} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{bt("다른 필터 둘러보기", "Browse other filters")}</span>
                  <span className="block truncate text-xs font-normal text-fg-3">
                    {say("{count}개 필터 · 용도별 분류, 검색, 즐겨찾기", "{count} filters · categories, search, favorites", { count: STUDIO_FILTER_DIALOG_CATALOG.length })}
                  </span>
                </span>
                <ChevronDown
                  size={17}
                  aria-hidden
                  className={cn(
                    "shrink-0 transition-transform duration-150",
                    galleryOpen && "rotate-180",
                  )}
                />
              </button>

              {galleryOpen ? (
                <div
                  id="studio-filter-gallery-content"
                  className="min-w-0 space-y-2.5 border-t border-line p-2.5"
                >
                  <label className="relative block min-w-0">
                    <span className="sr-only">{bt("필터 검색", "Search filters")}</span>
                    <Search
                      size={15}
                      aria-hidden
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3"
                    />
                    <input
                      type="search"
                      value={galleryQuery}
                      onChange={(event) => setGalleryQuery(event.target.value)}
                      placeholder={bt("이름·효과로 검색 (예: 빛줄기, 선화 정리)", "Search names or effects: god rays, line art…")}
                      autoComplete="off"
                      className={cn(
                        "min-h-11 w-full min-w-0 rounded-xl border border-line bg-panel pl-9 pr-3 text-xs text-fg outline-none placeholder:text-fg-3 hover:border-line-strong focus:border-accent",
                        STUDIO_EASE,
                        STUDIO_FOCUS_RING,
                      )}
                    />
                  </label>

                  <p className="text-xs leading-relaxed text-fg-3">
                    {bt("카드 이미지는 효과 예시예요. 실제 결과는 선택 후 작업 이미지의 미리보기에서 확인하세요.", "Cards show an example. Choose a filter to preview it on your art.")}
                  </p>

                  {/*
                    A radiogroup, not independent toggle buttons: exactly one category is ever active, and
                    aria-pressed on each described nine independent on/off switches. Radio semantics
                    also make the whole strip one tab stop with arrow keys inside it, instead of nine
                    stops the artist tabs through on the way to the filters.
                  */}
                  <div
                    role="radiogroup"
                    aria-label={bt("필터 분류", "Filter categories")}
                    className="flex min-w-0 gap-1 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:thin]"
                  >
                    {STUDIO_FILTER_GALLERY_VIEWS.map((view) => (
                      <button
                        key={view}
                        type="button"
                        role="radio"
                        aria-checked={galleryView === view}
                        tabIndex={galleryView === view ? 0 : -1}
                        data-studio-filter-gallery-view={view}
                        onKeyDown={moveGalleryViewWithKey}
                        onClick={() => setGalleryView(view)}
                        className={cn(
                          "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border px-3 text-xs font-semibold",
                          galleryView === view
                            ? "border-accent/55 bg-accent-soft text-accent"
                            : "border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-raised",
                          STUDIO_EASE,
                          STUDIO_FOCUS_RING,
                        )}
                      >
                        {view === "favorites" ? <Star size={12} aria-hidden /> : null}
                        {view === "recent" ? <Clock3 size={12} aria-hidden /> : null}
                        {view === "all" ? bt("전체", "All") : view === "favorites" ? bt("즐겨찾기", "Favorites") : view === "recent" ? bt("최근", "Recent") : studioFilterGroupDisplayLabel(view)}
                      </button>
                    ))}
                  </div>

                  <p className="text-xs text-fg-3" aria-live="polite">
                    {say("{count}개 필터", "Filters: {count}", { count: visibleGalleryItems.length })}
                  </p>

                  {visibleGalleryItems.length > 0 ? (
                    <>
                    {/*
                      A group, not a listbox: an option may not own focusable descendants and every
                      card owns its 즐겨찾기 toggle, so listbox semantics would either strand the star
                      or produce an invalid tree. Roving tabindex gives the same one-stop behaviour.
                    */}
                    <p id="studio-filter-gallery-keys" className="sr-only">
                      {bt("방향키로 필터 카드를 옮기고, Tab으로 즐겨찾기 버튼에 가요.", "Use the arrow keys to move between filters, and Tab to reach the favorite button.")}
                    </p>
                    <div
                      data-studio-filter-gallery-grid="true"
                      role="group"
                      aria-label={bt("필터 카드", "Filters")}
                      aria-describedby="studio-filter-gallery-keys"
                      className="grid max-h-[min(44dvh,24rem)] min-w-0 grid-cols-2 gap-2 overflow-y-auto overscroll-contain pr-0.5 [scrollbar-width:thin]"
                    >
                      {visibleGalleryItems.map((entry, entryIndex) => {
                        const selected = entry.kind === activeKind;
                        const favorite = isStudioEffectFavorite(
                          effectFavoriteState,
                          studioFilterEffectId(entry.kind),
                        );
                        const entryTitle = nameOf(entry.kind);
                        return (
                          <div
                            key={entry.kind}
                            className={cn(
                              "relative min-w-0 overflow-hidden rounded-xl border bg-panel",
                              selected
                                ? "border-accent ring-1 ring-accent/35"
                                : "border-line hover:border-line-strong",
                              STUDIO_EASE,
                            )}
                          >
                            <button
                              type="button"
                              aria-pressed={selected}
                              aria-label={say("{name} 필터 선택", "Choose {name}", { name: entryTitle })}
                              data-studio-filter-gallery-card={entry.kind}
                              tabIndex={entry.kind === rovingGalleryKind ? 0 : -1}
                              onFocus={() => setGalleryFocusKind(entry.kind)}
                              onKeyDown={(event) => moveGalleryCardWithKey(event, entryIndex)}
                              onClick={() => selectGalleryFilter(entry.kind)}
                              className={cn(
                                "block min-h-24 w-full min-w-0 p-1.5 text-left",
                                STUDIO_FOCUS_RING,
                              )}
                            >
                              <span
                                aria-hidden
                                className="relative block h-12 w-full overflow-hidden rounded-lg border border-on-scrim/10"
                                style={studioFilterDialogPreviewStyle(entry)}
                              >
                                <span className="absolute inset-x-0 bottom-0 truncate bg-scrim/50 px-1.5 py-0.5 text-xs font-semibold text-on-scrim">
                                  {studioFilterGroupDisplayLabel(entry.group)}
                                </span>
                              </span>
                              <span className="mt-1.5 block truncate pr-8 text-xs font-bold text-fg">
                                {entryTitle}
                              </span>
                              <span className="mt-0.5 block overflow-hidden text-xs leading-tight text-fg-3 [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2]">
                                {studioFilterDescription(bt, entry.kind, entry.description)}
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-pressed={favorite}
                              // The name stays put and aria-pressed carries the state. Swapping the
                              // name too announced "즐겨찾기 해제, pressed" — the undo action
                              // described as already done.
                              aria-label={say("{name} 즐겨찾기", "Favorite {name}", { name: entryTitle })}
                              // One Tab from the card you are on; every other star is reached by
                              // arrowing to its card first. No arrow handler here on purpose —
                              // arrowing off a star would have to guess between the next card's star
                              // and its select button, and buys nothing over that single Tab.
                              tabIndex={entry.kind === rovingGalleryKind ? 0 : -1}
                              onClick={() => toggleGalleryFavorite(entry.kind)}
                              className={cn(
                                "absolute right-1 top-1 grid size-11 place-items-center rounded-lg border border-on-scrim/20 bg-scrim/55 text-on-scrim shadow-sm hover:bg-scrim/75",
                                favorite && "text-[oklch(0.83_0.16_80)]",
                                STUDIO_EASE,
                                STUDIO_FOCUS_RING,
                              )}
                            >
                              <Star size={15} fill={favorite ? "currentColor" : "none"} aria-hidden />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    </>
                  ) : (
                    <div
                      role="status"
                      className="grid min-h-24 place-items-center rounded-xl border border-dashed border-line px-3 text-center text-xs text-fg-3"
                    >
                      {frozenStatus4Text("studio.frozenStatus4.filter.emptyNoFilters", "검색 또는 분류에 맞는 필터가 없어요.")}
                    </div>
                  )}
                </div>
              ) : null}
            </section>

            {targetKind === "page-composite" ? (
              <p
                id={compositeNoticeId}
                role="note"
                className="rounded-lg border border-accent/25 bg-accent-soft/55 px-3 py-2 text-xs leading-relaxed text-fg-2"
              >
                <strong className="font-semibold text-fg">{bt("원본은 그대로 유지돼요.", "Your original stays as it is.")}</strong>{" "}
                {bt("적용 후 실행 취소 한 번으로 새 합성 레이어만 제거할 수 있어요.", "After you apply it, one undo removes only the new composite layer.")}
              </p>
            ) : null}

            {isStudioFilterPackDraft(draft) ? (
              <>
                <p
                  role={filterLibraryAuthority === "error" ? "alert" : "status"}
                  data-studio-filter-library-authority={filterLibraryAuthority}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-xs font-semibold",
                    filterLibraryAuthority === "error"
                      ? "border-bad/30 bg-bad/10 text-bad"
                      : "border-line bg-card/70 text-fg-3",
                  )}
                >
                  {filterLibraryAuthority === "sqlite"
                    ? frozenStatus4Text("studio.frozenStatus4.filter.catalogSql", { count: filterLibraryTotalCount }, "설치한 프리셋 {count}개 · 이 기기에 저장됨")
                    : filterLibraryAuthority === "memory-session"
                      ? frozenStatus4Text("studio.frozenStatus4.filter.catalogMemory", { count: filterLibraryTotalCount }, "설치한 프리셋 {count}개 · 저장되지 않음 · 브라우저를 닫으면 사라져요")
                      : filterLibraryAuthority === "error"
                        ? frozenStatus4Text("studio.frozenStatus4.filter.catalogReadFailed", "설치한 프리셋을 불러오지 못했어요. 필터는 그대로 쓸 수 있어요.")
                        : frozenStatus4Text("studio.frozenStatus4.filter.catalogConnecting", "설치한 프리셋을 확인하는 중…")}
                </p>
                {installedPackPresets.length > 0 ? (
                  <section
                    aria-label={bt("설치한 Creator Pack 필터 프리셋", "Installed Creator Pack presets")}
                    className="rounded-lg border border-accent/25 bg-accent-soft/35 p-2.5"
                  >
                    <p className="text-xs font-bold text-fg">
                      {filterLibraryAuthority === "memory-session"
                        ? bt("현재 세션 Creator Pack 필터 프리셋", "Creator Pack presets for this session")
                        : bt("설치한 Creator Pack 필터 프리셋", "Installed Creator Pack presets")}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                      {filterLibraryAuthority === "memory-session"
                        ? bt("현재 세션에만 유지돼요. 고르면 미리보기에 바로 보여요. 원본은 바뀌지 않아요.", "Kept for this session only. Pick one to preview it right away. Your original doesn't change.")
                        : bt("고르면 이 창의 값이 바뀌고 미리보기에 바로 보여요. 원본은 바뀌지 않아요.", "Pick one to use its settings here and preview them right away. Your original doesn't change.")}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {installedPackPresets.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setDraft({
                            kind: preset.engine,
                            values: { ...preset.values },
                          })}
                          className={cn(
                            "min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:border-accent/45 hover:bg-raised",
                            STUDIO_EASE,
                            STUDIO_FOCUS_RING,
                          )}
                        >
                          {preset.name}
                        </button>
                      ))}
                    </div>
                    {filterLibraryHasMore ? (
                      <button
                        type="button"
                        disabled={filterLibraryPageLoading}
                        onClick={() => void loadMoreInstalledFilterPresets()}
                        className={cn(
                          "mt-2 min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:border-accent/45 hover:bg-raised disabled:cursor-wait disabled:opacity-60",
                          STUDIO_EASE,
                          STUDIO_FOCUS_RING,
                        )}
                      >
                        {filterLibraryPageLoading
                          ? frozenStatus4Text("studio.frozenStatus4.filter.busyLoadingPresets", "프리셋 불러오는 중…")
                          : say("더 불러오기 ({shown}/{total})", "Load more ({shown}/{total})", { shown: installedCreatorPresets.length, total: filterLibraryTotalCount })}
                      </button>
                    ) : null}
                  </section>
                ) : null}
                {isStudioFilterUnionWaveKind(draft.kind) ? (
                  <p
                    role="note"
                    className="rounded-lg border border-line bg-card/70 px-3 py-2 text-xs leading-relaxed text-fg-3"
                  >
                    {bt("가장자리는 반복 없이 고정해 빈 틈을 막고, 투명도는 원본 그대로 보존해요. 같은 무늬 번호에서는 언제나 같은 결과를 만들어요.", "Edges are held in place so no gaps appear, and transparency stays as in the original. The same pattern number always gives the same result.")}
                  </p>
                ) : null}
                <FilterPackControls
                  draft={draft}
                  onChange={(values) => setDraft({ ...draft, values })}
                />
              </>
            ) : null}

            {draft.kind === "gaussian-blur" ? (
              <NumberControl label="반지름" min={1} max={40} value={draft.radius} suffix="px" autofocus onChange={(radius) => setDraft({ ...draft, radius })} />
            ) : null}

            {draft.kind === "motion-blur" ? (
              <>
                <NumberControl label="거리" min={1} max={40} value={draft.distance} suffix="px" autofocus onChange={(distance) => setDraft({ ...draft, distance })} />
                <NumberControl label="각도" min={-180} max={180} value={draft.angle} suffix="°" onChange={(angle) => setDraft({ ...draft, angle })} />
              </>
            ) : null}

            {draft.kind === "hue-saturation-brightness" ? (
              <>
                <NumberControl label="색조" min={-180} max={180} value={draft.hue} suffix="°" autofocus onChange={(hue) => setDraft({ ...draft, hue })} />
                <NumberControl label="채도" min={-100} max={100} value={draft.saturation} suffix="%" onChange={(saturation) => setDraft({ ...draft, saturation })} />
                <NumberControl label="밝기/명도" min={-80} max={80} value={draft.brightness} suffix="%" onChange={(brightness) => setDraft({ ...draft, brightness })} />
              </>
            ) : null}

            {draft.kind === "brightness-contrast" ? (
              <>
                <NumberControl label="명도" min={-80} max={80} value={draft.brightness} suffix="%" autofocus onChange={(brightness) => setDraft({ ...draft, brightness })} />
                <NumberControl label="대비" min={-80} max={80} value={draft.contrast} suffix="%" onChange={(contrast) => setDraft({ ...draft, contrast })} />
              </>
            ) : null}

            {draft.kind === "color-curves" ? (
              <StudioCurvePanel
                histogramSource={histogramSource}
                points={draft.curve}
                channels={draft.curveCh}
                onChange={(curve: CurvePoint[]) => setDraft({ ...draft, curve })}
                onChannelsChange={(curveCh: CurveRgbChannels) => setDraft({ ...draft, curveCh })}
                onReset={resetDraft}
              />
            ) : null}
          </div>

          <StudioFilterCompareAndQuickBar
            activeKind={activeKind} draft={draft} draftHistory={draftHistory}
            imageSrc={imageSrc} applying={applying} previewEnabled={previewEnabled}
            comparingOriginal={comparingOriginal} onResetDraft={resetDraft}
            onStartCompareOriginal={() => setComparingOriginal(true)}
            onPreviewEnabledChange={setPreviewEnabled} onSelectQuickFilter={selectGalleryFilter}
            onExtractedVectorPath={onExtractedVectorPath}
          />
          {/* 낮은 가로 화면에서도 실행 버튼을 밀어내지 않도록 선택 범위와 안내는 본문에서 스크롤한다. */}
          {canUseSelectionScope ? (
            <fieldset
              disabled={mutationLocked || applying}
              className="mb-3 mt-4 min-w-0 space-y-1.5"
              aria-describedby="studio-filter-selection-scope-note"
            >
              <legend className="text-xs font-bold text-fg-2">{bt("적용 범위", "Apply to")}</legend>
              <div className="grid min-w-0 grid-cols-3 gap-1.5">
                {([
                  ["whole", bt("전체 이미지", "Whole image")],
                  ["inside", bt("선택 안", "Selection")],
                  ["outside", bt("선택 밖", "Outside")],
                ] as const).map(([scope, label]) => (
                  <label
                    key={scope}
                    className={cn(
                      studioSegmentChipClass(applicationScope === scope),
                      "min-h-11 min-w-0 cursor-pointer justify-center px-2 text-center disabled:pointer-events-none",
                      (mutationLocked || applying) && "cursor-not-allowed opacity-45",
                    )}
                  >
                    <input
                      type="radio"
                      name="studio-filter-application-scope"
                      value={scope}
                      checked={applicationScope === scope}
                      disabled={mutationLocked || applying}
                      onChange={() => setApplicationScope(scope)}
                      className="sr-only"
                    />
                    <span className="truncate">{label}</span>
                  </label>
                ))}
              </div>
              <p
                id="studio-filter-selection-scope-note"
                className="text-xs leading-relaxed text-fg-3"
              >
                {say("현재 선택{inverted}{feather}을 마스크로 저장해요. 미리보기는 필터 값 확인을 위해 전체 이미지로 보이며, 적용 뒤에는 필터 마스크에 계속 칠할 수 있어요.", "Selection{inverted}{feather} is saved as a mask. The preview shows the whole image so you can judge the settings. After you apply it, you can keep painting on the filter mask.", {
                  inverted: selectionInverted ? bt("(반전)", " (inverted)") : "",
                  feather: selectionFeatherPx > 0 ? say(" · 페더 {px}px", " · feather {px} px", { px: selectionFeatherPx }) : "",
                })}
              </p>
            </fieldset>
          ) : null}
          {mutationLocked ? (
            <p
              id={lockMessageId}
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="mb-2 rounded-xl border border-warn/35 bg-warn/10 px-3 py-2 text-xs font-semibold leading-relaxed text-warn"
            >
              {lockMessage}
            </p>
          ) : null}
          {applicationError ? (
            <p
              id={applicationErrorId}
              role="alert"
              className="mb-2 break-words rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-xs leading-relaxed text-bad"
            >
              {applicationError}
            </p>
          ) : null}
        </div>

        <footer data-own-control-size="true" className="shrink-0 border-t border-line bg-card/35 px-4 py-3">
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className={buttonClass({
                variant: "ghost",
                className: "min-h-11 pointer-coarse:min-h-11",
              })}
            >
              {bt("취소", "Cancel")}
            </button>
            <button
              type="button"
              disabled={mutationLocked || applying}
              aria-busy={applying || undefined}
              aria-describedby={mutationLocked ? lockMessageId : undefined}
              onClick={() => {
                if (mutationLocked || applying) return;
                onApply(
                  studioFilterDraftToPatch(draft),
                  cloneStudioFilterDraft(draft),
                  applicationScope,
                );
              }}
              className={buttonClass({
                variant: "solid",
                className: "min-h-11 pointer-coarse:min-h-11",
              })}
            >
              {applying
                ? frozenStatus4Text("studio.frozenStatus4.filter.busyApplying", "적용 중…")
                : applicationScope === "inside"
                  ? bt("선택 안에 적용", "Apply to selection")
                  : applicationScope === "outside"
                    ? bt("선택 밖에 적용", "Apply outside selection")
                    : bt("적용", "Apply")}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
