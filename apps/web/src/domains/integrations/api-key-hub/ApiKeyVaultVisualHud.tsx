import { ShieldCheck, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

export interface ApiKeySlotVisualItem {
  readonly id: string;
  readonly shortLabel: string;
  readonly connected: boolean;
}

export interface ApiKeyVaultVisualHudProps {
  readonly slots: readonly ApiKeySlotVisualItem[];
  readonly className?: string;
}

function playVaultSealChime(connectedCount: number): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = connectedCount > 0 ? [523.25, 659.25, 783.99] : [440.0, 523.25];
    notes.forEach((freq, idx) => {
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

export function ApiKeyVaultVisualHud({
  slots,
  className,
}: ApiKeyVaultVisualHudProps) {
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

  const connectedCount = slots.filter((s) => s.connected).length;
  const totalCount = Math.max(1, slots.length);

  const handleVaultAudio = () => {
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

    playVaultSealChime(connectedCount);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = ko
      ? `브라우저 격리 키 슬롯 ${totalCount}개 중 ${connectedCount}개 활성 상태입니다. 모든 키는 서버에 저장되지 않고 로컬 메모리·세션에만 격리됩니다.`
      : `${connectedCount} of ${totalCount} browser-isolated key slots active. Keys remain isolated in local memory or tab session.`;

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

  const slotW = (360 - (totalCount - 1) * 8) / totalCount;

  return (
    <div
      data-testid="api-key-vault-visual-hud"
      aria-label={ko ? "브라우저 격리 키 슬롯 시각화" : "Browser-isolated key vault slots visual"}
      className={cn("mt-3 rounded-xl border border-line bg-card/80 p-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
          <ShieldCheck size={14} className="text-good" aria-hidden="true" />
          {ko ? "서버 미저장 · 로컬 브라우저 격리" : "Zero server storage · Browser-isolated"}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="sfx"
            size="compact"
            bars={5}
            bpm={114}
          />
          <button
            type="button"
            data-testid="api-key-vault-audio-btn"
            aria-pressed={speaking}
            onClick={handleVaultAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (ko ? "안내 정지" : "Stop brief")
              : (ko ? "보관 상태 듣기" : "Vault brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 36"
        aria-hidden="true"
        className="mt-2 h-9 w-full"
      >
        {slots.map((slot, idx) => {
          const x = idx * (slotW + 8);
          return (
            <g key={slot.id} transform={`translate(${x}, 0)`}>
              <rect
                x={0}
                y={2}
                width={slotW}
                height={32}
                rx={8}
                fill={slot.connected ? "var(--color-good)" : "var(--color-panel)"}
                fillOpacity={slot.connected ? 0.16 : 1}
                stroke={slot.connected ? "var(--color-good)" : "var(--color-line)"}
                strokeWidth="1.5"
              />
              <circle
                cx={12}
                cy={18}
                r={3.5}
                fill={slot.connected ? "var(--color-good)" : "var(--color-fg-3)"}
              />
              <text
                x={22}
                y={21.5}
                fill="var(--color-fg)"
                fontSize="10"
                fontWeight="700"
              >
                {slot.shortLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
