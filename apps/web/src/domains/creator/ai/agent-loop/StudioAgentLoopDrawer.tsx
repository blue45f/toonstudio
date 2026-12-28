import { CheckCircle2, Layers, Play, Plus, RotateCcw, ShieldAlert, SkipForward, Square, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { PageState } from "../../project/page-state";
import type { StudioAiAssistToolId } from "../studio-ai-assist-ux";
import type { StudioAiComicDirectorApiClient } from "../studio-ai-comic-director-api";
import type { StoryboardAssemblyMode } from "../storyboard-canvas-assembler";
import { createStudioAgentAccountTransport } from "./studio-agent-account-transport";
import {
  appendTextDraftStep,
  buildDefaultStudioAgentPlan,
  createStudioAgentPlanRunner,
  setPlanMaxCredits,
  setStepConsent,
  type StudioAgentLoopPhase,
  type StudioAgentPlan,
  type StudioAgentPlanStep,
  type StudioAgentToolTransport,
} from "./studio-agent-plan-runner";
import {
  studioAgentReceiptStore,
  type StudioAgentReceiptStore,
} from "./studio-agent-receipt-store";
import {
  appendStoryboardAssemblyStep,
  extractStoryboardResult,
  stageAssembledPageInSessionStorage,
  updateStoryboardStepMode,
  type StoryboardStepContextDeps,
} from "./studio-agent-storyboard-step";
import { RISK_CLASS_BADGE_KO, type StudioAgentToolRiskClass } from "./studio-agent-tool-registry";
import {
  StudioAgentStepPreviewBody,
  StudioGeneratedDraftReviewBox,
  StudioStoryboardRollbackBanner,
} from "./StudioDraftToCanvasPreviewCard";

import { cn } from "@/shared/lib/utils";

export interface StudioAgentLoopDrawerProps {
  readonly prompt: string;
  readonly activeTool: StudioAiAssistToolId;
  readonly imageConfigured: boolean;
  readonly freeImageConfigured?: boolean;
  readonly freeReferenceImageConfigured?: boolean;
  readonly textConfigured: boolean;
  readonly connectionLabel: string;
  readonly connectionOk: boolean;
  readonly directorApi?: StudioAiComicDirectorApiClient;
  readonly creditBalance?: number | null;
  readonly activePage?: PageState | null;
  readonly onPrepareActivePage?: (expectedPageId: string | null) => PageState | null;
  readonly onCommitAssembledPage?: (page: PageState, expectedPage: PageState) => boolean | void;
  readonly storyboardContext?: StoryboardStepContextDeps;
  readonly transport?: StudioAgentToolTransport;
  readonly receiptStore?: StudioAgentReceiptStore;
  readonly ownerKey?: string;
  readonly onClose: () => void;
}

interface StoryboardCommitRollbackState {
  readonly stepId: string;
  readonly previousPageSnapshot: PageState;
  readonly assembledPageSnapshot: PageState;
  readonly commitCanvas?: StudioAgentLoopDrawerProps["onCommitAssembledPage"];
  readonly addedFrameCount: number;
  readonly target: "canvas" | "session-storage";
}

const PHASE_LABEL_KO: Readonly<Record<StudioAgentLoopPhase, string>> = {
  idle: "대기",
  planning: "계획 중",
  "awaiting-approval": "승인 대기",
  executing: "실행 중",
  verifying: "검증 중",
  done: "완료",
  blocked: "차단/중단",
  conflict: "충돌 감지",
};

const RISK_BADGE_CLASS: Readonly<Record<StudioAgentToolRiskClass, string>> = {
  "read-only": "bg-raised text-fg-2",
  "local-mutation": "bg-accent/15 text-accent",
  "remote-billable": "bg-warn/15 text-warn",
};

export function StudioAgentLoopDrawer({
  prompt,
  activeTool,
  imageConfigured,
  freeImageConfigured,
  freeReferenceImageConfigured,
  textConfigured,
  connectionLabel,
  connectionOk,
  directorApi,
  creditBalance = null,
  activePage = null,
  onPrepareActivePage,
  onCommitAssembledPage,
  storyboardContext,
  transport: injectedTransport,
  receiptStore: injectedReceiptStore,
  ownerKey = "guest",
  onClose,
}: StudioAgentLoopDrawerProps) {
  const buildInitialPlan = useCallback(
    () =>
      buildDefaultStudioAgentPlan({
        prompt,
        activeTool,
        imageConfigured,
        freeImageConfigured,
        freeReferenceImageConfigured,
        textConfigured,
        connectionLabel,
        connectionOk,
        creditBalance,
      }),
    [
      activeTool,
      connectionLabel,
      connectionOk,
      creditBalance,
      freeImageConfigured,
      freeReferenceImageConfigured,
      imageConfigured,
      prompt,
      textConfigured,
    ],
  );

  const [plan, setPlan] = useState<StudioAgentPlan>(buildInitialPlan);
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [receiptCount, setReceiptCount] = useState<number>(0);
  const [rollbackState, setRollbackState] = useState<StoryboardCommitRollbackState | null>(null);
  const [handoffNoticeKo, setHandoffNoticeKo] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activePageRef = useRef<PageState | null>(activePage);
  activePageRef.current = activePage;
  const preparedActivePageRef = useRef<PageState | null>(null);

  const store = injectedReceiptStore ?? studioAgentReceiptStore;
  const transport = useMemo(
    () =>
      injectedTransport
      ?? createStudioAgentAccountTransport({
        directorApi,
        getActivePage: () => preparedActivePageRef.current ?? activePageRef.current,
        storyboardContext,
      }),
    [directorApi, injectedTransport, storyboardContext],
  );
  const runner = useMemo(
    () => createStudioAgentPlanRunner({ transport, receiptStore: store, ownerKey }),
    [ownerKey, store, transport],
  );

  const refreshReceiptCount = useCallback(async () => {
    try {
      const items = await store.list({ ownerKey, limit: 100 });
      setReceiptCount(items.length);
    } catch {
      // 로컬 저장소 미초기화 상태에서는 개수를 0으로 둔다.
    }
  }, [ownerKey, store]);

  useEffect(() => {
    void refreshReceiptCount();
  }, [refreshReceiptCount]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const externalSteps = plan.steps.filter((step) => step.consentRequired);
  const billableSteps = plan.steps.filter((step) => step.riskClass === "remote-billable");
  const hasExternalStep = externalSteps.length > 0;
  const hasBillableStep = billableSteps.length > 0;
  const allExternalConsented = externalSteps.every((step) => step.consentGranted);
  const consentLabel = externalSteps[0]?.consentSummaryKo ?? "원고 요약을 선택한 AI로 보내는 데 동의해요 (학습 미사용)";

  const runAction = async (step: StudioAgentPlanStep, mode: "preview" | "execute") => {
    if (busyStepId) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyStepId(step.id);
    setPlan((current) => ({ ...current, phase: mode === "preview" ? "planning" : "executing" }));
    try {
      if (mode === "execute" && step.toolName === "studio.local.assemble_storyboard_cuts") {
        preparedActivePageRef.current = onPrepareActivePage?.(activePageRef.current?.id ?? null) ?? null;
      }
      const next =
        mode === "preview"
          ? await runner.previewStep(plan, step.id, controller.signal)
          : await runner.executeStep(plan, step.id, controller.signal);
      setPlan(next);
      if (!controller.signal.aborted && abortRef.current === controller
        && mode === "execute" && step.toolName === "studio.local.assemble_storyboard_cuts") {
        const updatedStep = next.steps.find((item) => item.id === step.id);
        const assembly =
          updatedStep && (updatedStep.status === "verified" || updatedStep.status === "executed")
            ? extractStoryboardResult(updatedStep.resultOutput)
            : null;
        if (assembly) {
          if (onCommitAssembledPage) {
            const committed = onCommitAssembledPage(assembly.nextPage, assembly.previousPageSnapshot);
            if (committed === false) {
              const retryMessageKo =
                "현재 캔버스에 콘티를 반영하지 못했어요. 편집 잠금, 열린 페이지 또는 이후 편집 내용을 확인한 뒤 다시 실행해 주세요.";
              setPlan((current) => ({
                ...current,
                phase: "awaiting-approval",
                noticeKo: retryMessageKo,
                steps: current.steps.map((item) =>
                  item.id === step.id
                    ? {
                        ...item,
                        status: "failed",
                        verificationStatus: "unverified",
                        outputDigest: null,
                        resultOutput: null,
                        resultSummaryKo: retryMessageKo,
                        errorCode: "canvas_commit_rejected",
                      }
                    : item,
                ),
              }));
              setHandoffNoticeKo(retryMessageKo);
            } else {
              setRollbackState({
                stepId: step.id,
                previousPageSnapshot: assembly.previousPageSnapshot,
                assembledPageSnapshot: assembly.nextPage,
                addedFrameCount: assembly.addedFrameCount,
                commitCanvas: onCommitAssembledPage,
                target: "canvas",
              });
              setHandoffNoticeKo(
                `콘티 ${assembly.addedFrameCount}컷을 현재 캔버스에 반영했어요. 직전 상태로 바로 되돌릴 수 있어요.`,
              );
            }
          } else {
            const staged = stageAssembledPageInSessionStorage(assembly.nextPage);
            setRollbackState({
              stepId: step.id,
              previousPageSnapshot: assembly.previousPageSnapshot,
              assembledPageSnapshot: assembly.nextPage,
              addedFrameCount: assembly.addedFrameCount,
              target: "session-storage",
            });
            setHandoffNoticeKo(
              staged
                ? `콘티 ${assembly.addedFrameCount}컷을 캔버스 전달 슬롯(sessionStorage)에 저장했어요. 캔버스에서 바로 이어받을 수 있어요.`
                : `콘티 ${assembly.addedFrameCount}컷 조립을 마쳤지만 브라우저 세션 저장소에 기록하지 못했어요.`,
            );
          }
        }
      }
      void refreshReceiptCount();
    } finally {
      preparedActivePageRef.current = null;
      if (abortRef.current === controller) abortRef.current = null;
      setBusyStepId(null);
    }
  };

  const handleSkip = async (stepId: string) => {
    if (busyStepId) return;
    const next = await runner.skipStep(plan, stepId);
    setPlan(next);
    void refreshReceiptCount();
  };

  const handleAbort = () => {
    abortRef.current?.abort();
  };

  const handleReset = () => {
    abortRef.current?.abort();
    setBusyStepId(null);
    setRollbackState(null);
    setHandoffNoticeKo(null);
    setPlan(buildInitialPlan());
  };

  const handleAddStoryboardAssembly = (scriptOverride?: string) => {
    const latestDraft = [...plan.steps]
      .reverse()
      .find((item) => item.generatedText)?.generatedText;
    const sourceScript = (scriptOverride ?? latestDraft ?? prompt).trim();
    if (!sourceScript) {
      setHandoffNoticeKo("조립할 장면 대본이나 한 줄 지시를 먼저 입력해 주세요.");
      return;
    }
    setHandoffNoticeKo(null);
    setPlan((current) =>
      appendStoryboardAssemblyStep(current, {
        scriptText: sourceScript,
        canvasWidth: activePage?.canvasW,
      }),
    );
  };

  const handleChangeStoryboardMode = (stepId: string, mode: StoryboardAssemblyMode) => {
    if (busyStepId) return;
    setPlan((current) => updateStoryboardStepMode(current, stepId, mode));
  };

  const handleRollbackAssembledPage = () => {
    if (!rollbackState) return;
    if (rollbackState.target === "canvas") {
      if (activePage?.id !== rollbackState.previousPageSnapshot.id) {
        setHandoffNoticeKo("조립한 페이지가 아닌 다른 페이지가 열려 있어요. 조립한 페이지로 이동한 뒤 되돌려 주세요.");
        return;
      }
      if (rollbackState.commitCanvas) {
        const restored = rollbackState.commitCanvas(rollbackState.previousPageSnapshot, rollbackState.assembledPageSnapshot);
        if (restored === false) {
          setHandoffNoticeKo(
            "직전 페이지 상태로 되돌리지 못했어요. 편집 잠금, 열린 페이지 또는 이후 편집 내용을 확인해 주세요.",
          );
          return;
        }
      } else {
        stageAssembledPageInSessionStorage(rollbackState.previousPageSnapshot, { restored: true });
      }
    } else {
      stageAssembledPageInSessionStorage(rollbackState.previousPageSnapshot, { restored: true });
    }
    setRollbackState(null);
    setHandoffNoticeKo("방금 조립한 콘티를 직전 페이지 상태로 되돌렸어요.");
  };

  const handleToggleAllExternalConsent = (checked: boolean) => {
    setPlan((current) => {
      let updated = current;
      for (const step of current.steps) {
        if (step.consentRequired) {
          updated = setStepConsent(updated, step.id, checked);
        }
      }
      return updated;
    });
  };

  const handleMaxCreditsChange = (raw: string) => {
    if (raw.trim() === "") {
      setPlan((current) => setPlanMaxCredits(current, 0));
      return;
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < 0) return;
    setPlan((current) => setPlanMaxCredits(current, parsed));
  };

  const handleAddTextDraft = () => {
    if (hasExternalStep) return;
    setPlan((current) =>
      appendTextDraftStep(current, {
        sceneText: prompt,
        providerLabel: connectionLabel || "선택한 AI",
      }),
    );
  };

  const costSummaryKo = plan.maxCredits === 0
    ? "예상 호출 ₩0"
    : `상한 ${plan.maxCredits}크레딧`;

  return (
    <section
      aria-label="단계별 실행 계획"
      data-testid="studio-agent-loop-drawer"
      className="w-full max-w-lg rounded-xl border border-line bg-panel text-fg"
    >
      <div className="flex items-start justify-between gap-2 border-b border-line px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">단계별 계획 미리보기</h3>
            <span className="rounded-md bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2">
              {PHASE_LABEL_KO[plan.phase]}
            </span>
          </div>
          <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
            도구 {plan.steps.length}개 · {costSummaryKo} · 수정 전 미리보기
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="단계별 계획 닫기"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-fg-2 hover:bg-raised hover:text-fg"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {plan.blockedReasonsKo.length > 0 ? (
        <div role="alert" className="border-b border-line bg-warn/10 px-3 py-2.5 text-xs leading-relaxed text-fg [word-break:keep-all]">
          <p className="flex items-center gap-1.5 font-semibold text-warn">
            <ShieldAlert size={14} aria-hidden="true" />
            이 지시로는 계획을 실행할 수 없어요.
          </p>
          <p className="mt-1">{plan.blockedReasonsKo.join(" ")}</p>
        </div>
      ) : null}

      <p aria-live="polite" className="border-b border-line px-3 py-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {handoffNoticeKo ?? plan.noticeKo}
      </p>

      {rollbackState ? (
        <StudioStoryboardRollbackBanner
          addedFrameCount={rollbackState.addedFrameCount}
          onRollback={handleRollbackAssembledPage}
        />
      ) : null}

      {hasBillableStep ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <label className="flex min-h-11 items-center gap-2 text-xs font-semibold text-fg [word-break:keep-all]">
            <span>maxCredits 상한</span>
            <input
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              aria-label="최대 크레딧 상한"
              value={plan.maxCredits}
              onChange={(event) => handleMaxCreditsChange(event.target.value)}
              className="min-h-11 w-24 rounded-lg border border-line bg-canvas px-2 text-xs text-fg tabular-nums outline-none focus:border-accent"
            />
          </label>
          <span className="text-xs text-fg-3 [word-break:keep-all]">
            {plan.creditBalance !== null ? `보유 ${plan.creditBalance} C · ` : ""}
            추정치는 단가 확정이 아니며 서버가 최종 집행해요.
          </span>
        </div>
      ) : null}

      {hasExternalStep ? (
        <label className="flex min-h-11 cursor-pointer items-start gap-2 border-b border-line px-3 py-2.5 text-xs leading-relaxed text-fg [word-break:keep-all]">
          <input
            type="checkbox"
            checked={allExternalConsented}
            onChange={(event) => handleToggleAllExternalConsent(event.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-accent"
          />
          <span>{consentLabel}</span>
        </label>
      ) : null}

      {plan.steps.length > 0 ? (
        <ul className="divide-y divide-line" aria-label="계획 단계 목록">
          {plan.steps.map((step) => {
            const isBusy = busyStepId === step.id;
            const resolved = step.status === "verified" || step.status === "executed" || step.status === "skipped";
            const needsPreview = (step.riskClass === "local-mutation" || step.riskClass === "remote-billable") && !step.dryRunPreview;
            const consentBlocked = step.consentRequired && !step.consentGranted;
            const creditBlocked = step.riskClass === "remote-billable" && ((step.paidCallRequired && step.maxCredits === 0) || step.estimatedCredits > step.maxCredits);
            const runDisabled = Boolean(busyStepId) || resolved || plan.phase === "conflict" || (!needsPreview && (consentBlocked || creditBlocked));

            return (
              <li key={step.id} className="px-3 py-2.5" data-step-tool={step.toolName} data-step-status={step.status}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-semibold", RISK_BADGE_CLASS[step.riskClass])}>
                    {RISK_CLASS_BADGE_KO[step.riskClass]}
                  </span>
                  <span className="text-xs font-bold text-fg [word-break:keep-all]">{step.labelKo}</span>
                  <span className="text-xs text-fg-3 [word-break:keep-all]">· {step.targetLabelKo}</span>
                </div>

                {step.dryRunPreview ? (
                  <StudioAgentStepPreviewBody
                    toolName={step.toolName}
                    dryRunPreview={step.dryRunPreview}
                    mode={step.args.mode === "replace" ? "replace" : "append"}
                    onChangeMode={
                      resolved ? undefined : (nextMode) => handleChangeStoryboardMode(step.id, nextMode)
                    }
                    disabled={Boolean(busyStepId) || resolved}
                  />
                ) : null}

                {step.generatedText ? (
                  <StudioGeneratedDraftReviewBox
                    generatedText={step.generatedText}
                    onAssembleFromDraft={(draftText) => handleAddStoryboardAssembly(draftText)}
                    disabled={Boolean(busyStepId)}
                  />
                ) : null}

                {step.resultSummaryKo && step.status !== "previewed" ? (
                  <p className={cn("mt-1.5 flex items-center gap-1 text-xs [word-break:keep-all]", step.status === "conflict" || step.status === "failed" || step.status === "blocked" ? "text-warn" : step.status === "verified" ? "text-good" : "text-fg-2")}>
                    {step.status === "verified" ? <CheckCircle2 size={13} aria-hidden="true" /> : null}
                    <span>{step.resultSummaryKo}</span>
                  </p>
                ) : null}

                {step.conflictInfo ? (
                  <p className="mt-1 text-xs font-semibold text-warn [word-break:keep-all]">
                    {step.conflictInfo.summaryKo}
                  </p>
                ) : null}

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {needsPreview ? (
                    <button
                      type="button"
                      disabled={Boolean(busyStepId) || resolved}
                      onClick={() => void runAction(step, "preview")}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-raised px-3 text-xs font-semibold text-fg hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isBusy ? "점검 중..." : "미리보기"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={runDisabled || needsPreview}
                    onClick={() => void runAction(step, "execute")}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Play size={12} aria-hidden="true" />
                    {isBusy && !needsPreview ? "실행 중..." : "실행"}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyStepId) || resolved}
                    onClick={() => void handleSkip(step.id)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-raised px-3 text-xs font-semibold text-fg-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <SkipForward size={12} aria-hidden="true" />
                    건너뛰기
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2">
        <span className="text-xs text-fg-3 [word-break:keep-all]">
          영수증 {receiptCount}건 저장됨 · 비밀값·원문 제외
        </span>
        <div className="flex flex-wrap gap-1.5">
          {plan.phase !== "blocked" ? (
            <button
              type="button"
              disabled={Boolean(busyStepId)}
              onClick={() => handleAddStoryboardAssembly()}
              data-testid="studio-agent-add-storyboard-button"
              className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-raised px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:text-fg disabled:opacity-50"
            >
              <Layers size={13} aria-hidden="true" />
              콘티 컷 조립 추가
            </button>
          ) : null}
          {textConfigured && !hasExternalStep && plan.phase !== "blocked" ? (
            <button
              type="button"
              disabled={Boolean(busyStepId)}
              onClick={handleAddTextDraft}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-raised px-2.5 text-xs font-semibold text-fg-2 hover:text-fg disabled:opacity-50"
            >
              <Plus size={13} aria-hidden="true" />
              텍스트 초안 추가
            </button>
          ) : null}
          {busyStepId ? (
            <button
              type="button"
              onClick={handleAbort}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-warn/15 px-3 text-xs font-semibold text-warn"
            >
              <Square size={12} aria-hidden="true" />
              중단
            </button>
          ) : (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-raised px-2.5 text-xs font-semibold text-fg-2 hover:text-fg"
            >
              <RotateCcw size={12} aria-hidden="true" />
              다시 계획
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
