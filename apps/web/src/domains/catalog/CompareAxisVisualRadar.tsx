import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type CompareVisualLensId =
  | "retention-completion"
  | "binge-velocity"
  | "global-simulrelease"
  | "superlike-ip-value";

export type CompareVisualCohortId =
  | "ep1-to-ep3"
  | "ep10-lock-in"
  | "season-finale";

export interface CompareAxisVisualRadarProps {
  readonly lens: CompareVisualLensId;
  readonly cohort: CompareVisualCohortId;
  readonly lensLabel: string;
  readonly cohortLabel: string;
}

const LENS_POLYGON: Readonly<Record<CompareVisualLensId, string>> = {
  "retention-completion": "40,8 62,36 42,56 18,36",
  "binge-velocity": "40,14 70,36 44,58 22,36",
  "global-simulrelease": "40,12 58,36 40,66 12,36",
  "superlike-ip-value": "40,10 66,36 40,62 10,36",
};

function playLensCue(lens: CompareVisualLensId): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes =
      lens === "retention-completion"
        ? [440, 554.37, 659.25]
        : lens === "binge-velocity"
          ? [493.88, 659.25, 783.99]
          : lens === "global-simulrelease"
            ? [392, 523.25, 659.25]
            : [523.25, 659.25, 880];
    notes.forEach((freq, idx) => {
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
    }, 480);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function CompareAxisVisualRadar({
  lens,
  cohort,
  lensLabel,
  cohortLabel,
}: CompareAxisVisualRadarProps) {
  const bt = useBilingual("CompareAxisVisualRadar");
  const lang = useI18n((s) => s.lang);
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

  const cohortZoneX = cohort === "ep1-to-ep3" ? 10 : cohort === "ep10-lock-in" ? 84 : 158;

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

    playLensCue(lens);
    setPulseKey((prev) => prev + 1);

    const script = lang.startsWith("en")
      ? `Active comparison lens: ${lensLabel}. Measurement window: ${cohortLabel}.`
      : `현재 비교 관점: ${lensLabel}. 측정 회차 구간: ${cohortLabel}.`;

    if (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(script);
        utterance.lang = lang.startsWith("en") ? "en-US" : "ko-KR";
        utterance.rate = 1.04;
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = () => setSpeaking(false);
        setSpeaking(true);
        window.speechSynthesis.speak(utterance);
        timerRef.current = window.setTimeout(() => setSpeaking(false), 5500);
        return;
      } catch {
        // 폴백
      }
    }

    setSpeaking(true);
    timerRef.current = window.setTimeout(() => setSpeaking(false), 600);
  };

  return (
    <div
      data-testid="compare-axis-visual-radar"
      className="mt-3 grid gap-3 rounded-xl border border-line bg-card p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center"
    >
      <svg viewBox="0 0 80 72" width={80} height={72} aria-hidden="true" className="shrink-0">
        <polygon points="40,6 72,36 40,66 8,36" fill="none" stroke="var(--color-line-strong)" strokeWidth="1.2" />
        <line x1="40" y1="6" x2="40" y2="66" stroke="var(--color-line)" strokeWidth="1" />
        <line x1="8" y1="36" x2="72" y2="36" stroke="var(--color-line)" strokeWidth="1" />
        <polygon
          points={LENS_POLYGON[lens]}
          fill="var(--color-accent)"
          fillOpacity="0.22"
          stroke="var(--color-accent)"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>

      <svg viewBox="0 0 236 62" aria-hidden="true" className="h-14 w-full rounded-lg bg-panel p-1.5">
        <rect
          x={cohortZoneX}
          y="6"
          width="68"
          height="50"
          rx="6"
          fill="var(--color-accent-soft)"
          stroke="var(--color-accent)"
          strokeWidth="1.4"
        />
        <path
          d="M16 18 Q76 26 118 32 T220 44"
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <text x="44" y="52" textAnchor="middle" fill="var(--color-fg-2)" fontSize="8.5" fontWeight="700">
          Ep 1–3
        </text>
        <text x="118" y="52" textAnchor="middle" fill="var(--color-fg-2)" fontSize="8.5" fontWeight="700">
          Ep 10
        </text>
        <text x="192" y="52" textAnchor="middle" fill="var(--color-fg-2)" fontSize="8.5" fontWeight="700">
          Finale
        </text>
      </svg>

      <div className="flex items-center justify-end gap-2">
        <AudioSpectrumMeter
          active={speaking}
          pulseKey={pulseKey}
          bpm={114}
          bars={6}
          mode="sfx"
          size="compact"
        />
        <button
          type="button"
          data-testid="compare-lens-audio-btn"
          aria-pressed={speaking}
          onClick={handleToggleSpeech}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          {speaking ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
          {speaking
            ? bt("안내 정지", "Stop brief")
            : bt("기준 음성 안내", "Lens audio brief")}
        </button>
      </div>
    </div>
  );
}
