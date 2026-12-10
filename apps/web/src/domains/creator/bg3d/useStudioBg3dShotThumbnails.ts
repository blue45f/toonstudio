import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { flushSync } from "react-dom";
import { waitForStudioBg3dPaintFrame } from "./studio-bg3d-editor-derivations";
import { StudioBg3dShotThumbnailCache } from "./studio-bg3d-shot-thumbnail-cache";
import { captureStudioBg3dShotThumbnails, type StudioBg3dShotThumbnailCapturePorts, type StudioBg3dShotThumbnailProgress } from "./studio-bg3d-shot-thumbnail-capture";
import type { CaptureState, ModelThumbnailGpuLease } from "./StudioBackground3DTypes";
import type { StudioBg3dCaptureBackgroundSnapshot } from "./studio-bg3d-capture-background";
import type { StudioBg3dCameraSettings, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dModalSession } from "./studio-bg3d-modal-operation-coordinator";
import type { StudioBg3dCanonicalDocumentMutation, StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import type { BgViewportApi } from "./studio-bg3d-camera-application";

export interface StudioBg3dShotThumbnailsInput {
  readonly open: boolean;
  readonly sessionKey: string;
  readonly busy: boolean;
  readonly quadView: boolean;
  readonly immersive: boolean;
  readonly document: StudioBg3dSceneDocument;
  readonly revision: number;
  readonly sceneRef: RefObject<StudioBg3dCanonicalDocumentSnapshot>;
  readonly viewportRef: RefObject<BgViewportApi | null>;
  readonly captureRef: RefObject<CaptureState>;
  readonly sessionRef: RefObject<StudioBg3dModalSession | null>;
  readonly captureInFlightRef: RefObject<boolean>;
  readonly pendingCameraRef: { current: StudioBg3dCameraSettings | null };
  readonly lineArtPreview: boolean;
  readonly captureBackground: StudioBg3dCaptureBackgroundSnapshot | null;
  readonly deviceSignals: StudioBg3dShotThumbnailCapturePorts["deviceSignals"];
  readonly recoveryCeiling?: boolean;
  readonly isSessionCurrent: (session: StudioBg3dModalSession) => boolean;
  readonly readCanonical: () => StudioBg3dSceneDocument | null;
  readonly replaceScene: (mutation: StudioBg3dCanonicalDocumentMutation) => StudioBg3dCanonicalDocumentSnapshot;
  readonly acquireGpuLease: () => ModelThumbnailGpuLease | null;
  readonly acquireCharacterAuthority: StudioBg3dShotThumbnailCapturePorts["acquireCharacterAuthority"];
  readonly verifyCharacterAuthority: StudioBg3dShotThumbnailCapturePorts["verifyCharacterAuthority"];
  readonly setCapturing: (value: boolean) => void;
  readonly setLineArtPreview: (value: boolean) => void;
  readonly setCaptureBackground: (value: StudioBg3dCaptureBackgroundSnapshot | null) => void;
}
interface ThumbnailRun {
  readonly controller: AbortController;
  readonly session: StudioBg3dModalSession;
  readonly sessionKey: string;
}
interface ThumbnailStatus { readonly running: boolean; readonly progress: StudioBg3dShotThumbnailProgress | null; readonly error: string | null; readonly completed: number }
const IDLE: ThumbnailStatus = Object.freeze({ running: false, progress: null, error: null, completed: 0 });

export function useStudioBg3dShotThumbnails(input: StudioBg3dShotThumbnailsInput) {
  const latest = useRef(input); latest.current = input;
  const [cache] = useState(() => new StudioBg3dShotThumbnailCache());
  const images = useSyncExternalStore(cache.subscribe, cache.getSnapshot, cache.getSnapshot);
  const [status, setStatus] = useState(IDLE), active = useRef<ThumbnailRun | null>(null);
  const session = input.sessionRef.current;
  useEffect(() => {
    active.current?.controller.abort(); active.current = null; cache.clear(); setStatus(IDLE);
    return () => { active.current?.controller.abort(); active.current = null; cache.clear(); };
  }, [cache, input.open, input.sessionKey, session]);
  useEffect(() => {
    if (!status.running) cache.reconcile(input.revision, new Set((input.document.shots ?? []).map(shot => shot.id)));
  }, [cache, input.document.shots, input.revision, status.running]);
  const unavailable: "engine" | "quad" | "immersive" | "waiting" | null = input.quadView ? "quad" : input.immersive ? "immersive"
    : input.captureRef.current.adapter && input.captureRef.current.adapter.engineId !== "three" ? "engine"
      : !input.captureRef.current.adapter || !input.viewportRef.current ? "waiting" : null;

  const refresh = async (shotIds: readonly string[]) => {
    const start = latest.current, session = start.sessionRef.current;
    if (active.current || start.busy || start.captureInFlightRef.current || !start.open || !session || !start.isSessionCurrent(session)) return;
    if (start.quadView || start.immersive || start.captureRef.current.adapter?.engineId !== "three") {
      setStatus({ ...IDLE, error: "컷 미리보기는 Three 단일 뷰포트에서 사용할 수 있어요." }); return;
    }
    const run: ThumbnailRun = { controller: new AbortController(), session, sessionKey: start.sessionKey };
    const current = () => active.current === run && latest.current.open && latest.current.sessionKey === run.sessionKey && latest.current.isSessionCurrent(run.session);
    active.current = run;
    const transaction = cache.begin(); setStatus({ ...IDLE, running: true });
    const ports: StudioBg3dShotThumbnailCapturePorts = {
      deviceSignals: start.deviceSignals, recoveryCeiling: start.recoveryCeiling, originalLineArtPreview: start.lineArtPreview, originalBackground: start.captureBackground,
      pendingCamera: start.pendingCameraRef, isCurrent: current,
      readScene: () => latest.current.sceneRef.current, readCanonical: () => latest.current.readCanonical(),
      replaceScene(mutation) {
        let next = latest.current.sceneRef.current;
        flushSync(() => { next = latest.current.replaceScene(mutation); }); return next;
      },
      readViewport: () => latest.current.viewportRef.current, readCapture: () => latest.current.captureRef.current,
      acquireGpuLease: () => latest.current.acquireGpuLease(),
      acquireCharacterAuthority: () => latest.current.acquireCharacterAuthority(),
      verifyCharacterAuthority: (lease, checkpoint) => latest.current.verifyCharacterAuthority(lease, checkpoint),
      setPresentation(value) {
        flushSync(() => {
          if (value.capturing !== undefined) latest.current.setCapturing(value.capturing);
          if (value.lineArtPreview !== undefined) latest.current.setLineArtPreview(value.lineArtPreview);
          if (value.background !== undefined) latest.current.setCaptureBackground(value.background);
        });
      },
      waitForPaintFrame: waitForStudioBg3dPaintFrame,
    };
    try {
      const result = await captureStudioBg3dShotThumbnails({ ports, shotIds, signal: run.controller.signal,
        onProgress: progress => { if (current()) setStatus({ running: true, progress, error: null, completed: progress.completed }); },
        stage: artifact => { if (!current() || run.controller.signal.aborted) throw Object.assign(new Error("미리보기 촬영이 취소됐어요."), { name: "AbortError" }); cache.stage(transaction, artifact); },
      });
      if (!current() || run.controller.signal.aborted || latest.current.sceneRef.current.revision !== result.restoredRevision) {
        throw Object.assign(new Error("장면이 바뀌어 미리보기를 게시하지 않았어요."), { name: "AbortError" });
      }
      cache.commit(transaction, result.restoredRevision); setStatus({ ...IDLE, completed: result.completed });
    } catch (cause) {
      cache.discard(transaction);
      if (current()) setStatus({ ...IDLE, error: cause instanceof Error && cause.name === "AbortError"
        ? run.controller.signal.aborted ? "미리보기 갱신을 취소했어요." : "장면 또는 요청이 바뀌어 미리보기 결과를 게시하지 않았어요."
        : cause instanceof Error ? cause.message : "미리보기를 촬영하지 못했어요. 다시 갱신해 주세요." });
    } finally { if (active.current === run) active.current = null; }
  };
  return { images, status, unavailable, busy: input.busy || input.captureInFlightRef.current,
    refresh: (shotIds: readonly string[]) => { void refresh(shotIds); }, cancel: () => active.current?.controller.abort(),
    remove: (shotId: string, expectedUrl?: string) => cache.remove(shotId, expectedUrl), clear: () => cache.clear() };
}
export type StudioBg3dShotThumbnails = ReturnType<typeof useStudioBg3dShotThumbnails>;
