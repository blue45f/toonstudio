import type { StudioBg3dEssentialAssetEntry } from "./studio-bg3d-essential-pose-prop-catalog";
import type { StudioBg3dModelImportActions } from "./studio-bg3d-editor-model-import-actions";
import { captureStageFloorPropImport } from "./studio-stage-companion-placement";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { useI18n } from "@/shared/lib/i18n";

export type StudioCatalogPropHost = Parameters<typeof captureStageFloorPropImport>[0];

/** 요소와 프리셋에서도 장면 검색과 같은 빈자리 검사와 원고 변경 직전 재검사를 거친다. */
export async function placeStageCatalogProp(
  host: StudioCatalogPropHost,
  importFiles: StudioBg3dModelImportActions["importModelFiles"],
  file: File,
  asset: StudioBg3dEssentialAssetEntry,
  signal: AbortSignal,
) {
  if (signal.aborted) return false;
  const entry = findStageCatalogProp(asset.id);
  const label = useI18n.getState().lang === "en" ? asset.labelEn : asset.labelKo;
  const placement = entry && captureStageFloorPropImport(host, [{ entry }], true);
  if (placement === null) {
    throw new Error(useI18n.getState().lang === "en"
      ? "Wait for the models to load and make room beside the character."
      : "모델을 다 불러온 뒤 인물 곁에 빈자리를 마련하고 다시 골라 주세요.");
  }
  const guard = placement ? [undefined, undefined, placement.isCurrent] as const : [] as const;
  return importFiles([file], {
    status: "public-domain", licenseName: asset.license, commercialUse: true, attributionRequired: false,
  }, signal, entry?.mount ?? asset.mount ?? "free", [{
    classification: "prop", label,
    ...(placement?.positionOffset && { position: placement.positionOffset }),
    ...(placement?.rotationYRadians !== undefined && { rotationYRadians: placement.rotationYRadians }),
  }], ...guard);
}
