import { ShieldCheck, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface DeliveryGateStep {
  readonly id: string;
  readonly shortKo: string;
  readonly shortEn: string;
  readonly ok: boolean;
}

export interface DeliveryReadinessVisualMeterProps {
  readonly steps: readonly DeliveryGateStep[];
  readonly reviewApproved: boolean;
  readonly className?: string;
}

function playDeliveryGateTone(allPassed: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = allPassed ? [523.25, 659.25, 783.99, 1046.5] : [440.0, 523.25];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.065 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 520);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function DeliveryReadinessVisualMeter({
  steps,
  reviewApproved,
  className,
}: DeliveryReadinessVisualMeterProps) {
  const bt = useBilingual("DeliveryReadinessVisualMeter");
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

  const passedCount = steps.filter((step) => step.ok).length;
  const totalCount = Math.max(1, steps.length);
  const pct = Math.round((passedCount / totalCount) * 100);

  const handlePreflightAudio = () => {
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

    playDeliveryGateTone(passedCount === totalCount || reviewApproved);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `Delivery preflight ${passedCount} of ${totalCount} gates passed (${pct} percent). ${reviewApproved ? "Approved snapshot ready for official delivery." : "Review approval pending."}`
      : `전달 준비 게이트 ${totalCount}단계 중 ${passedCount}단계 통과(${pct}%). ${reviewApproved ? "공식 전달이 가능합니다." : "검수 승인이 필요합니다."}`;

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
        timerRef.current = window.setTimeout(() => setSpeaking(false), 4600);
        return;
      } catch {
        // Fallback timer below
      }
    }
    timerRef.current = window.setTimeout(() => setSpeaking(false), 1200);
  };

  return (
    <div
      data-testid="delivery-readiness-visual-meter"
      className={cn("mt-3 rounded-xl border border-line bg-card/85 p-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <ShieldCheck className="size-3.5 text-accent" aria-hidden="true" />
          {bt(`게이트 통과율 ${passedCount}/${totalCount} (${pct}%)`, `Gates ${passedCount}/${totalCount} (${pct}%)`)}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="sfx"
            size="compact"
            bars={7}
            bpm={120}
          />
          <button
            type="button"
            data-testid="delivery-readiness-audio-btn"
            aria-pressed={speaking}
            onClick={handlePreflightAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 className="size-3.5" aria-hidden="true" />
            {speaking ? bt("점검음 정지", "Stop audit") : bt("전달 준비 브리핑", "Preflight brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 540 52"
        aria-hidden="true"
        className="mt-2 h-auto w-full"
      >
        <line
          x1="45"
          y1="20"
          x2="495"
          y2="20"
          stroke="var(--color-line)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {steps.map((step, idx) => {
          const x = 45 + idx * 90;
          return (
            <g key={step.id} transform={`translate(${x}, 0)`}>
              <circle
                cx={0}
                cy={20}
                r={11}
                fill={step.ok ? "var(--color-good)" : "var(--color-panel)"}
                fillOpacity={step.ok ? 0.2 : 1}
                stroke={step.ok ? "var(--color-good)" : "var(--color-warn)"}
                strokeWidth="2"
              />
              <circle
                cx={0}
                cy={20}
                r={4}
                fill={step.ok ? "var(--color-good)" : "var(--color-warn)"}
              />
              <text
                x={0}
                y={45}
                textAnchor="middle"
                fill="var(--color-fg-2)"
                fontSize="9.5"
                fontWeight="700"
              >
                {isEn ? step.shortEn : step.shortKo}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
