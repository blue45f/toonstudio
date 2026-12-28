import { RefreshCw, RotateCcw, Server } from "lucide-react";
import { r3c04StatusText } from "../studio-creator-workflow-status-i18n";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  loadStudioServerRevisions,
  restoreStudioServerRevision,
  serverRevisionWorkId,
  STUDIO_SERVER_REVISION_RETENTION,
  studioServerRevisionRetentionReached,
  type StudioServerRevisionState,
} from "./studio-production-server-revisions";

import { getAuthSessionRevision, getAuthUserId, subscribeAuthSession } from "@/platform/auth-session-bridge";
import { buttonClass } from "@/shared/components/ui/button-utils";

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium",
  timeStyle: "short",
});

type LoadingState = "idle" | "loading" | "ready" | "error" | "restoring";

// 게스트의 401 응답마다 세션 번호가 올라가도 조회가 반복되지 않게 한다.
function revisionSession() {
  return getAuthUserId() === null ? null : getAuthSessionRevision();
}

export function StudioServerVersionsCard({ scopeKey }: { readonly scopeKey: string }) {
  const session = useSyncExternalStore(subscribeAuthSession, revisionSession, revisionSession);
  return <ServerVersions key={`${session}:${scopeKey}`} scopeKey={scopeKey} session={session} />;
}

function ServerVersions({ scopeKey, session }: { readonly scopeKey: string; readonly session: number | null }) {
  const workId = serverRevisionWorkId(scopeKey);
  const request = useRef<AbortController | null>(null);
  const [state, setState] = useState<StudioServerRevisionState | null>(null);
  const [status, setStatus] = useState<LoadingState>(workId ? "loading" : "idle");
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (target?: { state: StudioServerRevisionState; revision: number }) => {
    if (!workId || session !== revisionSession()) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const expired = () => signal.aborted || session !== revisionSession();
    if (!target) setState(null);
    setStatus(target ? "restoring" : "loading");
    setError(null);
    try {
      const restoredRevision = target
        ? await restoreStudioServerRevision(target.state, target.revision, signal)
        : undefined;
      if (expired()) return;
      const next = await loadStudioServerRevisions(scopeKey, signal);
      if (expired()) return;
      if (restoredRevision !== undefined && next?.currentRevision !== restoredRevision) {
        setState(null);
        setStatus("error");
        setError("복원은 완료됐지만 최신 revision 확인이 지연되고 있어요. 새로고침해 주세요.");
        return;
      }
      setState(next);
      setStatus(next ? "ready" : "idle");
    } catch (cause) {
      if (expired()) return;
      setState(null);
      setStatus("error");
      setError(cause instanceof Error ? cause.message : target
        ? r3c04StatusText("studio.r3c04Status.production.serverVersions.restoreFailed", "서버 원고 버전을 복원하지 못했어요.")
        : r3c04StatusText("studio.r3c04Status.production.serverVersions.loadFailed", "서버 원고 버전을 불러오지 못했어요."));
    }
  }, [scopeKey, session, workId]);

  useEffect(() => {
    void refresh();
    return () => request.current?.abort();
  }, [refresh]);

  const restore = (revision: number) => {
    if (!state || status !== "ready" || revision === state.currentRevision) return;
    const accepted = globalThis.confirm(
      `서버 원고를 revision ${revision} 상태로 복원할까요? 현재 서버 원고는 새 revision으로 보존돼요.`,
    );
    if (accepted) void refresh({ state, revision });
  };

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-sm" data-studio-server-versions>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Server className="size-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-bold text-fg">서버 원고 버전</h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-fg-2">
            실제 원고 스냅샷을 소유자만 열 수 있게 서버에 보관한 revision이에요. 위의 로컬 작업·검수 체크포인트와는 별개예요.
            작품당 최근 {STUDIO_SERVER_REVISION_RETENTION}개까지 기간 제한 없이 보관하며, 보관 중인 revision은
            언제든 복원할 수 있어요.
          </p>
        </div>
        {workId ? (
          <button
            type="button"
            className={buttonClass({ variant: "outline", size: "sm" })}
            onClick={() => void refresh()}
            disabled={status === "loading" || status === "restoring"}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            새로고침
          </button>
        ) : null}
      </header>

      {!workId ? (
        <div className="rounded-xl bg-raised/65 p-5 text-sm text-fg-2">
          서버 버전은 저장된 작품의 <code>work:</code> 범위에서만 제공돼요. 초안과 리믹스 화면은 로컬 체크포인트만 사용해요.
        </div>
      ) : null}

      {workId && status === "loading" ? (
        <p className="rounded-xl bg-raised/65 p-4 text-sm text-fg-2" role="status">
          서버 revision을 확인하고 있어요…
        </p>
      ) : null}

      {error ? (
        <div className="rounded-xl bg-bad/10 p-4 text-sm text-fg" role="alert">
          <p>{error}</p>
          <button type="button" className="mt-3 inline-flex min-h-11 items-center rounded-lg px-2.5 font-semibold text-accent hover:bg-raised" onClick={() => void refresh()}>
            다시 확인
          </button>
        </div>
      ) : null}

      {state ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-soft p-3 text-xs">
            <span className="font-semibold">현재 서버 revision</span>
            <strong className="font-mono text-sm">r{state.currentRevision}</strong>
          </div>
          {studioServerRevisionRetentionReached(state.revisions) ? (
            <p className="rounded-xl bg-raised/65 p-3 text-xs leading-relaxed text-fg-2">
              보관 상한({STUDIO_SERVER_REVISION_RETENTION}개)에 도달했어요. 새 저장이 생기면 가장 오래된
              revision부터 자동 정리되니, 오래 보관할 상태는 체크포인트나 스냅샷으로도 남겨 주세요.
            </p>
          ) : null}
          {state.revisions.length === 0 ? (
            <div className="rounded-xl bg-raised/65 p-5 text-sm text-fg-2">{r3c04StatusText("studio.r3c04Status.production.serverVersions.empty", "저장된 서버 revision 이력이 없어요.")}</div>
          ) : state.revisions.map((revision) => {
            const current = revision.revision === state.currentRevision;
            return (
              <article
                key={revision.revision}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-raised/65 p-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-mono text-sm font-bold">r{revision.revision}</h3>
                    {current ? <span className="text-xs font-semibold text-accent">현재</span> : null}
                  </div>
                  <p className="mt-1 text-xs text-fg-2">
                    {DATE_TIME_FORMATTER.format(new Date(revision.createdAt))}
                    {revision.restoredFromRevision ? ` · r${revision.restoredFromRevision}에서 복원` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className={buttonClass({ variant: "outline", size: "sm" })}
                  disabled={current || status !== "ready"}
                  onClick={() => restore(revision.revision)}
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                  서버 복원
                </button>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
