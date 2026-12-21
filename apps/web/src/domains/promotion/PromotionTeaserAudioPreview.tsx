import { Music2, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type {
  PromotionReaChannelId,
  PromotionReaHookWindowId,
} from "./promotion-board-csv";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { cn } from "@/shared/lib/utils";

export interface PromotionTeaserAudioPreviewProps {
  readonly channel: PromotionReaChannelId;
  readonly hookWindow: PromotionReaHookWindowId;
  readonly postCount: number;
  readonly isKo: boolean;
  readonly className?: string;
}

const HOOK_AUDIO_PRESETS: Readonly<
  Record<
    PromotionReaHookWindowId,
    {
      readonly bpm: number;
      readonly notes: readonly number[];
      readonly curvePath: string;
      readonly koLabel: string;
      readonly enLabel: string;
    }
  >
> = {
  "3sec-thumb-stop": {
    bpm: 138,
    notes: [587.33, 783.99, 880.0],
    curvePath: "M4 22 Q46 4 98 10 T196 14 T276 8",
    koLabel: "3초 임팩트 스팅어 (138 BPM)",
    enLabel: "3s Impact Stinger (138 BPM)",
  },
  "15sec-cliffhanger": {
    bpm: 122,
    notes: [440.0, 523.25, 659.25, 783.99],
    curvePath: "M4 23 Q74 18 136 8 T216 5 T276 12",
    koLabel: "15초 클리프행어 빌드업 (122 BPM)",
    enLabel: "15s Cliffhanger Build (122 BPM)",
  },
  "60sec-worldview": {
    bpm: 98,
    notes: [392.0, 493.88, 587.33, 739.99],
    curvePath: "M4 22 C68 12, 132 20, 198 9 S248 6, 276 7",
    koLabel: "60초 세계관 테마 큐 (98 BPM)",
    enLabel: "60s World Theme Cue (98 BPM)",
  },
};

function playTeaserStinger(notes: readonly number[]): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.075);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.075);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.075 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.075 + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.22);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 620);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function PromotionTeaserAudioPreview({
  channel,
  hookWindow,
  postCount,
  isKo,
  className,
}: PromotionTeaserAudioPreviewProps) {
  const preset = HOOK_AUDIO_PRESETS[hookWindow];
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const [auditioning, setAuditioning] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const cueTimerRef = useRef<number | null>(null);
  const speechTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (cueTimerRef.current !== null) window.clearTimeout(cueTimerRef.current);
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleStingerAudition = () => {
    if (cueTimerRef.current !== null) window.clearTimeout(cueTimerRef.current);
    playTeaserStinger(preset.notes);
    setPulseKey((prev) => prev + 1);
    setAuditioning(true);
    cueTimerRef.current = window.setTimeout(() => {
      setAuditioning(false);
      cueTimerRef.current = null;
    }, 640);
  };

  const handleFunnelVoiceBrief = () => {
    if (speechTimerRef.current !== null) {
      window.clearTimeout(speechTimerRef.current);
      speechTimerRef.current = null;
    }
    if (speaking) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setSpeaking(false);
      return;
    }

    playTeaserStinger(preset.notes);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const channelEn =
      channel === "canvas-first-ep-hook"
        ? "Episode 1 direct cover card"
        : channel === "pixiv-comic-pv-reel"
          ? "Voice and motion teaser reel"
          : channel === "tapas-ink-earlybird"
            ? "Three-episode launch campaign"
            : "Indie circle cross-showcase";
    const channelKo =
      channel === "canvas-first-ep-hook"
        ? "첫 화 직행 표지 카드"
        : channel === "pixiv-comic-pv-reel"
          ? "성우·모션 예고 숏폼"
          : channel === "tapas-ink-earlybird"
            ? "초반 3화 동시 공개"
            : "동인·작가 연합 교차 소개";

    const script = isKo
      ? `${channelKo} 전략과 ${preset.koLabel} 리듬으로 공개 홍보글 ${postCount}건을 전환 설계합니다.`
      : `${channelEn} paired with ${preset.enLabel} across ${postCount} spotlight posts.`;

    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(script);
        utter.lang = isKo ? "ko-KR" : "en-US";
        utter.rate = 1.04;
        utter.onend = () => setSpeaking(false);
        utter.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utter);
        speechTimerRef.current = window.setTimeout(() => setSpeaking(false), 4600);
        return;
      } catch {
        // Fallback timer below
      }
    }
    speechTimerRef.current = window.setTimeout(() => setSpeaking(false), 1200);
  };

  return (
    <div
      data-testid="promotion-teaser-audio-preview"
      className={cn(
        "mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card/85 px-3.5 py-2.5",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
        <AudioSpectrumMeter
          active={auditioning || speaking}
          pulseKey={pulseKey}
          mode="ost"
          size="compact"
          bars={9}
          bpm={preset.bpm}
        />
        <span className="text-xs font-semibold text-fg">
          {isKo ? preset.koLabel : preset.enLabel}
        </span>
        <svg
          viewBox="0 0 280 28"
          aria-hidden="true"
          className="hidden h-7 w-40 text-accent sm:block"
        >
          <path
            d={preset.curvePath}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="promotion-teaser-stinger-btn"
          aria-pressed={auditioning}
          onClick={handleStingerAudition}
          className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <Music2 size={14} aria-hidden="true" />
          {pick("예고 사운드 시연", "Audition stinger")}
        </button>
        <button
          type="button"
          data-testid="promotion-teaser-voice-btn"
          aria-pressed={speaking}
          onClick={handleFunnelVoiceBrief}
          className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <Volume2 size={14} aria-hidden="true" />
          {speaking ? pick("브리핑 정지", "Stop brief") : pick("퍼널 음성 안내", "Voice brief")}
        </button>
      </div>
    </div>
  );
}
