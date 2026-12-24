// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS,
  STUDIO_RASTER_PICTURE_STORE_MAX_ENTRIES,
  STUDIO_RASTER_PICTURE_STORE_MAX_KEY_CHARS,
  STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS,
  clearStudioRasterPictureStore,
  readStudioDecodedPicture,
  readStudioFilteredPicture,
  rememberStudioDecodedPicture,
  rememberStudioFilteredPicture,
  snapshotStudioRasterPictureStore,
  touchStudioDecodedPicture,
} from "./studio-raster-picture-store";

const decoded = (width = 10, height = 10, complete = true) =>
  ({ complete, naturalWidth: width, naturalHeight: height }) as HTMLImageElement;

afterEach(() => { clearStudioRasterPictureStore(); vi.restoreAllMocks(); });

describe("푼 그림 보관함", () => {
  it("개수를 넘기면 오래 쓰지 않은 그림부터 버린다", () => {
    for (let index = 0; index < STUDIO_RASTER_PICTURE_STORE_MAX_ENTRIES; index += 1) rememberStudioDecodedPicture(`data:image/png;base64,p${index}`, decoded());
    touchStudioDecodedPicture("data:image/png;base64,p0");
    rememberStudioDecodedPicture("data:image/png;base64,next", decoded());
    expect(snapshotStudioRasterPictureStore().entryCount).toBe(STUDIO_RASTER_PICTURE_STORE_MAX_ENTRIES);
    expect(readStudioDecodedPicture("data:image/png;base64,p0")).toBeDefined();
    expect(readStudioDecodedPicture("data:image/png;base64,p1")).toBeUndefined();
  });

  it("픽셀 수를 넘기면 버리고, 혼자서 한도를 넘는 그림은 받지 않는다", () => {
    const half = STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS / 2;
    rememberStudioDecodedPicture("data:image/png;base64,a", decoded(half, 1));
    rememberStudioDecodedPicture("data:image/png;base64,b", decoded(half, 1));
    rememberStudioDecodedPicture("data:image/png;base64,c", decoded(1, 1));
    expect(readStudioDecodedPicture("data:image/png;base64,a")).toBeUndefined();
    expect(snapshotStudioRasterPictureStore()).toEqual({ entryCount: 2, pixels: half + 1, filteredPixels: 0 });
    expect(rememberStudioDecodedPicture("data:image/png;base64,huge", decoded(STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS + 1, 1))).toBe(false);
    expect(readStudioDecodedPicture("data:image/png;base64,b")).toBeDefined();
  });

  it("다 풀리지 않은 그림과 임대 원본은 받지 않는다", () => {
    expect(rememberStudioDecodedPicture("data:image/png;base64,loading", decoded(10, 10, false))).toBe(false);
    expect(rememberStudioDecodedPicture("data:image/png;base64,broken", decoded(0, 0))).toBe(false);
    for (const src of ["studio-opfs-cas:a", "bg3d-lt-artifact:a", "procedural-svg:a"]) expect(rememberStudioDecodedPicture(src, decoded())).toBe(false);
  });

  it("작은 픽셀 그림이라도 큰 원본/마스크 문자열을 무제한 담지 않는다", () => {
    const prefix = "data:image/png;base64,";
    const pad = "A".repeat(STUDIO_RASTER_PICTURE_STORE_MAX_KEY_CHARS / 3);
    const a = prefix + pad + "a";
    const b = prefix + pad + "b";
    expect(rememberStudioDecodedPicture(a, decoded())).toBe(true);
    expect(rememberStudioDecodedPicture(b, decoded())).toBe(true);
    expect(readStudioDecodedPicture(a)).toBeUndefined();
    expect(readStudioDecodedPicture(b)).toBeDefined();
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
    rememberStudioFilteredPicture("data:image/png;base64,a", pad.repeat(4), document.createElement("canvas"));
    expect(context).not.toHaveBeenCalled();
  });

  it("임대나 외부 URL은 필터 결과도 다시 계산한다", () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
    for (const src of ["https://example.invalid/a.png", "/api/image", "blob:revoked", "studio-opfs-cas:a"]) {
      expect(rememberStudioDecodedPicture(src, decoded())).toBe(false);
      rememberStudioFilteredPicture(src, "밝기", document.createElement("canvas"));
      expect(readStudioFilteredPicture(src, "밝기")).toBeUndefined();
    }
    expect(context).not.toHaveBeenCalled();
  });

  it("필터 결과는 원본과 필터가 모두 같을 때만 돌려준다", () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as RenderingContext as never);
    const canvas = document.createElement("canvas");
    canvas.width = 40;
    canvas.height = 20;
    rememberStudioFilteredPicture("data:image/png;base64,a", "밝기", canvas);
    expect(drawImage).toHaveBeenCalledWith(canvas, 0, 0);
    canvas.width = 0;
    expect(readStudioFilteredPicture("data:image/png;base64,a", "밝기")).toMatchObject({ width: 40, height: 20 });
    expect(readStudioFilteredPicture("data:image/png;base64,b", "밝기")).toBeUndefined();
    expect(readStudioFilteredPicture("data:image/png;base64,a", "대비")).toBeUndefined();
  });

  it("필터 결과는 제 한도 안에서만 쌓이고 푼 그림을 밀어내지 않는다", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as RenderingContext as never);
    const keepFiltered = (look: string, width: number) =>
      rememberStudioFilteredPicture("data:image/png;base64,a", look, { width, height: 1 } as HTMLCanvasElement);
    const half = STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS / 2;
    rememberStudioDecodedPicture("data:image/png;base64,a", decoded(STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS, 1));
    keepFiltered("밝기", half);
    keepFiltered("대비", half);
    keepFiltered("흐림", 1);
    expect(readStudioDecodedPicture("data:image/png;base64,a")).toBeDefined();
    expect(readStudioFilteredPicture("data:image/png;base64,a", "밝기")).toBeUndefined();
    expect(readStudioFilteredPicture("data:image/png;base64,a", "대비")).toBeDefined();
    expect(readStudioFilteredPicture("data:image/png;base64,a", "흐림")).toBeDefined();
    expect(snapshotStudioRasterPictureStore()).toEqual({
      entryCount: 3, pixels: STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS, filteredPixels: half + 1,
    });
    keepFiltered("너무 큼", STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS + 1);
    expect(readStudioFilteredPicture("data:image/png;base64,a", "너무 큼")).toBeUndefined();
  });
});
