import { Coins, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";
import { cn } from "@/shared/lib/utils";

export interface WalletPointsFlowVisualHudProps {
  readonly balance: number;
  readonly lifetimeEarned: number;
  readonly lifetimeSpent: number;
  readonly expiringSoon: number;
  readonly ownedCount: number;
  readonly className?: string;
}

function playShellCoinChime(hasBalance: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasBalance ? [659.25, 783.99, 1046.5] : [440.0, 523.25];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.06 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.17);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.19);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 480);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function WalletPointsFlowVisualHud({
  balance,
  lifetimeEarned,
  lifetimeSpent,
  expiringSoon,
  ownedCount,
  className,
}: WalletPointsFlowVisualHudProps) {
  const t = useBilingual("WalletPointsFlowVisualHud");
  const lang = useI18n((state) => state.lang);
  const isEn = lang.toLowerCase().startsWith("en");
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

  const totalPool = Math.max(1, balance + lifetimeSpent);
  const safeAvailable = Math.max(0, balance - expiringSoon);
  const safeWidth = (safeAvailable / totalPool) * 360;
  const expiringWidth = (Math.min(balance, expiringSoon) / totalPool) * 360;
  const spentWidth = (lifetimeSpent / totalPool) * 360;

  const handleWalletAudio = () => {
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

    playShellCoinChime(balance > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `Available balance ${balance} points, ${expiringSoon} points expiring within 30 days, ${ownedCount} exchanged assets.`
      : `사용 가능 잔액 ${balance}포인트, 30일 내 만료 예정 ${expiringSoon}포인트, 교환한 소재 ${ownedCount}개입니다.`;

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

  return (
    <section
      data-testid="wallet-points-flow-visual-hud"
      aria-label={t("포인트 적립·잔액·사용 흐름 시각화", "Points earned, balance, and spent flow visual")}
      className={cn("mt-6 rounded-3xl border border-line bg-card/85 p-4 sm:p-5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-fg tabular-nums">
            <Coins size={15} className="text-accent" aria-hidden="true" />
            {t(`적립·소진 흐름 (${lifetimeEarned}P)`, `Points flow (${lifetimeEarned}P)`)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="sfx"
            size="compact"
            bars={7}
            bpm={118}
          />
          <button
            type="button"
            data-testid="wallet-points-audio-btn"
            aria-pressed={speaking}
            onClick={handleWalletAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={14} aria-hidden="true" />
            {speaking ? t("브리핑 정지", "Stop brief") : t("지갑 잔액 듣기", "Listen balance")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 14"
        aria-hidden="true"
        className="mt-3 h-3.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {safeAvailable > 0 ? (
          <rect x={0} y={0} width={Math.max(4, safeWidth)} height={14} fill="var(--color-good)" />
        ) : null}
        {expiringSoon > 0 && balance > 0 ? (
          <rect
            x={safeWidth}
            y={0}
            width={Math.max(4, expiringWidth)}
            height={14}
            fill="var(--color-warn)"
          />
        ) : null}
        {lifetimeSpent > 0 ? (
          <rect
            x={safeWidth + expiringWidth}
            y={0}
            width={Math.max(4, spentWidth)}
            height={14}
            fill="var(--color-accent)"
          />
        ) : null}
      </svg>

      <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-2">
        <li className="inline-flex items-center gap-1.5 tabular-nums">
          <span aria-hidden="true" className="size-2 rounded-full bg-good" />
          <span>{t("여유 잔액", "Safe balance")}</span>
          <strong className="text-fg">{safeAvailable}P</strong>
        </li>
        <li className="inline-flex items-center gap-1.5 tabular-nums">
          <span aria-hidden="true" className="size-2 rounded-full bg-warn" />
          <span>{t("30일 내 만료", "Expiring 30d")}</span>
          <strong className="text-fg">{expiringSoon}P</strong>
        </li>
        <li className="inline-flex items-center gap-1.5 tabular-nums">
          <span aria-hidden="true" className="size-2 rounded-full bg-accent" />
          <span>{t("소재 교환 완료", "Exchanged")}</span>
          <strong className="text-fg">{lifetimeSpent}P</strong>
        </li>
      </ul>
    </section>
  );
}
