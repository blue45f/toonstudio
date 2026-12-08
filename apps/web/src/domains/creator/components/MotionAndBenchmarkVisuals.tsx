/**
 * 모션 웹툰 · 회차 페이싱 · 썸네일 톤 · 컷 포즈 실루엣 · WASM 4계층 스택 공용 시각 SVG 모듈.
 * Calm Atelier 시맨틱 토큰(`currentColor` · `var(--color-*)` · 비-바이올렛 `oklch`)만 사용한다.
 */

import type { ReactElement } from "react";
import type { StoryboardCameraAngle, StoryboardShotScale } from "../ai/studio-ai-storyboard-director";
import type { CutPoseBody } from "../assistant/webtoon-cut-pose-traits";
import type {
  CutActionShift,
  CutEmotionState,
  EndingHookKind,
  ThumbnailTonePreset,
} from "../episode-pacing-thumbnail-lab/episode-pacing-thumbnail-engine";
import type { CameraMove, CutTransition } from "../motion-webtoon/motion-webtoon-model";

const STACK_INK_UI = "oklch(0.67 0.14 72)";
const STACK_INK_ARENA = "oklch(0.56 0.12 215)";
const STACK_INK_SIMD = "oklch(0.55 0.14 155)";
const STACK_INK_GPU = "oklch(0.55 0.11 190)";

export function MotionCameraMoveGlyph(props: { readonly move: CameraMove }): ReactElement {
  const { move } = props;
  return (
    <svg viewBox="0 0 28 20" aria-hidden="true" className="h-5 w-7 shrink-0 text-current">
      <rect x="2" y="2" width="24" height="16" rx="2.5" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" />
      {move === "zoom-in" ? (
        <g stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <rect x="9.5" y="6.5" width="9" height="7" rx="1" strokeOpacity="0.85" />
          <path d="M5 5l3.5 2.5M23 5l-3.5 2.5M5 15l3.5-2.5M23 15l-3.5-2.5" />
        </g>
      ) : move === "zoom-out" ? (
        <g stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <rect x="10" y="7" width="8" height="6" rx="1" strokeOpacity="0.55" />
          <path d="M8.5 7.5L4.5 4.5M19.5 7.5l4-3M8.5 12.5l-4 3M19.5 12.5l4 3" />
        </g>
      ) : move === "pan-left" ? (
        <path d="M21 10H8m0 0 3.5-3.2M8 10l3.5 3.2M22 6.5h-3M22 13.5h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      ) : move === "pan-right" ? (
        <path d="M7 10h13m0 0-3.5-3.2M20 10l-3.5 3.2M6 6.5h3M6 13.5h3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      ) : move === "pan-up" ? (
        <path d="M14 15.5V5.5m0 0-3.2 3.2M14 5.5l3.2 3.2M9.5 15.5h9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      ) : move === "pan-down" ? (
        <path d="M14 4.5v10m0 0-3.2-3.2M14 14.5l3.2-3.2M9.5 4.5h9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      ) : move === "shake" ? (
        <path d="M5 10l2.5-3.5 3 7 3.2-7 3 7 2.8-5.5L22 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <path d="M6 7V5h2M22 7V5h-2M6 13v2h2M22 13v2h-2" />
          <circle cx="14" cy="10" r="1.8" fill="currentColor" />
        </g>
      )}
    </svg>
  );
}

export function MotionTransitionGlyph(props: { readonly transition: CutTransition }): ReactElement {
  const { transition } = props;
  return (
    <svg viewBox="0 0 28 20" aria-hidden="true" className="h-5 w-7 shrink-0 text-current">
      <rect x="2" y="2" width="24" height="16" rx="2.5" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" />
      {transition === "cut" ? (
        <g stroke="currentColor" strokeWidth="1.4">
          <rect x="3.5" y="3.5" width="9.5" height="13" rx="1" fill="currentColor" fillOpacity="0.18" stroke="none" />
          <line x1="14" y1="2.5" x2="14" y2="17.5" strokeDasharray="2 1.5" />
        </g>
      ) : transition === "fade" ? (
        <g fill="currentColor">
          <rect x="4" y="4" width="6" height="12" rx="1" fillOpacity="0.75" />
          <rect x="11" y="4" width="6" height="12" rx="1" fillOpacity="0.42" />
          <rect x="18" y="4" width="6" height="12" rx="1" fillOpacity="0.16" />
        </g>
      ) : transition === "wipe-left" ? (
        <g>
          <rect x="14" y="3.2" width="10.8" height="13.6" rx="1" fill="currentColor" fillOpacity="0.24" />
          <path d="M17 10H8m0 0 2.8-2.6M8 10l2.8 2.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      ) : transition === "wipe-right" ? (
        <g>
          <rect x="3.2" y="3.2" width="10.8" height="13.6" rx="1" fill="currentColor" fillOpacity="0.24" />
          <path d="M11 10h9m0 0-2.8-2.6M20 10l-2.8 2.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      ) : transition === "blur" ? (
        <g fill="none" stroke="currentColor">
          <circle cx="14" cy="10" r="2.2" strokeWidth="1.4" />
          <circle cx="14" cy="10" r="4.6" strokeOpacity="0.55" strokeWidth="1.2" strokeDasharray="2 1.5" />
          <circle cx="14" cy="10" r="6.8" strokeOpacity="0.28" strokeWidth="1" />
        </g>
      ) : (
        <path d="M14 3.5 15.8 8l4.7.4-3.6 2.8 1.2 4.5-4.1-2.5-4.1 2.5 1.2-4.5L7.5 8.4 12.2 8Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export function MotionVisualDirectionPicker(props: {
  readonly cameraMove: CameraMove;
  readonly transitionIn: CutTransition;
  readonly cameraOptions: readonly { readonly id: CameraMove; readonly label: string }[];
  readonly transitionOptions: readonly { readonly id: CutTransition; readonly label: string }[];
  readonly cameraGroupLabel: string;
  readonly transitionGroupLabel: string;
  readonly onSelectCameraMove: (move: CameraMove) => void;
  readonly onSelectTransition: (transition: CutTransition) => void;
}): ReactElement {
  const {
    cameraMove, transitionIn, cameraOptions, transitionOptions,
    cameraGroupLabel, transitionGroupLabel, onSelectCameraMove, onSelectTransition,
  } = props;
  const cardBase = "inline-flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-center text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";
  return (
    <div className="space-y-2.5 rounded-xl border border-line bg-panel/70 p-2.5" data-testid="mw-visual-direction-picker">
      <div role="group" aria-label={cameraGroupLabel} data-testid="mw-visual-camera-picker" className="space-y-1.5">
        <span className="block text-xs font-semibold text-fg-2">{cameraGroupLabel}</span>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {cameraOptions.map((opt) => {
            const active = cameraMove === opt.id;
            return (
              <button key={opt.id} type="button" data-testid={`mw-camera-card-${opt.id}`} aria-pressed={active} onClick={() => onSelectCameraMove(opt.id)} className={`${cardBase} ${active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"}`}>
                <MotionCameraMoveGlyph move={opt.id} />
                <span className="leading-tight">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div role="group" aria-label={transitionGroupLabel} data-testid="mw-visual-transition-picker" className="space-y-1.5">
        <span className="block text-xs font-semibold text-fg-2">{transitionGroupLabel}</span>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
          {transitionOptions.map((opt) => {
            const active = transitionIn === opt.id;
            return (
              <button key={opt.id} type="button" data-testid={`mw-transition-card-${opt.id}`} aria-pressed={active} onClick={() => onSelectTransition(opt.id)} className={`${cardBase} ${active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"}`}>
                <MotionTransitionGlyph transition={opt.id} />
                <span className="leading-tight">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function PacingEmotionGlyph(props: { readonly emotion: CutEmotionState }): ReactElement {
  const { emotion } = props;
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 shrink-0 text-current">
      <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.3" />
      {emotion === "neutral" ? (
        <path d="M6.8 8.5h1.6M11.6 8.5h1.6M7 13h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      ) : emotion === "curious" ? (
        <g stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none">
          <path d="M6.2 7.2c.7-.8 1.6-.8 2.3 0M11.6 8.4h1.6" />
          <circle cx="10" cy="13.2" r="1.4" />
        </g>
      ) : emotion === "tense" ? (
        <path d="M6.2 7.4l2.4 1M13.8 7.4l-2.4 1M7 13.4l1.5-1 1.5 1 1.5-1 1.5 1" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      ) : emotion === "shock" ? (
        <g stroke="currentColor" strokeWidth="1.3" fill="none">
          <circle cx="7.4" cy="8.4" r="1.3" />
          <circle cx="12.6" cy="8.4" r="1.3" />
          <ellipse cx="10" cy="13.4" rx="1.8" ry="2.2" />
        </g>
      ) : emotion === "anger" ? (
        <path d="M5.8 6.8l2.8 1.6M14.2 6.8l-2.8 1.6M7.2 13.8c1.4-1.3 4.2-1.3 5.6 0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      ) : emotion === "warmth" ? (
        <path d="M6.2 8.8c.6-1 1.8-1 2.4 0M11.4 8.8c.6-1 1.8-1 2.4 0M7 12.4c1.4 1.6 4.6 1.6 6 0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      ) : emotion === "sorrow" ? (
        <path d="M6.2 8.4l2.2-.9M13.8 8.4l-2.2-.9M7.2 14c1.4-1.3 4.2-1.3 5.6 0M13.2 10.2v2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      ) : (
        <path d="M6 7.5l2.6.8M14 7.5l-2.6.8M7.2 12.8h5.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      )}
    </svg>
  );
}

export function PacingActionGlyph(props: { readonly action: CutActionShift }): ReactElement {
  const { action } = props;
  return (
    <svg viewBox="0 0 20 16" aria-hidden="true" className="h-3.5 w-4.5 shrink-0 text-current">
      {action === "none" ? (
        <g stroke="currentColor" strokeWidth="1.4">
          <rect x="3" y="3" width="14" height="10" rx="2" fill="none" strokeOpacity="0.45" />
          <circle cx="10" cy="8" r="1.6" fill="currentColor" />
        </g>
      ) : action === "subtle" ? (
        <path d="M3 8c2.2-2.2 4.5 2.2 6.8 0 2-2 4.2 1.6 7.2 0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      ) : action === "clear" ? (
        <path d="M3 8h13m0 0-3.4-3.2M16 8l-3.4 3.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M2.5 8h8.5m-6-3.5h4.5M5 11.5h4.5M13 3l4.5 5-4.5 5 1.4-5Z" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export function EndingHookBadgeGlyph(props: { readonly hook: EndingHookKind }): ReactElement {
  const { hook } = props;
  return (
    <svg viewBox="0 0 20 16" aria-hidden="true" className="h-3.5 w-4.5 shrink-0 text-current">
      {hook === "none" ? (
        <line x1="4" y1="8" x2="16" y2="8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      ) : hook === "question" ? (
        <path d="M7.6 5.2a2.5 2.2 0 1 1 3.3 2.1c-.9.4-1.2 1-1.2 1.9M9.7 12.4h.1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      ) : hook === "reveal" ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.4">
          <path d="M2.5 8C5 4.2 15 4.2 17.5 8 15 11.8 5 11.8 2.5 8Z" />
          <circle cx="10" cy="8" r="2" fill="currentColor" />
        </g>
      ) : hook === "threat" ? (
        <path d="M10 2.2 17.5 13.8H2.5L10 2.2Zm0 4.2v3.4m0 2.1h.1" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M4 11.5C6.2 5 11.5 4.2 15.5 7.5m0 0-3-.4m3 .4-.8-2.9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export function ToneMoodSwatchSvg(props: { readonly preset: ThumbnailTonePreset }): ReactElement {
  const { preset } = props;
  const bg = `oklch(${preset.backdropOklch.l} ${preset.backdropOklch.c} ${preset.backdropOklch.h})`;
  const fg = `oklch(${preset.titleOklch.l} ${preset.titleOklch.c} ${preset.titleOklch.h})`;
  const subj = `oklch(${preset.subjectOklch.l} ${preset.subjectOklch.c} ${preset.subjectOklch.h})`;
  return (
    <svg viewBox="0 0 36 22" aria-hidden="true" className="h-5 w-9 shrink-0 rounded border border-line">
      <rect x="0" y="0" width="36" height="22" rx="3" fill={bg} />
      <circle cx="18" cy="8.5" r="4.2" fill={subj} fillOpacity="0.88" />
      <rect x="5" y="14.5" width="26" height="4" rx="1.5" fill={fg} />
    </svg>
  );
}

export function CutPoseSilhouetteSvg(props: {
  readonly presetId: string;
  readonly body: CutPoseBody;
  readonly shotScale: StoryboardShotScale | "";
  readonly cameraAngle: StoryboardCameraAngle | "";
}): ReactElement {
  const { presetId, body, shotScale, cameraAngle } = props;
  const isClose = shotScale === "extreme-close-up" || shotScale === "close-up" || (shotScale === "" && body === "upper");
  const isDutch = cameraAngle === "dutch-tilt";
  const horizonY = cameraAngle === "high-angle" ? 11 : cameraAngle === "low-angle" ? 37 : 25;
  const id = presetId.toLowerCase();
  const isKickOrRun = id.includes("kick") || id.includes("sprint") || id.includes("run");
  const isGuardOrPunch = id.includes("guard") || id.includes("punch") || id.includes("sword") || id.includes("archer");
  const isRaised = id.includes("jump") || id.includes("banzai") || id.includes("cheer") || id.includes("victory") || id.includes("superhero");
  const isSeated = id.includes("sit") || id.includes("kneel") || id.includes("crouch") || id.includes("bow") || id.includes("cry");
  const isPoint = id.includes("point") || id.includes("present") || id.includes("wave");

  return (
    <svg
      viewBox="0 0 48 48"
      aria-hidden="true"
      data-pose-body={body}
      className="h-12 w-12 shrink-0 rounded-lg border border-line bg-raised text-fg"
    >
      <line x1="4" y1={horizonY} x2="44" y2={horizonY} stroke="currentColor" strokeOpacity="0.2" strokeDasharray="2 2" strokeWidth="1" />
      <g transform={isDutch ? "rotate(-9 24 24)" : undefined}>
        <rect
          x={isClose ? 9 : 5}
          y={isClose ? 5 : 4}
          width={isClose ? 30 : 38}
          height={isClose ? 25 : 40}
          rx="3"
          fill="none"
          stroke="var(--color-accent)"
          strokeOpacity="0.72"
          strokeWidth="1.3"
          strokeDasharray={isClose ? "3 2" : undefined}
        />
        <g stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="24" cy={isSeated ? 16 : 12} r="3.6" fill="currentColor" fillOpacity="0.2" />
          {isKickOrRun ? (
            <path d="M24 16l-2 10m-7-6 7-2 7 3m-9 5-5 10m5-10 9 4 4-3" />
          ) : isGuardOrPunch ? (
            <path d="M24 16v11m0-9-7 3 3-5m4 2 8-2-2-4M24 27l-5 12m5-12 5 12" />
          ) : isRaised ? (
            <path d="M24 16v11m0-8-7-7m7 7 7-7M24 27l-5 12m5-12 5 12" />
          ) : isSeated ? (
            <path d="M24 20l-1 10m0-8-6 5m6-5 6 5m-6 3-6 5h10" />
          ) : isPoint ? (
            <path d="M24 16v12m0-9-6 5m6-5 11-3M24 28l-4 12m4-12 4 12" />
          ) : (
            <path d="M24 16v12m0-9-6 6m6-6 6 6M24 28l-4 12m4-12 4 12" />
          )}
        </g>
      </g>
    </svg>
  );
}

export function WasmFourLayerEngineStackSvg(props: {
  readonly isEn: boolean;
  readonly wasmActive: boolean;
  readonly memory64Active: boolean;
  readonly activeRoutes: number;
  readonly totalRoutes: number;
  readonly cpuTierLabel: string;
}): ReactElement {
  const { isEn, wasmActive, memory64Active, activeRoutes, totalRoutes, cpuTierLabel } = props;
  const layers = [
    {
      y: 12, ink: STACK_INK_UI,
      tag: isEn ? "L1 · React Thin UI" : "1계층 · React Thin UI",
      detail: isEn ? "Pointer · A11y · Korean IME" : "포인터 배치 · 접근성 · 한글 IME",
      badge: isEn ? "Thin Adapter" : "경량 어댑터",
    },
    {
      y: 50, ink: STACK_INK_ARENA,
      tag: isEn ? "L2 · Shared Memory64 Arena" : "2계층 · Shared Memory64 아레나",
      detail: isEn ? "Zero-Copy Linear Tile Views" : "선형 메모리 제로카피 타일 뷰",
      badge: memory64Active ? "64-bit i64" : wasmActive ? "WASM32 i32" : "JS ArrayBuffer",
    },
    {
      y: 88, ink: STACK_INK_SIMD,
      tag: isEn ? "L3 · Rust SIMD128 Kernels" : "3계층 · Rust SIMD128 커널",
      detail: isEn ? `Active Hotpaths: ${activeRoutes}/${totalRoutes}` : `활성 핫패스 커널: ${activeRoutes}/${totalRoutes}`,
      badge: cpuTierLabel,
    },
    {
      y: 126, ink: STACK_INK_GPU,
      tag: isEn ? "L4 · WebGPU / OPFS" : "4계층 · WebGPU / OPFS",
      detail: isEn ? "WGSL Compute & Cold Tile Spill" : "WGSL 타일 합성 · OPFS 스필 연동",
      badge: wasmActive ? (isEn ? "Zero-Diff Parity" : "바이트 정합") : (isEn ? "JS Parity" : "JS 동등 폴백"),
    },
  ];
  return (
    <svg
      data-testid="wasm64-four-layer-stack-svg"
      viewBox="0 0 540 168"
      role="img"
      aria-label={isEn ? "4-layer engine stack: React Thin UI to Shared Memory64 Arena to Rust SIMD128 Kernels to WebGPU and OPFS" : "4계층 엔진 스택 다이어그램: React Thin UI에서 Shared Memory64 아레나, Rust SIMD128 커널, WebGPU 및 OPFS까지"}
      className="w-full rounded-xl border border-line bg-canvas text-fg"
    >
      {layers.map((layer, idx) => (
        <g key={layer.tag}>
          <rect x="14" y={layer.y} width="512" height="30" rx="6" fill={layer.ink} fillOpacity="0.11" stroke={layer.ink} strokeWidth="1.5" />
          <text x="26" y={layer.y + 19} fill={layer.ink} fontSize="11" fontWeight="700">{layer.tag}</text>
          <text x="230" y={layer.y + 19} fill="currentColor" fillOpacity="0.78" fontSize="10.5">{layer.detail}</text>
          <text x="514" y={layer.y + 19} textAnchor="end" fill={layer.ink} fontSize="10" fontWeight="700">{layer.badge}</text>
          {idx < layers.length - 1 ? (
            <path d={`M270 ${layer.y + 30}v8m-3-2.5 3 2.5 3-2.5`} fill="none" stroke={layer.ink} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          ) : null}
        </g>
      ))}
    </svg>
  );
}
