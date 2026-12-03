import { describe, expect, it } from "vitest";

import {
  SAMPLE_PROBLEMATIC_PSD_LAYERS,
  SAMPLE_VALID_PSD_LAYERS,
  STUDIO_CANONICAL_PSD_FOLDERS,
  buildClipToPsdHandoffChecklist,
  inspectBrowserDroppedAssetHeader,
  validateStudioPsdHandoffLayers,
} from "./studio-psd-handoff-convention";

function makePsdUint8Array(width: number, height: number, version = 1, colorMode = 3, bitDepth = 8): Uint8Array {
  const bytes = new Uint8Array(32);
  const view = new DataView(bytes.buffer);
  bytes[0] = 0x38; // '8'
  bytes[1] = 0x42; // 'B'
  bytes[2] = 0x50; // 'P'
  bytes[3] = 0x53; // 'S'
  view.setUint16(4, version, false);
  view.setUint16(12, 4, false);
  view.setUint32(14, height, false);
  view.setUint32(18, width, false);
  view.setUint16(22, bitDepth, false);
  view.setUint16(24, colorMode, false);
  return bytes;
}

function makeGlbUint8Array(jsonPayload: Record<string, unknown>): Uint8Array {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(jsonPayload));
  const pad = (4 - (jsonBytes.length % 4)) % 4;
  const total = 12 + 8 + jsonBytes.length + pad;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonBytes.length + pad, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.length);
  return out;
}

describe("studio-psd-handoff-convention (표준 8폴더 PSD 규약 및 .clip -> .psd 검수)", () => {
  it("표준 8폴더·CUT_001~999·1600px·300dpi를 모두 갖춘 정상 레이어 목록은 100점 pass를 반환한다", () => {
    expect(STUDIO_CANONICAL_PSD_FOLDERS.length).toBe(8);
    const report = validateStudioPsdHandoffLayers(SAMPLE_VALID_PSD_LAYERS, {
      widthPx: 1600,
      dpi: 300,
    });

    expect(report.status).toBe("pass");
    expect(report.score).toBe(100);
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.foundCanonicalFolders.length).toBe(8);
    expect(report.detectedCuts).toEqual(["CUT_001", "CUT_002"]);
    expect(report.clipToPsdChecklist.length).toBeGreaterThanOrEqual(5);
  });

  it("선화+밑색 병합, 필수 폴더 누락, 잘못된 컷 이름, 기본 미명명 레이어, 저해상도를 정확히 검출한다", () => {
    const report = validateStudioPsdHandoffLayers(SAMPLE_PROBLEMATIC_PSD_LAYERS, {
      widthPx: 1000,
      dpi: 144,
    });

    expect(report.status).toBe("fail");
    expect(report.score).toBeLessThan(50);
    expect(report.issues.some((i) => i.id === "merged-line-and-flat")).toBe(true);
    expect(report.issues.some((i) => i.id === "invalid-cut-folder" && i.target === "CUT_1")).toBe(true);
    expect(report.issues.some((i) => i.id === "missing-required-folder" && i.target === "05_밑색_FLAT")).toBe(true);
    expect(report.issues.some((i) => i.id === "missing-required-folder" && i.target === "06_선화_LINE")).toBe(true);
    expect(report.issues.some((i) => i.id === "unnamed-default-layer" && i.target.includes("레이어 1"))).toBe(true);
    expect(report.issues.some((i) => i.id === "unnamed-default-layer" && i.target.includes("Layer 2 copy"))).toBe(true);
    expect(report.issues.some((i) => i.id === "duplicate-layer-path")).toBe(true);
    expect(report.issues.some((i) => i.id === "width-below-master" && i.severity === "warn")).toBe(true);
    expect(report.issues.some((i) => i.id === "dpi-below-recommended" && i.severity === "error")).toBe(true);
  });

  it(".clip -> .psd 체크리스트는 전용 포맷 제약과 벡터 선화·sRGB·폴더 유지 항목을 안내한다", () => {
    const checklist = buildClipToPsdHandoffChecklist();
    const joined = checklist.map((s) => `${s.titleKo} ${s.settingSummaryKo} ${s.whyKo}`).join(" ");
    expect(joined).toContain(".clip");
    expect(joined).toContain(".psd");
    expect(joined).toContain("벡터");
    expect(joined).toContain("sRGB");
    expect(joined).toContain("01_식자_TEXT");
  });

  it("브라우저 드롭 바이너리 헤더 파서가 .psd/.glb/.skp 헤더와 256 MiB 초과 예산을 판독한다", () => {
    const psdBytes = makePsdUint8Array(1600, 28000, 1, 3, 8);
    const psdResult = inspectBrowserDroppedAssetHeader(psdBytes, "ep49-cut001.psd", 45 * 1024 * 1024);
    expect(psdResult.validHeader).toBe(true);
    expect(psdResult.format).toBe("psd");
    expect(psdResult.widthPx).toBe(1600);
    expect(psdResult.heightPx).toBe(28000);
    expect(psdResult.exceeds256MiB).toBe(false);

    const largeGlbBytes = makeGlbUint8Array({
      asset: { version: "2.0" },
      meshes: [{ name: "Castle" }, { name: "Gate" }],
      nodes: [{ name: "Root" }],
      materials: [{ name: "Stone" }],
      images: [{ name: "Tex1" }],
    });
    const largeGlbResult = inspectBrowserDroppedAssetHeader(
      largeGlbBytes,
      "mega-castle.glb",
      320 * 1024 * 1024,
    );
    expect(largeGlbResult.validHeader).toBe(true);
    expect(largeGlbResult.format).toBe("glb");
    expect(largeGlbResult.glbMeshCount).toBe(2);
    expect(largeGlbResult.exceeds256MiB).toBe(true);
    expect(largeGlbResult.budgetLabelKo).toContain("256 MiB");
  });
});
