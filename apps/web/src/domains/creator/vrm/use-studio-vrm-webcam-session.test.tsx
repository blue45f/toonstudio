// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { setTestLanguage } from "./studio-vrm-language.test-fixture";
import { webcamNotice } from "./studio-vrm-webcam-notice-i18n";
import {
  useStudioVrmWebcamSession,
  type StudioVrmWebcamSessionContext,
} from "./use-studio-vrm-webcam-session";

const originalLang = useI18n.getState().lang;
const detectors = vi.hoisted(() => ({
  initFace: vi.fn(async () => {}),
  initPose: vi.fn(async () => {}),
  pose: { detectForVideo: vi.fn() }, hand: { detectForVideo: vi.fn() },
  /** 얼굴에서 읽은 값. 없으면 얼굴을 못 찾은 것이다. */
  face: null as object | null,
  /** 몸의 관절 자리에서 푼 관절 각도. */
  bones: {} as Record<string, readonly [number, number, number]>,
}));

vi.mock("./studio-vrm-webcam-tracking", () => ({
  initFaceLandmarker: async () => { await detectors.initFace(); return { detectForVideo: () => ({}) }; },
  initPoseLandmarker: async () => { await detectors.initPose(); return detectors.pose; },
  initHandLandmarker: async () => detectors.hand,
  disposeFaceLandmarker: vi.fn(),
  disposePoseLandmarker: vi.fn(),
  disposeHandLandmarker: vi.fn(),
  processTrackingResult: () => detectors.face,
  processPoseResult: () => detectors.bones,
  convertChannelsToVrmData: () => ({ bones: { head: [0.1, 0, 0] } }),
  warmupLandmarkers: vi.fn(),
  NEUTRAL_CHANNELS: {},
}));

function cameraStream() {
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
  return { stop, stream };
}

function makeSession(getUserMedia: MediaDevices["getUserMedia"]) {
  const video = document.createElement("video");
  const reset = () => ({ current: { reset: vi.fn() } });
  const enumerateDevices = vi.fn(async () => [{ kind: "videoinput", label: "Camera" }]);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia, enumerateDevices },
  });
  const context = {
    blinkStabilizerRef: reset(), channelSmootherRef: reset(),
    videoRef: { current: video },
    streamRef: { current: null },
    trackingOptions: { fingerTracking: false },
    lockedPoseBones: [],
    documentLockedBonesRef: { current: [] },
    setBrowserPermissionState: vi.fn(),
    setWebcamActive: vi.fn(), setWebcamLoading: vi.fn(), setWebcamError: vi.fn(), setWebcamErrorStage: vi.fn(),
    setFaceDetected: vi.fn(), setFaceLostLong: vi.fn(), setCalibrating: vi.fn(),
    ...Object.fromEntries([
      "calibrationSamplerRef", "qualityRef", "faceLostFramesRef", "faceLostLongRef", "lastChannelsRef",
      "lastPoseBonesRef", "lastFingersRef", "frameIndexRef", "trackingDataRef", "landmarkerRef",
      "poseLandmarkerRef", "handLandmarkerRef",
    ].map((key) => [key, { current: null }])),
  } as unknown as StudioVrmWebcamSessionContext;
  const render = (active = true) => renderHook(
    ({ webcamActive }) => useStudioVrmWebcamSession({ ...context, webcamActive }),
    { initialProps: { webcamActive: active } },
  );
  return { context, render, enumerateDevices, ...cameraStream(), video };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setTestLanguage(originalLang);
  detectors.initFace.mockReset();
  detectors.initPose.mockReset();
  detectors.face = null;
});

describe("VRM mobile webcam session recovery", () => {
  it.each([
    { reason: "안전하지 않은 연결", secure: false, message: "이 연결" },
    { reason: "카메라를 지원하지 않는 브라우저", secure: true, message: "다른 브라우저" },
  ])("$reason 상태에서는 모델을 내려받거나 기기 목록과 권한을 요청하지 않는다", async ({ secure, message }) => {
    const getUserMedia = vi.fn<MediaDevices["getUserMedia"]>();
    const { context, render, enumerateDevices } = makeSession(getUserMedia);
    vi.stubGlobal("isSecureContext", secure);
    if (secure) vi.stubGlobal("navigator", { mediaDevices: { enumerateDevices } });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    render();
    await waitFor(() => expect(context.setWebcamErrorStage).toHaveBeenLastCalledWith("camera"));
    expect(context.setWebcamError).toHaveBeenLastCalledWith(expect.stringContaining(message));
    expect(context.setWebcamActive).toHaveBeenLastCalledWith(false);
    expect(context.setWebcamLoading).not.toHaveBeenCalledWith(true);
    expect(context.setBrowserPermissionState).not.toHaveBeenCalled();
    expect(detectors.initFace).not.toHaveBeenCalled();
    expect(detectors.initPose).not.toHaveBeenCalled();
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("사용자가 켜고 두 모델이 준비될 때까지 기다리며 준비 중 취소하면 권한을 요청하지 않는다", async () => {
    const ready = Promise.withResolvers<void>();
    detectors.initPose.mockReturnValueOnce(ready.promise);
    const getUserMedia = vi.fn<MediaDevices["getUserMedia"]>();
    const { render, enumerateDevices } = makeSession(getUserMedia);
    const { rerender } = render(false);
    expect(detectors.initFace).not.toHaveBeenCalled();
    expect(detectors.initPose).not.toHaveBeenCalled();
    rerender({ webcamActive: true });
    await waitFor(() => expect(detectors.initPose).toHaveBeenCalledOnce());
    expect(detectors.initFace).toHaveBeenCalledOnce();
    expect(getUserMedia).not.toHaveBeenCalled();
    rerender({ webcamActive: false });
    await act(async () => { ready.resolve(); });
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(enumerateDevices).not.toHaveBeenCalled();
  });

  it("모델을 준비하는 동안 카메라를 사용할 수 없게 되면 권한을 요청하지 않는다", async () => {
    const ready = Promise.withResolvers<void>();
    detectors.initFace.mockReturnValueOnce(ready.promise);
    const request = vi.fn<MediaDevices["getUserMedia"]>();
    const { context, render } = makeSession(request);
    render();
    await waitFor(() => expect(detectors.initFace).toHaveBeenCalledOnce());
    vi.stubGlobal("isSecureContext", false);
    await act(async () => { ready.resolve(); });
    expect(request).not.toHaveBeenCalled();
    expect(context.setWebcamError).toHaveBeenLastCalledWith(webcamNotice("insecure"));
    expect(context.setWebcamErrorStage).toHaveBeenLastCalledWith("camera");
  });

  it.each([
    ["NotAllowedError", "브라우저의 사이트 설정에서 카메라 권한"],
    ["NotFoundError", "카메라를 찾을 수 없어요"],
    ["NotReadableError", "다른 앱이나 탭"],
    ["SecurityError", "직접 열어 주세요"],
  ])("%s는 오류 원문을 노출하거나 콘솔에 기록하지 않고 해결 방법을 안내한다", async (name, message) => {
    const request = vi.fn<MediaDevices["getUserMedia"]>().mockRejectedValue(new DOMException("/studio/private-drawing", name));
    const { context, render, enumerateDevices } = makeSession(request);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    render();
    await waitFor(() => expect(context.setWebcamErrorStage).toHaveBeenLastCalledWith("camera"));
    expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ audio: false }));
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(context.setWebcamError).toHaveBeenLastCalledWith(expect.stringContaining(message));
    expect(context.setWebcamError).not.toHaveBeenCalledWith(expect.stringContaining("private-drawing"));
    if (name === "NotAllowedError") expect(context.setBrowserPermissionState).toHaveBeenCalledWith("denied");
    else expect(context.setBrowserPermissionState).not.toHaveBeenCalled();
    expect(context.setWebcamActive).toHaveBeenLastCalledWith(false);
    expect(context.setWebcamLoading).toHaveBeenLastCalledWith(false);
    expect(log).not.toHaveBeenCalled();
  });

  it("모델 준비 실패를 한 번만 진단하고 카메라는 요청하지 않는다", async () => {
    detectors.initFace.mockRejectedValueOnce(new DOMException("/studio/private-drawing", "NotAllowedError"));
    const request = vi.fn<MediaDevices["getUserMedia"]>();
    const { context, render } = makeSession(request);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    render();
    await waitFor(() => expect(context.setWebcamErrorStage).toHaveBeenLastCalledWith("engine"));
    expect(request).not.toHaveBeenCalled();
    expect(context.setBrowserPermissionState).not.toHaveBeenCalled();
    expect(context.setWebcamError).toHaveBeenLastCalledWith(expect.stringContaining("추적 모델을 준비하지 못했어요."));
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain("private-drawing");
  });

  it("예상 밖의 카메라 오류를 한 번만 진단하고 재시도하면 새 영상만 재생한다", async () => {
    const request = vi.fn<MediaDevices["getUserMedia"]>().mockRejectedValueOnce(new TypeError("/studio/private-drawing"));
    const { context, render, stream, video, stop } = makeSession(request);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(video, "play").mockResolvedValue();
    const { rerender, unmount } = render();
    await waitFor(() => expect(context.setWebcamErrorStage).toHaveBeenLastCalledWith("camera"));
    expect(context.setWebcamError).toHaveBeenLastCalledWith(webcamNotice("accessFailed"));
    expect(log).toHaveBeenCalledExactlyOnceWith("Webcam start failed", { stage: "camera", notice: "accessFailed", type: "TypeError" });
    rerender({ webcamActive: false });
    request.mockResolvedValueOnce(stream);
    rerender({ webcamActive: true });
    await waitFor(() => expect(video.srcObject).toBe(stream));
    expect(context.setWebcamError).toHaveBeenLastCalledWith(null);
    expect(context.setWebcamErrorStage).toHaveBeenLastCalledWith(null);
    expect(context.setBrowserPermissionState).toHaveBeenLastCalledWith("granted");
    unmount();
    expect(stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
  });

  it("한국어와 영어 안내에 주소, 개발 환경, 오류 원문을 넣지 않는다", () => {
    const notices = ["insecure", "unsupported", "denied", "notFound", "busy", "policy", "accessFailed",
      "engineFailed", "previewUnopened", "previewUnplayed", "startFailed"] as const;
    for (const lang of ["ko", "en"]) {
      setTestLanguage(lang);
      for (const key of notices) {
        const message = webcamNotice(key);
        expect(message).not.toMatch(/\n|localhost|https?:|5173|ngrok|tunnel|터널|\{|studio\.vrmWebcamNotice/i);
        expect(/[가-힣]/u.test(message)).toBe(lang === "ko");
        expect(message.length).toBeLessThan(140);
      }
    }
  });

  it("releases a granted camera and shows a recoverable error when inline video cannot play", async () => {
    const getUserMedia = vi.fn<MediaDevices["getUserMedia"]>();
    const { context, render, stop, stream, video } = makeSession(getUserMedia);
    getUserMedia.mockResolvedValue(stream);
    vi.spyOn(video, "play").mockRejectedValue(new DOMException("Playback blocked", "NotAllowedError"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    render();

    await waitFor(() => expect(context.setWebcamErrorStage).toHaveBeenLastCalledWith("camera"));
    expect(context.setWebcamError).toHaveBeenLastCalledWith(expect.stringContaining("미리보기"));
    expect(context.setWebcamActive).toHaveBeenCalledWith(false);
    expect(stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
    expect(context.setBrowserPermissionState).not.toHaveBeenCalledWith("denied");
    expect(log).not.toHaveBeenCalled();
  });

  it("ignores a permission rejection from an earlier cancelled attempt", async () => {
    const oldRequest = Promise.withResolvers<MediaStream>();
    const newRequest = Promise.withResolvers<MediaStream>();
    const getUserMedia = vi.fn<MediaDevices["getUserMedia"]>()
      .mockReturnValueOnce(oldRequest.promise).mockReturnValueOnce(newRequest.promise);
    const { context, render, stream, video } = makeSession(getUserMedia);
    vi.spyOn(video, "play").mockResolvedValue();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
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
    expect(log).not.toHaveBeenCalled();
  });

  it("취소한 요청의 카메라가 뒤늦게 열리면 그 스트림만 닫고 재시도한 영상은 유지한다", async () => {
    const pending = Promise.withResolvers<MediaStream>();
    const previous = cameraStream();
    const request = vi.fn<MediaDevices["getUserMedia"]>().mockReturnValueOnce(pending.promise);
    const { context, render, stream, stop, video } = makeSession(request);
    request.mockResolvedValueOnce(stream);
    vi.spyOn(video, "play").mockResolvedValue();
    const { rerender, unmount } = render();
    await waitFor(() => expect(request).toHaveBeenCalledOnce());
    rerender({ webcamActive: false });
    rerender({ webcamActive: true });
    await waitFor(() => expect(video.srcObject).toBe(stream));
    await act(async () => { pending.resolve(previous.stream); });
    expect(previous.stop).toHaveBeenCalledOnce();
    expect(stop).not.toHaveBeenCalled();
    expect(context.streamRef.current).toBe(stream);
    expect(video.srcObject).toBe(stream);
    unmount();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("탭을 숨기면 영상을 닫고, 숨긴 동안 취소한 요청은 복귀해도 다시 열지 않는다", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    const hide = (value: boolean) => act(() => {
      hidden.mockReturnValue(value);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const request = vi.fn<MediaDevices["getUserMedia"]>();
    const { context, render, video, stream, stop } = makeSession(request);
    const resumed = cameraStream();
    request.mockResolvedValueOnce(stream).mockResolvedValueOnce(resumed.stream);
    vi.spyOn(video, "play").mockResolvedValue();
    const { rerender, unmount } = render();
    await waitFor(() => expect(video.srcObject).toBe(stream));
    hide(true);
    expect(stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
    hide(false);
    await waitFor(() => expect(video.srcObject).toBe(resumed.stream));
    hide(true);
    expect(resumed.stop).toHaveBeenCalledOnce();
    rerender({ webcamActive: false });
    hide(false);
    expect(context.setWebcamActive).not.toHaveBeenCalledWith(true);
    expect(request).toHaveBeenCalledTimes(2);
    unmount();
  });

  /** 켜진 웹캠. `play`를 부를 때마다 영상 한 장을 읽는다. */
  async function startTracking(options: object = {}) {
    const getUserMedia = vi.fn<MediaDevices["getUserMedia"]>();
    const { context, render, stream, video } = makeSession(getUserMedia);
    getUserMedia.mockResolvedValue(stream);
    vi.spyOn(video, "play").mockResolvedValue();
    const frames: (() => void)[] = [];
    Object.assign(video, { requestVideoFrameCallback: (run: () => void) => frames.push(run), cancelVideoFrameCallback: vi.fn() });
    let time = 0;
    Object.defineProperties(video, { readyState: { value: 4 }, currentTime: { get: () => time += 1 } });
    Object.assign(context, {
      trackingOptions: { fingerTracking: true, mirrorMode: true, smoothing: 0 },
      channelSmootherRef: { current: { reset: vi.fn(), smooth: (channels: object) => channels } },
      blinkStabilizerRef: { current: { reset: vi.fn(), process: () => ({ left: 0, right: 0 }) } },
      calibrationRef: { current: null },
    }, options);
    const { rerender, result, unmount } = render();
    await waitFor(() => expect(context.handLandmarkerRef.current).toBe(detectors.hand));
    await waitFor(() => expect(frames).toHaveLength(1));
    return {
      unmount,
      detected: () => result.current,
      stop: () => rerender({ webcamActive: false }),
      play: () => { act(() => { for (const run of frames.splice(0)) run(); }); return context.trackingDataRef.current; },
      /** 원고가 고정한 관절을 바꾼다. 화면은 다시 그리지 않는다. */
      fix: (bones: readonly string[]) => { context.documentLockedBonesRef.current = bones; },
      lock: (lockedPoseBones: readonly string[]) => { Object.assign(context, { lockedPoseBones }); rerender({ webcamActive: true }); },
    };
  }

  const hand = (x: number) => Array.from({ length: 21 }, (_, index) => ({ x: x + index * 0.004, y: 0.5 - index * 0.01, z: 0 }));

  it("거울 따라하기에서 두 손의 라벨이 같아도 손목이 놓인 팔을 따라 손가락을 나눈다", async () => {
    const body = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.4, z: 0 }));
    body[15] = { x: 0.8, y: 0.5, z: 0 };
    body[16] = { x: 0.2, y: 0.5, z: 0 };
    detectors.pose.detectForVideo.mockReturnValue({ landmarks: [body], worldLandmarks: [body] });
    const [left, right] = [hand(0.8), hand(0.2)];
    detectors.hand.detectForVideo.mockReturnValue({
      landmarks: [left, right], worldLandmarks: [left, right],
      handedness: [[{ categoryName: "Left", score: 0.9 }], [{ categoryName: "Left", score: 0.6 }]],
    });

    const { play, unmount } = await startTracking();
    const fingers = Object.keys(play()?.fingers ?? {});
    expect(fingers.some((name) => name.startsWith("left"))).toBe(true);
    expect(fingers.some((name) => name.startsWith("right"))).toBe(true);
    unmount();
  });

  describe("몸이 화면에 보일 때", () => {
    const LEGS = { leftUpperLeg: [-1, 0, 0], leftLowerLeg: [1.5, 0, 0], rightUpperLeg: [-1, 0, 0], rightLowerLeg: [1.5, 0, 0] } as const;
    /** 두 발목이 이 높이에 보인다. 1보다 크면 화면 아래로 나간 것이다. */
    const see = (left: number, right: number) => {
      const body = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
      [body[27]!.y, body[28]!.y] = [left, right];
      detectors.pose.detectForVideo.mockReturnValue({ landmarks: [body], worldLandmarks: [body] });
      detectors.hand.detectForVideo.mockReturnValue({
        landmarks: [hand(0.5)], worldLandmarks: [hand(0.5)], handedness: [[{ categoryName: "Left", score: 0.9 }]],
      });
    };

    it("두 다리가 다 보이면 바닥에 세우고, 한쪽이 가려진 동안은 이어 가고, 다 안 보이면 그만둔다", async () => {
      detectors.bones = LEGS;
      const { play, unmount } = await startTracking();
      const answers = ([[0.9, 1.3], [0.9, 0.9], [0.9, 1.3], [1.3, 1.3], [0.9, 1.3]] as const).map(([left, right]) => {
        see(left, right);
        return play()?.standing;
      });
      expect(answers).toEqual([false, true, true, false, false]);
      unmount();
    });

    it("웹캠을 켠 채 잠근 관절은 몸 · 머리 · 손가락 모두 넘기지 않고, 다리를 다 잠그면 높이도 그대로 둔다", async () => {
      detectors.bones = { ...LEGS, leftUpperArm: [0, 0, 1] };
      see(0.9, 0.9);
      const { lock, play, unmount } = await startTracking();
      const [finger, ...others] = Object.keys(play()?.fingers ?? {});
      expect(others.length).toBeGreaterThan(5);

      lock(["leftUpperArm", "head", finger!]);
      const seen = play();
      expect(Object.keys(seen?.bones ?? {})).toEqual(Object.keys(LEGS));
      expect(Object.keys(seen?.fingers ?? {})).toEqual(others);
      expect(seen?.standing).toBe(true);

      lock(Object.keys(LEGS));
      const still = play();
      expect(Object.keys(still?.bones ?? {})).toEqual(["head", "leftUpperArm"]);
      expect(still?.standing).toBe(false);
      unmount();
    });

    it("원고가 고정한 관절도 몸 · 머리 · 손가락 모두 넘기지 않고, 풀면 다시 따라간다", async () => {
      detectors.bones = { ...LEGS, leftUpperArm: [0, 0, 1] };
      see(0.9, 0.9);
      const { fix, lock, play, unmount } = await startTracking();
      const before = play();
      const [finger, ...others] = Object.keys(before?.fingers ?? {});

      lock(["rightUpperLeg"]);
      fix(["leftUpperArm", "head", finger!]);
      const held = play();
      expect(Object.keys(held?.bones ?? {})).toEqual(["leftUpperLeg", "leftLowerLeg", "rightLowerLeg"]);
      expect(Object.keys(held?.fingers ?? {})).toEqual(others);

      lock([]);
      fix(Object.keys(LEGS));
      expect(play()?.standing).toBe(false);
      fix([]);
      expect(Object.keys(play()?.bones ?? {})).toEqual(Object.keys(before?.bones ?? {}));
      unmount();
    });

    it("멀리 서서 얼굴이 인식되지 않아도 몸이 보인다고 알리고, 영상이 끊기거나 웹캠을 끄면 지운다", async () => {
      detectors.bones = LEGS;
      const { detected, play, stop, unmount } = await startTracking();
      expect(detected().bodyDetected).toBe(false);
      vi.useFakeTimers();
      see(1.3, 1.3);
      detectors.hand.detectForVideo.mockReturnValue({ landmarks: [], worldLandmarks: [], handedness: [] });
      expect(play()).toMatchObject({ faceDetected: false, bodyDetected: true, standing: false });
      expect(detected()).toEqual({ bodyDetected: true, handDetected: false });
      act(() => { vi.advanceTimersByTime(1000); });
      expect(detected().bodyDetected).toBe(false);

      play();
      expect(detected().bodyDetected).toBe(true);
      stop();
      expect(detected().bodyDetected).toBe(false);
      unmount();
    });

    it("고개는 얼굴이 보이는 동안 얼굴을, 놓치면 몸에서 읽은 코와 귀를 따른다", async () => {
      detectors.bones = { ...LEGS, head: [0, 0.6, 0] };
      see(0.9, 0.9);
      const { play, unmount } = await startTracking();
      detectors.face = {};
      expect(play()?.bones.head).toEqual([0.1, 0, 0]);
      detectors.face = null;
      const heads = Array.from({ length: 12 }, () => play()?.bones.head);
      expect(heads[0], "얼굴을 잠깐 놓친 동안은 이어 간다").toEqual([0.1, 0, 0]);
      expect(heads.at(-1)).toEqual([0, 0.6, 0]);
      unmount();
    });
  });
});
