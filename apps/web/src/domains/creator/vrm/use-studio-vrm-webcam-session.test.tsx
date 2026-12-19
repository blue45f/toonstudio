// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  useStudioVrmWebcamSession,
  type StudioVrmWebcamSessionContext,
} from "./use-studio-vrm-webcam-session";

vi.mock("./studio-vrm-webcam-tracking", () => ({
  initFaceLandmarker: async () => ({}),
  initPoseLandmarker: async () => ({}),
  disposeFaceLandmarker: vi.fn(),
  disposePoseLandmarker: vi.fn(),
  disposeHandLandmarker: vi.fn(),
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
});
