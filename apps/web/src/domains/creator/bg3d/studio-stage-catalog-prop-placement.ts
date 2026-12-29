import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import type { StudioBg3dEssentialAssetEntry } from "./studio-bg3d-essential-pose-prop-catalog";
import type { StudioBg3dModelImportActions } from "./studio-bg3d-editor-model-import-actions";
import { captureStudioBg3dOpeningCamera, type StudioBg3dOpeningCameraHost } from "./studio-bg3d-opening-camera";
import type { StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { readStudioBg3dTemplateStaticModelWorldBounds } from "./studio-bg3d-template-organizer-bounds";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { captureStageFloorPropImport } from "./studio-stage-companion-placement";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { useI18n } from "@/shared/lib/i18n";

export type StudioCatalogPropHost = Parameters<typeof captureStageFloorPropImport>[0];

/** 요소에서 새 장면을 여는 순간을 기록하고, 파일 검증과 실제 배치가 끝난 뒤 구도를 계산한다. */
export function captureStageCatalogPropCamera(host: StudioBg3dOpeningCameraHost) {
  const readOpening = captureStudioBg3dOpeningCamera(host, { allowFirstMount: true });
  if (!readOpening) return;
  return (entry: StudioStageActorCatalogEntry): StudioStageInitialCamera | undefined => {
    if (entry.kind !== "stage-prop" || entry.rightsLicenseTier !== "CC0-1.0" || !entry.besideCast) return;
    // 위에서 약 30도로 내려다봐 상판과 앞면이 함께 보인다. 카메라 거리만 실측 경계에 맞춘다.
    const angle = { position: [0.65, 0.7, 1], target: [0, 0, 0], fovDegrees: 36 } as const;
    return {
      ...angle,
      fitArrivingFloorProp(model, cached) {
        if (cached.record.contentHash !== "sha256:" + entry.sha256 || cached.record.byteSize !== entry.byteLength) return null;
        const opening = readOpening(host);
        if (!opening) return null;
        const bounds = readStudioBg3dTemplateStaticModelWorldBounds(cached.root, model);
        if (!bounds) return null;
        const { frame, crop } = opening;
        return fitStudioBg3dCameraToBounds({
          camera: { ...frame.view, ...angle }, bounds, viewportAspect: frame.viewportAspect, exportAspectRatio: crop,
          // 물체 아래쪽의 이동 핸들과 좁은 화면 양옆에 여백을 둔다.
          padding: 1.45, minimumRadius: 0.02,
        });
      },
    };
  };
}

/** 요소와 프리셋에서도 장면 검색과 같은 빈자리 검사와 원고 변경 직전 재검사를 거친다. */
export async function placeStageCatalogProp(
  host: StudioCatalogPropHost,
  importFiles: StudioBg3dModelImportActions["importModelFiles"],
  file: File,
  asset: StudioBg3dEssentialAssetEntry,
  signal: AbortSignal,
  camera?: ReturnType<typeof captureStageCatalogPropCamera>,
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
  const guard: [camera?: StudioStageInitialCamera, replacement?: undefined, isCurrent?: () => boolean] =
    placement && entry ? [camera?.(entry), undefined, placement.isCurrent] : [];
  return importFiles([file], {
    status: "public-domain", licenseName: asset.license, commercialUse: true, attributionRequired: false,
  }, signal, entry?.mount ?? asset.mount ?? "free", [{
    classification: "prop", label,
    ...(placement?.positionOffset && { position: placement.positionOffset }),
    ...(placement?.rotationYRadians !== undefined && { rotationYRadians: placement.rotationYRadians }),
  }], ...guard);
}
