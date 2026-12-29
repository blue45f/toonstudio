"use no memo";
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useInRouterContext, useLocation } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioGeneratedModelContext } from "../ai/studio-generated-3d-product-bridge";
import { readMannequinStage } from "../scene-3d/studio-mannequin-stage-handoff";
import { floorPropArrivalState, floorPropTarget, placeArrivingFloorProp, type FloorPropHost } from "./studio-stage-floor-prop-arrival";
import type { StudioBackground3DProps } from "./StudioBackground3DTypes";

interface Props {
  readonly host: FloorPropHost;
  readonly request: NonNullable<StudioBackground3DProps["entryFloorProp"]>;
  readonly resumeDraft?: boolean;
  readonly onRetryLead?: (runtimeKey: string) => void;
}

export function StudioStageFloorPropArrival(props: Props) {
  return useInRouterContext() ? <FromWorkspace {...props} /> : <Arrival {...props} />;
}

function FromWorkspace(props: Props) {
  const location = useLocation();
  const { data, ready } = useSession();
  const state: unknown = location.state;
  if (!ready && state && typeof state === "object" && "poseStageId" in state) return null;
  return <Arrival {...props} incomingPose={Boolean(readMannequinStage(location, data?.user.id ?? null))} />;
}

function Arrival({ host, request, onRetryLead, incomingPose, resumeDraft }: Props & { incomingPose?: boolean }) {
  const bt = useBilingual("StudioStageFloorPropArrival");
  const title = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const skipButton = useRef<HTMLButtonElement>(null);
  const job = useRef<AbortController | null>(null);
  const consumed = useRef(false);
  const [{ target, original }] = useState(() => ({ target: floorPropTarget(host, request.id), original: request }));
  const [phase, setPhase] = useState<"review" | "loading" | "failed" | "blocked" | "done">(resumeDraft ? "review" : "loading");
  const model = useContext(StudioGeneratedModelContext)?.incoming;
  const source = host.liveSharedSceneSession;
  const occupied = Boolean(model || incomingPose || source?.enteringCast || source?.castBlocked);
  const status = original.id === request.id && Boolean(resumeDraft) === Boolean(target?.draft)
    ? floorPropArrivalState(host, target) : "blocked";
  const paused = host.readinessState?.phase !== "ready" || host.engineRuntime?.plan.status !== "available"
    || Boolean(resumeDraft && (host.isRestoringScene || host.sceneRecoveryError));
  // 초안의 물체가 아직 복구 중일 때는 기다린다. 잠기거나 바뀐 요청은 이후 같은 ID가 다시 나타나도 재개하지 않는다.
  if (status === "blocked" && !(phase === "review" && paused) && phase !== "blocked" && phase !== "done") setPhase("blocked");
  const hidden = phase === "done" || occupied || paused;
  const unavailable = status === "unavailable" && phase !== "blocked";
  const waiting = !hidden && !unavailable && phase === "loading";
  const ready = status === "ready" && !host.isUploadingModel;
  const finish = useCallback(() => {
    if (consumed.current) return;
    consumed.current = true;
    setPhase("done");
    original.onConsumed();
  }, [original]);
  const skip = () => {
    job.current?.abort();
    finish();
  };
  useLayoutEffect(() => {
    // 기존 포즈·출연진·생성 모델이 가져오기를 시작할 때 그 작업을 취소하지 않는다.
    if (occupied) finish();
  }, [occupied, finish]);
  useLayoutEffect(() => {
    const dialog = modal.current;
    if (hidden || !dialog) return;
    const previous = dialog.ownerDocument.activeElement;
    const editor = dialog.parentElement?.closest<HTMLElement>('[role="dialog"]');
    dialog.showModal();
    skipButton.current?.focus({ preventScroll: true });
    return () => {
      const active = dialog.ownerDocument.activeElement;
      const restore = active === dialog.ownerDocument.body || dialog.contains(active);
      dialog.close();
      if (restore && editor?.isConnected && !editor.hidden) {
        const next = previous instanceof HTMLElement && editor.contains(previous) ? previous : editor;
        next.focus({ preventScroll: true });
      }
    };
  }, [hidden]);

  // 가져오기 자체가 바꾸는 업로드 상태는 중복 실행이나 취소 사유가 아니다.
  useLayoutEffect(() => {
    if (!waiting) return;
    const timeout = setTimeout(() => {
      job.current?.abort();
      setPhase("failed");
    }, 45_000);
    return () => {
      clearTimeout(timeout);
      job.current?.abort();
      job.current = null;
    };
  }, [waiting]);
  useEffect(() => {
    if (!waiting || !ready || job.current) return;
    const controller = new AbortController();
    job.current = controller;
    const failed = () => { if (!controller.signal.aborted && !consumed.current) setPhase("failed"); };
    // 첫 마운트가 취소되면 다운로드도 취소한다. 장면 갱신이 먼저 보여도 실제 배치 완료 신호는 수락한다.
    void Promise.resolve().then(() => placeArrivingFloorProp(host, target, controller.signal, finish))
      .then(ok => { if (!ok) failed(); }, failed);
  }, [finish, host, ready, target, waiting]);

  if (hidden) return null;
  return <dialog ref={modal} aria-modal="true" aria-labelledby={title} data-studio-shortcut-boundary="true"
    onCancel={event => { event.preventDefault(); skip(); }}
    className="m-auto max-h-[90dvh] w-[min(22rem,92vw)] overflow-y-auto rounded-2xl border border-line bg-panel p-4 text-sm leading-relaxed text-fg shadow-xl backdrop:bg-scrim/45 [word-break:keep-all]">
    <h2 id={title} className="text-base font-bold">{resumeDraft ? bt("장면 초안", "Scene draft") : bt("소품 배치", "Place prop")}</h2>
    {target && <p className="mb-2 font-semibold">{bt(target.entry.labelKo, target.entry.labelEn)}</p>}
    {phase === "review" && status === "placed"
      ? <p role="status">{bt("이 인물과 소품으로 작업하던 장면을 열었어요. 소품은 새로 추가하지 않았어요.",
        "We reopened your draft with this character and prop. No extra prop was added.")}</p>
      : phase === "blocked"
      ? <p role="alert">{resumeDraft && target?.placed
        ? bt("초안의 인물이나 소품 복원을 확인하지 못했어요. 소품은 새로 추가하지 않았어요.", "Couldn’t verify the restored character or prop. No extra prop was added.")
        : bt("인물이나 장면이 잠겼거나 바뀌어 소품을 놓지 않았어요.", "The character or scene is locked or has changed. The prop wasn’t added.")}</p>
      : unavailable
      ? <p role="alert">{bt("인물을 불러오지 못했어요. 원고에 저장한 인물은 그대로예요.", "Couldn’t load the character. Your character is saved in the manuscript.")}</p>
      : phase === "review" && target?.placed
      ? <p role="status">{bt("복원된 인물과 소품을 확인하고 있어요.", "Checking the restored character and prop.")}</p>
      : phase === "review"
      ? <p role="status">{bt("이 초안에는 선택한 소품이 없어요. 그대로 편집하거나 인물 옆에 추가할 수 있어요.",
        "This draft doesn’t include the selected prop. Keep editing or add it beside the character.")}</p>
      : phase === "failed" && resumeDraft
      ? <p role="alert">{bt("소품을 추가하지 못했어요. 다시 시도하거나 초안을 그대로 편집할 수 있어요.",
        "Couldn’t add the prop. Try again or keep editing the draft.")}</p>
      : phase === "failed"
      ? <p role="alert">{bt("인물 옆에 소품을 놓지 못했어요. 다시 시도하거나 인물만 편집할 수 있어요.", "Couldn’t place the prop beside the character. Try again or edit the character alone.")}</p>
      : <p role="status">{bt("인물 옆의 빈 바닥에 소품을 놓고 있어요.", "Placing the prop on the floor beside the character.")}</p>}
    <div className="mt-3 flex flex-wrap justify-end gap-2">
      <button type="button" ref={skipButton} className="min-h-11 min-w-11 rounded-xl border border-line px-3" onClick={skip}>
        {resumeDraft && phase === "loading" && !unavailable ? bt("추가 취소", "Cancel addition")
          : resumeDraft ? bt("이어서 편집", "Continue editing")
          : unavailable || phase === "blocked" ? bt("장면으로 이동", "Continue to scene") : bt("인물만 편집", "Edit character only")}
      </button>
      {phase === "review" && !unavailable && !target?.placed && status !== "placed" && (
        <button type="button" disabled={!ready}
          className="min-h-11 min-w-11 rounded-xl bg-accent-soft px-3 font-semibold text-accent disabled:opacity-60"
          onClick={() => {
            skipButton.current?.focus({ preventScroll: true });
            setPhase("loading");
          }}>{bt("인물 옆에 추가", "Add beside character")}</button>
      )}
      {(unavailable ? Boolean(onRetryLead && target) : phase === "failed") && (
        <button type="button" className="min-h-11 min-w-11 rounded-xl bg-accent-soft px-3 font-semibold text-accent" onClick={() => {
          skipButton.current?.focus({ preventScroll: true });
          if (unavailable && target) onRetryLead?.(target.lead.runtimeKey);
          if (phase !== "review") setPhase("loading");
        }}>{unavailable ? bt("인물 다시 불러오기", "Reload character") : bt("다시 시도", "Retry")}</button>
      )}
    </div>
  </dialog>;
}
