import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { currentStudioLoraAccountScope, subscribeStudioLoraConnection } from "../ai/studio-lora-job-scope";
import { createIllustrationFalScopeGuard, type IllustrationFalScopeGuard } from "./illustration-fal-queue";
import {
  canCancelIllustrationFalReceipt, cancelIllustrationFalReceipt, listIllustrationFalReceipts,
  queryIllustrationFalReceipt, subscribeIllustrationFalReceipts, type IllustrationFalReceiptRow,
} from "./illustration-fal-recovery";
import type { IllustrationRenderedLayer } from "./illustration-workbench-bridge";

interface Props {
  locked: boolean;
  onApply?: (image: IllustrationRenderedLayer, guard: IllustrationFalScopeGuard) => Promise<void>;
}

const recoveryLabels = {
  queued: ["대기 중", "Queued"],
  running: ["생성 중", "Running"],
  completed: ["처리 완료", "Finished"],
  failed: ["생성 실패", "Generation failed"],
  "cancel-requested": ["취소 요청 접수 · 완료 미확인", "Cancellation requested · not confirmed"],
  cancelled: ["제공자 취소 완료", "Cancelled by provider"],
  "not-found": ["요청을 찾을 수 없음", "Request not found"],
} as const;

export function IllustrationReceiptPanel({ locked, onApply }: Props) {
  const bt = useBilingual("IllustrationReceiptPanel");
  const actorId = getAuthUserId();
  const scope = useSyncExternalStore(subscribeStudioLoraConnection, currentStudioLoraAccountScope, () => null);
  const [rows, setRows] = useState<readonly IllustrationFalReceiptRow[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<IllustrationRenderedLayer | null>(null);
  const active = useRef<IllustrationFalScopeGuard | null>(null);
  const verified = useRef<(() => void) | null>(null);
  const pending = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    function reset() {
      controller.current?.abort();
      controller.current = null;
      active.current?.dispose();
      active.current = null;
      verified.current = null;
      pending.current = false;
      setPreview(null); setBusy(false); setNotice("");
    }
    function refresh() {
      if (!actorId || !scope || getAuthUserId() !== actorId || currentStudioLoraAccountScope() !== scope) {
        reset(); setRows([]); return;
      }
      try { active.current?.assertCurrent(); verified.current?.(); }
      catch (cause) {
        reset(); setNotice(cause instanceof Error ? cause.message : "접수 기록이 바뀌었어요.");
      }
      try {
        setRows(listIllustrationFalReceipts({ actorId, accountScope: scope }).filter(row => row.access === "current"
          && row.state === "submitted" && row.requestId));
      } catch (cause) {
        reset(); setRows([]); setNotice(cause instanceof Error ? cause.message : "접수 기록을 읽지 못했어요.");
      }
    }
    reset(); refresh();
    const stopConnection = subscribeStudioLoraConnection(refresh);
    const stopReceipts = subscribeIllustrationFalReceipts(actorId, refresh);
    return () => { stopConnection(); stopReceipts(); reset(); };
  }, [actorId, scope, locked]);

  async function runReceiptAction(row: IllustrationFalReceiptRow, action: "query" | "cancel") {
    if (pending.current || locked || !actorId || !scope) return;
    active.current?.dispose();
    verified.current = null;
    const abort = new AbortController();
    controller.current = abort;
    pending.current = true; setBusy(true); setPreview(null); setNotice("");
    let guard: IllustrationFalScopeGuard | undefined;
    try {
      const input = { actorId, accountScope: scope, signal: abort.signal,
        ...(action === "cancel" ? { sessionRevision: getAuthSessionRevision() } : {}) };
      guard = createIllustrationFalScopeGuard(input);
      active.current = guard;
      const guardedInput = { ...input, signal: guard.signal };
      if (action === "cancel") {
        await cancelIllustrationFalReceipt(guardedInput, row);
        guard.assertCurrent();
        return;
      }
      const outcome = await queryIllustrationFalReceipt(guardedInput, row.operationId);
      guard.assertCurrent();
      if (outcome.state === "completed") {
        verified.current = outcome.assertReceiptCurrent;
        setPreview({ ...outcome.result, blendMode: "normal", name: bt("복구한 LoRA 이미지", "Recovered LoRA image") });
      }
    } catch (cause) {
      if (!abort.signal.aborted) setNotice(cause instanceof Error ? cause.message : action === "cancel"
        ? bt("취소 결과를 확인하지 못했어요.", "Could not confirm cancellation.")
        : bt("조회 실패", "Query failed"));
    } finally {
      if (controller.current === abort) {
        if (!verified.current) {
          guard?.dispose();
          active.current = null;
          controller.current = null;
        }
        pending.current = false;
        setBusy(false);
      }
    }
  }

  async function apply() {
    const guard = active.current;
    if (!onApply || !preview || !guard || pending.current || locked) return;
    pending.current = true; setBusy(true);
    try {
      guard.assertCurrent(); verified.current?.();
      await onApply(preview, { ...guard, assertCurrent: () => { guard.assertCurrent(); verified.current?.(); } });
    } catch (cause) {
      if (!guard.signal.aborted) setNotice(cause instanceof Error ? cause.message : bt("적용 실패", "Could not apply"));
    } finally {
      if (active.current === guard) { pending.current = false; setBusy(false); }
    }
  }

  if (!actorId || !scope || (!rows.length && !notice)) return null;
  return <section className="w-full space-y-2">
    <h4>{bt("접수된 LoRA 이미지", "Accepted LoRA images")}</h4>
    <ul className="space-y-2">
      {rows.map(row => {
        const label = row.recoveryState ? recoveryLabels[row.recoveryState] : undefined;
        return <li key={row.operationId} className="min-w-0 space-y-1">
          {row.recoveryState === "cancelled" ? <p className="break-all">{row.requestId}</p> : (
            <div className="flex flex-wrap items-center gap-2">
              <button className="min-h-11 min-w-11 max-w-full break-all px-3" type="button" disabled={busy || locked}
                onClick={() => void runReceiptAction(row, "query")}>{bt("기존 결과 조회", "Check existing result")} · {row.requestId}</button>
              {canCancelIllustrationFalReceipt(row) && <button className="min-h-11 min-w-11 px-3" type="button" disabled={busy || locked}
                onClick={() => void runReceiptAction(row, "cancel")}>{bt("제공자 작업 취소", "Cancel provider job")}</button>}
            </div>
          )}
          <p role="status">{label && bt(label[0], label[1])}</p>
        </li>;
      })}
    </ul>
    {notice && <p role="status">{notice}</p>}
    {preview && <div><img src={preview.dataUrl} alt={preview.name} className="max-h-64 max-w-full object-contain" />
      {onApply ? <button className="min-h-11 px-3" type="button" disabled={busy || locked} onClick={() => void apply()}>
        {bt("복구한 이미지를 새 레이어로 적용", "Apply recovered image as a new layer")}</button> : <a download="lora.png" href={preview.dataUrl}>{bt("복구한 PNG 저장", "Save recovered PNG")}</a>}</div>}
  </section>;
}
