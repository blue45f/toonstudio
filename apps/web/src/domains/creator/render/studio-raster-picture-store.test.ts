// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { El } from "../studio-element-model";
import { STUDIO_UPLOAD_MAX_SOURCE_FILE_BYTES } from "../studio-upload-image-safety";
import {
  STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS,
  STUDIO_RASTER_PICTURE_STORE_MAX_CHARS,
  STUDIO_RASTER_PICTURE_STORE_MAX_ENTRIES,
  STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS,
  STUDIO_RASTER_PICTURE_STORE_MAX_SRC_CHARS,
  clearStudioRasterPictureStore,
  forgetStudioDecodedPicture,
  readStudioDecodedPicture,
  readStudioFilteredPicture,
  rememberStudioDecodedPicture,
  rememberStudioFilteredPicture,
  retainStudioPendingPicture,
  snapshotStudioRasterPictureStore,
  touchStudioDecodedPicture,
} from "./studio-raster-picture-store";
import { isStudioSkiaDocumentElement } from "./studio-skia-document-plan";

const decoded = (width = 10, height = 10, complete = true) =>
  ({ complete, naturalWidth: width, naturalHeight: height }) as HTMLImageElement;

const HEADER = "data:image/png;base64,";
/** 끝 글자로 구별되는, 길이가 정해진 원본. 실패했을 때 출력하지 않도록 길이와 참거짓만 비교한다. */
const long = (length: number, id: string) => `${HEADER}${"A".repeat(length - HEADER.length - id.length)}${id}`;
const kept = (src: string) => readStudioDecodedPicture(src) !== undefined;
const keptFilter = (src: string, look: string) => readStudioFilteredPicture(src, look) !== undefined;
const filter = (src: string, look: string) => rememberStudioFilteredPicture(src, look, { width: 40, height: 20 } as HTMLCanvasElement);
const chars = () => snapshotStudioRasterPictureStore().chars;
const stubContext = () => vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as RenderingContext as never);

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
    expect(snapshotStudioRasterPictureStore()).toEqual({ entryCount: 2, pixels: half + 1, filteredPixels: 0, chars: 2 * (HEADER.length + 1), pendingChars: 0 });
    expect(rememberStudioDecodedPicture("data:image/png;base64,huge", decoded(STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS + 1, 1))).toBe(false);
    expect(readStudioDecodedPicture("data:image/png;base64,b")).toBeDefined();
  });

  it("다 풀리지 않은 그림과 임대 원본은 받지 않는다", () => {
    expect(rememberStudioDecodedPicture("data:image/png;base64,loading", decoded(10, 10, false))).toBe(false);
    expect(rememberStudioDecodedPicture("data:image/png;base64,broken", decoded(0, 0))).toBe(false);
    for (const src of ["studio-opfs-cas:a", "bg3d-lt-artifact:a", "procedural-svg://a"]) expect(rememberStudioDecodedPicture(src, decoded())).toBe(false);
  });

  it("넣을 수 있는 가장 긴 원본도 보관한다", () => {
    // 12 MB 파일을 그대로 담은 주소와, PNG로 다시 저장되며 길어진 실측 길이.
    for (const length of [Math.ceil(STUDIO_UPLOAD_MAX_SOURCE_FILE_BYTES / 3) * 4 + HEADER.length, 19_103_314, STUDIO_RASTER_PICTURE_STORE_MAX_SRC_CHARS]) {
      const src = long(length, "z");
      expect(rememberStudioDecodedPicture(src, decoded())).toBe(true);
      expect(kept(src)).toBe(true);
    }
    expect(rememberStudioDecodedPicture(long(STUDIO_RASTER_PICTURE_STORE_MAX_SRC_CHARS + 1, "z"), decoded())).toBe(false);
  });

  it("보관하지 못할 만큼 긴 원본은 GPU도 맡지 않는다", () => {
    const owned = (length: number) => isStudioSkiaDocumentElement({
      id: "a", type: "image", src: long(length, "z"), x: 0, y: 0, width: 10, height: 10, rotation: 0,
    } as El);
    expect(owned(STUDIO_RASTER_PICTURE_STORE_MAX_SRC_CHARS)).toBe(true);
    expect(owned(STUDIO_RASTER_PICTURE_STORE_MAX_SRC_CHARS + 1)).toBe(false);
  });

  it("510만 자짜리 그림 둘과 저마다의 필터 결과가 모두 남는다", () => {
    stubContext();
    const pictures = [long(5_100_000, "a"), long(5_100_000, "b")];
    for (const src of pictures) { rememberStudioDecodedPicture(src, decoded()); filter(src, "밝기"); }
    expect(pictures.map((src) => [kept(src), keptFilter(src, "밝기")])).toEqual([[true, true], [true, true]]);
    // 푼 그림과 필터 결과가 함께 쓰는 원본은 한 번만 센다.
    expect(chars()).toBe(2 * 5_100_000 + 4);
  });

  it("글자 수의 합이 넘으면 오래 쓰지 않은 것부터 버리고 방금 넣은 것은 남긴다", () => {
    const share = STUDIO_RASTER_PICTURE_STORE_MAX_CHARS / 4 + 1;
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => long(share, id)) as [string, string, string, string];
    for (const src of [a, b, c]) rememberStudioDecodedPicture(src, decoded());
    touchStudioDecodedPicture(a);
    rememberStudioDecodedPicture(d, decoded());
    expect([a, b, c, d].map(kept)).toEqual([true, false, true, true]);
    expect(chars()).toBe(3 * share);
    const longest = long(STUDIO_RASTER_PICTURE_STORE_MAX_SRC_CHARS, "z");
    rememberStudioDecodedPicture(longest, decoded());
    expect([a, c, d, longest].map(kept)).toEqual([false, false, false, true]);
    expect(chars()).toBe(STUDIO_RASTER_PICTURE_STORE_MAX_SRC_CHARS);
  });

  it("마스크가 든 긴 필터 열쇠도 글자 수에 넣고, 혼자 한도를 넘으면 베끼지 않는다", () => {
    const context = stubContext();
    const mask = "m".repeat(STUDIO_RASTER_PICTURE_STORE_MAX_CHARS / 2);
    filter(`${HEADER}a`, mask);
    expect(chars()).toBe(HEADER.length + 1 + mask.length);
    filter(`${HEADER}b`, mask);
    expect([keptFilter(`${HEADER}a`, mask), keptFilter(`${HEADER}b`, mask)]).toEqual([false, true]);
    context.mockClear();
    filter(`${HEADER}a`, mask + mask);
    expect(context).not.toHaveBeenCalled();
  });

  it("바꾸고 지우면 글자 수가 0으로 돌아온다", () => {
    stubContext();
    const src = long(1_000, "a"), asset = "/assets/a.png";
    rememberStudioDecodedPicture(src, decoded());
    rememberStudioDecodedPicture(src, decoded(20, 20));
    filter(src, "밝기");
    filter(src, "밝기");
    expect(chars()).toBe(1_002);
    // 다시 넣지 못한 그림은 앞 것도 남기지 않는다.
    rememberStudioDecodedPicture(src, decoded(STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS + 1, 1));
    expect([kept(src), keptFilter(src, "밝기"), chars()]).toEqual([false, true, 1_002]);
    forgetStudioDecodedPicture(src);
    rememberStudioDecodedPicture(asset, decoded());
    forgetStudioDecodedPicture(asset);
    forgetStudioDecodedPicture(asset);
    expect(snapshotStudioRasterPictureStore()).toEqual({ entryCount: 0, pixels: 0, filteredPixels: 0, chars: 0, pendingChars: 0 });
  });

  it("변할 수 있는 주소와 예산 임대가 필요한 원본은 보관하지 않는다", () => {
    stubContext();
    for (const src of ["https://example.invalid/a.png", "/api/image", "blob:a", "procedural-svg:render/a", "studio-opfs-cas:a"]) {
      expect(rememberStudioDecodedPicture(src, decoded())).toBe(false);
      filter(src, "밝기");
      expect([kept(src), keptFilter(src, "밝기")]).toEqual([false, false]);
    }
  });

  it("완료된 큰 그림과 떨어진 읽기는 같은 전체 글자 예산을 나눈다", () => {
    const src = long(19_103_314, "a");
    expect(rememberStudioDecodedPicture(src, decoded())).toBe(true);
    const cancel = vi.fn();
    retainStudioPendingPicture(long(19_103_314, "b"), cancel);
    expect(cancel).toHaveBeenCalledOnce();
    expect(kept(src)).toBe(true);
    expect(snapshotStudioRasterPictureStore().pendingChars).toBe(0);
  });

  it("진행 중 읽기 뒤 정확한 그림이 완성되면 같은 예산을 회복하고 전체 해제를 알린다", () => {
    const old = vi.fn(), recent = vi.fn();
    retainStudioPendingPicture(long(10_000_000, "a"), old);
    retainStudioPendingPicture(long(10_000_000, "b"), recent);
    const src = long(19_103_314, "z");
    rememberStudioDecodedPicture(src, decoded());
    expect([old.mock.calls.length, recent.mock.calls.length]).toEqual([1, 0]);
    const state = snapshotStudioRasterPictureStore();
    expect(state.chars + state.pendingChars).toBeLessThanOrEqual(STUDIO_RASTER_PICTURE_STORE_MAX_CHARS);
    clearStudioRasterPictureStore();
    expect(recent).toHaveBeenCalledOnce();
    expect(snapshotStudioRasterPictureStore()).toEqual({ entryCount: 0, pixels: 0, filteredPixels: 0, chars: 0, pendingChars: 0 });
  });

  it("떨어진 읽기도 공유 한도 안에서 이어가고, 합이 넘으면 오래된 것부터 취소한다", () => {
    const cancels = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    const releases = cancels.map((cancel, index) => retainStudioPendingPicture(long(10_000_000, String(index)), cancel));
    expect(cancels.map((cancel) => cancel.mock.calls.length)).toEqual([1, 0, 0, 0]);
    // 끝난 읽기는 한 번만 빠진다. 두 번 빼면 아래 읽기가 한도를 넘고도 취소되지 않는다.
    releases[1]!(); releases[1]!();
    const last = vi.fn();
    retainStudioPendingPicture(long(STUDIO_RASTER_PICTURE_STORE_MAX_SRC_CHARS, "z"), last);
    expect([...cancels, last].map((cancel) => cancel.mock.calls.length)).toEqual([1, 0, 1, 1, 0]);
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
      entryCount: 3, pixels: STUDIO_RASTER_PICTURE_STORE_MAX_PIXELS, filteredPixels: half + 1, chars: HEADER.length + 1 + 4, pendingChars: 0,
    });
    keepFiltered("너무 큼", STUDIO_RASTER_FILTERED_STORE_MAX_PIXELS + 1);
    expect(readStudioFilteredPicture("data:image/png;base64,a", "너무 큼")).toBeUndefined();
  });
});
