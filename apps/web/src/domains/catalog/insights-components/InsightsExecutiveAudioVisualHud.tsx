import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 받지 못한 지표는 null이다. 0으로 그리거나 읽지 않는다. */
export interface InsightsExecutiveAudioVisualHudProps {
  readonly totalWorks: number | null;
  readonly webtoonCount: number | null;
  readonly webnovelCount: number | null;
  readonly fourPlusPct: number | null;
  readonly freeSharePct: number | null;
  readonly adaptPct: number | null;
  readonly topGenreName?: string;
}

function wholePercent(value: number | null): number | null {
  return value === null ? null : Math.max(0, Math.min(100, Math.round(value)));
}

function playInsightsDataChord(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [392.0, 523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.065 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.22);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 560);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function InsightsExecutiveAudioVisualHud({
  totalWorks,
  webtoonCount,
  webnovelCount,
  fourPlusPct,
  freeSharePct,
  adaptPct,
  topGenreName,
}: InsightsExecutiveAudioVisualHudProps) {
  const b = useBilingual("InsightsExecutiveAudioVisualHud");
  const lang = useI18n((s) => s.lang);
  const isKo = lang.startsWith("ko");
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

  const mediumTotal = (webtoonCount ?? 0) + (webnovelCount ?? 0);
  const wtPct = webtoonCount === null || webnovelCount === null || mediumTotal === 0 ? null : wholePercent((webtoonCount / mediumTotal) * 100);
  const safeFourPlus = wholePercent(fourPlusPct);
  const safeFree = wholePercent(freeSharePct);
  const safeAdapt = wholePercent(adaptPct);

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

    playInsightsDataChord();
    setPulseKey((prev) => prev + 1);

    const spoken = isKo
      ? [
          totalWorks === null ? null : `수록작 총 ${totalWorks}편`,
          topGenreName ? `최다 장르 ${topGenreName}` : null,
          wtPct === null ? null : `웹툰 비중 ${wtPct}퍼센트`,
          safeFourPlus === null ? null : `4점 이상 호평 ${safeFourPlus}퍼센트`,
          safeAdapt === null ? null : `원작 웹툰화 ${safeAdapt}퍼센트`,
        ]
      : [
          totalWorks === null ? null : `Catalog total ${totalWorks} works`,
          topGenreName ? `top genre ${topGenreName}` : null,
          wtPct === null ? null : `webtoon share ${wtPct} percent`,
          safeFourPlus === null ? null : `4-plus ratings ${safeFourPlus} percent`,
          safeAdapt === null ? null : `adaptation rate ${safeAdapt} percent`,
        ];
    const script = `${spoken.filter((part) => part !== null).join(", ")}.`;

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

  const bars = [
    { id: "wt", label: b("웹툰 비중", "Webtoon"), pct: wtPct, fill: "var(--color-cool)" },
    { id: "high", label: b("4점+ 호평", "4.0+ Rated"), pct: safeFourPlus, fill: "var(--color-good)" },
    { id: "free", label: b("무료·기다무", "Free/Wait"), pct: safeFree, fill: "var(--color-accent)" },
    { id: "adapt", label: b("원작 웹툰화", "Adapted"), pct: safeAdapt, fill: "var(--color-warn)" },
  ].flatMap(({ pct, ...bar }) => (pct === null ? [] : [{ ...bar, pct }]));

  return (
    <div
      data-testid="insights-executive-audiovisual-hud"
      className="mt-5 rounded-2xl border border-line bg-panel/60 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <span className="text-xs font-bold text-fg">
          {b("핵심 지표", "Key figures")}
        </span>
        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            bpm={112}
            bars={6}
            mode="speech"
            size="compact"
          />
          <button
            type="button"
            data-testid="insights-voice-brief-btn"
            aria-pressed={speaking}
            onClick={handleToggleBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {speaking ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            {speaking
              ? b("브리핑 정지", "Stop brief")
              : b("트렌드 음성 브리핑", "Trend audio brief")}
          </button>
        </div>
      </div>

      {bars.length > 0 ? <svg
        viewBox={`0 0 ${8 + bars.length * 108} 54`}
        style={{ width: `${bars.length * 25}%` }}
        aria-hidden="true"
        className="mt-2.5 h-auto min-w-40 rounded-xl border border-line bg-card p-2"
      >
        {bars.map((bar, idx) => {
          const x = 10 + idx * 108;
          const fillW = Math.max(6, Math.round((bar.pct / 100) * 94));
          return (
            <g key={bar.id}>
              <text x={x} y="15" fill="var(--color-fg-2)" fontSize="9.5" fontWeight="700">
                {bar.label}
              </text>
              <text x={x + 94} y="15" textAnchor="end" fill="var(--color-fg)" fontSize="9.5" fontWeight="800">
                {`${bar.pct}%`}
              </text>
              <rect x={x} y="24" width="94" height="14" rx="7" fill="var(--color-panel)" />
              <rect x={x} y="24" width={fillW} height="14" rx="7" fill={bar.fill} fillOpacity="0.85" />
            </g>
          );
        })}
      </svg> : null}
    </div>
  );
}
