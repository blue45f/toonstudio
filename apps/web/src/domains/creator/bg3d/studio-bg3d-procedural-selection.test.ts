import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getStudioBg3dProceduralMaturity, listStudioBg3dProceduralSelections } from "./studio-bg3d-procedural-selection";
import { STUDIO_BG3D_PROCEDURAL_STARTER_ASSETS, getStudioBg3dProceduralStarterAsset } from "./studio-bg3d-procedural-starter-pack";

describe("절차형 소재의 신규 선택과 기존 원본 보존", () => {
  it("기본 선택은 상세 조립 초안만 제공하며 41종 기존 블록아웃은 명시적으로 열어야 한다", () => {
    expect(STUDIO_BG3D_PROCEDURAL_STARTER_ASSETS).toHaveLength(41);
    expect(listStudioBg3dProceduralSelections()).toHaveLength(3);
    expect(listStudioBg3dProceduralSelections(true)).toHaveLength(44);
    for (const item of listStudioBg3dProceduralSelections()) expect(getStudioBg3dProceduralMaturity(item.id)).toBe("detail-draft");
    for (const original of STUDIO_BG3D_PROCEDURAL_STARTER_ASSETS) {
      expect(getStudioBg3dProceduralMaturity(original.id)).toBe("blockout");
      expect(getStudioBg3dProceduralStarterAsset(original.id)).toBe(original);
      expect(original.parts.every((part) => part.materialOverride === undefined)).toBe(true);
    }
  });

  it("모르는 ID를 검수된 소재로 승격하지 않는다", () => {
    expect(getStudioBg3dProceduralMaturity("unknown-high-quality")).toBeNull();
    expect(getStudioBg3dProceduralStarterAsset("unknown-high-quality")).toBeNull();
  });

  it("기존 41종의 ID와 전체 파츠 데이터는 기존 원본과 바이트 단위로 같다", () => {
    const original = JSON.stringify(STUDIO_BG3D_PROCEDURAL_STARTER_ASSETS.map((entry) => ({ id: entry.id, parts: entry.parts })));
    // 작업 기준 f126d07d의 원본 배열에서 계산했다. 신규 선택 UI와 원본 형상을 분리한다.
    expect(createHash("sha256").update(original).digest("hex")).toBe("6a37c384e5125b40e944b7927d42b57d114d35073f385d2f4b7d4b69be1e7d98");
  });
});
