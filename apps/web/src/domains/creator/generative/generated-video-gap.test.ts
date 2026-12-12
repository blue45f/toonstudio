import { describe, expect, it, vi } from "vitest";
import { canUndoGeneratedVideoGap, captureGeneratedVideoGapChange, insertGeneratedVideoGap, setGeneratedVideoGap, undoGeneratedVideoGap } from "./generated-video-gap";
import { createGeneratedVideoComposition, generatedVideoCompositionLayersAt } from "./generated-video-composition";
import { canJoinGeneratedVideoClips, defaultGeneratedVideoEdit, splitGeneratedVideoClip, validateGeneratedVideoEdit, type EditableGeneratedClip } from "./generated-video-edit";
import { generatedVideoCaptionAt } from "./generated-video-captions";
import { mixGeneratedVideoAudio, type GeneratedVideoAudioTrack } from "./generated-video-audio";
import { generatedVideoProjectFingerprint, snapshotGeneratedVideoProject, type GeneratedVideoProject } from "./generated-video-project";

vi.mock("@/shared/lib/i18n", () => ({ translateNow: (key: string) => key }));
function clip(id: string, gapBeforeSec?: number): EditableGeneratedClip {
  return { id, name: id, caption: id, blob: new Blob([id]), source: { durationSec: 2, width: 320, height: 192, mimeType: "video/webm" },
    edit: { ...defaultGeneratedVideoEdit(2), ...(gapBeforeSec === undefined ? {} : { gapBeforeSec }) } };
}
function audio(id = "sound"): GeneratedVideoAudioTrack {
  return { id, name: id, blob: new Blob([id], { type: "audio/wav" }), sampleRate: 8000, channels: [new Float32Array(16000).fill(0.25)],
    durationSec: 2, timelineStartSec: 1, sourceStartSec: 0, sourceEndSec: 2, volume: 1 };
}
function project(): GeneratedVideoProject {
  return { clips: [clip("a"), clip("b")], audioTracks: [audio()], captions: [{ id: "cue", text: "대사", startSec: 1, endSec: 3 }],
    includeAudio: true, includeSourceAudio: false };
}

describe("영상 빈 구간의 실제 시간표와 원본 보존", () => {
  it("영상·지속 오디오·자막을 같은 지점에서 나누고 빈 시간에는 모두 출력하지 않는다", async () => {
    const source = project(); const fingerprint = generatedVideoProjectFingerprint(source); let id = 0;
    const result = insertGeneratedVideoGap(source, "b", 1, () => `split-${++id}`);
    const plan = createGeneratedVideoComposition(result.clips);
    expect(plan.durationSec).toBe(5);
    expect(plan.segments.map((segment) => [segment.startSec, segment.endSec])).toEqual([[0, 2], [3, 5]]);
    expect(generatedVideoCompositionLayersAt(plan, 2.5)).toEqual([]);
    expect(generatedVideoCompositionLayersAt(plan, 3)[0]?.sourceSec).toBe(0);
    expect(result.audioTracks.map((track) => [track.timelineStartSec, track.sourceStartSec, track.sourceEndSec])).toEqual([[1, 0, 1], [3, 1, 2]]);
    expect(result.captions.map((cue) => [cue.startSec, cue.endSec])).toEqual([[1, 2], [3, 4]]);
    expect(generatedVideoCaptionAt(result.captions, 2.5)).toBe("");
    expect(generatedVideoCaptionAt(result.captions, 3)).toBe("대사");
    expect(result.clips[1]?.blob).toBe(source.clips[1]?.blob);
    expect(result.audioTracks[1]?.blob).toBe(source.audioTracks[0]?.blob);
    expect(result.audioTracks[1]?.channels[0]).toBe(source.audioTracks[0]?.channels[0]);
    expect(generatedVideoProjectFingerprint(source)).toBe(fingerprint);
    const mixed = await mixGeneratedVideoAudio(result.audioTracks, plan.outputDurationSec);
    const pcm = new DataView(mixed.pcmS16Le.buffer, mixed.pcmS16Le.byteOffset, mixed.pcmS16Le.byteLength);
    expect(pcm.getInt16(Math.floor(1.5 * mixed.sampleRate) * 4, true)).toBeGreaterThan(0);
    let nonSilentSamples = 0;
    for (let frame = 2 * mixed.sampleRate; frame < 3 * mixed.sampleRate; frame += 1) {
      if (pcm.getInt16(frame * 4, true) !== 0 || pcm.getInt16(frame * 4 + 2, true) !== 0) nonSilentSamples += 1;
    }
    expect(nonSilentSamples).toBe(0);
    expect(pcm.getInt16(Math.floor(3.5 * mixed.sampleRate) * 4, true)).toBeGreaterThan(0);
  });

  it("첫 구간 앞 삽입은 모든 시작을 이동하고 기존 프로젝트의 0초 의미를 보존한다", () => {
    const source = project(); const result = insertGeneratedVideoGap(source, "a", 0.5);
    expect(createGeneratedVideoComposition(result.clips).segments[0]?.startSec).toBe(0.5);
    expect(result.audioTracks[0]?.timelineStartSec).toBe(1.5);
    expect(result.captions[0]?.startSec).toBe(1.5);
    expect(snapshotGeneratedVideoProject(result).clips[0]?.edit.gapBeforeSec).toBe(0.5);
    expect(snapshotGeneratedVideoProject(source).clips[0]?.edit.gapBeforeSec).toBeUndefined();
    expect(generatedVideoProjectFingerprint(result)).not.toBe(generatedVideoProjectFingerprint(source));
  });

  it("빈 시간은 분할 첫 조각에만 남고 빈 시간이 있는 두 구간을 합쳐 지우지 않는다", () => {
    const source = clip("a", 1);
    const [first, second] = splitGeneratedVideoClip(source, 1, "b");
    expect(first.edit.gapBeforeSec).toBe(1); expect(second.edit.gapBeforeSec).toBe(0);
    expect(createGeneratedVideoComposition([first, second]).durationSec).toBe(3);
    expect(canJoinGeneratedVideoClips(first, { ...second, edit: { ...second.edit, gapBeforeSec: 0.5 } })).toBe(false);
  });

  it.each([Number.NaN, Infinity, -1, 0, 1 / 48, 241])("잘못된 빈 시간 %s를 원본 수정 전에 거절한다", (seconds) => {
    const source = project(); const before = generatedVideoProjectFingerprint(source);
    expect(() => insertGeneratedVideoGap(source, "b", seconds)).toThrow("invalidDuration");
    expect(generatedVideoProjectFingerprint(source)).toBe(before);
  });

  it("교차 전환은 직접 컷으로 바꿔야 하며 트랙 한도·중복 ID 실패는 원본을 보존한다", () => {
    const source = project(); const second = source.clips[1]; if (!second) throw Error("fixture");
    const crossed = { ...source, audioTracks: [], captions: [], clips: [source.clips[0] ?? clip("a"), { ...second, edit: { ...second.edit, transitionIn: "crossfade" as const, transitionSec: 0.5 } }] };
    expect(() => insertGeneratedVideoGap(crossed, "b", 1)).toThrow("crossfade");
    const full = { ...source, audioTracks: [audio("1"), audio("2"), audio("3"), audio("4")] };
    const before = generatedVideoProjectFingerprint(full); let id = 0;
    expect(() => insertGeneratedVideoGap(full, "b", 1, () => `split-${++id}`)).toThrow();
    expect(generatedVideoProjectFingerprint(full)).toBe(before);
    expect(() => insertGeneratedVideoGap(source, "b", 1, () => "cue")).toThrow("invalidId");
    expect(() => validateGeneratedVideoEdit({ ...second.edit, gapBeforeSec: -1 }, 2)).toThrow();
  });

  it("이미 삽입한 빈 시간의 길이를 줄이거나 늘려도 뒤의 실제 오디오·자막이 같은 양만큼 이동한다", () => {
    let id = 0; const ids = () => `part-${++id}`;
    const inserted = insertGeneratedVideoGap(project(), "b", 2, ids);
    const shorter = setGeneratedVideoGap(inserted, "b", 0.5, ids);
    expect(createGeneratedVideoComposition(shorter.clips).segments[1]?.startSec).toBe(2.5);
    expect(shorter.audioTracks.map((track) => [track.timelineStartSec, track.sourceStartSec, track.sourceEndSec])).toEqual([[1, 0, 1], [2.5, 1, 2]]);
    expect(shorter.captions.map((cue) => [cue.startSec, cue.endSec])).toEqual([[1, 2], [2.5, 3.5]]);
    const longer = setGeneratedVideoGap(shorter, "b", 1, ids);
    expect(createGeneratedVideoComposition(longer.clips).segments[1]?.startSec).toBe(3);
    expect(longer.audioTracks[1]?.timelineStartSec).toBe(3);
    expect(longer.captions[1]?.startSec).toBe(3);
    const removed = setGeneratedVideoGap(longer, "b", 0, ids);
    expect(createGeneratedVideoComposition(removed.clips).segments[1]?.startSec).toBe(2);
    expect(removed.audioTracks[1]?.timelineStartSec).toBe(2);
    expect(removed.captions[1]?.startSec).toBe(2);
  });

  it("빈 시간 안에 별도로 넣은 음성·자막은 삭제 범위만 잘라내고 바깥 원본 샘플을 보존한다", async () => {
    const source = project(); const fullAudio = { ...audio(), durationSec: 4, timelineStartSec: 1, sourceEndSec: 4,
      channels: [Float32Array.from({ length: 32000 }, (_, index) => index < 8000 ? 0.2 : index < 24000 ? 0.6 : 0.8)] };
    const withGap: GeneratedVideoProject = { ...source, clips: [clip("a"), clip("b", 2)], audioTracks: [fullAudio],
      captions: [{ id: "through", text: "대사", startSec: 1, endSec: 5 }, { id: "inside", text: "삭제할 자막", startSec: 2.5, endSec: 3.5 }] };
    // 자막 겹침은 기존 출력 계약이 거절하므로 audio와 독립된 삭제 사례로 검사한다.
    const [crossing, inside] = withGap.captions; if (!crossing || !inside) throw Error("caption fixture");
    const withoutInsideCue = { ...withGap, captions: [crossing] }; let id = 0;
    const changed = setGeneratedVideoGap(withoutInsideCue, "b", 0, () => `new-${++id}`);
    expect(changed.audioTracks.map((track) => [track.timelineStartSec, track.sourceStartSec, track.sourceEndSec])).toEqual([[1, 0, 1], [2, 3, 4]]);
    expect(changed.captions.map((cue) => [cue.startSec, cue.endSec])).toEqual([[1, 2], [2, 3]]);
    expect(changed.audioTracks.every((track) => track.channels[0] === fullAudio.channels[0])).toBe(true);
    const mixed = await mixGeneratedVideoAudio(changed.audioTracks, 4);
    const pcm = new DataView(mixed.pcmS16Le.buffer, mixed.pcmS16Le.byteOffset, mixed.pcmS16Le.byteLength);
    expect(pcm.getInt16(Math.floor(1.5 * mixed.sampleRate) * 4, true)).toBeCloseTo(Math.round(0.2 * 32767), -1);
    expect(pcm.getInt16(Math.floor(2.5 * mixed.sampleRate) * 4, true)).toBeCloseTo(Math.round(0.8 * 32767), -1);
    const deleted = setGeneratedVideoGap({ ...withGap, audioTracks: [{ ...audio(), timelineStartSec: 2.5, sourceEndSec: 1 }],
      captions: [inside] }, "b", 0);
    expect(deleted.audioTracks).toEqual([]); expect(deleted.captions).toEqual([]);
  });

  it("단일 되돌리기는 삭제 전 원본과 ID를 되살리며 이후 편집·PCM 교체·Blob 교체를 덮어쓰지 않는다", () => {
    let id = 0; const before = insertGeneratedVideoGap(project(), "b", 1, () => `p-${++id}`);
    const after = setGeneratedVideoGap(before, "b", 0); const receipt = captureGeneratedVideoGapChange(before, after);
    const restored = undoGeneratedVideoGap(after, receipt);
    expect(generatedVideoProjectFingerprint(restored)).toBe(generatedVideoProjectFingerprint(before));
    expect(restored.audioTracks[1]?.channels[0]).toBe(before.audioTracks[1]?.channels[0]);
    expect(canUndoGeneratedVideoGap({ ...after, includeAudio: false }, receipt)).toBe(false);
    const replacedPcm = { ...after, audioTracks: after.audioTracks.map((track) => ({ ...track, channels: track.channels.map((channel) => channel.slice()) })) };
    expect(() => undoGeneratedVideoGap(replacedPcm, receipt)).toThrow("changed");
    const replacedBlob = { ...after, clips: after.clips.map((value) => ({ ...value, blob: value.blob.slice() })) };
    expect(() => undoGeneratedVideoGap(replacedBlob, receipt)).toThrow("changed");
  });

  it("길이 축소가 트랙 한도를 넘으면 원고·PCM·자막 모두 원자적으로 보존한다", () => {
    const source: GeneratedVideoProject = { ...project(), clips: [clip("a"), clip("b", 1)], audioTracks: ["1", "2", "3", "4"].map((id) => ({ ...audio(id), durationSec: 4,
      sourceEndSec: 4, channels: [new Float32Array(32000)] })), captions: [] };
    const before = generatedVideoProjectFingerprint(source); let id = 0;
    expect(() => setGeneratedVideoGap(source, "b", 0, () => `s-${++id}`)).toThrow();
    expect(generatedVideoProjectFingerprint(source)).toBe(before);
    expect(() => setGeneratedVideoGap(source, "b", Number.NaN)).toThrow("invalidDuration");
    expect(() => setGeneratedVideoGap(source, "b", 1 / 48)).toThrow("invalidDuration");
  });
});
