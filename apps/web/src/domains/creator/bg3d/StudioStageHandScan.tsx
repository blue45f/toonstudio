import { Camera } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StageFingerPatch } from "./studio-stage-hand-scan";
import type { readStageHand } from "./studio-stage-hand-values";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";

interface Props {
  readonly hand: ReturnType<typeof readStageHand>;
  readonly joints: readonly StageJointDescriptorLike[];
  readonly pose?: object;
  readonly scene?: object;
  readonly isCurrent: () => boolean;
  readonly onApply: (patch: StageFingerPatch) => boolean;
}

type Scan = { phase: "opening" | "reading" } | { phase: "live"; stop: () => void }
  | { phase: "ready"; fingers: StageFingerPatch } | { phase: "error"; message: string };

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg hover:bg-raised";
const preview = "mx-auto max-h-40 w-full -scale-x-100 rounded-lg bg-black object-contain";

function withTimeout(signal: AbortSignal, ms: number, expired: () => void) {
  const timer = window.setTimeout(expired, ms);
  const cancel = () => {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  };
  signal.addEventListener("abort", cancel, { once: true });
  return cancel;
}

export function StudioStageHandScan({ hand, joints, pose, scene, isCurrent, onApply }: Props) {
  const bt = useBilingual("StudioStageHandControls");
  const [scan, setScan] = useState<Scan>();
  const owner = useRef<AbortController | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const image = useRef<HTMLCanvasElement>(null);
  const left = hand.side === "left";
  const stale = bt("인물이나 손 상태가 바뀌었어요. 다시 선택해 주세요.", "The actor or hand changed. Select it again.");
  const clear = useCallback(() => {
    owner.current?.abort();
    owner.current = null;
    if (image.current) image.current.width = 0;
  }, []);
  const close = useCallback(() => { clear(); setScan(undefined); }, [clear]);

  // 도구를 접거나 다른 자세·컷으로 이동하면 확인 대기 중인 정지 화면까지 지운다.
  useLayoutEffect(() => {
    close();
    const hide = () => { if (document.hidden) close(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", close);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", close);
      clear();
    };
  }, [clear, close, joints, pose, scene]);

  // 정지와 적용 때 사라지는 버튼에 키보드 초점이 남지 않게 한다.
  const previousPhase = useRef<Scan["phase"] | undefined>(undefined);
  useLayoutEffect(() => {
    const panel = controls.current;
    const active = document.activeElement;
    if (panel && (previousPhase.current || scan?.phase) && (active === document.body || panel.contains(active))) {
      panel.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
    }
    previousPhase.current = scan?.phase;
  }, [scan?.phase]);
  const dismiss = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close();
  };

  const fail = (message: string) => { clear(); setScan({ phase: "error", message }); };
  const valid = (session: AbortController) => {
    if (session.signal.aborted || owner.current !== session) return false;
    if (isCurrent()) return true;
    fail(stale);
    return false;
  };
  const start = async () => {
    const element = video.current;
    if (!element || !isCurrent()) return fail(stale);
    if (!navigator.mediaDevices?.getUserMedia) {
      return fail(bt("카메라를 사용할 수 없어요. 아래 손 모양을 골라 주세요.", "Camera unavailable. Choose a hand preset below."));
    }
    clear();
    const session = new AbortController();
    owner.current = session;
    setScan({ phase: "opening" });
    const unavailable = () => {
      if (valid(session)) fail(bt("카메라를 열 수 없어요. 권한과 연결을 확인해 주세요.", "Check camera access and connection."));
    };
    const cancelTimeout = withTimeout(session.signal, 30_000, unavailable);
    try {
      const { openStageHandCamera } = await import("./studio-stage-hand-scan");
      if (!valid(session)) return;
      const stop = await openStageHandCamera(element, session.signal, unavailable);
      if (stop && valid(session)) setScan({ phase: "live", stop });
    } catch {
      unavailable();
    } finally {
      cancelTimeout();
    }
  };

  const pause = async () => {
    const session = owner.current, frame = image.current, source = video.current;
    if (!session || !frame || !source || scan?.phase !== "live" || !valid(session)) return;
    const failed = () => {
      if (valid(session)) fail(bt("손을 분석할 수 없어요. 잠시 후 다시 찍거나 아래 손 모양을 골라 주세요.",
        "Could not read the hand. Retake the photo or choose a hand preset below."));
    };
    const cancelTimeout = withTimeout(session.signal, 25_000, failed);
    try {
      const limit = Math.min(1, 640 / Math.max(source.videoWidth, source.videoHeight));
      frame.width = Math.round(source.videoWidth * limit);
      frame.height = Math.round(source.videoHeight * limit);
      const context = frame.getContext("2d");
      if (!context || !frame.width || !frame.height) return failed();
      context.drawImage(source, 0, 0, frame.width, frame.height);
      scan.stop();
      setScan({ phase: "reading" });
      const { scanStageHand } = await import("./studio-stage-hand-scan");
      if (!valid(session)) return;
      const fingers = await scanStageHand(frame, session.signal, hand, joints);
      if (!valid(session)) return;
      if (!fingers) return fail(bt("한 손만 손목부터 손끝까지 보이게 다시 찍어 주세요.",
        "Retake with just one hand visible, from wrist to fingertips."));
      setScan({ phase: "ready", fingers });
    } catch {
      failed();
    } finally {
      cancelTimeout();
    }
  };

  const apply = () => {
    const session = owner.current;
    if (scan?.phase !== "ready" || !session || !valid(session)) return;
    if (!onApply(scan.fingers)) return fail(bt("적용할 수 없어요. 손 모양과 잠금을 확인해 주세요.",
      "Could not apply the pose. Check the hand and its lock."));
    close();
  };
  const label = left ? bt("왼손 스캔", "Scan left hand") : bt("오른손 스캔", "Scan right hand");
  return <div ref={controls} className="space-y-1.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
    {!scan && <button type="button" className={button + " flex w-full items-center justify-center gap-1.5"} onClick={start}>
      <Camera size={15} aria-hidden /> {label}
    </button>}
    <video ref={video} hidden={scan?.phase !== "live" && scan?.phase !== "opening"} className={preview} muted playsInline aria-label={label} />
    <canvas ref={image} hidden={scan?.phase !== "reading" && scan?.phase !== "ready"} className={preview}
      aria-label={bt("멈춘 손 모양", "Paused hand")} />
    {scan?.phase === "error" ? <p role="alert">{scan.message}</p> : <p role="status">
      {!scan ? bt("카메라 영상은 기기에서만 분석해요.", "Camera images stay on this device.")
        : scan.phase === "opening" ? bt("카메라를 여는 중…", "Opening camera…")
          : scan.phase === "live" ? bt("한 손만 보여 주세요. 멈추면 카메라가 꺼져요.", "Show one hand. Pausing turns off the camera.")
            : scan.phase === "reading" ? bt("손가락을 읽고 있어요…", "Reading fingers…")
              : bt("손가락만 바꿔요. 손목과 몸은 그대로예요.", "Only fingers change. The wrist and body stay put.")}
    </p>}
    {scan && <div className="flex flex-wrap gap-1.5">
      {scan.phase === "live" && <button type="button" className={button + " grow"} onKeyDown={dismiss} onClick={pause}>
        {bt("일시 정지", "Pause")}
      </button>}
      {scan.phase === "ready" && <button type="button" onKeyDown={dismiss} onClick={apply}
        className="min-h-11 min-w-11 grow rounded-lg bg-accent px-2 font-semibold text-on-accent">
        {left ? bt("왼손에 적용", "Apply to left hand") : bt("오른손에 적용", "Apply to right hand")}
      </button>}
      {(scan.phase === "ready" || scan.phase === "error") && <button type="button" className={button} onKeyDown={dismiss} onClick={start}>
        {bt("다시 찍기", "Retake")}
      </button>}
      <button type="button" className={button} onKeyDown={dismiss} onClick={close}>{bt("취소", "Cancel")}</button>
    </div>}
  </div>;
}
