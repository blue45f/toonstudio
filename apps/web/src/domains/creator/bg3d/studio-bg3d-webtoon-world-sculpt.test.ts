import { describe, expect, it } from "vitest";

import {
  blendStudioBg3dWorldShaperSliders,
  buildStudioBg3dWebtoonWorldSpec,
  clampStudioBg3dWorldShaperSliders,
  instantiateStudioBg3dWebtoonWorld,
  STUDIO_BG3D_MOOD_IDS,
  STUDIO_BG3D_MOOD_PALETTES,
  STUDIO_BG3D_WEBTOON_UNIVERSE_IDS,
  STUDIO_BG3D_WEBTOON_UNIVERSES,
} from "./studio-bg3d-webtoon-world-sculpt";

describe("studio-bg3d-webtoon-world-shaper", () => {
  it("황궁 열주는 통로를 기준으로 쌍을 이루며 초석과 기둥머리도 같은 축을 따른다", () => {
    for (const [furnitureDensity, count] of [[0, 0], [0.22, 2], [0.51, 4], [0.9, 6]] as const) {
      const { primitives, roomSpec, anchorX } = instantiateStudioBg3dWebtoonWorld({
        universeId: "romance-fantasy-palace", existingCount: 10,
        sliders: { widthScale: 0.8, depthScale: 1.2, ceilingScale: 1.15, aisleRatio: 0.5, furnitureDensity },
      });
      const columns = roomSpec.furniture.filter((item) => item.kind === "column");
      expect(columns).toHaveLength(count);
      for (const name of ["기둥", "열주 초석", "열주 금빛 기둥머리"]) {
        const pieces = primitives.filter((part) => part.name === name);
        expect(pieces).toHaveLength(count);
        for (const { x, z } of columns) {
          expect(columns).toContainEqual(expect.objectContaining({ x: -x, z }));
          const piece = pieces.find((part) => Math.abs(part.position[0] - anchorX - x) < 0.001 && part.position[2] === z);
          if (!piece) throw new Error(`${name} 중심이 해당 열주와 맞지 않습니다.`);
          if (name === "열주 초석") expect(piece.position[1] - piece.scale[1] / 2).toBeCloseTo(0);
          if (name === "열주 금빛 기둥머리") expect(piece.position[1] + piece.scale[1] / 2).toBeCloseTo(roomSpec.wallHeight);
        }
      }
    }
  });

  it("8대 웹툰 세계관과 6종 시간대·장르 무드 팔레트를 완비하고 인체 비례 여유고를 보장한다", () => {
    expect(STUDIO_BG3D_WEBTOON_UNIVERSES).toHaveLength(8);
    expect(STUDIO_BG3D_WEBTOON_UNIVERSE_IDS).toHaveLength(8);
    expect(STUDIO_BG3D_MOOD_IDS).toHaveLength(6);

    for (const universeId of STUDIO_BG3D_WEBTOON_UNIVERSE_IDS) {
      let seq = 0;
      const built = instantiateStudioBg3dWebtoonWorld(
        { universeId },
        () => `node-${++seq}`,
      );
      expect(built.primitives.length).toBeGreaterThan(8);
      expect(built.varcoPropPrimitiveIds.length).toBeGreaterThanOrEqual(3);
      // 1.7m 성인 캐릭터 기준 최소 0.8m 이상의 천장 여유고 보장
      expect(built.boundsMeters.characterHeadClearanceMeters).toBeGreaterThanOrEqual(0.8);

      const varcoProps = built.primitives.filter((p) =>
        p.componentRef?.id.startsWith("varco3d:"),
      );
      expect(varcoProps.length).toBe(built.varcoPropPrimitiveIds.length);
      expect(varcoProps[0]?.componentRef?.name.length).toBeGreaterThan(2);
      for (const part of varcoProps) {
        expect(part.name).not.toContain("VARCO");
        expect(part.componentRef?.name).not.toContain("VARCO");
      }
      expect(varcoProps[0]?.tags).toContain("varco3d");
      expect(varcoProps[0]?.tags).toContain(universeId);

      // 편집용 도형에 기존 원고의 그룹 키와 조명 태그가 남아야 한다.
      const varcoDetailParts = built.primitives.filter((p) =>
        p.tags?.includes("varco3d-prop-detail"),
      );
      expect(varcoDetailParts.length).toBeGreaterThanOrEqual(4);

      const reaCeilingLights = built.primitives.filter((p) =>
        p.tags?.includes("rea-ceiling-light"),
      );
      expect(reaCeilingLights.length).toBeGreaterThanOrEqual(4);

      const universeDef = STUDIO_BG3D_WEBTOON_UNIVERSES.find((u) => u.id === universeId);
      expect(universeDef?.recommendedTripoModelId?.startsWith("tripo3d-")).toBe(true);
      expect(universeDef?.recommendedVarcoDioramaId?.startsWith("diorama_")).toBe(true);
    }
  });

  it("파라메트릭 슬라이더(폭·깊이·층고·창문 밀도·가구 밀도·중앙 통로 폭)와 연속 보간이 정확히 작동한다", () => {
    const compact = clampStudioBg3dWorldShaperSliders({
      widthScale: 0.7,
      depthScale: 0.7,
      ceilingScale: 0.8,
      windowDensity: 0,
      furnitureDensity: 0,
      aisleRatio: 0.2,
      propScale: 0.8,
    });
    const grand = clampStudioBg3dWorldShaperSliders({
      widthScale: 1.6,
      depthScale: 1.6,
      ceilingScale: 1.5,
      windowDensity: 1,
      furnitureDensity: 1,
      aisleRatio: 0.5,
      propScale: 1.3,
    });

    const mid = blendStudioBg3dWorldShaperSliders(compact, grand, 0.5);
    expect(mid.widthScale).toBeCloseTo(1.15, 3);
    expect(mid.windowDensity).toBeCloseTo(0.5, 3);
    expect(mid.aisleRatio).toBeCloseTo(0.35, 3);

    const compactSpec = buildStudioBg3dWebtoonWorldSpec("school-romance", compact, "noir-night");
    const grandSpec = buildStudioBg3dWebtoonWorldSpec("school-romance", grand, "sunset-romance");

    expect(grandSpec.width).toBeGreaterThan(compactSpec.width);
    expect(grandSpec.wallHeight).toBeGreaterThan(compactSpec.wallHeight);
    expect(compactSpec.openings.every((o) => o.type === "door")).toBe(true);
    expect(grandSpec.openings.some((o) => o.type === "window")).toBe(true);
    expect(compactSpec.furniture).toHaveLength(0);
    expect(grandSpec.furniture.length).toBeGreaterThan(0);
    expect(compactSpec.floorColor).toBe(STUDIO_BG3D_MOOD_PALETTES["noir-night"].floorColor);
    expect(grandSpec.floorColor).toBe(STUDIO_BG3D_MOOD_PALETTES["sunset-romance"].floorColor);
  });
});
