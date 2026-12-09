// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { encodeStudioProductionBackup, decodeStudioProductionBackup } from "./studio-production-backup-codec";
import { uploadPersonalCloudBackup } from "./personal-cloud-backup-transfer";
import { parseCloudBackupManifest } from "./personal-cloud-backup-model";
import { BACKUP_SCOPE, BACKUP_PNG, backupPackage, backupStory, backupVideo, backupMediaPorts, backupRemote } from "./personal-cloud-backup-test-fixtures";

async function roundtrip() {
  const ports = backupMediaPorts();
  const original = { scope: BACKUP_SCOPE, projectTitle: "원본을 가진 작품", basePackage: backupPackage(), story: backupStory(), video: backupVideo() };
  const draft = await encodeStudioProductionBackup(original, ports);
  const h = backupRemote(); const uploaded = await uploadPersonalCloudBackup(draft, h.remote, { validateSource: async () => true });
  const blobs = new Map(draft.parts.map((part) => [part.hash, part.blob]));
  return { original, draft, uploaded, blobs, ports };
}

describe("콘티·영상 개인 클라우드 원본 패키지", () => {
  it("같은 생성·참조·원본 이미지를 한 번만 저장하고 영상 split 원본·전체 편집·출력 설정을 되살린다", async () => {
    const h = await roundtrip();
    expect(h.draft.parts).toHaveLength(4); // 기존 workspace 패키지, 이미지, 영상, 오디오
    expect(JSON.stringify(h.draft.story)).not.toContain("base64");
    const restored = await decodeStudioProductionBackup(h.uploaded.manifest, h.blobs, undefined, h.ports);
    expect(restored.story).toEqual(h.original.story); expect(restored.story?.cuts[0]?.generatedImage?.dataUrl).toBe(BACKUP_PNG);
    expect(restored.video?.outputSettings).toEqual({ mode: "preset", aspectRatio: "9:16", resolution: "1080p" });
    expect(restored.video?.clips.map((item) => item.edit)).toEqual(h.original.video.value.clips.map((item) => item.edit));
    expect(restored.video?.captions).toEqual(h.original.video.value.captions); expect(restored.video?.sourceAudioVolumes).toEqual(h.original.video.value.sourceAudioVolumes);
    expect(restored.video?.includeSourceAudio).toBe(true); expect(restored.video?.audioTracks[0]?.volume).toBe(.5);
    expect(h.ports.probeVideo).toHaveBeenCalledTimes(1); expect(h.ports.decodeAudio).toHaveBeenCalledTimes(1);
    const original = h.original.video.value.clips[0]; const actual = restored.video?.clips[0];
    if (!original || !actual) throw new Error("원본 없음");
    expect(await actual.blob.arrayBuffer()).toEqual(await original.blob.arrayBuffer());
    expect(restored.basePackage.size).toBe(h.original.basePackage.blob.size);
  });
  it("원본 누락·해시 손상·추가 unknown 필드는 부분 복원하지 않는다", async () => {
    const h = await roundtrip(); const original = h.draft.parts[1]; if (!original) throw new Error("원본 없음");
    h.blobs.delete(original.hash);
    await expect(decodeStudioProductionBackup(h.uploaded.manifest, h.blobs, undefined, h.ports)).rejects.toThrow(/missing|누락/u);
    h.blobs.set(original.hash, new Blob(["corrupt"]));
    await expect(decodeStudioProductionBackup(h.uploaded.manifest, h.blobs, undefined, h.ports)).rejects.toThrow(/hash|SHA/u);
    expect(() => parseCloudBackupManifest({ ...h.uploaded.manifest, accessToken: "not-allowed" })).toThrow();
    const { story: _story, ...missingStory } = h.uploaded.manifest;
    expect(() => parseCloudBackupManifest(missingStory)).toThrow();
  });
  it("이미지 크기·영상 메타데이터·오디오 길이는 실제 해독 결과와 다르면 거절한다", async () => {
    const h = await roundtrip();
    h.ports.decodeImage.mockResolvedValueOnce({ width: 2, height: 1, source: {} });
    await expect(decodeStudioProductionBackup(h.uploaded.manifest, h.blobs, undefined, h.ports)).rejects.toThrow(/dimensions|크기/u);
    h.ports.probeVideo.mockResolvedValueOnce({ durationSec: 4, width: 640, height: 180, mimeType: "video/webm" });
    await expect(decodeStudioProductionBackup(h.uploaded.manifest, h.blobs, undefined, h.ports)).rejects.toThrow(/metadata|정보/u);
    h.ports.decodeAudio.mockImplementationOnce(async (file) => ({ ...h.original.video.value.audioTracks[0], ...await backupMediaPorts().decodeAudio(file), durationSec: 2 }));
    await expect(decodeStudioProductionBackup(h.uploaded.manifest, h.blobs, undefined, h.ports)).rejects.toThrow(/duration|길이/u);
  });
  it("외부 이미지 URL·누락 필드·원본 참조 위조를 조용히 버리지 않는다", async () => {
    const story = backupStory();
    await expect(encodeStudioProductionBackup({ scope: BACKUP_SCOPE, projectTitle: "작품", basePackage: backupPackage(), story: { ...story, artStyle: { ...story.artStyle, referenceImages: ["https://example.test/private.png"] } }, video: null }, backupMediaPorts())).rejects.toThrow();
    const h = await roundtrip();
    await expect(decodeStudioProductionBackup({ ...h.uploaded.manifest, story: { $backupMedia: "sha256:" + "0".repeat(64) } }, h.blobs, undefined, h.ports)).rejects.toThrow();
    const controller = new AbortController(); controller.abort();
    await expect(decodeStudioProductionBackup(h.uploaded.manifest, h.blobs, controller.signal, h.ports)).rejects.toMatchObject({ code: "cancelled" });
  });
});
