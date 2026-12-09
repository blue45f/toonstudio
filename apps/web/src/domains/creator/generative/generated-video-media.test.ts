import { describe, expect, it, vi } from "vitest";
import { GENERATED_VIDEO_LIMITS } from "./generated-video-edit";
import { assertGeneratedVideoActive, generatedVideoDelay, generatedVideoMime } from "./generated-video-media";

const webm = Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 0);
const mp4 = Uint8Array.of(0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109);

describe("영상 입력 경계", () => {
  it("확장자 대신 실제 MP4/WebM 시그니처와 MIME을 함께 확인한다", async () => {
    await expect(generatedVideoMime(new Blob([webm], { type: "video/webm" }))).resolves.toBe("video/webm");
    await expect(generatedVideoMime(new Blob([mp4], { type: "video/mp4" }))).resolves.toBe("video/mp4");
    await expect(generatedVideoMime(new Blob([webm]))).resolves.toBe("video/webm");
    await expect(generatedVideoMime(new Blob([webm], { type: "video/mp4" }))).rejects.toThrow("실제 MP4");
    await expect(generatedVideoMime(new Blob(["not a video"], { type: "video/webm" }))).rejects.toThrow("실제 MP4");
  });

  it("빈 입력과 64MiB 초과 입력은 읽기 전에 거절한다", async () => {
    await expect(generatedVideoMime(new Blob())).rejects.toThrow("0바이트");
    const oversized = new Blob([webm]);
    Object.defineProperty(oversized, "size", { value: GENERATED_VIDEO_LIMITS.maxSourceBytes + 1 });
    const read = vi.spyOn(oversized, "slice");
    await expect(generatedVideoMime(oversized)).rejects.toThrow("64 MiB");
    expect(read).not.toHaveBeenCalled();
  });

  it("취소를 대기 전과 대기 도중 모두 전파한다", async () => {
    const controller = new AbortController();
    const waiting = generatedVideoDelay(1_000, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    expect(() => assertGeneratedVideoActive(controller.signal)).toThrow();
    await expect(generatedVideoDelay(0, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
