import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { StudioImportPlanItem } from "../workspace/import-compatibility";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("ImportCompatibilityVisualBar", ko, en);

export interface ImportCompatibilityVisualBarProps {
  readonly item: StudioImportPlanItem | null;
  readonly rejected?: boolean;
  readonly className?: string;
}

function playPreflightStatusTone(status: StudioImportPlanItem["status"] | "idle"): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes =
      status === "accepted"
        ? [523.25, 783.99]
        : status === "review"
          ? [440, 523.25]
          : status === "blocked"
            ? [311.13, 246.94]
            : [440, 554.37];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = status === "blocked" ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, now + idx * 0.085);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.085 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.085 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + 0.18);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 480);
  } catch {
    // Web Audio 미지원 환경 무시
  }
}

export function ImportCompatibilityVisualBar({
  item,
  rejected = false,
  className,
}: ImportCompatibilityVisualBarProps) {
  useBilingualI18nRevision();
  const [sounding, setSounding] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const effectiveStatus: StudioImportPlanItem["status"] | "idle" = rejected
    ? "blocked"
    : item?.status ?? "idle";
  const preservedCount = item?.preservedFeatures.length ?? 0;
  const lossCount = item?.losses.length ?? 0;
  const totalChecks = Math.max(1, preservedCount + lossCount);
  const preservedPct = item
    ? effectiveStatus === "blocked"
      ? 0
      : Math.round((preservedCount / totalChecks) * 100)
    : 100;

  const handlePlayTone = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    playPreflightStatusTone(effectiveStatus);
    setPulseKey((prev) => prev + 1);
    setSounding(true);
    timerRef.current = window.setTimeout(() => {
      setSounding(false);
      timerRef.current = null;
    }, 450);
  };

  const activeLane = !item
    ? "canvas"
    : ["glb", "gltf", "vrm", "obj"].includes(item.format)
      ? "3d"
      : ["wav", "mp3"].includes(item.format)
        ? "audio"
        : "canvas";

  return (
    <div
      data-testid="import-compatibility-visual-bar"
      role="region"
      aria-label={bi("파일 형식 경로 및 보존율 시각화", "File format routing and preservation meter")}
      className={cn("mt-4 rounded-xl border border-line bg-panel/60 p-3.5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-fg">
            {bi("원본 비파괴 라우팅 도식", "Non-destructive format routing")}
          </span>
          {item ? (
            <span className="rounded-full border border-line bg-card px-2.5 py-0.5 font-mono font-bold uppercase text-fg-2">
              .{item.format} · {bi(`보존 비율 ${preservedPct}%`, `Preserved ${preservedPct}%`)}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={sounding}
            pulseKey={pulseKey}
            bpm={118}
            bars={6}
            mode="sfx"
            size="compact"
          />
          <button
            type="button"
            data-testid="import-preflight-tone-btn"
            aria-pressed={sounding}
            onClick={handlePlayTone}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Volume2 size={14} aria-hidden="true" />
            {bi("호환성 신호음", "Preflight tone")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 450 56"
        role="img"
        aria-label={bi("2D 캔버스, 3D 장면, 오디오 작업실 형식 분기 도식", "Format routing diagram across 2D canvas, 3D stage, and audio studio")}
        className="mt-2.5 h-auto w-full rounded-lg border border-line bg-card p-1.5"
      >
        {(
          [
            {
              id: "canvas",
              x: 6,
              title: bi("2D 캔버스 · 패키지", "2D Canvas & Project"),
              formats: "TOON · PSD · ORA · PNG",
            },
            {
              id: "3d",
              x: 154,
              title: bi("3D 배경 · 포즈", "3D Stage & Pose"),
              formats: "GLB · glTF · VRM · OBJ",
            },
            {
              id: "audio",
              x: 302,
              title: bi("오디오 · 애니매틱", "Audio & Animatic"),
              formats: "MP3 · WAV",
            },
          ] as const
        ).map((lane) => {
          const isCurrent = activeLane === lane.id;
          return (
            <g key={lane.id}>
              <rect
                x={lane.x}
                y={6}
                width={142}
                height={44}
                rx={8}
                fill={isCurrent ? "var(--color-accent-soft)" : "var(--color-panel)"}
                stroke={isCurrent ? "var(--color-accent)" : "var(--color-line)"}
                strokeWidth={isCurrent ? 1.7 : 1.1}
              />
              <text x={lane.x + 71} y={24} textAnchor="middle" fill="var(--color-fg)" fontSize="10" fontWeight="700">
                {lane.title}
              </text>
              <text x={lane.x + 71} y={40} textAnchor="middle" fill="var(--color-fg-3)" fontSize="8.8" fontWeight="600">
                {lane.formats}
              </text>
            </g>
          );
        })}
      </svg>

      {item ? (
        <div className="mt-2.5 flex items-center gap-2.5 text-xs">
          <span className="shrink-0 font-semibold text-fg-2">{bi("보존도", "Fidelity")}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-card">
            <div
              className={cn(
                "h-full rounded-full",
                effectiveStatus === "accepted"
                  ? "bg-good"
                  : effectiveStatus === "review"
                    ? "bg-warn"
                    : "bg-bad",
              )}
              style={{ width: `${Math.max(effectiveStatus === "blocked" ? 8 : 12, preservedPct)}%` }}
            />
          </div>
          <span className="shrink-0 font-mono font-bold tabular-nums text-fg-2">
            {preservedCount}:{lossCount}
          </span>
        </div>
      ) : null}
    </div>
  );
}
