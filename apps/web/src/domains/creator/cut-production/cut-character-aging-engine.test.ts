import { describe, expect, it } from "vitest";

import {
  buildCharacterAgingTimelineStrip,
  CUT_AGE_STAGE_IDS,
  CUT_AGE_STAGE_LABELS,
  CUT_AGE_STAGE_PROFILES,
  generateCharacterAgeStageLayers,
} from "./cut-character-aging-engine";
import { CUT_PSD_FOLDERS, type CutRgbaBuffer } from "./cut-production-types";

function countOpaque(buf: CutRgbaBuffer, xStart = 0, xEnd = buf.width, yStart = 0, yEnd = buf.height): number {
  let count = 0;
  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = xStart; x < xEnd; x += 1) {
      if (buf.data[(y * buf.width + x) * 4 + 3]! > 0) count += 1;
    }
  }
  return count;
}

function centerOfMassX(buf: CutRgbaBuffer, yStart: number, yEnd: number): number {
  let sumX = 0;
  let weight = 0;
  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = 0; x < buf.width; x += 1) {
      const a = buf.data[(y * buf.width + x) * 4 + 3]!;
      if (a === 0) continue;
      sumX += x * a;
      weight += a;
    }
  }
  return weight > 0 ? sumX / weight : 0;
}

function averageLuminance(buf: CutRgbaBuffer, yLimit: number): number {
  let sum = 0;
  let count = 0;
  for (let y = 0; y < yLimit; y += 1) {
    for (let x = 0; x < buf.width; x += 1) {
      const idx = (y * buf.width + x) * 4;
      if (buf.data[idx + 3]! < 200) continue;
      sum += buf.data[idx]! * 0.299 + buf.data[idx + 1]! * 0.587 + buf.data[idx + 2]! * 0.114;
      count += 1;
    }
  }
  return count > 0 ? sum / count : 0;
}

describe("cut-character-aging-engine", () => {
  it("5단계 연령 라벨과 등신 비율(5.0→6.5→7.5→7.3→6.8)을 정의한다", () => {
    expect(CUT_AGE_STAGE_IDS).toEqual(["child", "teen", "young-adult", "middle-aged", "elder"]);
    expect(CUT_AGE_STAGE_LABELS.child).toBe("유년기");
    expect(CUT_AGE_STAGE_LABELS.elder).toBe("노년");

    const ratios = CUT_AGE_STAGE_IDS.map((id) => CUT_AGE_STAGE_PROFILES[id].headToBodyRatio);
    expect(ratios).toEqual([5.0, 6.5, 7.5, 7.3, 6.8]);
    expect(CUT_AGE_STAGE_PROFILES.elder.wrinkleStrength).toBeGreaterThan(
      CUT_AGE_STAGE_PROFILES["middle-aged"].wrinkleStrength,
    );
    expect(CUT_AGE_STAGE_PROFILES.elder.silverHairMix).toBeGreaterThan(
      CUT_AGE_STAGE_PROFILES["young-adult"].silverHairMix,
    );
    expect(CUT_AGE_STAGE_PROFILES.elder.postureTiltDeg).toBeGreaterThan(
      CUT_AGE_STAGE_PROFILES["middle-aged"].postureTiltDeg,
    );
  });

  it("연령별 밑색·선화 레이어를 로컬 출처와 결정적 버퍼로 생성한다", () => {
    const youngFirst = generateCharacterAgeStageLayers({
      width: 120,
      height: 220,
      ageStage: "young-adult",
      seed: 19,
    });
    const youngRepeat = generateCharacterAgeStageLayers({
      width: 120,
      height: 220,
      ageStage: "young-adult",
      seed: 19,
    });
    const elder = generateCharacterAgeStageLayers({
      width: 120,
      height: 220,
      ageStage: "elder",
      seed: 19,
    });

    expect(youngFirst.baseColorLayer.role).toBe("base-color");
    expect(youngFirst.baseColorLayer.folder).toBe(CUT_PSD_FOLDERS.characterColor);
    expect(youngFirst.baseColorLayer.source.isServerAi).toBe(false);
    expect(youngFirst.baseColorLayer.aiProvenance).toBeUndefined();
    expect(youngFirst.lineartLayer.role).toBe("lineart");
    expect(youngFirst.lineartLayer.source.isServerAi).toBe(false);
    expect(youngFirst.lineartLayer.aiProvenance).toBeUndefined();
    expect(youngFirst.baseColorLayer.rgba.data).toEqual(youngRepeat.baseColorLayer.rgba.data);
    expect(youngFirst.lineartLayer.rgba.data).toEqual(youngRepeat.lineartLayer.rgba.data);

    // 노년은 은발 섞임과 주름 선화로 상단 밝기 및 얼굴 영역 선화 밀도, 상체 기울기가 증가한다.
    expect(averageLuminance(elder.baseColorLayer.rgba, 65)).toBeGreaterThan(
      averageLuminance(youngFirst.baseColorLayer.rgba, 65),
    );
    expect(countOpaque(elder.lineartLayer.rgba, 0, 120, 28, 59)).toBeGreaterThan(
      countOpaque(youngFirst.lineartLayer.rgba, 0, 120, 15, 46),
    );
    const elderHeadOffset = centerOfMassX(elder.baseColorLayer.rgba, 28, 59) - centerOfMassX(elder.baseColorLayer.rgba, 150, 210);
    const youngHeadOffset = centerOfMassX(youngFirst.baseColorLayer.rgba, 15, 46) - centerOfMassX(youngFirst.baseColorLayer.rgba, 150, 210);
    expect(elderHeadOffset).toBeGreaterThan(youngHeadOffset + 2);
    expect(youngFirst.summaryKo.length).toBeGreaterThan(0);
  });

  it("5단계 성장 타임라인 가로 스트립 RGBA를 생성하고 잘못된 크기를 차단한다", () => {
    const strip = buildCharacterAgingTimelineStrip({ cellWidth: 64, cellHeight: 128 });
    expect(strip.width).toBe(320);
    expect(strip.height).toBe(128);
    expect(strip.rgba.data.length).toBe(320 * 128 * 4);
    expect(strip.stages.map((s) => s.id)).toEqual(CUT_AGE_STAGE_IDS);

    for (let idx = 0; idx < CUT_AGE_STAGE_IDS.length; idx += 1) {
      const start = idx * 64;
      expect(countOpaque(strip.rgba, start, start + 64)).toBeGreaterThan(300);
    }

    expect(() =>
      generateCharacterAgeStageLayers({ width: 0, height: 100, ageStage: "child" }),
    ).toThrow(RangeError);
    expect(() =>
      buildCharacterAgingTimelineStrip({ cellWidth: 1000, cellHeight: 100 }),
    ).toThrow(RangeError);
  });
});
