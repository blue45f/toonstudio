import { useEffect, useMemo, useRef, useState } from "react";
import { BellRing, Lock, Unlock } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { StudioLiveLock, StudioLiveRoom } from "./studio-live-collaboration-room";

export interface StudioLiveLayerLockStripProps {
  readonly room: StudioLiveRoom;
  readonly locks: readonly StudioLiveLock[];
  readonly activePageId: string;
  readonly activeLayerId?: string | null;
}

export function StudioLiveLayerLockStrip({
  room,
  locks,
  activePageId,
  activeLayerId = null,
}: StudioLiveLayerLockStripProps) {
  const [lockBusy, setLockBusy] = useState(false);
  const [attentionSent, setAttentionSent] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const targetResource = useMemo(
    () => (activeLayerId ? `layer:${activePageId}:${activeLayerId}` : `page:${activePageId}`),
    [activeLayerId, activePageId],
  );
  const targetLabel = activeLayerId ? "레이어" : "페이지";

  const existingLock = useMemo(
    () => locks.find((lock) => lock.resource === targetResource) ?? null,
    [locks, targetResource],
  );
  const ownedByMe = existingLock?.owner.sessionId === room.participant.sessionId;
  const lockedByPeer = Boolean(existingLock && !ownedByMe);

  const handleToggleLock = async () => {
    if (lockBusy || lockedByPeer) return;
    setLockBusy(true);
    setStatusError(null);
    try {
      if (ownedByMe) {
        const result = await room.releaseLockAsync(targetResource);
        if (result.status !== "released") {
          setStatusError(result.message || "잠금을 풀지 못했어요.");
        }
      } else {
        const result = await room.claimLockAsync(targetResource);
        if (result.status !== "acquired") {
          const ownerName = result.status === "denied" ? result.lock?.owner.displayName : undefined;
          setStatusError(
            ownerName ? `${ownerName}님이 잠금 중이에요.` : result.message || "잠금을 걸지 못했어요.",
          );
        }
      }
    } catch {
      setStatusError("잠금 상태를 바꾸지 못했어요.");
    } finally {
      setLockBusy(false);
    }
  };

  const handleAttentionPing = () => {
    setStatusError(null);
    const ok = room.requestAttention();
    if (!ok) {
      setStatusError("주목 핑을 보내지 못했어요.");
      return;
    }
    setAttentionSent(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setAttentionSent(false), 2_000);
  };

  return (
    <div
      className="flex flex-wrap items-center gap-1"
      data-studio-live-lock-strip="true"
      role="group"
      aria-label={`${targetLabel} 잠금 및 주목 핑`}
    >
      <button
        type="button"
        data-studio-live-layer-lock="true"
        data-studio-lock-resource={targetResource}
        disabled={lockBusy || lockedByPeer}
        aria-pressed={ownedByMe}
        title={
          lockedByPeer && existingLock
            ? resolveJosa(`${existingLock.owner.displayName}님이 ${targetLabel}을(를) 잠갔어요`)
            : ownedByMe
              ? `${targetLabel} 잠금 해제`
              : `내 ${targetLabel} 잠금 걸기`
        }
        onClick={() => void handleToggleLock()}
        className={cn(
          "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold [word-break:keep-all] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60",
          ownedByMe
            ? "border-accent/45 bg-accent-soft text-accent"
            : lockedByPeer
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-line/70 bg-card/85 text-fg-2 hover:bg-raised hover:text-fg",
        )}
      >
        {ownedByMe || lockedByPeer ? (
          <Lock size={13} className="shrink-0" aria-hidden />
        ) : (
          <Unlock size={13} className="shrink-0" aria-hidden />
        )}
        <span>
          {lockedByPeer && existingLock
            ? `${existingLock.owner.displayName} 잠금`
            : ownedByMe
              ? `${targetLabel} 잠금 중`
              : `${targetLabel} 잠금`}
        </span>
      </button>

      <button
        type="button"
        data-studio-live-attention-ping="true"
        onClick={handleAttentionPing}
        title="협업자 시선을 내 화면으로 부르기"
        className={cn(
          "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold [word-break:keep-all] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
          attentionSent
            ? "border-good/45 bg-good/10 text-good"
            : "border-line/70 bg-card/85 text-fg-2 hover:bg-raised hover:text-fg",
        )}
      >
        <BellRing size={13} className="shrink-0" aria-hidden />
        <span>{attentionSent ? "주목 전달됨" : "주목 핑"}</span>
      </button>

      {statusError ? (
        <span className="text-[11px] font-medium text-warn [word-break:keep-all]" role="status">
          {statusError}
        </span>
      ) : null}
    </div>
  );
}
