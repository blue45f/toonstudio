import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useInRouterContext, useLocation } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";
import { isPendingMannequinStage, readMannequinStage, releaseMannequinStage, type MannequinStageHandoff } from "../scene-3d/studio-mannequin-stage-handoff";
import type { StudioBg3dModalSession } from "./studio-bg3d-modal-operation-coordinator";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { placePosedStageFigures } from "./studio-stage-posed-figures";
import { StudioGeneratedModelContext } from "../ai/studio-generated-3d-product-bridge";
import { StudioStageGeneratedModel } from "./StudioStageGeneratedModel";

interface Props {
  readonly host: StudioStageSpawnerHostLike;
  readonly empty: boolean;
  readonly ready: boolean;
  readonly targetKey: string;
  readonly onPendingChange?: (waiting: boolean) => void;
  readonly sessionRef?: { readonly current: StudioBg3dModalSession | null } | undefined;
}

/** 그래픽 복구 중에도 도착 요청을 유지하고, 복구 단추 위에 안내를 띄우지 않는다. */
export function StudioStageArrivals({ engineReady, pendingPose, ...props }: Props & {
  readonly engineReady: boolean;
  readonly pendingPose: boolean;
}) {
  const incomingModel = useContext(StudioGeneratedModelContext)?.incoming;
  return <div hidden={!engineReady} className="shrink-0 px-3 pt-2 empty:hidden sm:px-5" data-stage-incoming>
    {!incomingModel && <StudioStagePoseArrival {...props} />}
    <StudioStageGeneratedModel host={props.host} ready={props.ready && !pendingPose} />
  </div>;
}

export function StudioStagePoseArrival(props: Props) {
  return useInRouterContext() ? <FromPoser {...props} /> : null;
}

function FromPoser(props: Props) {
  const location = useLocation();
  const { data, ready } = useSession();
  const incoming = ready ? readMannequinStage(location, data?.user.id ?? null) : null;
  return incoming ? <Transfer key={incoming.id} {...props} incoming={incoming} /> : null;
}

function Transfer({ host, incoming, empty, ready, targetKey, sessionRef, onPendingChange }: Props & { incoming: MannequinStageHandoff }) {
  const t = useBilingual("StudioStagePoseArrival");
  const [destination] = useState(targetKey);
  const session = useRef<StudioBg3dModalSession | null>(null);
  const active = useRef<AbortController | null>(null);
  const working = useRef(false);
  const [state, setState] = useState<"waiting" | "adding" | "failed" | "closed">("waiting");
  const [automatic] = useState(empty);
  const waiting = state !== "closed" && targetKey === destination;
  useLayoutEffect(() => {
    if (!waiting || !onPendingChange) return;
    onPendingChange(true);
    return () => onPendingChange(false);
  }, [onPendingChange, waiting]);
  useLayoutEffect(() => {
    if (targetKey !== destination) {
      releaseMannequinStage(incoming);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    return () => {
      controller.abort();
      active.current = null;
      // StrictMode가 같은 수신부를 바로 다시 연결할 때는 요청을 유지한다.
      queueMicrotask(() => { if (!active.current) releaseMannequinStage(incoming); });
    };
  }, [destination, incoming, targetKey]);
  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    releaseMannequinStage(incoming);
    setState("closed");
  }, [incoming]);
  const ownsTarget = useCallback(() => isPendingMannequinStage(incoming)
    && (!sessionRef || (session.current !== null && sessionRef.current === session.current)), [incoming, sessionRef]);
  const place = useCallback(async () => {
    const controller = active.current;
    if (!ready || !controller || working.current) return;
    if (sessionRef && !session.current) session.current = sessionRef.current;
    if (!ownsTarget()) { cancel(); return; }
    working.current = true;
    setState("adding");
    const placed = () => {
      if (controller.signal.aborted) return;
      setState("closed");
      toast(t("포즈를 그대로 옮겼어요. 배경을 고르고 인형의 위치와 방향을 조절해 보세요.",
        "Pose added. Choose a background and move or turn the figure."), { tone: "success" });
    };
    try {
      const added = await placePosedStageFigures(host, incoming, empty, ownsTarget, t, controller.signal, placed);
      if (!added && !controller.signal.aborted) {
        if (ownsTarget()) setState("failed");
        else cancel();
      }
    } catch {
      if (!controller.signal.aborted) {
        if (ownsTarget()) setState("failed");
        else cancel();
      }
    } finally {
      working.current = false;
    }
  }, [ready, host, incoming, empty, t, sessionRef, ownsTarget, cancel]);

  // 복구된 원고나 이미 편집 중인 장면은 사용자가 직접 추가한다. 빈 장면만 자동으로 시작한다.
  useEffect(() => {
    let current = true;
    queueMicrotask(() => {
      if (!current || !active.current || state === "closed") return;
      // 상위 편집기의 layout effect가 실제 세션을 연 뒤 첫 세션만 받는다.
      if (sessionRef && !session.current) {
        session.current = sessionRef.current;
        if (!session.current) return;
      }
      if (!ownsTarget()) { cancel(); return; }
      if (automatic && empty && ready && state === "waiting") void place();
    });
    return () => { current = false; };
  });

  if (targetKey !== destination || state === "closed") return null;
  if (state === "adding") return <p role="status" className="py-2 text-sm text-fg">
    {t("손 모양과 체형을 유지하며 3D 인형을 옮기고 있어요…", "Bringing the figure and its hand pose into the scene…")}
  </p>;
  return <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card px-2 py-1.5 text-xs leading-relaxed text-fg [word-break:keep-all]">
    {state === "failed" ? <p role="alert" className="flex-1 basis-44">
      {t("인형을 넣지 못했어요. 장면이 준비되면 다시 시도해 주세요.", "Could not add the figure. Try again when the scene is ready.")}
    </p> : <p className="flex-1 basis-44">
      {t("포즈를 고정한 인형을 추가해요. 장면에서 위치와 방향을 바꿀 수 있어요.",
        "Add the fixed pose. You can move and turn the figure in the scene.")}
    </p>}
    <button type="button" className="min-h-11 rounded-lg bg-accent px-3 font-semibold text-on-accent focus-visible:ring-2"
      disabled={!ready} onClick={() => { void place(); }}>
      {state === "failed" ? t("다시 시도", "Try again") : t("포즈 인형 추가", "Add posed figure")}
    </button>
    <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line px-3 text-fg focus-visible:ring-2"
      onClick={cancel}>{t("취소", "Cancel")}</button>
  </div>;
}
