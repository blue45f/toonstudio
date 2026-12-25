import { ArrowUpCircle, CheckCircle2, Cloud, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type {
  CreatorMarketplaceCloudLibraryItem,
  CreatorMarketplaceCloudLibraryView,
} from "@/shared/lib/creator-marketplace-cloud-library-contract";

import { hasNewerCatalogRelease } from "../models/market-cloud-library-csv";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface CloudLibraryHealthVisualBarProps {
  readonly items: readonly CreatorMarketplaceCloudLibraryItem[];
  readonly newerReleaseCount: number;
  readonly view: CreatorMarketplaceCloudLibraryView;
  readonly className?: string;
}

function playLibraryHealthTone(hasUpdates: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = hasUpdates ? [493.88, 587.33, 783.99] : [523.25, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.075);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.075);
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.075 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.075 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.2);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 500);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

export function CloudLibraryHealthVisualBar({
  items,
  newerReleaseCount,
  view,
  className,
}: CloudLibraryHealthVisualBarProps) {
  const t = useBilingual("CloudLibraryHealthVisualBar");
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

  const health = useMemo(() => {
    let listedUpdatable = 0;
    let unlisted = 0;
    let studioConfirmed = 0;
    for (const item of items) {
      if (item.confirmation.state === "confirmed") studioConfirmed += 1;
      if (item.catalog.state === "unavailable") {
        unlisted += 1;
      } else if (item.updateState === "account-confirmed-current-head") {
        // Already confirmed at the current catalog head — not pending an update.
      } else if (
        item.updateState === "account-confirmed-update-available"
        || hasNewerCatalogRelease(item)
        || item.addedFrom.resourceVersion !== item.catalog.head.resourceVersion
      ) {
        listedUpdatable += 1;
      }
    }
    const listedTotal = Math.max(0, items.length - unlisted);
    const updatable = Math.min(listedTotal, Math.max(listedUpdatable, Math.max(0, newerReleaseCount)));
    const listedCurrent = Math.max(0, listedTotal - updatable);
    return {
      total: Math.max(1, items.length),
      listedCurrent,
      updatable,
      unlisted,
      studioConfirmed,
    };
  }, [items, newerReleaseCount]);

  const segments = [
    {
      id: "current",
      label: t("최신 유지", "Up to date"),
      count: health.listedCurrent,
      fill: "var(--color-good)",
      dot: "bg-good",
    },
    {
      id: "update",
      label: t("새 릴리스", "New release"),
      count: health.updatable,
      fill: "var(--color-accent)",
      dot: "bg-accent",
    },
    {
      id: "unlisted",
      label: t("비공개 전환", "Unlisted"),
      count: health.unlisted,
      fill: "var(--color-warn)",
      dot: "bg-warn",
    },
  ] as const;

  const segmentTotal = Math.max(
    1,
    segments.reduce((acc, seg) => acc + seg.count, 0),
  );

  const handleAudioStatus = () => {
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

    playLibraryHealthTone(health.updatable > 0);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const viewWord = view === "archived"
      ? (isEn ? "archived" : "보관")
      : (isEn ? "owned" : "소장");
    const script = isEn
      ? `${items.length} ${viewWord} assets: ${health.studioConfirmed} Studio installs confirmed, ${health.updatable} newer releases ready.`
      : `${viewWord} 소재 ${items.length}개 중 Studio 설치 확인 ${health.studioConfirmed}개, 새 릴리스 ${health.updatable}개입니다.`;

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
      data-testid="cloud-library-health-visual-bar"
      aria-label={t("보유 소재 상태 분포 시각화", "Owned asset status distribution visual")}
      className={cn("mt-3 rounded-2xl border border-line bg-card/90 p-3.5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
            <Cloud className="size-3.5 text-accent" aria-hidden="true" />
            {t("라이브러리 동기화 상태", "Library sync health")}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-panel px-2.5 py-0.5 text-fg-2 tabular-nums">
            <CheckCircle2 className="size-3 text-good" aria-hidden="true" />
            {t(`Studio 확인 ${health.studioConfirmed}`, `Studio confirmed ${health.studioConfirmed}`)}
          </span>
          {health.updatable > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 font-semibold text-accent tabular-nums">
              <ArrowUpCircle className="size-3" aria-hidden="true" />
              {t(`업데이트 ${health.updatable}`, `Updates ${health.updatable}`)}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="sfx"
            size="compact"
            bars={7}
            bpm={112}
          />
          <button
            type="button"
            data-testid="cloud-library-health-audio-btn"
            aria-pressed={speaking}
            onClick={handleAudioStatus}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 className="size-3.5" aria-hidden="true" />
            {speaking ? t("브리핑 정지", "Stop brief") : t("동기화 브리핑", "Sync brief")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 12"
        aria-hidden="true"
        className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-panel"
      >
        {segments.map((seg) => {
          if (seg.count <= 0) return null;
          const width = (seg.count / segmentTotal) * 360;
          const x = cursorX;
          cursorX += width;
          return (
            <rect
              key={seg.id}
              x={x}
              y={0}
              width={Math.max(4, width)}
              height={12}
              fill={seg.fill}
            />
          );
        })}
      </svg>

      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2">
        {segments.map((seg) => (
          <li key={seg.id} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dot)} />
            <span>{seg.label}</span>
            <strong className="text-fg">{seg.count}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
