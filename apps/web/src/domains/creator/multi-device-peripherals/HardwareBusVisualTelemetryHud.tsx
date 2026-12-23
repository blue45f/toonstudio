import { ChevronDown, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface HardwareBusVisualTelemetryHudProps {
  readonly readyCapabilityCount: number;
  readonly totalCapabilityCount: number;
  readonly lastLatencyMs: number | null;
  readonly lastCommandSummary: string | null;
  readonly connectedGamepadCount: number;
}

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("HardwareBusVisualTelemetryHud", ko, en);

function playHardwareBusClick(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.05);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.05 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.05 + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.05);
      osc.stop(now + idx * 0.05 + 0.12);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 380);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

const NODES = [
  { id: "qr", ko: "QR 폰", en: "QR Phone" },
  { id: "pedal", ko: "풋 페달", en: "Pedal" },
  { id: "midi", ko: "MIDI·패드", en: "MIDI/Pad" },
  { id: "watch", ko: "워치 BLE", en: "Watch" },
  { id: "eink", ko: "E-Ink", en: "E-Ink" },
] as const;

export function HardwareBusVisualTelemetryHud({
  readyCapabilityCount,
  totalCapabilityCount,
  lastLatencyMs,
  lastCommandSummary,
  connectedGamepadCount,
}: HardwareBusVisualTelemetryHudProps) {
  useBilingualI18nRevision();
  const [sounding, setSounding] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleTestTone = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    playHardwareBusClick();
    setPulseKey((prev) => prev + 1);
    setSounding(true);
    timerRef.current = window.setTimeout(() => {
      setSounding(false);
      timerRef.current = null;
    }, 400);
  };

  const latencyText =
    lastLatencyMs !== null
      ? `${lastLatencyMs.toFixed(1)} ms`
      : bi("입력 대기", "Idle");

  /** 소리 시험을 하면 모두 켜지고, 평소에는 신호가 들어온 기기만 켜진다. */
  const isLit = (id: (typeof NODES)[number]["id"]): boolean =>
    sounding || (id === "pedal" && lastCommandSummary !== null) || (id === "midi" && connectedGamepadCount > 0);

  return (
    <section
      data-testid="hardware-bus-visual-telemetry-hud"
      aria-label={bi("연결 상태", "Connection status")}
      className="rounded-lg border border-line bg-panel px-4 pt-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-bold text-fg">{bi("연결 상태", "Connection status")}</h2>
        <p className="m-0 text-xs font-semibold tabular-nums text-fg-2">
          {bi(
            `호환 ${readyCapabilityCount}/${totalCapabilityCount} · 지연 ${latencyText}`,
            `Ready ${readyCapabilityCount}/${totalCapabilityCount} · ${latencyText}`,
          )}
          {connectedGamepadCount > 0 ? bi(` · 패드 ${connectedGamepadCount}`, ` · Pad ${connectedGamepadCount}`) : null}
        </p>
      </div>

      <ul className="m-0 mt-2 flex list-none flex-wrap gap-x-5 gap-y-2 p-0">
        {NODES.map((node) => (
          <li key={node.id} data-hardware-node={node.id} data-lit={isLit(node.id)} className="inline-flex items-center gap-2 text-sm text-fg">
            <span
              aria-hidden="true"
              className={cn("size-2.5 rounded-full border", isLit(node.id) ? "border-good bg-good" : "border-line-strong bg-transparent")}
            />
            {bi(node.ko, node.en)}
          </li>
        ))}
      </ul>

      <details className="group mt-2 border-t border-line">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          {bi("소리 시험", "Sound test")}
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 group-open:rotate-180" />
        </summary>
        <div className="flex flex-wrap items-center gap-3 pb-3">
          <button
            type="button"
            data-testid="hardware-bus-sound-check-btn"
            aria-pressed={sounding}
            onClick={handleTestTone}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
          >
            <Volume2 size={14} aria-hidden="true" />
            {bi("응답음 듣기", "Play signal")}
          </button>
          <AudioSpectrumMeter active={sounding} pulseKey={pulseKey} bpm={132} bars={6} mode="sfx" size="compact" />
          <span className="inline-flex items-center gap-1 text-fg-2">
            {["F13", "F14", "F15"].map((key) => (
              <kbd key={key} className="rounded bg-raised px-1.5 py-0.5 font-mono text-xs">{key}</kbd>
            ))}
          </span>
        </div>
      </details>
    </section>
  );
}
