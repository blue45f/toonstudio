import { Compass, Download, FileCode2, FileUp, Network, ShieldCheck } from "lucide-react";
import { useLayoutEffect, useRef, useState, type JSX } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { captureLayeredStageStorageGuard } from "./layered-stage-storage-authority";

import {
  BALLOON_SAFE_ZONE_LABELS_KO,
  BALLOON_SAFE_ZONE_LAYOUTS,
  type BalloonSafeZoneMaskLayout,
} from "../ai/studio-comfy-balloon-safezone-mask";
import { stage2dPerspectiveComfyGuide } from "../ai/studio-comfy-perspective-guide-bridge";
import type { PerspectiveAuxiliaryGuideKind } from "../drawing/studio-perspective-guide";
import type { PerspectiveGuideDisplayMode } from "../drawing/studio-perspective-guide-authoring";
import {
  exportCssClassPalette,
  type StudioPaletteInterchangeColor,
  type StudioPaletteInterchangeDocument,
} from "../studio-palette-interchange";
import type { StudioNamedPalette } from "../color/palette-library";
import {
  MOOD_LIGHTING_PALETTES,
  type MoodLightingId,
  type WorkbenchDocumentState,
} from "./layered-stage-canvas-engine";
import { mergeDocumentLayerRecipes, type LayerComfyRecipeMap } from "./layered-stage-comfy-recipe-store";
import {
  MAX_COLLAB_BUNDLE_BYTES,
  StudioCollabBundleImportError,
  importStudioCollabPaletteRecipeBundleJson,
  serializeStudioCollabPaletteRecipeBundleJson,
  type CollabLayerCommercialRightsEntry,
  type ImportedStudioCollabBundleResult,
} from "./studio-collab-palette-recipe-bundle";

export type PerspectiveGuidePresetOptionId =
  | "two-point-curvilinear"
  | "two-point-concentric"
  | "two-point-radial"
  | "two-point-fisheye";

export function LayeredStageControlNetGuideActions({ layout, disabled, buttonClass, onChangeLayout, onSend }: {
  readonly layout: BalloonSafeZoneMaskLayout;
  readonly disabled: boolean;
  readonly buttonClass: string;
  readonly onChangeLayout: (layout: BalloonSafeZoneMaskLayout) => void;
  readonly onSend: () => void;
}) {
  const bt = useBilingual("StudioLayeredStageWorkbench");
  return <>
    <select
      aria-label={bt("ControlNet 가이드 말풍선 안전영역 마스크", "Balloon safe-zone mask for ControlNet guide")}
      data-testid="layered-balloon-safezone-select"
      value={layout}
      disabled={disabled}
      onChange={(event) => onChangeLayout(event.target.value as BalloonSafeZoneMaskLayout)}
      className="min-h-11 rounded-xl border border-line bg-panel px-2.5 text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
    >
      {BALLOON_SAFE_ZONE_LAYOUTS.map((option) => (
        <option key={option} value={option}>{BALLOON_SAFE_ZONE_LABELS_KO[option]}</option>
      ))}
    </select>
    <button type="button" data-testid="layered-send-layer-to-controlnet-btn"
      className={cn(buttonClass, "border-accent/45 text-accent")} disabled={disabled} onClick={onSend}>
      <Network size={14} aria-hidden="true" />
      {bt("현재 레이어 → ControlNet 가이드", "Send layer to ControlNet guide")}
    </button>
  </>;
}

const PERSPECTIVE_PRESET_OPTIONS: ReadonlyArray<{
  readonly id: PerspectiveGuidePresetOptionId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly auxiliaryKind: PerspectiveAuxiliaryGuideKind;
  readonly displayMode: PerspectiveGuideDisplayMode;
}> = [
  {
    id: "two-point-curvilinear",
    labelKo: "2점 투시 · 원호 보조선",
    labelEn: "2-point · Curvilinear arcs",
    auxiliaryKind: "curvilinear",
    displayMode: "linear",
  },
  {
    id: "two-point-concentric",
    labelKo: "2점 투시 · 동심원 격자",
    labelEn: "2-point · Concentric rings",
    auxiliaryKind: "concentric",
    displayMode: "linear",
  },
  {
    id: "two-point-radial",
    labelKo: "2점 투시 · 방사 집중선",
    labelEn: "2-point · Radial spokes",
    auxiliaryKind: "radial",
    displayMode: "linear",
  },
  {
    id: "two-point-fisheye",
    labelKo: "2점 투시 · 어안 곡선",
    labelEn: "2-point · Fisheye warp",
    auxiliaryKind: "curvilinear",
    displayMode: "fisheye",
  },
];

const MOOD_SWATCH_HEX_MAP: Readonly<Record<MoodLightingId, readonly string[]>> = {
  "sunlit-station": ["#fff3d6", "#f4b860", "#c97a40", "#4a3f35"],
  "moonlit-rooftop": ["#d8e4ff", "#6f8ab7", "#2e4057", "#141b29"],
  "neon-street": ["#ff4d8d", "#00e5ff", "#7b2cbf", "#120d26"],
};

export interface LayeredStageCollabAndGuideControlsProps {
  readonly actorId: string | null;
  readonly doc: WorkbenchDocumentState;
  readonly documentIdentity: string;
  readonly moodId: MoodLightingId;
  readonly selectedColorHex: string;
  readonly balloonSafeZoneLayout: BalloonSafeZoneMaskLayout;
  readonly layerRecipes: LayerComfyRecipeMap;
  readonly locked: boolean;
  readonly hydrating: boolean;
  readonly buttonClass: string;
  readonly onDownloadBlob: (blob: Blob, filename: string) => void;
  readonly onRestoreRecipes: (nextRecipes: LayerComfyRecipeMap) => void;
  readonly onSelectColorHex: (hex: string) => void;
  readonly onNotice: (message: string) => void;
  readonly onError: (message: string) => void;
}

function normalizeSixDigitHex(hex: string): string | null {
  const clean = hex.trim().replace(/^#/u, "").toLowerCase();
  if (/^[\da-f]{3}$/u.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`;
  }
  if (/^[\da-f]{6}$/u.test(clean)) {
    return `#${clean}`;
  }
  return null;
}

function buildWorkbenchPaletteDocument(
  docTitle: string,
  moodId: MoodLightingId,
  selectedColorHex: string,
): StudioPaletteInterchangeDocument | null {
  const ink = normalizeSixDigitHex(selectedColorHex);
  const mood = MOOD_LIGHTING_PALETTES.find((item) => item.id === moodId);
  if (!ink || !mood) return null;
  const moodHexes = MOOD_SWATCH_HEX_MAP[mood.id];
  const swatches: StudioPaletteInterchangeColor[] = [
    {
      name: "활성 펜 잉크",
      hex: ink,
    },
  ];
  for (let idx = 0; idx < moodHexes.length; idx += 1) {
    const hex = moodHexes[idx]!;
    swatches.push({
      name: `${mood.labelKo} ${idx + 1}`,
      hex,
    });
  }
  return {
    name: `${docTitle.trim() || "웹툰 원고"} 팔레트`,
    colors: swatches,
  };
}

function buildRightsLedgerFromDoc(
  doc: WorkbenchDocumentState,
): readonly CollabLayerCommercialRightsEntry[] {
  return doc.layers
    .filter((layer) => layer.kind === "raster")
    .map((layer): CollabLayerCommercialRightsEntry => {
      const commercialAllowed =
        layer.commercialRights === null
          ? true
          : Boolean(layer.commercialRights.commercialUseAllowed);
      return {
        layerId: layer.id,
        layerName: layer.name,
        licenseStatus:
          layer.commercialRights === null
            ? "owned"
            : commercialAllowed
              ? "licensed"
              : "unknown",
        commercialUseAllowed: commercialAllowed,
        ...(layer.commercialRights?.rightsNoticeKo
          ? { attributionText: layer.commercialRights.rightsNoticeKo }
          : {}),
      };
    });
}

function describeCollabBundleErrorKo(code: string): string {
  switch (code) {
    case "integrity-mismatch":
      return "협업 번들의 FNV-1a 무결성 다이제스트가 일치하지 않아 복원을 차단했어요.";
    case "invalid-palette":
      return "협업 번들 안의 CSS 팔레트 형식을 해석하지 못했어요.";
    case "invalid-recipe":
      return "협업 번들 안의 ComfyUI 레시피 스냅샷 검증에 실패했어요.";
    case "too-large":
      return "협업 번들 크기가 허용 한도(2MiB)를 초과했어요.";
    default:
      return "유효한 협업 팔레트·레시피 번들 JSON 파일이 아니에요.";
  }
}

export function LayeredStageCollabAndGuideControls(
  props: LayeredStageCollabAndGuideControlsProps,
): JSX.Element {
  const bt = useBilingual("LayeredStageCollabAndGuideControls");
  const current = useRef(props);
  const epoch = useRef(0);
  const operation = useRef(0);
  useLayoutEffect(() => {
    const previous = current.current;
    if (props.actorId !== previous.actorId || props.doc.documentId !== previous.doc.documentId
      || props.documentIdentity !== previous.documentIdentity || props.locked !== previous.locked
      || props.hydrating !== previous.hydrating) epoch.current += 1;
    current.current = props;
  }, [props]);
  const mounted = useRef(true);
  const actionInFlight = useRef<"review" | "commit" | null>(null);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; epoch.current += 1; }; }, []);
  const bundleInputRef = useRef<HTMLInputElement | null>(null);
  const [bundle, setBundle] = useState<ImportedStudioCollabBundleResult | null>(null);
  const [savedPalettes, setSavedPalettes] = useState<StudioNamedPalette[]>([]);
  const [paletteId, setPaletteId] = useState("");
  const rasterLayerIds = new Set(props.doc.layers.filter((layer) => layer.kind === "raster").map((layer) => layer.id));
  const matchingRecipes = Object.entries(bundle?.layerRecipes ?? {}).filter(([id]) => rasterLayerIds.has(id));
  const firstColor = bundle?.palette.colors[0]?.hex;
  const busyOrLocked = busy || props.locked || props.hydrating;
  const [presetId, setPresetId] = useState<PerspectiveGuidePresetOptionId>(
    "two-point-curvilinear",
  );

  const safeBaseName = (
    props.doc.title.trim().replace(/[^\w가-힣-]+/gu, "-") || "toonstudio-cut"
  ).slice(0, 120);

  const currentPalette = (): StudioPaletteInterchangeDocument => {
    const saved = savedPalettes.find((palette) => palette.id === paletteId);
    if (saved) return { name: saved.name, colors: saved.colors.map((hex) => ({ hex })) };
    const palette = buildWorkbenchPaletteDocument(props.doc.title, props.moodId, props.selectedColorHex);
    if (!palette) {
      throw new Error(bt("펜 색과 조명 팔레트를 확인한 뒤 다시 저장해 주세요.", "Check the pen color and lighting palette, then try again."));
    }
    return palette;
  };

  const handleExportCssClassPalette = (palette?: StudioPaletteInterchangeDocument): void => {
    try {
      const exported = exportCssClassPalette(palette ?? currentPalette());
      props.onDownloadBlob(
        new Blob([exported.data], { type: "text/css;charset=utf-8" }),
        `${safeBaseName}-palette.css`,
      );
      props.onNotice(
        bt(
          `.css 단일 클래스 팔레트(${exported.exportedColors}색)를 내보냈어요.`,
          `Exported .css single-class palette (${exported.exportedColors} colors).`,
        ),
      );
    } catch (cause) {
      props.onError(
        cause instanceof Error
          ? cause.message
          : bt("CSS 팔레트를 내보내지 못했어요.", "Could not export CSS palette."),
      );
    }
  };

  const handleExportCollabBundle = (): void => {
    try {
      const serialized = serializeStudioCollabPaletteRecipeBundleJson({
        documentId: props.doc.documentId,
        documentTitle: props.doc.title,
        palette: currentPalette(),
        layerRecipes: Object.fromEntries(Object.entries(props.layerRecipes).filter(([id]) => rasterLayerIds.has(id))),
        commercialRightsLedger: buildRightsLedgerFromDoc(props.doc),
      });
      props.onDownloadBlob(
        new Blob([serialized.jsonText], {
          type: "application/json;charset=utf-8",
        }),
        `${safeBaseName}.collab-palette-recipe.json`,
      );
      const rightsSuffix =
        serialized.rightsBlockedLayerIds.length > 0
          ? ` · 상업 권리 확인 필요 레이어 ${serialized.rightsBlockedLayerIds.length}개`
          : "";
      props.onNotice(
        bt(
          `협업 번들을 내보냈어요. 색상 ${serialized.exportedColorCount}개 · 레시피 ${serialized.exportedRecipeCount}건${rightsSuffix}`,
          `Exported ${serialized.exportedColorCount} colors and ${serialized.exportedRecipeCount} recipes. Rights need review for ${serialized.rightsBlockedLayerIds.length} layers.`,
        ),
      );
    } catch (cause) {
      props.onError(
        cause instanceof Error
          ? cause.message
          : bt("협업 번들을 내보내지 못했어요.", "Could not export collab bundle."),
      );
    }
  };

  const runBundleAction = async (run: (assertCurrent: () => void) => Promise<void>, review = false) => {
    // 파일 검토는 새 선택이 이전 읽기를 대체한다. 저장·복원은 한 번에 한 작업만 허용한다.
    if (props.locked || props.hydrating || (actionInFlight.current && !(review && actionInFlight.current === "review"))) return;
    actionInFlight.current = review ? "review" : "commit";
    setBusy(true);
    const issued = props;
    const ticket = ++operation.current;
    const lifetime = epoch.current;
    const isCurrent = () => mounted.current && operation.current === ticket && epoch.current === lifetime;
    const guard = captureLayeredStageStorageGuard(() => {
      if (!isCurrent() || current.current.actorId !== issued.actorId || (!review && current.current.doc !== issued.doc)
        || current.current.locked || current.current.hydrating) {
        throw new Error(bt("원고 상태가 바뀌었어요. 확인한 뒤 다시 시도해 주세요.", "The artwork state changed. Check it before retrying."));
      }
    });
    try {
      guard.assertCurrent();
      await run(guard.assertCurrent);
    } catch (cause) {
      if (!isCurrent()) return;
      if (cause instanceof StudioCollabBundleImportError) {
        props.onError(describeCollabBundleErrorKo(cause.code));
        return;
      }
      props.onError(
        cause instanceof Error
          ? cause.message
          : bt("협업 파일 작업을 마치지 못했어요.", "Could not complete the collaboration file action."),
      );
    } finally {
      if (operation.current === ticket) {
        actionInFlight.current = null;
        if (mounted.current) setBusy(false);
      }
    }
  };

  const reviewBundle = (file: File) => runBundleAction(async (assertCurrent) => {
    setBundle(null);
    if (file.size > MAX_COLLAB_BUNDLE_BYTES) throw new StudioCollabBundleImportError("too-large");
    const text = await file.text();
    assertCurrent();
    const reviewed = await importStudioCollabPaletteRecipeBundleJson(text);
    assertCurrent();
    setBundle(reviewed);
    current.current.onNotice(bt("파일을 확인했어요. 가져올 항목을 선택하세요.", "File checked. Choose what to import."));
  }, true);

  const loadPalettes = () => runBundleAction(async (assertCurrent) => {
    const { getProductStudioPaletteSqliteRepository } = await import("../color/palette-sqlite-repository");
    const items = await getProductStudioPaletteSqliteRepository().list();
    assertCurrent();
    setSavedPalettes(items);
    if (!items.some((palette) => palette.id === paletteId)) setPaletteId("");
    if (items.length === 0) props.onNotice(bt("저장한 팔레트가 없어요.", "There are no saved palettes."));
  });

  const saveReviewedPalette = (reviewed: ImportedStudioCollabBundleResult) => runBundleAction(async (assertCurrent) => {
    const [{ createPalette }, { getProductStudioPaletteSqliteRepository }] = await Promise.all([
      import("../color/palette-library"),
      import("../color/palette-sqlite-repository"),
    ]);
    assertCurrent();
    const palette = createPalette(reviewed.palette.name, reviewed.palette.colors.map((color) => color.hex));
    const { items } = await getProductStudioPaletteSqliteRepository().commitBatch({ upsert: [palette], assertCurrent });
    assertCurrent();
    setSavedPalettes(items);
    props.onNotice(bt("가져온 색상을 새 팔레트로 저장했어요.", "Saved the imported colors as a new palette."));
  });

  const restoreMatchingRecipes = () => runBundleAction(async (assertCurrent) => {
    if (matchingRecipes.length === 0) return;
    const next = await mergeDocumentLayerRecipes(props.actorId, props.doc.documentId,
      Object.fromEntries(matchingRecipes), { assertCurrent }, props.layerRecipes);
    assertCurrent();
    props.onRestoreRecipes(next);
    props.onNotice(bt(`일치하는 레시피 ${matchingRecipes.length}건을 복원했어요.`,
      `Restored ${matchingRecipes.length} matching recipes.`));
  });

  const handleStage2dPerspectiveGuide = (): void => {
    try {
      const activePreset =
        PERSPECTIVE_PRESET_OPTIONS.find((item) => item.id === presetId) ??
        PERSPECTIVE_PRESET_OPTIONS[0]!;
      const staged = stage2dPerspectiveComfyGuide({
        actorId: props.actorId,
        cutLabel: props.doc.title.trim() || "웹툰 원고",
        width: props.doc.canvasWidth,
        height: props.doc.canvasHeight,
        auxiliaryKind: activePreset.auxiliaryKind,
        displayMode: activePreset.displayMode,
        balloonSafeZoneLayout: props.balloonSafeZoneLayout,
      });
      props.onNotice(
        bt(
          `"${staged.labelKo}"(${staged.width}×${staged.height}px) 2D 투시·안전영역 합성 가이드를 시나리오 워크벤치 ControlNet 슬롯으로 전송했어요.`,
          `Staged 2D perspective guide "${staged.labelKo}" (${staged.width}×${staged.height}px) to ControlNet.`,
        ),
      );
    } catch (cause) {
      props.onError(
        cause instanceof Error
          ? cause.message
          : bt("2D 투시 가이드를 합성하지 못했어요.", "Could not stage 2D perspective guide."),
      );
    }
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <button type="button" className={props.buttonClass} disabled={busyOrLocked} onClick={() => void loadPalettes()}>
        {bt("저장한 팔레트 불러오기", "Load saved palettes")}
      </button>
      {savedPalettes.length > 0 && <select className={cn(props.buttonClass, "max-w-full")} value={paletteId}
        aria-label={bt("내보낼 팔레트", "Palette to export")} disabled={busyOrLocked}
        onChange={(event) => setPaletteId(event.target.value)}>
        <option value="">{bt("현재 펜과 조명 팔레트", "Current pen and lighting palette")}</option>
        {savedPalettes.map((palette) => <option key={palette.id} value={palette.id}>{palette.name}</option>)}
      </select>}
      <button
        type="button"
        data-testid="layered-export-css-class-palette-btn"
        className={props.buttonClass}
        disabled={busyOrLocked}
        onClick={() => handleExportCssClassPalette()}
      >
        <FileCode2 size={14} aria-hidden="true" />
        {bt(".css 팔레트 저장", "Export .css palette")}
      </button>
      <button
        type="button"
        data-testid="layered-export-collab-bundle-btn"
        className={props.buttonClass}
        disabled={busyOrLocked}
        onClick={handleExportCollabBundle}
      >
        <Download size={14} aria-hidden="true" />
        {bt("협업 번들 저장", "Export collaboration bundle")}
      </button>
      <input
        ref={bundleInputRef}
        data-testid="layered-import-collab-bundle-input"
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.currentTarget.value = "";
          if (file) {
            void reviewBundle(file);
          }
        }}
      />
      <button
        type="button"
        data-testid="layered-import-collab-bundle-btn"
        className={props.buttonClass}
        disabled={busyOrLocked}
        onClick={() => bundleInputRef.current?.click()}
      >
        <ShieldCheck size={14} aria-hidden="true" />
        <FileUp size={13} aria-hidden="true" />
        {bt("협업 파일 검토", "Review collaboration file")}
      </button>
      <select
        aria-label={bt("2D 투시·곡선 보조 격자 프리셋", "2D perspective & curve grid preset")}
        data-testid="layered-perspective-preset-select"
        value={presetId}
        disabled={props.hydrating}
        onChange={(event) =>
          setPresetId(event.target.value as PerspectiveGuidePresetOptionId)
        }
        className="min-h-11 rounded-xl border border-line bg-panel px-2.5 text-xs font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
      >
        {PERSPECTIVE_PRESET_OPTIONS.map((option) => (
          <option key={option.id} value={option.id}>
            {bt(option.labelKo, option.labelEn)}
          </option>
        ))}
      </select>
      <button
        type="button"
        data-testid="layered-stage-perspective-comfy-guide-btn"
        className={cn(props.buttonClass, "border-accent/45 text-accent")}
        disabled={props.hydrating}
        onClick={handleStage2dPerspectiveGuide}
      >
        <Compass size={14} aria-hidden="true" />
        {bt("2D 투시 격자 → ControlNet 가이드", "2D perspective grid to ControlNet")}
      </button>
      {busy && <p role="status" className="text-xs text-fg-2">{bt("처리 중…", "Working…")}</p>}
      {bundle && <section aria-label={bt("가져올 협업 내용", "Collaboration import preview")}
        className="w-full min-w-0 space-y-2 rounded-lg border border-line bg-panel p-3 text-xs text-fg-2">
        <p className="break-words font-semibold text-fg">{bundle.documentTitle} · {bundle.palette.name}</p>
        <p>{bt(`색상 ${bundle.palette.colors.length}개 · 일치하는 레시피 ${matchingRecipes.length}/${Object.keys(bundle.layerRecipes).length}건`,
          `${bundle.palette.colors.length} colors · ${matchingRecipes.length}/${Object.keys(bundle.layerRecipes).length} matching recipes`)}</p>
        <p>{bt(`작성자가 기록한 권리 확인 대상 ${bundle.rightsBlockedLayerIds.length}건. 상업 이용 허가는 별도로 확인하세요.`,
          `${bundle.rightsBlockedLayerIds.length} rights entries flagged for review. Verify commercial permissions separately.`)}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={props.buttonClass} disabled={busyOrLocked || !firstColor}
            onClick={() => { if (firstColor) props.onSelectColorHex(firstColor); }}>
            {bt("첫 색을 펜에 적용", "Use first color as pen color")}
          </button>
          <button type="button" className={props.buttonClass} disabled={busyOrLocked || !firstColor}
            onClick={() => void saveReviewedPalette(bundle)}>
            {bt("새 팔레트로 저장", "Save as new palette")}
          </button>
          <button type="button" className={props.buttonClass} disabled={busyOrLocked || !firstColor}
            onClick={() => handleExportCssClassPalette(bundle.palette)}>
            {bt("검토한 색상 CSS 저장", "Export reviewed palette as CSS")}
          </button>
          <button type="button" className={props.buttonClass} disabled={busyOrLocked || matchingRecipes.length === 0}
            onClick={() => void restoreMatchingRecipes()}>
            {bt("일치하는 레시피 복원", "Restore matching recipes")}
          </button>
        </div>
      </section>}
    </div>
  );
}
