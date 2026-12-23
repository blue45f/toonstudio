import { CREATOR_MARKETPLACE_PROCEDURAL_RECIPE_PREFIX } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";

import modelFiles from "./market-model-files.json";
import { recipePreviewData } from "./market-preview";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { findStudioMarketplaceCc0Asset, studioCc0AssetUrl } from "@/domains/creator/public/marketplace-asset-access";

export type MarketTurntableMode = "solid" | "wireframe" | "toon-line";
export type MarketTurntableLight = "front" | "rim" | "dramatic";

export interface MarketTurntableView {
  readonly yaw: number;
  readonly pitch: number;
  readonly zoom: number;
  readonly mode: MarketTurntableMode;
  readonly light: MarketTurntableLight;
  /** 카메라를 가리는 벽과 천장을 걷고 안쪽을 보인다. */
  readonly cutaway: boolean;
}

export type MarketTurntableSource =
  | { readonly kind: "shapes"; readonly recipeId: string }
  | { readonly kind: "glb"; readonly url: string; readonly poster: string; readonly bytes: number };

export const MARKET_TURNTABLE_START: MarketTurntableView = Object.freeze({
  yaw: 35, pitch: 18, zoom: 100, mode: "solid", light: "front", cutaway: true,
});

export type MarketModelFile = Omit<Extract<MarketTurntableSource, { kind: "glb" }>, "kind">;

/** 참조가 가리키는 배포 모델 파일. 검수 목록에 없으면 null. */
export function findMarketModelFile(reference: string): MarketModelFile | null {
  const asset = findStudioMarketplaceCc0Asset(reference);
  if (asset?.kind === "model" && asset.previewPath) {
    return { url: studioCc0AssetUrl(asset.path), poster: studioCc0AssetUrl(asset.previewPath), bytes: asset.bytes };
  }
  const id = /^studio-3d-asset:cc0\/([a-z0-9-]+)$/u.exec(reference)?.[1];
  const row = id && Object.hasOwn(modelFiles, id) ? (modelFiles as unknown as Readonly<Record<string, readonly [string, number]>>)[id] : null;
  return row ? { url: studioCc0AssetUrl(`assets/${id}/${row[0]}`), poster: studioCc0AssetUrl(`previews/${id}.png`), bytes: row[1] } : null;
}

/** 실제 모양이 있는 소재만 돌려 볼 수 있다. 모르는 소재를 다른 도형으로 대신하지 않는다. */
export function resolveMarketTurntableSource(record: CreatorMarketplaceResourceRecord): MarketTurntableSource | null {
  const recipe = recipePreviewData(record)?.[0];
  if (!recipe) return null;
  const model = findMarketModelFile(recipe.runtimeRef ?? recipe.recipeId);
  if (model) return { kind: "glb", ...model };
  return recipe.recipeId.startsWith(CREATOR_MARKETPLACE_PROCEDURAL_RECIPE_PREFIX)
    ? { kind: "shapes", recipeId: recipe.recipeId }
    : null;
}

export function normalizeTurntableYaw(degrees: number): number {
  return ((Math.round(degrees) % 360) + 360) % 360;
}

export function clampTurntablePitch(degrees: number): number {
  return Math.min(45, Math.max(-25, Math.round(degrees)));
}
