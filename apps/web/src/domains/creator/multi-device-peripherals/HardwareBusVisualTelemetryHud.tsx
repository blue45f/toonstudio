import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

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

  return (
    <div
      data-testid="hardware-bus-visual-telemetry-hud"
      className="rounded-2xl border border-line bg-card/85 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-fg">
            {bi("하드웨어 커맨드 버스 텔레메트리", "Hardware Command Bus Telemetry")}
          </span>
          <span className="rounded-full bg-panel px-2.5 py-0.5 font-mono font-semibold tabular-nums text-fg-2">
            {bi(
              `호환 ${readyCapabilityCount}/${totalCapabilityCount} · 지연 ${latencyText}`,
              `Ready ${readyCapabilityCount}/${totalCapabilityCount} · ${latencyText}`,
            )}
          </span>
          {connectedGamepadCount > 0 ? (
            <span className="rounded-full bg-good/15 px-2 py-0.5 font-semibold text-good">
              {bi(`패드 ${connectedGamepadCount}`, `Pad ${connectedGamepadCount}`)}
            </span>
          ) : null}
          <span className="hidden items-center gap-1 text-fg-3 sm:inline-flex">
            <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px]">F13</kbd>
            <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px]">F14</kbd>
            <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px]">F15</kbd>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={sounding}
            pulseKey={pulseKey}
            bpm={132}
            bars={6}
            mode="sfx"
            size="compact"
          />
          <button
            type="button"
            data-testid="hardware-bus-sound-check-btn"
            aria-pressed={sounding}
            onClick={handleTestTone}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
          >
            <Volume2 size={14} aria-hidden="true" />
            {bi("버스 응답음 시험", "Bus signal test")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 430 42"
        aria-hidden="true"
        className="mt-2.5 h-auto w-full rounded-xl border border-line bg-panel/70 p-1.5"
      >
        {NODES.map((node, idx) => {
          const x = 8 + idx * 84;
          const isLit = sounding || (idx === 1 && lastCommandSummary !== null);
          return (
            <g key={node.id}>
              <rect
                x={x}
                y="6"
                width="74"
                height="30"
                rx="8"
                fill={isLit ? "var(--color-accent-soft)" : "var(--color-card)"}
                stroke={isLit ? "var(--color-accent)" : "var(--color-line-strong)"}
                strokeWidth="1.4"
              />
              <circle
                cx={x + 13}
                cy="21"
                r="3.5"
                fill={isLit ? "var(--color-good)" : "var(--color-accent)"}
              />
              <text x={x + 42} y="25" textAnchor="middle" fill="var(--color-fg)" fontSize="9.5" fontWeight="700">
                {bi(node.ko, node.en)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
