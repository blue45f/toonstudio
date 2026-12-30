import { Box3, OrthographicCamera, PerspectiveCamera, Vector3, type Object3D } from "three";

import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { applyStudioBg3dViewToThreeCamera, type StudioBg3dViewportFramingState } from "./studio-bg3d-camera-application";
import { measureSubject, type fitStageCast } from "./studio-bg3d-camera-composition";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { createStageFaceProbe } from "./studio-bg3d-dialogue-visibility";
import type { StageDialogueActor } from "./studio-stage-dialogue-pair";
import { readStageInstanceBounds } from "./studio-stage-instanced-framing";

type Host = StudioBg3dSceneAssistantHost;
type Frame = StudioBg3dViewportFramingState;
type Face = NonNullable<ReturnType<typeof measureSubject>>;
type Issue = "blocked" | "cropped" | "trimmed" | "unknown";
export interface StageCastFaceReview {
  readonly issues: readonly { readonly index: number; readonly issue: Issue }[];
  readonly current: (host: Host, actors: readonly StageDialogueActor[], cutRatio: number | null) => boolean;
}

/** 카메라 사본에 실제 렌즈와 수직 보정을 적용한다. 장면의 카메라와 실행 취소 이력은 건드리지 않는다. */
function faceFrame(frame: Frame, aspect: number | null, cutRatio: number | null) {
  const { view, viewportAspect, orthographicFrustumAtZoomOne: ortho } = frame;
  const capture = resolveStudioBg3dCaptureFrame({ viewportWidth: viewportAspect, viewportHeight: 1, aspectRatio: aspect });
  if (!capture || (cutRatio !== null && (!Number.isFinite(cutRatio) || cutRatio <= 0))) return null;
  const camera = view.projection !== "orthographic" ? new PerspectiveCamera(view.fovDegrees, viewportAspect)
    : ortho && ortho.width > 0 && ortho.height > 0
      ? new OrthographicCamera(-ortho.width / 2, ortho.width / 2, ortho.height / 2, -ortho.height / 2)
      : view.orthographicHeight ? new OrthographicCamera() : null;
  if (!camera || !applyStudioBg3dViewToThreeCamera(camera, null, view, { width: viewportAspect, height: 1 })) return null;

  // 원고의 빈 컷을 채우면 점선 안쪽도 한 번 더 잘릴 수 있다.
  const width = 1 / capture.scaleX, height = 1 / capture.scaleY;
  const fill = (cutRatio ?? capture.aspectRatio) / capture.aspectRatio;
  const finalWidth = width * Math.min(1, fill), finalHeight = height * Math.min(1, 1 / fill);
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  return (face: Face): Issue | null => {
    const focus = face.anchors?.eyes ?? face.anchors?.head;
    if (!focus) return "unknown";
    // 눈 중심만 남고 볼이나 이마가 잘리는 경우도 알린다. 머리카락 경계는 체형마다 달라 추정치로만 쓴다.
    const center = new Vector3(...focus);
    const point = new Vector3();
    let trimmed = false;
    for (const [axis, scale] of [[right, 0], [right, -0.04], [right, 0.04], [up, 0.055], [up, -0.05]] as const) {
      point.copy(center).addScaledVector(axis, scale * face.height).project(camera);
      if (!Number.isFinite(point.lengthSq())) return "unknown";
      const x = Math.abs(point.x), y = Math.abs(point.y);
      if (Math.abs(point.z) >= 1 || x >= width || y >= height) return "cropped";
      if (x >= finalWidth || y >= finalHeight) trimmed = true;
    }
    return trimmed ? "trimmed" : null;
  };
}

function faceProbe(h: Host, actors: readonly StageDialogueActor[], faces: readonly Face[], frame: Frame) {
  const objects = h.primitiveObjectsRef?.current;
  if (!objects || h.sceneBaseDocument?.output?.objectScope || h.outputScope?.settings) return null;
  const exclude = new Set<Object3D>();
  const sight = new Box3().expandByPoint(new Vector3(...frame.view.position));
  for (const face of faces) sight.union(new Box3(new Vector3(...face.bounds.min), new Vector3(...face.bounds.max)));
  let expanded: Map<string, Object3D> | undefined;
  for (const model of [...(h.customModels ?? []), ...(h.primitives ?? [])]) {
    const object = objects.get(model.id);
    if (model.visible === false || h.effectivelyVisibleLayerIds?.has(model.id) === false) {
      if (object) exclude.add(object);
      continue;
    }
    if (object) continue;
    // 반복 소품은 시선이 지나는 범위에 있는 것만 임시 표면으로 읽는다.
    const instance = readStageInstanceBounds(h.primitiveObjectsRef, model);
    if (!instance) return null;
    if (frame.view.projection !== "orthographic" && !sight.intersectsBox(instance.bounds)) continue;
    const surface = instance.contactSurface();
    if (!surface.children.length) return null;
    expanded ??= new Map(objects);
    expanded.set(model.id, surface);
  }
  const source = expanded ? { captureRef: h.captureRef, sceneBaseDocument: h.sceneBaseDocument, primitiveObjectsRef: { current: expanded } } : h;
  return createStageFaceProbe(source, actors, faces, exclude);
}

/** 일회성 결과만 표시한다. 렌더마다 메시를 다시 읽거나 원고에 검사 결과를 저장하지 않는다. */
function reviewScope(h: Host, actors: readonly StageDialogueActor[], frame: Frame, cutRatio: number | null): StageCastFaceReview["current"] {
  const aspect = h.ltExportAspectRatio;
  const scope = h.sharedStageSessionScopeKey, work = h.cutWorkId, panel = h.cutCopy?.frameId;
  const models = h.customModels, primitives = h.primitives, settings = h.outputScope?.settings;
  const cast = actors.map(actor => [actor.key, actor.label, actor.status, actor.linked?.placementHash] as const);
  return (live, current, ratio) => {
    if (scope !== live.sharedStageSessionScopeKey || work !== live.cutWorkId || panel !== live.cutCopy?.frameId
      || live.isTransforming || ratio !== cutRatio || aspect !== live.ltExportAspectRatio || models !== live.customModels
      || primitives !== live.primitives || settings !== live.outputScope?.settings || current.length !== cast.length
      || cast.some(([key, label, status, place], i) => key !== current[i].key || label !== current[i].label
        || status !== current[i].status || place !== current[i].linked?.placementHash)) return false;
    const now = live.viewportApiRef?.current?.readFramingState?.();
    return Boolean(now && Math.abs(now.viewportAspect - frame.viewportAspect) < 1e-5
      && now.orthographicFrustumAtZoomOne?.height === frame.orthographicFrustumAtZoomOne?.height
      && sameStudioBg3dNavigationView(now.view, frame.view, 1e-4));
  };
}

export function reviewStageCastFaces(
  h: Host, actors: readonly StageDialogueActor[], cutRatio: number | null, fit?: NonNullable<ReturnType<typeof fitStageCast>>,
): StageCastFaceReview | null {
  try {
    const frame = fit?.frame ?? h.viewportApiRef?.current?.readFramingState?.();
    if (!frame || !actors.length) return null;
    const crop = faceFrame(frame, h.ltExportAspectRatio ?? null, cutRatio);
    if (!crop) return null;
    const faces = fit?.faces ?? actors.map(actor => measureSubject(h, actor, true, false, true));
    const measured = faces.filter((face): face is Face => Boolean(face));
    const portraitClear = fit?.portraitVisibility === "clear" && !h.sceneBaseDocument?.output?.objectScope && !h.outputScope?.settings;
    const probe = portraitClear ? null : faceProbe(h, actors, measured, frame);
    const issues: { index: number; issue: Issue }[] = [];
    for (const [index, actor] of actors.entries()) {
      const face = faces[index];
      const result = !face || actor.previewOnly || !face.root.visible ? "unknown"
        : crop(face) ?? (portraitClear ? "clear" : probe?.(frame.view, [face]) ?? "unknown");
      if (result !== "clear") issues.push({ index, issue: result });
    }
    return { issues, current: reviewScope(h, actors, frame, cutRatio) };
  } catch {
    // 배역 교체 중 사라진 뼈·메시를 정상 판정으로 처리하지 않는다.
    return null;
  }
}
