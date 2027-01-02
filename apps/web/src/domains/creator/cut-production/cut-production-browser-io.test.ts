import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildLocalKoreanThemeBackdropLayer,
  compositeLayersToDataUrl,
  decodeImageDataUrlToRgba,
  fetchCutCreditCascadeSnapshot,
} from "./cut-production-browser-io";
import { CUT_PSD_FOLDERS, createCutRgbaBuffer, type CutProductionLayer } from "./cut-production-types";

function makeSolidLayer(
  id: string,
  width: number,
  height: number,
  rgba: readonly [number, number, number, number],
  opacity = 1,
): CutProductionLayer {
  const buf = createCutRgbaBuffer(width, height);
  for (let i = 0; i < buf.data.length; i += 4) buf.data.set(rgba, i);
  return {
    id,
    name: id,
    role: "base-color",
    folder: CUT_PSD_FOLDERS.characterColor,
    rgba: buf,
    blendMode: "normal",
    opacity,
    clipBelow: false,
    visible: true,
    source: { isServerAi: false },
  };
}

describe("cut-production-browser-io", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("compositeLayersToDataUrl은 NaN opacity 레이어로 기존 픽셀을 0으로 덮어쓰지 않는다", () => {
    const base = makeSolidLayer("base", 4, 4, [200, 120, 80, 255], 1);
    const nanOverlay = makeSolidLayer("nan", 4, 4, [10, 10, 10, 255], Number.NaN);
    const baseOnly = compositeLayersToDataUrl(4, 4, [base]);
    const withNan = compositeLayersToDataUrl(4, 4, [base, nanOverlay]);
    expect(withNan).toBe(baseOnly);
    const bytes = new Uint8Array(Buffer.from(withNan.slice("data:image/png;base64,".length), "base64"));
    expect(() => inspectStudioPngStructure(bytes, 4, 4)).not.toThrow();
  });

  it("fetchCutCreditCascadeSnapshot은 NaN·Infinity 수치를 null로 걸러낸다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        paidOverageBlocked: true,
        tier2CloudPool: {
          pools: [
            { id: "cloudflare", safeRequestCutoff: Number.POSITIVE_INFINITY, usedRequests: 1 },
            { id: "anthropic", safeRequestCutoff: 10, usedRequests: Number.NaN },
          ],
        },
      }),
    })));
    const snapshot = await fetchCutCreditCascadeSnapshot();
    expect(snapshot).toEqual({
      cloudflareCap: null,
      cloudflareRemaining: null,
      anthropicCap: 10,
      anthropicRemaining: null,
      paidOverageBlocked: true,
    });
  });

  it("decodeImageDataUrlToRgba는 abort 시 img.src를 빈 문자열로 정리한다", async () => {
    const created: { src: string; onload: (() => void) | null; onerror: (() => void) | null }[] = [];
    class FakeImage {
      src = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        created.push(this);
      }
    }
    vi.stubGlobal("document", { createElement: vi.fn() });
    vi.stubGlobal("Image", FakeImage);
    const controller = new AbortController();
    const promise = decodeImageDataUrlToRgba("data:image/png;base64,iVBORw0KGgo=", 32, 32, controller.signal);
    const expectation = expect(promise).rejects.toThrow("취소");
    expect(created).toHaveLength(1);
    expect(created[0]!.src.startsWith("data:image/png;base64,")).toBe(true);
    controller.abort();
    await expectation;
    expect(created[0]!.src).toBe("");
    expect(created[0]!.onload).toBeNull();
    expect(created[0]!.onerror).toBeNull();
  });

  it("buildLocalKoreanThemeBackdropLayer는 로컬 출처 불투명 배경 버퍼를 생성한다", () => {
    const layer = buildLocalKoreanThemeBackdropLayer(16, 16, "seoul-street", "cool-night");
    expect(layer.source).toEqual({ isServerAi: false });
    expect(layer.rgba.data[3]).toBe(255);
  });
});
