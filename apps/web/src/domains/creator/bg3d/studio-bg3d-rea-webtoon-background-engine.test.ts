import { describe, expect, it } from "vitest";

import { GEN3D_MCP_GENERATED_MODELS } from "../scene-3d/studio-gen3d-customizer-engine";
import {
  STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES,
  STUDIO_ASSET3D_WEBTOON_PROP_ASSETS,
} from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import {
  STUDIO_BG3D_REA_COMPETITOR_PROFILES,
  STUDIO_BG3D_TRIPO_GLB_CALIBRATION_CATALOG,
  buildCalibratedTripoBg3dGlbPlacement,
  buildTripoBg3dProceduralTwinPrimitives,
  buildAsset3dDioramaDetailedPrimitives,
  buildAsset3dPropDetailedPrimitives,
  resolveReaDioramaSummaryKo,
} from "./studio-bg3d-rea-webtoon-background-engine";

describe("studio-bg3d-rea-webtoon-background-engine", () => {
  it("defines 8 REA competitor reverse-engineering profiles with camera, toon line, and dressing specs", () => {
    expect(STUDIO_BG3D_REA_COMPETITOR_PROFILES).toHaveLength(8);
    const ids = STUDIO_BG3D_REA_COMPETITOR_PROFILES.map((p) => p.id);
    expect(ids).toEqual([
      "acon3d-carpenstreet",
      "snaptoon-unreal-npr",
      "clip-studio-3d-lt",
      "sketchup-webtoon-warehouse",
      "varco-3d-ncsoft",
      "tripo-3d-studio-mcp",
      "dondraw-webtoon-stage",
      "blender-freestyle-lineart",
    ]);

    for (const profile of STUDIO_BG3D_REA_COMPETITOR_PROFILES) {
      expect(profile.reverseEngineeredSystemsKo.length).toBeGreaterThanOrEqual(3);
      expect(profile.cameraPreset.fovDeg).toBeGreaterThanOrEqual(28);
      expect(profile.cameraPreset.fovDeg).toBeLessThanOrEqual(45);
      expect(profile.toonRenderProfile.silhouetteLineMm).toBeGreaterThan(
        profile.toonRenderProfile.creaseLineMm,
      );
      expect(profile.toonRenderProfile.creaseLineMm).toBeGreaterThan(
        profile.toonRenderProfile.detailLineMm,
      );
    }
  });

  it("검수한 Tripo 배경 17개의 실제 크기와 바닥 접점을 보존한다", () => {
    const bg3dModels = GEN3D_MCP_GENERATED_MODELS.filter((m) => m.domain === "bg3d");
    expect(bg3dModels).toHaveLength(17);
    expect(STUDIO_BG3D_TRIPO_GLB_CALIBRATION_CATALOG).toHaveLength(bg3dModels.length);

    for (const model of bg3dModels) {
      const placement = buildCalibratedTripoBg3dGlbPlacement(model.id);
      expect(placement.kind).toBe("glb");
      expect(placement.url).toBe(model.url);
      expect(placement.scale[0]).toBeGreaterThanOrEqual(1);
      expect(placement.position[1]).toBeGreaterThanOrEqual(0);

      const twinPrims = buildTripoBg3dProceduralTwinPrimitives(model.id);
      expect(twinPrims.length).toBe(1 + model.customizableParts.length);
      expect(twinPrims.every((p) => p.tags?.includes("tripo3d-bg-kit"))).toBe(true);
    }
  });

  it("책걸상 8개 다리가 바닥에 닿고 상판·좌판·등받이와 교과서가 서로 연결된다", () => {
    const desk = STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.find((entry) => entry.id === "prop_school_desk_chair");
    if (!desk) throw new Error("학교 책걸상이 없습니다.");
    const parts = buildAsset3dPropDetailedPrimitives(desk, [1.5, -0.8]);
    const [top] = parts;
    const seat = parts.find((p) => p.id.endsWith("chair-seat"));
    const book = parts.find((p) => p.id.endsWith("textbook"));
    const back = parts.find((p) => p.id.endsWith("chair-back"));
    if (!top || !seat || !back || !book) throw new Error("책걸상 부품이 빠졌습니다.");
    const legs = parts.filter((p) => p.id.includes("-leg-"));
    expect(legs).toHaveLength(8);
    for (const leg of legs) {
      const surface = leg.id.includes("desk-leg") ? top : seat;
      expect(leg.position[1] - leg.scale[1] / 2).toBeCloseTo(0, 5);
      expect(leg.position[1] + leg.scale[1] / 2).toBeCloseTo(surface.position[1] - surface.scale[1] / 2, 5);
      for (const dim of [0, 2] as const) {
        expect(Math.abs(leg.position[dim] - surface.position[dim]) + leg.scale[dim] / 2).toBeLessThan(surface.scale[dim] / 2);
      }
    }
    const rails = parts.filter((p) => p.id.includes("chair-upright"));
    expect(rails).toHaveLength(2);
    for (const rail of rails) {
      expect(rail.position[1] - rail.scale[1] / 2).toBeCloseTo(seat.position[1] + seat.scale[1] / 2, 5);
      expect(rail.position[1] + rail.scale[1] / 2).toBeGreaterThan(back.position[1]);
      expect(rail.position[2] + rail.scale[2] / 2).toBeCloseTo(back.position[2] - back.scale[2] / 2, 5);
    }
    expect(book.position[1] - book.scale[1] / 2).toBeCloseTo(top.position[1] + top.scale[1] / 2, 5);
  });

  it("소품 21종에 편집할 수 있는 세부 도형과 대표 도형을 하나씩 둔다", () => {
    expect(STUDIO_ASSET3D_WEBTOON_PROP_ASSETS).toHaveLength(21);

    for (const prop of STUDIO_ASSET3D_WEBTOON_PROP_ASSETS) {
      const parts = buildAsset3dPropDetailedPrimitives(prop, [1.5, -0.8]);
      expect(parts.length).toBeGreaterThanOrEqual(5);

      const anchorItems = parts.filter((item) => item.tags?.includes("varco3d-prop"));
      const detailItems = parts.filter((item) => item.tags?.includes("varco3d-prop-detail"));

      expect(anchorItems).toHaveLength(1);
      expect(detailItems.length).toBe(parts.length - 1);
      expect(anchorItems[0]!.tags).toContain(prop.id);
      expect(anchorItems[0]!.tags).toContain(prop.category);
    }
  });

  it("디오라마 22종의 도형으로 공간과 건축 디테일을 만든다", () => {
    expect(STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES).toHaveLength(22);

    for (const diorama of STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES) {
      const stagePrims = buildAsset3dDioramaDetailedPrimitives(diorama, {
        competitorId: "acon3d-carpenstreet",
      });
      expect(stagePrims.length).toBeGreaterThanOrEqual(14);
      const baseShell = stagePrims.filter((p) => p.tags?.includes("varco3d-diorama"));
      const details = stagePrims.filter((p) => p.tags?.includes("varco3d-diorama-detail"));
      expect(baseShell).toHaveLength(3);
      expect(details.length).toBeGreaterThanOrEqual(11);
    }

    const summary = resolveReaDioramaSummaryKo(
      "diorama_school_hallway",
      ["prop_school_desk_chair", "prop_school_steel_lockers", "prop_convenience_snack_shelf"],
      "snaptoon-unreal-npr",
    );
    expect(summary.totalEstimatedPrimitives).toBeGreaterThan(30);
    expect(summary.totalEstimatedPrimitives).toBeLessThan(160);
  });
});
