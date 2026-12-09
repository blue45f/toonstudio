import { describe, expect, it } from "vitest";
import { correctLipSyncRange, createLipSyncPlan, DEFAULT_LIP_SYNC_PLACEMENT, lipSyncMouthShape, lipSyncOutputSize, sampleLipSyncViseme, validateLipSyncAudio, validateLipSyncPlacement, type LipSyncAudio } from "./lip-sync-model";
import { lipSyncPreviewCaptions } from "./lip-sync-captions";

function audio(): LipSyncAudio {
  const sampleRate = 24000; const samples = Float32Array.from({ length: sampleRate * 2 }, (_, i) => i < sampleRate / 2 || i >= sampleRate * 1.5 ? 0 : 0.6 * Math.sin(2 * Math.PI * (i < sampleRate ? 220 : 820) * i / sampleRate));
  return { name: "actual-pcm.wav", blob: new Blob(), sampleRate, channels: [samples], durationSec: 2 };
}
describe("실제 PCM 입모양 분석과 구간 편집", () => {
  it("무음·낮은 주파수·중간 주파수에서 서로 다른 입모양을 만들고 모든 프레임을 채운다", () => {
    const plan = createLipSyncPlan(audio()); expect(plan.track.frameCount).toBe(48);
    expect(sampleLipSyncViseme(plan, 0.25)).toBe("rest"); expect(sampleLipSyncViseme(plan, 0.75)).toBe("O"); expect(sampleLipSyncViseme(plan, 1.25)).toBe("A");
    expect(sampleLipSyncViseme(plan, 2)).toBe("rest");
    expect(["rest", "MBP", "A", "L", "E", "I", "FV", "O", "U"].map((viseme) => lipSyncMouthShape(viseme as Parameters<typeof lipSyncMouthShape>[0]))).toEqual(["closed", "closed", "open", "open", "wide", "wide", "wide", "round", "round"]);
  });
  it("여러 채널을 실제로 혼합하고 손상 샘플·다른 길이·과도한 길이를 거부한다", () => {
    const source = audio(); const channel = source.channels[0]; if (!channel) throw new Error("fixture");
    const stereo = { ...source, channels: [channel, Float32Array.from(channel, (value) => -value)] };
    expect(createLipSyncPlan(stereo).track.frames.every((frame) => frame.viseme === "rest")).toBe(true);
    expect(() => validateLipSyncAudio({ ...source, durationSec: 181 })).toThrow();
    expect(() => validateLipSyncAudio({ ...source, channels: [channel, new Float32Array(10)] })).toThrow();
    expect(() => validateLipSyncAudio({ ...source, channels: [channel, channel, channel] })).toThrow();
    const damaged = channel.slice(); damaged[10] = Number.NaN;
    expect(() => createLipSyncPlan({ ...source, channels: [damaged] })).toThrow("손상");
    expect(() => createLipSyncPlan(source, { fps: 60 })).toThrow();
  });
  it("겹친 수정의 바깥 구간을 보존하고 끝 프레임은 다음 구간으로 넘긴다", () => {
    const base = createLipSyncPlan(audio()); const first = correctLipSyncRange(base, 0, 2, "U"); const split = correctLipSyncRange(first, 0.5, 1, "A");
    expect(split.corrections).toEqual([{ startFrame: 0, endFrame: 12, viseme: "U" }, { startFrame: 12, endFrame: 24, viseme: "A" }, { startFrame: 24, endFrame: 48, viseme: "U" }]);
    expect(sampleLipSyncViseme(split, 0.5)).toBe("A"); expect(sampleLipSyncViseme(split, 1)).toBe("U");
    expect(base.corrections).toEqual([]); expect(() => correctLipSyncRange(base, 1, 1, "A")).toThrow(); expect(() => correctLipSyncRange(base, 0, 2.1, "A")).toThrow();
  });
  it("출력 원본 비율과 짝수 크기를 유지하고 잘못된 배치를 거부한다", () => {
    expect(lipSyncOutputSize({ width: 3000, height: 2000 })).toEqual({ width: 1280, height: 854 });
    expect(lipSyncOutputSize({ width: 320, height: 240 })).toEqual({ width: 320, height: 240 });
    expect(() => validateLipSyncPlacement({ ...DEFAULT_LIP_SYNC_PLACEMENT, x: Number.NaN })).toThrow();
    expect(() => validateLipSyncPlacement({ ...DEFAULT_LIP_SYNC_PLACEMENT, widthPercent: 0 })).toThrow();
  });
  it("작성자가 제공한 대사만 미리보기 자막에 넣고 타임스탬프 삽입을 막는다", async () => {
    expect(lipSyncPreviewCaptions("", 2)).toBeNull();
    const caption = lipSyncPreviewCaptions("실제 대사 <b>\n\n--> 다음", 2.5);
    expect(await caption?.text()).toBe("WEBVTT\n\n00:00:00.000 --> 00:00:02.500\n실제 대사 &lt;b&gt;\n--&gt; 다음\n");
  });
});
