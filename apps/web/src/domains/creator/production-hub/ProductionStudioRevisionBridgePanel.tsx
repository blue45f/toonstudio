import "./production-hub-i18n";
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Link2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  auditProductionStudioRevisionBindings,
  bridgeStatusLabel,
  pinProductionTaskToStudioRevision,
} from "./production-studio-revision-bridge";
import type { ProductionClientCommand } from "./production-api";

import {
  getStudioProjectByWork,
  listStudioArtifactRevisions,
} from "../project-graph/studio-project-graph-client";
import type {
  StudioProjectRecord,
  StudioRevisionRecord,
} from "../project-graph/studio-project-graph-contract";
import { r44CreatorHubStatusText } from "../r44-cat1-hub-status-i18n";
import { productionErrorMessage } from "./production-error-message";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { useT } from "@/shared/lib/i18n";
import { hubText } from "./production-hub-text";

interface BridgeData {
  readonly project: StudioProjectRecord;
  readonly revisionsByArtifact: Readonly<
    Record<string, readonly StudioRevisionRecord[]>
  >;
}

type BridgeState =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly data: BridgeData }
  | { readonly kind: "error"; readonly message: string };

interface Props {
  readonly aggregate: ProductionProjectAggregate;
  readonly canEdit: boolean;
  readonly enabled: boolean;
  readonly execute: (
    command: ProductionClientCommand,
    message: string,
  ) => Promise<void>;
}

function errorMessage(cause: unknown, fallback: string): string {
  return productionErrorMessage(cause, fallback);
}

function statusTone(status: string): string {
  if (status === "bound") return "border-good/35 bg-good/10 text-good";
  if (status === "stale") return "border-bad/35 bg-bad/10 text-bad";
  return "border-warn/35 bg-warn/10 text-warn";
}
export function ProductionStudioRevisionBridgePanel({
  aggregate,
  canEdit,
  enabled,
  execute,
}: Props) {
  const t = useT();
  const modelTranslate = useMemo(
    () => (key: string, fallback: string, values?: Readonly<Record<string, string | number>>) =>
      values ? t(key, values, fallback) : t(key, fallback),
    [t],
  );
  const [state, setState] = useState<BridgeState>({ kind: "idle" });
  const [pinningTaskIds, setPinningTaskIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const refreshController = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    refreshController.current?.abort();
    const controller = new AbortController();
    refreshController.current = controller;
    const { signal } = controller;
    if (!enabled) {
      setState({ kind: "idle" });
      return;
    }
    setState({ kind: "loading" });
    try {
      const project = await getStudioProjectByWork(aggregate.workId, signal);
      if (signal.aborted) return;
      const pairs = await Promise.all(project.artifacts.map(async (artifact) => [
        artifact.id,
        await listStudioArtifactRevisions(artifact.id, signal),
      ] as const));
      if (signal?.aborted) return;
      setState({
        kind: "ready",
        data: {
          project,
          revisionsByArtifact: Object.fromEntries(pairs),
        },
      });
    } catch (cause) {
      if (signal?.aborted) return;
      setState({ kind: "error", message: errorMessage(cause, t("productionHub.revisionBridge.loadFailed", "Studio 정본을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")) });
    }
  }, [aggregate.workId, enabled, t]);

  useEffect(() => {
    void refresh();
    return () => refreshController.current?.abort();
  }, [refresh]);

  const audit = useMemo(() => {
    if (state.kind !== "ready") return null;
    return auditProductionStudioRevisionBindings(
      aggregate,
      state.data.project,
      state.data.revisionsByArtifact,
      modelTranslate,
    );
  }, [aggregate, state, modelTranslate]);

  const pinOne = useCallback(async (
    taskId: string,
  ) => {
    const binding = audit?.tasks.find((entry) => entry.task.id === taskId);
    if (!binding?.recommended || pinningTaskIds.has(taskId)) return;
    setPinningTaskIds((current) => new Set(current).add(taskId));
    try {
      await execute({
        type: "upsert-task",
        task: pinProductionTaskToStudioRevision(
          binding.task,
          binding.recommended,
        ),
      }, `${binding.task.title} 입력 revision을 Studio 정본에 고정했어요.`);
    } finally {
      setPinningTaskIds((current) => {
        const next = new Set(current);
        next.delete(taskId);
        return next;
      });
    }
  }, [audit, execute, pinningTaskIds]);

  const pinAll = useCallback(async () => {
    const targets = audit?.tasks.filter((binding) =>
      binding.status !== "bound" && binding.recommended !== null) ?? [];
    if (!canEdit || targets.length === 0) return;
    setPinningTaskIds(new Set(targets.map((binding) => binding.task.id)));
    try {
      for (const binding of targets) {
        await execute({
          type: "upsert-task",
          task: pinProductionTaskToStudioRevision(
            binding.task,
            binding.recommended!,
          ),
        }, `${binding.task.title} 입력 revision을 Studio 정본에 고정했어요.`);
      }
    } finally {
      setPinningTaskIds(new Set());
    }
  }, [audit, canEdit, execute]);

  const actionable = audit?.tasks.filter((binding) =>
    binding.status !== "bound") ?? [];
  const submissionIssues = audit?.submissions.filter((binding) =>
    binding.status !== "bound") ?? [];

  return (
    <section
      className="rounded-2xl border border-line bg-card p-4 shadow-sm sm:p-5"
      data-production-studio-revision-bridge=""
      aria-labelledby="production-studio-bridge-title"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <GitBranch className="size-4 text-accent" aria-hidden="true" />
            <h2 id="production-studio-bridge-title" className="font-bold text-fg">
              {hubText("Studio 정본 연결")}
            </h2>
          </div>
          <p className="mt-1 max-w-3xl text-xs leading-6 text-fg-2">
            {hubText("제작 작업의 입력·제출 revision을 실제 Studio ProjectGraph 산출물과 digest로 대조해요. 설명용 번호가 아니라 저장된 원고 정본을 다음 공정의 입력으로 고정해요.")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {state.kind === "ready" ? (
            <Link
              to={`/studio/p/${encodeURIComponent(state.data.project.id)}/overview`}
              className={buttonClass({ variant: "outline", size: "sm" })}
            >
              <Link2 className="size-4" aria-hidden="true" />
              {hubText("Studio 프로젝트")}
            </Link>
          ) : null}
          <button
            type="button"
            className={buttonClass({ variant: "outline", size: "sm" })}
            onClick={() => void refresh()}
            disabled={!enabled || state.kind === "loading"}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            {hubText("다시 확인")}
          </button>
        </div>
      </header>

      {!enabled ? (
        <div className="mt-4 rounded-xl border border-dashed border-line bg-panel/60 p-4 text-sm text-fg-2">
          {r44CreatorHubStatusText("r44cat1.hub.revisionBridge.previewNotice", "기능 미리보기에서는 실제 Studio 서버 정본을 변경하지 않아요. 내 프로젝트에서 열면 원고 revision과 제작 작업을 연결할 수 있어요.")}
        </div>
      ) : null}

      {state.kind === "loading" ? (
        <div className="mt-4 rounded-xl border border-line bg-panel p-4 text-sm text-fg-2" role="status">
          {hubText("Studio ProjectGraph와 원고 revision을 대조하고 있어요…")}
        </div>
      ) : null}

      {state.kind === "error" ? (
        <div className="mt-4 rounded-xl border border-bad/35 bg-bad/10 p-4" role="alert">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-fg">{t("productionHub.revisionBridge.cannotConnect", "Studio 정본을 연결할 수 없어요.")}</p>
              <p className="mt-1 text-xs leading-5 text-fg-2">{state.message}</p>
              <p className="mt-1 text-xs leading-5 text-fg-3">
                {t("productionHub.status.revisionBridgeSaveFirst", "먼저 Studio에서 프로젝트와 원고를 저장한 뒤 다시 확인해 주세요. 제작 데이터는 바뀌지 않아요.")}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {audit ? (
        <>
          {!audit.workMatches ? (
            <div className="mt-4 rounded-xl border border-bad/35 bg-bad/10 p-3 text-xs text-fg" role="alert">
              {t("productionHub.status.revisionBridgeWorkIdMismatch", "Production의 work ID와 Studio ProjectGraph의 work ID가 달라요. 자동 고정을 중단했어요. 같은 작품인지 확인한 뒤 다시 시도해 주세요.")}
            </div>
          ) : null}

          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-line bg-panel p-3">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-fg-3">{hubText("Studio 산출물")}</p>
              <p className="mt-2 text-2xl font-bold text-fg">{state.kind === "ready" ? state.data.project.artifacts.length : 0}</p>
              <p className="mt-1 text-xs text-fg-2">{hubText("ProjectGraph v3 정본")}</p>
            </div>
            <div className="rounded-xl border border-good/30 bg-good/10 p-3">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-fg-3">{hubText("고정 완료")}</p>
              <p className="mt-2 text-2xl font-bold text-fg">{audit.boundTaskCount}</p>
              <p className="mt-1 text-xs text-fg-2">{hubText("실제 digest 일치")}</p>
            </div>
            <div className="rounded-xl border border-warn/30 bg-warn/10 p-3">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-fg-3">{hubText("연결 가능")}</p>
              <p className="mt-2 text-2xl font-bold text-fg">{audit.recommendableTaskCount}</p>
              <p className="mt-1 text-xs text-fg-2">{hubText("승인본 우선 추천")}</p>
            </div>
            <div className="rounded-xl border border-bad/30 bg-bad/10 p-3">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-fg-3">{hubText("불일치")}</p>
              <p className="mt-2 text-2xl font-bold text-fg">{audit.staleTaskCount + submissionIssues.length}</p>
              <p className="mt-1 text-xs text-fg-2">{hubText("검수 전 해결 필요")}</p>
            </div>
          </div>
          {actionable.length > 0 ? (
            <div className="mt-4 rounded-xl border border-line bg-panel/65 p-3 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-fg">{hubText("입력 revision 연결")}</h3>
                  <p className="mt-1 text-xs leading-5 text-fg-2">
                    {hubText("범위와 담당 공정이 일치하는 승인 revision을 우선해요. 승인본이 없으면 현재 head를 제안해요.")}
                  </p>
                </div>
                <button
                  type="button"
                  className={buttonClass({ size: "sm" })}
                  onClick={() => void pinAll()}
                  disabled={!canEdit || !audit.workMatches || audit.recommendableTaskCount === 0 || pinningTaskIds.size > 0}
                >
                  <ShieldCheck className="size-4" aria-hidden="true" />
                  {hubText("추천 revision 모두 고정")}
                </button>
              </div>

              <div className="mt-3 space-y-2">
                {actionable.slice(0, 12).map((binding) => (
                  <article
                    key={binding.task.id}
                    className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3 lg:flex-row lg:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn(
                          "rounded-full border px-2 py-0.5 text-xs font-bold",
                          statusTone(binding.status),
                        )}>
                          {bridgeStatusLabel(binding.status, modelTranslate)}
                        </span>
                        <span className="text-xs font-semibold text-fg-3">
                          {binding.department ?? hubText("공정 미분류")}
                        </span>
                      </div>
                      <h4 className="mt-2 truncate text-sm font-bold text-fg">{binding.task.title}</h4>
                      <p className="mt-1 text-xs leading-5 text-fg-2">{binding.reason}</p>
                      {binding.recommended ? (
                        <p className="mt-1 break-all font-mono text-xs text-fg-3">
                          {binding.recommended.artifactTitle} · {binding.recommended.revisionRef.id}
                          {binding.recommended.approved ? hubText(" · 승인본") : binding.recommended.head ? hubText(" · 현재 head") : ""}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className={buttonClass({ variant: "outline", size: "sm" })}
                      onClick={() => void pinOne(binding.task.id)}
                      disabled={!canEdit || !audit.workMatches || !binding.recommended || pinningTaskIds.has(binding.task.id)}
                    >
                      <Link2 className="size-4" aria-hidden="true" />
                      {pinningTaskIds.has(binding.task.id) ? hubText("고정 중…") : hubText("추천 revision 고정")}
                    </button>
                  </article>
                ))}
              </div>
            </div>
          ) : (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-good/30 bg-good/10 p-4 text-sm text-fg">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden="true" />
              {hubText("모든 제작 작업의 입력이 현재 Studio 정본과 일치해요.")}
            </div>
          )}

          {submissionIssues.length > 0 ? (
            <div className="mt-4 rounded-xl border border-bad/30 bg-bad/10 p-3 sm:p-4">
              <h3 className="text-sm font-bold text-fg">{hubText("제출본 정본 불일치")}</h3>
              <p className="mt-1 text-xs leading-5 text-fg-2">
                {t("productionHub.status.revisionBridgeSubmittedPreserved", "이미 제출된 revision은 자동으로 바꾸지 않아요. 새 Studio revision으로 다시 제출하고 기존 제출본은 그대로 두세요.")}
              </p>
              <ul className="mt-3 space-y-2">
                {submissionIssues.map((binding) => (
                  <li key={binding.submission.id} className="rounded-lg border border-bad/25 bg-card/70 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn(
                        "rounded-full border px-2 py-0.5 text-xs font-bold",
                        statusTone(binding.status),
                      )}>
                        {binding.status === "stale" ? hubText("digest 불일치") : hubText("정본 없음")}
                      </span>
                      <strong className="text-xs text-fg">{binding.submission.id}</strong>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-fg-2">{binding.reason}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
