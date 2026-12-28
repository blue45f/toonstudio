import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { StageActorFraming } from "./StudioStageDialogueShots";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import { resolveStageCameraSubjects, stageFramingAspectRatio, stageSubjectObject } from "./studio-bg3d-camera-composition";
import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import { sameStudioBg3dNavigationView, STUDIO_BG3D_CAMERA_HISTORY_CAPACITY } from "./studio-bg3d-camera-navigation-history";
import { readStudioBg3dSelectionBounds } from "./studio-bg3d-camera-selection";
import { studioBg3dCameraFromPreset } from "./studio-bg3d-preset-camera";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { readStudioStageFramingBatchBounds } from "./studio-stage-instanced-framing";

type Host = StudioBg3dSceneAssistantHost;
type Result = "waiting" | "applied" | "unavailable";

/** 실행 취소로 돌아온 시점의 촬영 정보만 찾는다. 삽입 비율은 다시 맞추기 전에도 바뀔 수 있다. */
export function useStageCameraChoice(h: Host, scope: string) {
  const [memory, setMemory] = useState<{ scope: string; choices: string | StageActorFraming[] }>({ scope, choices: "threeQuarter" });
  const setCameraChoice = useCallback((choice: string | StageActorFraming) => {
    if (typeof choice === "string") return setMemory({ scope, choices: choice });
    setMemory(previous => {
      const { choices } = previous;
      const recent = choice.portrait && previous.scope === scope && typeof choices !== "string"
        && choices[0]?.portrait && choices[0].actorKeys[0] === choice.actorKeys[0]
        ? choices.slice(0, STUDIO_BG3D_CAMERA_HISTORY_CAPACITY - 1) : [];
      return { scope, choices: [choice, ...recent] };
    });
  }, [scope]);
  const choices = memory.scope === scope ? memory.choices : "";
  const readFraming = useCallback(() => {
    if (typeof choices === "string") return;
    if (!choices[0]?.portrait) return choices[0];
    const viewport = h.viewportApiRef?.current;
    const view = viewport?.readView?.() ?? viewport?.readFramingState?.()?.view ?? h.sceneBaseDocument?.camera;
    return view && choices.find(item => item.portrait && sameStudioBg3dNavigationView(view, item.portrait.view, 1e-4));
  }, [choices, h]);
  return { readFraming, setCameraChoice, preset: typeof choices === "string" ? choices : "" };
}

function subjects(h: Host) {
  const visible = (item: StudioStageModel) =>
    item.visible !== false && (h.effectivelyVisibleLayerIds?.has(item.id) ?? true);
  const models = h.customModels?.filter(visible) ?? [];
  const roots = [...(h.primitives?.filter(visible) ?? []), ...models];
  const linked = resolveStageCameraSubjects(h, []).actors;
  return { roots, linked, models };
}

// 선택은 촬영 대상과 별개다. 잠긴 물체는 담고 숨긴 레이어와 선택용 도형은 제외한다.
export function stageSceneViewKey(h: Host) {
  const { roots, linked } = subjects(h);
  const describe = (item: StudioStageModel) =>
    [item.id, item.modelId, item.position, item.rotation, item.scale];
  return JSON.stringify([
    roots.map(describe), linked.map(actor => [actor.key, actor.linked?.placementHash]),
    h.viewportApiRef?.current?.readFramingState()?.view ?? h.sceneBaseDocument?.camera,
    stageFramingAspectRatio(h),
  ]);
}

export function fitVisibleStage(h: Host, preset?: string): Result {
  if (!h.updateCameraLens || !h.open || h.cameraFrameLocked || h.frozenCut || h.isTransforming || h.placementActive || h.placementSession?.phase === "preview"
    || h.isRestoringScene || h.isCapturing || h.isBatchRenderingShots || h.physicsInteractionLocked
    || h.immersiveSceneActive || h.readinessState?.phase === "error") return "unavailable";
  const { roots, linked, models } = subjects(h);
  if (!roots.length && !linked.length) return "unavailable";
  if (roots.some(({ id }) => h.failedCloneIds?.has(id)) || linked.some(actor => actor.status === "unavailable")) {
    return "unavailable";
  }
  const framing = h.viewportApiRef?.current?.readFramingState();
  if (!framing || models.some(model => h.readyCloneIds && !h.readyCloneIds.has(model.id))) return "waiting";
  const visibleBounds = [
    ...roots.map(item => {
      const object = h.primitiveObjectsRef?.current.get(item.id);
      if (object) return readStudioBg3dObjectWorldBounds(object, { visibleOnly: true });
      // Selected models are transitioning back to individual render roots; wait for them.
      return h.selectedIds?.has(item.id) ? null : readStudioStageFramingBatchBounds(h.primitiveObjectsRef, item);
    }),
    ...linked.map(actor => readStudioBg3dObjectWorldBounds(stageSubjectObject(h, actor), { visibleOnly: true })),
  ];
  const bounds = readStudioBg3dSelectionBounds(visibleBounds, value => value);
  if (!bounds) return "waiting";
  const camera = preset ? studioBg3dCameraFromPreset(framing.view, preset) : framing.view;
  if (!camera) return "unavailable";
  const view = fitStudioBg3dCameraToBounds({
    bounds, camera, viewportAspect: framing.viewportAspect,
    exportAspectRatio: stageFramingAspectRatio(h),
    ...(framing.orthographicFrustumAtZoomOne ? { orthographicFrustumAtZoomOne: framing.orthographicFrustumAtZoomOne } : {}),
  });
  if (!view) return "unavailable";
  return h.updateCameraLens(current => ({ ...current, ...view })) === false ? "unavailable" : "applied";
}

/** 비동기 배치 직후에는 다음 렌더를 기다린다. 그 사이의 새 조작은 항상 이전 요청보다 우선한다. */
export function useStudioStageFraming(h: Host, blocked: boolean, onApplied: (preset: string) => void) {
  const [request, setRequest] = useState<{ preset?: string; key?: string } | null>(null);
  const [status, setStatus] = useState<"idle" | "waiting" | "unavailable">("idle");
  const live = useRef({ h, blocked, onApplied });
  useLayoutEffect(() => { live.current = { h, blocked, onApplied }; });
  const open = h.open;
  useLayoutEffect(() => {
    if (!open) {
      setRequest(null);
      setStatus("idle");
      return;
    }
    if (!request) return;
    let frame = 0;
    let timer = 0;
    let done = false;
    let key = request.key;
    const started = performance.now();
    const stop = () => {
      done = true;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", cancel, true);
      window.removeEventListener("wheel", cancel, true);
      window.removeEventListener("keydown", cancel, true);
    };
    const cancel = () => {
      stop();
      setRequest(null);
      setStatus("idle");
    };
    const run = () => {
      if (done) return;
      const current = live.current;
      const next = stageSceneViewKey(current.h);
      if (!current.h.open || current.blocked || (key !== undefined && key !== next)) {
        cancel();
        return;
      }
      key = next;
      const outcome = fitVisibleStage(current.h, request.preset);
      if (outcome === "waiting" && performance.now() - started < 8000) {
        setStatus("waiting");
        timer = window.setTimeout(() => { frame = window.requestAnimationFrame(run); }, 100);
        return;
      }
      stop();
      setRequest(null);
      setStatus(outcome === "applied" ? "idle" : "unavailable");
      if (outcome === "applied") current.onApplied(request.preset ?? "");
    };
    window.addEventListener("pointerdown", cancel, true);
    window.addEventListener("wheel", cancel, { capture: true, passive: true });
    window.addEventListener("keydown", cancel, true);
    frame = window.requestAnimationFrame(run);
    return stop;
  }, [request, open]);

  return {
    status,
    frameScene: (preset?: string) => setRequest(preset ? { preset } : {}),
    chooseAngle: (preset?: string) => {
      if (!blocked) setRequest({ preset, key: stageSceneViewKey(h) });
    },
  };
}
