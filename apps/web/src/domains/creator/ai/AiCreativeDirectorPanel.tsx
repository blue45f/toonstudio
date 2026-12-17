import {
  BookOpenText,
  ChevronRight,
  CircleAlert,
  Clapperboard,
  Copy,
  FileText,
  Frame,
  Languages,
  LoaderCircle,
  RotateCcw,
  SendHorizontal,
  Compass,
  Square,
  UserRound,
  Layers,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { userAiAutomaticExternalConnectionsForCapability, useUserAi } from "@/shared/ai/user-ai-store";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import {
  completeStudioServerText,
  getStudioServerAiStatus,
  studioServerAiProviderLabel,
  studioTextKeyOrder,
  type StudioServerAiProvider,
  type StudioServerAiStatus,
} from "../workspace/server-ai-client";
import {
  AI_DIRECTOR_INPUT_LIMIT,
  AI_DIRECTOR_SUGGESTIONS,
  buildAiDirectorRequest,
  findAiDirectorSuggestion,
  resolveAiDirectorAvailability,
  type AiDirectorIcon,
  type AiDirectorSuggestion,
  type AiDirectorSuggestionId,
} from "./ai-creative-director";
import {
  handoffDirectorDraftToContiStudio,
  handoffDirectorDraftToStoryLab,
  runLunaLocalSmartCoach,
  type LocalSmartCoachBrief,
} from "./ai-creative-director-local-coach";
import {
  DirectorAnswerBody,
  DirectorLocalCoachResultCard,
  DirectorStatusBadge,
  DirectorUnavailableNotice,
} from "./AiCreativeDirectorSupportCards";
import { AI_DIRECTOR_ANCHOR, LUNA_ART_BASE } from "./ai-studio-hub";
import {
  applyAnswerTuningToSystemPrompt,
  DEFAULT_ANSWER_TUNING,
  type AnswerTuning,
} from "./answer-tuning";
import {
  createStudioAiJob,
  transitionStudioAiJob,
  type StudioAiApplicationMode,
  type StudioAiJob,
  type StudioAiSkillId,
} from "../studio-ai-job";
import { AnswerTuningControls } from "./AnswerTuningControls";
import { StudioAiJobQueuePanel } from "./StudioAiJobQueuePanel";
import {
  studioSettlementFromBillingReceipt,
  type StudioGenerationSettlement,
} from "./generation-detail-model";

const SUGGESTION_ICONS: Readonly<Record<AiDirectorIcon, LucideIcon>> = {
  story: BookOpenText,
  character: UserRound,
  composition: Frame,
  direction: Clapperboard,
  translation: Languages,
};

interface DirectorAnswer {
  readonly suggestionId: AiDirectorSuggestionId;
  readonly requestIdea: string;
  readonly content: string;
  readonly provider: StudioServerAiProvider;
  readonly model: string;
}

const SUGGESTION_SKILLS: Readonly<Record<AiDirectorSuggestionId, StudioAiSkillId>> = {
  "story-expand": "story-outline",
  "character-analysis": "character-consistency",
  "scene-composition": "storyboard",
  "direction-style": "storyboard",
  localize: "localization",
};

/** 개인 키 구성이 바뀔 때마다 다시 세도록 저장소 revision을 입력으로 받는다. */
function personalTextRouteCount(revision: number): number {
  return revision < 0 ? 0 : userAiAutomaticExternalConnectionsForCapability("text").length;
}

type StatusProbe =
  | { readonly phase: "checking" }
  | { readonly phase: "ready"; readonly status: StudioServerAiStatus }
  | { readonly phase: "failed" };

function useStudioAiStatus() {
  const [probe, setProbe] = useState<StatusProbe>({ phase: "checking" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setProbe({ phase: "checking" });
    getStudioServerAiStatus(controller.signal)
      .then((status) => {
        if (!controller.signal.aborted) setProbe({ phase: "ready", status });
      })
      .catch(() => {
        if (!controller.signal.aborted) setProbe({ phase: "failed" });
      });
    return () => controller.abort();
  }, [attempt]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { probe, retry };
}

/**
 * AI 크리에이티브 디렉터 Luna. 제안 종류를 고르고 아이디어를 적으면 실제 AI 경로(등록한 내 키 → ToonStudio AI)로 요청한다.
 * ToonStudio AI와 내 키를 모두 쓸 수 없으면 요청 버튼을 막고, 로컬 스마트 코치 및 직접 이어갈 도구로 안내한다.
 */
export function AiCreativeDirectorPanel({ className }: { readonly className?: string }) {
  const bt = useBilingual("AiCreativeDirectorPanel");
  const language = useI18n((state) => state.lang);
  const navigate = useNavigate();
  const session = useSession();
  const userAi = useUserAi();
  const aiRevision = userAi.revision;
  const keyOrder = studioTextKeyOrder(userAi.configuration);
  const { probe, retry } = useStudioAiStatus();
  const [selectedId, setSelectedId] = useState<AiDirectorSuggestionId>("story-expand");
  const [answerTuning, setAnswerTuning] = useState<AnswerTuning>(DEFAULT_ANSWER_TUNING);
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<DirectorAnswer | null>(null);
  const [localCoachBrief, setLocalCoachBrief] = useState<LocalSmartCoachBrief | null>(null);
  const [localCoachBusy, setLocalCoachBusy] = useState(false);
  const [handoffError, setHandoffError] = useState("");
  const [jobs, setJobs] = useState<readonly StudioAiJob[]>([]);
  const [settlementByJobId, setSettlementByJobId] = useState<
    Readonly<Record<string, StudioGenerationSettlement | undefined>>
  >({});
  const [error, setError] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [applyCopyFailed, setApplyCopyFailed] = useState(false);
  const jobDrafts = useRef(new Map<string, string>());
  const applyingCopy = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const formId = useId();

  const personalRoutes = personalTextRouteCount(aiRevision);
  const availability = resolveAiDirectorAvailability({
    status: probe.phase === "ready" ? probe.status : null,
    statusFailed: probe.phase === "failed",
    personalRoutes,
    signedIn: Boolean(session.data?.user.id),
  });
  const selected = findAiDirectorSuggestion(selectedId) ?? AI_DIRECTOR_SUGGESTIONS[0];
  const trimmedIdea = idea.trim();

  useEffect(() => () => pending.current?.abort(), []);

  const chooseSuggestion = (suggestion: AiDirectorSuggestion) => {
    setSelectedId(suggestion.id);
    setError("");
    setHandoffError("");
    inputRef.current?.focus();
  };

  const cancel = () => {
    pending.current?.abort();
  };

  const runLocalCoach = async () => {
    if (localCoachBusy) return;
    const sourceIdea = trimmedIdea || bt(selected.example.ko, selected.example.en);
    if (!trimmedIdea) {
      setIdea(sourceIdea);
    }
    setLocalCoachBusy(true);
    setHandoffError("");
    try {
      const brief = await runLunaLocalSmartCoach(selected.id, sourceIdea);
      setLocalCoachBrief(brief);
    } finally {
      setLocalCoachBusy(false);
    }
  };

  const handleHandoffStoryLab = (content: string, ideaOverride?: string) => {
    setHandoffError("");
    const href = handoffDirectorDraftToStoryLab({
      idea: ideaOverride ?? trimmedIdea,
      answerContent: content,
      language,
    });
    navigate(href);
  };

  const handleHandoffContiStudio = (content: string, ideaOverride?: string) => {
    setHandoffError("");
    try {
      const href = handoffDirectorDraftToContiStudio({
        idea: ideaOverride ?? trimmedIdea,
        answerContent: content,
        language,
      });
      navigate(href);
    } catch (cause) {
      setHandoffError(
        cause instanceof Error
          ? cause.message
          : bt("콘티 프로젝트를 열지 못했어요.", "Could not open the storyboard project."),
      );
    }
  };

  const submit = async (
    event?: FormEvent,
    override?: { readonly suggestionId: AiDirectorSuggestionId; readonly idea: string },
  ) => {
    event?.preventDefault();
    if (busy || !availability.canSubmit) return;
    const suggestionId = override?.suggestionId ?? selected.id;
    const requestIdea = override?.idea ?? idea;
    const request = buildAiDirectorRequest(suggestionId, requestIdea, language);
    if (!request) {
      setError(bt("요청할 내용을 먼저 적어 주세요. ‘예시 넣기’로 시작할 수도 있어요.", "Write your request first, or start with “Use example”."));
      inputRef.current?.focus();
      return;
    }
    const jobId = `director-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    let runningJob = createStudioAiJob({
      id: jobId,
      skill: SUGGESTION_SKILLS[suggestionId],
      providerId: availability.state === "personal" ? "personal-key" : "toonstudio-ai",
      privacy: "cloud-provider",
      cost: "free",
      estimatedCredits: 0,
      request: {
        prompt: requestIdea.trim(),
        inputSnapshotId: `director-input-${jobId}`,
        references: [],
      },
      at: createdAt,
    });
    runningJob = transitionStudioAiJob(runningJob, { type: "request-confirmation", at: createdAt });
    runningJob = transitionStudioAiJob(runningJob, { type: "confirm", accepted: true, at: createdAt });
    runningJob = transitionStudioAiJob(runningJob, { type: "start", at: createdAt });
    const retainedJobs = jobs.slice(0, 7);
    setJobs((prev) => [runningJob, ...prev].slice(0, 8));
    for (const id of jobDrafts.current.keys()) {
      if (!retainedJobs.some((job) => job.id === id)) jobDrafts.current.delete(id);
    }

    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setCopyState("idle");
    try {
      const result = await completeStudioServerText({
        task: request.task,
        promptVersion: 1,
        system: applyAnswerTuningToSystemPrompt(request.system, answerTuning),
        user: request.user,
        operationId: jobId,
      }, controller.signal);
      const doneAt = new Date().toISOString();
      if (controller.signal.aborted) {
        setJobs((prev) =>
          prev.map((j) => (j.id === jobId ? transitionStudioAiJob(j, { type: "cancel", at: doneAt, reason: "user-aborted" }) : j)),
        );
        setError(bt("요청을 취소했어요. 같은 요청을 자동으로 다시 보내지 않아요.", "Request cancelled. It won't be resent automatically."));
        return;
      }
      if (!result.ok) {
        const settlement = studioSettlementFromBillingReceipt(result.billing);
        if (settlement) {
          setSettlementByJobId((prev) => ({ ...prev, [jobId]: settlement }));
        }
        setJobs((prev) =>
          prev.map((j) => (j.id === jobId ? transitionStudioAiJob(j, { type: "fail", at: doneAt, code: "AI_ERROR", message: result.error, ...(settlement ? { settlement } : {}) }) : j)),
        );
        setError(result.error);
        return;
      }
      const settlement = studioSettlementFromBillingReceipt(result.data.billing);
      if (settlement) {
        setSettlementByJobId((prev) => ({ ...prev, [jobId]: settlement }));
      }
      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? transitionStudioAiJob(j, {
                type: "preview",
                at: doneAt,
                preview: {
                  previewId: `prev-${jobId}`,
                  outputRefs: [`draft-${jobId}`],
                  estimatedCreditsUsed: settlement?.chargedCredits ?? 0,
                  warnings: [],
                },
                ...(settlement ? { settlement } : {}),
              })
            : j,
        ),
      );
      jobDrafts.current.set(jobId, result.data.content);
      setAnswer({
        suggestionId,
        requestIdea: requestIdea.trim(),
        content: result.data.content,
        provider: result.data.provider,
        model: result.data.model,
      });
    } catch (cause) {
      const failAt = new Date().toISOString();
      const msg = cause instanceof Error && cause.message ? cause.message : bt("AI 요청에 실패했어요.", "The AI request failed.");
      if (!controller.signal.aborted) {
        setJobs((prev) =>
          prev.map((j) => (j.id === jobId ? transitionStudioAiJob(j, { type: "fail", at: failAt, code: "NETWORK_ERROR", message: msg }) : j)),
        );
        setError(msg);
      }
    } finally {
      if (pending.current === controller) pending.current = null;
      setBusy(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submit();
    } else if (event.key === "Escape" && busy) {
      event.preventDefault();
      cancel();
    }
  };

  const copyAnswer = async (text = answer?.content) => {
    if (!text) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(text);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  const applyJobCopy = async (jobId: string, mode: StudioAiApplicationMode) => {
    if (applyingCopy.current || !jobs.some((job) => job.id === jobId && job.status === "approved")) return;
    const content = jobDrafts.current.get(jobId);
    setApplyCopyFailed(false);
    applyingCopy.current = true;
    try {
      if (content === undefined || !navigator.clipboard?.writeText) {
        setApplyCopyFailed(true);
        return;
      }
      await navigator.clipboard.writeText(content);
      const at = new Date().toISOString();
      setJobs((prev) =>
        prev.map((job) => job.id === jobId && job.status === "approved"
          ? transitionStudioAiJob(job, {
              type: "apply",
              at,
              application: {
                mode,
                targetDocumentId: "director-draft-buffer",
                createdObjectIds: [`copy-${jobId}`],
              },
            })
          : job),
      );
    } catch {
      setApplyCopyFailed(true);
    } finally {
      applyingCopy.current = false;
    }
  };

  const bubble = availability.state === "checking"
    ? bt("AI 연결을 확인하고 있어요. 그동안 무엇을 할지 골라 두세요.", "Checking the AI connection. Pick what you'd like to do meanwhile.")
    : availability.canSubmit
      ? bt("안녕하세요! 저는 당신의 AI 크리에이티브 디렉터, 루나예요. 어떤 이야기를 함께 만들어 볼까요?", "Hello! I'm Luna, your AI creative director. What story shall we build together?")
      : bt("지금은 AI 연결이 준비되지 않았어요. 할 일을 고르면 바로 쓸 수 있는 도구로 안내할게요.", "AI isn't connected right now. Pick a task and I'll point you to a tool you can use today.");

  const answerSuggestion = answer ? findAiDirectorSuggestion(answer.suggestionId) : undefined;
  const localCoachSuggestion = localCoachBrief ? findAiDirectorSuggestion(localCoachBrief.suggestionId) : undefined;

  return (
    <section
      id={AI_DIRECTOR_ANCHOR}
      aria-labelledby={`${formId}-title`}
      className={cn(
        "relative scroll-mt-24 overflow-hidden rounded-[2rem] border border-line bg-panel p-4 shadow-sm sm:p-6",
        className,
      )}
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] lg:gap-7">
        <div className="grid min-w-0 grid-cols-1 items-start gap-3 min-[431px]:grid-cols-[6.5rem_minmax(0,1fr)] min-[431px]:items-end lg:sticky lg:top-4 lg:grid-cols-1 lg:items-stretch lg:self-start">
          <div className="h-44 overflow-hidden rounded-2xl bg-canvas min-[431px]:h-32 sm:h-40 lg:h-[21rem] lg:rounded-[1.5rem]">
            <img
              src={`${LUNA_ART_BASE}-640.webp`}
              srcSet={`${LUNA_ART_BASE}-320.webp 320w, ${LUNA_ART_BASE}-640.webp 640w`}
              sizes="(min-width: 1024px) 24rem, (min-width: 431px) 7rem, 90vw"
              width={640}
              height={637}
              decoding="async"
              fetchPriority="high"
              alt={bt("은보라색 머리의 AI 크리에이티브 디렉터 Luna 일러스트", "Illustration of Luna, the AI creative director with silver-lilac hair")}
              className="size-full object-cover object-[center_18%]"
            />
          </div>
          <div className="min-w-0 rounded-2xl bg-card p-3.5">
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold text-fg">
              <Compass size={14} className="self-center text-accent" aria-hidden="true" />
              Luna
              <span className="text-xs font-semibold text-fg-3 [word-break:keep-all]">{bt("AI 창작 디렉터", "AI Creative Director")}</span>
            </p>
            <p className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]" aria-live="polite">{bubble}</p>
          </div>
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold tracking-wide text-accent">{bt("AI 창작 디렉터 루나", "AI Creative Director")}</p>
              <h2 id={`${formId}-title`} className="mt-1 text-2xl font-extrabold tracking-[-0.03em] text-fg [text-wrap:balance] [word-break:keep-all] sm:text-[1.75rem]">
                {bt("무엇을 함께 만들까요?", "What shall we make together?")}
              </h2>
            </div>
            <DirectorStatusBadge
              availability={availability.state}
              keyOrder={keyOrder}
              model={availability.state === "server" && (keyOrder === "after" || keyOrder === "none") ? availability.model : ""}
            />
          </div>

          <ul className="mt-4 grid gap-2 sm:grid-cols-2" aria-label={bt("제안 목록", "Suggestions")}>
            {AI_DIRECTOR_SUGGESTIONS.map((suggestion) => {
              const Icon = SUGGESTION_ICONS[suggestion.icon];
              const active = suggestion.id === selected.id;
              return (
                <li key={suggestion.id} className="min-w-0">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => chooseSuggestion(suggestion)}
                    className={cn(
                      "flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      active ? "bg-accent-soft ring-1 ring-inset ring-accent" : "bg-raised/65 hover:bg-raised",
                    )}
                  >
                    <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", active ? "bg-accent text-on-accent" : "bg-panel text-accent")}>
                      <Icon size={17} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-fg">{bt(suggestion.title.ko, suggestion.title.en)}</span>
                      <span className="mt-0.5 block text-xs leading-5 text-fg-3">{bt(suggestion.description.ko, suggestion.description.en)}</span>
                    </span>
                    <ChevronRight size={16} className={active ? "text-accent" : "text-fg-3"} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-4">
            <AnswerTuningControls
              value={answerTuning}
              onChange={setAnswerTuning}
              disabled={busy}
              locale={language.toLowerCase().startsWith("ko") ? "ko" : "en"}
            />
          </div>

          <form className="mt-4" onSubmit={(event) => void submit(event)} aria-labelledby={`${formId}-title`}>
            <label htmlFor={`${formId}-idea`} className="text-sm font-bold text-fg">
              {bt(`${selected.title.ko} · 요청 내용`, `${selected.title.en} · your request`)}
            </label>
            <div className="mt-2 rounded-2xl bg-card ring-1 ring-inset ring-line focus-within:ring-2 focus-within:ring-accent">
              <textarea
                id={`${formId}-idea`}
                ref={inputRef}
                value={idea}
                maxLength={AI_DIRECTOR_INPUT_LIMIT}
                rows={3}
                onChange={(event) => setIdea(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder={bt(selected.placeholder.ko, selected.placeholder.en)}
                aria-describedby={`${formId}-hint`}
                className="block min-h-24 w-full resize-y rounded-2xl bg-transparent px-4 py-3 text-sm leading-6 text-fg outline-none placeholder:text-fg-3"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIdea(bt(selected.example.ko, selected.example.en));
                      inputRef.current?.focus();
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <Layers size={14} aria-hidden="true" />
                    {bt("예시 넣기", "Use example")}
                  </button>
                  <span id={`${formId}-hint`} className="text-xs tabular-nums text-fg-3">
                    {bt("Ctrl/⌘ + Enter로 보내기", "Ctrl/⌘ + Enter to send")} · {idea.length}/{AI_DIRECTOR_INPUT_LIMIT}
                  </span>
                </div>
                {busy ? (
                  <button
                    type="button"
                    onClick={cancel}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-raised/75 px-4 text-sm font-bold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <Square size={14} aria-hidden="true" />
                    {bt("취소", "Cancel")}
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!availability.canSubmit || !trimmedIdea}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-extrabold text-on-accent shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <SendHorizontal size={16} aria-hidden="true" />
                    {bt("루나에게 요청", "Ask Luna")}
                  </button>
                )}
              </div>
            </div>
          </form>

          {availability.canSubmit ? (
            <p className="mt-2 text-xs leading-5 text-fg-3 [word-break:keep-all]">
              {availability.state === "personal"
                ? bt("등록한 내 키로 요청해요. 제공처 요금이 내 계정에 적용될 수 있어요.", "This uses your registered key. Provider charges may apply to your account.")
                : bt("베타 기간에는 청구되지 않아요. 실제 사용 크레딧은 완료 후 아래 정산에 표시돼요.", "No charge during the beta. Actual credits used appear in the settlement below after completion.")}
            </p>
          ) : null}

          {!availability.canSubmit && availability.state !== "checking" ? (
            <DirectorUnavailableNotice
              state={availability.state}
              suggestion={selected}
              localCoachBusy={localCoachBusy}
              onRunLocalCoach={() => void runLocalCoach()}
              onRetry={retry}
            />
          ) : null}

          <div aria-live="polite" className="mt-4 empty:hidden">
            {busy ? (
              <p role="status" className="flex items-center gap-2 rounded-2xl bg-accent-soft px-4 py-3 text-sm font-semibold text-fg">
                <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                {bt("루나가 제안을 정리하고 있어요… (Esc로 취소)", "Luna is drafting suggestions… (Esc to cancel)")}
              </p>
            ) : null}
          </div>

          {error ? (
            <div role="alert" className="mt-4 rounded-2xl bg-bad/10 p-4 text-sm leading-6 text-fg">
              <p className="flex items-start gap-2 font-bold">
                <CircleAlert size={16} className="mt-1 shrink-0 text-bad" aria-hidden="true" />
                <span>{error}</span>
              </p>
              <p className="mt-2 text-xs leading-5 text-fg-2">
                {bt("결과를 대신 지어내지 않아요. 연결을 확인한 뒤 다시 요청하거나 아래 도구로 직접 이어가세요.", "We never invent a result. Check the connection and try again, or continue with the tool below.")}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href="/settings/ai" className="inline-flex min-h-11 items-center rounded-xl bg-card px-3 text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg">
                  {bt("AI 설정 확인", "Check AI settings")}
                </Link>
                <Link href={selected.tool.href} className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-card px-3 text-xs font-bold text-accent hover:bg-accent-soft">
                  {bt(selected.tool.label.ko, selected.tool.label.en)}
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>
          ) : null}

          {handoffError ? (
            <p role="alert" className="mt-3 text-xs font-semibold text-bad">
              {handoffError}
            </p>
          ) : null}

          {answer && answerSuggestion ? (
            <article aria-labelledby={`${formId}-answer`} className="mt-4 rounded-2xl bg-card p-4 shadow-sm">
              <header className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 id={`${formId}-answer`} className="text-base font-extrabold text-fg">
                    {bt(`루나의 제안 · ${answerSuggestion.title.ko}`, `Luna's suggestions · ${answerSuggestion.title.en}`)}
                  </h3>
                  <p className="mt-1 text-xs text-fg-3">
                    {studioServerAiProviderLabel(answer.provider)} · {answer.model} · {bt("검토용 초안이에요. 작품에 자동으로 반영되지 않아요.", "A draft for review. Nothing is applied to your work automatically.")}
                  </p>
                  {answer.suggestionId !== selected.id || answer.requestIdea !== trimmedIdea ? (
                    <p role="status" className="mt-2 inline-flex rounded-full border border-warning/50 bg-warning/10 px-2.5 py-1 text-xs font-semibold text-warning">
                      {bt("입력이 바뀌어 이전 요청 결과예요. 넘기기는 원래 요청 기준으로 보내요.", "Your input changed, so this is a previous result. Handoff uses the original request.")}
                    </p>
                  ) : null}
                </div>
              </header>
              <DirectorAnswerBody content={answer.content} />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyAnswer(answer.content)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised/75 px-3 text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <Copy size={14} aria-hidden="true" />
                  {bt("복사", "Copy")}
                </button>
                <button
                  type="button"
                  disabled={busy || !availability.canSubmit || !trimmedIdea}
                  onClick={() => void submit()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised/75 px-3 text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  {bt("현재 입력으로 다시 요청", "Ask again with current input")}
                </button>
                <button
                  type="button"
                  data-testid="luna-handoff-storylab-btn"
                  onClick={() => handleHandoffStoryLab(answer.content, answer.requestIdea)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-panel px-3 text-xs font-bold text-fg hover:bg-raised"
                >
                  <FileText size={14} aria-hidden="true" />
                  {bt("스토리 연구실에 채우기", "Send to Story Lab")}
                </button>
                <button
                  type="button"
                  data-testid="luna-handoff-conti-studio-btn"
                  onClick={() => handleHandoffContiStudio(answer.content, answer.requestIdea)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-bold text-on-accent hover:opacity-90"
                >
                  <Clapperboard size={14} aria-hidden="true" />
                  {bt("6컷 콘티 프로젝트로 열기", "Open as 6-Panel Conti")}
                </button>
                <Link
                  href={answerSuggestion.tool.href}
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-accent-soft px-3 text-xs font-bold text-accent hover:bg-accent/25"
                >
                  {bt(answerSuggestion.tool.label.ko, answerSuggestion.tool.label.en)}
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
                <span role="status" className="text-xs text-fg-3">
                  {copyState === "copied"
                    ? bt("복사했어요.", "Copied.")
                    : copyState === "failed"
                      ? bt("복사 권한이 없어요. 글을 직접 선택해 복사해 주세요.", "Clipboard blocked. Select the text to copy it.")
                      : ""}
                </span>
              </div>
            </article>
          ) : null}

          {localCoachBrief && localCoachSuggestion ? (
            <DirectorLocalCoachResultCard
              brief={localCoachBrief}
              onCopy={(markdown) => void copyAnswer(markdown)}
              onHandoffStoryLab={handleHandoffStoryLab}
              onHandoffContiStudio={handleHandoffContiStudio}
            />
          ) : null}

          {applyCopyFailed ? (
            <p role="alert" className="mt-4 text-sm text-bad">
              {bt("결과를 복사하지 못했어요. 브라우저의 클립보드 권한을 확인한 뒤 다시 시도해 주세요.", "Could not copy the result. Check your browser’s clipboard permission and try again.")}
            </p>
          ) : null}

          {jobs.length > 0 ? (
            <StudioAiJobQueuePanel
              className="mt-4"
              jobs={jobs}
              settlementByJobId={settlementByJobId}
              clipboardCopy={{
                description: bt("승인한 제안만 복사할 수 있어요. 원고는 변경되지 않아요.", "Only approved suggestions can be copied. Your work is not changed."),
                actionLabel: bt("클립보드에 복사", "Copy to clipboard"),
                completeLabel: bt("복사 완료", "Copied"),
              }}
              onApprove={(jobId) => {
                const at = new Date().toISOString();
                setJobs((prev) =>
                  prev.map((j) => (j.id === jobId && j.status === "preview-ready" ? transitionStudioAiJob(j, { type: "approve", at }) : j)),
                );
              }}
              onApply={(jobId, mode) => void applyJobCopy(jobId, mode)}
              onRetry={(jobId) => {
                const job = jobs.find((entry) => entry.id === jobId);
                if (!job) return;
                const suggestionId = (Object.entries(SUGGESTION_SKILLS).find(
                  ([, skill]) => skill === job.skill,
                )?.[0] ?? selected.id) as AiDirectorSuggestionId;
                setSelectedId(suggestionId);
                setIdea(job.request.prompt);
                void submit(undefined, { suggestionId, idea: job.request.prompt });
              }}
              onCancel={(jobId) => {
                if (busy) cancel();
                const at = new Date().toISOString();
                setJobs((prev) =>
                  prev.map((j) =>
                    j.id === jobId && j.status !== "applied" && j.status !== "cancelled"
                      ? transitionStudioAiJob(j, { type: "cancel", at, reason: "user-cancelled" })
                      : j,
                  ),
                );
              }}
            />
          ) : null}
        </div>
      </div>
    </section>
  );
}
