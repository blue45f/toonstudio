import { Headphones, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { StudioImmersiveCapabilitySnapshot, StudioImmersiveSupport } from "./studio-immersive-capabilities";

export interface ImmersiveSpatialVisualHudProps {
  readonly capabilities: StudioImmersiveCapabilitySnapshot | null;
  readonly className?: string;
}

type SpatialAzimuth = "idle" | "left" | "center" | "right";

function playSpatialBinauralSweep(): boolean {
  if (typeof window === "undefined") return false;
  const AudioCtx =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const stops: readonly { readonly pan: number; readonly freq: number; readonly offset: number }[] = [
      { pan: -0.85, freq: 392.0, offset: 0 },
      { pan: 0, freq: 493.88, offset: 0.22 },
      { pan: 0.85, freq: 587.33, offset: 0.44 },
    ];
    stops.forEach(({ pan, freq, offset }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.075, now + offset + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.22);
      if (typeof ctx.createStereoPanner === "function") {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(pan, now + offset);
        osc.connect(gain);
        gain.connect(panner);
        panner.connect(ctx.destination);
      } else {
        osc.connect(gain);
        gain.connect(ctx.destination);
      }
      osc.start(now + offset);
      osc.stop(now + offset + 0.24);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 850);
    return true;
  } catch {
    return false;
  }
}

function planeStroke(state: StudioImmersiveSupport | undefined, fallbackActive = false): string {
  if (state === "supported" || fallbackActive) return "var(--color-good)";
  if (state === "unsupported") return "var(--color-line-strong)";
  return "var(--color-accent)";
}

export function ImmersiveSpatialVisualHud({
  capabilities,
  className,
}: ImmersiveSpatialVisualHudProps) {
  const bt = useBilingual("ImmersiveSpatialVisualHud");
  const [azimuth, setAzimuth] = useState<SpatialAzimuth>("idle");
  const [pulseKey, setPulseKey] = useState(0);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => clearTimers, []);

  const handlePreviewSpatialAudio = () => {
    if (azimuth !== "idle") {
      clearTimers();
      setAzimuth("idle");
      return;
    }
    playSpatialBinauralSweep();
    setPulseKey((prev) => prev + 1);
    setAzimuth("left");
    timersRef.current = [
      window.setTimeout(() => setAzimuth("center"), 220),
      window.setTimeout(() => setAzimuth("right"), 440),
      window.setTimeout(() => setAzimuth("idle"), 720),
    ];
  };

  const xrReady =
    capabilities?.immersiveAr === "supported" || capabilities?.immersiveVr === "supported";
  const stage3dReady =
    capabilities?.webgl2 === "supported" || capabilities?.webgpu === "supported";

  return (
    <div
      data-testid="immersive-spatial-visual-hud"
      role="region"
      aria-label={bt("공간 깊이 레이어 및 시야각 레이더", "Spatial depth planes and FOV radar")}
      className={cn("rounded-3xl border border-line bg-panel p-5 shadow-sm", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <p className="text-xs font-bold text-accent">
            {bt("2D → 3D → XR 공간 시야각 도식", "2D → 3D → XR spatial FOV map")}
          </p>
          <p className="mt-0.5 text-xs text-fg-2">
            {xrReady
              ? bt("2D · 3D · XR 전 구간 활성", "2D · 3D · XR planes ready")
              : stage3dReady
                ? bt("2D · 3D 활성 (XR 자동 2D 폴백)", "2D · 3D ready (XR falls back to 2D)")
                : bt("표준 2D 원고 감상 보장", "Canonical 2D reading guaranteed")}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <AudioSpectrumMeter
            active={azimuth !== "idle"}
            pulseKey={pulseKey}
            bpm={108}
            bars={8}
            mode="ost"
            size="compact"
          />
          <button
            type="button"
            data-testid="immersive-spatial-audio-btn"
            aria-pressed={azimuth !== "idle"}
            onClick={handlePreviewSpatialAudio}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-3 py-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            {azimuth !== "idle" ? <VolumeX size={14} aria-hidden="true" /> : <Headphones size={14} aria-hidden="true" />}
            {azimuth !== "idle"
              ? bt(`패닝 · ${azimuth.toUpperCase()}`, `Pan · ${azimuth.toUpperCase()}`)
              : bt("공간 음향 패닝", "Spatial audio pan")}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 190"
        role="img"
        aria-label={bt("독자 시점에서 2D 원고, 2.5D 패럴랙스, 3D 배경, XR 곡면 무대로 확장되는 시야각 다이어그램", "Viewer FOV diagram expanding across 2D page, 2.5D parallax, 3D stage, and XR curved theater")}
        className="mt-4 h-auto w-full rounded-2xl border border-line bg-card p-2"
      >
        <path
          d="M180 172 L38 34 A190 190 0 0 1 322 34 Z"
          fill="var(--color-accent-soft)"
          fillOpacity="0.45"
          stroke="var(--color-line-strong)"
          strokeWidth="1.2"
          strokeDasharray="4 3"
        />

        <path
          d="M62 46 Q180 18 298 46"
          fill="none"
          stroke={planeStroke(xrReady ? "supported" : capabilities?.immersiveVr)}
          strokeWidth="3"
          strokeLinecap="round"
        />
        <text x="180" y="28" textAnchor="middle" fill="var(--color-fg-2)" fontSize="10" fontWeight="700">
          {bt("4 · AR/VR 곡면 무대 (110° FOV)", "4 · AR/VR Curved Stage (110° FOV)")}
        </text>

        <rect
          x="88"
          y="64"
          width="184"
          height="22"
          rx="6"
          fill="var(--color-panel)"
          stroke={planeStroke(capabilities?.webgl2)}
          strokeWidth="1.8"
        />
        <text x="180" y="79" textAnchor="middle" fill="var(--color-fg)" fontSize="10" fontWeight="700">
          {bt("3 · 3D 장면 · 캐릭터 포즈", "3 · 3D Scene & Character Pose")}
        </text>

        <rect
          x="112"
          y="98"
          width="136"
          height="22"
          rx="6"
          fill="var(--color-panel)"
          stroke={planeStroke(capabilities?.webgpu, stage3dReady)}
          strokeWidth="1.8"
        />
        <text x="180" y="113" textAnchor="middle" fill="var(--color-fg)" fontSize="10" fontWeight="700">
          {bt("2 · 2.5D 깊이 패럴랙스", "2 · 2.5D Depth Parallax")}
        </text>

        <rect
          x="132"
          y="130"
          width="96"
          height="22"
          rx="6"
          fill="var(--color-accent-soft)"
          stroke={planeStroke(capabilities?.localFiles, true)}
          strokeWidth="2"
        />
        <text x="180" y="145" textAnchor="middle" fill="var(--color-fg)" fontSize="10" fontWeight="700">
          {bt("1 · 표준 2D 원고", "1 · Canonical 2D")}
        </text>

        {(
          [
            { id: "left" as const, cx: 76, cy: 52, label: "L" },
            { id: "center" as const, cx: 180, cy: 40, label: "C" },
            { id: "right" as const, cx: 284, cy: 52, label: "R" },
          ]
        ).map((node) => {
          const active = azimuth === node.id;
          return (
            <g key={node.id}>
              <circle
                cx={node.cx}
                cy={node.cy}
                r={active ? 10 : 7}
                fill={active ? "var(--color-accent)" : "var(--color-card)"}
                stroke="var(--color-accent)"
                strokeWidth="1.6"
              />
              <text
                x={node.cx}
                y={node.cy + 3.5}
                textAnchor="middle"
                fill={active ? "var(--color-on-accent)" : "var(--color-fg-2)"}
                fontSize="8.5"
                fontWeight="700"
              >
                {node.label}
              </text>
            </g>
          );
        })}

        <circle cx="180" cy="172" r="7" fill="var(--color-fg)" />
      </svg>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-fg-3">
        <span>{bt("2D 원고 · 3D 장면 · AR/VR 검수", "2D artwork · 3D scenes · AR/VR review")}</span>
        <span className="font-mono text-fg-2">L · C · R Binaural</span>
      </div>
    </div>
  );
}
