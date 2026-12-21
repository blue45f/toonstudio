import { PlugZap, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import type { IntegrationProviderStatus } from "./integration-platform-types";

export interface IntegrationProviderVisualHudProps {
  readonly providers: readonly IntegrationProviderStatus[];
  readonly className?: string;
}

function playIntegrationPulse(hasReady: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = hasReady ? [523.25, 659.25, 783.99] : [440.0, 523.25];
    notes.forEach((freq, idx) => {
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

export function IntegrationProviderVisualHud({
  providers,
  className,
}: IntegrationProviderVisualHudProps) {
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

  const readyCount = providers.filter((p) => p.status === "ready").length;
  const manualCount = providers.filter((p) => p.status === "manual").length;
  const configCount = providers.filter((p) => p.status === "configuration-required").length;
  const approvalCount = providers.filter((p) => p.status === "approval-required").length;
  const executableCount = providers.filter((p) => p.executable).length;

  const segments = [
    { id: "ready", label: ko ? "준비됨" : "Ready", count: readyCount, fill: "var(--color-good)", dot: "bg-good" },
    { id: "manual", label: ko ? "수동 연결" : "Manual", count: manualCount, fill: "var(--color-cool)", dot: "bg-cool" },
    { id: "config", label: ko ? "설정 대기" : "Config needed", count: configCount, fill: "var(--color-warn)", dot: "bg-warn" },
    { id: "approval", label: ko ? "승인 대기" : "Approval", count: approvalCount, fill: "var(--color-accent)", dot: "bg-accent" },
  ] as const;

  const totalCount = Math.max(1, providers.length);

  const handleProviderAudio = () => {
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

    playIntegrationPulse(readyCount > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = ko
      ? `전체 연동 공급자 ${providers.length}개 중 즉시 실행 가능 ${executableCount}개, 준비됨 ${readyCount}개, 수동 ${manualCount}개, 설정 및 승인 대기 ${configCount + approvalCount}개입니다.`
      : `${executableCount} executable of ${providers.length} providers: ${readyCount} ready, ${manualCount} manual, and ${configCount + approvalCount} pending setup or approval.`;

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
      data-testid="integration-provider-visual-hud"
      aria-label={ko ? "연동 공급자 상태 분포 시각화" : "Integration provider readiness mix visual"}
      className={cn("mb-4 rounded-2xl border border-line bg-card/85 p-3.5 sm:p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <PlugZap size={14} className="text-accent" aria-hidden="true" />
          {ko
            ? `즉시 실행 ${executableCount}/${providers.length}개`
            : `${executableCount}/${providers.length} executable`}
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
            data-testid="integration-provider-audio-btn"
            aria-pressed={speaking}
            onClick={handleProviderAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (ko ? "브리핑 정지" : "Stop brief")
              : (ko ? "연동 현황 듣기" : "Provider brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 12"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-panel"
      >
        {segments.map((seg) => {
          if (seg.count <= 0) return null;
          const width = (seg.count / totalCount) * 360;
          const x = cursorX;
          cursorX += width;
          return (
            <rect
              key={seg.id}
              x={x}
              y={0}
              width={Math.max(4, width)}
              height={12}
              fill={seg.fill}
            />
          );
        })}
      </svg>

      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {segments.map((seg) => (
          <span key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dot)} />
            <span>{seg.label}</span>
            <strong className="text-fg">{seg.count}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
