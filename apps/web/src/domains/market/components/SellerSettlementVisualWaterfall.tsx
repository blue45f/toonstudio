import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import type { SettlementBreakdown } from "../models/market-creator-revenue-calculator";

export interface SellerSettlementVisualWaterfallProps {
  readonly breakdown: SettlementBreakdown;
  readonly isKo: boolean;
}

const RING_R = 18;
const RING_CIRC = 2 * Math.PI * RING_R;

function playSellerWaterfallChime(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [493.88, 659.25, 783.99, 987.77].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.065 + 0.02);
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
    // Web Audio 미지원 환경 무시
  }
}

export function SellerSettlementVisualWaterfall({
  breakdown,
  isKo,
}: SellerSettlementVisualWaterfallProps) {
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

  const grossTotal = Math.max(
    1,
    breakdown.netCreatorPayoutKrw +
      breakdown.platformFeeKrw +
      breakdown.pgFeeKrw +
      breakdown.withholdingTaxKrw,
  );
  const takeRatio = Math.max(0, Math.min(1, breakdown.creatorEffectiveTakeRatePercent / 100));
  const ringOffset = RING_CIRC * (1 - takeRatio);
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const fmt = (krw: number) =>
    isKo ? `${krw.toLocaleString("ko-KR")}원` : `${krw.toLocaleString("en-US")} KRW`;

  const handleToggleSpeech = () => {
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

    playSellerWaterfallChime();
    setPulseKey((prev) => prev + 1);

    const script = isKo
      ? `예상 창작자 실수령액 ${fmt(breakdown.netCreatorPayoutKrw)}, 실효 정산율 ${breakdown.creatorEffectiveTakeRatePercent}퍼센트, 플랫폼 수수료 ${fmt(breakdown.platformFeeKrw)}.`
      : `Estimated net payout ${fmt(breakdown.netCreatorPayoutKrw)}, effective take rate ${breakdown.creatorEffectiveTakeRatePercent} percent, platform fee ${fmt(breakdown.platformFeeKrw)}.`;

    if (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(script);
        utterance.lang = isKo ? "ko-KR" : "en-US";
        utterance.rate = 1.04;
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = () => setSpeaking(false);
        setSpeaking(true);
        window.speechSynthesis.speak(utterance);
        timerRef.current = window.setTimeout(() => setSpeaking(false), 6000);
        return;
      } catch {
        // 폴백
      }
    }

    setSpeaking(true);
    timerRef.current = window.setTimeout(() => setSpeaking(false), 600);
  };

  const trackW = 340;
  const netW = Math.round((breakdown.netCreatorPayoutKrw / grossTotal) * trackW);
  const platW = Math.round((breakdown.platformFeeKrw / grossTotal) * trackW);
  const pgW = Math.round((breakdown.pgFeeKrw / grossTotal) * trackW);
  const taxW = Math.max(0, trackW - netW - platW - pgW);

  return (
    <div
      data-testid="seller-settlement-visual-waterfall"
      className="mt-4 rounded-xl border border-line bg-panel/65 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3">
          <div className="relative grid size-11 shrink-0 place-items-center">
            <svg viewBox="0 0 44 44" className="size-11 -rotate-90" aria-hidden="true">
              <circle cx="22" cy="22" r={RING_R} fill="none" stroke="var(--color-line)" strokeWidth="4" />
              <circle
                cx="22"
                cy="22"
                r={RING_R}
                fill="none"
                stroke="var(--color-good)"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={RING_CIRC}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <span className="absolute font-mono text-[10px] font-bold tabular-nums text-fg">
              {`${Math.round(breakdown.creatorEffectiveTakeRatePercent)}%`}
            </span>
          </div>
          <div>
            <p className="text-xs font-bold text-fg">
              {pick("실수령 · 수수료 · 원천징수 4단 배분 도식", "4-segment Net · Platform · PG · Tax Waterfall")}
            </p>
            <p className="mt-0.5 text-xs tabular-nums text-fg-2">
              {pick(
                `실수령 ${fmt(breakdown.netCreatorPayoutKrw)} · 플랫폼 ${breakdown.platformFeeRatePercent}% · PG·세금 각 3.3%`,
                `Net ${fmt(breakdown.netCreatorPayoutKrw)} · Platform ${breakdown.platformFeeRatePercent}% · PG & Tax 3.3%`,
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            bpm={116}
            bars={6}
            mode="speech"
            size="compact"
          />
          <button
            type="button"
            data-testid="seller-waterfall-voice-btn"
            aria-pressed={speaking}
            onClick={handleToggleSpeech}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3 py-1.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {speaking ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            {speaking
              ? pick("브리핑 정지", "Stop brief")
              : pick("실수령 음성 브리핑", "Payout audio brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 420 34"
        aria-hidden="true"
        className="mt-2.5 h-auto w-full rounded-lg border border-line bg-card p-1.5"
      >
        <rect x="10" y="8" width={trackW} height="18" rx="7" fill="var(--color-panel)" />
        {netW > 0 ? <rect x="10" y="8" width={netW} height="18" rx="6" fill="var(--color-good)" fillOpacity="0.88" /> : null}
        {platW > 0 ? <rect x={10 + netW} y="8" width={platW} height="18" fill="var(--color-accent)" fillOpacity="0.65" /> : null}
        {pgW > 0 ? <rect x={10 + netW + platW} y="8" width={pgW} height="18" fill="var(--color-warn)" fillOpacity="0.65" /> : null}
        {taxW > 0 ? <rect x={10 + netW + platW + pgW} y="8" width={taxW} height="18" rx="4" fill="var(--color-bad)" fillOpacity="0.5" /> : null}
        <text x="358" y="21" fill="var(--color-fg)" fontSize="9.5" fontWeight="700">
          {`${Math.round(breakdown.creatorEffectiveTakeRatePercent)}% Net`}
        </text>
      </svg>
    </div>
  );
}
