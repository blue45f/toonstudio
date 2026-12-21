import { Database, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SettingsDataFootprintVisualHud", ko, en);

export interface SettingsDataFootprintVisualHudProps {
  readonly ratingsCount: number;
  readonly readsCount: number;
  readonly subscriptionsCount: number;
  readonly reviewsCount: number;
  readonly collectionsCount: number;
  readonly recentCount: number;
  readonly className?: string;
}

function playDataSnapshotChime(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.17);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.19);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 480);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function SettingsDataFootprintVisualHud({
  ratingsCount,
  readsCount,
  subscriptionsCount,
  reviewsCount,
  collectionsCount,
  recentCount,
  className,
}: SettingsDataFootprintVisualHudProps) {
  useBilingualI18nRevision();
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

  const buckets = [
    { id: "ratings", label: bi("별점", "Ratings"), count: ratingsCount, fill: "var(--color-accent)", dot: "bg-accent" },
    { id: "reads", label: bi("읽음", "Reads"), count: readsCount, fill: "var(--color-good)", dot: "bg-good" },
    { id: "subs", label: bi("구독", "Subscriptions"), count: subscriptionsCount, fill: "var(--color-cool)", dot: "bg-cool" },
    {
      id: "collections",
      label: bi("리뷰·컬렉션", "Reviews & lists"),
      count: reviewsCount + collectionsCount,
      fill: "var(--spectrum-pigment-character, var(--color-accent))",
      dot: "bg-accent",
    },
    { id: "recent", label: bi("최근 기록", "Recent"), count: recentCount, fill: "var(--color-fg-3)", dot: "bg-fg-3" },
  ] as const;

  const totalRecords = buckets.reduce((acc, item) => acc + Math.max(0, item.count), 0);
  const denom = Math.max(1, totalRecords);

  const handleDataAudioBrief = () => {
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

    playDataSnapshotChime();
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `${totalRecords} local library records stored: ${ratingsCount} ratings, ${readsCount} read entries, ${subscriptionsCount} subscriptions.`
      : `현재 브라우저 서재 항목 총 ${totalRecords}건: 별점 ${ratingsCount}건, 읽음 ${readsCount}건, 구독 ${subscriptionsCount}건이 보관되어 있습니다.`;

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

  let cursorX = 0;

  return (
    <div
      data-testid="settings-data-footprint-visual-hud"
      aria-label={bi("로컬 서재 데이터 분포 시각화", "Local library data distribution visual")}
      className={cn("mb-4 rounded-2xl border border-line bg-panel/45 p-4", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <Database size={14} className="text-accent" aria-hidden="true" />
          {bi(`보관 항목 ${totalRecords}건`, `${totalRecords} stored items`)}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="speech"
            size="compact"
            bars={6}
            bpm={110}
          />
          <button
            type="button"
            data-testid="settings-data-footprint-audio-btn"
            aria-pressed={speaking}
            onClick={handleDataAudioBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? bi("브리핑 정지", "Stop brief") : bi("보관 요약 듣기", "Storage brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 12"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-card"
      >
        {totalRecords === 0 ? (
          <rect x={0} y={0} width={360} height={12} fill="var(--color-line)" />
        ) : (
          buckets.map((bucket) => {
            if (bucket.count <= 0) return null;
            const width = (bucket.count / denom) * 360;
            const x = cursorX;
            cursorX += width;
            return (
              <rect
                key={bucket.id}
                x={x}
                y={0}
                width={Math.max(4, width)}
                height={12}
                fill={bucket.fill}
              />
            );
          })
        )}
      </svg>

      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {buckets.map((bucket) => (
          <li key={bucket.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", bucket.dot)} />
            <span>{bucket.label}</span>
            <strong className="text-fg">{bucket.count}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
