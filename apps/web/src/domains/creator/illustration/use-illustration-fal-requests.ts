import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { loadStudioFalApiKey } from "../ai/studio-lora-fal";

import { createIllustrationFalScopeGuard, type IllustrationFalScopeGuard } from "./illustration-fal-queue";
import {
  canCancelIllustrationFalReceipt as canCancelSubmittedReceipt, cancelIllustrationFalReceipt, listIllustrationFalReceipts, subscribeIllustrationFalReceipts,
  type IllustrationFalQueryResult, type IllustrationFalReceiptRow, type IllustrationFalRecoveryScope,
} from "./illustration-fal-recovery";
import { currentIllustrationTrainedModelScope, subscribeIllustrationTrainedModels } from "./illustration-trained-models";
import type { IllustrationRunnerProps } from "./use-illustration-tool-runner";

export interface IllustrationFalRequestsProps extends Pick<IllustrationRunnerProps, "actorId" | "document" | "documentIdentity" | "revision" | "region"> {
  readonly locked: boolean;
  readonly onRecover: (scope: IllustrationFalRecoveryScope, operationId: string, label: string) => Promise<IllustrationFalQueryResult | undefined>;
}

interface ReceiptSnapshot {
  readonly actorId: IllustrationRunnerProps["actorId"];
  readonly currentActor: boolean;
  readonly hasKey: boolean;
  readonly accountScope: string | null;
  readonly rows: readonly IllustrationFalReceiptRow[];
  readonly error: string | null;
}

interface ReceiptOperation {
  readonly actorId: string;
  readonly accountScope: string;
  readonly operationId: string;
  readonly kind: "query" | "cancel";
  readonly sessionRevision?: number;
  readonly controller: AbortController;
}

function readReceiptSnapshot(actorId: IllustrationRunnerProps["actorId"]): ReceiptSnapshot {
  const currentActor = Boolean(actorId && getAuthUserId() === actorId);
  const hasKey = currentActor && Boolean(loadStudioFalApiKey().trim());
  const accountScope = currentActor && hasKey ? currentIllustrationTrainedModelScope(actorId) : null;
  const base = { actorId, currentActor, hasKey, accountScope, rows: [], error: null };
  if (!actorId || !accountScope) return base;
  try { return { ...base, rows: listIllustrationFalReceipts({ actorId, accountScope }) }; }
  catch (cause) { return { ...base, error: cause instanceof Error ? cause.message : "fal 요청 기록을 읽지 못했어요." }; }
}

export function canQueryIllustrationFalReceipt(row: IllustrationFalReceiptRow): boolean {
  return row.access === "current" && Boolean(row.requestId) && row.state === "submitted" && row.recoveryState !== "cancelled";
}

export function canCancelIllustrationFalReceipt(row: IllustrationFalReceiptRow): boolean {
  return row.access === "current" && canCancelSubmittedReceipt(row);
}

/** 자동 조회 없이 접수 원장만 구독한다. 외부 계정 값은 렌더에서 별도로 다시 읽지 않는다. */
export function useIllustrationFalRequests(input: IllustrationFalRequestsProps) {
  const bt = useBilingual("IllustrationFalRequestsPanel");
  const latest = useRef(input);
  const localize = useRef(bt);
  const mounted = useRef(false);
  const active = useRef<ReceiptOperation | null>(null);
  const [snapshot, setSnapshot] = useState(() => readReceiptSnapshot(input.actorId));
  const [pending, setPending] = useState<Pick<ReceiptOperation, "operationId" | "kind"> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => { latest.current = input; localize.current = bt; });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current?.controller.abort(); active.current = null; };
  }, []);

  const abortActive = useCallback(() => {
    const previous = active.current;
    active.current = null;
    previous?.controller.abort();
    setPending(null);
    return previous;
  }, []);
  const refresh = useCallback(() => {
    if (!mounted.current) return;
    const next = readReceiptSnapshot(latest.current.actorId);
    const previous = active.current;
    if (previous && (previous.actorId !== next.actorId || previous.accountScope !== next.accountScope
      || previous.sessionRevision !== undefined && previous.sessionRevision !== getAuthSessionRevision())) {
      abortActive();
      setNotice(localize.current("계정 또는 fal 키가 바뀌어 응답 대기를 중단했어요. 접수 기록은 보존했어요.", "The account or fal key changed. Waiting stopped and the receipt was kept."));
      setError(null);
    }
    setSnapshot(next);
  }, [abortActive]);

  useLayoutEffect(() => {
    abortActive(); setNotice(null); setError(null);
  }, [input.actorId, input.documentIdentity, input.document, input.revision,
    input.region.kind, input.region.x, input.region.y, input.region.width, input.region.height, abortActive]);
  useLayoutEffect(() => {
    const stopModels = subscribeIllustrationTrainedModels(input.actorId, refresh);
    const stopReceipts = subscribeIllustrationFalReceipts(input.actorId, refresh);
    refresh();
    return () => { stopModels(); stopReceipts(); };
    // 구독은 계정 수명에 묶고 이벤트에서는 최신 커밋의 props를 읽는다.
  }, [input.actorId, refresh]);

  const operate = async (kind: ReceiptOperation["kind"], operationId: string) => {
    if (!mounted.current || active.current || latest.current.locked) return;
    const current = readReceiptSnapshot(latest.current.actorId);
    setSnapshot(current);
    if (!current.actorId || !current.accountScope || current.error) return;
    const shown = snapshot.rows.find((item) => item.operationId === operationId);
    const row = current.rows.find((item) => item.operationId === operationId);
    if (!row || !shown || shown.actorId !== current.actorId || shown.accountScope !== current.accountScope
      || shown.requestId !== row.requestId || shown.modelId !== row.modelId) {
      setNotice(null);
      setError(bt("접수 기록이 바뀌었어요. 현재 요청 ID를 확인해 주세요.", "The receipt changed. Check the current request ID."));
      return;
    }
    if (!(kind === "query" ? canQueryIllustrationFalReceipt(row) : canCancelIllustrationFalReceipt(row))) return;
    const operation: ReceiptOperation = { actorId: current.actorId, accountScope: current.accountScope,
      operationId, kind, controller: new AbortController(),
      ...(kind === "cancel" ? { sessionRevision: getAuthSessionRevision() } : {}) };
    active.current = operation;
    setPending({ operationId, kind }); setNotice(null); setError(null);
    let guard: IllustrationFalScopeGuard | null = null;
    try {
      guard = createIllustrationFalScopeGuard({ ...operation, signal: operation.controller.signal });
      const scope = { actorId: operation.actorId, accountScope: operation.accountScope, signal: guard.signal };
      if (kind === "query") {
        const outcome = await latest.current.onRecover(scope, operationId, bt("복구한 fal 생성 결과", "Recovered fal image"));
        guard.assertCurrent();
        if (!mounted.current || active.current !== operation || !outcome) return;
        setNotice(outcome.state === "completed"
          ? bt("복구한 결과를 미리보기에 열었어요. 확인 후 ‘원고에 레이어로 적용’을 눌러 주세요.", "The recovered result is in preview. Review it, then choose ‘Apply as artwork layers’.")
          : outcome.state === "queued" ? bt("제공자가 요청을 대기열에서 처리하고 있어요. 나중에 다시 조회해 주세요.", "The request is queued. Check it again later.")
            : outcome.state === "running" ? bt("제공자가 그림을 생성하고 있어요. 나중에 다시 조회해 주세요.", "The provider is generating the image. Check it again later.")
              : outcome.state === "cancelled" ? bt("제공자 작업 취소가 확인됐어요.", "The provider confirmed cancellation.")
                : outcome.state === "not-found" ? bt("제공자에서 이 요청을 찾지 못했어요. 기기 기록은 보존했어요.", "The provider could not find this request. Its local receipt was kept.")
                  : bt("제공자가 요청 실패를 반환했어요. 새 생성 요청은 보내지 않았어요.", "The provider reported a failure. No new generation request was sent."));
      } else {
        const outcome = await cancelIllustrationFalReceipt({ ...scope, sessionRevision: operation.sessionRevision }, shown);
        guard.assertCurrent();
        if (!mounted.current || active.current !== operation) return;
        setNotice(outcome.state === "cancelled" ? bt("제공자 작업 취소가 확인됐어요.", "The provider confirmed cancellation.")
          : outcome.state === "requested" ? bt("제공자가 취소 요청을 접수했어요. 취소 완료는 아직 확인되지 않았어요. 상태를 다시 조회해 주세요.", "The provider accepted the cancellation request. Cancellation is not confirmed yet. Check the status again.")
            : outcome.state === "completed" ? bt("이미 완료된 작업이에요. 결과를 조회해 미리보기로 복구할 수 있어요.", "This job is already complete. Query it to recover the result in preview.")
              : bt("제공자에서 이 요청을 찾지 못했어요. 기기 기록은 보존했어요.", "The provider could not find this request. Its local receipt was kept."));
      }
    } catch (cause) {
      if (mounted.current && active.current === operation && !operation.controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : bt("요청을 확인하지 못했어요. 다시 조회해 주세요.", "The request could not be checked. Try querying it again."));
      }
    } finally {
      guard?.dispose();
      if (mounted.current && active.current === operation) { active.current = null; setPending(null); refresh(); }
    }
  };

  const sameActor = snapshot.actorId === input.actorId;
  const ready = sameActor && snapshot.currentActor && snapshot.hasKey && Boolean(snapshot.accountScope);
  return {
    rows: sameActor ? snapshot.rows : [], pending, busy: pending !== null, notice,
    error: error ?? (sameActor ? snapshot.error : null), ready,
    connectionReason: !sameActor || !snapshot.currentActor ? bt("로그인한 현재 계정에서 fal 요청 기록을 확인할 수 있어요.", "Sign in with the current account to view its fal receipts.")
      : !snapshot.hasKey || !snapshot.accountScope ? bt("내 AI 키 설정에서 fal 키를 연결하면 접수된 요청을 확인할 수 있어요.", "Connect a fal key in your AI key settings to view submitted requests.") : null,
    refresh, query: (operationId: string) => operate("query", operationId), cancelProvider: (operationId: string) => operate("cancel", operationId),
    stopWaiting: () => {
      const previous = abortActive();
      if (!previous) return;
      setNotice(previous.kind === "query"
        ? bt("조회 대기만 중단했어요. 접수된 fal 작업과 과금은 취소되지 않아요.", "Only local waiting stopped. The submitted fal job and its charges were not cancelled.")
        : bt("취소 응답 대기만 중단했어요. 이미 보낸 취소 요청은 되돌리지 않아요. 상태를 다시 조회해 주세요.", "Only waiting for the cancellation response stopped. A sent cancellation request is not reversed. Check the status again."));
    },
  };
}
