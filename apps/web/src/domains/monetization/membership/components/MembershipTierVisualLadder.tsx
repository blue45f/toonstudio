import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";

import {
  formatMembershipKrw,
  type MembershipTier,
} from "../models/membership-model";

export interface MembershipTierVisualLadderProps {
  readonly tiers: readonly MembershipTier[];
  readonly monthlyRecurring: number;
  readonly isKo: boolean;
}

function playSupporterChord(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [392.0, 493.88, 587.33, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.07 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.07 + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.22);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 560);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function MembershipTierVisualLadder({
  tiers,
  monthlyRecurring,
  isKo,
}: MembershipTierVisualLadderProps) {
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

  if (tiers.length === 0) return null;

  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const sorted = [...tiers].sort((a, b) => a.monthlyPriceKrw - b.monthlyPriceKrw);
  const maxPrice = Math.max(1, ...sorted.map((item) => item.monthlyPriceKrw));
  const activeCount = sorted.filter((item) => item.isActive).length;
  const totalMembers = sorted.reduce((sum, item) => sum + item.memberCount, 0);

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

    playSupporterChord();
    setPulseKey((prev) => prev + 1);

    const mrrText = isKo
      ? formatMembershipKrw(monthlyRecurring)
      : `${monthlyRecurring.toLocaleString("en-US")} KRW`;
    const script = isKo
      ? `공개 등급 ${activeCount}개, 전체 서포터 ${totalMembers}명, 월 정기 후원 합계 ${mrrText}.`
      : `${activeCount} active tiers, ${totalMembers} supporters, monthly recurring total ${mrrText}.`;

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

  const visibleSteps = sorted.slice(0, 6);
  const colWidth = Math.floor(380 / Math.max(1, visibleSteps.length));

  return (
    <div
      data-testid="membership-tier-visual-ladder"
      className="mt-4 rounded-2xl border border-line bg-panel/60 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <p className="text-xs font-bold text-fg">
            {pick("후원 등급 계단 · 기여 분포 도식", "Supporter tier staircase & contribution map")}
          </p>
          <p className="mt-0.5 text-xs text-fg-3">
            {pick(
              `공개 ${activeCount}/${tiers.length}개 · 서포터 ${totalMembers}명`,
              `Active ${activeCount}/${tiers.length} · ${totalMembers} supporters`,
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            bpm={112}
            bars={7}
            mode="ost"
            size="compact"
          />
          <button
            type="button"
            data-testid="membership-ladder-voice-btn"
            aria-pressed={speaking}
            onClick={handleToggleSpeech}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3.5 py-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {speaking ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            {speaking
              ? pick("요약 정지", "Stop brief")
              : pick("등급 요약 듣기", "Tier audio brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 420 76"
        aria-hidden="true"
        className="mt-3 h-auto w-full rounded-xl border border-line bg-card p-2"
      >
        {visibleSteps.map((tier, idx) => {
          const barH = Math.max(12, Math.round((tier.monthlyPriceKrw / maxPrice) * 38));
          const x = 18 + idx * colWidth;
          const y = 48 - barH;
          const barW = Math.max(36, colWidth - 14);
          return (
            <g key={tier.id}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx="6"
                fill={tier.isActive ? "var(--color-accent)" : "var(--color-line-strong)"}
                fillOpacity={tier.isActive ? 0.85 : 0.45}
              />
              <text
                x={x + barW / 2}
                y="62"
                textAnchor="middle"
                fill="var(--color-fg)"
                fontSize="9.5"
                fontWeight="700"
              >
                {tier.name.slice(0, 8)}
              </text>
              <text
                x={x + barW / 2}
                y="73"
                textAnchor="middle"
                fill="var(--color-fg-3)"
                fontSize="8.5"
                fontWeight="600"
              >
                {`${tier.memberCount}p`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
