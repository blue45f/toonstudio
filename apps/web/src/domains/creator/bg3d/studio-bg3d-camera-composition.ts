import { Vector3, type Object3D } from "three";

import { resolveStudioBg3dCameraUpVector } from "./studio-bg3d-camera-orientation";

import {
  readStudioBg3dObjectWorldBounds,
  type StudioBg3dWorldBounds,
} from "./studio-bg3d-camera-application";
import { readStudioBg3dSelectionBounds } from "./studio-bg3d-camera-selection";
import { fitStudioBg3dCameraToBounds, type FitStudioBg3dCameraToBoundsInput } from "./studio-bg3d-camera-framing";
import { stagePortraitVisibility } from "./studio-bg3d-portrait-visibility";
import { measureHeldPortrait } from "./studio-bg3d-held-portrait";
import { createDialogueVisibilityCheck } from "./studio-bg3d-dialogue-visibility";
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
import type { resolveStageCameraSubjects, resolveStageCast, StageDialogueActor as Subject } from "./studio-stage-dialogue-pair";

export { resolveStageCameraSubjects, resolveStageCast } from "./studio-stage-dialogue-pair";

export type StageCameraHost = Pick<StudioUnifiedStageHostLike,
  | "modelLibrary" | "readyCloneIds" | "failedCloneIds" | "attachmentByStorageModelIdRef"
  | "customModels" | "sharedCharacters" | "sharedCharacterStatuses" | "genericModelClassifications" | "effectivelyVisibleLayerIds"
  | "effectiveSelectedSharedCharacterElementId" | "effectiveSelectedSharedCharacter" | "selectedIds"
  | "selectedCustomModel" | "selectedPrimitive" | "captureRef" | "primitiveObjectsRef"
  | "viewportApiRef" | "sceneBaseDocument" | "updateCameraLens"
> & { readonly cutCopy?: import("../workspace/shared-3d-insert-contract").StudioBg3dCutCopy | null };
type Host = StageCameraHost;
type SubjectObjects = Pick<Host, "captureRef" | "primitiveObjectsRef">;
type LinkedActor = NonNullable<Subject["linked"]>;
type Vec3 = StudioBg3dWorldBounds["min"];
type Subjects = ReturnType<typeof resolveStageCameraSubjects>;

/** 선택용 상자는 VRM의 형제 요소다. 등록된 원고와 일치하는 모델 루트만 측정한다. */
function linkedObject(h: SubjectObjects, source: LinkedActor): Object3D | undefined {
  let found: Object3D | undefined;
  h.captureRef?.current?.camera?.parent?.traverseVisible((object) => {
    if (found || object.userData.studioShared3dCharacterElementId !== source.elementId) return;
    const current = studioSixPassActorForObject(object);
    if (current?.elementId === source.elementId && current.sourceHash === source.sourceHash
      && current.placementHash === source.placementHash) found = object;
  });
  return found;
}

export function stageSubjectObject(h: SubjectObjects, subject: Subject) {
  if (subject.status !== "ready") return undefined;
  return subject.linked
    ? linkedObject(h, subject.linked)
    : subject.model && h.primitiveObjectsRef?.current.get(subject.model.id);
}

export function measureSubject(h: Host, subject: Subject, withHead = false, withHands = false, withEyes = false) {
  const object = stageSubjectObject(h, subject);
  if (!object) return null;
  const bounds = readStudioBg3dObjectWorldBounds(object, { visibleOnly: true });
  if (!bounds || bounds.max[1] <= bounds.min[1]) return null;
  const { min, max } = bounds;
  const matrix = object.matrixWorld.elements;
  return {
    root: object,
    bounds,
    anchors: withHead ? readStagePortraitAnchors(object, bounds, withHands, withEyes) : undefined,
    base: [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2] as const,
    height: max[1] - min[1],
    yaw: subject.linked ? subject.yaw : Math.atan2(matrix[8], matrix[10]),
  };
}

type Measurement = NonNullable<ReturnType<typeof measureSubject>>;

/** 원근 화면에서는 카메라에서 먼 인물일수록 화면 가운데에 더 가깝게 보인다. */
export function stageActorsReversed(a: Vec3, b: Vec3, view?: Partial<StudioBg3dCameraSettings>) {
  if (!view?.position || !view.target) return b[0] < a[0];
  const camera = new Vector3().fromArray(view.position);
  const forward = new Vector3().fromArray(view.target).sub(camera);
  const right = new Vector3().crossVectors(forward, new Vector3().fromArray(resolveStudioBg3dCameraUpVector({
    position: view.position, target: view.target, up: view.up,
  })));
  const leftPoint = new Vector3().fromArray(a).sub(camera);
  const rightPoint = new Vector3().fromArray(b).sub(camera);
  const ax = right.dot(leftPoint), bx = right.dot(rightPoint);
  const az = forward.dot(leftPoint), bz = forward.dot(rightPoint);
  // 렌즈 이동과 배율은 두 사람에게 공통이다. 카메라 뒤쪽이나 직교 투영에서는 깊이로 나누지 않는다.
  return view.projection !== "orthographic" && az > 0 && bz > 0 ? bx * az < ax * bz : bx < ax;
}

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
  return { bounds, position, firstOnLeft: side > 0, axis: [dx / distance, 0, dz / distance] as Vec3, distance };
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

function initialCamera() {
  const defaults = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;
  const camera: StudioBg3dCameraSettings = {
    ...defaults,
    lensShift: [0, 0],
    twoPointLocked: false,
  };
  return camera;
}

/** 촬영 안전 프레임을 기준으로 담는다. 명시적인 화면 맞춤(null)도 원본보다 우선한다. */
export function stageFramingAspectRatio(
  h: Pick<Host, "sceneBaseDocument" | "cutCopy">,
  sceneAspect: number | null = h.sceneBaseDocument?.output?.exportAspectRatio ?? null,
) {
  return h.cutCopy?.previewAspectRatio === undefined ? sceneAspect : h.cutCopy.previewAspectRatio;
}

export function readStageCameraComposition(h: Host, subjectAnchor?: FitStudioBg3dCameraToBoundsInput["subjectAnchor"]) {
  const framing = h.viewportApiRef?.current?.readFramingState?.();
  if (h.viewportApiRef && !framing) return null;
  const fit = (view: StudioBg3dCameraSettings, bounds: StudioBg3dWorldBounds, padding: number) =>
    fitStudioBg3dCameraToBounds({
      camera: view,
      bounds,
      viewportAspect: framing?.viewportAspect ?? 1,
      ...(framing?.orthographicFrustumAtZoomOne ? { orthographicFrustumAtZoomOne: framing.orthographicFrustumAtZoomOne } : {}),
      exportAspectRatio: stageFramingAspectRatio(h),
      subjectAnchor,
      padding,
      minimumRadius: 0.02,
    });
  return { framing, fit, camera: initialCamera() };
}

interface StageFrameShot {
  readonly portraitVisibility?: ReturnType<typeof stagePortraitVisibility>["status"];
  readonly camera: StudioBg3dCameraSettings;
  readonly usedFullBodyFallback: boolean;
  readonly visibility?: ReturnType<ReturnType<typeof createDialogueVisibilityCheck>>["visibility"];
}

export interface StagePortraitReview {
  readonly status: "blocked" | "overlap" | "adjusted";
  readonly view: StudioBg3dCameraSettings;
  readonly location?: string;
}

/** 확인한 구도만 안내한다. 렌더 중에는 광선 검사를 반복하지 않는다. */
export function readPortraitReview(shot: StageFrameShot, readAlignment?: () => { readonly key: string } | undefined): StagePortraitReview | undefined {
  const status = shot.portraitVisibility;
  if (!status || status === "clear" || status === "unknown") return;
  return { status, view: shot.camera, location: readAlignment?.()?.key };
}

function dialogueComposer(
  h: Host, subjects: Subjects, setup: NonNullable<ReturnType<typeof readStageCameraComposition>>,
  mode: StageDialogueShot | "handsA" | "handsB" | "sequence",
) {
  const { framing, fit, camera } = setup;
  const [first, second] = subjects.pair;
  if (!first || !second) return null;
  const sequence = mode === "sequence";
  const a = measureSubject(h, first, mode === "speakerA" || mode === "handsA" || sequence, mode === "handsA", sequence);
  const b = measureSubject(h, second, mode === "speakerB" || mode === "handsB" || sequence, mode === "handsB", sequence);
  if (!a || !b) return null;
  const frame = dialogueFrame(a, b, framing?.view.position ?? h.sceneBaseDocument?.camera?.position ?? camera.position);
  if (!frame) return null;
  const inspect = sequence ? createDialogueVisibilityCheck(h, subjects.actors, [a, b], frame.position) : null;
  const frameShot = (view: StudioBg3dCameraSettings, bounds: StudioBg3dWorldBounds, padding: number,
    faces: readonly Measurement[], usedFullBodyFallback = false): StageFrameShot | null => {
    const original = fit(view, bounds, padding);
    if (!original) return null;
    if (!inspect) return { camera: original, usedFullBodyFallback };
    const checked = inspect(original, faces, position => fit({ ...view, position }, bounds, padding));
    return { ...checked, usedFullBodyFallback };
  };
  const compose = (composition: StageDialogueShot | "handsA" | "handsB") => {
    const firstSpeaks = composition === "speakerA" || composition === "handsA";
    if (composition === "dialogue") {
      return frameShot({ ...camera, position: frame.position, target: [0, 0, 0], fovDegrees: 40 }, frame.bounds, 1.12, [a, b]);
    }
    const subject = firstSpeaks ? a : b;
    const speaker = speakerFrame(subject, frame, firstSpeaks ? 1 : -1);
    if (!speaker) return null;
    const hands = composition === "handsA" || composition === "handsB";
    const bounds = hands ? faceAndHandsBounds(subject, speaker.lookingToward) : speaker.bounds;
    const held = hands && bounds ? measureHeldPortrait(h, firstSpeaks ? first : second, subject, bounds) : undefined;
    return frameShot({ ...camera, position: speaker.position, target: [0, 0, 0], fovDegrees: 30 },
      held?.bounds ?? bounds ?? subject.bounds, bounds ? 1.06 : 1.12, [subject], !bounds);
  };
  return { compose, firstOnLeft: frame.firstOnLeft };
}

/** 같은 시점에서 두 사람을 한 번씩만 측정한다. 실제 카메라와 선택은 건드리지 않는다. */
export function resolveStageDialogueSequence(h: Host, subjects: Subjects) {
  const setup = readStageCameraComposition(h);
  const [first, second] = subjects.slots;
  const result = setup && dialogueComposer(h, subjects, setup, "sequence");
  if (!result || !first || !second) return null;
  const { compose, firstOnLeft } = result;
  const both = compose("dialogue"), a = compose("speakerA"), b = compose("speakerB");
  if (!both || !a || !b) return null;
  // 실제 화면 좌우는 측정한 대화축에서, 컷 순서는 사용자가 고른 순서에서 가져온다.
  const aFirst = subjects.pair[0].key === first.key;
  const ordered = [both, aFirst ? a : b, aFirst ? b : a] as const;
  return {
    cameras: [ordered[0].camera, ordered[1].camera, ordered[2].camera],
    visibility: ordered.map(entry => entry.visibility ?? "unknown"),
    actorKeys: [first.key, second.key],
    firstOnLeft: aFirst === firstOnLeft,
  } as const;
}

/** 한 번 측정한 자세로 화면과 이력에 적용할 카메라와 손 위치 확인 결과를 함께 구한다. */
export function resolveStageCameraShot(
  h: Host, subjects: Subjects, composition: StageCameraComposition,
  subjectAnchor?: FitStudioBg3dCameraToBoundsInput["subjectAnchor"],
): StageFrameShot | null {
  if (composition === "reset") return shot(initialCamera());
  const setup = readStageCameraComposition(h, subjects.pair.length === 1 ? subjectAnchor : undefined);
  if (!setup) return null;
  const { framing, fit, camera } = setup;
  if (composition === "headshot" || composition === "waistUp" || composition === "figure" || composition === "hands") {
    const [actor, other] = subjects.pair;
    if (!actor || other) return null;
    const subject = measureSubject(h, actor, true, composition === "hands", true);
    if (!subject) return null;
    // 먼저 현재 시점으로 담은 뒤 가릴 때만 회전한다. 투영·렌즈와 인물 위치는 유지한다.
    const view = framing?.view;
    if (!view) return null;
    const bounds = composition === "hands" ? faceAndHandsBounds(subject) : portraitBounds(subject, composition);
    const held = composition === "hands" && bounds ? measureHeldPortrait(h, actor, subject, bounds) : undefined;
    const padding = !bounds || composition === "figure" ? 1.12 : 1.055;
    const frame = (camera: StudioBg3dCameraSettings) => fitAboveFloor(fit, camera, subject, held?.bounds ?? bounds ?? subject.bounds, padding);
    const fitted = frame(view);
    if (!fitted) return null;
    const visible = stagePortraitVisibility(h, actor, subject, fitted, degrees => {
      const angle = degrees * Math.PI / 180;
      const [tx, , tz] = fitted.target;
      const dx = fitted.position[0] - tx, dz = fitted.position[2] - tz;
      return frame({ ...fitted, position: [
        tx + dx * Math.cos(angle) + dz * Math.sin(angle), fitted.position[1],
        tz + dz * Math.cos(angle) - dx * Math.sin(angle),
      ] });
    }, composition, held);
    return { camera: visible.camera, usedFullBodyFallback: !bounds, portraitVisibility: visible.status };
  }

  if (typeof composition === "string") {
    return dialogueComposer(h, subjects, setup, composition)?.compose(composition) ?? null;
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

/** 배경이나 대화 상대 선택과 관계없이 현재 방향으로 출연진을 담는다. 가림 확인에도 같은 측정값을 쓴다. */
export function fitStageCast(h: Host, actors: readonly Subject[], anchor?: FitStudioBg3dCameraToBoundsInput["subjectAnchor"]) {
  const setup = readStageCameraComposition(h, actors.length === 1 ? anchor : undefined);
  if (!setup?.framing || !actors.length || actors.some(actor => actor.status !== "ready")) return null;
  const faces = actors.map(actor => measureSubject(h, actor, true, false, true));
  const bounds = readStudioBg3dSelectionBounds(faces, face => face?.bounds ?? null);
  if (!bounds) return null;
  const subject = { base: bounds.min, height: bounds.max[1] - bounds.min[1] };
  const view = fitAboveFloor(setup.fit, setup.framing.view, subject, bounds, actors.length === 1 ? 1.12 : 1.125);
  if (!view) return null;
  // 한 인물의 기존 장소 재배치 안내는 유지하되 전신 맞춤은 다른 카메라 방향을 탐색하지 않는다.
  const portraitVisibility = actors.length === 1 && faces[0]
    ? stagePortraitVisibility(h, actors[0], faces[0], view, () => null, "figure").status : undefined;
  return { frame: { ...setup.framing, view }, faces, portraitVisibility };
}

function fitAboveFloor(
  fit: (view: StudioBg3dCameraSettings, bounds: StudioBg3dWorldBounds, padding: number) => StudioBg3dCameraSettings | null,
  view: StudioBg3dCameraSettings,
  subject: Pick<Measurement, "base" | "height">,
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

/** 추천과 직접 선택이 같은 촬영 정보·대사 여백·가림 검사를 사용한다. */
export function applyStageActorFraming(
  h: StageCameraHost & { readonly readLocationAlignment?: Parameters<typeof readPortraitReview>[1] },
  subjects: ReturnType<typeof resolveStageCast>,
  choice: StageActorShot,
  anchor?: FitStudioBg3dCameraToBoundsInput["subjectAnchor"],
) {
  const shot = resolveStageCameraShot(h, subjects, choice, anchor);
  if (!shot) return { status: "unavailable" } as const;
  if (!h.updateCameraLens || h.updateCameraLens(current => ({ ...current, ...shot.camera })) === false) {
    return { status: "rejected" } as const;
  }
  const framing = {
    view: shot.camera, anchor,
    choice, actorKeys: subjects.pair.map(actor => actor.key), review: readPortraitReview(shot, h.readLocationAlignment),
    aspectRatio: stageFramingAspectRatio(h),
  };
  return { status: "applied", framing, usedFullBodyFallback: shot.usedFullBodyFallback } as const;
}
