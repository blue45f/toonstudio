import { createStudioCc0ImageRecord, type StudioCc0Asset } from "../assets/cc0-asset-delivery";
import { createStudioOriginalFreeAssetRecord, type StudioOriginalFreeAsset } from "./original-free-asset-packs";
import type { StudioAsset } from "../assets/asset-library";

export type StudioCommunityImageAsset = StudioOriginalFreeAsset | StudioCc0Asset;

export async function createStudioCommunityMarketplaceAssetRecord(
  asset: StudioCommunityImageAsset,
  signal?: AbortSignal,
): Promise<StudioAsset> {
  signal?.throwIfAborted();
  if ("svg" in asset) return createStudioOriginalFreeAssetRecord(asset);
  return createStudioCc0ImageRecord(asset, signal);
}
