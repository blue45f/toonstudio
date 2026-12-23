// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  useStudioVrmWebcamSession,
  type StudioVrmWebcamSessionContext,
} from "./use-studio-vrm-webcam-session";

const detectors = vi.hoisted(() => ({ pose: { detectForVideo: vi.fn() }, hand: { detectForVideo: vi.fn() } }));

vi.mock("./studio-vrm-webcam-tracking", () => ({
  initFaceLandmarker: async () => ({ detectForVideo: () => ({}) }),
  initPoseLandmarker: async () => detectors.pose,
  initHandLandmarker: async () => detectors.hand,
  disposeFaceLandmarker: vi.fn(),
  disposePoseLandmarker: vi.fn(),
  disposeHandLandmarker: vi.fn(),
  processTrackingResult: () => null,
  processPoseResult: () => ({}),
  convertChannelsToVrmData: () => ({ bones: {} }),
  warmupLandmarkers: vi.fn(),
  NEUTRAL_CHANNELS: {},
}));

function makeSession(getUserMedia: MediaDevices["getUserMedia"]) {
  const video = document.createElement("video");
  const reset = () => ({ current: { reset: vi.fn() } });
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia, enumerateDevices: async () => [{ kind: "videoinput", label: "Camera" }] },
  });
  const context = {
    blinkStabilizerRef: reset(), channelSmootherRef: reset(),
    webcamActiveRef: { current: true },
    videoRef: { current: video },
    streamRef: { current: null },
    trackingOptions: { fingerTracking: false },
    setBrowserPermissionState: vi.fn(),
    setWebcamActive: vi.fn(), setWebcamLoading: vi.fn(), setWebcamError: vi.fn(), setWebcamErrorStage: vi.fn(),
    setFaceDetected: vi.fn(), setFaceLostLong: vi.fn(), setCalibrating: vi.fn(),
    ...Object.fromEntries([
      "calibrationSamplerRef", "qualityRef", "faceLostFramesRef", "faceLostLongRef", "lastChannelsRef",
      "lastPoseBonesRef", "lastFingersRef", "frameIndexRef", "trackingDataRef", "landmarkerRef",
      "poseLandmarkerRef", "handLandmarkerRef",
    ].map((key) => [key, { current: null }])),
  } as unknown as StudioVrmWebcamSessionContext;
  const render = () => renderHook(
    ({ webcamActive }) => useStudioVrmWebcamSession({ ...context, webcamActive }),
    { initialProps: { webcamActive: true } },
  );
  return { context, render, stop, stream, video };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("VRM mobile webcam session recovery", () => {
  it("releases a granted camera and shows a recoverable error when inline video cannot play", async () => {
    const getUserMedia = vi.fn<MediaDevices["getUserMedia"]>();
    const { context, render, stop, stream, video } = makeSession(getUserMedia);
    getUserMedia.mockResolvedValue(stream);
    vi.spyOn(video, "play").mockRejectedValue(new DOMException("Playback blocked", "NotAllowedError"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    render();

    await waitFor(() => expect(context.setWebcamErrorStage).toHaveBeenLastCalledWith("camera"));
    expect(context.setWebcamError).toHaveBeenLastCalledWith(expect.stringContaining("미리보기"));
    expect(context.setWebcamActive).toHaveBeenCalledWith(false);
    expect(stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
    expect(context.setBrowserPermissionState).not.toHaveBeenCalledWith("denied");
  });

  it("ignores a permission rejection from an earlier cancelled attempt", async () => {
    const oldRequest = Promise.withResolvers<MediaStream>();
    const newRequest = Promise.withResolvers<MediaStream>();
    const getUserMedia = vi.fn<MediaDevices["getUserMedia"]>()
      .mockReturnValueOnce(oldRequest.promise).mockReturnValueOnce(newRequest.promise);
    const { context, render, stream, video } = makeSession(getUserMedia);
    vi.spyOn(video, "play").mockResolvedValue();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render();
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());

    rerender({ webcamActive: false });
    rerender({ webcamActive: true });
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
    await act(async () => { newRequest.resolve(stream); });
    await waitFor(() => expect(video.srcObject).toBe(stream));
    await act(async () => { oldRequest.reject(new DOMException("Permission denied", "NotAllowedError")); });

    expect(context.setWebcamError).toHaveBeenLastCalledWith(null);
    expect(context.setWebcamActive).not.toHaveBeenCalledWith(false);
    expect(context.setBrowserPermissionState).not.toHaveBeenCalledWith("denied");
    expect(video.srcObject).toBe(stream);
  });

  it("거울 따라하기에서 두 손의 라벨이 같아도 손목이 놓인 팔을 따라 손가락을 나눈다", async () => {
    const getUserMedia = vi.fn<MediaDevices["getUserMedia"]>();
    const { context, render, stream, video } = makeSession(getUserMedia);
    getUserMedia.mockResolvedValue(stream);
    vi.spyOn(video, "play").mockResolvedValue();
    const frames: (() => void)[] = [];
    Object.assign(video, { requestVideoFrameCallback: (run: () => void) => frames.push(run), cancelVideoFrameCallback: vi.fn() });
    Object.defineProperty(video, "readyState", { value: 4 });
    Object.assign(context, {
      trackingOptions: { fingerTracking: true, mirrorMode: true, smoothing: 0 },
      channelSmootherRef: { current: { reset: vi.fn(), smooth: (channels: object) => channels } },
      blinkStabilizerRef: { current: { reset: vi.fn(), process: () => ({ left: 0, right: 0 }) } },
      calibrationRef: { current: null },
    });
    const hand = (x: number) => Array.from({ length: 21 }, (_, index) => ({ x: x + index * 0.004, y: 0.5 - index * 0.01, z: 0 }));
    const body = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.4, z: 0 }));
    body[15] = { x: 0.8, y: 0.5, z: 0 };
    body[16] = { x: 0.2, y: 0.5, z: 0 };
    detectors.pose.detectForVideo.mockReturnValue({ landmarks: [body], worldLandmarks: [body] });
    const [left, right] = [hand(0.8), hand(0.2)];
    detectors.hand.detectForVideo.mockReturnValue({
      landmarks: [left, right], worldLandmarks: [left, right],
      handedness: [[{ categoryName: "Left", score: 0.9 }], [{ categoryName: "Left", score: 0.6 }]],
    });

    const { unmount } = render();
    await waitFor(() => expect(context.handLandmarkerRef.current).toBe(detectors.hand));
    await waitFor(() => expect(frames).toHaveLength(1));
    act(() => frames[0]!());
    const fingers = Object.keys(context.lastFingersRef.current ?? {});
    expect(fingers.some((name) => name.startsWith("left"))).toBe(true);
    expect(fingers.some((name) => name.startsWith("right"))).toBe(true);
    unmount();
  });
});
