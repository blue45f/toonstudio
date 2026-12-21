import { Braces, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

export interface DeveloperContractVisualHudProps {
  readonly providersCount: number;
  readonly scopesCount: number;
  readonly eventsCount: number;
  readonly actionsCount: number;
  readonly safetyEnabledCount: number;
  readonly safetyTotalCount: number;
  readonly className?: string;
}

function playContractHandshakeTone(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [493.88, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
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

export function DeveloperContractVisualHud({
  providersCount,
  scopesCount,
  eventsCount,
  actionsCount,
  safetyEnabledCount,
  safetyTotalCount,
  className,
}: DeveloperContractVisualHudProps) {
  const lang = useI18n((state) => state.lang);
  const ko = lang.toLowerCase().startsWith("ko");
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

  const pillars = [
    { id: "scopes", label: ko ? "OAuth 권한" : "Scopes", count: scopesCount, fill: "var(--color-accent)", dot: "bg-accent" },
    { id: "events", label: ko ? "웹훅 이벤트" : "Events", count: eventsCount, fill: "var(--color-cool)", dot: "bg-cool" },
    { id: "actions", label: ko ? "MCP 액션" : "Actions", count: actionsCount, fill: "var(--color-good)", dot: "bg-good" },
    { id: "safety", label: ko ? "안전 가드" : "Safety guards", count: safetyEnabledCount, fill: "var(--color-warn)", dot: "bg-warn" },
  ] as const;

  const totalTokens = Math.max(
    1,
    pillars.reduce((acc, item) => acc + Math.max(0, item.count), 0),
  );

  const handleContractAudio = () => {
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

    playContractHandshakeTone();
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = ko
      ? `공급자 ${providersCount}개 연동 계약: 권한 범위 ${scopesCount}개, 웹훅 이벤트 ${eventsCount}개, 액션 ${actionsCount}개, 안전 가드 ${safetyTotalCount}개 중 ${safetyEnabledCount}개 활성.`
      : `${providersCount} provider contracts: ${scopesCount} scopes, ${eventsCount} events, ${actionsCount} actions, and ${safetyEnabledCount} of ${safetyTotalCount} safety guards active.`;

    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(script);
        utter.lang = ko ? "ko-KR" : "en-US";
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
      data-testid="developer-contract-visual-hud"
      aria-label={ko ? "개발자 API 계약 토큰 분포 시각화" : "Developer API contract token mix visual"}
      className={cn("mb-5 rounded-2xl border border-line bg-card/85 p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <Braces size={14} className="text-accent" aria-hidden="true" />
          {ko
            ? `계약 표면 ${totalTokens}개 토큰 · 안전 가드 ${safetyEnabledCount}/${safetyTotalCount}`
            : `${totalTokens} contract tokens · ${safetyEnabledCount}/${safetyTotalCount} guards`}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="sfx"
            size="compact"
            bars={6}
            bpm={116}
          />
          <button
            type="button"
            data-testid="developer-contract-audio-btn"
            aria-pressed={speaking}
            onClick={handleContractAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (ko ? "브리핑 정지" : "Stop brief")
              : (ko ? "계약 요약 듣기" : "Contract brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 12"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-panel"
      >
        {pillars.map((pillar) => {
          if (pillar.count <= 0) return null;
          const width = (pillar.count / totalTokens) * 360;
          const x = cursorX;
          cursorX += width;
          return (
            <rect
              key={pillar.id}
              x={x}
              y={0}
              width={Math.max(4, width)}
              height={12}
              fill={pillar.fill}
            />
          );
        })}
      </svg>

      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {pillars.map((pillar) => (
          <li key={pillar.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", pillar.dot)} />
            <span>{pillar.label}</span>
            <strong className="text-fg">{pillar.count}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
