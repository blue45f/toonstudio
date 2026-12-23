import { existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { buildCreatorMarketplaceProceduralRecord, CREATOR_MARKETPLACE_PROCEDURAL_RECIPES } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";
import { describe, expect, it } from "vitest";

import modelFiles from "./market-model-files.json";
import shapes from "./market-scene-shapes.json";
import { clampTurntablePitch, normalizeTurntableYaw, resolveMarketTurntableSource } from "./market-turntable-source";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

const [corridor] = CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.filter((recipe) => recipe.key === "space/scifi-corridor");

describe("돌려 볼 수 있는 소재 고르기", () => {
  it("공식 3D 세트마다 실제 도형 자료가 있다", () => {
    expect(Object.keys(shapes).sort()).toEqual(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.map((recipe) => recipe.recipeId).sort());
    for (const rows of Object.values(shapes)) {
      expect(rows.length).toBeGreaterThan(5);
      for (const row of rows) expect(row).toHaveLength(11);
    }
  });

  it("공식 3D 세트는 자기 모양을 가리킨다", () => {
    expect(resolveMarketTurntableSource(buildCreatorMarketplaceProceduralRecord(corridor)))
      .toEqual({ kind: "shapes", recipeId: "market-procedural/space/scifi-corridor" });
  });

  it("검증된 3D 모델은 실제 파일을 가리킨다", () => {
    const record = {
      ...buildCreatorMarketplaceProceduralRecord(corridor), kind: "3d-asset",
      entries: [{ id: "chair", kind: "3d-asset", name: "의자", delivery: { mode: "builtin-ref", runtimeRef: "studio-3d-asset:cc0/polyhaven-rockingchair-01", byteSize: 0, sha256: "a".repeat(64) } }],
    } as unknown as CreatorMarketplaceResourceRecord;
    const source = resolveMarketTurntableSource(record);
    expect(source?.kind).toBe("glb");
    expect(source?.kind === "glb" && source.url.endsWith(".glb")).toBe(true);
  });

  it("모델 표의 파일과 크기는 실제 배포 파일과 같다", () => {
    const root = fileURLToPath(new URL("../../../../public/assets/studio/cc0-20260906/", import.meta.url));
    for (const [id, [file, bytes]] of Object.entries(modelFiles as unknown as Record<string, [string, number]>)) {
      expect(statSync(`${root}assets/${id}/${file}`).size, id).toBe(bytes);
      expect(existsSync(`${root}previews/${id}.png`), id).toBe(true);
    }
  });

  it("모양을 모르는 소재는 다른 도형으로 대신하지 않는다", () => {
    const record = {
      ...buildCreatorMarketplaceProceduralRecord(corridor), kind: "3d-asset",
      entries: [{ id: "x", kind: "3d-asset", name: "모름", delivery: { mode: "builtin-ref", runtimeRef: "studio-3d-asset:unknown", byteSize: 0, sha256: "a".repeat(64) } }],
    } as unknown as CreatorMarketplaceResourceRecord;
    expect(resolveMarketTurntableSource(record)).toBeNull();
  });

  it("각도를 한 바퀴와 위아래 한계 안으로 맞춘다", () => {
    expect(normalizeTurntableYaw(-10)).toBe(350);
    expect(normalizeTurntableYaw(725)).toBe(5);
    expect(clampTurntablePitch(90)).toBe(45);
    expect(clampTurntablePitch(-90)).toBe(-25);
  });
});
