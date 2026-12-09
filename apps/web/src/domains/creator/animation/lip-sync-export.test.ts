import { afterEach, describe, expect, it, vi } from "vitest";
import { exportLipSyncVideo, prepareLipSyncPlayback, type LipSyncExportDeps } from "./lip-sync-export";
import { createLipSyncPlan, DEFAULT_LIP_SYNC_PLACEMENT, type LipSyncAudio } from "./lip-sync-model";
import type { MotionRecorderLike } from "../export/studio-motion-export";
import type { LipSyncSprites } from "./lip-sync-renderer";

function harness() {
  const audio: LipSyncAudio = { name: "voice.wav", blob: new Blob(), sampleRate: 24000, channels: [new Float32Array(24000)], durationSec: 1 };
  let elapsed = 0; let nextFrame = 0; const frames = new Set<number>(); const order: string[] = [];
  const videoTrack = { stop: vi.fn() }; const audioTrack = { stop: vi.fn() };
  const stream = { addTrack: vi.fn(), getTracks: () => [videoTrack, audioTrack] };
  const canvas = { width: 320, height: 240, getContext: () => ({} as CanvasRenderingContext2D), captureStream: vi.fn(() => stream) };
  let recording = false;
  const recorder: MotionRecorderLike = {
    mimeType: "video/webm;codecs=vp9,opus", ondataavailable: null, onstop: null, onerror: null,
    start: vi.fn(() => { order.push("record"); recording = true; }),
    stop: vi.fn(() => { if (!recording) return; recording = false; recorder.ondataavailable?.({ data: new Blob(["actual-encoder-fixture"]) }); recorder.onstop?.(); }),
  };
  const playback = { tracks: [audioTrack], start: vi.fn(() => { order.push("audio"); }), elapsedSeconds: () => elapsed, dispose: vi.fn(async () => undefined) };
  const deps: LipSyncExportDeps = {
    createCanvas: vi.fn(() => canvas), createRecorder: vi.fn(() => recorder), isMimeSupported: () => true,
    prepareAudio: vi.fn(async () => playback), loadSprites: vi.fn(async () => ({} as LipSyncSprites)), drawFrame: vi.fn(), finalize: vi.fn(async (blob) => blob),
    now: () => 999999,
    requestFrame: (callback) => { const id = ++nextFrame; frames.add(id); queueMicrotask(() => { if (frames.delete(id)) { elapsed += 0.25; callback(); } }); return id; },
    cancelFrame: (id) => { frames.delete(id); },
  };
  const image = { dataUrl: "test-only-raster-decoder-injected", width: 320, height: 240 };
  const request = { audio, base: image, mouths: { closed: image, open: image }, plan: createLipSyncPlan(audio), placement: DEFAULT_LIP_SYNC_PLACEMENT, deps };
  return { request, deps, canvas, recorder, playback, videoTrack, audioTrack, stream, frames, order };
}
afterEach(() => { vi.unstubAllGlobals(); });

describe("립싱크의 실제 오디오 트랙과 인코더 수명", () => {
  it.each([1, 2])("원본 %i채널을 보존하고 오디오 시계 기준으로 재생한다", async (channels) => {
    const h = harness(); const track = { stop: vi.fn() }; const destination = { channelCount: 2, stream: { getAudioTracks: () => [track], getTracks: () => [track] } };
    const buffer = { copyToChannel: vi.fn() }; const source = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn() };
    const audioContext = { state: "running", currentTime: 4, resume: vi.fn(async () => undefined), close: vi.fn(async () => undefined), createBuffer: vi.fn(() => buffer), createMediaStreamDestination: () => destination, createBufferSource: () => source };
    vi.stubGlobal("AudioContext", class { constructor() { return audioContext; } });
    const audio = { ...h.request.audio, channels: Array.from({ length: channels }, () => new Float32Array(24000)) };
    const playback = await prepareLipSyncPlayback(audio);
    expect(destination.channelCount).toBe(channels); expect(buffer.copyToChannel).toHaveBeenCalledTimes(channels);
    expect(audioContext.createBuffer).toHaveBeenCalledWith(channels, 26880, 24000);
    playback.start(); expect(source.start).toHaveBeenCalledWith(4.025); audioContext.currentTime = 4.525; expect(playback.elapsedSeconds()).toBeCloseTo(0.5);
    await playback.dispose(); expect(source.stop).toHaveBeenCalledOnce(); expect(track.stop).toHaveBeenCalledOnce(); expect(audioContext.close).toHaveBeenCalledOnce();
  });
  it("원본 오디오를 mux하고 실제 오디오 시계로 프레임을 그리며 완료 뒤 자원을 해제한다", async () => {
    const h = harness(); const progress = vi.fn(); const result = await exportLipSyncVideo({ ...h.request, onProgress: progress });
    expect(h.order).toEqual(["record", "audio"]); expect(h.stream.addTrack).toHaveBeenCalledWith(h.audioTrack);
    expect(vi.mocked(h.deps.drawFrame).mock.calls.map((args) => args[5])).toEqual([0, 0, 0.25, 0.5, 0.75, 1, 1]);
    expect(result.size).toBeGreaterThan(0); expect(h.deps.finalize).toHaveBeenCalledWith(expect.any(Blob), 1145); expect(progress).toHaveBeenLastCalledWith(1);
    expect(h.videoTrack.stop).toHaveBeenCalledOnce(); expect(h.audioTrack.stop).toHaveBeenCalledOnce(); expect(h.playback.dispose).toHaveBeenCalledOnce();
    expect(h.canvas.width).toBe(1); expect(h.canvas.height).toBe(1); expect(h.frames.size).toBe(0);
  });
  it("오디오 트랙이 없으면 무음 성공을 반환하지 않는다", async () => {
    const h = harness(); vi.mocked(h.deps.prepareAudio).mockResolvedValue({ ...h.playback, tracks: [] });
    await expect(exportLipSyncVideo(h.request)).rejects.toThrow("오디오 트랙"); expect(h.deps.createRecorder).not.toHaveBeenCalled(); expect(h.playback.dispose).toHaveBeenCalledOnce();
  });
  it("Esc와 같은 abort는 늦은 프레임·완료 파일을 막고 인코더를 중지한다", async () => {
    const h = harness(); const controller = new AbortController();
    await expect(exportLipSyncVideo({ ...h.request, signal: controller.signal, onProgress: () => controller.abort() })).rejects.toMatchObject({ name: "AbortError" });
    expect(h.deps.finalize).not.toHaveBeenCalled(); expect(h.recorder.stop).toHaveBeenCalled(); expect(h.frames.size).toBe(0); expect(h.playback.dispose).toHaveBeenCalledOnce();
  });
  it.each(["draw", "encoder", "empty", "finalize"] as const)("%s 실패를 완료로 바꾸지 않는다", async (failure) => {
    const h = harness();
    if (failure === "draw") vi.mocked(h.deps.drawFrame).mockImplementationOnce(() => undefined).mockImplementation(() => { throw new Error("draw failed"); });
    if (failure === "encoder") vi.mocked(h.recorder.start).mockImplementation(() => h.recorder.onerror?.(new Error("encoder failed")));
    if (failure === "empty") vi.mocked(h.recorder.stop).mockImplementation(() => h.recorder.onstop?.());
    if (failure === "finalize") vi.mocked(h.deps.finalize).mockRejectedValue(new Error("finalize failed"));
    await expect(exportLipSyncVideo(h.request)).rejects.toThrow(); expect(h.playback.dispose).toHaveBeenCalledOnce(); expect(h.canvas.width).toBe(1); expect(h.frames.size).toBe(0);
  });
  it("WebM 최종 처리 중 취소한 결과를 반환하지 않는다", async () => {
    const h = harness(); const controller = new AbortController();
    vi.mocked(h.deps.finalize).mockImplementation(async (blob) => { controller.abort(); return blob; });
    const progress = vi.fn(); await expect(exportLipSyncVideo({ ...h.request, signal: controller.signal, onProgress: progress })).rejects.toMatchObject({ name: "AbortError" });
    expect(progress).not.toHaveBeenCalledWith(1);
  });
  it("마지막 음성의 인코더 지연을 비우는 중에도 취소할 수 있다", async () => {
    const h = harness(); const controller = new AbortController(); let tailReached = false;
    await expect(exportLipSyncVideo({ ...h.request, signal: controller.signal, onProgress: (ratio) => { if (ratio >= 0.98) { tailReached = true; controller.abort(); } } })).rejects.toMatchObject({ name: "AbortError" });
    expect(tailReached).toBe(true); expect(h.recorder.stop).toHaveBeenCalled(); expect(h.deps.finalize).not.toHaveBeenCalled(); expect(h.frames.size).toBe(0); expect(h.playback.dispose).toHaveBeenCalledOnce();
  });
  it("입모양 프레임레이트가 다른 분석은 녹화 전에 거부한다", async () => {
    const h = harness(); await expect(exportLipSyncVideo({ ...h.request, plan: { ...h.request.plan, fps: 30 } })).rejects.toThrow("길이가 달라"); expect(h.deps.createCanvas).not.toHaveBeenCalled();
  });
  it.each(["abort", "hidden"] as const)("오디오 resume 대기 중 %s하면 즉시 정리하고 늦은 resume를 무시한다", async (reason) => {
    const h = harness(); const controller = new AbortController(); let resume: () => void = () => undefined;
    const audioContext = { state: "running", resume: vi.fn(() => new Promise<void>((resolve) => { resume = resolve; })), close: vi.fn(async () => undefined), createBuffer: vi.fn(() => { throw new Error("late resume"); }) };
    vi.stubGlobal("AudioContext", class { constructor() { return audioContext; } });
    const visibility = new EventTarget() as EventTarget & { visibilityState: string }; visibility.visibilityState = "visible"; vi.stubGlobal("document", visibility);
    h.deps.prepareAudio = prepareLipSyncPlayback;
    let settled: unknown; const done = exportLipSyncVideo({ ...h.request, signal: controller.signal }).catch((error: unknown) => { settled = error; });
    for (let i = 0; i < 8; i++) await Promise.resolve(); expect(audioContext.resume).toHaveBeenCalledOnce();
    if (reason === "abort") controller.abort(); else { visibility.visibilityState = "hidden"; visibility.dispatchEvent(new Event("visibilitychange")); }
    for (let i = 0; i < 12; i++) await Promise.resolve();
    expect(settled).toBeInstanceOf(Error); expect(audioContext.close).toHaveBeenCalledOnce(); expect(h.recorder.start).not.toHaveBeenCalled();
    resume(); await done; expect(audioContext.createBuffer).not.toHaveBeenCalled();
  });
});
