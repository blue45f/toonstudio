import {
  buildCreatorMarketplaceProceduralRecord,
  CREATOR_MARKETPLACE_PROCEDURAL_RECIPES,
} from "@toonstudio/contracts/creator-marketplace-procedural-recipes";
import { describe, expect, it } from "vitest";

import { projectCreatorMarketplaceRecordToStudioPack } from "../workspace/community-marketplace";
import { resolveStudioCreatorBundledCatalogTarget, validateStudioCreatorPack } from "../studio-creator-pack-runtime";
import {
  inspectStudioMarketplaceProceduralRecord,
  validateStudioMarketplaceProceduralPack,
} from "./studio-marketplace-procedural-reference";

import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

const recipe = CREATOR_MARKETPLACE_PROCEDURAL_RECIPES[0]!;
const record = buildCreatorMarketplaceProceduralRecord(recipe);

function project(): StudioCreatorPackDefinition {
  const projected = projectCreatorMarketplaceRecordToStudioPack(record);
  if (!projected.pack) throw new Error(projected.reason);
  return projected.pack;
}

describe("마켓 절차형 소재의 서버 출처와 내용 검증", () => {
  it.each(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES)("$key: 실제 투영·팩 검증을 통과하고 같은 recipe 하나로 해석한다", (entry) => {
    const candidate = buildCreatorMarketplaceProceduralRecord(entry);
    expect(inspectStudioMarketplaceProceduralRecord(candidate)).toBeNull();
    const projected = projectCreatorMarketplaceRecordToStudioPack(candidate);
    expect(projected.pack).not.toBeNull();
    if (!projected.pack) throw new Error(projected.reason);
    expect(validateStudioCreatorPack(projected.pack).valid).toBe(true);
    expect(resolveStudioCreatorBundledCatalogTarget(projected.pack)).toEqual({
      status: "supported", target: { kind: "bg3d-procedural-catalog", runtimeRef: entry.recipeId },
    });
  });

  it.each([
    ["release ID", (value: CreatorMarketplaceResourceRecord) => { value.id = "00000000-0000-4000-8000-000000000099"; }],
    ["package ID", (value: CreatorMarketplaceResourceRecord) => { value.packageId = "copy/pose"; }],
    ["publisher", (value: CreatorMarketplaceResourceRecord) => { value.publisher.id = "copied-publisher"; }],
    ["resource kind", (value: CreatorMarketplaceResourceRecord) => { value.kind = "3d-asset"; }],
    ["manifest hash", (value: CreatorMarketplaceResourceRecord) => { value.manifestHash = "0".repeat(64); }],
    ["manifest bytes", (value: CreatorMarketplaceResourceRecord) => { value.manifestByteSize = 100_000; }],
    ["provenance", (value: CreatorMarketplaceResourceRecord) => {
      value.provenance = { origin: "permissive", authoredByPublisher: false, sourceName: "copied", sourceUrl: "https://example.test/copied", sourceLicenseUrl: "https://example.test/license" };
    }],
    ["preview source", (value: CreatorMarketplaceResourceRecord) => { value.previewRef = "other-model"; }],
    ["entry hash", (value: CreatorMarketplaceResourceRecord) => {
      const delivery = value.entries[0]!.delivery;
      if (delivery.mode !== "builtin-ref") delivery.sha256 = "0".repeat(64);
    }],
    ["extra entry", (value: CreatorMarketplaceResourceRecord) => { value.entries.push(structuredClone(value.entries[0]!)); }],
    ["unknown recipe", (value: CreatorMarketplaceResourceRecord) => {
      const delivery = value.entries[0]!.delivery;
      if (delivery.mode !== "builtin-ref") delivery.payload.definition.recipeId = "market-procedural/unknown";
    }],
    ["unapproved parameters", (value: CreatorMarketplaceResourceRecord) => {
      const delivery = value.entries[0]!.delivery;
      if (delivery.mode !== "builtin-ref") delivery.payload.definition.parameters = { scale: 999 };
    }],
    ["oversized payload", (value: CreatorMarketplaceResourceRecord) => {
      const delivery = value.entries[0]!.delivery;
      if (delivery.mode !== "builtin-ref") delivery.payload.definition.parameters = { source: "x".repeat(70_000) };
    }],
  ] as const)("%s가 다른 복제는 공통 수신 단계에서 거절한다", (_label, mutate) => {
    const candidate = structuredClone(record);
    mutate(candidate);
    expect(inspectStudioMarketplaceProceduralRecord(candidate)).toBeTruthy();
    expect(projectCreatorMarketplaceRecordToStudioPack(candidate).status).toBe("unsupported");
  });

  it("투영 후에도 source release·publisher·package와 fingerprint를 다시 검증한다", () => {
    const original = project();
    const candidates: StudioCreatorPackDefinition[] = [
      { ...original, marketplaceSource: undefined },
      { ...original, marketplaceSource: { ...original.marketplaceSource!, releaseId: "copied-release" } },
      { ...original, marketplaceSource: { ...original.marketplaceSource!, publisherId: "copied-publisher" } },
      { ...original, marketplaceSource: { ...original.marketplaceSource!, packageId: "copied-package" } },
      { ...original, metadata: { ...original.metadata, packageFingerprint: "0".repeat(64) } },
      { ...original, metadata: { ...original.metadata, origin: "permissive" } },
    ];
    for (const candidate of candidates) {
      expect(validateStudioMarketplaceProceduralPack(candidate, candidate.entries[0]!)).not.toHaveLength(0);
      expect(resolveStudioCreatorBundledCatalogTarget(candidate).status).toBe("unsupported");
    }
  });

  it("기존 미등록 일반 상품을 새 레지스트리 상품으로 오인하지 않는다", () => {
    const ordinary = structuredClone(record);
    ordinary.id = "00000000-0000-4000-8000-000000000099";
    ordinary.packageId = "ordinary/preset";
    const delivery = ordinary.entries[0]!.delivery;
    if (delivery.mode !== "builtin-ref") delivery.payload.definition.recipeId = "ordinary-preset";
    expect(inspectStudioMarketplaceProceduralRecord(ordinary)).toBeNull();
  });
});
