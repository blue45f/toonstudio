import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { defaultGeneratedVideoEdit, joinGeneratedVideoClips, splitGeneratedVideoClip, type EditableGeneratedClip } from "./generated-video-edit";
import { emptyGeneratedVideoProject, snapshotGeneratedVideoProject, parseStoredGeneratedVideoProject, type GeneratedVideoProject } from "./generated-video-project";
import { createGeneratedVideoDisclosure } from "./generated-video-disclosure";
import type { GeneratedVideoAudioTrack } from "./generated-video-audio";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const ai = { schemaVersion: 1 as const, origin: "ai-generated" as const, provider: "fal", model: "model-1", providerRequestId: "request-1", inputFingerprint: "a".repeat(64) };
function clip(provenance?: EditableGeneratedClip["provenance"]): EditableGeneratedClip {
  return { id: "clip", name: "원본.webm", caption: "원본 자막", blob: new Blob(["original-video"], { type: "video/webm" }), provenance,
    source: { durationSec: 2, width: 320, height: 180, mimeType: "video/webm" }, edit: { ...defaultGeneratedVideoEdit(2), reverse: true } };
}
function voice(volume = 1): GeneratedVideoAudioTrack {
  return { id: "voice", name: "AI 대사.wav", blob: new Blob(["original-voice"], { type: "audio/wav" }), channels: [new Float32Array(8000)], sampleRate: 8000, durationSec: 1,
    timelineStartSec: 0, sourceStartSec: 0, sourceEndSec: 1, volume, provenance: { ...ai, provider: "voice", sourceSha256: sha("original-voice") } };
}
function project(): GeneratedVideoProject { return { ...emptyGeneratedVideoProject(), clips: [clip()], audioTracks: [voice()] }; }
const output = new Blob(["derived-output"], { type: "video/webm" });

describe("영상의 실제 원본·편집·AI 표시 기록", () => {
  it("영상·음성의 optional 출처를 strict snapshot과 저장 schema가 보존한다", () => {
    const value = { ...project(), clips: [clip({ ...ai, sourceSha256: sha("original-video") })] };
    const snapshot = snapshotGeneratedVideoProject(value); expect(snapshot.clips[0]?.provenance).toEqual(value.clips[0]?.provenance);
    expect(snapshot.audioTracks[0]?.provenance).toEqual(value.audioTracks[0]?.provenance);
    const stored = { schemaVersion: 2, scope: { ownerId: "a", projectId: "p" }, revision: "r", savedAtIso: "2026-12-09T00:00:00Z", outputSettings: snapshot.outputSettings,
      captions: [], includeAudio: true, includeSourceAudio: true,
      clips: snapshot.clips.map(({ blob, ...item }) => ({ ...item, asset: { hash: "sha256:" + sha("original-video"), bytes: blob.size, mime: blob.type } })),
      audioTracks: snapshot.audioTracks.map(({ blob, channels: _channels, sampleRate: _sampleRate, ...item }) => ({ ...item, asset: { hash: "sha256:" + sha("original-voice"), bytes: blob.size, mime: blob.type } })),
    };
    expect(parseStoredGeneratedVideoProject(stored).audioTracks[0]?.provenance).toEqual(value.audioTracks[0]?.provenance);
    expect(() => parseStoredGeneratedVideoProject({ ...stored, clips: stored.clips.map((item) => ({ ...item, provenance: { ...ai, sourceSha256: "0".repeat(64) } })) })).toThrow("원본 해시");
  });
  it("분할·합치기는 출처를 보존하며 다른 출처를 조용히 버려 합치지 않는다", () => {
    const first = clip(ai); const [a, b] = splitGeneratedVideoClip(first, 1, "second");
    expect(a.provenance).toEqual(ai); expect(b.provenance).toEqual(ai); expect(joinGeneratedVideoClips(a, b).provenance).toEqual(ai);
    expect(() => joinGeneratedVideoClips(a, { ...b, provenance: undefined })).toThrow(); expect(a.blob).toBe(first.blob);
  });
  it("영상 원본의 실제 해시와 편집 시각을 출력 해시에 연결하며 서명을 주장하지 않는다", async () => {
    const value = { ...project(), clips: [clip({ ...ai, sourceSha256: sha("original-video") })], includeAudio: true };
    const record = await createGeneratedVideoDisclosure(value, output);
    expect(record.output.sha256).toBe(sha("derived-output")); expect(record.clips[0]?.provenance.sourceSha256).toBe(sha("original-video"));
    expect(record.clips[0]?.edit.reverse).toBe(true); expect(record.audio[0]?.provenance.sourceSha256).toBe(sha("original-voice"));
    expect(record.aiGeneratedContentIncluded).toBe(true); expect(record.visibleLabel).toBe("AI GENERATED");
    expect(record.verification).toEqual({ authenticatedSignature: false, c2paSignatureStatus: "not-verified", synthIdStatus: "not-verified", derivedWatermarkPreservation: "not-guaranteed" });
    expect(JSON.stringify(record)).not.toMatch(/apiKey|Authorization|https:\/\//u);
  });
  it("AI 오디오는 포함·양수 음량일 때만 출력 표시 판단에 들어간다", async () => {
    expect((await createGeneratedVideoDisclosure(project(), output)).aiGeneratedContentIncluded).toBe(false);
    expect((await createGeneratedVideoDisclosure({ ...project(), includeAudio: true }, output)).aiGeneratedContentIncluded).toBe(true);
    expect((await createGeneratedVideoDisclosure({ ...project(), includeAudio: true, audioTracks: [voice(0)] }, output)).aiGeneratedContentIncluded).toBe(false);
  });
  it("기존 원본 바이트가 출처 해시와 다르면 내보내기 기록을 만들지 않는다", async () => {
    await expect(createGeneratedVideoDisclosure({ ...project(), clips: [clip({ ...ai, sourceSha256: "0".repeat(64) })] }, output)).rejects.toThrow("원본 해시");
  });
});
