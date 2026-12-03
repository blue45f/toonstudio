import { describe, expect, it, vi } from "vitest";

import { createBackplateWindowCapture } from "./backplate-window-capture";

class FakeTrack extends EventTarget {
  readyState: "live" | "ended" = "live";
  constructor(readonly kind: "video" | "audio") { super(); }
  stop = vi.fn(() => { this.readyState = "ended"; });
}

function fakeStream(tracks: FakeTrack[]): MediaStream {
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((track) => track.kind === "video"),
    getAudioTracks: () => tracks.filter((track) => track.kind === "audio"),
  } as unknown as MediaStream;
}

describe("실시간 창 백플레이트", () => {
  it("영상만 요청하고, 끄면 모든 트랙을 멈춘다", async () => {
    const video = new FakeTrack("video");
    const getDisplayMedia = vi.fn(async () => fakeStream([video]));
    const states: string[] = [];
    const capture = createBackplateWindowCapture((state) => states.push(state.status), { getDisplayMedia, now: () => 7 });
    const stream = await capture.start();
    expect(stream).not.toBeNull();
    expect(getDisplayMedia).toHaveBeenCalledWith({ video: { frameRate: { ideal: 30, max: 30 } }, audio: false });
    expect(capture.state()).toMatchObject({ status: "previewing", screenId: "character-backplate", startedAt: 7 });
    capture.stop();
    expect(video.stop).toHaveBeenCalledTimes(1);
    expect(capture.stream()).toBeNull();
    expect(states).toEqual(["requesting", "previewing", "idle"]);
  });

  it("들어온 오디오 트랙은 바로 멈춘다", async () => {
    const video = new FakeTrack("video");
    const audio = new FakeTrack("audio");
    const capture = createBackplateWindowCapture(() => undefined, { getDisplayMedia: async () => fakeStream([video, audio]) });
    await capture.start();
    expect(audio.stop).toHaveBeenCalled();
    expect(video.stop).not.toHaveBeenCalled();
    capture.stop();
    expect(video.stop).toHaveBeenCalled();
  });

  it("권한 창이 열린 동안 끄면 나중에 온 스트림도 멈춘다", async () => {
    const video = new FakeTrack("video");
    let resolve: (stream: MediaStream) => void = () => undefined;
    const capture = createBackplateWindowCapture(() => undefined, {
      getDisplayMedia: () => new Promise<MediaStream>((done) => { resolve = done; }),
    });
    const pending = capture.start();
    expect(capture.state().status).toBe("requesting");
    capture.stop();
    resolve(fakeStream([video]));
    expect(await pending).toBeNull();
    expect(video.stop).toHaveBeenCalled();
    expect(capture.state().status).toBe("idle");
  });

  it("브라우저 공유 표시줄에서 멈추면(트랙 ended) 정리한다", async () => {
    const video = new FakeTrack("video");
    const capture = createBackplateWindowCapture(() => undefined, { getDisplayMedia: async () => fakeStream([video]) });
    await capture.start();
    video.dispatchEvent(new Event("ended"));
    expect(capture.state().status).toBe("idle");
    expect(video.stop).toHaveBeenCalled();
  });

  it("거절·미지원을 실패 코드로 알린다", async () => {
    const denied = createBackplateWindowCapture(() => undefined, {
      getDisplayMedia: async () => { throw Object.assign(new Error("no"), { name: "NotAllowedError" }); },
    });
    await denied.start();
    expect(denied.state()).toMatchObject({ status: "failed", error: "denied" });
    vi.stubGlobal("navigator", { mediaDevices: {} });
    try {
      const unsupported = createBackplateWindowCapture(() => undefined);
      await unsupported.start();
      expect(unsupported.state()).toMatchObject({ status: "failed", error: "unsupported" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
