import { describe, expect, it, vi } from "vitest";
import type { StudioExportImageLayer } from "./studio-image-layer-export-contract";
import { renderStudioLightingSourcePng } from "./studio-lighting-result-pixels";

const layer: StudioExportImageLayer = { id: "normal", type: "image", src: "data:image/png;base64,original", x: 0, y: 0, width: 300, height: 500, rotation: 40, opacity: 0.1, hidden: true, locked: true };
const image = { naturalWidth: 1, naturalHeight: 1 } as HTMLImageElement;
const lease = { src: "blob:normal", release: vi.fn() };

describe("조명 묶음의 재사용 원본 픽셀", () => {
  it("PNG 바이트는 불투명도·변형·보호 필터를 굽지 않고 그대로 보존한다", async () => {
    const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 17, 22, 33, 0]);
    const blob = new Blob([bytes], { type: "image/png" });
    const encodeSource = vi.fn(async () => "unexpected");
    const result = await renderStudioLightingSourcePng(layer, lease, undefined, { readBlob: async () => blob, loadImage: async () => image, encodeSource });
    expect(result).toBe(blob);
    expect(new Uint8Array(await result.arrayBuffer())).toEqual(bytes);
    expect(encodeSource).not.toHaveBeenCalled(); expect(layer.opacity).toBe(0.1);
  });
  it("PNG로 표시된 손상 파일을 다른 방식으로 재인코딩해 숨기지 않는다", async () => {
    const encodeSource = vi.fn(async () => "unexpected");
    await expect(renderStudioLightingSourcePng(layer, lease, undefined, { readBlob: async () => new Blob(["broken"], { type: "image/png" }), loadImage: async () => image, encodeSource })).rejects.toThrow("PNG 서명");
    expect(encodeSource).not.toHaveBeenCalled();
  });
  it("취소된 요청은 원본 파일을 읽지 않는다", async () => {
    const controller = new AbortController(); controller.abort();
    const readBlob = vi.fn(async () => new Blob());
    await expect(renderStudioLightingSourcePng(layer, lease, controller.signal, { readBlob })).rejects.toMatchObject({ name: "AbortError" });
    expect(readBlob).not.toHaveBeenCalled();
  });
});
