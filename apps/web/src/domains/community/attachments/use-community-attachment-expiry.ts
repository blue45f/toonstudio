import { useEffect, useState } from "react";
import type { CommunityUploadedAttachment } from "@toonstudio/contracts/community-attachments";

/** 렌더에서 시계를 읽지 않고 만료 시각·창 복귀 시점에 작성기의 게시 가능 상태를 갱신한다. */
export function useCommunityAttachmentExpiry(files: readonly CommunityUploadedAttachment[]) {
  const [observedTime, setObservedTime] = useState<number | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observe = () => {
      if (timer !== undefined) globalThis.clearTimeout(timer);
      const now = Date.now();
      setObservedTime(now);
      const nextExpiry = files.reduce((next, file) => {
        const expiry = Date.parse(file.expiresAt);
        return expiry > now && expiry < next ? expiry : next;
      }, Number.POSITIVE_INFINITY);
      // 긴 대기 중 시스템 시간이 바뀌어도 1분 안에 다시 맞추며, 실제 만료 직후에는 즉시 막는다.
      if (Number.isFinite(nextExpiry)) timer = globalThis.setTimeout(observe, Math.min(60_000, nextExpiry - now));
    };
    timer = globalThis.setTimeout(observe, 0);
    window.addEventListener("focus", observe);
    document.addEventListener("visibilitychange", observe);
    return () => {
      if (timer !== undefined) globalThis.clearTimeout(timer);
      window.removeEventListener("focus", observe);
      document.removeEventListener("visibilitychange", observe);
    };
  }, [files]);
  return {
    checked: observedTime !== null,
    expiredIds: files.filter((file) => !Number.isFinite(Date.parse(file.expiresAt))
      || (observedTime !== null && Date.parse(file.expiresAt) <= observedTime)).map((file) => file.id),
  };
}
