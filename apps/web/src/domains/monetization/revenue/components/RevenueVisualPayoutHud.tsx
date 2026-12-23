import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { cn } from "@/shared/lib/utils";

export interface RevenueVisualPayoutHudProps {
  readonly grossKrw: number;
  readonly netKrw: number;
  readonly entryCount: number;
  readonly isKo: boolean;
  readonly className?: string;
}

const RING_R = 18;
const RING_CIRC = 2 * Math.PI * RING_R;

function playSettlementChime(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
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

export function RevenueVisualPayoutHud({
  grossKrw,
  netKrw,
  entryCount,
  isKo,
  className,
}: RevenueVisualPayoutHudProps) {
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

  const safeGross = Math.max(0, grossKrw);
  const safeNet = Math.max(0, Math.min(safeGross, netKrw));
  const deduction = Math.max(0, safeGross - safeNet);
  const netRatio = safeGross > 0 ? safeNet / safeGross : 0;
  const netPct = Math.round(netRatio * 100);
  const ringOffset = RING_CIRC * (1 - netRatio);

  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const fmtAmount = (v: number) =>
    isKo ? `${v.toLocaleString("ko-KR")}원` : `${v.toLocaleString("en-US")} KRW`;

  const handleToggleBrief = () => {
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

    playSettlementChime();
    setPulseKey((prev) => prev + 1);

    const script = isKo
      ? `총 집계 수익 ${fmtAmount(safeGross)}, 공제 후 예상 정산 순액 ${fmtAmount(safeNet)}, 순수익 비율 ${netPct}퍼센트, 기록 ${entryCount}건.`
      : `Gross revenue ${fmtAmount(safeGross)}, estimated net payout ${fmtAmount(safeNet)}, net share ${netPct} percent across ${entryCount} entries.`;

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
        timerRef.current = window.setTimeout(() => setSpeaking(false), 6500);
        return;
      } catch {
        // 폴백
      }
    }

    setSpeaking(true);
    timerRef.current = window.setTimeout(() => setSpeaking(false), 650);
  };

  const netBarWidth = safeGross > 0 ? Math.max(12, Math.round(netRatio * 240)) : 0;
  const feeBarWidth = safeGross > 0 ? Math.max(0, 240 - netBarWidth) : 0;

  return (
    <div
      data-testid="revenue-visual-payout-hud"
      className={cn("mt-4 rounded-2xl border border-line bg-panel/60 p-4", className)}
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
            <span className="absolute font-mono text-[11px] font-bold tabular-nums text-fg">
              {`${netPct}%`}
            </span>
          </div>
          <div>
            <p className="text-xs font-bold text-fg">
              {pick("총액 → 공제 → 순정산 워터폴", "Gross → Fee → Net Payout Waterfall")}
            </p>
            <p className="mt-0.5 text-xs tabular-nums text-fg-2">
              {pick(
                `예상 순액 ${fmtAmount(safeNet)} (공제 ${fmtAmount(deduction)})`,
                `Est. net ${fmtAmount(safeNet)} (fee ${fmtAmount(deduction)})`,
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            bpm={116}
            bars={7}
            mode="speech"
            size="compact"
          />
          <button
            type="button"
            data-testid="revenue-voice-brief-btn"
            aria-pressed={speaking}
            onClick={handleToggleBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3.5 py-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {speaking ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            {speaking
              ? pick("브리핑 정지", "Stop brief")
              : pick("정산 음성 브리핑", "Revenue voice brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 420 38"
        aria-hidden="true"
        className="mt-3 h-auto w-full rounded-xl border border-line bg-card p-2"
      >
        <text x="8" y="23" fill="var(--color-fg-2)" fontSize="10" fontWeight="700">
          {pick("배분", "Split")}
        </text>
        <rect x="52" y="10" width="240" height="18" rx="9" fill="var(--color-panel)" />
        {netBarWidth > 0 ? (
          <rect x="52" y="10" width={netBarWidth} height="18" rx="9" fill="var(--color-good)" fillOpacity="0.88" />
        ) : null}
        {feeBarWidth > 4 ? (
          <rect
            x={52 + netBarWidth}
            y="10"
            width={feeBarWidth}
            height="18"
            rx="6"
            fill="var(--color-warn)"
            fillOpacity="0.55"
          />
        ) : null}
        <text x="302" y="23" fill="var(--color-fg)" fontSize="10" fontWeight="700">
          {safeGross > 0 ? `${netPct}% Net` : pick("집계 대기", "No entries")}
        </text>
      </svg>
    </div>
  );
}
