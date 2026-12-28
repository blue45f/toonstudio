import { AlertTriangle, Check, Info, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import "@/shared/components/manuscript/states/toast-balloon.css";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useToastStore, type Toast, type ToastTone } from "@/shared/lib/toast-store";
import { useUi } from "@/shared/lib/ui-store";
import { cn } from "@/shared/lib/utils";

const toneIcon: Record<ToastTone, typeof Check> = {
  success: Check,
  info: Info,
  error: AlertTriangle,
  default: Info,
};

const toneClass: Record<ToastTone, string> = {
  success: "text-good",
  info: "text-cool",
  error: "text-bad",
  default: "text-accent",
};

/** 말풍선 꼴: 알림 = 말, 오류 = 외침, 안내 = 나레이션 상자. 색이 아니라 모양으로도 갈린다. */
const toneBalloon: Record<ToastTone, "say" | "shout" | "narration"> = {
  success: "say",
  default: "say",
  error: "shout",
  info: "narration",
};

/** 물러나는 말풍선이 남아 있는 시간(toast-balloon.css 의 나감 140ms). */
const LEAVE_MS = 140;

/** 가게(store)에서 빠진 토스트를 140ms 동안 물러나는 그림으로만 남긴다(읽기·조작 대상 아님). */
function useLeavingToasts(toasts: readonly Toast[]): readonly Toast[] {
  const previous = useRef<readonly Toast[]>(toasts);
  const timersRef = useRef<Map<number, number>>(new Map());
  const [leaving, setLeaving] = useState<readonly Toast[]>([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    const live = new Set(toasts.map((item) => item.id));
    for (const id of live) {
      const pendingTimer = timers.get(id);
      if (pendingTimer !== undefined) {
        window.clearTimeout(pendingTimer);
        timers.delete(id);
      }
    }
    const removed = previous.current.filter((item) => !live.has(item.id));
    previous.current = toasts;
    if (removed.length === 0) {
      setLeaving((current) =>
        current.some((item) => live.has(item.id))
          ? current.filter((item) => !live.has(item.id))
          : current,
      );
      return;
    }
    const removedIds = new Set(removed.map((item) => item.id));
    setLeaving((current) => [
      ...current.filter((item) => !live.has(item.id) && !removedIds.has(item.id)),
      ...removed,
    ]);
    for (const item of removed) {
      const existing = timers.get(item.id);
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }
      const timer = window.setTimeout(() => {
        timers.delete(item.id);
        setLeaving((current) => current.filter((entry) => entry.id !== item.id));
      }, LEAVE_MS);
      timers.set(item.id, timer);
    }
  }, [toasts]);

  return leaving;
}

// 토스트 호스트 — 전역 1개 마운트. 좌하단 스위처·우하단 BackToTop 와 충돌하지 않도록
// 가운데 하단 정렬(모바일 바텀 내비 위)로 띄운다. aria-live=polite 로 안내한다.
// 꼴은 불투명 말풍선(유리·흐림 없음), 그림자는 떠 있는 면 하나(--elevation-2).
export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  const studioImmersive = useUi((state) => state.immersiveSurface === "studio");
  const bt = useBilingual("ToastHost");
  const leaving = useLeavingToasts(toasts);


  return (
    <div
      data-studio-immersive-offset={studioImmersive ? "true" : "false"}
      className="pointer-events-none fixed inset-x-0 bottom-[calc(max(1rem,var(--immersive-dock-clearance,0px))+env(safe-area-inset-bottom))] z-[95] flex flex-col items-center gap-3 px-4 max-md:bottom-[max(5rem,var(--immersive-dock-clearance,0px))]"
      style={
        studioImmersive
          ? { bottom: "calc(7.5rem + env(safe-area-inset-bottom))" }
          : undefined
      }
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const Icon = toneIcon[t.tone];
        return (
          <div key={t.id} className="ms-toast pointer-events-auto" data-balloon={toneBalloon[t.tone]} data-toast-state="shown" role={t.tone === "error" ? "alert" : undefined}>
            <Icon size={16} aria-hidden="true" className={cn("shrink-0", toneClass[t.tone])} />
            <span className="min-w-0 flex-1 line-clamp-2 break-words">{t.message}</span>
            {t.action ? (
              <button
                type="button"
                onClick={() => { dismiss(t.id); t.action?.onAction(); }}
                className="min-h-11 shrink-0 rounded-md px-2 font-semibold text-accent transition-colors hover:bg-raised motion-reduce:transition-none"
              >
                {t.action.label}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label={bt("알림 닫기", "Dismiss notification")}
              className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-md text-fg-3 transition-colors hover:bg-raised hover:text-fg motion-reduce:transition-none"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
      {leaving.map((t) => {
        const Icon = toneIcon[t.tone];
        return (
          <div key={`leaving-${t.id}`} className="ms-toast" data-balloon={toneBalloon[t.tone]} data-toast-state="leaving" aria-hidden="true" inert>
            <Icon size={16} aria-hidden="true" className={cn("shrink-0", toneClass[t.tone])} />
            <span className="min-w-0 flex-1 line-clamp-2 break-words">{t.message}</span>
            <span className="size-11 shrink-0" />
          </div>
        );
      })}
    </div>
  );
}
