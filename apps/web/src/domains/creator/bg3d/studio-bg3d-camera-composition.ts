import type { Object3D } from "three";

import {
  readStudioBg3dObjectWorldBounds,
  type StudioBg3dWorldBounds,
} from "./studio-bg3d-camera-application";
import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import {
  computeStageCameraMatrixTransform,
  type StageCameraMatrixSelection,
} from "./studio-bg3d-camera-matrix";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  type StudioBg3dCameraSettings,
} from "./studio-bg3d-scene-document";
import { studioSixPassActorForObject } from "./studio-bg3d-six-pass-cast";
import { faceAndHandsBounds, portraitBounds, readStagePortraitAnchors, type StagePortraitShot } from "./studio-bg3d-portrait-framing";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export type StageCameraHost = Pick<StudioUnifiedStageHostLike,
  | "modelLibrary" | "readyCloneIds" | "failedCloneIds"
  | "customModels" | "sharedCharacters" | "sharedCharacterStatuses" | "genericModelClassifications"
  | "effectiveSelectedSharedCharacterElementId" | "effectiveSelectedSharedCharacter" | "selectedIds"
  | "selectedCustomModel" | "selectedPrimitive" | "captureRef" | "primitiveObjectsRef"
  | "viewportApiRef" | "sceneBaseDocument" | "updateCameraLens"
>;
type Host = StageCameraHost;
type Model = NonNullable<Host["customModels"]>[number];
type LinkedActor = NonNullable<Host["sharedCharacters"]>[number];
type Vec3 = StudioBg3dWorldBounds["min"];

interface Subject {
  readonly id: string;
  readonly label: string;
  readonly position?: Vec3;
  readonly height: number;
  readonly yaw: number;
  readonly linked?: LinkedActor;
  readonly model?: Model;
  readonly status: "ready" | "loading" | "unavailable";
}

function modelSubject(model: Model): Subject {
  return {
    id: `model:${model.id}`,
    label: model.name?.trim() || model.id,
    position: model.position,
    height: 1.7 * Math.abs(model.scale?.[1] ?? 1),
    yaw: model.rotation?.[1] ?? 0,
    model,
    status: "ready",
  };
}

/** 배치 목록을 다시 정렬해도 같은 두 사람의 시선축 방향이 뒤바뀌지 않게 한다. */
export function resolveStageCameraSubjects(h: Host, cast: readonly Model[]) {
  const actors: Subject[] = cast.map(model => ({
    ...modelSubject(model),
    status: h.failedCloneIds?.has(model.id) ? "unavailable"
      : h.readyCloneIds && !h.readyCloneIds.has(model.id) ? "loading" : "ready",
  }));
  for (const linked of h.sharedCharacters ?? []) {
    const status = h.sharedCharacterStatuses?.[linked.runtimeKey];
    actors.push({
      id: `shared:${linked.elementId}`,
      label: linked.label,
      position: linked.stageTransform?.position,
      height: 1.7 * (linked.scene?.appearance?.bodyScale?.height ?? 1),
      yaw: linked.stageTransform?.rotationY ?? 0,
      linked,
      status: status ?? (h.sharedCharacterStatuses ? "loading" : "ready"),
    });
  }
  const selectedId = h.effectiveSelectedSharedCharacterElementId ?? h.effectiveSelectedSharedCharacter?.elementId;
  const selectedModel = h.selectedCustomModel ?? h.customModels?.find((model) => h.selectedIds?.has(model.id));
  const selected = selectedModel
    ? modelSubject(selectedModel)
    : h.selectedPrimitive || h.selectedIds?.size
      ? undefined
      : actors.find((actor) => actor.linked && actor.linked.elementId === selectedId) ?? actors[0];
  const priority = (actor: Subject) => {
    if (actor.id === selected?.id) return 0;
    if (actor.model && h.selectedIds?.has(actor.model.id)) return 1;
    return actor.status === "ready" ? 2 : 3;
  };
  const pair = actors
    .filter((actor) => actor.position)
    .sort((a, b) => priority(a) - priority(b) || a.id.localeCompare(b.id))
    .slice(0, 2)
    .sort((a, b) => a.id.localeCompare(b.id));
  return { selected, pair };
}

type Subjects = ReturnType<typeof resolveStageCameraSubjects>;

/** 선택용 상자는 VRM의 형제 요소다. 등록된 원고와 일치하는 모델 루트만 측정한다. */
function linkedObject(h: Host, source: LinkedActor): Object3D | undefined {
  let found: Object3D | undefined;
  h.captureRef?.current?.camera?.parent?.traverseVisible((object) => {
    if (found || object.userData.studioShared3dCharacterElementId !== source.elementId) return;
    const current = studioSixPassActorForObject(object);
    if (current?.elementId === source.elementId && current.sourceHash === source.sourceHash
      && current.placementHash === source.placementHash) found = object;
  });
  return found;
}

function measureSubject(h: Host, subject: Subject, withHead = false, withHands = false) {
  if (subject.status !== "ready") return null;
  const object = subject.linked
    ? linkedObject(h, subject.linked)
    : subject.model && h.primitiveObjectsRef?.current.get(subject.model.id);
  if (!object) return null;
  const bounds = readStudioBg3dObjectWorldBounds(object, { visibleOnly: true });
  if (!bounds || bounds.max[1] <= bounds.min[1]) return null;
  const { min, max } = bounds;
  const matrix = object.matrixWorld.elements;
  return {
    bounds,
    anchors: withHead ? readStagePortraitAnchors(object, bounds, withHands) : undefined,
    base: [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2] as const,
    height: max[1] - min[1],
    yaw: subject.linked ? subject.yaw : Math.atan2(matrix[8], matrix[10]),
  };
}

type Measurement = NonNullable<ReturnType<typeof measureSubject>>;

function dialogueFrame(a: Measurement, b: Measurement, camera: Vec3) {
  const dx = b.base[0] - a.base[0];
  const dz = b.base[2] - a.base[2];
  const distance = Math.hypot(dx, dz);
  if (distance < 0.001) return null;
  // 두 사람의 축에 수직인 두 시점 중 현재 카메라와 같은 쪽을 유지한다.
  const side = (camera[2] - a.base[2]) * dx - (camera[0] - a.base[0]) * dz < 0 ? -1 : 1;
  const position: Vec3 = [-dz * side / distance, 0, dx * side / distance];
  const bounds: StudioBg3dWorldBounds = {
    min: [
      Math.min(a.bounds.min[0], b.bounds.min[0]),
      Math.min(a.base[1] + a.height * 0.45, b.base[1] + b.height * 0.45),
      Math.min(a.bounds.min[2], b.bounds.min[2]),
    ],
    max: [
      Math.max(a.bounds.max[0], b.bounds.max[0]),
      Math.max(a.bounds.max[1], b.bounds.max[1]),
      Math.max(a.bounds.max[2], b.bounds.max[2]),
    ],
  };
  return { bounds, position, axis: [dx / distance, 0, dz / distance] as Vec3, distance };
}

export type StageDialogueShot = "speakerA" | "dialogue" | "speakerB";
export type StageActorShot = StageDialogueShot | StagePortraitShot | "hands" | "handsA" | "handsB";
export type StageCameraComposition = StageCameraMatrixSelection | StageActorShot | "reset";

/** 대화축을 넘지 않고 인물 가슴 위를 담는다. 상대가 있는 화면 쪽에 시선 여백을 남긴다. */
function speakerFrame(subject: Measurement, frame: NonNullable<ReturnType<typeof dialogueFrame>>, sign: 1 | -1) {
  const { position: normal, axis, distance } = frame;
  const { height, base } = subject;
  const head = subject.anchors?.head;
  if (distance < 0.24 * height) return null;
  const x = normal[0] * 0.8 + sign * axis[0] * 0.6;
  const z = normal[2] * 0.8 + sign * axis[2] * 0.6;
  const side = sign * Math.sign(axis[0] * z - axis[2] * x);
  const cx = (head?.[0] ?? base[0]) + side * z * height * 0.055;
  const cz = (head?.[2] ?? base[2]) - side * x * height * 0.055;
  const top = head ? Math.min(subject.bounds.max[1], head[1] + 0.16 * height) : subject.bounds.max[1];
  const half = height * 0.132;
  const bounds: StudioBg3dWorldBounds = {
    min: [cx - half, top - height * 0.405, cz - half],
    max: [cx + half, top + height * 0.018, cz + half],
  };
  return { bounds, position: [x, 0, z] as Vec3, lookingToward: [side * z, 0, -side * x] as Vec3 };
}

/** 정밀 편집에는 카메라 값만 전달한다. 보조 안내는 원고나 구도 이력에 저장하지 않는다. */
export function composeStageCamera(
  h: Host,
  subjects: Subjects,
  composition: StageCameraComposition,
): StudioBg3dCameraSettings | null {
  return resolveStageCameraShot(h, subjects, composition)?.camera ?? null;
}

function shot(camera: StudioBg3dCameraSettings | null, usedFullBodyFallback = false) {
  return camera && { camera, usedFullBodyFallback };
}

/** 한 번 측정한 자세로 화면과 이력에 적용할 카메라와 손 위치 확인 결과를 함께 구한다. */
export function resolveStageCameraShot(h: Host, subjects: Subjects, composition: StageCameraComposition) {
  const defaults = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;
  const camera: StudioBg3dCameraSettings = {
    ...defaults,
    lensShift: [0, 0],
    twoPointLocked: false,
  };
  if (composition === "reset") return shot(camera);
  const framing = h.viewportApiRef?.current?.readFramingState?.();
  if (h.viewportApiRef && !framing) return null;
  const fit = (view: StudioBg3dCameraSettings, bounds: StudioBg3dWorldBounds, padding: number) =>
    fitStudioBg3dCameraToBounds({
      camera: view,
      bounds,
      viewportAspect: framing?.viewportAspect ?? 1,
      ...(framing?.orthographicFrustumAtZoomOne ? { orthographicFrustumAtZoomOne: framing.orthographicFrustumAtZoomOne } : {}),
      exportAspectRatio: h.sceneBaseDocument?.output?.exportAspectRatio ?? null,
      padding,
      minimumRadius: 0.02,
    });

  if (composition === "headshot" || composition === "waistUp" || composition === "figure" || composition === "hands") {
    const [actor, other] = subjects.pair;
    if (!actor || other) return null;
    const subject = measureSubject(h, actor, composition !== "figure", composition === "hands");
    if (!subject) return null;
    // 기존 투영·시점·렌즈는 유지한다. 배경 소품을 선택한 상태에서도 유일한 인물을 담는다.
    const view = framing?.view;
    if (!view) return null;
    const bounds = composition === "hands" ? faceAndHandsBounds(subject) : portraitBounds(subject, composition);
    const padding = !bounds || composition === "figure" ? 1.12 : 1.055;
    return shot(fitAboveFloor(fit, view, subject, bounds ?? subject.bounds, padding), !bounds);
  }

  if (typeof composition === "string") {
    const [first, second] = subjects.pair;
    if (!first || !second) return null;
    const firstSpeaks = composition === "speakerA" || composition === "handsA";
    const a = measureSubject(h, first, firstSpeaks, composition === "handsA");
    const b = measureSubject(h, second, composition === "speakerB" || composition === "handsB", composition === "handsB");
    if (!a || !b) return null;
    const frame = dialogueFrame(a, b, framing?.view.position ?? h.sceneBaseDocument?.camera?.position ?? defaults.position);
    if (!frame) return null;
    if (composition === "dialogue") {
      return shot(fit({ ...camera, position: frame.position, target: [0, 0, 0], fovDegrees: 40 }, frame.bounds, 1.12));
    }
    const subject = firstSpeaks ? a : b;
    const speaker = speakerFrame(subject, frame, firstSpeaks ? 1 : -1);
    if (!speaker) return null;
    const bounds = composition === "handsA" || composition === "handsB"
      ? faceAndHandsBounds(subject, speaker.lookingToward) : speaker.bounds;
    return shot(fit({ ...camera, position: speaker.position, target: [0, 0, 0], fovDegrees: 30 },
      bounds ?? subject.bounds, bounds ? 1.06 : 1.12), !bounds);
  }

  const subject = subjects.selected && measureSubject(h, subjects.selected);
  if (subjects.selected && !subject) return null;
  const transform = computeStageCameraMatrixTransform({
    ...composition,
    subjectCenter: subject?.base,
    subjectHeightMeters: subject?.height,
    subjectYawRadians: subject?.yaw,
  });
  const view = { ...camera, ...transform };
  if (!subject || (composition.shotId !== "full" && composition.shotId !== "long")) return shot(view);
  const padding = composition.shotId === "long" ? 1.65 : 1.12;
  return shot(fitAboveFloor(fit, view, subject, subject.bounds, padding));
}

function fitAboveFloor(
  fit: (view: StudioBg3dCameraSettings, bounds: StudioBg3dWorldBounds, padding: number) => StudioBg3dCameraSettings | null,
  view: StudioBg3dCameraSettings,
  subject: Measurement,
  bounds: StudioBg3dWorldBounds,
  padding: number,
) {
  const fitted = fit(view, bounds, padding);
  const floor = subject.base[1] + subject.height * 0.03;
  if (!fitted || fitted.position[1] >= floor) return fitted;
  // 세로 컷 폭에 맞추느라 뒤로 물러날 때 바닥 아래로 내려가지 않는 최대 앙각을 찾는다.
  const [x, y, z] = view.position;
  let low = 0;
  let high = 1;
  let safe = fit({ ...view, position: [x, view.target[1], z] }, bounds, padding);
  for (let step = 0; step < 7; step++) {
    const tilt = (low + high) / 2;
    const position: Vec3 = [x, view.target[1] + (y - view.target[1]) * tilt, z];
    const candidate = fit({ ...view, position }, bounds, padding);
    if (candidate && candidate.position[1] >= floor) {
      safe = candidate;
      low = tilt;
    } else high = tilt;
  }
  return safe;
}
