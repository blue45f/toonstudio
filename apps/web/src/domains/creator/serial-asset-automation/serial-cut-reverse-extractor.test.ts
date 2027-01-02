import { describe, expect, it } from "vitest";

import type { StudioLift3dLibraryRights } from "../lift3d/studio-lift3d-library-handoff";
import { analyzeReverseWorldview } from "../storyworld/reverse-analysis/reverse-style-dna-extractor";
import type { SerialCutRgbaInput } from "./serial-asset-automation-types";
import {
  MAX_SERIAL_CUT_DIMENSION,
  MAX_SERIAL_CUT_PIXELS,
  buildCutDirectingDnaHint,
  extractSerialCutAssetPack,
} from "./serial-cut-reverse-extractor";

function createCanvas(
  width: number,
  height: number,
  fill: readonly [number, number, number, number],
): SerialCutRgbaInput {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const o = i * 4;
    data[o] = fill[0];
    data[o + 1] = fill[1];
    data[o + 2] = fill[2];
    data[o + 3] = fill[3];
  }
  return { width, height, data };
}

function setPixel(
  img: SerialCutRgbaInput,
  x: number,
  y: number,
  color: readonly [number, number, number, number],
): void {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const o = (y * img.width + x) * 4;
  img.data[o] = color[0];
  img.data[o + 1] = color[1];
  img.data[o + 2] = color[2];
  img.data[o + 3] = color[3];
}

function drawRect(
  img: SerialCutRgbaInput,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: readonly [number, number, number, number],
): void {
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) setPixel(img, x, y, color);
  }
}

function drawThickLine(
  img: SerialCutRgbaInput,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  color: readonly [number, number, number, number],
): void {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2;
  const half = Math.floor(thickness / 2);
  for (let s = 0; s <= steps; s += 1) {
    const cx = Math.round(x0 + ((x1 - x0) * s) / steps);
    const cy = Math.round(y0 + ((y1 - y0) * s) / steps);
    for (let dy = -half; dy < thickness - half; dy += 1) {
      for (let dx = -half; dx < thickness - half; dx += 1) {
        setPixel(img, cx + dx, cy + dy, color);
      }
    }
  }
}

function createCelCutFixture(strokeWidth: number): SerialCutRgbaInput {
  const img = createCanvas(160, 160, [242, 240, 232, 255]);
  // 2단 셀 음영 영역(하늘색 기본 + 어두운 청색 그림자)
  drawRect(img, 36, 30, 124, 130, [92, 148, 212, 255]);
  drawRect(img, 80, 30, 124, 130, [52, 88, 146, 255]);
  // 원근 소실선을 닮은 어두운 잉크 선화
  const ink: readonly [number, number, number, number] = [24, 22, 28, 255];
  drawThickLine(img, 0, 12, 80, 76, strokeWidth, ink);
  drawThickLine(img, 159, 12, 80, 76, strokeWidth, ink);
  drawThickLine(img, 0, 148, 80, 76, strokeWidth, ink);
  drawThickLine(img, 159, 148, 80, 76, strokeWidth, ink);
  drawThickLine(img, 36, 30, 124, 30, strokeWidth, ink);
  drawThickLine(img, 36, 130, 124, 130, strokeWidth, ink);
  return img;
}

function createContinuousGradientNoiseFixture(): SerialCutRgbaInput {
  const img = createCanvas(160, 160, [0, 0, 0, 255]);
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      const sineFieldA = Math.sin(x * 0.21 + y * 0.13) * 0.5 + 0.5;
      const sineFieldB = Math.cos(x * 0.09 - y * 0.19) * 0.5 + 0.5;
      const r = Math.round(((x / 159) * 0.6 + sineFieldA * 0.4) * 255);
      const g = Math.round(((y / 159) * 0.5 + sineFieldB * 0.5) * 255);
      const b = Math.round((sineFieldA * 0.5 + sineFieldB * 0.5) * 255);
      setPixel(img, x, y, [r, g, b, 255]);
    }
  }
  return img;
}

describe("연재 컷 역분석 · 스타일 DNA 추출기", () => {
  it("셀 음영 컷에서 대표 팔레트·선 굵기·명암 대비·투시 소실점을 실측 추출한다", () => {
    const cut = createCelCutFixture(3);
    const pack = extractSerialCutAssetPack(cut, { labelKo: "1화 복도 기준 컷" });

    expect(pack.labelKo).toBe("1화 복도 기준 컷");
    expect(pack.paletteHexes.length).toBeGreaterThanOrEqual(3);
    expect(pack.backgroundPaletteHexes.length).toBeGreaterThanOrEqual(1);
    expect(pack.styleDna.primaryColorHex).toBe(pack.paletteHexes[0]);
    expect(pack.styleDna.secondaryColorHex).not.toBeNull();
    expect(pack.styleDna.secondaryColorHex).not.toBe(pack.styleDna.primaryColorHex);
    expect(pack.styleDna.contrastRatio).toBeGreaterThan(4);
    expect(pack.styleDna.rmsContrast).toBeGreaterThan(0.2);
    expect(pack.styleDna.inkCoverageRatio).toBeGreaterThan(0.01);
    expect(pack.styleDna.estimatedLineWeightPx).toBeGreaterThan(1.5);
    expect(pack.styleDna.estimatedLineWeightPx).toBeLessThan(8);
    expect(pack.styleDna.lineColorHex).toMatch(/^#[0-9a-f]{6}$/u);
    expect(pack.vanishingPoints.length).toBeGreaterThanOrEqual(1);
    expect(pack.perspective.fovDegrees).toBeGreaterThanOrEqual(20);
    expect(pack.perspective.fovDegrees).toBeLessThanOrEqual(76);
    expect(pack.summaryKo).toContain("1화 복도 기준 컷");
    expect(pack.cutDirectingPayload.recommendedBrushWidthPx).toBe(pack.styleDna.estimatedLineWeightPx);
    expect(pack.cutDirectingPayload.perspective).toEqual(pack.perspective);
    expect(pack.rightsDefault).toEqual({
      status: "unknown",
      commercialUse: false,
      provenanceKo: "연재 컷 역분석 추출물 (원화 권리 확인 전)",
    });
  });

  it("두꺼운 펜 선화는 얇은 선화보다 estimatedLineWeightPx 가 크게 측정된다", () => {
    const thin = extractSerialCutAssetPack(createCelCutFixture(2));
    const thick = extractSerialCutAssetPack(createCelCutFixture(6));

    expect(thick.styleDna.estimatedLineWeightPx).toBeGreaterThan(thin.styleDna.estimatedLineWeightPx);
  });

  it("평탄한 셀 음영 컷은 연속 그라데이션보다 celShadingScore 가 높다", () => {
    const cel = extractSerialCutAssetPack(createCelCutFixture(3));
    const smooth = extractSerialCutAssetPack(createContinuousGradientNoiseFixture());

    expect(cel.styleDna.celShadingScore).toBeGreaterThan(smooth.styleDna.celShadingScore);
    expect(cel.styleDna.celShadingScore).toBeGreaterThanOrEqual(70);
  });

  it("서사 연출 DNA 리포트가 주어지면 buildDirectingDnaPromptHint 출력과 결합한다", () => {
    const report = analyzeReverseWorldview(
      [{ episodeNumber: 1, title: "첫 출근", rawText: "컷 1\n민수: 늦지 않았지?\n서연: 딱 맞춰 왔어요." }],
      { projectTitle: "새벽의 복도" },
    );
    const pack = extractSerialCutAssetPack(createCelCutFixture(3), {
      labelKo: "1화 복도",
      worldviewReport: report,
    });
    const standalone = buildCutDirectingDnaHint({
      labelKo: "1화 복도",
      styleDna: pack.styleDna,
      paletteHexes: pack.paletteHexes,
      perspective: pack.perspective,
    });

    expect(pack.directingPromptHint).toContain("[연출 DNA 참고 — 새벽의 복도]");
    expect(pack.directingPromptHint).toContain("회차당 컷 수");
    expect(pack.directingPromptHint).toContain("선 굵기(실측)");
    expect(pack.directingPromptHint).toContain("카메라 투시(추정)");
    expect(standalone).toContain("[연출 DNA 참고 — 1화 복도]");
  });

  it("동일 입력은 항상 같은 결과를 내고 잘못된 권리 상태·버퍼는 거절한다", () => {
    const cut = createCelCutFixture(3);
    const first = extractSerialCutAssetPack(cut, { rightsStatus: "unknown", commercialUse: true });
    const second = extractSerialCutAssetPack(cut, { rightsStatus: "unknown", commercialUse: true });
    expect(first).toEqual(second);
    expect(first.rightsDefault.commercialUse).toBe(false);

    expect(() =>
      extractSerialCutAssetPack(cut, {
        rightsStatus: "licensed" as unknown as StudioLift3dLibraryRights,
      }),
    ).toThrow(/권리 상태/u);

    expect(() =>
      extractSerialCutAssetPack({ width: 0, height: 10, data: new Uint8ClampedArray(0) }),
    ).toThrow(/1px 이상/u);

    expect(() =>
      extractSerialCutAssetPack({
        width: MAX_SERIAL_CUT_DIMENSION + 1,
        height: 1,
        data: new Uint8ClampedArray(4),
      }),
    ).toThrow(/최대 4096px/u);

    expect(() =>
      extractSerialCutAssetPack({
        width: 3000,
        height: 2000,
        data: new Uint8ClampedArray(4),
      }),
    ).toThrow(new RegExp(MAX_SERIAL_CUT_PIXELS.toLocaleString("ko-KR"), "u"));

    const transparent = extractSerialCutAssetPack(createCanvas(24, 24, [0, 0, 0, 0]));
    expect(transparent.styleDna.opaqueSampleCount).toBe(0);
    expect(Number.isFinite(transparent.styleDna.contrastRatio)).toBe(true);
    expect(transparent.paletteHexes).toEqual([]);
  });
});
