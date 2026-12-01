import {
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
// 콘티→그림 변환(장면 구성 제안) 패널 — 시나리오/대사 텍스트를 넣으면 구도·카메라앵글·인물배치
// 제안을 받는다. 완전한 "글→그림 자동생성"은 배경 생성 기능과 중복되므로 의도적으로 텍스트 조언
// 어시스트로 좁혔다(studio-ai-client.ts suggestSceneComposition 문서 참고).
//
// 배경 생성/자동 채색과 달리 **자기완결형**이다(prompt/busy/error/결과를 이 컴포넌트가 직접
// useState로 소유) — 결과가 이미지가 아니라 텍스트라 AI 생성형 콘텐츠 최초 사용 고지(이미지·AI
// 배지 전제)의 대상이 아니고, 캔버스 상태(addEl/patchEl)에도 개입하지 않아 부모와 공유할 상태가
// 없다(StudioLineCleanupPanel과 같은 "얇은 자체 완결 패널" 부류) — 이 판단의 근거는
// docs/studio-ai-assist-integration.md §5에 있다.
import { Clapperboard, Copy, Loader2, StickyNote, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AnswerTuningControls } from "./AnswerTuningControls";
import { DEFAULT_ANSWER_TUNING, type AnswerTuning } from "./answer-tuning";
import {
  suggestSceneComposition,
  studioTextAiTransportForOperation,
  type StudioAiErrorCode,
  type StudioAiResult,
  type StudioAiSettings,
  type StudioTextAiProvenance,
  type StudioTextAiTransport,
} from "./studio-ai-client";

import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { StudioAiConnectionBadge } from "./StudioAiConnectionBadge";
import { buildLocalSceneCompositionSuggestion } from "./studio-ai-composition-suggestion";
import { reducedMotion } from "@/shared/hooks/use-in-view";

export interface StudioAiCompositionOperationSettlement {
  operationId: string;
  result: StudioAiResult<unknown>;
  textProvenance?: StudioTextAiProvenance;
  aborted?: boolean;
}

export function StudioAiCompositionPanel({
  settings,
  transport,
  configured,
  sceneText,
  onSceneTextChange,
  activePageId,
  activePageLabel,
  onInsertAsNote,
  onOperationStart,
  onOperationSettled,
}: {
  settings: StudioAiSettings;
  transport?: StudioTextAiTransport;
  configured: boolean;
  /** Controlled scene draft (parent may inject presets). */
  sceneText?: string;
  onSceneTextChange?: (value: string) => void;
  /** 요청 시작 시점의 대상 컷 ID. 컷을 옮겨도 메모 적용 대상이 바뀌지 않는다. */
  activePageId?: string;
  activePageLabel?: string;
  /** 제안 텍스트를 캔버스에 메모(텍스트 요소)로 추가하고 싶을 때만 넘긴다 — 선택 사항. */
  onInsertAsNote?: (text: string, targetPageId?: string) => void;
  /** 중앙 provenance가 실제 네트워크 요청 전에 pending을 남길 수 있게 한다. */
  onOperationStart?: (prompt: string) => string;
  /** 결과 본문·원문 오류 대신 구조화 결과와 안전한 실제 공급자 정보만 전달한다. */
  onOperationSettled?: (settlement: StudioAiCompositionOperationSettlement) => void;
}) {
  const [localSceneText, setLocalSceneText] = useState("");
  const sceneTextValue = sceneText ?? localSceneText;
  const setSceneTextValue = onSceneTextChange ?? setLocalSceneText;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{
    code: StudioAiErrorCode;
    message: string;
  } | null>(null);
  const [completedSuggestion, setCompletedSuggestion] = useState<{
    readonly text: string;
    readonly page: { readonly id: string; readonly label?: string } | null;
  } | null>(null);
  const suggestion = completedSuggestion?.text ?? null;
  const lockedPage = completedSuggestion?.page ?? null;
  // 답변 조절값은 suggestSceneComposition이 시스템 지시문·temperature·maxTokens에 반영한다.
  const [answerTuning, setAnswerTuning] = useState<AnswerTuning>(DEFAULT_ANSWER_TUNING);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const activeRequestRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
  }, []);
  // 팔레트·대사 패널과 동일 — 결과·에러가 팝오버 fold 아래에 생기지 않게 도착 시 nearest 스크롤.
  const feedbackRef = useRef<HTMLDivElement | null>(null);
  const hasFeedback = Boolean(suggestion || failure);
  useEffect(() => {
    if (hasFeedback) feedbackRef.current?.scrollIntoView?.({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
  }, [hasFeedback]);

  const run = async () => {
    const prompt = sceneTextValue.trim();
    if (activeRequestRef.current || !configured || !prompt) return;
    const controller = new AbortController();
    const signal = transport?.signal
      ? AbortSignal.any([transport.signal, controller.signal])
      : controller.signal;
    activeRequestRef.current = controller;
    const page = activePageId ? { id: activePageId, label: activePageLabel } : null;
    setBusy(true);
    setFailure(null);
    setCopyState("idle");
    try {
      const operationId = onOperationStart?.(prompt);
      const requestTransport: StudioTextAiTransport = { ...(transport ?? { mode: "byok" }), signal };
      const operationTransport = operationId
        ? studioTextAiTransportForOperation(requestTransport, operationId)
        : requestTransport;
      const result = await suggestSceneComposition(settings, prompt, operationTransport, answerTuning);
      if (signal.aborted) {
        if (operationId) {
          onOperationSettled?.({
            operationId,
            result: { ok: false, code: "network_error", error: "요청을 취소했어요." },
            aborted: true,
          });
        }
        return;
      }
      if (operationId) {
        onOperationSettled?.({
          operationId,
          result,
          ...(result.ok ? { textProvenance: result.data.textProvenance } : {}),
        });
      }
      if (result.ok) {
        setCopyState("idle");
        setCompletedSuggestion({ text: result.data.suggestion, page });
      } else {
        setFailure({ code: result.code, message: result.error });
      }
    } finally {
      if (activeRequestRef.current === controller) {
        activeRequestRef.current = null;
        setBusy(false);
      }
    }
  };

  const cancelRun = () => {
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
    setBusy(false);
  };

  const runLocalFallback = () => {
    const prompt = sceneTextValue.trim();
    if (busy || !prompt) return;
    const page = activePageId ? { id: activePageId, label: activePageLabel } : null;
    setFailure(null);
    setCopyState("idle");
    setCompletedSuggestion({ text: buildLocalSceneCompositionSuggestion(prompt), page });
  };

  const switchedAwayFromLockedPage = Boolean(
    lockedPage && activePageId && lockedPage.id !== activePageId,
  );

  const copySuggestion = async () => {
    if (!suggestion) return;
    try {
      await navigator.clipboard.writeText(suggestion);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel/50 p-3">
      <div className="flex items-center gap-1.5 text-sm font-medium text-fg">
        <Clapperboard size={14} />
        {translateCurrentStaticSourceText("domains.creator.ai.StudioAiCompositionPanel", "ko", "장면 구성 제안 (콘티→그림 보조)")} <StudioAiConnectionBadge configured={configured} /></div>

      {!configured ? (
        <AiRecoveryNotice
          code="not_configured"
          message="장면 초안은 먼저 작성할 수 있어요. 로그인해 자동 무료 AI를 사용하거나 통합 AI 설정에서 개인 무료 키를 연결하세요."
          compact
        />
      ) : null}

      <textarea
        value={sceneTextValue}
        onChange={(e) => setSceneTextValue(e.target.value.slice(0, 800))}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && configured) void run();
        }}
        placeholder={translateCurrentStaticSourceText("domains.creator.ai.StudioAiCompositionPanel", "ko", "예: 주인공이 교실 문을 벌컥 열고 들어와 반 아이들과 눈이 마주친다. &quot;나 전학왔어.&quot;")}
        rows={3}
        disabled={busy}
        className="min-h-[4.5rem] w-full resize-none rounded-lg border border-line bg-panel px-2.5 py-2 text-[0.68rem] leading-snug text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent focus:ring-1 focus:ring-accent/30 disabled:opacity-60"
      />

      <AnswerTuningControls value={answerTuning} onChange={setAnswerTuning} disabled={busy} density="compact" />

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => void run()}
          disabled={!configured || busy || !sceneTextValue.trim()}
          title={!configured ? "로그인하거나 무료 AI 경로를 연결하면 실행할 수 있어요." : undefined}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-sm font-bold text-on-accent transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" /> : <Clapperboard size={14} />}
          {busy ? "구상하는 중…" : "구도 제안 받기"}
        </button>
        {busy ? (
          <button
            type="button"
            data-testid="composition-cancel-btn"
            onClick={cancelRun}
            className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-medium text-fg transition-colors hover:bg-raised"
          >
            <X size={13} aria-hidden="true" />
            취소
          </button>
        ) : null}
        <button
          type="button"
          onClick={runLocalFallback}
          disabled={busy || !sceneTextValue.trim()}
          className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-medium text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-60"
        >
          기본 연출 구도 즉시 제안
        </button>
      </div>

      <div ref={feedbackRef}>
        {failure ? (
          <AiRecoveryNotice
            code={failure.code}
            message={failure.message}
            onRetry={() => void run()}
            compact
          />
        ) : null}

        {suggestion && (
          <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-card/70 p-2">
            {switchedAwayFromLockedPage && lockedPage ? (
              <p
                role="status"
                data-testid="composition-target-lock-banner"
                className="rounded-md border border-accent/40 bg-accent-soft/40 px-2 py-1 text-[0.63rem] font-semibold text-fg [word-break:keep-all]"
              >
                다른 컷으로 이동했지만 메모 적용 대상은 원래{" "}
                <strong>{lockedPage.label ?? "원본 컷"}</strong>에 고정되어 있어요.
              </p>
            ) : null}
            <p className="whitespace-pre-wrap text-[0.68rem] leading-relaxed text-fg-2">{suggestion}</p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void copySuggestion()}
                className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line bg-panel px-2 text-[0.63rem] font-medium text-fg-2 transition-colors hover:bg-raised"
              >
                <Copy size={11} />{" "}
                {copyState === "copied"
                  ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiCompositionPanel", "ko", "복사됨")
                  : copyState === "failed"
                    ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiCompositionPanel", "ko", "복사 실패")
                    : translateCurrentStaticSourceText("domains.creator.ai.StudioAiCompositionPanel", "ko", "복사")}
              </button>
              <span className="sr-only" role="status" aria-live="polite">
                {copyState === "copied"
                  ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiCompositionPanel", "ko", "클립보드에 복사했어요.")
                  : copyState === "failed"
                    ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiCompositionPanel", "ko", "복사하지 못했어요. 텍스트를 직접 선택해 주세요.")
                    : ""}
              </span>
              {onInsertAsNote && (
                <button
                  type="button"
                  onClick={() => onInsertAsNote(suggestion, lockedPage?.id)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line bg-panel px-2 text-[0.63rem] font-medium text-fg-2 transition-colors hover:bg-raised"
                >
                  <StickyNote size={11} />{" "}
                  {switchedAwayFromLockedPage && lockedPage?.label
                    ? `원래 ${lockedPage.label}에 메모로 추가`
                    : translateCurrentStaticSourceText("domains.creator.ai.StudioAiCompositionPanel", "ko", "캔버스에 메모로 추가")}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <p className="text-[0.6rem] leading-relaxed text-fg-3">
        {translateCurrentStaticSourceText("domains.creator.ai.StudioAiCompositionPanel", "ko", "그림을 자동으로 만들진 않아요. 구도, 카메라앵글, 인물 배치 아이디어만 텍스트로 제안해요.")}</p>
    </div>
  );
}
