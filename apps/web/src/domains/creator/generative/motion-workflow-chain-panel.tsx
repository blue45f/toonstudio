import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { initialMotionFields, motionOperation } from "./motion-production-contract";
import type { MotionProductionRuntime } from "./motion-production-context";
import type { MotionProductionManager } from "./motion-production-manager";
import type { MotionWorkflowDocument } from "./motion-workflow";
import { reviewMotionChain, runMotionChain, type MotionChainReview } from "./motion-workflow-chain";

const BUTTON = "inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
interface Props {
  graph: MotionWorkflowDocument;
  target: string;
  scope: string;
  manager: MotionProductionManager;
  runtime: MotionProductionRuntime;
  captureStored: () => () => Promise<MotionWorkflowDocument | null>;
  disabled: boolean;
  runLocal: (action: () => Promise<void>) => Promise<void>;
}

export function MotionWorkflowChain({ graph, target, scope, manager, runtime, disabled, captureStored, runLocal }: Props) {
  const t = useBilingual("studio.motion.workflow.chain");
  const host = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  const [preview, setPreview] = useState<{ review: MotionChainReview; stored: ReturnType<Props["captureStored"]> } | null>(null);
  const [approved, setApproved] = useState<string[]>([]);
  const [stepIndex, setStepIndex] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const current = () => runtime.current() && Boolean(host.current?.isConnected)
    && !host.current?.closest("[hidden]") && document.visibilityState !== "hidden";
  useEffect(() => {
    const tab = host.current?.closest('[role="tabpanel"]');
    const stop = () => active.current?.abort();
    const leave = () => {
      if (tab?.hasAttribute("hidden") || document.visibilityState === "hidden") {
        stop(); setPreview(null); setApproved([]);
      }
    };
    const observer = new MutationObserver(leave);
    if (tab) observer.observe(tab, { attributeFilter: ["hidden"] });
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", stop);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", leave);
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, []);
  const perform = (launch: boolean) => runLocal(async () => {
    if (active.current || !current()) return;
    const controller = new AbortController();
    active.current = controller;
    setPreview(null); setApproved([]); setNotice("");
    try {
      const stored = launch && preview ? preview.stored : captureStored();
      const boundary = { graph, target, scope, stored, current, manager, readState: runtime.readWorkflowState, bind: runtime.bindWorkflowReference };
      if (!launch) {
        const review = await reviewMotionChain(boundary, controller.signal);
        if (current()) setPreview({ review, stored });
      } else if (preview) {
        setStepIndex(0);
        await runMotionChain(boundary, { review: preview.review, approvedNodeIds: approved,
          maxSubmissions: preview.review.newIds.length, signal: controller.signal, progress: setStepIndex });
        if (current()) setNotice(t("영상 원본을 모두 보관했어요. 내보내기는 직접 선택해 주세요.", "All video originals are stored. Choose export separately."));
      }
    } catch (cause) {
      if (!controller.signal.aborted) throw cause;
      if (host.current && runtime.current()) setNotice(t("연속 실행을 중지했어요. 이미 접수된 작업은 공급자에서 계속될 수 있어요.", "Sequence stopped. Submitted tasks may continue at the provider."));
    } finally {
      active.current = null;
      if (host.current) setStepIndex(null);
    }
  });
  return <div ref={host} className="min-w-0 space-y-3 rounded-xl border border-line p-3 text-sm">
    <h4 className="font-semibold">{t("영상 연속 실행", "Video sequence")}</h4>
    <p>{t("이 탭에서만 다음 작업을 이어갑니다. 탭을 떠나면 멈추며 기존 작업은 다음 검토에서 다시 접수하지 않아요.", "Runs in this tab only. Leaving stops the sequence. Review again to resume existing tasks without resubmitting.")}</p>
    {stepIndex === null && !preview && <button type="button" className={BUTTON} disabled={disabled} onClick={() => void perform(false)}>
      {t("연속 실행 검토", "Review sequence")}</button>}
    {preview && <fieldset className="min-w-0 space-y-2" disabled={disabled}>
      <legend className="font-semibold">{t("신규 유료 요청 상한", "Maximum new paid requests")} · {preview.review.newIds.length}</legend>
      <p>{t("표시한 기본 설정으로 실행합니다. 각 요청은 본인 PixVerse 계정에 청구되며 금액 상한은 없습니다.", "Uses the displayed defaults. Each request may bill your PixVerse account. There is no monetary cap.")}</p>
      {preview.review.steps.map((step, index) => {
        const operation = motionOperation(step.operation);
        const defaults = initialMotionFields(step.operation);
        return <div key={step.id} className="space-y-1 break-words rounded-xl bg-card p-3">
          <strong>{index + 1}. {graph.nodes.find((node) => node.id === step.id)?.label} · {t(operation.ko, operation.en)}</strong>
          {step.prompt && <p className="whitespace-pre-wrap">{step.prompt}</p>}
          {step.sourceId && <p>{t("바로 앞 단계의 보관 원본 사용", "Uses the stored original from the previous step")}</p>}
          {step.jobId ? <p>{t("기존 작업 확인", "Check existing job")} · {step.providerId}</p> : <>
            <p>{operation.fields.filter((field) => defaults[field.name]).map((field) =>
              t(field.ko, field.en) + " " + (defaults[field.name] === "false" ? t("꺼짐", "Off") : defaults[field.name])).join(" · ")}</p>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={approved.includes(step.id)} onChange={(event) => {
                const checked = event.target.checked;
                setApproved((ids) => checked ? [...ids, step.id] : ids.filter((item) => item !== step.id));
              }} />
              {index + 1}{t("단계 비용 승인", " · Approve this step's charge")}
            </label>
          </>}
        </div>;
      })}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={!preview.review.newIds.every((id) => approved.includes(id))}
          onClick={() => void perform(true)}>{preview.review.newIds.length ? t("승인한 순서로 실행", "Run approved sequence") : t("기존 작업 이어 확인", "Resume existing tasks")}</button>
        <button type="button" className={BUTTON} onClick={() => { setPreview(null); setApproved([]); }}>{t("검토 닫기", "Close review")}</button>
      </div>
    </fieldset>}
    {stepIndex !== null && <button type="button" className={BUTTON} onClick={() => active.current?.abort()}>{t("연속 실행 중지", "Stop sequence")}</button>}
    <p role="status">{stepIndex === null ? notice : (stepIndex + 1) + t("단계 확인 중", " · Checking step")}</p>
  </div>;
}
