import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { copyStudioBg3dNavigationView, isStillStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { waitForStudioBg3dPaintFrame } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dOutputPreviewPorts, StudioBg3dOutputPreviewSnapshot, StudioBg3dOutputPreviewUnavailable } from "./studio-bg3d-output-preview";
import type { StudioBg3dOutputPreviewCapturePorts } from "./studio-bg3d-output-preview-capture";
import type { StudioBg3dShotThumbnailsInput } from "./useStudioBg3dShotThumbnails";
import type { StudioBg3dModalSession } from "./studio-bg3d-modal-operation-coordinator";

export type StudioBg3dOutputPreviewInput = Omit<StudioBg3dShotThumbnailsInput, "pendingCameraRef" | "replaceScene"> & {
  readonly sceneReady: boolean;
  readonly destinationAspectRatio: number | null | undefined;
  readonly isBundledActor: StudioBg3dOutputPreviewCapturePorts["isBundledActor"];
  /** 렌즈·재질·배치의 미완료 제스처가 있으면 hover가 작업을 끝내거나 기록하지 않는다. */
  readonly isAvailable: () => boolean;
};
const IDLE: StudioBg3dOutputPreviewSnapshot = Object.freeze({ phase: "idle", result: null, error: null });
interface PreviewRun {
  readonly abort: AbortController;
  readonly session: StudioBg3dModalSession;
  readonly sessionKey: string;
}

function unavailable(input: StudioBg3dOutputPreviewInput, owned: boolean): StudioBg3dOutputPreviewUnavailable | null {
  if (!input.open) return "closed";
  if (input.quadView) return "quad";
  if (input.immersive) return "immersive";
  const adapter = input.captureRef.current.adapter;
  if (!input.sceneReady || !adapter || !input.viewportRef.current || !input.captureRef.current.camera) return "waiting";
  if (adapter.backend !== "three-webgl") return "engine";
  if (!owned && (input.busy || input.captureInFlightRef.current || !input.isAvailable())) return "busy";
  return null;
}

/** 장면당 작은 결과 하나만 보유하고, 늦은 캡처는 실제 GPU 소유권 해제 뒤 폐기한다. */
export function useStudioBg3dOutputPreview(input: StudioBg3dOutputPreviewInput): StudioBg3dOutputPreviewPorts {
  const latest = useRef(input); latest.current = input;
  const mounted = useRef(false), active = useRef<PreviewRun | null>(null);
  const captureOwner = useRef<{ readonly run: PreviewRun; readonly lease: NonNullable<ReturnType<StudioBg3dOutputPreviewInput["acquireGpuLease"]>> } | null>(null);
  const [snapshot, setSnapshot] = useState<StudioBg3dOutputPreviewSnapshot>(IDLE);
  const cached = useRef<StudioBg3dOutputPreviewSnapshot>(IDLE);
  const session = input.sessionRef.current;
  const publish = (value: StudioBg3dOutputPreviewSnapshot) => { cached.current = value; if (mounted.current) setSnapshot(value); };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current?.abort.abort(); cached.current = IDLE; };
  }, []);
  useEffect(() => {
    active.current?.abort.abort(); cached.current = IDLE; setSnapshot(IDLE);
  }, [input.open, input.sessionKey, session]);
  useEffect(() => {
    const value = cached.current;
    if (value.phase === "ready" && value.styleRequest && value.result?.stylePlates && value.result.isCurrent()) return;
    active.current?.abort.abort(); cached.current = IDLE; setSnapshot(IDLE);
  }, [input.revision]);
  useEffect(() => {
    // 다른 컷에만 적용한 비율은 원본 문서의 revision을 바꾸지 않는다.
    if (!cached.current.styleRequest) return;
    active.current?.abort.abort(); cached.current = IDLE; setSnapshot(IDLE);
  }, [input.destinationAspectRatio]);
  useEffect(() => {
    if (!snapshot.result || !input.open) return;
    const result = snapshot.result;
    const timer = setInterval(() => {
      if (cached.current.result !== result || result.isCurrent()) return;
      cached.current = { ...cached.current, phase: "stale", result: null, error: null };
      setSnapshot(cached.current);
    }, 200);
    return () => clearInterval(timer);
  }, [snapshot.result, input.open]);

  const request = (mode: "passes" | "styles", refresh = false) => {
    if (active.current) return;
    const start = latest.current, startSession = start.sessionRef.current, viewport = start.viewportRef.current;
    if (unavailable(start, false) || !startSession || !viewport || !start.isSessionCurrent(startSession)) return;
    const kind = mode === "styles" ? { styleRequest: true } : {};
    if (!refresh && cached.current.styleRequest === kind.styleRequest && cached.current.result?.isCurrent()) return;
    const run: PreviewRun = { abort: new AbortController(), session: startSession, sessionKey: start.sessionKey };
    const original = start.sceneRef.current, initialView = copyStudioBg3dNavigationView(viewport.readView());
    const sessionCurrent = () => mounted.current && latest.current.open && latest.current.sessionKey === run.sessionKey
      && latest.current.sessionRef.current === run.session && latest.current.isSessionCurrent(run.session)
      && !latest.current.quadView && !latest.current.immersive;
    const current = () => active.current === run && !run.abort.signal.aborted && sessionCurrent()
      && (!kind.styleRequest || latest.current.destinationAspectRatio === start.destinationAspectRatio);
    active.current = run; publish({ ...kind, phase: "pending", result: null, error: null });
    void (async () => {
      try {
        const { captureStudioBg3dOutputPreview, studioBg3dOutputPreviewAborted } = await import("./studio-bg3d-output-preview-capture");
        if (!current() || latest.current.sceneRef.current !== original || latest.current.viewportRef.current !== viewport
          || !isStillStudioBg3dNavigationView(initialView, viewport.readView())) {
          throw studioBg3dOutputPreviewAborted();
        }
        if (unavailable(latest.current, false)) throw new Error("다른 장면 작업이 끝나면 다시 미리볼 수 있어요.");
        const ports: StudioBg3dOutputPreviewCapturePorts = {
          deviceSignals: start.deviceSignals, recoveryCeiling: start.recoveryCeiling,
          readDestinationAspectRatio: () => latest.current.destinationAspectRatio,
          isBundledActor: id => latest.current.isBundledActor(id),
          originalLineArtPreview: start.lineArtPreview, originalBackground: start.captureBackground,
          isCurrent: sessionCurrent, isSceneReady: () => latest.current.sceneReady, readScene: () => latest.current.sceneRef.current,
          readCanonical: () => latest.current.readCanonical(), readViewport: () => latest.current.viewportRef.current,
          readCapture: () => latest.current.captureRef.current, acquireGpuLease: () => {
            const lease = latest.current.acquireGpuLease();
            if (!lease) return null;
            const owner = { run, lease }; captureOwner.current = owner;
            return { released: lease.released, release: () => {
              try { lease.release(); } finally { if (captureOwner.current === owner) captureOwner.current = null; }
            } };
          },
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
        const result = await captureStudioBg3dOutputPreview({ ...kind, ports, signal: run.abort.signal });
        if (!current() || !result.isCurrent()) throw studioBg3dOutputPreviewAborted();
        publish({ ...kind, phase: "ready", result, error: null });
      } catch (cause) {
        if (current()) publish({ ...kind, phase: cause instanceof Error && cause.name === "AbortError" ? "stale" : "error", result: null,
          error: cause instanceof Error && cause.name !== "AbortError" ? cause.message : null });
      } finally {
        if (active.current === run) {
          active.current = null;
          if (mounted.current) publish(cached.current.phase === "pending" ? IDLE : { ...cached.current });
        }
      }
    })();
  };
  return {
    snapshot, unavailable: unavailable(input, active.current !== null),
    request: (refresh) => request("passes", refresh), requestStyles: () => request("styles"),
    isCaptureOwner: () => {
      const owner = captureOwner.current, current = latest.current;
      return Boolean(owner && active.current === owner.run && mounted.current && current.open
        && current.sessionKey === owner.run.sessionKey && current.sessionRef.current === owner.run.session
        && current.isSessionCurrent(owner.run.session));
    },
    cancel: () => { active.current?.abort.abort(); },
    clear: () => { active.current?.abort.abort(); publish(IDLE); },
  };
}
