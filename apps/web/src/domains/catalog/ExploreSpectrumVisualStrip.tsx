import { ArrowRight, Compass, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { GenreSpectrum } from "@/shared/components/ui/spectrum-bar";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { genreColor, spectrumGradient } from "@/shared/lib/genre-color";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

export interface ExploreSpectrumVisualStripProps {
  readonly selectedGenres: readonly string[];
  readonly fallbackGenres: readonly string[];
  readonly resultCount: number;
  readonly loading: boolean;
  readonly createHref: string;
}

const SPECTRUM_ART_SRC = "/assets/site-experience/site-art-v1/cards/nb-explore-spectrum-640.webp";

function playExploreGenreMoodChord(genre: string): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const g = genre.toLowerCase();
    const notes =
      g.includes("로맨스") || g.includes("순정")
        ? [392.0, 493.88, 587.33, 739.99]
        : g.includes("액션") || g.includes("무협")
          ? [329.63, 493.88, 659.25]
          : g.includes("미스터리") || g.includes("스릴러")
            ? [293.66, 349.23, 440.0, 554.37]
            : [349.23, 440.0, 523.25, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.065 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.24);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 620);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

/**
 * /explore 상단 장르 스펙트럼 비주얼 스트립.
 * 1) 선택 장르와 연동되는 OKLCH GenreSpectrum 컬러 바 + 1클릭 장르 무드 화음 청음
 * 2) 3D 포인터 틸트가 적용된 nb-explore-spectrum-640.webp 컴팩트 카드
 * 3) 탐색 결을 3컷 연출로 잇는 미니 SVG 다이어그램
 */
export function ExploreSpectrumVisualStrip({
  selectedGenres,
  fallbackGenres,
  resultCount,
  loading,
  createHref,
}: ExploreSpectrumVisualStripProps) {
  const bt = useBilingual("ExploreSpectrumVisualStrip");
  const tilt = usePointerTilt<HTMLDivElement>({ maxTilt: 4, perspectivePx: 900 });
  const [artFailed, setArtFailed] = useState(false);
  const [sounding, setSounding] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const activeList = selectedGenres.length > 0 ? selectedGenres : fallbackGenres;
  const displayGenres = activeList.length > 0 ? [...activeList] : ["판타지"];
  const panelColors = [
    genreColor(displayGenres[0] ?? "판타지", 0.7),
    genreColor(displayGenres[1] ?? displayGenres[0] ?? "로맨스", 0.72),
    genreColor(displayGenres[2] ?? displayGenres[0] ?? "액션", 0.68),
  ] as const;

  const spectrumHeadline =
    selectedGenres.length > 0
      ? formatI18nTemplate(bt("{v0} 스펙트럼 활성", "{v0} spectrum active"), {
          v0: selectedGenres.slice(0, 3).join(" · "),
        })
      : bt("18종 장르 스펙트럼 · 실시간 조건 탐색", "18-genre OKLCH spectrum · live filter");

  const spectrumCountCopy = loading
    ? bt("목록을 집계하는 중…", "Counting matching titles…")
    : formatI18nTemplate(bt("현재 조건 {v0}편", "{v0} matching titles"), {
        v0: resultCount.toLocaleString("ko-KR"),
      });

  const handleMoodSound = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    playExploreGenreMoodChord(displayGenres[0] ?? "판타지");
    setPulseKey((prev) => prev + 1);
    setSounding(true);
    timerRef.current = window.setTimeout(() => {
      setSounding(false);
      timerRef.current = null;
    }, 520);
  };

  return (
    <section
      data-testid="explore-spectrum-visual-strip"
      data-spectrum-domain="3d"
      aria-label={bt("장르 스펙트럼 비주얼 요약", "Genre spectrum visual summary")}
      className="atelier-chromatic-card grid min-w-0 gap-3.5 p-3.5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,0.95fr)] lg:items-center"
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="flex items-center gap-1"
            >
              {displayGenres.slice(0, 4).map((genre) => (
                <span
                  key={genre}
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: genreColor(genre, 0.7) }}
                />
              ))}
            </span>
            <p className="truncate text-xs font-bold text-fg [word-break:keep-all]">
              {spectrumHeadline}
            </p>
          </div>
          <span className="shrink-0 text-xs font-medium tabular-nums text-fg-2">
            {spectrumCountCopy}
          </span>
        </div>

        <div
          aria-hidden="true"
          data-testid="explore-spectrum-gradient-bar"
          className="h-2 w-full rounded-full"
          style={{ background: spectrumGradient(displayGenres) }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <GenreSpectrum
              genres={displayGenres}
              height={4}
              label={bt("선택 장르 스펙트럼 바", "Active genre spectrum bar")}
            />
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <AudioSpectrumMeter
              active={sounding}
              pulseKey={pulseKey}
              bpm={108}
              bars={5}
              mode="ost"
              size="compact"
            />
            <button
              type="button"
              data-testid="explore-mood-chord-btn"
              aria-pressed={sounding}
              onClick={handleMoodSound}
              className="inline-flex min-h-12 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg motion-reduce:transition-none"
            >
              <Volume2 size={13} aria-hidden="true" />
              <span>{bt("장르 무드음", "Mood chord")}</span>
            </button>
          </div>
        </div>
      </div>

      <div
        ref={tilt.ref}
        {...tilt.handlers}
        data-testid="explore-spectrum-art-card"
        className="atelier-emblem-stage relative aspect-video max-h-28 w-full lg:max-h-24"
      >
        {artFailed ? (
          <div
            data-testid="explore-spectrum-art-fallback"
            className="flex h-full w-full items-center justify-center gap-2 bg-panel px-3 text-xs font-medium text-fg-2 [word-break:keep-all]"
          >
            <Compass size={16} aria-hidden="true" />
            <span>{bt("장르 스펙트럼 탐색", "Genre spectrum explore")}</span>
          </div>
        ) : (
          <img
            src={SPECTRUM_ART_SRC}
            alt={bt("장르 스펙트럼 탐색 디오라마 아트워크", "Genre spectrum exploration diorama artwork")}
            width={640}
            height={360}
            loading="eager"
            decoding="async"
            onError={() => setArtFailed(true)}
            className="h-full w-full object-cover"
          />
        )}
      </div>

      <div className="flex min-w-0 items-center justify-between gap-3 border-t border-line/60 pt-3 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-3.5">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <svg
            data-testid="explore-three-cut-bridge-svg"
            viewBox="0 0 184 54"
            width={184}
            height={54}
            aria-hidden="true"
            className="h-12 w-full max-w-[11.5rem] shrink-0"
          >
            <rect x="2" y="4" width="46" height="46" rx="7" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.2" />
            <rect x="8" y="10" width="34" height="10" rx="3" fill={panelColors[0]} />
            <rect x="8" y="25" width="24" height="4" rx="2" fill="var(--color-fg-3)" opacity="0.55" />
            <rect x="8" y="33" width="32" height="10" rx="3" fill="var(--color-raised)" />

            <path d="M53 27h10m-3-3 3 3-3 3" fill="none" stroke="var(--color-fg-3)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />

            <rect x="68" y="4" width="46" height="46" rx="7" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.2" />
            <rect x="74" y="10" width="34" height="14" rx="3" fill={panelColors[1]} />
            <circle cx="84" cy="36" r="6" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="1" />
            <rect x="94" y="32" width="14" height="8" rx="2" fill="var(--color-fg-3)" opacity="0.45" />

            <path d="M119 27h10m-3-3 3 3-3 3" fill="none" stroke="var(--color-fg-3)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />

            <rect x="134" y="4" width="48" height="46" rx="7" fill="var(--color-panel)" stroke={panelColors[2]} strokeWidth="1.6" />
            <rect x="140" y="10" width="36" height="18" rx="3" fill={panelColors[2]} />
            <rect x="140" y="33" width="26" height="4" rx="2" fill="var(--color-fg)" opacity="0.7" />
            <rect x="140" y="40" width="18" height="4" rx="2" fill="var(--color-fg-3)" opacity="0.5" />
          </svg>
          <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">
            {bt("장르 결 → 3컷 연출 브리지", "Genre mood → 3-cut bridge")}
          </p>
        </div>

        <Link
          href={createHref}
          data-testid="explore-spectrum-bridge-link"
          data-spectrum-domain="draw"
          className="atelier-kinetic-pill ink-arrow shrink-0 min-h-11 px-3 text-xs font-semibold [word-break:keep-all]"
        >
          <span>{bt("바로 시작", "Start cut")}</span>
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
