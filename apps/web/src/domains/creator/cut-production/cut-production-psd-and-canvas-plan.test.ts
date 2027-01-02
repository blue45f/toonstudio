import { initializeCanvas, readPsd } from "ag-psd";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";
import { describe, expect, it } from "vitest";

import type { El } from "../studio-element-model";
import { CUT_PSD_FOLDERS, createCutRgbaBuffer } from "./cut-production-types";
import { generateLocalCutLayeredColoring } from "./cut-layered-coloring-engine";
import { extractLocalCutLineart } from "./cut-lineart-extractor";
import {
  encodeRgbaToPngDataUrl,
  exportCutProductionToLayeredPsd,
  planCutProductionKonvaCommit,
} from "./cut-production-psd-and-canvas-plan";
import { generateLocalCutSketchDraft } from "./cut-sketch-draft-engine";

function makeSolid(width: number, height: number, r: number, g: number, b: number, a = 255) {
  const buf = createCutRgbaBuffer(width, height);
  for (let i = 0; i < buf.data.length; i += 4) {
    buf.data[i] = r;
    buf.data[i + 1] = g;
    buf.data[i + 2] = b;
    buf.data[i + 3] = a;
  }
  return buf;
}

describe("cut-production-psd-and-canvas-plan", () => {
  it("순수 JS PNG 폴백 인코더가 PNG 구조 검사를 통과하는 유효한 data URL을 생성한다", () => {
    const rgba = makeSolid(8, 6, 59, 130, 196, 220);
    const url = encodeRgbaToPngDataUrl(rgba);
    expect(url.startsWith("data:image/png;base64,")).toBe(true);
    const base64 = url.slice("data:image/png;base64,".length);
    const bytes = new Uint8Array(Buffer.from(base64, "base64"));
    // PNG 시그니처 확인
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // 저장소의 엄격한 PNG 구조 검사 통과
    expect(() => inspectStudioPngStructure(bytes, 8, 6)).not.toThrow();
  });

  it("Konva 커밋 계획은 BubbleEl/TextEl 아래에 삽입하고 로컬 레이어 aiProvenance를 비워둔다", () => {
    const sketch = generateLocalCutSketchDraft({ width: 32, height: 32, pose: "standing-front" });
    const aiLayer = {
      ...sketch.layer,
      id: "ai-sketch",
      name: "AI 러프",
      source: {
        isServerAi: true,
        provider: "cloudflare",
        model: "flux-sketch",
        transport: "server" as const,
        createdAt: "2026-12-29T00:00:00.000Z",
      },
    };
    const existing: El[] = [
      { id: "bg-frame", type: "frame", x: 0, y: 0, width: 800, height: 1200 },
      {
        id: "bubble-1",
        type: "bubble",
        variant: "speech",
        text: "안녕!",
        x: 40,
        y: 40,
        width: 160,
        height: 80,
        fill: "#FFFFFF",
        textFill: "#111111",
        rotation: 0,
      },
      {
        id: "text-1",
        type: "text",
        text: "효과음",
        x: 100,
        y: 120,
        width: 100,
        fontSize: 28,
        fill: "#111111",
        rotation: 0,
      },
    ];

    const plan = planCutProductionKonvaCommit({
      existingElements: existing,
      layers: [sketch.layer, aiLayer],
      canvasWidth: 800,
      canvasHeight: 1200,
    });
    expect(plan.insertionIndex).toBe(1);
    expect(plan.firstOverlayIndex).toBe(1);
    expect(plan.aiProvenanceCount).toBe(1);

    const bubbleIndex = plan.elements.findIndex((el) => el.id === "bubble-1");
    const textIndex = plan.elements.findIndex((el) => el.id === "text-1");
    expect(plan.elements[1]?.id).toBe(plan.insertedElementIds[0]);
    expect(plan.elements[2]?.id).toBe(plan.insertedElementIds[1]);
    expect(1).toBeLessThan(bubbleIndex);
    expect(2).toBeLessThan(textIndex);

    const localEl = plan.elements[1];
    const aiEl = plan.elements[2];
    expect(localEl?.type === "image" ? localEl.aiProvenance : "wrong").toBeUndefined();
    expect(aiEl?.type === "image" ? aiEl.aiProvenance : undefined).toMatchObject({
      action: "generated",
      provider: "cloudflare",
      model: "flux-sketch",
      transport: "server",
      promptVersion: 1,
    });
  });

  it("5개 폴더·블렌드모드·클리핑 마스크가 보존된 실제 8BPS PSD를 생성하고 readPsd로 왕복 검증한다", () => {
    const sketch = generateLocalCutSketchDraft({ width: 48, height: 64, pose: "three-quarter" });
    const lineSrc = createCutRgbaBuffer(48, 64);
    for (let x = 10; x <= 38; x += 1) {
      lineSrc.data[(12 * 48 + x) * 4 + 3] = 255;
      lineSrc.data[(50 * 48 + x) * 4 + 3] = 255;
    }
    for (let y = 12; y <= 50; y += 1) {
      lineSrc.data[(y * 48 + 10) * 4 + 3] = 255;
      lineSrc.data[(y * 48 + 38) * 4 + 3] = 255;
    }
    const lineart = extractLocalCutLineart(lineSrc);
    const coloring = generateLocalCutLayeredColoring(lineart.layer.rgba, { mood: "dramatic-rim" });

    const exported = exportCutProductionToLayeredPsd({
      width: 48,
      height: 64,
      layers: [
        sketch.layer,
        coloring.baseColorLayer,
        coloring.celShadowLayer,
        coloring.highlightLayer,
        lineart.layer,
      ],
      backgroundRgba: makeSolid(48, 64, 240, 242, 248, 255),
      foregroundFxRgba: makeSolid(48, 64, 255, 245, 210, 60),
    });

    // 8BPS 시그니처 확인
    expect(String.fromCharCode(...exported.bytes.slice(0, 4))).toBe("8BPS");
    expect(exported.folders).toEqual([
      CUT_PSD_FOLDERS.foregroundFx,
      CUT_PSD_FOLDERS.bubblesDialogue,
      CUT_PSD_FOLDERS.characterColor,
      CUT_PSD_FOLDERS.backgroundCrowd,
      CUT_PSD_FOLDERS.roughSketch,
    ]);

    const decoded = readPsd(exported.buffer, {
      skipLayerImageData: true,
      skipCompositeImageData: true,
    });
    initializeCanvas(
      (width, height) => ({
        width,
        height,
        getContext: () => ({
          createImageData: (w: number, h: number) => ({
            width: w,
            height: h,
            colorSpace: "srgb" as PredefinedColorSpace,
            data: new Uint8ClampedArray(w * h * 4),
          }),
          putImageData: () => undefined,
        }),
      }) as unknown as HTMLCanvasElement,
      (width, height) => ({
        width,
        height,
        colorSpace: "srgb" as PredefinedColorSpace,
        data: new Uint8ClampedArray(width * height * 4),
      }),
    );
    const decodedWithPixels = readPsd(exported.buffer, {
      useImageData: true,
      skipCompositeImageData: true,
    });
    const decodedFolderNames = (decoded.children ?? []).map((folder) => folder.name);
    // ag-psd는 뒤→앞(아래→위) 순서로 보관한다.
    expect(decodedFolderNames).toEqual([
      CUT_PSD_FOLDERS.roughSketch,
      CUT_PSD_FOLDERS.backgroundCrowd,
      CUT_PSD_FOLDERS.characterColor,
      CUT_PSD_FOLDERS.bubblesDialogue,
      CUT_PSD_FOLDERS.foregroundFx,
    ]);

    const charFolder = decoded.children?.find((f) => f.name === CUT_PSD_FOLDERS.characterColor);
    expect(charFolder?.children?.map((l) => l.name)).toEqual(["밑색", "셀 명암", "하이라이트", "선화"]);
    const baseLayer = charFolder?.children?.find((l) => l.name === "밑색");
    const shadowLayer = charFolder?.children?.find((l) => l.name === "셀 명암");
    const highlightLayer = charFolder?.children?.find((l) => l.name === "하이라이트");
    const lineLayer = charFolder?.children?.find((l) => l.name === "선화");

    expect(baseLayer?.blendMode).toBe("normal");
    expect(Boolean(baseLayer?.clipping)).toBe(false);
    expect(shadowLayer?.blendMode).toBe("multiply");
    expect(shadowLayer?.clipping).toBe(true);
    expect(highlightLayer?.blendMode).toBe("screen");
    expect(highlightLayer?.clipping).toBe(true);
    expect(lineLayer?.blendMode).toBe("normal");
    expect(Boolean(lineLayer?.clipping)).toBe(false);

    const decodedCharPixels = decodedWithPixels.children?.find((f) => f.name === CUT_PSD_FOLDERS.characterColor);
    const decodedBasePixels = decodedCharPixels?.children?.find((l) => l.name === "밑색")?.imageData;
    expect(decodedBasePixels?.data.some((value, idx) => idx % 4 === 3 && value > 0)).toBe(true);
  });

  it("PSD 내보내기는 캔버스와 해상도가 다른 레이어·보조 버퍼를 RangeError로 차단한다", () => {
    const sketch = generateLocalCutSketchDraft({ width: 16, height: 16, pose: "standing-front" });
    expect(() => exportCutProductionToLayeredPsd({
      width: 32,
      height: 32,
      layers: [sketch.layer],
    })).toThrow(RangeError);

    expect(() => exportCutProductionToLayeredPsd({
      width: 16,
      height: 16,
      layers: [sketch.layer],
      backgroundRgba: makeSolid(8, 8, 255, 255, 255, 255),
    })).toThrow(RangeError);
  });
});
