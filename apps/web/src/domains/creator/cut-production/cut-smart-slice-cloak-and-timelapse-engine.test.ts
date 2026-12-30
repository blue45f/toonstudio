import { describe, expect, it } from "vitest";

import { createCutRgbaBuffer, type CutRgbaBuffer } from "./cut-production-types";
import {
  SLICE_PLATFORM_IDS,
  SLICE_PLATFORM_PRESETS,
  applyAntiScrapingCloakFilter,
  buildProcessTimelapseAndProvenancePackage,
  planAndSliceWebtoonStripSmart,
  type LocalProcessProvenanceLedger,
} from "./cut-smart-slice-cloak-and-timelapse-engine";

import { sha256HexPortable } from "../studio-sha256";

function fillRect(
  buf: CutRgbaBuffer, x0: number, y0: number, w: number, h: number,
  rgba: readonly [number, number, number, number],
): void {
  const xEnd = Math.min(buf.width, x0 + w);
  const yEnd = Math.min(buf.height, y0 + h);
  for (let y = Math.max(0, y0); y < yEnd; y += 1) {
    for (let x = Math.max(0, x0); x < xEnd; x += 1) {
      buf.data.set(rgba, (y * buf.width + x) * 4);
    }
  }
}

function makeSolidBuffer(width: number, height: number, rgba: readonly [number, number, number, number]): CutRgbaBuffer {
  const buf = createCutRgbaBuffer(width, height);
  fillRect(buf, 0, 0, width, height, rgba);
  return buf;
}

describe("cut-smart-slice-cloak-and-timelapse-engine", () => {
  it("말풍선 보호 영역을 회피해 깨끗한 흰 여백에서 세로 원고를 분할한다", () => {
    expect(SLICE_PLATFORM_IDS).toEqual(["naver", "kakao", "global-canvas", "tapas"]);
    expect(SLICE_PLATFORM_PRESETS.naver.targetWidthPx).toBe(690);
    expect(SLICE_PLATFORM_PRESETS.tapas.labelKo).toBe("글로벌 연재 플랫폼 (940×1280)");

    const strip = makeSolidBuffer(40, 260, [255, 255, 255, 255]);
    // 0..79 잉크 작화, 80..92 흰 여백, 93..130 말풍선 보호 영역, 135..254 잉크 작화
    fillRect(strip, 4, 0, 32, 80, [24, 24, 32, 255]);
    fillRect(strip, 6, 93, 28, 38, [30, 30, 36, 255]);
    fillRect(strip, 4, 135, 32, 120, [48, 52, 66, 255]);

    const result = planAndSliceWebtoonStripSmart({
      stripRgba: strip,
      protectedRects: [{ id: "bubble-1", x: 6, y: 93, width: 28, height: 38, kind: "bubble" }],
      platformId: "naver",
      maxSliceHeightOverridePx: 110,
      minSliceHeightRatio: 0.55,
    });

    expect(result.protectedViolationsCount).toBe(0);
    expect(result.seamYs.length).toBeGreaterThanOrEqual(2);
    const firstSeam = result.seamYs[0] ?? -1;
    expect(firstSeam).toBeGreaterThanOrEqual(81);
    expect(firstSeam).toBeLessThanOrEqual(92);
    expect(result.slices.reduce((sum, piece) => sum + piece.rgba.height, 0)).toBe(strip.height);
    expect(result.slices[0]?.yStart).toBe(0);
    expect(result.slices[result.slices.length - 1]?.yEnd).toBe(strip.height);
  });

  it("보호 영역이 없어도 잉크 선화보다 깨끗한 흰 여백을 절단선으로 우선 선택한다", () => {
    const strip = makeSolidBuffer(32, 180, [255, 255, 255, 255]);
    fillRect(strip, 2, 0, 28, 72, [20, 22, 28, 255]);
    fillRect(strip, 2, 84, 28, 96, [36, 38, 46, 255]);

    const result = planAndSliceWebtoonStripSmart({
      stripRgba: strip,
      protectedRects: [],
      platformId: "kakao",
      maxSliceHeightOverridePx: 100,
    });

    expect(result.protectedViolationsCount).toBe(0);
    expect(result.seamYs).toHaveLength(1);
    expect(result.seamYs[0]).toBeGreaterThanOrEqual(73);
    expect(result.seamYs[0]).toBeLessThanOrEqual(83);
  });

  it("무단 학습 방지 보호 필터가 원본을 유지하면서 결정론적 서명과 PSNR 34dB 이상을 보장한다", () => {
    const src = makeSolidBuffer(48, 48, [238, 212, 194, 255]);
    for (let y = 0; y < 48; y += 1) {
      for (let x = 24; x < 48; x += 1) {
        const dark = ((x + y) & 1) === 0;
        src.data.set(dark ? [28, 30, 38, 255] : [230, 226, 220, 255], (y * 48 + x) * 4);
      }
    }
    const snapshot = new Uint8ClampedArray(src.data);

    const first = applyAntiScrapingCloakFilter({ rgba: src, strength01: 0.5, creatorSignature: "creator-han-01", seed: 42 });
    const second = applyAntiScrapingCloakFilter({ rgba: src, strength01: 0.5, creatorSignature: "creator-han-01", seed: 42 });
    const maxStrength = applyAntiScrapingCloakFilter({ rgba: src, strength01: 1.0, creatorSignature: "creator-han-01", seed: 42 });
    const zeroStrength = applyAntiScrapingCloakFilter({ rgba: src, strength01: 0, creatorSignature: "creator-han-01", seed: 42 });

    expect(src.data).toEqual(snapshot);
    expect(first.signatureDigest).toBe(second.signatureDigest);
    expect(first.signatureDigest).toMatch(/^[0-9a-f]{64}$/u);
    expect(first.protectedRgba.data).toEqual(second.protectedRgba.data);
    expect(first.psnrDb).toBeGreaterThanOrEqual(34);
    expect(maxStrength.psnrDb).toBeGreaterThanOrEqual(34);
    expect(first.protectedLayer.source.isServerAi).toBe(false);
    expect(zeroStrength.psnrDb).toBe(99.9);
    expect(zeroStrength.protectedRgba.data).toEqual(snapshot);

    let flatDiff = 0;
    let edgeDiff = 0;
    for (let y = 4; y < 44; y += 1) {
      for (let x = 4; x < 20; x += 1) {
        const i = (y * 48 + x) * 4;
        flatDiff += Math.abs((first.protectedRgba.data[i] ?? 0) - (src.data[i] ?? 0));
      }
      for (let x = 28; x < 44; x += 1) {
        const i = (y * 48 + x) * 4;
        edgeDiff += Math.abs((first.protectedRgba.data[i] ?? 0) - (src.data[i] ?? 0));
      }
    }
    expect(edgeDiff).toBeGreaterThan(flatDiff);
  });

  it("공정 타임랩스 콘택트 시트와 로컬 SHA-256 제작 이력 원장을 정직하게 분리해 생성한다", () => {
    expect(() => buildProcessTimelapseAndProvenancePackage({ titleKo: "빈 원고", stages: [] })).toThrow(RangeError);

    const stages = [
      { stageId: "rough", labelKo: "러프 스케치", rgba: makeSolidBuffer(32, 48, [180, 200, 230, 255]), timestampIso: "2026-12-30T01:00:00Z", isServerAi: false },
      { stageId: "lineart", labelKo: "선화 정리", rgba: makeSolidBuffer(32, 48, [30, 28, 36, 255]), timestampIso: "2026-12-30T01:10:00Z", isServerAi: false },
      { stageId: "ai-bg", labelKo: "배경 보조 생성", rgba: makeSolidBuffer(32, 48, [120, 145, 168, 255]), timestampIso: "2026-12-30T01:20:00Z", isServerAi: true },
      { stageId: "finish", labelKo: "최종 채색·보정", rgba: makeSolidBuffer(32, 48, [224, 188, 162, 255]), timestampIso: "2026-12-30T01:30:00Z", isServerAi: false },
    ] as const;

    const pkg = buildProcessTimelapseAndProvenancePackage({ titleKo: "1화 3컷 제작 공정", stages, tileWidthPx: 64 });
    expect(pkg.contactSheetRgba.width).toBeGreaterThan(0);
    expect(pkg.contactSheetRgba.width).toBeLessThanOrEqual(2048);
    expect(pkg.contactSheetRgba.height).toBeGreaterThan(0);
    expect(pkg.contactSheetRgba.data.slice(0, 4)).toEqual(new Uint8ClampedArray([250, 248, 243, 255]));
    expect(pkg.humanEditedRatio).toBe(0.75);
    expect(pkg.bundleDigest).toMatch(/^[0-9a-f]{64}$/u);

    const parsed = JSON.parse(pkg.manifestJson) as LocalProcessProvenanceLedger;
    expect(parsed.ledgerKind).toBe("toonstudio-process-provenance");
    expect(parsed.formatRevision).toBe(1);
    expect(parsed.stageCount).toBe(4);
    expect(parsed.humanStageCount).toBe(3);
    expect(parsed.serverAiStageCount).toBe(1);
    expect(parsed.stages.map((entry) => entry.isServerAi)).toEqual([false, false, true, false]);
    expect(parsed.stages.every((entry) => entry.hashMode === "full")).toBe(true);

    const { bundleDigest: parsedDigest, ...unsigned } = parsed;
    const expectedDigest = sha256HexPortable(new TextEncoder().encode(JSON.stringify(unsigned)));
    expect(parsedDigest).toBe(expectedDigest);
    expect(pkg.bundleDigest).toBe(expectedDigest);

    // 6단계 이상 입력 시 2행으로 배치되며 너비 2048px 이하를 유지한다
    const sixStages = [...stages, ...stages.slice(0, 2)];
    const wrapped = buildProcessTimelapseAndProvenancePackage({ titleKo: "6단계 공정", stages: sixStages, tileWidthPx: 800 });
    expect(wrapped.contactSheetRgba.width).toBeLessThanOrEqual(2048);
    expect(wrapped.contactSheetRgba.height).toBeGreaterThan(pkg.contactSheetRgba.height);
  });
});
