import { AlertTriangle, CheckCircle2, Clock, Layers, Play, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { studioAiJobUserState, type StudioAiJob, type StudioAiJobStatus } from "../studio-ai-job";

import { STUDIO_AI_QUEUE_CANCEL_REASONS, studioAiQueueMovedSkillNotice } from "./studio-ai-generation-queue-artifacts";
import {
  getStudioAiGenerationQueueStore,
  STUDIO_AI_QUEUE_SKILL_META,
  type StudioAiGenerationQueueStore,
} from "./studio-ai-generation-queue-store";
import { StudioAiQueueMovedSkillsNotice, type StudioAiQueueAssistTool } from "./StudioAiQueueMovedSkillsNotice";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-ai-queue-route-i18n";

export interface StudioAiGenerationQueuePanelProps {
  readonly documentId: string;
  readonly store?: StudioAiGenerationQueueStore;
  /** 같은 AI 도구 팝오버의 캐릭터 일관성·컷 구성·대사 제안 도구를 연다. 없으면 그 바로가기 단추를 숨긴다. */
  readonly onOpenAssistTool?: (tool: StudioAiQueueAssistTool) => void;
  readonly onAnnounce?: (message: string) => void;
  readonly className?: string;
}

const RELOCATION_REASONS: ReadonlySet<string> = new Set(Object.values(STUDIO_AI_QUEUE_CANCEL_REASONS));

function statusBadgeClass(status: StudioAiJobStatus): string {
  switch (status) {
    case "applied":
    case "approved":
      return "border-good/35 bg-good/10 text-good";
    case "awaiting-confirmation":
    case "preview-ready":
      return "border-warn/35 bg-warn/10 text-warn";
    case "failed":
      return "border-bad/35 bg-bad/10 text-bad";
    case "running":
    case "queued":
      return "border-accent/35 bg-accent-soft text-accent";
    default:
      return "border-line bg-raised text-fg-2";
  }
}

function StatusGlyph({ status }: { readonly status: StudioAiJobStatus }) {
  switch (status) {
    case "applied":
    case "approved":
      return <CheckCircle2 size={13} aria-hidden="true" />;
    case "awaiting-confirmation":
    case "preview-ready":
    case "failed":
      return <AlertTriangle size={13} aria-hidden="true" />;
    case "running":
      return <Play size={13} aria-hidden="true" />;
    case "cancelled":
      return <X size={13} aria-hidden="true" />;
    default:
      return <Clock size={13} aria-hidden="true" />;
  }
}

/** 실제 도구로 옮겨 불러올 때 취소한 기록인지(감사 기록의 마지막 사유). */
function isRelocatedCancel(job: StudioAiJob): boolean {
  const detail = job.audit.at(-1)?.detail;
  return job.status === "cancelled" && detail !== undefined && RELOCATION_REASONS.has(detail);
}

/**
 * AI 작업 바로가기 패널(예전 AI 생성 큐). 작업을 만들지 않는다: 위에는 실제 결과를 내는 도구로 가는 바로가기
 * (StudioAiQueueMovedSkillsNotice), 아래에는 예전 큐 기록(정본 9상태 `studio-ai-job.ts`, 문서별 브라우저 사본)을 보여 준다.
 * 예전 기록의 끝나지 않은 작업은 불러올 때 취소되므로(studio-ai-generation-queue-artifacts) 승인·적용·다시 생성 단추가 없고,
 * 취소·목록에서 지우기·완료 정리만 남긴다.
 */
export function StudioAiGenerationQueuePanel({
  documentId,
  store: injectedStore,
  onOpenAssistTool,
  onAnnounce,
  className,
}: StudioAiGenerationQueuePanelProps) {
  const t = useT();
  const store = useMemo(
    () => injectedStore ?? getStudioAiGenerationQueueStore(documentId),
    [documentId, injectedStore],
  );
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void store.hydrate();
  }, [store]);

  const settledCount = snapshot.jobs.filter(
    (job) => job.status === "applied" || job.status === "cancelled",
  ).length;

  const announce = (message: string) => {
    setNotice(message);
    onAnnounce?.(message);
  };

  return (
    <section
      aria-label={t("studio.aiQueue.gateway.title", "AI 작업 바로가기")}
      data-testid="studio-ai-generation-queue-panel"
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-line bg-panel p-3.5 text-fg break-keep",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="h-1 w-full rounded-full bg-[linear-gradient(90deg,var(--color-accent),var(--color-accent-2),var(--color-cool),var(--color-good))]"
      />
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal size={16} className="shrink-0 text-accent" aria-hidden="true" />
          <h2 className="text-sm font-bold tracking-tight text-fg">{t("studio.aiQueue.gateway.title", "AI 작업 바로가기")}</h2>
        </div>
        <p className="text-[0.7rem] leading-relaxed text-fg-3">
          {t("studio.aiQueue.header", "실제 결과를 내는 도구로 바로 가요. 아래는 예전 큐 기록이에요.")}
        </p>
      </header>

      <StudioAiQueueMovedSkillsNotice announce={announce} onOpenAssistTool={onOpenAssistTool} />

      {snapshot.storageError ? (
        <p role="alert" className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">
          {snapshot.storageError}
        </p>
      ) : null}

      {notice ? (
        <p role="status" aria-live="polite" className="text-[0.72rem] font-medium text-fg-2">
          {notice}
        </p>
      ) : null}

      {!snapshot.hydrated ? (
        <div
          aria-busy="true"
          aria-label={t("studio.aiQueue.history.loading", "지난 기록을 불러오는 중")}
          className="skeleton-group skeleton h-3.5 w-32 rounded"
        />
      ) : snapshot.jobs.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-line/60 pt-3" data-studio-ai-queue-history="true">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-xs font-bold text-fg">
              {t("studio.aiQueue.history.title", "지난 기록")}
              <span
                className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-2"
                aria-label={t("studio.aiQueue.history.count", { count: snapshot.jobs.length }, "총 {count}건")}
              >
                {snapshot.jobs.length}
              </span>
            </h3>
            {settledCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  store.clearSettled();
                  announce(t("studio.aiQueue.history.cleared", "완료·취소된 기록을 정리했어요."));
                }}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-fg-3 transition-[transform,background-color,color] duration-150 hover:bg-raised hover:text-fg active:scale-[0.97] motion-reduce:transition-none motion-reduce:transform-none"
              >
                <Trash2 size={13} aria-hidden="true" />
                {t("studio.aiQueue.history.clear", "완료 정리")}
              </button>
            ) : null}
          </div>

          <ul className="divide-y divide-line/70" aria-live="polite">
            {snapshot.jobs.map((job) => {
              const stateInfo = studioAiJobUserState(job);
              const meta = STUDIO_AI_QUEUE_SKILL_META[job.skill];
              const artifact = snapshot.artifacts[job.id] ?? null;
              const settled = job.status === "applied" || job.status === "cancelled" || job.status === "failed";

              return (
                <li
                  key={job.id}
                  data-testid={`studio-ai-queue-job-${job.id}`}
                  data-job-status={job.status}
                  className="flex flex-col gap-2 py-2.5 first:pt-1 last:pb-0"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[0.7rem] font-semibold",
                        statusBadgeClass(job.status),
                      )}
                    >
                      <StatusGlyph status={job.status} />
                      {stateInfo.labelKo}
                    </span>
                    <span className="text-xs font-bold text-fg">{meta.labelKo}</span>
                  </div>

                  <p className="text-xs leading-relaxed text-fg-2">{job.request.prompt}</p>

                  {isRelocatedCancel(job) ? (
                    <p className="rounded-xl border border-line bg-card/60 px-3 py-2 text-[0.7rem] leading-relaxed text-fg-3">
                      {t(...studioAiQueueMovedSkillNotice(job.skill))}
                    </p>
                  ) : null}

                  {job.status === "applied" && artifact ? (
                    <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-card/75 p-2.5 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                        <Layers size={13} className="text-accent" aria-hidden="true" />
                        {artifact.title}
                      </span>
                      {artifact.kind === "image" && artifact.dataUrl ? (
                        <img
                          src={artifact.dataUrl}
                          alt={artifact.title}
                          className="h-20 w-full rounded-lg border border-line bg-canvas object-contain"
                        />
                      ) : null}
                      {artifact.kind === "text" && artifact.textDraft ? (
                        <pre className="max-h-20 overflow-y-auto whitespace-pre-wrap rounded-lg bg-panel/80 p-2 text-[0.7rem] leading-relaxed text-fg-2">
                          {artifact.textDraft}
                        </pre>
                      ) : null}
                      <span className="text-[0.68rem] text-fg-3">
                        {t("studio.aiQueue.history.appliedNote", "예전 큐가 원고에 넣은 초안이에요. 필요 없으면 원고에서 직접 지워 주세요.")}
                      </span>
                    </div>
                  ) : null}

                  {job.error ? (
                    <p role="alert" className="rounded-xl bg-bad/10 px-2.5 py-2 text-xs text-bad">
                      {job.error.message}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-1.5">
                    {settled ? (
                      <button
                        type="button"
                        onClick={() => store.removeJob(job.id)}
                        className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-fg-3 hover:bg-raised hover:text-fg"
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        {t("studio.aiQueue.history.remove", "목록에서 지우기")}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          store.cancel(job.id, "user-cancelled");
                          announce(t("studio.aiQueue.history.cancelledNotice", "기록을 취소했어요."));
                        }}
                        className="inline-flex min-h-11 items-center gap-1 rounded-xl px-3 text-xs font-medium text-fg-3 hover:bg-raised hover:text-fg"
                      >
                        <X size={13} aria-hidden="true" />
                        {t("studio.aiQueue.history.cancel", "취소")}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
