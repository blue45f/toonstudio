import { Cpu, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { cn } from "@/shared/lib/utils";

import type { TechTabId } from "./modern-tech-showcase-data";

export interface TechShowcaseTelemetryHudProps {
  readonly locale: "ko" | "en";
  readonly currentArchCount: number;
  readonly expandingArchCount: number;
  readonly supportedApis: number;
  readonly totalApis: number;
  readonly activeTab: TechTabId;
  readonly className?: string;
}

function playTechTelemetryChord(fullSupport: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = fullSupport ? [523.25, 659.25, 783.99, 1046.5] : [440.0, 554.37, 659.25];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.06 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 480);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function TechShowcaseTelemetryHud({
  locale,
  currentArchCount,
  expandingArchCount,
  supportedApis,
  totalApis,
  activeTab,
  className,
}: TechShowcaseTelemetryHudProps) {
  const ko = locale === "ko";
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

  const archTotal = Math.max(1, currentArchCount + expandingArchCount);
  const apiTotal = Math.max(1, totalApis);
  const archCurrentW = (currentArchCount / archTotal) * 172;
  const apiSupportedW = (supportedApis / apiTotal) * 172;

  const handleTelemetryAudio = () => {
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

    playTechTelemetryChord(supportedApis >= totalApis && totalApis > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = ko
      ? `기술 아키텍처 ${archTotal}개 축 중 현재 구현 ${currentArchCount}개, 확장 중 ${expandingArchCount}개이며, 브라우저 차세대 API ${totalApis}개 중 ${supportedApis}개가 지원됩니다.`
      : `${currentArchCount} of ${archTotal} architecture pillars live (${expandingArchCount} expanding), with ${supportedApis} of ${totalApis} browser APIs supported on ${activeTab}.`;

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

  return (
    <div
      data-testid="tech-showcase-telemetry-hud"
      aria-label={ko ? "아키텍처 구현 및 브라우저 API 지원율 시각화" : "Architecture maturity and browser API readiness visual"}
      className={cn("mt-5 rounded-2xl border border-line bg-card/80 p-3.5 sm:p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <Cpu size={14} className="text-accent" aria-hidden="true" />
          {ko
            ? `구현 축 ${currentArchCount}/${archTotal} · 런타임 API ${supportedApis}/${totalApis}`
            : `Pillars ${currentArchCount}/${archTotal} · Runtime APIs ${supportedApis}/${totalApis}`}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={6}
            bpm={118}
          />
          <button
            type="button"
            data-testid="tech-showcase-audio-btn"
            aria-pressed={speaking}
            onClick={handleTelemetryAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (ko ? "브리핑 정지" : "Stop brief")
              : (ko ? "기술 요약 듣기" : "Tech brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 12"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full"
      >
        <rect x={0} y={1} width={172} height={10} rx={5} fill="var(--color-panel)" />
        {currentArchCount > 0 ? (
          <rect x={0} y={1} width={Math.max(6, archCurrentW)} height={10} rx={5} fill="var(--color-good)" />
        ) : null}
        <rect x={188} y={1} width={172} height={10} rx={5} fill="var(--color-panel)" />
        {supportedApis > 0 ? (
          <rect x={188} y={1} width={Math.max(6, apiSupportedW)} height={10} rx={5} fill="var(--color-accent)" />
        ) : null}
      </svg>
    </div>
  );
}
