/**
 * Studio VRM 웹캠 트래킹 세션 — getUserMedia + MediaPipe rVFC 루프 + 캘리브레이션.
 * `StudioVrmPoser.tsx`에서 그대로 옮겨온 effect 묶음이다(동작 동일). 호출부는 컨텍스트
 * 객체 하나만 넘기고, 내부에서 원래 지역 이름으로 구조 분해해 본문을 손대지 않는다.
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { creatorStorageDetail, creatorStorageText } from "../storage-feedback/studio-device-storage-copy";

import { BlinkStabilizer } from "./studio-vrm-blink-stabilizer";
import { movesStudioVrmLegs } from "./studio-vrm-pose-floor";
import { webcamNotice } from "./studio-vrm-webcam-notice-i18n";
import { createStudioVrmVideoHandFrameResult } from "./studio-vrm-video-hand";
import {
  applyCalibration,
  CalibrationSampler,
  type TrackingCalibration,
} from "./studio-vrm-tracking-calibration";
import { AdaptiveQualityController } from "./studio-vrm-tracking-quality";
import { showsBodyInWebcamView, standsInWebcamView, withoutLockedBones, type VrmTrackingData } from "./studio-vrm-webcam-frame";
import {
  initFaceLandmarker,
  disposeFaceLandmarker,
  initPoseLandmarker,
  disposePoseLandmarker,
  initHandLandmarker,
  disposeHandLandmarker,
  processTrackingResult,
  processPoseResult,
  convertChannelsToVrmData,
  createChannelSmoother,
  warmupLandmarkers,
  NEUTRAL_CHANNELS,
  type TrackingOptions,
  type TrackingChannels,
} from "./studio-vrm-webcam-tracking";

import type { StudioVrmTrackingCalibrationRepository } from "./studio-vrm-tracking-calibration-sqlite-repository";
import type {
  StudioMediaPipeVisionFaceLandmarker as FaceLandmarker,
  StudioMediaPipeVisionHandLandmarker as HandLandmarker,
  StudioMediaPipeVisionPoseLandmarker as PoseLandmarker,
} from "../workspace/mediapipe-vision-init-arbiter";

/** `useRef` 결과를 그대로 받되 React 타입 버전에 묶이지 않는 구조적 별칭. */
type MutableRef<T> = { current: T };

export type StudioVrmWebcamSessionContext = {
  blinkStabilizerRef: MutableRef<BlinkStabilizer>;
  calibrating: boolean;
  calibrationCountdown: number;
  calibrationPersistenceGenerationRef: MutableRef<number>;
  calibrationPersistenceMountedRef: MutableRef<boolean>;
  calibrationRef: MutableRef<TrackingCalibration | null>;
  calibrationSamplerRef: MutableRef<CalibrationSampler | null>;
  channelSmootherRef: MutableRef<ReturnType<typeof createChannelSmoother>>;
  faceLostFramesRef: MutableRef<number>;
  faceLostLongRef: MutableRef<boolean>;
  frameIndexRef: MutableRef<number>;
  handLandmarkerRef: MutableRef<HandLandmarker | null>;
  landmarkerRef: MutableRef<FaceLandmarker | null>;
  lastChannelsRef: MutableRef<TrackingChannels | null>;
  lastFingersRef: MutableRef<Record<string, readonly [number, number, number]> | null>;
  lastPoseBonesRef: MutableRef<Record<string, readonly [number, number, number]>>;
  /** 웹캠이 움직이지 않을 관절. */
  lockedPoseBones: readonly string[];
  /** 원고가 회전을 고정한 관절. 편집 창에서 누른 잠금과 따로 관리한다. */
  documentLockedBonesRef: MutableRef<readonly string[]>;
  poseLandmarkerRef: MutableRef<PoseLandmarker | null>;
  qualityRef: MutableRef<AdaptiveQualityController | null>;
  setBrowserPermissionState: Dispatch<
    SetStateAction<"granted" | "denied" | "prompt" | "unsupported">
  >;
  setCalibrated: Dispatch<SetStateAction<boolean>>;
  setCalibrating: Dispatch<SetStateAction<boolean>>;
  setCalibrationCountdown: Dispatch<SetStateAction<number>>;
  setCalibrationPersistenceMessage: Dispatch<SetStateAction<string>>;
  setCalibrationPersistenceStatus: Dispatch<
    SetStateAction<"loading" | "sqlite" | "saving" | "memory" | "read-error">
  >;
  setCalibrationProgress: Dispatch<SetStateAction<number>>;
  setFaceDetected: Dispatch<SetStateAction<boolean>>;
  setFaceLostLong: Dispatch<SetStateAction<boolean>>;
  setWebcamActive: Dispatch<SetStateAction<boolean>>;
  setWebcamError: Dispatch<SetStateAction<string | null>>;
  setWebcamErrorStage: Dispatch<SetStateAction<"camera" | "engine" | null>>;
  setWebcamLoading: Dispatch<SetStateAction<boolean>>;
  streamRef: MutableRef<MediaStream | null>;
  trackingCalibrationRepository: StudioVrmTrackingCalibrationRepository;
  trackingDataRef: MutableRef<VrmTrackingData | null>;
  trackingOptions: TrackingOptions;
  videoRef: MutableRef<HTMLVideoElement | null>;
  webcamActive: boolean;
  webcamActiveRef: MutableRef<boolean>;
};

// 얼굴 로스트: 이 프레임 수까지는 마지막 채널을 홀드(~0.3s, 순간 드랍 마스킹),
// 이후 중립 채널로 감쇠 복귀한다(One-Euro 필터가 전환을 스무딩 — 제로 스냅 없음).
const FACE_HOLD_FRAMES = 10;
// 얼굴 미검출이 이 프레임 수(~5초@30fps)를 넘으면 프리뷰에 힌트 배지를 띄운다.
const FACE_LOST_HINT_FRAMES = 150;

function parseCameraError(error: unknown): string {
  let errMsg = webcamNotice("accessFailed");
  if (error instanceof Error) {
    const name = error.name;
    const msg = error.message;

    // Compute recommended access URL dynamically
    const getRecommendedUrl = () => {
      if (typeof window === "undefined") return "https://www.toonstudio.cloud/studio";
      const { protocol, hostname, origin, pathname } = window.location;
      const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
      if (protocol === "https:" || isLocal) {
        // Use current URL (preserve path like /studio)
        return `${origin}${pathname}`;
      }
      // Suggest production HTTPS URL
      return "https://www.toonstudio.cloud/studio";
    };
    const recommended = getRecommendedUrl();
    const isSecure = typeof window !== "undefined" && (window.isSecureContext || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

    if (!isSecure) {
      return webcamNotice("insecure", { url: recommended });
    }

    if (name === "NotAllowedError" || msg.includes("Permission denied") || msg.includes("denied")) {
      errMsg = webcamNotice("denied", { url: recommended });
    } else if (name === "TypeError" && (msg.includes("undefined") || msg.includes("Insecure Context") || msg.includes("getUserMedia"))) {
      errMsg = webcamNotice("insecureCall", { url: recommended });
    } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      errMsg = webcamNotice("notFound");
    } else if (name === "NotReadableError" || name === "TrackStartError") {
      errMsg = webcamNotice("busy");
    } else if (name === "SecurityError") {
      errMsg = webcamNotice("policy", { url: recommended });
    } else {
      errMsg = webcamNotice("other", { name, detail: msg });
    }
  }
  return errMsg;
}

export function useStudioVrmWebcamSession({
  blinkStabilizerRef,
  calibrating,
  calibrationCountdown,
  calibrationPersistenceGenerationRef,
  calibrationPersistenceMountedRef,
  calibrationRef,
  calibrationSamplerRef,
  channelSmootherRef,
  faceLostFramesRef,
  faceLostLongRef,
  frameIndexRef,
  handLandmarkerRef,
  landmarkerRef,
  lastChannelsRef,
  lastFingersRef,
  lastPoseBonesRef,
  lockedPoseBones,
  documentLockedBonesRef,
  poseLandmarkerRef,
  qualityRef,
  setBrowserPermissionState,
  setCalibrated,
  setCalibrating,
  setCalibrationCountdown,
  setCalibrationPersistenceMessage,
  setCalibrationPersistenceStatus,
  setCalibrationProgress,
  setFaceDetected,
  setFaceLostLong,
  setWebcamActive,
  setWebcamError,
  setWebcamErrorStage,
  setWebcamLoading,
  streamRef,
  trackingCalibrationRepository,
  trackingDataRef,
  trackingOptions,
  videoRef,
  webcamActive,
  webcamActiveRef,
}: StudioVrmWebcamSessionContext): { bodyDetected: boolean; handDetected: boolean } {
  const [handDetected, setHandDetected] = useState(false);
  const [bodyDetected, setBodyDetected] = useState(false);
  // 아래 의존성 중 setter/ref 는 useState·useRef 산출물이라 참조가 고정이다 —
  // 배열에 넣어도 원본(StudioVrmPoser.tsx) 과 재실행 시점이 동일하다.
  // Synchronize options to a ref for the frame loop
  const trackingOptionsRef = useRef(trackingOptions);
  const lockedPoseBonesRef = useRef(lockedPoseBones);
  useEffect(() => {
    trackingOptionsRef.current = trackingOptions;
    lockedPoseBonesRef.current = lockedPoseBones;
  }, [trackingOptions, lockedPoseBones]);

  // 탭 숨김 → 카메라 완전 해제(LED 소등 = 프라이버시) + 루프 정지, 복귀 시 재시작.
  // 기존 웹캠 effect 가 webcamActive=false 에서 track.stop 을 이미 수행하므로 토글을 재사용한다
  // (권한은 granted 상태라 재시작 시 프롬프트 없음, 모델은 싱글턴 캐시라 재-init 비용 없음).
  useEffect(() => {
    const wasActive = { current: false };
    const onVisibilityChange = () => {
      if (document.hidden) {
        wasActive.current = webcamActiveRef.current;
        if (wasActive.current) setWebcamActive(false);
      } else if (wasActive.current) {
        wasActive.current = false;
        setWebcamActive(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [setWebcamActive, webcamActiveRef]);

  // 캘리브레이션 카운트다운(3·2·1) → 종료 시 샘플러 가동(완료 감지는 트래킹 루프에서).
  useEffect(() => {
    if (!calibrating) return;
    if (calibrationCountdown > 0) {
      const timer = setTimeout(() => setCalibrationCountdown((c) => c - 1), 1000);
      return () => clearTimeout(timer);
    }
    setCalibrationProgress(0);
    calibrationSamplerRef.current = new CalibrationSampler();
  }, [
    calibrating,
    calibrationCountdown,
    calibrationSamplerRef,
    setCalibrationCountdown,
    setCalibrationProgress,
  ]);

  // Webcam live tracking loop
  useEffect(() => {
    if (!webcamActive) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      // 트래킹 세션 상태 초기화 — 재시작 시 stale 필터/홀드 값 방지.
      channelSmootherRef.current.reset();
      blinkStabilizerRef.current.reset();
      qualityRef.current = null;
      calibrationSamplerRef.current = null;
      faceLostFramesRef.current = 0;
      faceLostLongRef.current = false;
      lastChannelsRef.current = null;
      lastPoseBonesRef.current = {};
      lastFingersRef.current = null;
      frameIndexRef.current = 0;
      trackingDataRef.current = null;
      setFaceDetected(false);
      setHandDetected(false);
      setBodyDetected(false);
      setFaceLostLong(false);
      setCalibrating(false);
      return;
    }

    let active = true;
    let lastVideoTime = -1;
    let bodyLandmarks: readonly { x: number; y: number }[] | undefined;
    let standing = false;
    let detectionExpiry: ReturnType<typeof setTimeout> | undefined;
    let requestId: number;
    let videoFrameCallbackId: number | null = null;
    // rVFC 를 등록한 비디오 엘리먼트 — cleanup 에서 ref 재조회 대신 이 변수를 사용.
    let schedulingVideo: HTMLVideoElement | null = null;
    let attachedVideo: HTMLVideoElement | null = null;
    let ownedStream: MediaStream | null = null;

    const releaseOwnedCamera = () => {
      const stream = ownedStream;
      if (!stream) return;
      ownedStream = null;
      if (attachedVideo?.srcObject === stream) attachedVideo.srcObject = null;
      attachedVideo = null;
      if (streamRef.current === stream) streamRef.current = null;
      stream.getTracks().forEach((track) => track.stop());
    };

    const startCamera = async () => {
      setWebcamLoading(true);
      setWebcamError(null);
      setWebcamErrorStage(null);
      let failureStage: "camera" | "engine" = "engine";
      try {
        // MediaPipe must settle before asking for a privacy-sensitive camera grant. If engine
        // initialization fails, the browser never lights the camera or leaves a stream to clean up.
        let landmarker;
        let poseLandmarker;
        try {
          [landmarker, poseLandmarker] = await Promise.all([
            initFaceLandmarker(),
            initPoseLandmarker(),
          ]);
        } catch (modelErr) {
          console.error("Tracking AI models initialization failed:", modelErr);
          throw new Error(
            webcamNotice("engineFailed"),
            { cause: modelErr },
          );
        }
        if (!active) return;

        failureStage = "camera";
        let stream: MediaStream;
        try {
          if (typeof navigator === "undefined" || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            throw new TypeError("navigator.mediaDevices is undefined (Insecure Context or unsupported browser)");
          }

          // Do not await device enumeration before requesting consent. Before permission,
          // Safari may hide devices, and enumeration can stay pending in a hidden document.
          // 모델 내부 입력이 192~256px 라 640 초과는 낭비, 320×240 은 iris 정밀도 손실
          // — 640×480 이 스윗스팟. exact 는 OverconstrainedError 위험이 있어 ideal 만 사용.
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 640 },
              height: { ideal: 480 },
              frameRate: { ideal: 30, max: 30 },
              facingMode: { ideal: "user" },
            },
            audio: false,
          });
        } catch (cameraErr) {
          if (!active) return;
          console.error("Webcam access failed:", cameraErr);
          // Force update permission state on NotAllowed so banner shows even if Permissions API was "prompt"
          if (cameraErr instanceof Error && (cameraErr.name === "NotAllowedError" || /denied|Permission denied/i.test(cameraErr.message))) {
            setBrowserPermissionState("denied");
          }
          throw new Error(parseCameraError(cameraErr), { cause: cameraErr });
        }

        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        ownedStream = stream;
        streamRef.current = stream;

        const video = videoRef.current;
        if (!video) {
          throw new Error(webcamNotice("previewUnopened"));
        }
        // Configure muted inline playback before attaching the stream for Safari and WebView.
        attachedVideo = video;
        video.muted = true;
        video.playsInline = true;
        video.autoplay = true;
        video.srcObject = stream;
        try {
          await video.play();
        } catch (cause) {
          throw new Error(webcamNotice("previewUnplayed"), { cause });
        }

        if (!active) return;
        landmarkerRef.current = landmarker;
        poseLandmarkerRef.current = poseLandmarker;

        // 손가락 추적(옵션) — 별도 lazy 초기화. 실패해도 전신 추적은 유지.
        if (trackingOptionsRef.current.fingerTracking) {
          initHandLandmarker()
            .then((hand) => {
              if (active) handLandmarkerRef.current = hand;
            })
            .catch((handErr) => console.warn("HandLandmarker init failed (손가락 추적 비활성):", handErr));
        }

        // 적응형 품질 초기 티어 — 저사양 하드웨어 판정은 여기(호출부)서 주입해
        // 컨트롤러 모듈은 navigator 무의존 순수 모듈로 유지한다.
        const lowEnd =
          (navigator.hardwareConcurrency ?? 8) <= 4 ||
          ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
        qualityRef.current = new AdaptiveQualityController(lowEnd ? "reduced" : "full");

        // 첫 실제 프레임의 셰이더 컴파일/그래프 빌드 스톨을 트래킹 시작 전에 흡수.
        if (videoRef.current && videoRef.current.readyState >= 2) {
          warmupLandmarkers(videoRef.current, performance.now());
        }

        setWebcamLoading(false);

        const loop = () => {
          if (!active) return;
          const currentVideo = videoRef.current;
          const currentLandmarker = landmarkerRef.current;
          const currentPoseLandmarker = poseLandmarkerRef.current;
          if (currentVideo && currentLandmarker && currentPoseLandmarker && currentVideo.readyState >= 2) {
            // detectForVideo 타임스탬프는 단조 증가 필수 — 추론 시간 측정 시작점 겸용.
            const timestamp = performance.now();
            // rVFC 경로는 프레임당 1회 호출이지만 rAF 폴백을 위해 currentTime 가드 유지(무해).
            if (currentVideo.currentTime !== lastVideoTime) {
              lastVideoTime = currentVideo.currentTime;
              const frameIndex = frameIndexRef.current++;
              const quality = qualityRef.current;
              const options = trackingOptionsRef.current;

              const result = currentLandmarker.detectForVideo(currentVideo, timestamp);
              const rawChannels = processTrackingResult(result);

              // 적응형 품질: pose 는 티어에 따라 격프레임 스킵(스킵 프레임은 직전 결과 재사용
              // — 본 스무더가 보간을 겸한다).
              if (!quality || quality.shouldRunPose(frameIndex)) {
                const poseResult = currentPoseLandmarker.detectForVideo(currentVideo, timestamp);
                lastPoseBonesRef.current = processPoseResult(poseResult, options.mirrorMode);
                bodyLandmarks = poseResult?.landmarks?.[0];
                standing = standsInWebcamView(bodyLandmarks, standing);
              }
              const poseBones = lastPoseBonesRef.current;

              setFaceDetected(!!rawChannels);

              // 얼굴 로스트: 짧은 드랍은 마지막 채널 홀드, 길어지면 중립으로 감쇠 복귀.
              if (rawChannels) {
                faceLostFramesRef.current = 0;
                lastChannelsRef.current = rawChannels;
                if (faceLostLongRef.current) {
                  faceLostLongRef.current = false;
                  setFaceLostLong(false);
                }
              } else {
                faceLostFramesRef.current += 1;
                if (!faceLostLongRef.current && faceLostFramesRef.current > FACE_LOST_HINT_FRAMES) {
                  faceLostLongRef.current = true;
                  setFaceLostLong(true);
                }
              }
              const held =
                (faceLostFramesRef.current <= FACE_HOLD_FRAMES ? lastChannelsRef.current : null) ??
                NEUTRAL_CHANNELS;

              // 캘리브레이션 샘플링 — 반드시 보정 "이전" raw 값으로, 얼굴 검출 프레임만 수집.
              const sampler = calibrationSamplerRef.current;
              if (sampler && rawChannels) {
                sampler.add(rawChannels);
                setCalibrationProgress(sampler.progress);
                if (sampler.done) {
                  calibrationSamplerRef.current = null;
                  const cal = sampler.build();
                  if (cal) {
                    calibrationRef.current = cal;
                    const generation = ++calibrationPersistenceGenerationRef.current;
                    setCalibrationPersistenceStatus("saving");
                    setCalibrationPersistenceMessage("");
                    void trackingCalibrationRepository.save(cal).then(() => {
                      if (
                        !calibrationPersistenceMountedRef.current
                        || calibrationPersistenceGenerationRef.current !== generation
                      ) return;
                      setCalibrationPersistenceStatus("sqlite");
                    }).catch((caughtError: unknown) => {
                      if (
                        !calibrationPersistenceMountedRef.current
                        || calibrationPersistenceGenerationRef.current !== generation
                      ) return;
                      setCalibrationPersistenceStatus("memory");
                      setCalibrationPersistenceMessage(
                        creatorStorageDetail(creatorStorageText(
                          "정면 보정을 저장하지 못해 현재 탭에만 적용해요. 새로고침하면 사라져요. 저장 공간을 확보한 뒤 다시 보정해 주세요.",
                          "The front-facing adjustment could not be saved and applies to this tab only. It will be lost on refresh. Free device storage and adjust again.",
                        ), caughtError),
                      );
                    });
                    channelSmootherRef.current.reset();
                  }
                  setCalibrated(!!cal);
                  setCalibrating(false);
                }
              }

              // 적용 순서: raw → 캘리브레이션 → One-Euro → 블링크 안정화 → VRM 변환.
              const calibratedChannels = applyCalibration(held, calibrationRef.current);
              const smoothed = channelSmootherRef.current.smooth(
                calibratedChannels,
                timestamp / 1000, // 초 단위 실제 시간 — 프레임 인덱스 금지(가변 fps 왜곡).
                options.smoothing
              );
              // blink 좌우는 카메라 좌표계 그대로 — 미러 스왑은 convertChannelsToVrmData
              // 한 곳에서만 수행한다(이중 반전 금지).
              const blink = blinkStabilizerRef.current.process(
                smoothed.blinkLeft,
                smoothed.blinkRight,
                smoothed.headYaw
              );
              const vrmData = convertChannelsToVrmData(
                { ...smoothed, blinkLeft: blink.left, blinkRight: blink.right },
                options
              );
              // 고개는 얼굴이 보이는 동안 얼굴을 따르고, 얼굴을 놓치면 몸에서 읽은 코·귀를 따른다.
              const bones = held === NEUTRAL_CHANNELS ? { ...vrmData.bones, ...poseBones } : { ...poseBones, ...vrmData.bones };
              const locked = [...lockedPoseBonesRef.current, ...documentLockedBonesRef.current];
              vrmData.bones = withoutLockedBones(bones, locked);
              vrmData.standing = standing && movesStudioVrmLegs(Object.keys(vrmData.bones));

              // 손가락 추적: 티어에 따라 격프레임/비활성(스킵 프레임은 직전 결과 재사용).
              // 경계(신뢰도·중복 측·좌표 검증)는 studio-vrm-video-hand 가 담당 — 손상
              // 프레임에도 예외 없이 빈 기여로 버려 루프가 멈추지 않는다.
              const handLm = handLandmarkerRef.current;
              vrmData.faceDetected = Boolean(rawChannels);
              vrmData.bodyDetected = showsBodyInWebcamView(bodyLandmarks);
              setBodyDetected(vrmData.bodyDetected);
              if (handLm && options.fingerTracking && quality?.tier !== "minimal") {
                if (!quality || quality.shouldRunHands(frameIndex, options.fingerTracking)) {
                  const handResult = handLm.detectForVideo(currentVideo, timestamp);
                  lastFingersRef.current = createStudioVrmVideoHandFrameResult(handResult, {
                    mirror: options.mirrorMode,
                    bodyLandmarks,
                  }).fingers;
                }
                if (lastFingersRef.current) vrmData.fingers = withoutLockedBones(lastFingersRef.current, locked);
              } else {
                lastFingersRef.current = null;
              }
              const handVisible = Boolean(vrmData.fingers && Object.keys(vrmData.fingers).length);
              setHandDetected(handVisible);

              trackingDataRef.current = vrmData;
              clearTimeout(detectionExpiry);
              if (vrmData.faceDetected || vrmData.bodyDetected || handVisible) {
                // 영상 자체가 끊겨 다음 미검출 프레임도 오지 않으면 이전 자세와 손을 고정하지 않는다.
                detectionExpiry = setTimeout(() => {
                  trackingDataRef.current = null;
                  lastFingersRef.current = null;
                  setFaceDetected(false);
                  setHandDetected(false);
                  setBodyDetected(false);
                }, 1000);
              }
              qualityRef.current?.recordFrame(performance.now() - timestamp, performance.now());
            }
          }
          scheduleNext();
        };
        // 30fps 웹캠에서 rAF(60Hz) 대비 호출 절반 — 새 비디오 프레임에만 깨어난다.
        const scheduleNext = () => {
          const video = videoRef.current;
          if (video && "requestVideoFrameCallback" in video) {
            schedulingVideo = video;
            videoFrameCallbackId = video.requestVideoFrameCallback(() => loop());
          } else {
            requestId = requestAnimationFrame(loop);
          }
        };
        scheduleNext();
      } catch (err) {
        if (!active) return;
        releaseOwnedCamera();
        console.error("Webcam start failed:", err);
        const errMsg = err instanceof Error ? err.message : webcamNotice("startFailed");
        setWebcamErrorStage(failureStage);
        setWebcamError(errMsg);
        setWebcamActive(false);
        setWebcamLoading(false);
      }
    };

    startCamera();

    return () => {
      active = false;
      clearTimeout(detectionExpiry);
      setWebcamLoading(false);
      if (requestId) cancelAnimationFrame(requestId);
      if (videoFrameCallbackId !== null && schedulingVideo && "cancelVideoFrameCallback" in schedulingVideo) {
        schedulingVideo.cancelVideoFrameCallback(videoFrameCallbackId);
      }
      // 핸드 랜드마커 참조 해제 — 재시작 시 옵션에 따라 다시 설정.
      handLandmarkerRef.current = null;
      releaseOwnedCamera();
    };
  }, [
    blinkStabilizerRef,
    calibrationPersistenceGenerationRef,
    calibrationPersistenceMountedRef,
    calibrationRef,
    calibrationSamplerRef,
    channelSmootherRef,
    documentLockedBonesRef,
    faceLostFramesRef,
    faceLostLongRef,
    frameIndexRef,
    handLandmarkerRef,
    landmarkerRef,
    lastChannelsRef,
    lastFingersRef,
    lastPoseBonesRef,
    poseLandmarkerRef,
    qualityRef,
    setBrowserPermissionState,
    setCalibrated,
    setCalibrating,
    setCalibrationPersistenceMessage,
    setCalibrationPersistenceStatus,
    setCalibrationProgress,
    setFaceDetected,
    setFaceLostLong,
    setWebcamActive,
    setWebcamError,
    setWebcamErrorStage,
    setWebcamLoading,
    streamRef,
    trackingCalibrationRepository,
    trackingDataRef,
    videoRef,
    webcamActive,
  ]);

  useEffect(() => {
    return () => {
      disposeFaceLandmarker();
      disposePoseLandmarker();
      disposeHandLandmarker();
    };
  }, []);
  return { bodyDetected, handDetected };
}
