// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import {
  inspectScenarioImage,
  validatedScenarioImage,
  validatedScenarioVideo,
} from "./scenario-runtime-media";

const png = (): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(LAYERED_TEST_PNG), (value) => value.charCodeAt(0));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("생성 이미지의 실제 형식과 디코딩 경계", () => {
  it("엄격한 PNG 구조와 실제 디코딩 크기를 확인하고 영속 가능한 data URL로 전달한다", async () => {
    const close = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 2, height: 2, close })
    );
    expect(await validatedScenarioImage(png(), "image/png")).toBe(
      `data:image/png;base64,${LAYERED_TEST_PNG}`
    );
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("MIME만 PNG인 잘린 데이터와 잘못된 MIME을 디코딩 전에 거부한다", async () => {
    const bitmap = vi.fn();
    vi.stubGlobal("createImageBitmap", bitmap);
    await expect(
      validatedScenarioImage(new Uint8Array([137, 80, 78, 71]), "image/png")
    ).rejects.toThrow(/PNG/u);
    expect(() => inspectScenarioImage(png(), "image/jpeg")).toThrow();
    expect(bitmap).not.toHaveBeenCalled();
  });
  it("헤더가 선언한 과대 픽셀을 디코딩 전에 차단한다", async () => {
    const bytes = png();
    new DataView(bytes.buffer).setUint32(16, 20_000, false);
    const bitmap = vi.fn();
    vi.stubGlobal("createImageBitmap", bitmap);
    await expect(validatedScenarioImage(bytes, "image/png")).rejects.toThrow(
      /크기/u
    );
    expect(bitmap).not.toHaveBeenCalled();
  });
  it("헤더와 실제 크기가 다르면 이미지를 적용하지 않고 bitmap을 해제한다", async () => {
    const close = vi.fn();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 1, height: 2, close })
    );
    await expect(validatedScenarioImage(png(), "image/png")).rejects.toThrow(
      /실제/u
    );
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("디코딩 중 취소해도 늦은 bitmap을 해제하고 적용하지 않는다", async () => {
    const controller = new AbortController();
    const close = vi.fn();
    let resolveBitmap:
      | ((value: { width: number; height: number; close: () => void }) => void)
      | undefined;
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(
        () =>
          new Promise((resolve) => {
            resolveBitmap = resolve;
          })
      )
    );
    const pending = validatedScenarioImage(
      png(),
      "image/png",
      controller.signal
    );
    controller.abort();
    resolveBitmap?.({ width: 2, height: 2, close });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(close).toHaveBeenCalledTimes(1);
  });
});

function mockDecodedVideo(width: number, duration = 1): void {
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:validated-video");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(
    width
  );
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(2);
  vi.spyOn(HTMLMediaElement.prototype, "duration", "get").mockReturnValue(
    duration
  );
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(
    () => undefined
  );
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(
    () => undefined
  );
  vi.spyOn(HTMLMediaElement.prototype, "src", "set").mockImplementation(
    function (this: HTMLMediaElement) {
      queueMicrotask(() => {
        this.dispatchEvent(new Event("loadedmetadata"));
        this.dispatchEvent(new Event("loadeddata"));
      });
    }
  );
}
const mp4Header = (): Uint8Array<ArrayBuffer> =>
  new Uint8Array([
    0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0,
  ]);
describe("디렉터 영상의 미리보기 수명", () => {
  it("영상 헤더가 아닌 데이터에는 object URL도 만들지 않는다", async () => {
    const create = vi.spyOn(URL, "createObjectURL");
    await expect(
      validatedScenarioVideo(new Uint8Array([1, 2, 3]), "video/mp4")
    ).rejects.toThrow(/MP4/u);
    expect(create).not.toHaveBeenCalled();
  });
  it("브라우저의 메타데이터와 첫 프레임 준비를 모두 확인한다", async () => {
    mockDecodedVideo(2);
    expect(await validatedScenarioVideo(mp4Header(), "video/mp4")).toBe(
      "blob:validated-video"
    );
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalled();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });
  it.each([
    [20_000, 1],
    [2, Infinity],
    [2, 121],
  ])(
    "과대 화면·무한 또는 긴 영상은 해제한다 (%d, %d)",
    async (width, duration) => {
      mockDecodedVideo(width, duration);
      await expect(
        validatedScenarioVideo(mp4Header(), "video/mp4")
      ).rejects.toThrow();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:validated-video");
    }
  );
});
