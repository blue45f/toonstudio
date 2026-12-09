import { Compass, Download, FileCode2, FileUp, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, type JSX } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { captureLayeredStageStorageGuard } from "./layered-stage-storage-authority";

import type { BalloonSafeZoneMaskLayout } from "../ai/studio-comfy-balloon-safezone-mask";
import { stage2dPerspectiveComfyGuide } from "../ai/studio-comfy-perspective-guide-bridge";
import type {
  PerspectiveAuxiliaryGuideKind,
  PerspectiveGuideDisplayMode,
} from "../drawing/studio-perspective-guide";
import {
  exportCssClassPalette,
  type StudioPaletteInterchangeColor,
  type StudioPaletteInterchangeDocument,
} from "../studio-palette-interchange";
import {
  MOOD_LIGHTING_PALETTES,
  type MoodLightingId,
  type WorkbenchDocumentState,
} from "./layered-stage-canvas-engine";
import type { LayerComfyRecipeMap } from "./layered-stage-comfy-recipe-store";
import {
  StudioCollabBundleImportError,
  importStudioCollabPaletteRecipeBundleJson,
  serializeStudioCollabPaletteRecipeBundleJson,
  type CollabLayerCommercialRightsEntry,
} from "./studio-collab-palette-recipe-bundle";

export type PerspectiveGuidePresetOptionId =
  | "two-point-curvilinear"
  | "two-point-concentric"
  | "two-point-radial"
  | "two-point-fisheye";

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

function normalizeSixDigitHex(hex: string): string {
  const clean = hex.trim().replace(/^#/u, "").toLowerCase();
  if (/^[\da-f]{3}$/u.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`;
  }
  if (/^[\da-f]{6}$/u.test(clean)) {
    return `#${clean}`;
  }
  return "#232128";
}

function buildWorkbenchPaletteDocument(
  docTitle: string,
  moodId: MoodLightingId,
  selectedColorHex: string,
): StudioPaletteInterchangeDocument {
  const mood =
    MOOD_LIGHTING_PALETTES.find((item) => item.id === moodId) ??
    MOOD_LIGHTING_PALETTES[0];
  const moodHexes =
    MOOD_SWATCH_HEX_MAP[moodId] ?? MOOD_SWATCH_HEX_MAP["sunlit-station"];
  const swatches: StudioPaletteInterchangeColor[] = [
    {
      name: "활성 펜 잉크",
      hex: normalizeSixDigitHex(selectedColorHex),
    },
  ];
  for (let idx = 0; idx < moodHexes.length; idx += 1) {
    const hex = moodHexes[idx]!;
    swatches.push({
      name: `${mood?.labelKo ?? "조명"} ${idx + 1}`,
      hex: normalizeSixDigitHex(hex),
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
  current.current = props;
  const mounted = useRef(true);
  const importBusy = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const bundleInputRef = useRef<HTMLInputElement | null>(null);
  const [presetId, setPresetId] = useState<PerspectiveGuidePresetOptionId>(
    "two-point-curvilinear",
  );

  const safeBaseName = (
    props.doc.title.trim().replace(/[^\w가-힣-]+/gu, "-") || "toonstudio-cut"
  ).slice(0, 120);

  const handleExportCssClassPalette = (): void => {
    try {
      const paletteDoc = buildWorkbenchPaletteDocument(
        props.doc.title,
        props.moodId,
        props.selectedColorHex,
      );
      const exported = exportCssClassPalette(paletteDoc);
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
      const paletteDoc = buildWorkbenchPaletteDocument(
        props.doc.title,
        props.moodId,
        props.selectedColorHex,
      );
      const serialized = serializeStudioCollabPaletteRecipeBundleJson({
        documentId: props.doc.documentId,
        documentTitle: props.doc.title,
        palette: paletteDoc,
        layerRecipes: props.layerRecipes,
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
          `서명된 협업 팔레트·레시피·권리 번들(${serialized.exportedColorCount}색 · 레시피 ${serialized.exportedRecipeCount}건 · 서명 ${serialized.integrityDigestHex.slice(0, 8)}${rightsSuffix})을 내보냈어요.`,
          `Exported signed collab palette & recipe bundle (${serialized.exportedColorCount} colors).`,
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

  const handleImportCollabBundle = async (file: File): Promise<void> => {
    if (importBusy.current || props.locked || props.hydrating) return;
    importBusy.current = true;
    const issued = props;
    const guard = captureLayeredStageStorageGuard(() => {
      if (!mounted.current || current.current.actorId !== issued.actorId || current.current.doc !== issued.doc) {
        throw new Error(bt("현재 계정이나 원고가 바뀌어 협업 번들 가져오기를 중단했어요.", "The account or document changed. Collab import was stopped."));
      }
    });
    try {
      const rawJson = await file.text();
      guard.assertCurrent();
      const restored = await importStudioCollabPaletteRecipeBundleJson(rawJson, {
        actorId: props.actorId,
        persistToDocumentId: props.doc.documentId,
        assertCurrent: guard.assertCurrent,
      });
      guard.assertCurrent();
      const mergedRecipes: LayerComfyRecipeMap = {
        ...props.layerRecipes,
        ...restored.layerRecipes,
      };
      props.onRestoreRecipes(mergedRecipes);
      const firstSwatch = restored.palette.colors[0];
      if (firstSwatch) {
        props.onSelectColorHex(normalizeSixDigitHex(firstSwatch.hex));
      }
      const blockedCount = restored.rightsBlockedLayerIds.length;
      props.onNotice(
        bt(
          `협업 번들 검증 복원 완료: 팔레트 ${restored.palette.colors.length}색 · 레시피 ${Object.keys(restored.layerRecipes).length}건${
            blockedCount > 0
              ? ` (상업 권리 미검증 레이어 ${blockedCount}개 포함)`
              : " (상업 권리·무결성 통과)"
          }.`,
          `Restored signed collab bundle (${restored.palette.colors.length} colors).`,
        ),
      );
    } catch (cause) {
      if (!mounted.current) return;
      if (cause instanceof StudioCollabBundleImportError) {
        props.onError(describeCollabBundleErrorKo(cause.code));
        return;
      }
      props.onError(
        cause instanceof Error
          ? cause.message
          : bt("협업 번들을 복원하지 못했어요.", "Could not restore collab bundle."),
      );
    } finally {
      importBusy.current = false;
    }
  };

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
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        data-testid="layered-export-css-class-palette-btn"
        className={props.buttonClass}
        disabled={props.hydrating}
        onClick={handleExportCssClassPalette}
      >
        <FileCode2 size={14} aria-hidden="true" />
        {bt(".css 팔레트 저장", "Export .css palette")}
      </button>
      <button
        type="button"
        data-testid="layered-export-collab-bundle-btn"
        className={props.buttonClass}
        disabled={props.hydrating}
        onClick={handleExportCollabBundle}
      >
        <Download size={14} aria-hidden="true" />
        {bt("협업 팔레트·권리 번들 저장", "Export signed collab bundle")}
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
            void handleImportCollabBundle(file);
          }
        }}
      />
      <button
        type="button"
        data-testid="layered-import-collab-bundle-btn"
        className={props.buttonClass}
        disabled={props.locked}
        onClick={() => bundleInputRef.current?.click()}
      >
        <ShieldCheck size={14} aria-hidden="true" />
        <FileUp size={13} aria-hidden="true" />
        {bt("협업 번들 검증 복원", "Restore signed collab bundle")}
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
    </div>
  );
}
