import { Activity, ChevronDown, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "./AudioSpectrumMeter";
import { PageExtra } from "./scene/PageExtras";
import { cn } from "@/shared/lib/utils";

export type SurfaceTelemetryTone = "good" | "accent" | "cool" | "warn" | "muted";

export interface SurfaceTelemetrySegment {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly unit?: string;
  readonly tone?: SurfaceTelemetryTone;
}

export interface SurfaceTelemetryAudioHudProps {
  readonly title: string;
  readonly segments: readonly SurfaceTelemetrySegment[];
  readonly locale?: "ko" | "en" | (string & {});
  readonly summaryBadge?: string;
  readonly speechText?: string;
  readonly ariaLabel?: string;
  readonly briefLabel?: string;
  readonly stopLabel?: string;
  /** false로 전환되면 진행 중인 음성 브리핑과 재생 상태를 즉시 정리한다. */
  readonly active?: boolean;
  readonly testId?: string;
  readonly audioButtonTestId?: string;
  readonly className?: string;
}

const TONE_FILL: Readonly<Record<SurfaceTelemetryTone, string>> = {
  good: "var(--color-good)",
  accent: "var(--color-accent)",
  cool: "var(--color-cool, var(--color-accent))",
  warn: "var(--color-warn)",
  muted: "var(--color-fg-3)",
};

const TONE_DOT: Readonly<Record<SurfaceTelemetryTone, string>> = {
  good: "bg-good",
  accent: "bg-accent",
  cool: "bg-[var(--color-cool,var(--color-accent))]",
  warn: "bg-warn",
  muted: "bg-fg-3",
};

const TONE_CHORDS: Readonly<Record<SurfaceTelemetryTone, readonly number[]>> = {
  good: [523.25, 659.25, 783.99, 987.77],
  accent: [523.25, 659.25, 783.99, 1046.5],
  cool: [493.88, 659.25, 739.99, 987.77],
  warn: [440, 554.37, 659.25],
  muted: [440, 523.25, 659.25],
};

function safeMetric(raw: number): number {
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
}

function playTelemetryChord(dominantTone: SurfaceTelemetryTone, hasWarn: boolean): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = hasWarn ? TONE_CHORDS.warn : TONE_CHORDS[dominantTone];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = hasWarn ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.055);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.055);
      gain.gain.exponentialRampToValueAtTime(hasWarn ? 0.032 : 0.042, now + idx * 0.055 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.055 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 480);
  } catch {
    // Ignore unsupported Web Audio environments
  }
}

interface TelemetrySpeechSession {
  readonly stop: () => void;
}

// speechSynthesis.cancel()은 전역이므로 실제 음성을 소유한 HUD만 정리한다.
let currentTelemetrySpeech: TelemetrySpeechSession | null = null;

function claimTelemetrySpeech(stop: () => void): TelemetrySpeechSession {
  currentTelemetrySpeech?.stop();
  const session = { stop };
  currentTelemetrySpeech = session;
  return session;
}

function releaseTelemetrySpeech(session: TelemetrySpeechSession | null): boolean {
  if (!session || currentTelemetrySpeech !== session) return false;
  currentTelemetrySpeech = null;
  return true;
}

function cancelSpeechSynthesis(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * 화면의 숫자 분포와 음성 브리핑. 보조 정보라 그림 머리가 있으면 귀퉁이 단추 안으로 들어가고,
 * 없으면 '숫자로 보기' 한 줄로 접힌다. 화면의 본래 할 일(찾기·고르기·쓰기)이 먼저 보이게 하려는 배치다.
 */
export function SurfaceTelemetryAudioHud({
  title,
  segments,
  locale = "ko",
  summaryBadge,
  speechText,
  ariaLabel,
  briefLabel,
  stopLabel,
  active = true,
  testId = "surface-telemetry-audio-hud",
  audioButtonTestId = "surface-telemetry-audio-btn",
  className,
}: SurfaceTelemetryAudioHudProps) {
  const ko = locale === "ko" || locale.toLowerCase().startsWith("ko-");
  const [speaking, setSpeaking] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const speechRef = useRef<TelemetrySpeechSession | null>(null);

  const stopBrief = useCallback((updateDisplay = true) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const session = speechRef.current;
    speechRef.current = null;
    if (releaseTelemetrySpeech(session)) cancelSpeechSynthesis();
    if (updateDisplay) setSpeaking(false);
  }, []);

  useEffect(() => () => stopBrief(false), [stopBrief]);

  useEffect(() => {
    if (!active) stopBrief();
  }, [active, stopBrief]);

  const normalized = segments.map((seg) => ({
    ...seg,
    tone: seg.tone ?? "accent",
    safeValue: safeMetric(seg.value),
  }));

  const totalValue = normalized.reduce((acc, item) => acc + item.safeValue, 0);
  const positiveCount = normalized.filter((item) => item.safeValue > 0).length;
  const hasWarn = normalized.some((item) => item.tone === "warn" && item.safeValue > 0);
  const dominantSegment = normalized.reduce<(typeof normalized)[number] | null>(
    (best, item) => (!best || item.safeValue > best.safeValue ? item : best),
    null,
  );
  const activeFocusId = hoveredId ?? pinnedId;
  const focusedSegment = activeFocusId
    ? normalized.find((item) => item.id === activeFocusId) ?? null
    : null;
  const pinnedSegment = pinnedId
    ? normalized.find((item) => item.id === pinnedId) ?? null
    : null;

  const sharePercent = (safeVal: number): number =>
    totalValue > 0 ? Math.round((safeVal / totalValue) * 100) : 0;

  const togglePin = (id: string) => {
    setPinnedId((prev) => (prev === id ? null : id));
  };

  const handleAudioBrief = () => {
    if (!active) return;
    if (speaking) {
      stopBrief();
      return;
    }

    const chordTone = pinnedSegment?.tone ?? dominantSegment?.tone ?? "accent";
    playTelemetryChord(chordTone, pinnedSegment ? pinnedSegment.tone === "warn" : hasWarn);
    setPulseKey((prev) => prev + 1);
    setSpeaking(true);

    const breakdown = normalized
      .map((item) => {
        const pctSuffix = totalValue > 0 && normalized.length >= 2 ? ` (${sharePercent(item.safeValue)}%)` : "";
        return `${item.label} ${item.safeValue.toLocaleString()}${item.unit ?? ""}${pctSuffix}`;
      })
      .join(", ");
    const pinnedLead =
      pinnedSegment && totalValue > 0
        ? ko
          ? `${pinnedSegment.label} 집중 ${pinnedSegment.safeValue.toLocaleString()}${pinnedSegment.unit ?? ""} (${sharePercent(pinnedSegment.safeValue)}%). `
          : `Focus ${pinnedSegment.label} ${pinnedSegment.safeValue.toLocaleString()}${pinnedSegment.unit ?? ""} (${sharePercent(pinnedSegment.safeValue)}%). `
        : "";
    const script =
      speechText ?? `${pinnedLead}${title}${summaryBadge ? ` (${summaryBadge})` : ""}: ${breakdown}.`;

    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      try {
        const utter = new SpeechSynthesisUtterance(script);
        utter.lang = ko ? "ko-KR" : "en-US";
        utter.rate = 1.04;
        const session = claimTelemetrySpeech(() => stopBrief());
        speechRef.current = session;
        const finish = () => {
          // 이전 음성의 늦은 종료·오류 콜백은 새 브리핑 상태를 바꾸지 않는다.
          if (speechRef.current !== session) return;
          speechRef.current = null;
          releaseTelemetrySpeech(session);
          setSpeaking(false);
        };
        utter.onend = finish;
        utter.onerror = finish;
        window.speechSynthesis.speak(utter);
        // 실제 음성은 길이에 상관없이 종료 사건 또는 직접 중지할 때까지 유지한다.
        return;
      } catch {
        releaseTelemetrySpeech(speechRef.current);
        speechRef.current = null;
        // 음성을 사용할 수 없을 때만 아래 짧은 시각 피드백을 사용한다.
      }
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setSpeaking(false);
    }, 1100);
  };

  let cursorX = 0;
  let renderedPositiveIdx = 0;

  const foldLabel = ko ? "숫자로 보기" : "See the numbers";

  const numbers = (
    <div
      role="group"
      data-own-control-size=""
      data-testid={testId}
      aria-label={ariaLabel ?? title}
      className="min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex flex-wrap items-center gap-1.5 text-xs font-bold text-fg tabular-nums [word-break:keep-all]">
          <Activity size={14} className="shrink-0 text-accent" aria-hidden="true" />
          <span>{title}</span>
          {summaryBadge ? (
            <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-semibold text-fg-2">
              {summaryBadge}
            </span>
          ) : null}
          {focusedSegment && totalValue > 0 ? (
            <span
              data-testid={`${testId}-spotlight`}
              data-pinned={pinnedId === focusedSegment.id ? "true" : undefined}
              className="rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 text-[11px] font-bold text-accent"
            >
              {focusedSegment.label} · {sharePercent(focusedSegment.safeValue)}%
            </span>
          ) : null}
        </span>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={speaking}
            pulseKey={pulseKey}
            mode="ost"
            size="compact"
            bars={6}
            bpm={118}
          />
          <button
            type="button"
            data-testid={audioButtonTestId}
            aria-pressed={speaking}
            onClick={handleAudioBrief}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={13} aria-hidden="true" />
            {speaking
              ? (stopLabel ?? (ko ? "브리핑 정지" : "Stop brief"))
              : (briefLabel ?? (ko ? "음성 브리핑" : "Audio brief"))}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 10"
        aria-hidden="true"
        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-panel"
      >
        {totalValue <= 0 ? (
          <rect x={0} y={0} width={360} height={10} fill="var(--color-line)" />
        ) : (
          normalized.map((item) => {
            if (item.safeValue <= 0) return null;
            const rawWidth = (item.safeValue / totalValue) * 360;
            const x = cursorX;
            cursorX += rawWidth;
            renderedPositiveIdx += 1;
            const hasGapAfter = positiveCount > 1 && renderedPositiveIdx < positiveCount;
            const drawWidth = Math.max(2, hasGapAfter ? rawWidth - 1.5 : rawWidth);
            const dimmed = activeFocusId !== null && activeFocusId !== item.id;
            return (
              <rect
                key={item.id}
                x={x}
                y={0}
                rx={1.5}
                width={drawWidth}
                height={10}
                fill={TONE_FILL[item.tone]}
                opacity={dimmed ? 0.34 : 1}
                className="cursor-pointer"
                onClick={() => togglePin(item.id)}
                onPointerEnter={() => setHoveredId(item.id)}
                onPointerLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
              />
            );
          })
        )}
      </svg>

      <div
        role="listbox"
        aria-label={ko ? `${title} 항목` : `${title} items`}
        className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-fg-2"
      >
        {normalized.map((item) => {
          const dimmed = activeFocusId !== null && activeFocusId !== item.id;
          const isPinned = pinnedId === item.id;
          return (
            <span
              key={item.id}
              role="option"
              aria-selected={isPinned}
              tabIndex={0}
              data-segment-id={item.id}
              data-pinned={isPinned ? "true" : undefined}
              onClick={() => togglePin(item.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  togglePin(item.id);
                }
              }}
              onPointerEnter={() => setHoveredId(item.id)}
              onPointerLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
              className={cn(
                "inline-flex cursor-pointer select-none items-center gap-1.5 rounded-md px-1 py-0.5 tabular-nums transition-[opacity,background-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 motion-reduce:transition-none",
                isPinned && "bg-accent-soft/75 text-fg ring-1 ring-accent/35",
                dimmed && "opacity-45",
              )}
            >
              <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", TONE_DOT[item.tone])} />
              <span>{item.label}</span>
              <strong className="text-fg">
                {item.safeValue.toLocaleString()}
                {item.unit ?? ""}
              </strong>
              {totalValue > 0 && normalized.length >= 2 ? (
                <span className="text-[11px] text-fg-3">{sharePercent(item.safeValue)}%</span>
              ) : null}
            </span>
          );
        })}
      </div>
    </div>
  );

  return (
    <PageExtra
      inline={
        <details data-surface-telemetry-fold="true" className={cn("group/numbers min-w-0 rounded-xl border border-line", className)}>
          <summary
            aria-label={`${foldLabel}: ${ariaLabel ?? title}`}
            className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden"
          >
            <Activity size={16} aria-hidden="true" className="shrink-0" />
            <span>{foldLabel}</span>
            <ChevronDown size={16} aria-hidden="true" className="ml-auto shrink-0 transition-transform group-open/numbers:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="border-t border-line px-3.5 py-3">{numbers}</div>
        </details>
      }
    >
      {numbers}
    </PageExtra>
  );
}
