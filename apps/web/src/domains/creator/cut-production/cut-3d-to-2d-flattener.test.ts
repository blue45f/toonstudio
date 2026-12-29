import { describe, expect, it } from "vitest";
import { flatten3dRenderTo2dLayers, type CutFlattenSubjectKind } from "./cut-3d-to-2d-flattener";
import { createCutRgbaBuffer, CUT_PSD_FOLDERS, type CutRgbaBuffer } from "./cut-production-types";

function makeShadedSphereRgba(size: number): CutRgbaBuffer {
  const buf = createCutRgbaBuffer(size, size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const r = size * 0.36;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - cx) / r;
      const dy = (y - cy) / r;
      const d2 = dx * dx + dy * dy;
      if (d2 > 1) continue;
      const nz = Math.sqrt(1 - d2);
      const ndotl = Math.max(0.05, Math.min(1, -dx * 0.55 - dy * 0.55 + nz * 0.65));
      const i = (y * size + x) * 4;
      buf.data[i] = Math.round(40 + ndotl * 210);
      buf.data[i + 1] = Math.round(60 + ndotl * 185);
      buf.data[i + 2] = Math.round(95 + ndotl * 155);
      buf.data[i + 3] = 255;
    }
  }
  return buf;
}

function countUniqueRgb(rgba: CutRgbaBuffer): number {
  const seen = new Set<number>();
  for (let i = 0; i < rgba.data.length; i += 4) {
    if (rgba.data[i + 3]! <= 12) continue;
    seen.add((rgba.data[i]! << 16) | (rgba.data[i + 1]! << 8) | rgba.data[i + 2]!);
  }
  return seen.size;
}

function countOpaque(rgba: CutRgbaBuffer): number {
  let count = 0;
  for (let i = 3; i < rgba.data.length; i += 4) {
    if (rgba.data[i]! > 0) count += 1;
  }
  return count;
}

describe("cut-3d-to-2d-flattener", () => {
  it("3D 구형 렌더를 윤곽선·밑색·셀 명암·하이라이트 4층으로 평면화하고 입력을 보존한다", () => {
    const sphere = makeShadedSphereRgba(40);
    const snap = Uint8ClampedArray.from(sphere.data);
    const rawColors = countUniqueRgb(sphere);

    const res = flatten3dRenderTo2dLayers({
      sourceRgba: sphere, subjectKind: "character", bandCount: 3, lineThreshold: 40, inkColor: "#141824",
    });

    expect(res.baseColorLayer.role).toBe("base-color");
    expect(res.baseColorLayer.folder).toBe(CUT_PSD_FOLDERS.characterColor);
    expect(res.baseColorLayer.source).toEqual({ isServerAi: false });
    expect(res.celShadowLayer.blendMode).toBe("multiply");
    expect(res.celShadowLayer.clipBelow).toBe(true);
    expect(res.highlightLayer.blendMode).toBe("screen");
    expect(res.highlightLayer.clipBelow).toBe(true);
    expect(res.lineartLayer.role).toBe("lineart");
    expect(res.edgePixelCount).toBeGreaterThan(20);
    expect(countOpaque(res.celShadowLayer.rgba)).toBeGreaterThan(0);
    expect(countOpaque(res.highlightLayer.rgba)).toBeGreaterThan(0);
    expect(countUniqueRgb(res.baseColorLayer.rgba)).toBeLessThan(rawColors);
    expect(res.summaryKo).toContain("3단계");
    expect(sphere.data).toEqual(snap);
  });

  it("대상 유형별 폴더 배치와 지정된 sourceMeta(AI 출처 포함)를 정확히 유지한다", () => {
    const scene = makeShadedSphereRgba(32);
    const serverMeta = { isServerAi: true, provider: "server", model: "render-bridge", transport: "server" as const };
    const kinds: readonly CutFlattenSubjectKind[] = ["character", "object-prop", "background-scene"];

    for (const subjectKind of kinds) {
      const res = flatten3dRenderTo2dLayers({ sourceRgba: scene, subjectKind, sourceMeta: serverMeta });
      const expectedFolder = subjectKind === "background-scene"
        ? CUT_PSD_FOLDERS.backgroundCrowd
        : CUT_PSD_FOLDERS.characterColor;
      expect(res.baseColorLayer.folder).toBe(expectedFolder);
      expect(res.lineartLayer.folder).toBe(expectedFolder);
      expect(res.baseColorLayer.source).toEqual(serverMeta);
      expect(res.celShadowLayer.source).toEqual(serverMeta);
      expect(res.highlightLayer.source).toEqual(serverMeta);
      expect(res.lineartLayer.source).toEqual(serverMeta);
      expect(res.edgePixelCount).toBeGreaterThan(0);
    }
  });

  it("완전 투명 버퍼를 안전히 처리하고 지정한 선화 잉크 색상을 반영한다", () => {
    const blankRes = flatten3dRenderTo2dLayers({ sourceRgba: createCutRgbaBuffer(16, 16), subjectKind: "object-prop" });
    expect(blankRes.edgePixelCount).toBe(0);
    expect(countOpaque(blankRes.baseColorLayer.rgba)).toBe(0);

    const colored = flatten3dRenderTo2dLayers({
      sourceRgba: makeShadedSphereRgba(24), subjectKind: "object-prop", bandCount: 4, inkColor: "#AA2233",
    });
    const d = colored.lineartLayer.rgba.data;
    let matchedInk = false;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]! > 0 && d[i] === 0xaa && d[i + 1] === 0x22 && d[i + 2] === 0x33) {
        matchedInk = true;
        break;
      }
    }
    expect(matchedInk).toBe(true);
  });
});
