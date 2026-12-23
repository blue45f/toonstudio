import { FileImage, PackageCheck, ServerCog, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { PageExtra } from "@/shared/components/scene/PageExtras";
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
  const bars = segments.filter((seg) => seg.count > 0).map((seg, index, shown) => ({
    state: seg.state,
    fill: seg.fill,
    x: shown.slice(0, index).reduce((sum, before) => sum + before.count, 0) / safeTotal * 240,
    width: (seg.count / safeTotal) * 240,
  }));

  const stations = [
    { icon: FileImage, label: bt("원본", "Original"), live: true },
    { icon: ServerCog, label: bt("실행기", "Runner"), live: connected },
    { icon: PackageCheck, label: bt("결과", "Result"), live: connected },
  ] as const;

  return (
    <div
      data-testid="toolchain-pipeline-visual-hud"
      role="region"
      aria-label={bt("원본에서 결과까지, 지금 연결 상태", "From original to result, current connection")}
      className={className}
    >
      <ol className="m-0 grid list-none grid-cols-3 p-0 text-center">
        {stations.map(({ icon: Icon, label, live }, index) => (
          <li key={label} className="relative grid justify-items-center gap-1.5 text-sm font-semibold text-fg">
            {index > 0 ? (
              <span aria-hidden="true" className={cn("absolute -left-1/2 top-7 w-full border-t-2", live ? "border-good" : "border-dashed border-line-strong")} />
            ) : null}
            <span className={cn("relative grid size-14 place-items-center rounded-full border-2 bg-card", live ? "border-good text-good" : "border-dashed border-line-strong text-fg-2")}>
              <Icon size={24} strokeWidth={1.75} aria-hidden="true" />
            </span>
            {label}
          </li>
        ))}
      </ol>

      <div className="mt-4 flex items-center gap-3">
        <svg viewBox="0 0 240 16" preserveAspectRatio="none" aria-hidden="true" className="h-3 min-w-0 flex-1 overflow-hidden rounded-full bg-panel">
          {bars.map((bar) => <rect key={bar.state} x={bar.x} y={0} width={Math.max(2, bar.width)} height={16} fill={bar.fill} />)}
        </svg>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-fg-2">
          {bt(`준비 ${counts.available}/${totalTools}`, `Ready ${counts.available}/${totalTools}`)}
        </span>
      </div>

      <PageExtra>
        <div className="grid gap-3 pb-2 text-sm text-fg-2">
          <p className="m-0">
            <strong className="text-fg">
              {connected ? bt("ToonBridge 격리 연결됨", "ToonBridge isolated & online") : bt("ToonBridge 대기 · 원본 보호", "ToonBridge standby · original safe")}
            </strong>
            {" · "}{bt(trackCopy.ko, trackCopy.en)}
          </p>
          <p className="m-0">{bt("원본은 읽기만 하고, 결과에는 SHA-256·BOM 영수증이 붙어요.", "The original is read-only; results carry a SHA-256 and BOM receipt.")}</p>
          <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
            {segments.map((seg) => (
              <li key={seg.state} className="inline-flex items-center gap-1.5 tabular-nums">
                <span aria-hidden="true" className={cn("size-2 rounded-full", seg.dotClass)} />
                {bt(TOOL_STATE_LABELS[seg.state].ko, TOOL_STATE_LABELS[seg.state].en)}
                <strong className="text-fg">{seg.count}</strong>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            <button
              type="button"
              data-testid="toolchain-runner-ping-btn"
              aria-pressed={pinging}
              onClick={handlePing}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3.5 text-sm font-semibold text-fg hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {pinging ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
              {bt("소리로 확인", "Check by sound")}
            </button>
            <AudioSpectrumMeter active={pinging} pulseKey={pulseKey} bpm={connected ? 132 : 88} bars={8} mode="sfx" size="compact" />
          </div>
        </div>
      </PageExtra>
    </div>
  );
}
