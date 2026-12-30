import {
  resolveStudioMediaPipeVisionWasmFileset,
  type StudioMediaPipeVisionDelegate,
} from "../workspace/mediapipe-vision-assets";
import {
  assertStudioMediaPipeVisionActive,
  loadStudioMediaPipeVisionModule,
  runStudioMediaPipeVisionTaskCreation,
  type StudioMediaPipeVisionFaceLandmarker,
} from "../workspace/mediapipe-vision-init-arbiter";

const PHOTO_FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

/** 웹캠의 VIDEO 인식기는 그대로 두고 공용 초기화 대기열에서 정지 컷용 인식기를 만든다. */
export async function createCutFaceLandmarker(
  delegate: StudioMediaPipeVisionDelegate,
  signal?: AbortSignal,
  numFaces: 1 | 4 = 1,
): Promise<StudioMediaPipeVisionFaceLandmarker> {
  assertStudioMediaPipeVisionActive(signal);
  const { variant, fileset } = await resolveStudioMediaPipeVisionWasmFileset();
  assertStudioMediaPipeVisionActive(signal);
  const { FaceLandmarker } = await loadStudioMediaPipeVisionModule(variant);
  return runStudioMediaPipeVisionTaskCreation({
    owner: "vrm-photo-face",
    signal,
    create: () => FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: PHOTO_FACE_MODEL_URL, delegate },
      runningMode: "IMAGE",
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: numFaces === 1,
      numFaces,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
    }),
  });
}
