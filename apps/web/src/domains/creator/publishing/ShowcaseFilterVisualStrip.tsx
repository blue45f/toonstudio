import { Compass, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface ShowcaseFilterVisualStripProps {
  readonly tab: string;
  readonly sort: string;
  readonly hasFacetFilter: boolean;
  readonly hasSearchQuery: boolean;
  readonly className?: string;
}

function playGalleryLensChime(activeCount: number): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = activeCount > 1 ? [523.25, 659.25, 783.99, 987.77] : [493.88, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.06 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 460);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function ShowcaseFilterVisualStrip({
  tab,
  sort,
  hasFacetFilter,
  hasSearchQuery,
  className,
}: ShowcaseFilterVisualStripProps) {
  const bt = useBilingual("ShowcaseFilterVisualStrip");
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

  const tabLabel =
    tab === "series"
      ? bt("시리즈", "Series")
      : tab === "following"
        ? bt("팔로잉", "Following")
        : tab === "saved"
          ? bt("북마크", "Saved")
          : bt("전체 작품", "All works");

  const sortLabel =
    sort === "likes"
      ? bt("좋아요순", "Most liked")
      : sort === "views"
        ? bt("조회순", "Most viewed")
        : bt("최신순", "Latest");

  const nodes = [
    { id: "tab", label: tabLabel, active: true },
    { id: "sort", label: sortLabel, active: sort !== "latest" && sort !== "recent" },
    { id: "facet", label: hasFacetFilter ? bt("세부 필터 켜짐", "Filtered") : bt("전체 범위", "All types"), active: hasFacetFilter },
    { id: "query", label: hasSearchQuery ? bt("검색어 적용", "Query active") : bt("검색 대기", "No query"), active: hasSearchQuery },
  ] as const;

  const activeLensCount = nodes.filter((n) => n.active).length;

  const handleLensAudio = () => {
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

    playGalleryLensChime(activeLensCount);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const script = isEn
      ? `Gallery lens: ${tabLabel}, sorted by ${sortLabel}, ${activeLensCount} of 4 exploration stages active.`
      : `전시 탐색 렌즈: ${tabLabel} 보기, ${sortLabel} 정렬, 4단계 중 ${activeLensCount}단계 조건이 활성 상태입니다.`;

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
    <div
      data-testid="showcase-filter-visual-strip"
      aria-label={bt("전시 탐색 렌즈 파이프라인 시각화", "Gallery exploration lens pipeline visual")}
      className={cn("mt-3 rounded-2xl border border-line bg-card/75 px-3.5 py-3", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg tabular-nums">
          <Compass size={14} className="text-accent" aria-hidden="true" />
          {bt(`탐색 렌즈 ${activeLensCount}/4 활성`, `${activeLensCount}/4 lenses active`)}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={5}
            bpm={112}
          />
          <button
            type="button"
            data-testid="showcase-filter-audio-btn"
            aria-pressed={speaking}
            onClick={handleLensAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking ? bt("안내 정지", "Stop brief") : bt("탐색 요약 듣기", "Lens brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 44"
        aria-hidden="true"
        className="mt-2 h-auto w-full max-w-2xl"
      >
        <line x1="45" y1="15" x2="315" y2="15" stroke="var(--color-line)" strokeWidth="2" strokeLinecap="round" />
        {nodes.map((node, idx) => {
          const cx = 45 + idx * 90;
          return (
            <g key={node.id} transform={`translate(${cx}, 0)`}>
              <circle
                cx={0}
                cy={15}
                r={9}
                fill={node.active ? "var(--color-accent)" : "var(--color-panel)"}
                fillOpacity={node.active ? 0.2 : 1}
                stroke={node.active ? "var(--color-accent)" : "var(--color-fg-3)"}
                strokeWidth="1.8"
              />
              <circle cx={0} cy={15} r={3} fill={node.active ? "var(--color-accent)" : "var(--color-fg-3)"} />
              <text x={0} y={37} textAnchor="middle" fill="var(--color-fg-2)" fontSize="9.5" fontWeight="700">
                {node.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
