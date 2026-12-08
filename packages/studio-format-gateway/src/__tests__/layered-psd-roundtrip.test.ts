import { describe, expect, it } from "vitest";

import { decodeLayeredPsdOrPsb, encodeLayeredPsdOrPsb } from "../layered-psd-roundtrip";
import { parsePsdStructureForPreflight } from "../psd-preflight-parser";

describe("layered-psd-roundtrip (PSD v1 & PSB v2 non-destructive codec)", () => {
  it("4단계 한글 폴더(01 스케치~04 배경)와 개별 RGBA 레이어를 PSD v1로 인코딩하고 병합 없이 원복한다", () => {
    const w = 16;
    const h = 12;
    const lineRgba = new Uint8Array(w * h * 4);
    lineRgba[0] = 35;
    lineRgba[1] = 33;
    lineRgba[2] = 40;
    lineRgba[3] = 255;

    const bgRgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < bgRgba.byteLength; i += 4) {
      bgRgba[i] = 210;
      bgRgba[i + 1] = 225;
      bgRgba[i + 2] = 245;
      bgRgba[i + 3] = 255;
    }

    const psdBytes = encodeLayeredPsdOrPsb({
      format: "psd",
      canvasWidth: w,
      canvasHeight: h,
      layers: [
        {
          kind: "folder",
          id: "f-line",
          name: "02 선화",
          visible: true,
          opacity: 1,
          children: [
            {
              kind: "raster",
              id: "l-1",
              name: "주은 펜선 레이어",
              visible: true,
              opacity: 0.9,
              blendMode: "multiply",
              width: w,
              height: h,
              rgba: lineRgba,
            },
          ],
        },
        {
          kind: "folder",
          id: "f-bg",
          name: "04 배경",
          visible: true,
          opacity: 1,
          children: [
            {
              kind: "raster",
              id: "l-2",
              name: "철도역 노을 배경",
              visible: false,
              opacity: 0.75,
              blendMode: "normal",
              width: w,
              height: h,
              rgba: bgRgba,
            },
          ],
        },
      ],
    });

    // 기존 프리플라이트 파서와의 교차 호환성 검증
    const preflight = parsePsdStructureForPreflight(psdBytes, "episode-01.psd");
    expect(preflight.sourceFormat).toBe("psd");
    expect(preflight.canvasWidth).toBe(w);
    expect(preflight.canvasHeight).toBe(h);
    expect(preflight.warnings).toEqual([]);
    expect(preflight.layers.map((l) => l.name)).toEqual([
      "02 선화",
      "주은 펜선 레이어",
      "04 배경",
      "철도역 노을 배경",
    ]);

    // 픽셀·투명도·표시 상태 무병합 완전 라운드트립 검증
    const decoded = decodeLayeredPsdOrPsb(psdBytes);
    expect(decoded.format).toBe("psd");
    const rasters = decoded.layers.filter((l) => l.kind === "raster");
    expect(rasters).toHaveLength(2);
    expect(rasters[0]!.name).toBe("주은 펜선 레이어");
    expect(rasters[0]!.blendMode).toBe("multiply");
    expect(rasters[0]!.visible).toBe(true);
    expect(rasters[0]!.rgba.slice(0, 4)).toEqual(new Uint8Array([35, 33, 40, 255]));

    expect(rasters[1]!.name).toBe("철도역 노을 배경");
    expect(rasters[1]!.visible).toBe(false);
    expect(rasters[1]!.opacity).toBeCloseTo(0.75, 2);
    expect(rasters[1]!.rgba.slice(0, 4)).toEqual(new Uint8Array([210, 225, 245, 255]));
  });

  it("PSB v2(64비트 길이 헤더) 포맷에서도 레이어 트리와 픽셀을 손실 없이 왕복 변환한다", () => {
    const rgba = new Uint8Array(8 * 8 * 4);
    rgba.fill(180);
    const psbBytes = encodeLayeredPsdOrPsb({
      format: "psb",
      canvasWidth: 8,
      canvasHeight: 8,
      layers: [
        {
          kind: "raster",
          id: "psb-1",
          name: "장편 스크롤 채색",
          visible: true,
          opacity: 1,
          blendMode: "normal",
          width: 8,
          height: 8,
          rgba,
        },
      ],
    });

    const preflight = parsePsdStructureForPreflight(psbBytes, "long-strip.psb");
    expect(preflight.sourceFormat).toBe("psb");
    expect(preflight.warnings).toEqual([]);

    const decoded = decodeLayeredPsdOrPsb(psbBytes);
    expect(decoded.format).toBe("psb");
    expect(decoded.layers[0]?.name).toBe("장편 스크롤 채색");
    expect(decoded.layers[0]?.rgba.slice(0, 4)).toEqual(new Uint8Array([180, 180, 180, 180]));
  });
});
