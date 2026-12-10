import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { currentStudioLoraAccountScope, subscribeStudioLoraConnection } from "../ai/studio-lora-job-scope";
import { createIllustrationFalScopeGuard, type IllustrationFalScopeGuard } from "./illustration-fal-queue";
import { listIllustrationFalReceipts, queryIllustrationFalReceipt, subscribeIllustrationFalReceipts, type IllustrationFalReceiptRow } from "./illustration-fal-recovery";
import type { IllustrationRenderedLayer } from "./illustration-workbench-bridge";

interface Props {
  locked: boolean;
  onApply?: (image: IllustrationRenderedLayer, guard: IllustrationFalScopeGuard) => Promise<void>;
}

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
      try { verified.current?.(); }
      catch (cause) {
        reset(); setNotice(cause instanceof Error ? cause.message : "접수 기록이 바뀌었어요.");
      }
      try {
        setRows(listIllustrationFalReceipts({ actorId, accountScope: scope }).filter(row => row.access === "current"
          && row.state === "submitted" && row.requestId && row.recoveryState !== "cancelled"));
      } catch (cause) {
        reset(); setRows([]); setNotice(cause instanceof Error ? cause.message : "접수 기록을 읽지 못했어요.");
      }
    }
    reset(); refresh();
    const stopConnection = subscribeStudioLoraConnection(refresh);
    const stopReceipts = subscribeIllustrationFalReceipts(actorId, refresh);
    return () => { stopConnection(); stopReceipts(); reset(); };
  }, [actorId, scope, locked]);

  async function query(row: IllustrationFalReceiptRow) {
    if (pending.current || locked || !actorId || !scope) return;
    active.current?.dispose();
    verified.current = null;
    const abort = new AbortController();
    controller.current = abort;
    pending.current = true; setBusy(true); setPreview(null); setNotice("");
    try {
      const input = { actorId, accountScope: scope, signal: abort.signal };
      const guard = createIllustrationFalScopeGuard(input);
      active.current = guard;
      const outcome = await queryIllustrationFalReceipt({ ...input, signal: guard.signal }, row.operationId);
      guard.assertCurrent();
      if (outcome.state === "completed") {
        verified.current = outcome.assertReceiptCurrent;
        setPreview({ ...outcome.result, blendMode: "normal", name: bt("복구한 LoRA 이미지", "Recovered LoRA image") });
      } else {
        const labels = { queued: ["대기 중", "Queued"], running: ["생성 중", "Running"], failed: ["생성 실패", "Failed"],
          cancelled: ["취소됨", "Cancelled"], "not-found": ["요청을 찾을 수 없음", "Request not found"] } as const;
        const label = labels[outcome.state];
        setNotice(bt(label[0], label[1]));
      }
    } catch (cause) {
      if (!abort.signal.aborted) setNotice(cause instanceof Error ? cause.message : bt("조회 실패", "Query failed"));
    } finally {
      if (controller.current === abort) { pending.current = false; setBusy(false); }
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
    {rows.map(row => <button className="min-h-11 px-3" type="button" key={row.operationId} disabled={busy || locked}
      onClick={() => void query(row)}>{bt("기존 결과 조회", "Check existing result")} · {row.requestId}</button>)}
    {notice && <p role="status">{notice}</p>}
    {preview && <div><img src={preview.dataUrl} alt={preview.name} className="max-h-64 max-w-full object-contain" />
      {onApply ? <button className="min-h-11 px-3" type="button" disabled={busy || locked} onClick={() => void apply()}>
        {bt("복구한 이미지를 새 레이어로 적용", "Apply recovered image as a new layer")}</button> : <a download="lora.png" href={preview.dataUrl}>{bt("복구한 PNG 저장", "Save recovered PNG")}</a>}</div>}
  </section>;
}
