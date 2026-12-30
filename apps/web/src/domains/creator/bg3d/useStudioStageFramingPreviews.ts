import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { Camera } from "three";
import { waitForStudioBg3dCapturePhase } from "./studio-bg3d-capture-adapter";
import { waitForStudioBg3dPaintFrame } from "./studio-bg3d-editor-derivations";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dShot } from "./studio-bg3d-scene-document";
import { STUDIO_BG3D_SHOT_THUMBNAIL_MAX_COUNT, STUDIO_BG3D_SHOT_THUMBNAIL_SIZE, StudioBg3dShotThumbnailCache } from "./studio-bg3d-shot-thumbnail-cache";
import type { StageFramingPhotoRequest } from "./studio-stage-framing-photos";
import type { StageFramingTrack } from "./studio-stage-framing-viewport";
import type { StudioBg3dShotThumbnailsInput } from "./useStudioBg3dShotThumbnails";

export type StudioStageFrameCopy = (source: HTMLCanvasElement, renderedCamera: Camera) => "retry" | void;

type PhotoPorts = Pick<StudioBg3dShotThumbnailsInput, "readCanonical" | "acquireGpuLease" | "acquireCharacterAuthority"
  | "verifyCharacterAuthority" | "setCapturing" | "deviceSignals" | "recoveryCeiling"> & {
  readonly ready: () => boolean;
  readonly readTrack: () => StageFramingTrack | null;
};
type Input = Pick<StudioBg3dShotThumbnailsInput, "open" | "sessionKey" | "sessionRef" | "isSessionCurrent" | "busy"
  | "immersive" | "quadView" | "sceneRef" | "document" | "revision" | "viewportRef" | "captureRef" | "captureInFlightRef" | "pendingCameraRef">
  & { readonly photos?: PhotoPorts };

interface PendingFrame {
  readonly copy: StudioStageFrameCopy;
  readonly session: Input["sessionRef"]["current"];
  readonly sessionKey: string;
  readonly document: Input["document"];
  readonly revision: number;
  readonly hasFrame: () => boolean;
  readonly cancel: () => void;
}

// 캐릭터가 여러 명인 모바일 장면은 WebGL이 첫 프레임을 전달하기까지 수 초가 걸릴 수 있다.
const FRAME_WAIT_MS = 8_000;
const ENCODE_WAIT_MS = 12_000;

// PNG 촬영과 같이 비율을 생략한 구도는 원고 설정을 따르고, 명시한 null은 화면 전체를 쓴다.
function previewAspect(shot: StudioBg3dShot, pageAspect?: number | null) {
  const saved = shot.output?.exportAspectRatio;
  return saved === undefined ? pageAspect ?? null : saved;
}

// 연기와 조명을 편집하는 동안은 원래 사진을 유지한다. 대화 상대·카메라·비율을 바꾸면 다시 찍는다.
export function stageFramingPreviewKey(shot: StudioBg3dShot, pageAspect?: number | null) {
  return JSON.stringify([shot.id, shot.camera, previewAspect(shot, pageAspect), shot.dialogue?.actorKeys,
    ...(shot.acting ? [shot.acting] : [])]);
}

function supportsFrameCopy(backend: string) {
  return backend === "three-webgl" || backend === "three-webgpu";
}

/** 일반 저장은 그린 화면을 복사하고, 사용자가 요청한 누락분과 재촬영만 별도의 카메라로 처리한다. */
export function useStudioStageFramingPreviews(input: Input) {
  const latest = useRef(input);
  latest.current = input;
  const owner = useRef<{ controller: AbortController; current: () => boolean } | null>(null);
  const [cache] = useState(() => new StudioBg3dShotThumbnailCache());
  const images = useSyncExternalStore(cache.subscribe, cache.getSnapshot, cache.getSnapshot);
  const [pending, setPending] = useState<PendingFrame | null>(null);
  const session = input.sessionRef.current;
  const pageAspect = input.document.output.exportAspectRatio;
  const enabled = input.open && !input.busy && !input.immersive && !input.quadView;
  // 카메라를 바꾸면 정본 ref가 React 화면보다 먼저 갱신된다. 화면이 따라올 때 같은 요청의 기한을 다시 시작하지 않는다.
  const live = input.sceneRef.current;
  const synced = input.revision === live.revision && input.document === live.document;
  const ownsRequest = enabled && pending !== null && pending.session === session && pending.sessionKey === input.sessionKey
    && pending.revision === live.revision && pending.document === live.document && (synced || input.revision < live.revision);
  const ready = ownsRequest && synced;
  useLayoutEffect(() => () => {
    owner.current?.controller.abort();
    cache.clear();
  }, [cache, input.open, input.sessionKey, session]);
  useLayoutEffect(() => {
    // 여러 컷을 촬영하는 동안 임시로 적용하는 비율로 작업 중인 사진을 지우지 않는다.
    if (input.busy || !cache.getSnapshot().length) return;
    cache.reconcile(0, new Set(input.document.shots?.map(shot => stageFramingPreviewKey(shot, pageAspect))));
  }, [cache, input.busy, input.document.shots, pageAspect]);
  useLayoutEffect(() => {
    if (!pending) return;
    // 장면을 떠나면 즉시 폐기하고, 보이는 동안에는 복사와 인코딩에 각각 기한을 둔다.
    const stop = () => {
      pending.cancel();
      setPending(previous => previous === pending ? null : previous);
    };
    const onVisibility = () => { if (document.hidden) stop(); };
    const timer = setTimeout(() => {
      if (!ownsRequest || !pending.hasFrame()) stop();
    }, ownsRequest && !document.hidden ? FRAME_WAIT_MS : 0);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearTimeout(timer);
      pending.cancel();
    };
  }, [pending, ownsRequest, session, input.sessionKey]);

  const makePhotos = async (job: StageFramingPhotoRequest) => {
    const start = latest.current, { photos } = start;
    const currentSession = start.sessionRef.current;
    const original = start.sceneRef.current, capture = start.captureRef.current, viewport = start.viewportRef.current;
    const sameSession = () => latest.current.open && latest.current.sessionKey === start.sessionKey && currentSession !== null
      && latest.current.sessionRef.current === currentSession && latest.current.isSessionCurrent(currentSession);
    const current = () => sameSession() && !document.hidden && !latest.current.immersive && !latest.current.quadView
      && latest.current.sceneRef.current === original && latest.current.captureRef.current === capture
      && latest.current.viewportRef.current === viewport && !latest.current.pendingCameraRef.current && Boolean(latest.current.photos?.ready());
    if (!photos || owner.current || start.busy || start.captureInFlightRef.current || job.controller.signal.aborted || !current()
      || !viewport || !capture.createFramingAdapter || !capture.adapter || !supportsFrameCopy(capture.adapter.backend)
      || original.revision !== start.revision || original.document !== start.document || !job.ids.length
      || (job.replaceUrl !== undefined && job.ids.length !== 1)
      || job.ids.length > STUDIO_BG3D_SHOT_THUMBNAIL_MAX_COUNT || new Set(job.ids).size !== job.ids.length) return 0;
    const scene = photos.readCanonical();
    if (!scene || scene.nodes.some(node => node.kind === "model" && node.animation?.playing)) return 0;
    const aspect = scene.output.exportAspectRatio;
    const selected = scene.shots?.filter(shot => job.ids.includes(shot.id)) ?? [];
    if (selected.length !== job.ids.length || selected.some((shot, i) => job.ids[i] !== shot.id
      || !shot.camera || !Object.keys(shot.camera).length || !job.isReady(shot))) return 0;
    const shots = selected.map(shot => ({ shot, key: stageFramingPreviewKey(shot, aspect), aspectRatio: previewAspect(shot, aspect) }))
      .filter(({ key }) => cache.getSnapshot().find(image => image.shotId === key)?.url === job.replaceUrl);
    if (!shots.length) return 0;
    const cast = photos.acquireCharacterAuthority();
    if (!cast?.ok) return 0;
    const lease = photos.acquireGpuLease();
    if (!lease) return 0;
    const run = { controller: job.controller, current: sameSession };
    owner.current = run;
    try {
      pending?.cancel();
      flushSync(() => { setPending(null); photos.setCapturing(true); });
      const { captureStageFramingPhotos } = await waitForStudioBg3dCapturePhase(import("./studio-stage-framing-photos"),
        { signal: job.controller.signal, timeoutMs: 15_000 });
      if (!current()) return 0;
      return await captureStageFramingPhotos({
        request: job, shots, cache, scene, viewport, capture, readTrack: photos.readTrack,
        deviceSignals: photos.deviceSignals, recoveryCeiling: photos.recoveryCeiling,
        isCurrent: current, waitForPaintFrame: waitForStudioBg3dPaintFrame,
        verifyCast: checkpoint => Boolean(latest.current.photos?.verifyCharacterAuthority(cast.lease, checkpoint)?.ok),
      });
    } finally {
      try { lease.release(); } finally {
        if (owner.current === run) owner.current = null;
        if (sameSession()) flushSync(() => photos.setCapturing(false));
      }
    }
  };

  const request = (id: string) => {
    const { document: scene, revision } = input.sceneRef.current;
    const shot = scene.shots?.find(item => item.id === id);
    if (owner.current || !enabled || document.hidden || !session || !input.isSessionCurrent(session) || input.captureInFlightRef.current || !shot?.camera) return;
    const backend = input.captureRef.current.adapter?.backend;
    if (backend && !supportsFrameCopy(backend)) return;
    // 비율 변경 후 구도를 다시 열 때도 전환 전의 카메라로 사진을 남기지 않는다.
    if (!sameStudioBg3dNavigationView({ ...scene.camera, ...shot.camera }, scene.camera)) return;
    const aspectRatio = previewAspect(shot, scene.output.exportAspectRatio);
    const key = stageFramingPreviewKey(shot, scene.output.exportAspectRatio);
    const token = cache.begin();
    let active = true, copied = false;
    let encodeTimer: ReturnType<typeof setTimeout> | undefined;
    const current = () => active && !document.hidden && input.sessionRef.current === session && input.isSessionCurrent(session)
      && input.sceneRef.current.revision === revision && input.sceneRef.current.document === scene && !input.captureInFlightRef.current;
    const frame: PendingFrame = {
      document: scene, revision, session, sessionKey: input.sessionKey,
      hasFrame: () => copied,
      cancel() { active = false; clearTimeout(encodeTimer); cache.discard(token); },
      copy(source, renderedCamera) {
        if (!active || copied) return;
        const finish = () => {
          frame.cancel();
          setPending(previous => previous === frame ? null : previous);
        };
        let canvas: HTMLCanvasElement | undefined;
        try {
          if (!current() || !source.width || !source.height) return finish();
          // 투영을 바꾸면 카메라와 뷰포트가 교체된다. 저장한 시점을 그린 프레임에서만 소유자를 확정한다.
          const viewport = input.viewportRef.current, { camera, adapter } = input.captureRef.current;
          if (adapter && !supportsFrameCopy(adapter.backend)) return finish();
          if (input.pendingCameraRef.current || !viewport || !adapter || camera !== renderedCamera) return "retry";
          const view = viewport.readView();
          // 평행 카메라는 화각을 쓰지 않아 뷰포트가 저장된 렌즈 대신 고정값을 돌려준다.
          const target = scene.camera.projection === "orthographic" ? { ...scene.camera, fovDegrees: view.fovDegrees } : scene.camera;
          if (!sameStudioBg3dNavigationView(view, target)) return "retry";
          copied = true;
          const crop = resolveStudioBg3dCaptureFrame({
            viewportWidth: source.width, viewportHeight: source.height, aspectRatio,
          });
          if (!crop) return finish();
          const scale = Math.min(1, STUDIO_BG3D_SHOT_THUMBNAIL_SIZE / Math.max(crop.width, crop.height));
          canvas = document.createElement("canvas");
          const width = Math.max(1, Math.round(crop.width * scale));
          const height = Math.max(1, Math.round(crop.height * scale));
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext("2d");
          if (!context) return finish();
          if (crop.fit === "exact") context.drawImage(source, 0, 0, width, height);
          else context.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
          // 큰 캔버스의 GPU 읽기가 오래 걸려도 이미 받은 프레임을 대기 만료로 버리지 않는다.
          encodeTimer = setTimeout(finish, ENCODE_WAIT_MS);
          canvas.toBlob(blob => {
            if (!active) return;
            try {
              if (!blob || !current() || input.pendingCameraRef.current
                || input.captureRef.current.camera !== camera || input.captureRef.current.adapter !== adapter
                || input.viewportRef.current !== viewport || !sameStudioBg3dNavigationView(viewport.readView(), target)) return;
              cache.stage(token, { shotId: key, width, height, blob });
              cache.commit(token, 0);
            } catch {
              cache.discard(token);
            } finally { finish(); }
          }, "image/png");
        } catch {
          // 브라우저가 캔버스 복사를 막아도 이미 저장한 구도와 편집 이력은 유지한다.
          finish();
        } finally {
          if (canvas) canvas.width = 0;
        }
      },
    };
    setPending(frame);
  };
  return { request, images, copyFrame: ready ? pending?.copy : undefined,
    activePhotoSignal: () => owner.current?.current() ? owner.current.controller.signal : undefined,
    makePhotos: input.photos ? makePhotos : undefined, isCaptureOwner: () => owner.current?.current() === true,
    remove: (key: string, url?: string) => cache.remove(key, url) };
}
