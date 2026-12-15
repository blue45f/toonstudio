import {
  buildCreatorMarketplaceProceduralRecord,
  CREATOR_MARKETPLACE_PROCEDURAL_PACKAGE_PREFIX,
  CREATOR_MARKETPLACE_PROCEDURAL_RECIPE_PREFIX,
  CREATOR_MARKETPLACE_PROCEDURAL_RECIPES,
  findCreatorMarketplaceProceduralRecipe,
} from "@toonstudio/contracts/creator-marketplace-procedural-recipes";

import type { StudioCreatorPackDefinition, StudioCreatorPackEntry } from "../workspace/creator-pack-catalog";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { canonicalizeCreatorMarketplaceJson } from "@/shared/lib/creator-marketplace-resource-contract";

const SOURCE_ISSUE = "승인된 절차형 소재의 릴리스·출처·내용이 서로 맞지 않아요.";
const MANIFEST_FIELDS = [
  "schemaVersion", "packageId", "name", "description", "kind", "resourceVersion",
  "minimumStudioVersion", "tags", "license", "attributionText", "containsAi",
  "provenance", "compatibility", "entries",
] as const;

function entryReference(entry: CreatorMarketplaceResourceRecord["entries"][number]): string | null {
  if (entry.delivery.mode === "builtin-ref") return entry.delivery.runtimeRef;
  const recipeId = entry.delivery.payload.definition.recipeId;
  return typeof recipeId === "string" ? recipeId : null;
}

/** 알려진 recipe를 다른 계정·종류·출처·payload로 재포장해 실행하지 못하게 한다. */
export function inspectStudioMarketplaceProceduralRecord(
  record: CreatorMarketplaceResourceRecord,
): string | null {
  const references = record.entries.map(entryReference);
  const belongsToRegistry = record.packageId.startsWith(CREATOR_MARKETPLACE_PROCEDURAL_PACKAGE_PREFIX)
    || references.some((reference) => reference?.startsWith(CREATOR_MARKETPLACE_PROCEDURAL_RECIPE_PREFIX))
    || CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.some((recipe) => recipe.releaseId === record.id);
  if (!belongsToRegistry) return null;
  const recipe = references.length === 1 && references[0]
    ? findCreatorMarketplaceProceduralRecipe(references[0]) : null;
  if (!recipe) return SOURCE_ISSUE;
  const expected = buildCreatorMarketplaceProceduralRecord(recipe);
  if (record.id !== expected.id || record.publisher.id !== expected.publisher.id
    || record.manifestHash !== expected.manifestHash || record.manifestByteSize !== expected.manifestByteSize
    || record.previewRef !== expected.previewRef || record.releaseNotes !== expected.releaseNotes) {
    return SOURCE_ISSUE;
  }
  return MANIFEST_FIELDS.every((key) =>
    canonicalizeCreatorMarketplaceJson(record[key]) === canonicalizeCreatorMarketplaceJson(expected[key]))
    ? null : SOURCE_ISSUE;
}

/** 투영 이후에도 실제 서버 출처와 단일 승인 항목의 정체성을 다시 확인한다. */
export function validateStudioMarketplaceProceduralPack(
  pack: StudioCreatorPackDefinition,
  entry: StudioCreatorPackEntry,
): string[] {
  if (entry.delivery.mode !== "builtin-ref") return [SOURCE_ISSUE];
  const recipe = findCreatorMarketplaceProceduralRecipe(entry.delivery.runtimeRef);
  if (!recipe) return ["알 수 없는 내장 3D 팩 참조예요."];
  const expected = buildCreatorMarketplaceProceduralRecord(recipe);
  const source = pack.marketplaceSource;
  return pack.resourceKind === "3d-preset" && pack.metadata.kind === "3d-preset"
    && pack.entries.length === 1 && entry.kind === "3d-preset"
    && entry.id === expected.entries[0]?.id && entry.name === expected.name
    && source?.schema === "creator-marketplace-resource-v1"
    && source.releaseId === expected.id && source.packageId === expected.packageId
    && source.publisherId === expected.publisher.id && pack.metadata.creator.id === expected.publisher.id
    && pack.metadata.packageFingerprint === expected.manifestHash
    && pack.metadata.version === expected.resourceVersion
    && pack.metadata.origin === "original-handmade" && pack.metadata.license.id === expected.license
    ? [] : [SOURCE_ISSUE];
}
