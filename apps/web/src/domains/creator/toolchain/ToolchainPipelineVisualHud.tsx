import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { BridgeTrackId } from "./studio-production-toolchain-csv";
import {
  TOOL_STATE_LABELS,
  type StudioToolState,
} from "./studio-production-toolchain-labels";

export interface ToolchainPipelineVisualHudProps {
  readonly connected: boolean;
  readonly counts: Readonly<Record<StudioToolState, number>>;
  readonly totalTools: number;
  readonly activeTrack?: BridgeTrackId;
  readonly className?: string;
}

function playRunnerDiagnosticPing(connected: boolean): boolean {
  if (typeof window === "undefined") return false;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = connected ? [523.25, 659.25, 783.99] : [329.63, 261.63];
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = connected ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, now + index * 0.09);
      gain.gain.setValueAtTime(0.0001, now + index * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.075, now + index * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.09 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + index * 0.09);
      osc.stop(now + index * 0.09 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 520);
    return true;
  } catch {
    return false;
  }
}

const TRACK_SHORT_LABELS: Readonly<Record<BridgeTrackId, { readonly ko: string; readonly en: string }>> = {
  "flamenco-render-queue": { ko: "3D·6-Pass LT 큐", en: "3D & 6-Pass LT Queue" },
  "comfy-deterministic-seed": { ko: "SHA-256 시드 영수증", en: "SHA-256 Seed Receipt" },
  "natron-opentoonz-comp": { ko: "EXR 멀티패스 합성", en: "EXR Multi-Pass Comp" },
  "scribus-cmyk-preflight": { ko: "PDF/X-4 CMYK 인쇄", en: "PDF/X-4 CMYK Print" },
};

export function ToolchainPipelineVisualHud({
  connected,
  counts,
  totalTools,
  activeTrack = "flamenco-render-queue",
  className,
}: ToolchainPipelineVisualHudProps) {
  const bt = useBilingual("ToolchainPipelineVisualHud");
  const [pinging, setPinging] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const safeTotal = Math.max(1, totalTools);
  const segments: readonly {
    readonly state: StudioToolState;
    readonly count: number;
    readonly fill: string;
    readonly dotClass: string;
  }[] = [
    { state: "available", count: counts.available, fill: "var(--color-good)", dotClass: "bg-good" },
    { state: "connector", count: counts.connector, fill: "var(--color-cool)", dotClass: "bg-cool" },
    { state: "manual", count: counts.manual, fill: "var(--color-accent)", dotClass: "bg-accent" },
    { state: "unchecked", count: counts.unchecked, fill: "var(--color-accent)", dotClass: "bg-accent" },
    { state: "missing", count: counts.missing, fill: "var(--color-warn)", dotClass: "bg-warn" },
    { state: "blocked", count: counts.blocked, fill: "var(--color-fg-3)", dotClass: "bg-fg-3" },
  ];

  const handlePing = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    playRunnerDiagnosticPing(connected);
    setPulseKey((prev) => prev + 1);
    setPinging(true);
    timerRef.current = window.setTimeout(() => {
      setPinging(false);
      timerRef.current = null;
    }, 480);
  };

  const trackCopy = TRACK_SHORT_LABELS[activeTrack];
  let cursorX = 0;

  return (
    <div
      data-testid="toolchain-pipeline-visual-hud"
      role="region"
      aria-label={bt("비파괴 격리 파이프라인 및 도구 준비도 도식", "Non-destructive isolation pipeline and tool readiness diagram")}
      className={cn("rounded-2xl border border-line bg-panel/65 p-4 sm:p-5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold",
              connected ? "border-good/40 bg-good/12 text-fg" : "border-line bg-card text-fg-2",
            )}
          >
            <span
              aria-hidden="true"
              className={cn("size-2 rounded-full", connected ? "bg-good" : "bg-warn")}
            />
            {connected ? bt("ToonBridge 격리 연결됨", "ToonBridge isolated & online") : bt("ToonBridge 대기 · 원본 보호", "ToonBridge standby · original safe")}
          </span>
          <span className="rounded-full border border-accent/30 bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent">
            {bt(trackCopy.ko, trackCopy.en)}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <AudioSpectrumMeter
            active={pinging}
            pulseKey={pulseKey}
            bpm={connected ? 132 : 88}
            bars={8}
            mode="sfx"
            size="compact"
          />
          <button
            type="button"
            data-testid="toolchain-runner-ping-btn"
            aria-pressed={pinging}
            onClick={handlePing}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3.5 py-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {pinging ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
            {bt("실행기 음향 핑", "Runner acoustic ping")}
          </button>
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center">
        <svg
          viewBox="0 0 420 76"
          role="img"
          aria-label={bt("원본 원고에서 로컬 격리 실행기를 거쳐 재현 영수증만 남기는 3단계 구조", "Three-stage flow from read-only manuscript through isolated runner to SHA-256 receipt")}
          className="h-auto w-full rounded-xl border border-line bg-card p-2"
        >
          <rect x="8" y="14" width="112" height="48" rx="10" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.4" />
          <text x="64" y="34" textAnchor="middle" fill="var(--color-fg)" fontSize="11" fontWeight="700">
            {bt("원본 원고", "Original File")}
          </text>
          <text x="64" y="50" textAnchor="middle" fill="var(--color-good)" fontSize="9.5" fontWeight="700">
            {bt("읽기 전용 보호", "Read-Only Safe")}
          </text>

          <path d="M124 38 H150 M145 33 L151 38 L145 43" fill="none" stroke="var(--color-accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />

          <rect
            x="154"
            y="10"
            width="116"
            height="56"
            rx="12"
            fill="var(--color-accent-soft)"
            stroke={connected ? "var(--color-good)" : "var(--color-accent)"}
            strokeWidth="1.8"
          />
          <text x="212" y="33" textAnchor="middle" fill="var(--color-fg)" fontSize="11" fontWeight="700">
            ToonBridge
          </text>
          <text x="212" y="50" textAnchor="middle" fill="var(--color-fg-2)" fontSize="9.5" fontWeight="600">
            {connected ? bt("로컬 샌드박스 활성", "Local Sandbox Live") : bt("프로세스 분리 격리", "Process Isolated")}
          </text>

          <path d="M274 38 H300 M295 33 L301 38 L295 43" fill="none" stroke="var(--color-accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />

          <rect x="304" y="14" width="108" height="48" rx="10" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.4" />
          <text x="358" y="34" textAnchor="middle" fill="var(--color-fg)" fontSize="11" fontWeight="700">
            {bt("결과 + 영수증", "Output + Receipt")}
          </text>
          <text x="358" y="50" textAnchor="middle" fill="var(--color-accent)" fontSize="9.5" fontWeight="700">
            SHA-256 · BOM
          </text>
        </svg>

        <div className="rounded-xl border border-line bg-card p-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-fg">{bt("도구 준비도 분포", "Tool readiness split")}</span>
            <span className="font-mono font-semibold tabular-nums text-fg-2">
              {bt(`준비 ${counts.available}/${totalTools}`, `Ready ${counts.available}/${totalTools}`)}
            </span>
          </div>
          <svg
            viewBox="0 0 240 16"
            aria-hidden="true"
            className="mt-2 h-3.5 w-full overflow-hidden rounded-full bg-panel"
          >
            {segments.map((seg) => {
              if (seg.count <= 0) return null;
              const width = (seg.count / safeTotal) * 240;
              const x = cursorX;
              cursorX += width;
              return (
                <rect
                  key={seg.state}
                  x={x}
                  y={0}
                  width={Math.max(2, width)}
                  height={16}
                  fill={seg.fill}
                />
              );
            })}
          </svg>
          <ul className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-2">
            {segments.map((seg) => (
              <li key={seg.state} className="inline-flex items-center gap-1 tabular-nums">
                <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dotClass)} />
                <span>{bt(TOOL_STATE_LABELS[seg.state].ko, TOOL_STATE_LABELS[seg.state].en)}</span>
                <strong className="text-fg">{seg.count}</strong>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
