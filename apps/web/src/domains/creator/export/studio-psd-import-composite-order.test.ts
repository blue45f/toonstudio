// @vitest-environment jsdom
import { readPsd, writePsd, type Layer } from "ag-psd";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { readStudioExportedPage } from "../__fixtures__/studio-exported-page-pixels.test-support";
import { importPsdFile, type PsdImportedElement } from "../studio-psd-import";
import {
  decodePngDataUrl,
  installPsdRoundtripCanvas,
  solidPixels,
} from "./studio-psd-roundtrip-corpus";

import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";

beforeAll(installPsdRoundtripCanvas);

function layer(name: string, left: number, width: number, color: readonly [number, number, number, number]): Layer {
  return {
    name,
    left,
    top: 0,
    right: left + width,
    bottom: 1,
    imageData: solidPixels(width, 1, color),
  };
}

/** 페이지 폭은 100px보다 좁을 수 없다. PSD의 3px은 왼쪽 위에 놓인다. */
const PAGE = { width: 100, height: 100 };

/** 가져온 레이어를 내보내기 창과 같은 길로 그려, 왼쪽 위 3px을 읽는다. 그림을 푸는 일만 브라우저 대신 한다. */
async function compositeImportedElements(elements: readonly PsdImportedElement[]) {
  vi.stubGlobal("Image", function DecodedPng() {
    const picture = document.createElement("canvas");
    let source = "";
    return Object.defineProperties(picture, {
      naturalWidth: { get: () => picture.width }, naturalHeight: { get: () => picture.height }, complete: { value: true },
      onload: { value: null, writable: true }, onerror: { value: null, writable: true },
      src: {
        get: () => source,
        set(this: HTMLImageElement, next: string) {
          source = next;
          const { width, height, data } = decodePngDataUrl(next);
          [picture.width, picture.height] = [width, height];
          const context = picture.getContext("2d")!;
          const pixels = context.createImageData(width, height);
          pixels.data.set(data);
          context.putImageData(pixels, 0, 0);
          queueMicrotask(() => this.onload?.(new Event("load")));
        },
      },
    });
  });
  try {
    const shown = await readStudioExportedPage(
      { id: "psd-stack", elements: elements as unknown as StudioExportPreviewPageLike["elements"], canvasH: PAGE.height }, { ...PAGE, exportTransparent: true },
    );
    return { output: [0, 1, 2].flatMap((x) => shown.at(x, 0)), empty: [shown.at(3, 0), shown.at(0, 1)], summary: shown.summary };
  } finally {
    vi.unstubAllGlobals();
  }
}

describe("실제 PSD 레이어 순서와 제품 합성 결과", () => {
  it.each(["평면", "중첩 그룹"] as const)("%s: 뒤→앞 형제 순서와 겹친 앞쪽 픽셀을 보존한다", async (kind) => {
    const bottom = layer("뒤 빨강", 0, 3, [255, 0, 0, 255]);
    const middle = layer("중간 초록", 1, 2, [0, 255, 0, 255]);
    const front = layer("앞 파랑", 2, 1, [0, 0, 255, 255]);
    const hidden = { ...layer("숨긴 노랑", 0, 3, [255, 255, 0, 255]), hidden: true };
    const children: Layer[] = kind === "평면"
      ? [bottom, middle, front, hidden]
      : [bottom, { name: "폴더", blendMode: "pass through", children: [middle, front] }, hidden];
    const bytes = writePsd({ width: 3, height: 1, children }, { generateThumbnail: false, noBackground: true });
    const decoded = readPsd(bytes, { useImageData: true, skipCompositeImageData: true });
    expect(decoded.children?.map((entry) => entry.name)).toEqual(children.map((entry) => entry.name));
    if (kind === "중첩 그룹") {
      expect(decoded.children?.[1]?.children?.map((entry) => entry.name)).toEqual(["중간 초록", "앞 파랑"]);
    }

    const imported = await importPsdFile(new File([bytes], "stack-order.psd"), 3);
    expect(imported.elements.map((element) => element.name)).toEqual(["뒤 빨강", "중간 초록", "앞 파랑", "숨긴 노랑"]);
    const composite = await compositeImportedElements(imported.elements);
    expect(composite.empty).toEqual([[0, 0, 0, 0], [0, 0, 0, 0]]);
    expect(composite.output).toEqual([
      255, 0, 0, 255,
      0, 255, 0, 255,
      0, 0, 255, 255,
    ]);
    expect(composite.summary).toMatchObject({ visibleElementCount: 3, hiddenLayerCount: 1 });
  });
});
