import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { decodeMotionUpload, downloadMotionArtifact, isMotionArtifactUrl, MOTION_ARTIFACT_LIMIT, motionMediaMime } from "./motion-provider-artifact";

const sample = Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0]);
const mediaUrl = "https://media.pixverse.ai/video/result.mp4";

describe("미디어 원본 경계", () => {
  it.each(["http://media.pixverse.ai/file", "https://media.pixverse.ai.evil.example/file", "https://user@media.pixverse.ai/file", "https://media.pixverse.ai:444/file", "https://127.0.0.1/file", "https://media.pixverse.ai/file#part"])("허용하지 않은 결과 주소 %s", (url) => {
    expect(isMotionArtifactUrl(url)).toBe(false);
  });
  it("공식 호스트에서 키·쿠키 없이 읽고 원본 해시를 돌려준다", async () => {
    const transport = vi.fn<typeof fetch>(async () => new Response(sample, { headers: { "content-length": String(sample.byteLength) } }));
    const result = await downloadMotionArtifact(mediaUrl, "video", transport);
    expect(result.bytes).toEqual(sample);
    expect(result.mime).toBe("video/mp4");
    expect(result.sha256).toBe(createHash("sha256").update(sample).digest("hex"));
    expect(transport.mock.calls[0][1]).toMatchObject({ credentials: "omit", redirect: "error", method: "GET" });
    expect(transport.mock.calls[0][1]?.headers).toBeUndefined();
  });
  it("호스트 검증 실패 시 외부 네트워크를 호출하지 않는다", async () => {
    const transport = vi.fn<typeof fetch>();
    await expect(downloadMotionArtifact("https://localhost/secret", "video", transport)).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });
  it("선언된 크기와 실제 크기 제한을 각각 검증한다", async () => {
    await expect(downloadMotionArtifact(mediaUrl, "video", async () => new Response(sample, { headers: { "content-length": String(MOTION_ARTIFACT_LIMIT + 1) } }))).rejects.toThrow();
    await expect(downloadMotionArtifact(mediaUrl, "video", async () => new Response(sample, { headers: { "content-length": "1" } }))).rejects.toThrow();
    await expect(downloadMotionArtifact(mediaUrl, "video", async () => new Response(sample, { headers: { "content-length": "100" } }))).rejects.toThrow();
  });
  it("미디어로 위장한 응답과 이미 취소한 요청을 받지 않는다", async () => {
    await expect(downloadMotionArtifact(mediaUrl, "video", async () => new Response("<html>not a video</html>"))).rejects.toThrow();
    const transport = vi.fn<typeof fetch>();
    await expect(downloadMotionArtifact(mediaUrl, "video", transport, AbortSignal.abort())).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });
  it("업로드는 정규 base64·MIME·허용 필드가 모두 맞아야 한다", () => {
    const data = `data:video/mp4;base64,${Buffer.from(sample).toString("base64")}`;
    expect(decodeMotionUpload({ data, name: "sample.mp4" }, "video").bytes).toEqual(sample);
    expect(() => decodeMotionUpload({ data, name: "sample.mp4", key: "not-allowed" }, "video")).toThrow();
    expect(() => decodeMotionUpload({ data: data.replace("video/mp4", "image/png"), name: "sample.png" }, "video")).toThrow();
    expect(() => decodeMotionUpload({ data: "data:video/mp4;base64,AA=", name: "sample.mp4" }, "video")).toThrow();
  });
  it("AAC의 ADTS 프레임을 MP3로 잘못 판정하지 않는다", () => {
    const adts = new Uint8Array(16); adts[0] = 255; adts[1] = 241;
    expect(() => motionMediaMime(adts, "audio")).toThrow();
  });
});
