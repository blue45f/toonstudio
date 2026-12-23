import {
  findCreatorMarketplaceOfficial3dRecipeByRecord,
  findCreatorMarketplaceOfficial3dRecipeByRef,
} from "@toonstudio/contracts/creator-marketplace-official-3d-recipes";

import type { StudioCreatorPackDefinition, StudioCreatorPackEntry } from "../workspace/creator-pack-catalog";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

export function isOfficialStarter3dMarketplaceRecord(
  record: Pick<CreatorMarketplaceResourceRecord, "id" | "publisher" | "packageId" | "kind">,
): boolean {
  return (
    findCreatorMarketplaceOfficial3dRecipeByRecord(
      record.id,
      record.publisher.id,
      record.packageId,
      record.kind,
    ) !== null
  );
}

export function validateStudioMarketplaceOfficial3dPack(
  pack: StudioCreatorPackDefinition,
  entry: StudioCreatorPackEntry,
): boolean {
  if (entry.delivery.mode !== "builtin-ref" || pack.entries.length !== 1) return false;
  const source = pack.marketplaceSource;
  if (!source || source.schema !== "creator-marketplace-resource-v1") return false;
  const recipe = findCreatorMarketplaceOfficial3dRecipeByRecord(
    source.releaseId,
    source.publisherId,
    source.packageId,
    pack.resourceKind,
  );
  return recipe !== null && recipe.runtimeRef === entry.delivery.runtimeRef;
}

export function resolveOfficialStarter3dRecipeFromPack(
  pack: StudioCreatorPackDefinition,
  runtimeRef: string,
) {
  const source = pack.marketplaceSource;
  if (!source || source.schema !== "creator-marketplace-resource-v1") return null;
  const byRecord = findCreatorMarketplaceOfficial3dRecipeByRecord(
    source.releaseId,
    source.publisherId,
    source.packageId,
    pack.resourceKind,
  );
  if (!byRecord) return null;
  const byRef = findCreatorMarketplaceOfficial3dRecipeByRef(runtimeRef);
  return byRef && byRef.resourceId === byRecord.resourceId ? byRef : null;
}
