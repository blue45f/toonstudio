import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { resolveStudioBrushGrainTileTexels, type StudioBrushBuiltinGrainTileId } from "./studio-brush-grain-tile";
import {
  STUDIO_BRUSH_BUILTIN_GRAIN_TILE_SIZE,
  STUDIO_BRUSH_PATTERN_STYLE_IDS_V1,
  bakeStudioBrushPatternTileBytes,
  sampleStudioBrushPatternFieldV1,
} from "./studio-brush-grain-tile-fields";

const SIZE = STUDIO_BRUSH_BUILTIN_GRAIN_TILE_SIZE;

describe("sampleStudioBrushPatternFieldV1", () => {
  it("모든 스타일이 0..1 안에 있고 평탄하지 않다", () => {
    for (const styleId of STUDIO_BRUSH_PATTERN_STYLE_IDS_V1) {
      let min = 1;
      let max = 0;
      // 주기 8 패턴과 겹치지 않는 간격(5)으로 샘플링한다(16 간격은 도트 셀 모서리만 친다).
      for (let y = 0; y < 256; y += 5) {
        for (let x = 0; x < 256; x += 5) {
          const v = sampleStudioBrushPatternFieldV1(styleId, x + 0.5, y + 0.5);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
      expect(max - min).toBeGreaterThan(0.1);
    }
  });

  it("halftone-dots는 셀 중심이 어둡고 모서리가 밝다", () => {
    expect(sampleStudioBrushPatternFieldV1("halftone-dots", 4, 4)).toBe(0);
    expect(sampleStudioBrushPatternFieldV1("halftone-dots", 0.5, 0.5)).toBe(1);
  });

  it("noise 필드는 타일 주기로 정확히 반복된다(경계 연속)", () => {
    for (const y of [0.5, 63.5, 200.5]) {
      expect(sampleStudioBrushPatternFieldV1("noise", 0.5, y)).toBeCloseTo(sampleStudioBrushPatternFieldV1("noise", SIZE + 0.5, y));
      expect(sampleStudioBrushPatternFieldV1("noise", y, 0.5)).toBeCloseTo(sampleStudioBrushPatternFieldV1("noise", y, SIZE + 0.5));
    }
  });

  it("구운 타일은 필드를 바이트로 반올림한 것이다", () => {
    for (const styleId of STUDIO_BRUSH_PATTERN_STYLE_IDS_V1) {
      const bytes = bakeStudioBrushPatternTileBytes(styleId);
      for (const [x, y] of [[3, 5], [100, 40], [255, 255], [17, 200]] as const) {
        expect(bytes[y * SIZE + x]).toBe(Math.round(sampleStudioBrushPatternFieldV1(styleId, x + 0.5, y + 0.5, SIZE) * 255));
      }
    }
  });
  it("업그레이드된 3종 패턴은 주기 경계가 연속이고 45° 하프톤·다방향 섬유·직조 교차를 갖춘다", () => {
    for (const styleId of ["paper-fibre", "canvas-weave", "halftone-dots"] as const) {
      for (const coord of [0.5, 63.5, 199.5]) {
        expect(sampleStudioBrushPatternFieldV1(styleId, 0.5, coord)).toBeCloseTo(
          sampleStudioBrushPatternFieldV1(styleId, SIZE + 0.5, coord),
          5,
        );
        expect(sampleStudioBrushPatternFieldV1(styleId, coord, 0.5)).toBeCloseTo(
          sampleStudioBrushPatternFieldV1(styleId, coord, SIZE + 0.5),
          5,
        );
      }
    }
    // 45° 회전 하프톤: (4, 4) 도트 중심이 0, 대각선으로 반주기 이동한 (12, 12)도 0이고 축 방향 (12, 4)는 밝은 틈이다.
    expect(sampleStudioBrushPatternFieldV1("halftone-dots", 4, 4)).toBe(0);
    expect(sampleStudioBrushPatternFieldV1("halftone-dots", 12, 12)).toBeCloseTo(0, 5);
    expect(sampleStudioBrushPatternFieldV1("halftone-dots", 12, 4)).toBeGreaterThan(0.9);

    // 다방향 펄프 섬유(paper-fibre): 단순 1D 수평 줄무늬가 아니라 가로·세로 변화량이 모두 살아 있다.
    let dxEnergy = 0, dyEnergy = 0;
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        const c = sampleStudioBrushPatternFieldV1("paper-fibre", x + 0.5, y + 0.5);
        dxEnergy += Math.abs(sampleStudioBrushPatternFieldV1("paper-fibre", x + 1.5, y + 0.5) - c);
        dyEnergy += Math.abs(sampleStudioBrushPatternFieldV1("paper-fibre", x + 0.5, y + 1.5) - c);
      }
    }
    const fibreRatio = Math.min(dxEnergy, dyEnergy) / Math.max(dxEnergy, dyEnergy);
    expect(fibreRatio).toBeGreaterThan(0.55);

    // 캔버스 직조(canvas-weave): 위사·경사 교차 봉우리와 어두운 직조 틈새가 뚜렷한 동적 범위를 가진다.
    const weaveBytes = bakeStudioBrushPatternTileBytes("canvas-weave");
    let minW = 255, maxW = 0;
    for (let i = 0; i < weaveBytes.length; i += 1) {
      const v = weaveBytes[i]!;
      if (v < minW) minW = v;
      if (v > maxW) maxW = v;
    }
    expect(maxW - minW).toBeGreaterThan(150);
  });
});

/** 획은 내장 질감의 이름만 저장한다. 바이트가 바뀌면 이미 그린 그림이 달라지므로 값을 고정한다. */
const BUILTIN_BYTES: readonly (readonly [StudioBrushBuiltinGrainTileId, string])[] = [
  ["paper:watercolor-rough", "b04fc26b3f4d58aa18e3c2a2f13da76e6a86411952d45934329a37b7299d1738"],
  ["paper:watercolor-hot-press", "d19b400f6fb2d06cce33c649544728b84d42f4e0e0c67228c460d31a8298bd84"],
  ["paper:kent", "249f5e96039c757077162c21991fa8298943f34384c716fb44ce7c0bae64275e"],
  ["paper:canvas-weave", "773ffb7ad92490f92443585534a49d67acf7a28f2f90b828a65dd16f8f31d8e1"],
  ["paper:newsprint", "84ce68770b3b8b03e9abd6010b883c77f21de7ccd803e44de5224497d4e84631"],
  ["paper:printmaking", "6a420de4bc47c033ad4a50f085a89795161e85eeee61732f32d4475e4a5fa102"],
  ["pattern:noise", "81909d3dabfae93fb1816826e98fb86069a3b5864bcc4965fe57b048ffcdfa2e"],
  ["pattern:paper-fibre", "3a33457e15e2bd7a2dc75a110b40fc9887b9feb28029d0bd698f0476712c4e57"],
  ["pattern:canvas-weave", "027db2a01e5bce2c091f30493901f07e427d54c27b649407c48c87401d9b3c87"],
  ["pattern:halftone-dots", "c7349dc8fab395e8d3ca73c14246ca1f588b22b4fa22c3593b16d63aa7f0789d"],
];

describe("내장 질감의 바이트", () => {
  it.each(BUILTIN_BYTES)("%s 는 예전 편집기가 등록하던 그림과 같다", (id, sha256) => {
    const { width, height, texels } = resolveStudioBrushGrainTileTexels({ kind: "builtin", id });
    expect([width, height]).toEqual([SIZE, SIZE]);
    expect(createHash("sha256").update(texels).digest("hex")).toBe(sha256);
  });
});
