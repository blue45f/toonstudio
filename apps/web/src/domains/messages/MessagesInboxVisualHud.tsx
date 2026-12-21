import { MailCheck, MessageSquareDot, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { MessagingThreadSummary } from "@/platform/messaging-client";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { InboxTab } from "./MessagesThreadList";

export interface MessagesInboxVisualHudProps {
  readonly threads: readonly MessagingThreadSummary[];
  readonly tab: InboxTab;
  readonly className?: string;
}

function playInboxStatusChime(hasUnread: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasUnread ? [587.33, 739.99, 880.0] : [523.25, 659.25];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 460);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function MessagesInboxVisualHud({
  threads,
  tab,
  className,
}: MessagesInboxVisualHudProps) {
  const bt = useBilingual("MessagesInboxVisualHud");
  const isEn = getCurrentUiLocale().toLowerCase().startsWith("en");
  const [speaking, setSpeaking] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stats = useMemo(() => {
    let unreadThreads = 0;
    let totalUnreadMessages = 0;
    let pendingRequests = 0;
    let mutedOrBlocked = 0;
    let readThreads = 0;

    for (const thread of threads) {
      totalUnreadMessages += thread.unreadCount;
      if (thread.blocked || thread.mutedUntil) {
        mutedOrBlocked += 1;
      } else if (thread.state === "pending" || thread.incomingRequest) {
        pendingRequests += 1;
      } else if (thread.unreadCount > 0) {
        unreadThreads += 1;
      } else {
        readThreads += 1;
      }
    }

    return {
      total: Math.max(1, threads.length),
      unreadThreads,
      totalUnreadMessages,
      pendingRequests,
      mutedOrBlocked,
      readThreads,
    };
  }, [threads]);

  const segments = [
    {
      id: "unread",
      label: bt("안 읽음", "Unread"),
      count: stats.unreadThreads,
      fill: "var(--color-accent)",
      dot: "bg-accent",
    },
    {
      id: "pending",
      label: bt("수락 대기", "Pending"),
      count: stats.pendingRequests,
      fill: "var(--color-warn)",
      dot: "bg-warn",
    },
    {
      id: "read",
      label: bt("확인 완료", "Read"),
      count: stats.readThreads,
      fill: "var(--color-good)",
      dot: "bg-good",
    },
    {
      id: "muted",
      label: bt("알림 끔·차단", "Muted/Blocked"),
      count: stats.mutedOrBlocked,
      fill: "var(--color-fg-3)",
      dot: "bg-fg-3",
    },
  ] as const;

  const handleInboxAudio = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (speaking) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setSpeaking(false);
      return;
    }

    playInboxStatusChime(stats.totalUnreadMessages > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const tabLabelKo = tab === "requests" ? "요청함" : tab === "archived" ? "보관함" : "대화함";
    const tabLabelEn = tab === "requests" ? "requests" : tab === "archived" ? "archived" : "inbox";
    const script = isEn
      ? `${threads.length} threads in ${tabLabelEn}: ${stats.totalUnreadMessages} unread messages across ${stats.unreadThreads} threads, ${stats.pendingRequests} pending requests.`
      : `${tabLabelKo} 총 ${threads.length}개 대화 중 안 읽은 메시지 ${stats.totalUnreadMessages}건, 수락 대기 요청 ${stats.pendingRequests}건입니다.`;

    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(script);
        utter.lang = isEn ? "en-US" : "ko-KR";
        utter.rate = 1.04;
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utter);
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4500);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1200);
  };

  let cursorX = 0;

  return (
    <div
      data-testid="messages-inbox-visual-hud"
      aria-label={bt("메시지함 상태 분포 시각화", "Inbox conversation status visual")}
      className={cn("mb-3 rounded-2xl border border-line bg-card/85 p-3 sm:px-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg tabular-nums">
            {stats.totalUnreadMessages > 0 ? (
              <MessageSquareDot size={14} className="text-accent" aria-hidden="true" />
            ) : (
              <MailCheck size={14} className="text-good" aria-hidden="true" />
            )}
            {bt(
              `미열람 ${stats.totalUnreadMessages}건 · 대화 ${threads.length}개`,
              `${stats.totalUnreadMessages} unread · ${threads.length} threads`,
            )}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="speech"
            size="compact"
            bars={6}
            bpm={112}
          />
          <button
            type="button"
            data-testid="messages-inbox-audio-btn"
            aria-pressed={speaking}
            onClick={handleInboxAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? bt("브리핑 정지", "Stop brief") : bt("수신함 브리핑", "Inbox brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 10"
        aria-hidden="true"
        className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {segments.map((seg) => {
          if (seg.count <= 0) return null;
          const width = (seg.count / stats.total) * 360;
          const x = cursorX;
          cursorX += width;
          return (
            <rect
              key={seg.id}
              x={x}
              y={0}
              width={Math.max(4, width)}
              height={10}
              fill={seg.fill}
            />
          );
        })}
      </svg>

      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {segments.map((seg) => (
          <li key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dot)} />
            <span>{seg.label}</span>
            <strong className="text-fg">{seg.count}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
