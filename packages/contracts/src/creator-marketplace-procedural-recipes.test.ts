import { describe, expect, it } from "vitest";

import {
  buildCreatorMarketplaceProceduralRecord,
  CREATOR_MARKETPLACE_PROCEDURAL_RECIPES,
  findCreatorMarketplaceProceduralRecipe,
} from "./creator-marketplace-procedural-recipes";
import {
  canonicalizeCreatorMarketplaceJson,
  CreatorMarketplaceResourceManifestSchema,
  CreatorMarketplaceResourceRecordSchema,
} from "./creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "./creator-marketplace-starter-catalog";
import { sha256HexPortable } from "./sha256-portable";

function canonicalHash(value: unknown): string {
  return sha256HexPortable(new TextEncoder().encode(canonicalizeCreatorMarketplaceJson(value)));
}

describe("승인된 마켓 절차형 레시피", () => {
  it("실제 포즈 8종·공간 8종·조합 장면 1종을 고유한 신규 릴리스로 제공한다", () => {
    expect(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES).toHaveLength(17);
    for (const [category, count] of [["pose", 8], ["space", 8], ["scene", 1]] as const) {
      expect(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.filter((recipe) => recipe.category === category)).toHaveLength(count);
    }
    for (const field of ["recipeId", "packageId", "releaseId"] as const) {
      expect(new Set(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.map((recipe) => recipe[field])).size).toBe(17);
    }
    expect(new Set(CREATOR_MARKETPLACE_STARTER_RECORDS.map((record) => record.id)).size)
      .toBe(CREATOR_MARKETPLACE_STARTER_RECORDS.length);
  });

  it.each(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES)("$key: 스키마 정규화 뒤 매니페스트·payload 해시와 바이트가 일치한다", (recipe) => {
    const record = buildCreatorMarketplaceProceduralRecord(recipe);
    const {
      id: _id, publisher: _publisher, createdAt: _createdAt, updatedAt: _updatedAt,
      isOwner: _isOwner, access: _access, catalog: _catalog,
      manifestHash, manifestByteSize, ...publicManifest
    } = record;
    const manifest = CreatorMarketplaceResourceManifestSchema.parse({ ...publicManifest, rightsConfirmed: true });
    expect(canonicalHash(manifest)).toBe(manifestHash);
    expect(new TextEncoder().encode(canonicalizeCreatorMarketplaceJson(manifest)).byteLength).toBe(manifestByteSize);
    expect(CreatorMarketplaceResourceRecordSchema.parse(JSON.parse(JSON.stringify(record)))).toEqual(record);
    expect(new Set(record.tags).size).toBe(record.tags.length);
    expect(record.entries).toHaveLength(1);
    const delivery = record.entries[0]!.delivery;
    expect(delivery.mode).toBe("procedural-recipe");
    if (delivery.mode === "builtin-ref") throw new Error("단일 recipe payload가 필요해요.");
    expect(delivery.payload.definition).toEqual({ recipeId: recipe.recipeId });
    expect(canonicalHash(delivery.payload)).toBe(delivery.sha256);
    expect(new TextEncoder().encode(canonicalizeCreatorMarketplaceJson(delivery.payload)).byteLength).toBe(delivery.byteSize);
    expect(record.compatibility.engines).toEqual(["webgl2", "webgpu", "three"]);
  });

  it("기존 17개 절차형 레시피 이외의 스타터 레코드도 모두 고유 ID와 정본 스키마를 유지한다", () => {
    const addedIds = new Set(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.map((recipe) => recipe.releaseId));
    const others = CREATOR_MARKETPLACE_STARTER_RECORDS.filter((record) => !addedIds.has(record.id));
    expect(others.length).toBeGreaterThanOrEqual(143);
    expect(new Set(others.map((record) => record.id)).size).toBe(others.length);
    for (const record of others) {
      expect(CreatorMarketplaceResourceRecordSchema.safeParse(record).success).toBe(true);
    }
  });

  it("미등록·대소문자 변형·임의 파라미터 참조를 실행 가능한 recipe로 해석하지 않는다", () => {
    for (const reference of ["", "market-procedural/unknown", "market-procedural/pose/RUNNING", "market-procedural/pose/running?scale=999"])
      expect(findCreatorMarketplaceProceduralRecipe(reference)).toBeNull();
    const recipe = CREATOR_MARKETPLACE_PROCEDURAL_RECIPES[0]!;
    expect(Object.isFrozen(recipe)).toBe(true);
    expect(Object.isFrozen(recipe.placements[0]?.origin)).toBe(true);
  });
});
