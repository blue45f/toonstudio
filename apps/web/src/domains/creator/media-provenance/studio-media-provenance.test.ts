import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { bindStudioMediaOriginal, hasStudioAiMedia, studioMediaBlobSha256, studioMediaProvenanceSchema, withStudioMediaSourceHash } from "./studio-media-provenance";

const ai = { schemaVersion: 1 as const, origin: "ai-generated" as const, provider: "fal", model: "fal-ai/video/model", providerRequestId: "request-1" };
describe("서명하지 않은 미디어 출처 계약", () => {
  it("한도·제어문자·URL·인증 주장·비밀 필드·잘못된 해시를 거부한다", () => {
    for (const patch of [
      { provider: "p".repeat(81) }, { model: "m".repeat(241) }, { provider: "fal\nsecret" },
      { model: "https://signed.example.test/result?token=not-real" }, { apiKey: "test-only" },
      { authenticatedSignature: true }, { c2paCompatible: true }, { providerRequestId: "id/other" },
      { sourceSha256: "sha256:" + "a".repeat(64) }, { inputFingerprint: "legacy-unverified" }, { generatedAtIso: "not a date" },
    ]) expect(studioMediaProvenanceSchema.safeParse({ ...ai, ...patch }).success).toBe(false);
    expect(studioMediaProvenanceSchema.parse({ ...ai, inputFingerprint: "a".repeat(64), generatedAtIso: "2026-12-09T01:02:03+09:00" })).toMatchObject(ai);
  });
  it("가져온 파일을 사람 제작으로 추정하지 않고 실제 원본 해시에 묶는다", async () => {
    const bytes = "immutable original"; const blob = new Blob([bytes]); const sha = createHash("sha256").update(bytes).digest("hex");
    expect(await bindStudioMediaOriginal(blob)).toEqual({ schemaVersion: 1, origin: "unknown", sourceSha256: sha });
    expect(await bindStudioMediaOriginal(blob, { ...ai, sourceSha256: sha })).toEqual({ ...ai, sourceSha256: sha });
    await expect(bindStudioMediaOriginal(blob, { ...ai, sourceSha256: "0".repeat(64) })).rejects.toThrow("원본 해시");
    expect(await blob.text()).toBe(bytes);
  });
  it("1MiB를 넘는 파일을 조각별로 정확히 해시하고 취소를 지킨다", async () => {
    const bytes = new Uint8Array(1024 * 1024 + 173).map((_, index) => index % 251); const blob = new Blob([bytes]);
    expect(await studioMediaBlobSha256(blob)).toBe(createHash("sha256").update(bytes).digest("hex"));
    const controller = new AbortController(); controller.abort();
    await expect(studioMediaBlobSha256(blob, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
  it("표시는 알려진 AI 기록에만 붙고 다른 잘못된 기록도 무시하지 않는다", () => {
    expect(hasStudioAiMedia([undefined, { schemaVersion: 1, origin: "unknown" }])).toBe(false);
    expect(hasStudioAiMedia([undefined, ai])).toBe(true);
    expect(withStudioMediaSourceHash(ai, "a".repeat(64)).sourceSha256).toBe("a".repeat(64));
  });
});
