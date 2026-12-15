import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createLipSyncDisclosure, lipSyncRasterProvenance } from "./lip-sync-disclosure";
import { correctLipSyncRange, createLipSyncPlan, DEFAULT_LIP_SYNC_PLACEMENT, type LipSyncRaster } from "./lip-sync-model";
import { storyLipSyncSource } from "../planning/story-beats/story-lip-sync-source";
import type { StudioMediaProvenance } from "../media-provenance/studio-media-provenance";

const dataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const image: LipSyncRaster = { dataUrl, width: 1, height: 1 };
const hash = createHash("sha256").update(Buffer.from(dataUrl.split(",")[1] ?? "", "base64")).digest("hex");
const knownProvenance: StudioMediaProvenance = { schemaVersion: 1, origin: "ai-generated", provider: "fixture", model: "fixture-artwork", sourceSha256: hash };
const known: LipSyncRaster = { ...image, provenance: knownProvenance };
const audio = { name: "fixture.wav", blob: new Blob(["explicit audio bytes"], { type: "audio/wav" }), sampleRate: 24000, channels: [new Float32Array(24000)], durationSec: 1 };

describe("2D 립싱크의 실제 파일 연결과 생성 이력 구분", () => {
  it("생성 기준컷만 optional 이력을 전달하고 일반 래스터는 출처 미확인으로 해시한다", () => {
    const original = { ...image, model: "fixture", provider: "fixture", prompt: "원본 프롬프트", createdAtIso: "2026-12-09T00:00:00.000Z", inputFingerprint: "legacy-not-a-sha" };
    const before = JSON.stringify(original); const source = storyLipSyncSource(original);
    expect(source?.provenance).toMatchObject({ schemaVersion: 1, origin: "ai-generated", model: "fixture" });
    expect(source?.provenance?.inputFingerprint).toBeUndefined(); expect(source?.dataUrl).toBe(dataUrl);
    expect(lipSyncRasterProvenance(image)).toEqual({ schemaVersion: 1, origin: "unknown", sourceSha256: hash });
    expect(lipSyncRasterProvenance(known).sourceSha256).toBe(hash); expect(storyLipSyncSource(undefined)).toBeNull();
    expect(JSON.stringify(original)).toBe(before);
  });
  it("다른 바이트의 이력이나 잘못된 metadata를 실제 원본에 붙이지 않는다", () => {
    expect(() => lipSyncRasterProvenance({ ...known, provenance: { ...knownProvenance, sourceSha256: "b".repeat(64) } })).toThrow("해시");
    expect(() => lipSyncRasterProvenance({ ...known, provenance: { ...knownProvenance, model: "bad\nmodel" } })).toThrow();
  });
  it("실제 입력·출력 SHA와 DSP 계획을 unsigned JSON으로 보존한다", async () => {
    const output = new Blob(["explicit final WebM bytes"], { type: "video/webm" });
    const plan = correctLipSyncRange(createLipSyncPlan(audio), 0, 0.5, "E");
    const record = await createLipSyncDisclosure({ base: known, mouths: { closed: image, open: image, wide: image }, audio, plan, placement: DEFAULT_LIP_SYNC_PLACEMENT, output });
    expect(record.base.provenance.sourceSha256).toBe(hash); expect(record.base.provenance.origin).toBe("ai-generated");
    expect(record.audio.sha256).toBe(createHash("sha256").update(new Uint8Array(await audio.blob.arrayBuffer())).digest("hex"));
    expect(record.output.sha256).toBe(createHash("sha256").update(new Uint8Array(await output.arrayBuffer())).digest("hex"));
    expect(record.method).toBe("on-device-2d-audio-compositing"); expect(record.plan.corrections).toEqual(plan.corrections);
    expect(record.plan).not.toHaveProperty("origin"); expect(record.visibleLabel).toBe("AI GENERATED");
    expect(record.verification.authenticatedSignature).toBe(false); expect(record.verification.c2paSignatureStatus).toBe("not-verified");
    expect(await output.text()).toBe("explicit final WebM bytes");
  });
  it("실제로 사용하지 않은 AI 입모양은 표시 근거에 넣지 않는다", async () => {
    const plan = createLipSyncPlan(audio); const input = { base: image, mouths: { closed: image, open: image, wide: known }, audio, plan, placement: DEFAULT_LIP_SYNC_PLACEMENT, output: new Blob(["output"]) };
    const unmarked = await createLipSyncDisclosure(input); expect(unmarked.aiGeneratedContentIncluded).toBe(false);
    expect(unmarked.mouths.find(value => value.shape === "wide")?.used).toBe(false);
    const marked = await createLipSyncDisclosure({ ...input, plan: correctLipSyncRange(plan, 0, 0.5, "E") });
    expect(marked.aiGeneratedContentIncluded).toBe(true); expect(marked.mouths.find(value => value.shape === "wide")?.used).toBe(true);
  });
  it("원본 또는 결과 해시 확인 중 취소하면 기록을 완료하지 않는다", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(createLipSyncDisclosure({ base: known, mouths: { closed: image, open: image }, audio, plan: createLipSyncPlan(audio), placement: DEFAULT_LIP_SYNC_PLACEMENT, output: new Blob(["output"]), signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});
