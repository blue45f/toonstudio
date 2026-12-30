import {
  AlertTriangle,
  ChevronDown,
  Download,
  Loader2,
  PackageOpen,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent, type ReactNode } from "react";

import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

import "../studio-bg3d-panel-status-i18n";
import { Studio3dLocalLimitNotice } from "../components/Studio3dLocalLimitNotice";

import {
  StudioBg3dAssetAiUseFields,
  type StudioBg3dAssetAiGeneratedChoice,
  type StudioBg3dAssetAiTrainingChoice,
} from "./StudioBg3dAssetAiUseFields";
import { StudioBg3dAssetCardRightsActions, type StudioBg3dAssetCardPanel } from "./StudioBg3dAssetCardRightsActions";
import { StudioBg3dAssetNameMatchHint } from "./StudioBg3dAssetNameMatchHint";
import { StudioBg3dLibraryAccountNotice } from "./StudioBg3dLibraryAccountNotice";
import { StudioBg3dAssetRightsFilterBar } from "./StudioBg3dAssetRightsFilterBar";
import { StudioBg3dAssetCardSummary } from "./StudioBg3dAssetRightsInfo";
import { StudioBg3dSkpImportPanel } from "./StudioBg3dSkpImportPanel";
import type { StudioBg3dGlbImportMode } from "./studio-bg3d-prop-import-layout";
import { listStudioBg3dAssetPlacementRecipes } from "./studio-bg3d-asset-placement-catalog";
import { getStudioBg3dBundledProvenance } from "./studio-bg3d-asset-rights-catalog";
import {
  STUDIO_BG3D_ASSET_RIGHTS_EMPTY_RESULT_HINT,
  describeStudioBg3dImportAiHeader,
} from "./studio-bg3d-asset-rights-copy";
import {
  buildStudioBg3dAssetRightsView,
  buildStudioBg3dAssetRightsViews,
  countStudioBg3dAssetRightsValues,
  filterStudioBg3dAssetRightsEntries,
  hasActiveStudioBg3dAssetRightsFilter,
} from "./studio-bg3d-asset-rights-view";
import { getStudioBg3dEnvironmentAsset, getStudioBg3dBundledAssetKind } from "./studio-bg3d-environment-catalog";
import { useStudioBg3dLocationChange, type StudioBg3dLocationChange } from "./useStudioBg3dLocationChange";
import { describeStudioBg3dEnvironmentUse, orderStudioBg3dEnvironmentCards } from "./studio-bg3d-environment-display";
import { STUDIO_BG3D_SKP_WAREHOUSE_NOTICE } from "./studio-bg3d-skp-import-copy";

import type { Bg3dModelImportItem, Bg3dModelLibraryEntry } from "./bg3d-model-library";
import type { StudioBg3dAssetAiGenerated, StudioBg3dAssetAiTraining } from "./studio-bg3d-asset-metadata";
import type { StudioBg3dAssetPlacementRecipeId } from "./studio-bg3d-asset-placement-catalog";
import type { StudioBg3dAssetRightsFilterKey } from "./studio-bg3d-asset-rights-copy";
import type { StudioBg3dAssetRightsFilter, StudioBg3dAssetRightsView } from "./studio-bg3d-asset-rights-view";
import type { StudioBg3dAssetRightsLoadState } from "./useStudioBg3dAssetRights";

const ASSET_BATCH_SIZE = 12;
const MODEL_RESULTS_ID = "bg3d-model-library-results";
const MODEL_FILE_ACCEPT =
  ".glb,.gltf,.obj,.fbx,.dae,.stl,.ply,.3ds,.skp,.mtl,.bin,.png,.jpg,.jpeg,.webp,model/gltf-binary,model/gltf+json,model/obj,model/stl";

const CONTROL_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

type AssetFilter = "all" | "usable" | "review";
type AssetClassification = "character" | "creature" | "prop";
type AssetClassificationFilter = "all" | AssetClassification | "environment";
type ImportRights = NonNullable<Bg3dModelImportItem["rights"]>;
type ImportRightsStatus = NonNullable<ImportRights["status"]>;
/** 라이브러리 레코드가 모르는 AI 표기는 같은 객체에 실려 가져오기 단계가 메타데이터 저장소에 따로 기록한다. */
export type StudioBg3dImportRightsWithAiUse = ImportRights & {
  readonly aiGenerated?: StudioBg3dAssetAiGenerated;
  readonly aiTraining?: StudioBg3dAssetAiTraining;
};
type OpenCard = { readonly id: string; readonly panel: StudioBg3dAssetCardPanel };
type DownloadFeedback = {
  readonly modelId: string;
  readonly tone: "error" | "notice" | "success";
  readonly message: string;
};

const ASSET_FILTERS: ReadonlyArray<{ id: AssetFilter; label: string }> = [
  { id: "all", label: "전체" },
  { id: "usable", label: "사용 가능" },
  { id: "review", label: "확인 필요" },
];

const ASSET_CLASSIFICATION_FILTERS: ReadonlyArray<{ id: AssetClassificationFilter; label: string }> = [
  { id: "all", label: "전체" },
  { id: "character", label: "캐릭터" },
  { id: "creature", label: "크리처" },
  { id: "prop", label: "소품" },
  { id: "environment", label: "환경" },
];

const RIGHTS_PRESETS: ReadonlyArray<{ id: ImportRightsStatus; label: string; description: string }> = [
  { id: "owned", label: "직접 제작", description: "내가 만든 모델" },
  { id: "licensed", label: "구매·허가", description: "ACON·웨어하우스 등" },
  { id: "public-domain", label: "공개 이용", description: "퍼블릭 도메인" },
  { id: "unknown", label: "확인 전", description: "상업 이용 보류" },
];

type StudioBg3dAssetLibraryPanelProps = {
  renderLocalImport?: (rights: StudioBg3dImportRightsWithAiUse, ready: boolean, onImported: () => void) => ReactNode;
  entries: readonly Bg3dModelLibraryEntry[];
  classificationByModelId?: ReadonlyMap<string, AssetClassification>;
  libraryStatus: "idle" | "loading" | "ready" | "degraded" | "error";
  deletingModelId: string | null;
  isUploading: boolean;
  importProgress: { readonly completedModels: number; readonly totalModels: number } | null;
  isRestoringScene: boolean;
  deviceProfileLabel: "모바일" | "데스크톱";
  onFileChange: (event: ChangeEvent<HTMLInputElement>, rights: StudioBg3dImportRightsWithAiUse, mode?: StudioBg3dGlbImportMode) => void;
  onCancelImport: () => void;
  locationChange?: StudioBg3dLocationChange;
  onAdd: (id: string) => void;
  onDelete: (id: string) => void;
  /** 카드의 권리 보기. 없으면 목록 항목만으로 계산해 권리를 모두 미확인으로 보인다. */
  rightsViews?: ReadonlyMap<string, StudioBg3dAssetRightsView>;
  rightsLoadState?: StudioBg3dAssetRightsLoadState;
  /** 카드에서 배치 방식을 골라 한 번에 배치한다. 없으면 배치 방식 버튼을 내놓지 않는다. */
  onPlaceWithRecipe?: (modelId: string, recipe: StudioBg3dAssetPlacementRecipeId) => void | Promise<unknown>;
};

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export function StudioBg3dAssetLibraryPanel({
  renderLocalImport, entries, classificationByModelId, libraryStatus,
  deletingModelId, isUploading, importProgress, isRestoringScene, deviceProfileLabel,
  onFileChange, onCancelImport, locationChange, onAdd, onDelete, rightsViews,
  rightsLoadState = "ready", onPlaceWithRecipe,
}: StudioBg3dAssetLibraryPanelProps) {
  const t = useT();
  const bt = useBilingual("StudioBg3dEnvironmentUse");
  const change = useStudioBg3dLocationChange(locationChange, isUploading || isRestoringScene || !!deletingModelId);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AssetFilter>("all");
  const [classificationFilter, setClassificationFilter] = useState<AssetClassificationFilter>("all");
  const [visibleCount, setVisibleCount] = useState(ASSET_BATCH_SIZE);
  const [rightsStatus, setRightsStatus] = useState<ImportRightsStatus>("unknown");
  const [commercialUse, setCommercialUse] = useState(false);
  const [attributionRequired, setAttributionRequired] = useState(false);
  const [licenseName, setLicenseName] = useState("");
  const [attribution, setAttribution] = useState("");
  const [aiGenerated, setAiGenerated] = useState<StudioBg3dAssetAiGeneratedChoice>("unknown");
  const [aiTraining, setAiTraining] = useState<StudioBg3dAssetAiTrainingChoice>("unknown");
  const [rightsFilter, setRightsFilter] = useState<StudioBg3dAssetRightsFilter>({});
  const [openCard, setOpenCard] = useState<OpenCard | null>(null);
  const [exportingModelId, setExportingModelId] = useState<string | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<DownloadFeedback | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const glbInput = useRef<HTMLInputElement>(null);
  const glbMode = useRef<StudioBg3dGlbImportMode>("library");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastCardToggleRef = useRef<HTMLButtonElement | null>(null);
  const downloadOperationRef = useRef<{ readonly controller: AbortController; readonly modelId: string; readonly revision: number } | null>(null);
  const downloadRevisionRef = useRef(0);

  useEffect(() => () => {
    downloadRevisionRef.current += 1;
    downloadOperationRef.current?.controller.abort("asset-panel-unmounted");
    downloadOperationRef.current = null;
  }, []);

  const downloadCanonicalGlb = async (entry: Bg3dModelLibraryEntry): Promise<void> => {
    const activeOperation = downloadOperationRef.current;
    if (activeOperation) {
      if (activeOperation.modelId === entry.id) activeOperation.controller.abort("user-cancelled");
      return;
    }
    if (entry.source === "sample" || entry.status !== "verified" || !entry.canUse || !entry.contentHash || entry.byteSize === null) return;

    const controller = new AbortController();
    const revision = downloadRevisionRef.current + 1;
    downloadRevisionRef.current = revision;
    downloadOperationRef.current = { controller, modelId: entry.id, revision };
    setExportingModelId(entry.id);
    setDownloadFeedback(null);
    let runtime: typeof import("./studio-bg3d-canonical-glb-download") | null = null;
    try {
      runtime = await import("./studio-bg3d-canonical-glb-download");
      const result = await runtime.downloadCanonicalStudioBg3dGlb({
        storageId: entry.id,
        expectedContentHash: entry.contentHash,
        expectedByteSize: entry.byteSize,
        expectedName: entry.name,
      }, { signal: controller.signal });
      if (downloadOperationRef.current?.revision !== revision) return;
      setDownloadFeedback({
        modelId: entry.id,
        tone: "success",
        message: `${result.fileName} 저장을 시작했어요.`,
      });
    } catch (cause) {
      if (downloadOperationRef.current?.revision !== revision) return;
      const isKnownError = runtime && cause instanceof runtime.StudioBg3dCanonicalGlbDownloadError;
      const cancelled = isKnownError && cause.code === "aborted";
      setDownloadFeedback({
        modelId: entry.id,
        tone: cancelled ? "notice" : "error",
        message: cancelled
          ? "정규화 GLB 저장을 취소했어요."
          : isKnownError
            ? cause.message
            : t("studio.bg3dPanelStatus.assetLibrary.downloadSaveFailed", "정규화 GLB를 저장하지 못했어요. 라이브러리를 새로고침한 뒤 다시 시도해 주세요."),
      });
    } finally {
      if (downloadOperationRef.current?.revision === revision) {
        downloadOperationRef.current = null;
        setExportingModelId(null);
      }
    }
  };

  const trimmedLicenseName = licenseName.trim();
  const trimmedAttribution = attribution.trim();
  const rightsAreComplete =
    (rightsStatus !== "licensed" || trimmedLicenseName.length > 0) &&
    (!attributionRequired || trimmedAttribution.length > 0);
  const batchDisabled = isUploading || isRestoringScene || deletingModelId !== null || !rightsAreComplete;
  const importRights: StudioBg3dImportRightsWithAiUse = {
    status: rightsStatus,
    commercialUse: rightsStatus === "unknown" ? false : commercialUse,
    attributionRequired,
    ...(trimmedLicenseName ? { licenseName: trimmedLicenseName } : {}),
    ...(trimmedAttribution ? { attribution: trimmedAttribution } : {}),
    // "모름"은 필드를 만들지 않는다. 저장소에서 미확인으로 읽힌다.
    ...(aiGenerated !== "unknown" ? { aiGenerated } : {}),
    ...(aiTraining !== "unknown" ? { aiTraining } : {}),
  };

  // 접힌 폼 머리글: 권리 종류와 지금 고른 AI 생성·AI 학습 표기.
  const rightsHeader = `${RIGHTS_PRESETS.find((preset) => preset.id === rightsStatus)?.label} · ${describeStudioBg3dImportAiHeader(aiGenerated, aiTraining)}`;
  const views = useMemo(
    () => rightsViews ?? buildStudioBg3dAssetRightsViews(entries, { provenanceOf: getStudioBg3dBundledProvenance }),
    [entries, rightsViews],
  );
  const rightsCounts = useMemo(() => countStudioBg3dAssetRightsValues(entries, views), [entries, views]);

  const normalizedQuery = query.trim().toLocaleLowerCase("ko-KR");
  const searchAndStatusMatches = entries.filter((entry) => {
    if (filter === "usable" && !entry.canUse) return false;
    if (filter === "review" && entry.canUse) return false;
    const classification = getStudioBg3dBundledAssetKind(entry.id)
      ?? classificationByModelId?.get(entry.id);
    if (classificationFilter !== "all" && classification !== classificationFilter) return false;
    if (!normalizedQuery) return true;
    const environment = getStudioBg3dEnvironmentAsset(entry.id);
    const view = views.get(entry.id);
    return [
      entry.name, entry.format, entry.statusMessage, environment?.description ?? "",
      describeStudioBg3dEnvironmentUse(entry, bt) ?? "", ...(environment?.tags ?? []),
      view?.licenseName ?? "", view?.provider ?? "", view?.author ?? "", ...(view?.sourceNames ?? []),
    ].some((value) => value.toLocaleLowerCase("ko-KR").includes(normalizedQuery));
  });
  // 권리 필터가 모두 꺼져 있으면 이 함수는 입력을 그대로 돌려준다(목록이 사라지지 않는다).
  const filteredEntries = filterStudioBg3dAssetRightsEntries(searchAndStatusMatches, views, rightsFilter);
  const rightsFilterActive = hasActiveStudioBg3dAssetRightsFilter(rightsFilter);
  const anyFilterActive = normalizedQuery !== "" || filter !== "all" || classificationFilter !== "all" || rightsFilterActive;
  const clearAllFilters = () => {
    setQuery("");
    setFilter("all");
    setClassificationFilter("all");
    setRightsFilter({});
    setVisibleCount(ASSET_BATCH_SIZE);
    // "필터 모두 해제" 버튼은 목록이 돌아오면 사라진다. 포커스가 문서 처음으로 날아가지 않게 검색칸으로 옮긴다.
    searchInputRef.current?.focus();
  };
  const toggleRightsFilter = (key: StudioBg3dAssetRightsFilterKey, value: string) => {
    setRightsFilter((current) => {
      const chosen: readonly string[] = current[key] ?? [];
      const next = chosen.includes(value) ? chosen.filter((item) => item !== value) : [...chosen, value];
      const { [key]: _removed, ...rest } = current;
      return next.length > 0 ? ({ ...rest, [key]: next } as StudioBg3dAssetRightsFilter) : rest;
    });
    setVisibleCount(ASSET_BATCH_SIZE);
  };
  const toggleCommercialOnly = () => {
    setRightsFilter((current) => {
      const { commercial, ...rest } = current;
      return commercial?.length === 1 && commercial[0] === "allowed"
        ? rest
        : { ...rest, commercial: ["allowed"] };
    });
    setVisibleCount(ASSET_BATCH_SIZE);
  };
  const toggleCard = (event: MouseEvent<HTMLButtonElement>, id: string, panel: OpenCard["panel"]) => {
    lastCardToggleRef.current = event.currentTarget;
    setOpenCard((current) => (current?.id === id && current.panel === panel ? null : { id, panel }));
  };
  const closeCard = () => {
    setOpenCard(null);
    lastCardToggleRef.current?.focus();
  };
  const visibleEntries = orderStudioBg3dEnvironmentCards(filteredEntries).slice(0, visibleCount);
  const hiddenEntryCount = Math.max(0, filteredEntries.length - visibleEntries.length);

  return (
    <section className="[word-break:keep-all]"
      aria-labelledby="bg3d-asset-library-title"
      aria-busy={libraryStatus === "loading" || isUploading || exportingModelId !== null}
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 id="bg3d-asset-library-title" className="flex items-center gap-1.5 text-sm font-bold text-fg">
          <PackageOpen size={15} className="text-accent" aria-hidden />
          3D 모델
        </h3>
        <span className="text-right text-xs tabular-nums text-fg-3" aria-live="polite">
          표시 {visibleEntries.length}/{filteredEntries.length}개 · {deviceProfileLabel} 기준
        </span>
      </div>

      <input
        ref={fileInputRef}
        data-studio-bg3d-model-import={isUploading || isRestoringScene || deletingModelId !== null || !rightsAreComplete ? "blocked" : "ready"}
        accept={MODEL_FILE_ACCEPT}
        aria-label={translateCurrentStaticSourceText("domains.creator.bg3d.StudioBg3dAssetLibraryPanel", "ko", "3D 모델 및 연결 파일 선택")}
        hidden multiple type="file"
        onChange={(event) => {
          // 파일을 지우기 전에 실제로 고른 파일이 있었는지 본다(취소해 빈 선택이면 답을 그대로 둔다).
          const picked = (event.target.files?.length ?? 0) > 0;
          onFileChange(event, importRights);
          // AI 답은 이번에 고른 파일에만 쓴다. 남겨 두면 다음 가져오기에 모르는 새 AI 표기가 조용히 붙는다.
          if (picked) { setAiGenerated("unknown"); setAiTraining("unknown"); }
        }}
      />
      <button
        type="button"
        className={cx(CONTROL_BUTTON, "w-full border-accent/50 bg-accent text-on-accent hover:bg-accent/90")}
        disabled={!isUploading && !rightsAreComplete}
        onClick={() => {
          if (isUploading) onCancelImport();
          else fileInputRef.current?.click();
        }}
      >
        {isUploading ? <X size={14} aria-hidden /> : <Upload size={14} aria-hidden />}
        {isUploading
          ? importProgress?.totalModels
            ? t("studio.bg3dPanelStatus.assetLibrary.importCancelWithProgress", { completed: importProgress.completedModels, total: importProgress.totalModels }, "가져오기 취소 · {completed}/{total}")
            : t("studio.bg3dPanelStatus.assetLibrary.importCancel", "가져오기 취소")
          : t("studio.bg3dPanelStatus.assetLibrary.importModels", "3D 모델 및 연결 파일 가져오기")}
      </button>
      <fieldset disabled={batchDisabled} className="mt-2 min-w-0 rounded-xl border border-line p-2 [word-break:keep-all]">
        <legend className="px-1 text-xs font-bold text-fg">{bt("GLB 여러 개 가져오기", "Import multiple GLBs")}</legend>
        <p className="mb-2 text-xs leading-relaxed text-fg-2">
          {bt("출처와 이용 권리가 같은 GLB를 최대 32개까지 선택하세요. 같은 파일은 한 번만 담아요.",
            "Select up to 32 GLBs with the same source and usage rights. Identical files are stored once.")}
        </p>
        <input ref={glbInput} type="file" multiple hidden accept=".glb,model/gltf-binary"
          aria-label={bt("보관하거나 펼쳐 놓을 GLB 선택", "Choose GLBs to store or lay out")}
          onChange={event => {
            if (batchDisabled || !event.currentTarget.files?.length) { event.currentTarget.value = ""; return; }
            onFileChange(event, importRights, glbMode.current);
            setAiGenerated("unknown"); setAiTraining("unknown");
          }} />
        <div className="grid grid-cols-2 gap-1.5">
          {(["library", "spread"] as const).map(mode => (
            <button key={mode} type="button" className={cx(CONTROL_BUTTON, "min-w-11 border-line bg-card px-1.5 text-fg hover:bg-raised")}
              onClick={() => { glbMode.current = mode; glbInput.current?.click(); }}>
              {mode === "library" ? bt("보관함에만 추가", "Add to library only") : bt("바닥에 펼쳐 놓기", "Lay out on floor")}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs leading-relaxed text-fg-2">
          {bt("서로 다른 소품 2개부터 크기에 맞춰 펼쳐요. 기존 물체가 있으면 오른쪽에 놓아요. 실행 취소해도 기기 보관함에는 남아요.",
            "Lay out two or more different props by size, to the right of any existing objects. Undo keeps the files in your device library.")}
        </p>
      </fieldset>
      <details className="group/bg3d-rights mt-2 rounded-xl border border-line bg-card/60 open:bg-card">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs font-bold text-fg marker:content-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <ShieldCheck size={14} className="shrink-0 text-accent" aria-hidden />
          <span className="min-w-0 flex-1 truncate">이용 권리 기록</span>
          <span className="max-w-[60%] shrink truncate text-xs font-semibold text-fg-3" title={rightsHeader}>
            {rightsHeader}
          </span>
          <ChevronDown size={14} className="shrink-0 text-fg-3 transition-transform duration-200 group-open/bg3d-rights:rotate-180 motion-reduce:transition-none" aria-hidden />
        </summary>

        <div className="border-t border-line px-3 pb-3 pt-2.5">
          <p className="text-xs leading-relaxed text-fg-3">
            모델 파일은 외부로 전송하지 않아요. 출처의 원본 라이선스를 확인하고, 작업에 함께 보관할 권리 정보를 선택하세요.
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-fg-3">{STUDIO_BG3D_SKP_WAREHOUSE_NOTICE}</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="가져올 3D 모델 이용 권리">
            {RIGHTS_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={rightsStatus === preset.id}
                className={cx(
                  "min-h-11 rounded-lg border px-2 py-1.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  rightsStatus === preset.id
                    ? "border-accent/55 bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
                )}
                onClick={() => {
                  setRightsStatus(preset.id);
                  if (preset.id === "unknown") setCommercialUse(false);
                }}
              >
                <span className="block text-xs font-bold">{preset.label}</span>
                <span className="mt-0.5 block text-xs font-medium text-fg-3">{preset.description}</span>
              </button>
            ))}
          </div>

          {rightsStatus === "licensed" ? (
            <label className="mt-2 block text-xs font-bold text-fg-2">
              라이선스·구매처 이름 <span className="text-accent">필수</span>
              <input
                type="text" value={licenseName} maxLength={160} placeholder="예: ACON3D 구매 라이선스"
                aria-invalid={!trimmedLicenseName || undefined}
                className="mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg placeholder:text-fg-3 focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                onChange={(event) => setLicenseName(event.target.value)}
              />
            </label>
          ) : null}

          <label className="mt-2 flex min-h-11 items-center gap-2 rounded-lg bg-panel/80 px-2.5 text-xs font-semibold text-fg-2">
            <input type="checkbox" checked={rightsStatus !== "unknown" && commercialUse} disabled={rightsStatus === "unknown"} className="size-4 accent-[var(--color-accent)]" onChange={(event) => setCommercialUse(event.target.checked)} />
            상업 작품에 사용할 수 있음
          </label>
          <label className="mt-1.5 flex min-h-11 items-center gap-2 rounded-lg bg-panel/80 px-2.5 text-xs font-semibold text-fg-2">
            <input type="checkbox" checked={attributionRequired} className="size-4 accent-[var(--color-accent)]" onChange={(event) => setAttributionRequired(event.target.checked)} />
            작품에 출처 표기가 필요함
          </label>
          {attributionRequired ? (
            <label className="mt-2 block text-xs font-bold text-fg-2">
              출처 표기 문구 <span className="text-accent">필수</span>
              <input
                type="text" value={attribution} maxLength={160} placeholder="예: 모델 제작자 · 라이선스명"
                aria-invalid={!trimmedAttribution || undefined}
                className="mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg placeholder:text-fg-3 focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                onChange={(event) => setAttribution(event.target.value)}
              />
            </label>
          ) : null}
          <StudioBg3dAssetAiUseFields aiGenerated={aiGenerated} aiTraining={aiTraining} onAiGeneratedChange={setAiGenerated} onAiTrainingChange={setAiTraining} />
          {!rightsAreComplete ? (
            <p className="mt-2 text-xs font-semibold leading-relaxed text-accent" role="alert">
              필수 권리 정보를 입력하면 파일을 선택할 수 있어요.
            </p>
          ) : null}
        </div>
      </details>
      <details className="group/bg3d-format-guide mt-2 rounded-xl border border-line bg-card/60 px-3 py-1.5">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-fg-2 marker:content-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>지원 형식 · 로컬 변환 기준</span>
          <ChevronDown size={14} className="shrink-0 text-fg-3 transition-transform duration-150 group-open/bg3d-format-guide:rotate-180 motion-reduce:transition-none" aria-hidden />
        </summary>
        <p className="border-t border-line/70 pb-1.5 pt-2 text-xs leading-relaxed text-fg-3">
          DAE·OBJ를 포함해 GLB, glTF, FBX, STL, PLY, 3DS를 지원해요. glTF의 BIN/텍스처나 OBJ의 MTL/텍스처도 함께 선택하세요. SKP(.skp) 파일도 브라우저 안에서 GLB로 변환해 가져오며, 변환된 모델은 기존 단계 추출(선화, 음영, 밑색) 파이프라인을 그대로 타요. 지원 범위와 한계는 아래 안내를 확인하세요. 외부 네트워크 참조 없이 자체 포함 GLB로 변환하고, Worker에서 SHA-256·파일 구조와 기기별 삼각형/텍스처 예산을 검사한 뒤 로컬 라이브러리에 저장해요. Meshopt 압축은 별도 WASM Worker에서 풀며 디코딩 후 메모리도 같은 기기 예산으로 제한해요. KTX2/Basis 텍스처는 전체 mip 선행 검사 뒤 현재 3D 렌더러에 맞는 형식으로 변환해요. 카드의 GLB 저장은 원본 FBX·OBJ를 확장자만 바꾸는 기능이 아니라, 로컬에서 검증·정규화한 자체 포함 GLB를 저장 직전에 다시 검사해 내려받는 기능이에요.
        </p>
      </details>
      <Studio3dLocalLimitNotice profile={deviceProfileLabel === "모바일" ? "mobile" : "desktop"} includeSkp />
      <StudioBg3dSkpImportPanel />
      {renderLocalImport?.(importRights, rightsAreComplete, () => { setAiGenerated("unknown"); setAiTraining("unknown"); })}

      {downloadFeedback ? (
        <p
          className={cx(
            "mt-2 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed",
            downloadFeedback.tone === "error"
              ? "border-bad/35 bg-bad/10 text-bad"
              : downloadFeedback.tone === "success"
                ? "border-good/35 bg-good/10 text-good"
                : "border-line bg-card text-fg-2",
          )}
          role={downloadFeedback.tone === "error" ? "alert" : "status"}
          aria-live={downloadFeedback.tone === "error" ? "assertive" : "polite"}
        >
          {downloadFeedback.tone === "error" ? (
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
          ) : (
            <Download size={14} className="mt-0.5 shrink-0" aria-hidden />
          )}
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">{downloadFeedback.message}</span>
        </p>
      ) : null}

      {libraryStatus === "ready" && <StudioBg3dLibraryAccountNotice />}
      {libraryStatus === "error" ? (
        <p className="mt-2 rounded-xl border border-line bg-card/70 px-3 py-2 text-xs leading-relaxed text-fg-3" role="alert">
          <AlertTriangle className="mr-1 inline align-[-2px] text-accent" size={14} aria-hidden />
          {t("studio.bg3dPanelStatus.assetLibrary.listLoadFailed", "저장된 3D 모델 목록을 불러오지 못했어요.")}
        </p>
      ) : null}

      {libraryStatus === "degraded" ? (
        <p className="mt-2 rounded-xl border border-line bg-card/70 px-3 py-2 text-xs leading-relaxed text-fg-3" role="status">
          <AlertTriangle className="mr-1 inline align-[-2px] text-accent" size={14} aria-hidden />
          {t("studio.bg3dPanelStatus.assetLibrary.degradedStorageUnavailable", "번들 환경은 계속 사용할 수 있어요. 로컬 3D 모델 저장소만 현재 사용할 수 없어요.")}
        </p>
      ) : null}

      {change.controls}
      <div className="relative mt-3">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
        <input
          ref={searchInputRef}
          type="search"
          value={query}
          aria-label="3D 모델 라이브러리 검색"
          aria-controls={MODEL_RESULTS_ID}
          placeholder={t("studio.bg3dScene.library.searchPlaceholder", "모델 이름, 형식, 컴포넌트, 태그, 장면 이름 검색…")}
          spellCheck={false}
          className="min-h-11 w-full rounded-lg border border-line bg-card py-1.5 pl-8 pr-2 text-xs text-fg placeholder:text-fg-3 focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          onChange={(event) => {
            setQuery(event.target.value);
            setVisibleCount(ASSET_BATCH_SIZE);
          }}
        />
      </div>

      <div className="mt-2 grid grid-cols-3 gap-1.5" role="group" aria-label="3D 모델 상태 필터">
        {ASSET_FILTERS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={filter === option.id}
            aria-controls={MODEL_RESULTS_ID}
            className={cx(
              "min-h-11 rounded-lg border px-2 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              filter === option.id
                ? "border-accent/55 bg-accent-soft text-accent"
                : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg",
            )}
            onClick={() => {
              setFilter(option.id);
              setVisibleCount(ASSET_BATCH_SIZE);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="mt-2 grid grid-cols-5 gap-1.5" role="group" aria-label="3D 모델 종류 필터">
        {ASSET_CLASSIFICATION_FILTERS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={classificationFilter === option.id}
            aria-controls={MODEL_RESULTS_ID}
            className={cx(
              "min-h-11 rounded-lg border px-1.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              classificationFilter === option.id
                ? "border-accent/55 bg-accent-soft text-accent"
                : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg",
            )}
            onClick={() => {
              setClassificationFilter(option.id);
              setVisibleCount(ASSET_BATCH_SIZE);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>

      <StudioBg3dAssetRightsFilterBar
        filter={rightsFilter}
        counts={rightsCounts}
        loadState={rightsLoadState}
        controlsId={MODEL_RESULTS_ID}
        onToggle={toggleRightsFilter}
        onCommercialOnlyToggle={toggleCommercialOnly}
        onClear={() => {
          setRightsFilter({});
          setVisibleCount(ASSET_BATCH_SIZE);
        }}
      />

      <div id={MODEL_RESULTS_ID} className="mt-3 grid grid-cols-2 gap-2">
        {libraryStatus === "loading" ? (
          <div className="col-span-2 rounded-xl border border-line bg-card/60 px-3 py-4 text-center text-xs text-fg-3">
            {t("studio.bg3dPanelStatus.assetLibrary.listLoading", "저장된 3D 모델을 불러오는 중이에요.")}
          </div>
        ) : null}

        {libraryStatus === "ready" && entries.length === 0 ? (
          <div className="col-span-2 rounded-xl border border-dashed border-line bg-card/45 px-3 py-4 text-center text-xs leading-relaxed text-fg-3">
            {t("studio.bg3dPanelStatus.assetLibrary.listEmpty", "가져온 3D 모델이 아직 없어요. GLB를 선택하거나 모델과 연결 리소스를 함께 선택해 보세요.")}
          </div>
        ) : null}

        {entries.length > 0 && filteredEntries.length === 0 ? (
          <div
            className="col-span-2 rounded-xl border border-line bg-card/60 px-3 py-4 text-center text-xs text-fg-3"
            role="status"
          >
            검색, 상태, 종류 필터와 일치하는 3D 모델이 없어요.
            {rightsFilterActive ? (
              <span className="mt-1 block text-xs leading-relaxed">{STUDIO_BG3D_ASSET_RIGHTS_EMPTY_RESULT_HINT}</span>
            ) : null}
            {anyFilterActive ? (
              <button
                type="button"
                className={cx(CONTROL_BUTTON, "mt-2 w-full border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg")}
                onClick={clearAllFilters}
              >
                필터 모두 해제
              </button>
            ) : null}
          </div>
        ) : null}

        {visibleEntries.map((entry) => {
          const isDeleting = deletingModelId === entry.id;
          const isExporting = exportingModelId === entry.id;
          const bundledEnvironment = getStudioBg3dEnvironmentAsset(entry.id);
          const purpose = describeStudioBg3dEnvironmentUse(entry, bt);
          const canDownloadCanonicalGlb =
            entry.source !== "sample" && entry.status === "verified" && entry.canUse && entry.contentHash !== null && entry.byteSize !== null;
          const view = views.get(entry.id) ?? buildStudioBg3dAssetRightsView(entry);
          // 예전 배지는 목록 항목의 값만 본다. 새 권리 요약(읽는 중·읽기 실패·미확인·충돌)과 모순되지 않도록, 새 보기도 상업 사용을
          // 허용으로 읽을 때만 긍정 표시를 한다. 그 밖에는 중립 표시다.
          const commercialConfirmed = entry.commercialUse && view.state.commercial === "allowed";
          const expandedPanel = openCard?.id === entry.id ? openCard.panel : null;
          const recipes = onPlaceWithRecipe
            ? listStudioBg3dAssetPlacementRecipes(getStudioBg3dBundledAssetKind(entry.id) === "environment")
            : [];
          const cardBusy = !entry.canUse || isDeleting || isExporting || isUploading || isRestoringScene;
          return (
            <div
              key={entry.id}
              className={cx(
                "relative overflow-hidden rounded-xl border border-line bg-card transition-colors hover:bg-raised",
                expandedPanel !== null && "col-span-2",
              )}
            >
              <button
                type="button"
                aria-label={change.active ? bt(`${entry.name} 이 장소로 바꾸기`, `Use ${entry.name} as the new location`) : `${entry.name} 장면에 추가`}
                title={bundledEnvironment?.description}
                aria-describedby={`${purpose ? `bg3d-model-use-${entry.id} ` : ""}bg3d-model-status-${entry.id} bg3d-model-rights-summary-${entry.id}`}
                className="grid min-h-[7.75rem] w-full grid-rows-[auto_auto] gap-2 px-2.5 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-55"
                disabled={cardBusy || change.disabled(entry.id)}
                onClick={() => change.active ? void change.select(entry.id, entry.name) : onAdd(entry.id)}
              >
                <span className="grid aspect-square w-full place-items-center overflow-hidden rounded-lg bg-panel outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText]">
                  {entry.thumbnail ? (
                    <img alt="" className="h-full min-h-0 w-full min-w-0 object-contain" src={entry.thumbnail} />
                  ) : (
                    <PackageOpen size={20} className="text-fg-3" aria-hidden />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-bold text-fg">{entry.name}</span>
                  {purpose && <span id={`bg3d-model-use-${entry.id}`} className="mt-1 block text-xs leading-snug text-fg-2 [word-break:keep-all]">{purpose}</span>}
                  <span className="mt-1 flex flex-wrap gap-1">
                    <span className="inline-flex rounded-full bg-raised px-1.5 py-0.5 text-xs font-bold uppercase text-fg-3">
                      {entry.format}
                    </span>
                    {bundledEnvironment ? (
                      <span className="inline-flex rounded-full bg-accent-soft px-1.5 py-0.5 text-xs font-bold text-accent">
                        {bundledEnvironment.provenance.attributionRequired ? bundledEnvironment.provenance.license : getStudioBg3dBundledAssetKind(entry.id) === "prop" ? t("studio.bg3dPanelStatus.bundled.propBadge", "소품 · 제공자 약관") : bundledEnvironment.provenance.license === "CC0-1.0" ? t("studio.bg3dPanelStatus.bundled.cc0Badge", "환경 · CC0") : t("studio.bg3dPanelStatus.bundled.providerBadge", "환경 · 제공자 약관")}
                      </span>
                    ) : null}
                    <span
                      className={cx(
                        "inline-flex rounded-full px-1.5 py-0.5 text-xs font-bold",
                        commercialConfirmed
                          ? "bg-[oklch(0.80_0.15_150/0.14)] text-good"
                          : "bg-raised text-fg-3",
                      )}
                    >
                      {commercialConfirmed ? "상업 이용 가능" : "상업 이용 확인 필요"}
                    </span>
                  </span>
                  <StudioBg3dAssetCardSummary view={view} entry={entry} description={bundledEnvironment?.description} />
                </span>
              </button>

              <StudioBg3dAssetNameMatchHint query={normalizedQuery} entryName={entry.name} names={view.sourceNames} />
              <StudioBg3dAssetCardRightsActions
                entryId={entry.id}
                entryName={entry.name}
                view={view}
                recipes={change.active ? [] : recipes}
                expanded={expandedPanel}
                busy={cardBusy}
                onToggle={(event, panel) => toggleCard(event, entry.id, panel)}
                onClose={closeCard}
                onSelectRecipe={(recipe) => {
                  setOpenCard(null);
                  lastCardToggleRef.current?.focus();
                  void onPlaceWithRecipe?.(entry.id, recipe);
                }}
              />

              {entry.source !== "sample" ? (
                <div className="grid grid-cols-2 gap-1.5 border-t border-line/80 bg-panel/45 p-1.5">
                  <button
                    type="button"
                    aria-label={isExporting
                      ? `${entry.name} 정규화 GLB 저장 취소`
                      : `${entry.name} 정규화 GLB 저장`}
                    aria-describedby={`bg3d-model-status-${entry.id}`}
                    className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-1.5 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
                    disabled={
                      !canDownloadCanonicalGlb ||
                      isDeleting ||
                      (exportingModelId !== null && !isExporting)
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      void downloadCanonicalGlb(entry);
                    }}
                  >
                    {isExporting ? (
                      <Loader2 className="shrink-0 animate-spin motion-reduce:animate-none" size={13} aria-hidden />
                    ) : (
                      <Download className="shrink-0" size={13} aria-hidden />
                    )}
                    <span className="truncate">{isExporting ? "취소" : "GLB 저장"}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`${entry.name} 삭제`}
                    title={isRestoringScene ? t("studio.bg3dPanelStatus.assetLibrary.deleteBlockedRestoring", "장면 원본 복원이 끝난 뒤 삭제할 수 있어요.") : undefined}
                    className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-1.5 text-xs font-bold text-fg-3 transition-colors hover:bg-raised hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
                    disabled={isDeleting || isExporting || isRestoringScene}
                    onClick={(event) => {
                      event.stopPropagation();
                      onDelete(entry.id);
                    }}
                  >
                    {isDeleting ? (
                      <Loader2 className="shrink-0 animate-spin motion-reduce:animate-none" size={13} aria-hidden />
                    ) : (
                      <Trash2 className="shrink-0" size={13} aria-hidden />
                    )}
                    <span className="truncate">{isDeleting ? "삭제 중" : "삭제"}</span>
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {hiddenEntryCount > 0 ? (
        <button
          type="button"
          className={cx(CONTROL_BUTTON, "mt-3 w-full border-line bg-card tabular-nums text-fg-2 hover:bg-raised hover:text-fg")}
          onClick={() => setVisibleCount((count) => count + ASSET_BATCH_SIZE)}
        >
          모델 {Math.min(ASSET_BATCH_SIZE, hiddenEntryCount)}개 더 보기
          <span className="tabular-nums text-fg-3">· {hiddenEntryCount}개 남음</span>
        </button>
      ) : filteredEntries.length > ASSET_BATCH_SIZE ? (
        <button
          type="button"
          className={cx(CONTROL_BUTTON, "mt-3 w-full border-line bg-card tabular-nums text-fg-2 hover:bg-raised hover:text-fg")}
          onClick={() => setVisibleCount(ASSET_BATCH_SIZE)}
        >
          처음 {ASSET_BATCH_SIZE}개만 보기
        </button>
      ) : null}
    </section>
  );
}
