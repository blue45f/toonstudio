import { ChevronDown, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  runStudioPathtraceSession,
  type StudioPathtraceSessionBackend,
  type StudioPathtraceSessionResult,
} from "../scene-3d/studio-pathtrace-session-orchestrator";
import {
  appendStudioPathtraceTriangles,
  createStudioPathtraceMaterial,
  createStudioPathtraceSceneBuilder,
  finalizeStudioPathtraceScene,
  type StudioPathtraceScene,
} from "../studio-pathtrace-scene";
import { STUDIO_BG3D_CONTROL_BUTTON, studioBg3dClassNames as cx } from "./studio-bg3d-editor-ui";
import type { StudioBg3dLightingSettings } from "./studio-bg3d-scene-document";

function hexToLinearRgb(hex: string): readonly [number, number, number] {
  const clean = /^#([\da-f]{6})$/iu.exec(hex)?.[1] ?? "ffffff";
  const toLinear = (offset: number): number => {
    const srgb = Number.parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return [toLinear(0), toLinear(2), toLinear(4)];
}

function buildLightingInspectScene(lighting: StudioBg3dLightingSettings): StudioPathtraceScene {
  const builder = createStudioPathtraceSceneBuilder();
  appendStudioPathtraceTriangles(
    builder,
    [-2.5, 0, -2.5, 2.5, 0, -2.5, 2.5, 0, 2.5, -2.5, 0, 2.5],
    [0, 1, 2, 0, 2, 3],
    0,
  );
  const ambient = hexToLinearRgb(lighting.ambientColor);
  const ambScale = Math.max(0.05, lighting.ambientIntensity);
  const keyColor = hexToLinearRgb(lighting.key.color);
  const fillColor = hexToLinearRgb(lighting.fill.color);
  return finalizeStudioPathtraceScene(builder, {
    materials: [createStudioPathtraceMaterial({ baseColorLinear: [0.76, 0.76, 0.78], roughness: 0.65, metallic: 0, ior: 1.5 })],
    lights: [
      {
        kind: "point",
        positionWorld: [lighting.key.direction[0] * 4, Math.max(0.5, lighting.key.direction[1] * 4), lighting.key.direction[2] * 4],
        intensityLinear: [keyColor[0] * lighting.key.intensity * 6, keyColor[1] * lighting.key.intensity * 6, keyColor[2] * lighting.key.intensity * 6],
        radius: 0.2,
      },
      {
        kind: "point",
        positionWorld: [lighting.fill.direction[0] * 4, Math.max(0.5, lighting.fill.direction[1] * 4), lighting.fill.direction[2] * 4],
        intensityLinear: [fillColor[0] * lighting.fill.intensity * 4, fillColor[1] * lighting.fill.intensity * 4, fillColor[2] * lighting.fill.intensity * 4],
        radius: 0.25,
      },
    ],
    environment: {
      kind: "constant",
      radianceLinear: [ambient[0] * ambScale * 0.4, ambient[1] * ambScale * 0.4, ambient[2] * ambScale * 0.4],
    },
    camera: { position: [0, 1.5, 3.6], target: [0, 0.1, 0], up: [0, 1, 0], fovYRadians: Math.PI / 4 },
  });
}

export interface StudioBg3dPathtraceInspectSectionProps {
  readonly lighting: StudioBg3dLightingSettings;
  readonly exposure: number;
  readonly disabled?: boolean;
}

/**
 * Calm Atelier 기본 닫힘 `<details>`로 제공되는 물리 광선 추적 검수 패널.
 * WebGPU 실패·미지원 시 CPU 자동 전환 없이 오류 사유를 그대로 표시한다(ADR-0018).
 */
export function StudioBg3dPathtraceInspectSection({
  lighting,
  exposure,
  disabled = false,
}: StudioBg3dPathtraceInspectSectionProps) {
  const [backend, setBackend] = useState<StudioPathtraceSessionBackend>("webgpu");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<StudioPathtraceSessionResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => { abortRef.current?.abort(); }, []);

  const handleRun = async () => {
    if (disabled || running) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    try {
      const scene = buildLightingInspectScene(lighting);
      const next = await runStudioPathtraceSession(scene, scene.camera, {
        backend,
        width: 16,
        height: 16,
        samplesPerPixel: 2,
        samplesPerBatch: 2,
        exposure,
        toneMap: "aces",
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setResult(next);
    } finally {
      if (abortRef.current === controller) setRunning(false);
    }
  };

  return (
    <details
      data-testid="bg3d-pathtrace-inspect"
      className="group mt-3 overflow-hidden rounded-lg border border-line bg-panel/45 open:bg-panel/70"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <span className="[word-break:keep-all]">물리 광선 추적 검수 (WebGPU / CPU)</span>
        <ChevronDown
          size={14}
          className="shrink-0 text-fg-3 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden
        />
      </summary>
      <div className="space-y-2 border-t border-line/70 px-3 pb-3 pt-2.5 text-xs [word-break:keep-all]">
        <p className="leading-relaxed text-fg-3">
          현재 조명 설정을 16×16 · 2spp로 점검해요. WebGPU 실패 시 CPU로 자동 전환하지 않아요.
        </p>
        <div className="grid min-w-0 grid-cols-2 gap-1.5" role="group" aria-label="광선 추적 백엔드 선택">
          {(["webgpu", "cpu"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              disabled={disabled || running}
              aria-pressed={backend === mode}
              data-testid={`bg3d-pathtrace-backend-${mode}`}
              onClick={() => setBackend(mode)}
              className={cx(
                STUDIO_BG3D_CONTROL_BUTTON,
                "min-h-11 min-w-0 border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                backend === mode && "border-accent/60 bg-accent-soft text-accent",
              )}
            >
              {mode === "webgpu" ? "WebGPU" : "CPU"}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={disabled || running}
          data-testid="bg3d-pathtrace-run"
          onClick={() => { void handleRun(); }}
          className={cx(
            STUDIO_BG3D_CONTROL_BUTTON,
            "min-h-11 w-full border-accent/60 bg-accent-soft text-accent hover:bg-accent/15",
          )}
        >
          <Play size={13} aria-hidden />
          <span>{running ? "검수 실행 중…" : "광선 추적 검수 실행"}</span>
        </button>
        {result ? (
          <div
            data-testid="bg3d-pathtrace-result"
            className="space-y-1 rounded-md border border-line bg-card px-2.5 py-2 tabular-nums text-fg-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-fg">
                상태: {result.status} ({result.backend.toUpperCase()})
              </span>
              <span>
                {result.elapsedMs.toFixed(1)}ms · BVH {result.bvhBuildMs.toFixed(1)}ms
              </span>
            </div>
            <div>
              샘플 {result.completedSamples}/{result.samplesPerPixel} · 자동 전환 없음
            </div>
            {result.status !== "completed" ? (
              <p data-testid="bg3d-pathtrace-error" className="text-bad">
                오류: {result.reason}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </details>
  );
}
