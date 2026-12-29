import { lazy, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";

import { BlinkStabilizer } from "@/domains/creator/vrm/studio-vrm-blink-stabilizer";
import { createChannelSmoother, DEFAULT_TRACKING_OPTIONS } from "@/domains/creator/vrm/studio-vrm-webcam-tracking";
import { useStudioVrmCameraPermission } from "@/domains/creator/vrm/use-studio-vrm-camera-permission";
import { useStudioVrmWebcamOwner, useStudioVrmWebcamSession, type StudioVrmWebcamSessionContext } from "@/domains/creator/vrm/use-studio-vrm-webcam-session";

const ignore = () => undefined;
const ref = <T,>(current: T) => ({ current });

// 세션이 소유하는 참조는 렌더 사이에 유지한다. 보정 저장은 이 검사에서 사용하지 않는다.
function sessionRefs(): Omit<StudioVrmWebcamSessionContext,
  "webcamActive" | "setWebcamActive" | "setWebcamError" | "setBrowserPermissionState" | "lockedPoseBones"> {
  return {
    videoRef: ref(null), streamRef: ref(null), trackingDataRef: ref(null),
    faceLostFramesRef: ref(0), faceLostLongRef: ref(false), frameIndexRef: ref(0),
    landmarkerRef: ref(null), poseLandmarkerRef: ref(null), handLandmarkerRef: ref(null),
    lastPoseBonesRef: ref({}), lastFingersRef: ref(null), lastChannelsRef: ref(null),
    qualityRef: ref(null), documentLockedBonesRef: ref([]),
    blinkStabilizerRef: ref(new BlinkStabilizer()), channelSmootherRef: ref(createChannelSmoother()),
    trackingOptions: { ...DEFAULT_TRACKING_OPTIONS, mirrorMode: false },
    calibrationRef: ref(null), calibrationSamplerRef: ref(null), calibrating: false, calibrationCountdown: 0,
    calibrationPersistenceGenerationRef: ref(0), calibrationPersistenceMountedRef: ref(true),
    trackingCalibrationRepository: {
      authority: "sqlite", load: async () => null, save: async () => undefined, clear: async () => undefined,
    },
    setCalibrated: ignore, setCalibrating: ignore, setCalibrationCountdown: ignore,
    setCalibrationPersistenceMessage: ignore, setCalibrationPersistenceStatus: ignore, setCalibrationProgress: ignore,
    setFaceDetected: ignore, setFaceLostLong: ignore, setWebcamLoading: ignore, setWebcamErrorStage: ignore,
  };
}

export type WebcamSessionRefs = ReturnType<typeof sessionRefs>;

const refs = sessionRefs();
const ReferenceDrawer = lazy(() => import("./studio-webcam-drawer").then(module => ({ default: module.WebcamReferenceDrawer })));

function Webcam() {
  const [active, setActive] = useState(false);
  const [permission, setPermission] = useState<PermissionState | "unsupported">("prompt");
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [model, setModel] = useState<object>(() => ({}));
  useStudioVrmWebcamOwner(model, setActive, ignore);
  useStudioVrmCameraPermission(active, setPermission);
  const { bodyDetected, handDetected } = useStudioVrmWebcamSession({
    ...refs, webcamActive: active, setWebcamActive: setActive, setWebcamError: setError,
    setBrowserPermissionState: setPermission, lockedPoseBones: locked ? ["leftUpperArm"] : [],
  });
  return <>
    <button onClick={() => setActive(!active)}>{active ? "중지" : "시작"}</button>
    <button aria-pressed={locked} onClick={() => {
      refs.documentLockedBonesRef.current = locked ? [] : ["leftIndexProximal"];
      setLocked(!locked);
    }}>잠금</button>
    <button onClick={() => setModel({})}>모델 교체</button>
    <button onClick={() => root.unmount()}>닫기</button>
    <output>{permission}</output><div role="alert">{error}</div>
    <video muted aria-label="가상 카메라 미리보기" width="300" ref={refs.videoRef} data-body={bodyDetected} data-hand={handDetected} />
  </>;
}

const container = document.getElementById("root");
if (!container) throw new Error("웹캠 검사 화면이 없습니다.");
const root = createRoot(container);
root.render(new URLSearchParams(window.location.search).get("drawer") === "1"
  ? <Suspense fallback={<p>참고 도구 준비 중</p>}><ReferenceDrawer refs={refs} onClose={() => root.unmount()} /></Suspense>
  : <Webcam />);

export function snapshot() {
  const video = refs.videoRef.current;
  return {
    frames: refs.frameIndexRef.current, pose: refs.trackingDataRef.current,
    attached: Boolean(video?.srcObject && video.srcObject === refs.streamRef.current),
    playing: Boolean(video && !video.paused && video.currentTime > 0 && video.playsInline && video.muted),
  };
}
Object.assign(window, { webcamSnapshot: snapshot });
