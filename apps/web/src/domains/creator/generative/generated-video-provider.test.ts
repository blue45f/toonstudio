import { describe, expect, it, vi } from "vitest";
import { cancelGeneratedVideoProvider, downloadGeneratedVideoProvider, generatedVideoProviderInput, generatedVideoQueueUrl, pollGeneratedVideoProvider, readGeneratedVideoSourceImage, submitGeneratedVideoProvider, type GeneratedVideoProviderInput } from "./generated-video-provider";

const input: GeneratedVideoProviderInput = { engine: "veo", image: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=", prompt: "카메라를 천천히 이동", durationSec: 6, generateAudio: true, aspect: "16:9", costConfirmed: true };
const key = "synthetic-test-key";
const id = "request-one";
function json(value: unknown, status = 200): Response { return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } }); }
function dependencies(fetcher: typeof fetch) { return { fetch: fetcher, signal: new AbortController().signal }; }

describe("사용자 계정 영상 공급자의 실제 HTTP 계약", () => {
  it("세 엔진의 서로 다른 원본·길이 필드를 공식 schema대로 구성한다", () => {
    expect(generatedVideoProviderInput(input)).toMatchObject({ image_url: input.image, duration: "6s", generate_audio: true, aspect_ratio: "16:9", resolution: "720p" });
    const kling = generatedVideoProviderInput({ ...input, engine: "kling" });
    expect(kling).toMatchObject({ start_image_url: input.image, duration: "6", enable_safety_checker: true });
    expect(kling).not.toHaveProperty("image_url"); expect(kling).not.toHaveProperty("aspect_ratio");
    expect(generatedVideoProviderInput({ ...input, engine: "seedance" })).toMatchObject({ duration: "6", codec: "H264", bitrate_mode: "standard" });
  });

  it("과금 미확인·엔진별 길이·원본 서명 오류는 HTTP 전에 거절한다", async () => {
    const fetcher = vi.fn<typeof fetch>();
    for (const invalid of [{ ...input, costConfirmed: false }, { ...input, durationSec: 5 }, { ...input, image: "data:image/png;base64,YmFk" }, { ...input, prompt: " " }]) {
      await expect(submitGeneratedVideoProvider(invalid, key, dependencies(fetcher))).rejects.toThrow();
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("고정된 제출 주소에만 키를 보내고 응답의 다른 작업 주소를 따라가지 않는다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ request_id: id, status_url: generatedVideoQueueUrl("veo", id, "status") }));
    await expect(submitGeneratedVideoProvider(input, key, dependencies(fetcher))).resolves.toBe(id);
    expect(fetcher).toHaveBeenCalledWith("https://queue.fal.run/fal-ai/veo3.1/fast/image-to-video", expect.objectContaining({ method: "POST", credentials: "omit", redirect: "error", headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" } }));
    fetcher.mockResolvedValueOnce(json({ request_id: id, status_url: "https://invalid.example/status" }));
    await expect(submitGeneratedVideoProvider(input, key, dependencies(fetcher))).rejects.toThrow("주소");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("COMPLETED의 성공·실패·실제 취소와 다른 요청 ID를 구분한다", async () => {
    const fetcher = vi.fn<typeof fetch>();
    for (const [response, state] of [
      [{ request_id: id, status: "COMPLETED" }, "completed"],
      [{ request_id: id, status: "COMPLETED", error: "Failed", error_type: "runner_server_error" }, "failed"],
      [{ request_id: id, status: "COMPLETED", error_type: "client_cancelled" }, "cancelled"],
      [{ request_id: id, status: "IN_PROGRESS" }, "running"],
    ] as const) {
      fetcher.mockResolvedValueOnce(json(response));
      await expect(pollGeneratedVideoProvider("veo", id, key, dependencies(fetcher))).resolves.toBe(state);
    }
    fetcher.mockResolvedValueOnce(json({ request_id: "another-request", status: "COMPLETED" }));
    await expect(pollGeneratedVideoProvider("veo", id, key, dependencies(fetcher))).rejects.toThrow("다른");
  });

  it("실제 취소 OK와 202 ACK를 구분하고 400 완료·404 누락을 취소로 위장하지 않는다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ status: "OK" })).mockResolvedValueOnce(json({ status: "CANCELLATION_REQUESTED" }, 202)).mockResolvedValueOnce(json({ status: "ALREADY_COMPLETED" }, 400)).mockResolvedValueOnce(json({ status: "NOT_FOUND" }, 404));
    await expect(cancelGeneratedVideoProvider("kling", id, key, dependencies(fetcher))).resolves.toBe("cancelled");
    await expect(cancelGeneratedVideoProvider("kling", id, key, dependencies(fetcher))).resolves.toBe("cancel-requested");
    await expect(cancelGeneratedVideoProvider("kling", id, key, dependencies(fetcher))).rejects.toThrow("완료");
    await expect(cancelGeneratedVideoProvider("kling", id, key, dependencies(fetcher))).rejects.toThrow("찾지");
    expect(fetcher.mock.calls.every(([url, init]) => url === "https://queue.fal.run/fal-ai/kling-video/requests/request-one/cancel" && init?.method === "PUT")).toBe(true);
  });

  it("영상 산출물 다운로드에는 키·쿠키를 보내지 않고 실제 파일 서명을 읽는다", async () => {
    const video = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]);
    const url = "https://v3.fal.media/files/video.webm";
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ video: { url, content_type: "video/webm", file_size: video.length } })).mockResolvedValueOnce(new Response(video));
    const blob = await downloadGeneratedVideoProvider("veo", id, key, dependencies(fetcher));
    expect(blob.type).toBe("video/webm"); expect(new Uint8Array(await blob.arrayBuffer())).toEqual(video);
    expect(fetcher.mock.calls[1]).toEqual([url, expect.objectContaining({ credentials: "omit", redirect: "error" })]);
    expect(fetcher.mock.calls[1]?.[1]).not.toHaveProperty("headers");
  });

  it("외부·위장 호스트, 다른 bucket, 사용자정보·fragment 주소는 다운로드하지 않는다", async () => {
    for (const url of ["https://fal.media.invalid.test/a", "https://127.0.0.1/a", "https://storage.googleapis.com/other/a", "https://fal.media/a#part", "http://fal.media/a"]) {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ video: { url } }));
      await expect(downloadGeneratedVideoProvider("veo", id, key, dependencies(fetcher))).rejects.toThrow();
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });

  it("용량 초과·불완전 파일·가짜 영상은 원본으로 반환하지 않는다", async () => {
    for (const response of [new Response("bad video"), new Response("tiny", { headers: { "content-length": String(65 * 1024 * 1024) } })]) {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ video: { url: "https://fal.media/test.mp4", file_size: 10 } })).mockResolvedValueOnce(response);
      await expect(downloadGeneratedVideoProvider("veo", id, key, dependencies(fetcher))).rejects.toThrow();
    }
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ video: { url: "https://fal.media/test.mp4" } })).mockResolvedValueOnce(new Response("not a video"));
    await expect(downloadGeneratedVideoProvider("veo", id, key, dependencies(fetcher))).rejects.toThrow("영상 파일");
  });

  it("취소된 읽기·잘못된 키·너무 큰 JSON에는 추가 네트워크 요청을 하지 않는다", async () => {
    const fetcher = vi.fn<typeof fetch>(); const controller = new AbortController(); controller.abort();
    await expect(submitGeneratedVideoProvider(input, key, { fetch: fetcher, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    await expect(submitGeneratedVideoProvider(input, "invalid\nkey", dependencies(fetcher))).rejects.toThrow("API 키");
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(new Response("a".repeat(256 * 1024 + 1)));
    await expect(submitGeneratedVideoProvider(input, key, dependencies(fetcher))).rejects.toThrow("용량");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("엔진별 실제 생성 해상도 계약", () => {
  it("Veo의 HD와 Seedance Fast의 SD/HD 한도를 서로 섞지 않는다", () => {
    expect(generatedVideoProviderInput({ ...input, engine: "veo", resolution: "1080p" })).toMatchObject({ resolution: "1080p" });
    expect(generatedVideoProviderInput({ ...input, engine: "seedance", resolution: "480p" })).toMatchObject({ resolution: "480p" });
    expect(() => generatedVideoProviderInput({ ...input, engine: "seedance", resolution: "1080p" })).toThrow("해상도");
    expect(() => generatedVideoProviderInput({ ...input, engine: "veo", resolution: "480p" })).toThrow("해상도");
  });
  it("Kling Pro에 미지원 resolution 파라미터를 보내지 않는다", () => {
    const body = generatedVideoProviderInput({ ...input, engine: "kling", resolution: "provider-default" });
    expect(body).not.toHaveProperty("resolution");
    expect(() => generatedVideoProviderInput({ ...input, engine: "kling", resolution: "1080p" })).toThrow("해상도");
    expect(generatedVideoProviderInput(input).resolution).toBe("720p");
  });
});

describe("장면 이미지 입력 검사", () => {
  it("큰 원본은 반복 그룹의 호출 스택을 소모하지 않고 읽고 잘못된 패딩을 거절한다", () => {
    const header = "data:image/png;base64,";
    const body = btoa("\x89PNG\r\n\x1a\n" + "x".repeat(4 * 1024 * 1024));
    const { bytes } = readGeneratedVideoSourceImage(header + body);
    expect(bytes.length).toBe(4 * 1024 * 1024 + 8);
    expect(bytes[0]).toBe(137);
    expect(bytes.at(-1)).toBe(120);
    for (const bad of ["", "iVBORw0KGgo", "iVBORw0KGgo=====", "iVBORw0KGg=Z", "iVBO Rw0KGgo"]) {
      expect(() => readGeneratedVideoSourceImage(header + bad)).toThrow();
    }
  });
});
