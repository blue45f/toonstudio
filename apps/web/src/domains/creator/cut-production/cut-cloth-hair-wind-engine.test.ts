import { describe, expect, it } from "vitest";

import {
  CUT_CLOTH_FOLD_LABELS,
  CUT_CLOTH_FOLD_STYLES,
  CUT_WIND_PRESET_IDS,
  CUT_WIND_PRESET_LABELS,
  generateHairAndClothWindLayers,
} from "./cut-cloth-hair-wind-engine";
import { CUT_PSD_FOLDERS } from "./cut-production-types";

function alphaStats(data: Uint8ClampedArray, width: number): { count: number; meanX: number } {
  let count = 0;
  let sumX = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! > 0) {
      const px = ((i - 3) / 4) % width;
      sumX += px;
      count += 1;
    }
  }
  return { count, meanX: count > 0 ? sumX / count : width * 0.5 };
}

describe("cut-cloth-hair-wind-engine", () => {
  it("바람 프리셋 5종과 주름 스타일 4종의 한글 라벨이 모두 정의되어 있다", () => {
    expect(CUT_WIND_PRESET_IDS).toHaveLength(5);
    for (const id of CUT_WIND_PRESET_IDS) {
      expect(CUT_WIND_PRESET_LABELS[id].length).toBeGreaterThan(0);
    }
    expect(CUT_CLOTH_FOLD_STYLES).toHaveLength(4);
    for (const style of CUT_CLOTH_FOLD_STYLES) {
      expect(CUT_CLOTH_FOLD_LABELS[style].length).toBeGreaterThan(0);
    }
  });

  it("동일 시드로 결정적인 선화·셀 음영 레이어를 로컬 출처로 생성한다", () => {
    const first = generateHairAndClothWindLayers({
      width: 120,
      height: 180,
      windPreset: "breeze",
      foldStyle: "flowing-cloak",
      strength: 1.1,
      seed: 17,
    });
    const second = generateHairAndClothWindLayers({
      width: 120,
      height: 180,
      windPreset: "breeze",
      foldStyle: "flowing-cloak",
      strength: 1.1,
      seed: 17,
    });

    expect(first.lineartLayer.role).toBe("lineart");
    expect(first.lineartLayer.folder).toBe(CUT_PSD_FOLDERS.characterColor);
    expect(first.lineartLayer.blendMode).toBe("normal");
    expect(first.lineartLayer.source.isServerAi).toBe(false);
    expect(first.lineartLayer.aiProvenance).toBeUndefined();

    expect(first.celShadowLayer.role).toBe("cel-shadow");
    expect(first.celShadowLayer.folder).toBe(CUT_PSD_FOLDERS.characterColor);
    expect(first.celShadowLayer.blendMode).toBe("multiply");
    expect(first.celShadowLayer.clipBelow).toBe(true);
    expect(first.celShadowLayer.source.isServerAi).toBe(false);
    expect(first.celShadowLayer.aiProvenance).toBeUndefined();

    expect(first.lineartLayer.rgba.data).toEqual(second.lineartLayer.rgba.data);
    expect(first.celShadowLayer.rgba.data).toEqual(second.celShadowLayer.rgba.data);
    expect(first.strandCount).toBeGreaterThanOrEqual(8);
    expect(first.foldCount).toBeGreaterThanOrEqual(7);
    expect(alphaStats(first.lineartLayer.rgba.data, 120).count).toBeGreaterThan(200);
    expect(alphaStats(first.celShadowLayer.rgba.data, 120).count).toBeGreaterThan(200);
  });

  it("강한 좌측풍과 우측풍이 머리카락·주름의 수평 질량 중심을 반대로 이동시킨다", () => {
    const left = generateHairAndClothWindLayers({
      width: 128,
      height: 192,
      windPreset: "gale-left",
      foldStyle: "flowing-cloak",
      strength: 1.2,
      seed: 9,
    });
    const right = generateHairAndClothWindLayers({
      width: 128,
      height: 192,
      windPreset: "gale-right",
      foldStyle: "flowing-cloak",
      strength: 1.2,
      seed: 9,
    });

    expect(left.windVector.x).toBeLessThan(0);
    expect(right.windVector.x).toBeGreaterThan(0);
    expect(alphaStats(left.lineartLayer.rgba.data, 128).meanX).toBeLessThan(
      alphaStats(right.lineartLayer.rgba.data, 128).meanX - 10,
    );
  });

  it("모든 주름 스타일이 빈 버퍼 없이 서로 다른 패턴을 만들고 잘못된 크기를 거부한다", () => {
    const counts = CUT_CLOTH_FOLD_STYLES.map((foldStyle) => {
      const res = generateHairAndClothWindLayers({
        width: 96,
        height: 144,
        windPreset: "updraft-jump",
        foldStyle,
      });
      expect(res.summaryKo.length).toBeGreaterThan(0);
      return alphaStats(res.lineartLayer.rgba.data, 96).count;
    });
    for (const count of counts) expect(count).toBeGreaterThan(150);
    expect(new Set(counts).size).toBeGreaterThanOrEqual(2);

    expect(() =>
      generateHairAndClothWindLayers({
        width: 0,
        height: 64,
        windPreset: "indoor-calm",
        foldStyle: "pleated-skirt",
      }),
    ).toThrow(RangeError);
  });
});
