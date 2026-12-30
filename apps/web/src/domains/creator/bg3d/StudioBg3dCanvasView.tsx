"use no memo";
// 가변 R3F 상태·ref 를 프레임 콜백에서 직접 만지는 렌더 루프 컴포넌트라 React Compiler 대상에서 뺀다.

import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { useContext, useEffect, useEffectEvent, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Scene, type Camera } from "three";

import { isStudioBg3dViewportControlTarget } from "./studio-bg3d-camera-application";
import { canCopyStudioBg3dFrame } from "./studio-bg3d-frame-backpressure";
import { pickStudioBg3dEntityInSharedScene } from "./studio-bg3d-quad-view-pick";
import { deferBusyStageDisplay } from "../scene-3d/studio-3d-software-frame-queue";

import {
  canCopyStudioBg3dView,
  clearStudioBg3dView,
  createStudioBg3dElementRectCache,
  drawStudioBg3dView,
  placeStudioBg3dViewOnRenderer,
  syncStudioBg3dViewCamera,
} from "./studio-bg3d-view-track-render";

import { deferStudioBg3dDisplay, isStudioBg3dWebGLDisplay, StudioBg3dInsertDisplayContext } from "./studio-bg3d-insert-display";
import { prepareStudioBg3dViewShadowMap } from "./studio-bg3d-shadow-dirty";
import { clearStudioBg3dViewFrame } from "./studio-bg3d-view-frame-clear";
import type { RootState } from "@react-three/fiber";
import type { ReactNode, RefObject } from "react";

import type { StudioBg3dViewPlacement, StudioBg3dViewRect } from "./studio-bg3d-view-track-geometry";
import type { StudioBg3dElementRectCache, StudioBg3dViewRenderer } from "./studio-bg3d-view-track-render";
import type { StudioBg3dCameraNavigationController } from "./studio-bg3d-camera-navigation-controller";
import type { StudioStageFrameCopy } from "./useStudioStageFramingPreviews";

/**
 * `@react-three/drei` 10.7.9 의 `View`(web/View.js, MIT License, Copyright (c) 2020 react-spring) 중 캔버스 안에서
 * 쓰는 경로를 옮겨 고친 것이다.
 * 하나의 캔버스에 추적 요소(트랙)마다 장면을 그리는 방식·이벤트 연결·프레임 우선순위는 그대로이고, 다음만 다르다.
 * - 화면 밖 판정과 viewport 좌표를 캔버스 요소의 실제 사각형 기준으로 계산한다(`placeStudioBg3dViewTrack`).
 *   Drei 는 viewport 좌표의 `track.top` 을 캔버스 높이와 비교해, 뷰포트 위에 다른 패널이 있으면(3D 정밀
 *   편집) 멀쩡한 View 를 화면 밖으로 보고 그리기를 멈췄다. 이어지는 `gl.setSize` 가 캔버스를 비워 흰 화면이 됐다.
 * - 화면 밖 여부는 React 상태가 아니라 그 프레임에 계산한 값으로 정한다. Drei 는 상태가 갱신된 뒤에야 따라가 한 프레임
 *   늦었고, 다시 보일 때는 그릴 프레임 없이 자기 칸을 지우기만 했다.
 * - 포털에 넘기는 트랙 크기는 ResizeObserver 로 따라간다(Drei 는 마운트 시점 값이 그대로 남을 수 있다).
 * - 쓰지 않는 `frames`·HTML 터널(`View.Port`) 경로는 옮기지 않았다.
 */
interface StudioBg3dCanvasViewProps {
  readonly track: RefObject<HTMLElement | null>;
  readonly exposeSceneRef?: RefObject<Scene | null>;
  readonly sharedSceneRef?: RefObject<Scene | null>;
  readonly onSharedScenePick?: ((entityId: string | null, isMulti: boolean) => void) | undefined;
  readonly portrait?: import("./studio-bg3d-actor-detail").StageActorDetailPreview["portrait"];
  readonly selectionPreview?: ((camera: Camera) => Camera | null) | undefined;
  readonly stillInkCamera?: Pick<StudioBg3dCameraNavigationController, "getSnapshot" | "isSettledView"> | undefined;
  readonly copyFrame?: StudioStageFrameCopy | undefined;
  readonly visible?: boolean;
  readonly index?: number;
  readonly children?: ReactNode;
}

interface TrackBox {
  readonly width: number;
  readonly height: number;
  readonly top: number;
  readonly left: number;
}

interface ContainerProps extends Pick<StudioBg3dCanvasViewProps, "sharedSceneRef" | "onSharedScenePick" | "stillInkCamera" | "selectionPreview" | "portrait"> {
  readonly visible: boolean;
  readonly copyFrame?: StudioStageFrameCopy | undefined;
  readonly scene: Scene;
  readonly index: number;
  readonly track: RefObject<HTMLElement | null>;
  readonly trackRectCache: StudioBg3dElementRectCache;
  readonly trackBox: TrackBox | null;
  readonly children?: ReactNode;
}

function Container({ visible, scene, sharedSceneRef, onSharedScenePick, index, track, trackRectCache, trackBox, children, copyFrame, stillInkCamera, selectionPreview, portrait }: ContainerProps) {
  const rootState = useThree();
  const insertion = useContext(StudioBg3dInsertDisplayContext);
  const renderedCameraRef = useRef<Camera | null>(null);
  const renderedSceneTrackRef = useRef<HTMLElement | null>(null);
  const presented = useRef<{
    renderer: RootState["gl"]; camera: RootState["camera"]; canvas: HTMLCanvasElement;
    width: number; height: number; placement: StudioBg3dViewPlacement;
  } | null>(null);
  const [canvasRectCache] = useState(() => createStudioBg3dElementRectCache());
  const rect = useRef<StudioBg3dViewRect | null>(null);
  const lastCanvasRect = useRef<StudioBg3dViewRect | null>(null);
  const retries = useRef(0);

  useEffect(() => () => canvasRectCache.dispose(), [canvasRectCache]);
  useLayoutEffect(() => { retries.current = 0; }, [copyFrame]);
  useLayoutEffect(() => { rootState.invalidate(); }, [rootState, stillInkCamera]);

  const requestFrame = useEffectEvent(() => rootState.invalidate());
  useLayoutEffect(() => {
    if (!insertion) return;
    const resume = () => requestFrame();
    insertion.addEventListener("abort", resume);
    return () => insertion.removeEventListener("abort", resume);
  }, [insertion]);
  // 모바일 패널을 펼치면 CSS 트랙과 표시 버퍼가 서로 다른 프레임에 줄어들 수 있다.
  const observeCanvas = Boolean(copyFrame || isStudioBg3dWebGLDisplay(rootState.gl)
    || (rootState.gl as unknown as StudioBg3dViewRenderer).isWebGPURenderer);
  const resetPresentation = useEffectEvent((resized: boolean) => {
    presented.current = null;
    if (resized) {
      trackRectCache.invalidate();
      canvasRectCache.invalidate();
    }
    if (resized || (insertion && !insertion.aborted)) rootState.invalidate();
  });
  useLayoutEffect(() => {
    if (!observeCanvas) return;
    const canvas = rootState.gl.domElement;
    let { width, height } = canvas;
    // 같은 크기를 다시 지정해도 WebGL 화면은 비워진다. 표시와 복사는 실제 크기 변화에만 반응한다.
    const reset = () => resetPresentation(true);
    const sizeChanges = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
      const resized = width !== canvas.width || height !== canvas.height;
      width = canvas.width;
      height = canvas.height;
      resetPresentation(resized);
    });
    sizeChanges?.observe(canvas, { attributes: true, attributeFilter: ["width", "height"] });
    canvas.addEventListener("webglcontextrestored", reset);
    return () => {
      presented.current = null;
      sizeChanges?.disconnect();
      canvas.removeEventListener("webglcontextrestored", reset);
    };
  }, [rootState.gl, observeCanvas]);

  // 직접 깨우는 프레임 수는 요청마다 제한한다. 이후에는 실제 크기·카메라 갱신을 기다린다.
  const retryCopy = (state: RootState) => {
    if (retries.current >= 3) return;
    retries.current += 1;
    trackRectCache.invalidate();
    canvasRectCache.invalidate();
    state.invalidate();
  };
  useFrame((state) => {
    const previous = presented.current;
    presented.current = null;
    const trackElement = track.current;
    if (!trackElement) {
      rect.current = null;
      return;
    }
    const nextTrackRect = trackRectCache.read();
    // 외곽 패널만 움직이면 크기가 같은 캔버스에는 변경 알림이 오지 않는다.
    if (nextTrackRect?.top !== rect.current?.top || nextTrackRect?.left !== rect.current?.left) {
      canvasRectCache.invalidate();
    }
    rect.current = nextTrackRect;
    if (!visible || !nextTrackRect) return;
    const renderer = state.gl as unknown as StudioBg3dViewRenderer;
    // 표시 버퍼와 CSS 크기 중 늦게 도착하는 쪽에서도 마지막 그리기를 요청한다.
    canvasRectCache.observe(renderer.domElement, observeCanvas ? state.invalidate : undefined);
    const nextCanvasRect = canvasRectCache.read();
    if (!nextCanvasRect) return;
    lastCanvasRect.current = nextCanvasRect;
    const placement = placeStudioBg3dViewOnRenderer(renderer, nextTrackRect, nextCanvasRect);
    if (placement.isOffscreen) {
      if (copyFrame) retryCopy(state);
      return;
    }
    const viewScene = sharedSceneRef ? sharedSceneRef.current : (children ? state.scene : scene);
    if (!viewScene) return;
    renderedCameraRef.current = state.camera;
    const canvas = state.gl.domElement;
    if (deferBusyStageDisplay(state.gl)) {
      // 입력·카메라의 종횡비는 즉시 갱신하고 픽셀 복사는 실제 화면을 그리는 프레임에 맡긴다.
      syncStudioBg3dViewCamera(state.camera, placement);
      return;
    }
    if (deferStudioBg3dDisplay(insertion, state.gl)) {
      const previousView = previous?.placement;
      if (!copyFrame && previous && previousView && previous.renderer === state.gl && previous.camera === state.camera
        && previous.canvas === canvas && previous.width === canvas.width && previous.height === canvas.height
        && previousView.left === placement.left && previousView.bottom === placement.bottom
        && previousView.width === placement.width && previousView.height === placement.height) {
        // R3F 갱신과 투영 보정은 유지한다. 실제 원고는 이 화면과 별도인 타깃에서 그린다.
        syncStudioBg3dViewCamera(state.camera, placement);
        presented.current = previous;
        return;
      }
      clearStudioBg3dViewFrame(renderer);
    }
    // demand 모드에서도 드래그와 관성 이동은 계속된다. 앞선 카메라 관측이 확정한 프레임만 쓴다.
    const editing = !copyFrame && (!insertion || insertion.aborted);
    const shot = stillInkCamera && editing && state.frameloop === "demand" && !state.gl.xr?.isPresenting
      ? stillInkCamera.getSnapshot() : null;
    const still = Boolean(shot?.view && stillInkCamera?.isSettledView(shot.view, shot.activeShotId));
    prepareStudioBg3dViewShadowMap(state.gl, viewScene);
    const previewOnly = drawStudioBg3dView(renderer, state.camera, viewScene,
      placement, still, editing ? selectionPreview : undefined, editing ? portrait : undefined);
    // Record the Scene that actually drew this track (not the portal Scene or a pending shared ref).
    if (!previewOnly) {
      const previousTrack = renderedSceneTrackRef.current;
      if (previousTrack && previousTrack !== trackElement) delete previousTrack.dataset.bg3dRenderedScene;
      renderedSceneTrackRef.current = trackElement;
      if (trackElement.dataset.bg3dRenderedScene !== viewScene.uuid) trackElement.dataset.bg3dRenderedScene = viewScene.uuid;
    }
    if (!previewOnly && isStudioBg3dWebGLDisplay(state.gl) && state.gl.getRenderTarget() === null) {
      presented.current = { renderer: state.gl, camera: state.camera, canvas, width: canvas.width, height: canvas.height, placement };
    }
    // WebGPU가 제출을 미룬 프레임은 대기열이 비면 다시 그리므로 복사 재시도 횟수를 쓰지 않는다.
    if (!copyFrame || !canCopyStudioBg3dFrame(state.gl)) return;
    if (!canCopyStudioBg3dView(renderer, placement, nextCanvasRect)
      || copyFrame(canvas, state.camera) === "retry") retryCopy(state);
  }, index);

  const clearOwnView = useEffectEvent(() => {
    presented.current = null;
    if (renderedSceneTrackRef.current) delete renderedSceneTrackRef.current.dataset.bg3dRenderedScene;
    renderedSceneTrackRef.current = null;
    const trackRect = rect.current ?? trackRectCache.read();
    if (!trackRect) return;
    const renderer = rootState.gl as unknown as StudioBg3dViewRenderer;
    const canvasRect = lastCanvasRect.current ?? canvasRectCache.read() ?? undefined;
    clearStudioBg3dView(renderer, rootState.camera, placeStudioBg3dViewOnRenderer(renderer, trackRect, canvasRect));
  });

  useLayoutEffect(() => {
    // 보이지 않게 되면 자기 칸을 한 번 지운다.
    if (!visible) clearOwnView();
  }, [visible]);
  useLayoutEffect(() => {
    // demand 루프도 위치만 바뀐 트랙을 새로 그리도록 명시적으로 깨운다.
    if (visible) requestFrame();
  }, [visible, copyFrame, trackBox, insertion, selectionPreview, portrait]);

  const connectEvents = useEffectEvent((connected: HTMLElement | undefined) => {
    const previous = rootState.get().events.connected;
    rootState.setEvents({ connected });
    return previous;
  });
  const restoreEvents = useEffectEvent((previous: unknown) => rootState.setEvents({ connected: previous }));

  useEffect(() => {
    // 트랙 요소에 이벤트 층을 연결하고, 내려갈 때 자기 칸을 지우고 이전 연결을 되돌린다.
    const previous = connectEvents(track.current ?? undefined);
    return () => {
      clearOwnView();
      restoreEvents(previous);
    };
  }, [track]);

  const handleSharedScenePick = useEffectEvent((event: PointerEvent, down: { pointerId: number; x: number; y: number }) => {
    const sharedScene = sharedSceneRef?.current;
    if (!sharedScene || !onSharedScenePick || event.pointerId !== down.pointerId) return;
    if (isStudioBg3dViewportControlTarget(event.target)) return;
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
    const trackRect = trackRectCache.read();
    if (!trackRect || !(trackRect.width > 0) || !(trackRect.height > 0)) return;
    const ndcX = ((event.clientX - trackRect.left) / trackRect.width) * 2 - 1;
    const ndcY = -((event.clientY - trackRect.top) / trackRect.height) * 2 + 1;
    const camera = renderedCameraRef.current ?? rootState.camera;
    const entityId = pickStudioBg3dEntityInSharedScene(sharedScene, camera, ndcX, ndcY);
    onSharedScenePick(entityId, event.shiftKey || event.metaKey || event.ctrlKey);
  });
  const hasSharedScenePick = Boolean(onSharedScenePick);

  useEffect(() => {
    if (!sharedSceneRef || !hasSharedScenePick) return;
    const element = track.current;
    if (!element) return;
    let down: { pointerId: number; x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || isStudioBg3dViewportControlTarget(event.target)) { down = null; return; }
      down = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent) => {
      const start = down;
      down = null;
      if (start) handleSharedScenePick(event, start);
    };
    element.addEventListener("pointerdown", onPointerDown);
    element.addEventListener("pointerup", onPointerUp);
    return () => {
      element.removeEventListener("pointerdown", onPointerDown);
      element.removeEventListener("pointerup", onPointerUp);
    };
  }, [track, sharedSceneRef, hasSharedScenePick]);

  return (
    <>
      {children}
      <group onPointerOver={() => null} />
    </>
  );
}

export function StudioBg3dCanvasView({
  track,
  exposeSceneRef,
  sharedSceneRef,
  onSharedScenePick,
  copyFrame,
  stillInkCamera,
  selectionPreview,
  portrait,
  visible = true,
  index = 1,
  children,
}: StudioBg3dCanvasViewProps) {
  const scene = useThree((state) => state.scene);
  const [virtualScene] = useState(() => new Scene());
  const [trackRectCache] = useState(() => createStudioBg3dElementRectCache());
  const [ready, toggle] = useReducer(() => true, false);
  const [trackBox, setTrackBox] = useState<TrackBox | null>(null);

  useLayoutEffect(() => {
    if (!exposeSceneRef) return;
    exposeSceneRef.current = virtualScene;
    return () => {
      if (exposeSceneRef.current === virtualScene) exposeSceneRef.current = null;
    };
  }, [exposeSceneRef, virtualScene]);

  useEffect(() => {
    // 포털에 넘길 트랙 크기를 먼저 알아야 한다.
    const element = track.current;
    if (!element) {
      trackRectCache.dispose();
      toggle();
      return;
    }
    const measure = () => {
      const nextRect = element.getBoundingClientRect();
      trackRectCache.update(nextRect);
      const { width, height, top, left } = nextRect;
      setTrackBox((previous) => (
        previous && previous.width === width && previous.height === height
          && previous.top === top && previous.left === left
          ? previous
          : { width, height, top, left }
      ));
    };
    trackRectCache.observe(element, measure);
    measure();
    toggle();
    return () => trackRectCache.dispose();
  }, [track, trackRectCache]);

  // 포인터 좌표를 트랙 칸 기준으로 바꾼다. 트랙 또는 내부 뷰포트 요소 대상일 때 동작한다.
  const compute = (event: { target: EventTarget | null; clientX: number; clientY: number }, state: RootState) => {
    const element = track.current;
    if (!element || !(event.target instanceof Node) || !element.contains(event.target)) return;
    const trackRect = trackRectCache.read();
    if (!trackRect || !(trackRect.width > 0) || !(trackRect.height > 0)) return;
    const { width, height, left, top } = trackRect;
    state.pointer.set(((event.clientX - left) / width) * 2 - 1, -((event.clientY - top) / height) * 2 + 1);
    state.raycaster.setFromCamera(state.pointer, state.camera);
  };

  return (
    <group>
      {ready && createPortal(
        <Container
          visible={visible}
          scene={scene}
          sharedSceneRef={sharedSceneRef}
          onSharedScenePick={onSharedScenePick}
          track={track}
          trackRectCache={trackRectCache}
          trackBox={trackBox}
          index={index}
          copyFrame={copyFrame}
          stillInkCamera={stillInkCamera}
          selectionPreview={selectionPreview}
          portrait={portrait}
        >
          {children}
        </Container>,
        virtualScene,
        { events: { compute, priority: index }, ...(trackBox ? { size: trackBox } : {}) },
      )}
    </group>
  );
}
