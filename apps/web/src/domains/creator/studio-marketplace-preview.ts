import { studioCc0AssetUrl } from "./studio-cc0-asset-delivery";
import { findGeneratedStudio2dAsset } from "./studio-2d-generated-backgrounds";
import { findStudioMarketplaceCc0Asset as findRegisteredStudioMarketplaceCc0Asset } from "./studio-marketplace-cc0-assets";
import { findStudioMarketplaceCc0Asset, resolveStudioMarketplaceCc0Model } from "./studio-marketplace-cc0-registry";
import { createStudioOriginalFreeAssetRecord, findStudioOriginalFreeAsset } from "./studio-original-free-asset-packs";

export interface StudioMarketplaceAssetPreview {
  readonly src: string;
  readonly name: string;
  readonly caption: string;
}

export function resolveStudioMarketplaceAssetPreview(runtimeRef: string): StudioMarketplaceAssetPreview | null {
  const model = resolveStudioMarketplaceCc0Model(runtimeRef);
  if (model?.previewPath) return {
    src: studioCc0AssetUrl(model.previewPath), name: model.name,
    caption: "이 GLB를 렌더링한 미리보기예요. 회전, 확대, 모델 배치는 Studio에서 확인하세요.",
  };
  const registeredCc0 = findRegisteredStudioMarketplaceCc0Asset(runtimeRef);
  if (registeredCc0 && registeredCc0.kind !== "model") return {
    src: studioCc0AssetUrl(registeredCc0.path), name: registeredCc0.name,
    caption: `${registeredCc0.width}×${registeredCc0.height}px 실제 원본 · ${registeredCc0.provider} · CC0`,
  };
  const id = runtimeRef.startsWith("studio-asset:") ? runtimeRef.slice("studio-asset:".length) : runtimeRef;
  const original = findStudioOriginalFreeAsset(id);
  if (original) return {
    src: createStudioOriginalFreeAssetRecord(original).dataUrl, name: original.name,
    caption: "Studio에 실제로 들어가는 SVG 원본이에요.",
  };
  const generated = findGeneratedStudio2dAsset(id);
  if (generated) return {
    src: generated.src,
    name: generated.title,
    caption: `${generated.width}×${generated.height}px · 전체 프레임 시각 검수 완료 · ToonStudio 1차 AI 생성 배경`,
  };
  const cc0 = findStudioMarketplaceCc0Asset(id);
  return cc0 && cc0.kind !== "model" ? {
    src: studioCc0AssetUrl(cc0.path), name: cc0.name,
    caption: `${cc0.width}×${cc0.height}px 실제 원본 · ${cc0.provider} · CC0`,
  } : null;
}
