/**
 * Creator 도메인이 다른 도메인(마켓 등)에 공개하는 CC0/마켓플레이스 에셋 접근 경계.
 *
 * market 도메인 컴포넌트가 creator 내부 모듈을 깊게 import 하던 레거시를
 * 공개 경계 하나로 모은다. 내부 구현은 creator에 남고, 소비자는 이 파일만 본다.
 */

export { inspectStudioMarketplaceProceduralRecord } from "../bg3d/studio-marketplace-procedural-reference";
export {
  studioMarketplaceCc0EntrySourceMatches,
} from "../assets/marketplace-cc0-provenance";
export {
  findStudioMarketplaceCc0Asset,
  studioMarketplaceCc0Reference,
} from "../studio-marketplace-cc0-catalog";
export {
  findGeneratedStudio2dAsset,
} from "../workspace/studio-2d-generated-backgrounds";
export {
  studioCc0AssetUrl,
  type StudioCc0Asset,
} from "../assets/cc0-asset-delivery";
export {
  findStudioOriginalFreeAsset,
  STUDIO_ORIGINAL_FREE_ASSETS,
} from "../workspace/original-free-asset-packs";
export {
  STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID,
} from "../bg3d/studio-bg3d-procedural-starter-pack";
export {
  resolveStudioMarketplaceCc0Entry,
} from "../assets/marketplace-cc0-assets";
export {
  resolveStudioMarketplaceAssetPreview,
  type StudioMarketplaceAssetPreview,
} from "../assets/marketplace-preview";
export {
  STUDIO_MARKETPLACE_CC0_ASSETS,
} from "../assets/marketplace-cc0-catalog.generated";
