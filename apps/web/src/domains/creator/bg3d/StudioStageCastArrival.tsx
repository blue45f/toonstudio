"use no memo";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { placeStageGuests } from "./studio-stage-guest-placement";

import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import type { StudioCharacterStageCast } from "../contracts/studio-character-stage-cast";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type CastHost = StudioStageSpawnerHostLike & {
  readonly isRestoringScene?: boolean;
  readonly isUploadingModel?: boolean;
  readonly readinessState?: { readonly phase?: string };
  readonly engineRuntime?: { readonly plan?: { readonly status?: string } };
};

/** 전환한 장면에서 한 번만 실행한다. 이후 사용자가 상대역 추가를 취소해도 다시 불러오지 않는다. */
export function StudioStageCastArrival({ host, cast, leadId, onRetryLead }: {
  host: CastHost; cast?: StudioCharacterStageCast; leadId: string;
  onRetryLead?: (runtimeKey: string) => void;
}) {
  const bt = useBilingual("StudioStageCastArrival");
  const modal = useRef<HTMLDialogElement>(null);
  const job = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<"loading" | "failed" | "done">("loading");
  const lead = host.sharedCharacters?.find(actor => actor.elementId === leadId);
  const status = lead && host.sharedCharacterStatuses?.[lead.runtimeKey];
  const ready = status === "ready" && !host.isRestoringScene && !host.isUploadingModel;
  const skip = () => {
    job.current?.abort();
    setPhase("done");
  };
  // 렌더러 전환 안내를 조작할 수 있도록 엔진 준비 전에는 모달과 제한 시간을 시작하지 않는다.
  const paused = (host.readinessState?.phase ?? "ready") !== "ready"
    || (host.engineRuntime?.plan?.status ?? "available") !== "available";
  const hidden = phase === "done" || paused;
  const leadError = status === "unavailable";
  const waiting = Boolean(cast) && !paused && !leadError && phase === "loading";
  useLayoutEffect(() => {
    if (hidden) return;
    const dialog = modal.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [hidden]);

  // 공유 주연과 카메라 복원이 끝난 뒤에만 가져온다. 가져오기 자체가 바꾸는
  // 업로드 상태와 화면 갱신으로 같은 일괄 작업을 다시 시작하거나 취소하지 않는다.
  useEffect(() => {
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
  }, [waiting, leadId]);
  useEffect(() => {
    if (!waiting || job.current || !ready || !cast) return;
    const controller = new AbortController();
    job.current = controller;
    const finish = (ok: boolean) => {
      if (!controller.signal.aborted) setPhase(ok ? "done" : "failed");
    };
    // 첫 마운트가 취소되면 네트워크 요청을 만들지 않는다.
    void Promise.resolve().then(() => ready && !controller.signal.aborted
      ? placeStageGuests(host, cast, leadId, controller.signal) : false)
      .then(finish, () => finish(false));
  }, [host, cast, leadId, waiting, ready]);

  if (hidden) return null;
  return <dialog ref={modal} aria-modal="true" aria-label={bt("출연진 배치", "Placing the cast")}
    data-studio-shortcut-boundary="true"
    onCancel={event => {
      event.preventDefault();
      skip();
    }}
    className="m-auto w-[min(22rem,92vw)] rounded-2xl border border-line bg-panel p-4 text-sm text-fg shadow-xl backdrop:bg-black/45 [word-break:keep-all]">
    {!cast
      ? <p role="alert">{bt("잠겨 있거나 배경에서 표현할 수 없는 항목이 있어 함께 배치할 수 없어요. 원고에서 주연을 확인해 주세요.", "The lead is locked or has unsupported features. Check the lead in the manuscript.")}</p>
      : leadError
      ? <p role="alert">{bt("주연의 3D 모델을 불러오지 못했어요. 원고에 저장한 인물은 그대로예요.", "Couldn’t load the lead model. The character is safe in the manuscript.")}</p>
      : waiting
      ? <p role="status">{bt("주연과 상대역을 한 장면에 배치하고 있어요.", "Placing the cast in the same scene.")}</p>
      : <p role="alert">{bt("상대역 배치를 마치지 못했어요. 원고에 저장한 주연은 그대로예요.", "Couldn't place the rest of the cast. Your lead is saved in the manuscript.")}</p>}
    <div className="mt-3 flex flex-wrap justify-end gap-2">
      <button type="button" className="min-h-11 min-w-11 rounded-xl border border-line px-3" onClick={skip}>
        {leadError || !cast ? bt("배경으로 이동", "Continue to scene") : bt("주연만 편집", "Edit lead only")}
      </button>
      {cast && (leadError ? Boolean(onRetryLead) : phase === "failed") && (
        <button type="button" className="min-h-11 min-w-11 rounded-xl bg-accent-soft px-3 text-accent" onClick={() => {
          if (leadError && lead) onRetryLead?.(lead.runtimeKey);
          setPhase("loading");
        }}>{leadError ? bt("주연 다시 불러오기", "Reload lead") : bt("다시 시도", "Retry")}</button>
      )}
    </div>
  </dialog>;
}
