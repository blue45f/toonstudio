import {
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { DEFAULT_STUDIO_STYLUS_PRESSURE_PROFILE } from "./studio-stylus-pressure-profile";
import {
  getStudioStylusPressureProfileSnapshot,
  resetStudioStylusPressureProfile,
  subscribeStudioStylusPressureProfile,
} from "./studio-stylus-pressure-profile-store";
import {
  applyStudioStylusTiltPreset,
  getStudioStylusTiltMousePolicyServerSnapshot,
  getStudioStylusTiltMousePolicySnapshot,
  isStudioStylusTiltMousePolicyDefault,
  resetStudioStylusTiltMousePolicy,
  setStudioStylusTiltMousePolicy,
  subscribeStudioStylusTiltMousePolicy,
  type StudioMousePressureFallbackMode,
  type StudioStylusTiltPresetId,
} from "./studio-stylus-tilt-mouse-policy";
import {
  evaluateStudioLiveStylusOrMouseSample,
  evaluateStudioStylusTiltCurve,
} from "./studio-stylus-tilt-mouse-evaluation";

const TILT_GRAPH_W = 220;
const TILT_GRAPH_H = 84;
const TILT_PAD = 8;
const SAMPLE_W = 280;
const SAMPLE_H = 64;

interface LiveSamplePoint {
  readonly x: number;
  readonly y: number;
  readonly mappedPressure: number;
  readonly broadeningFactor: number;
  readonly tiltDeg: number;
  readonly velocityPxPerMs: number;
  readonly pointerSource: "hardware-stylus" | "mouse-fallback";
  readonly timeMs: number;
}

const TILT_PRESET_OPTIONS: readonly Readonly<{
  id: StudioStylusTiltPresetId;
  label: readonly [ko: string, en: string];
}>[] = Object.freeze([
  { id: "linear", label: ["선형 기울기", "Linear"] },
  { id: "pencil-shade", label: ["연필 눕혀 칠하기", "Pencil shading"] },
  { id: "calligraphy", label: ["캘리그라피 각도", "Calligraphy"] },
]);

const MOUSE_FALLBACK_OPTIONS: readonly Readonly<{
  id: StudioMousePressureFallbackMode;
  label: readonly [ko: string, en: string];
  hint: readonly [ko: string, en: string];
}>[] = Object.freeze([
  { id: "velocity", label: ["속도 감응 필압", "By speed"], hint: ["느리면 굵고 진하게 · 빠르면 날렵하게", "Slow is thick and dark, fast is thin"] },
  { id: "taper-ends", label: ["양끝 테이퍼", "Tapered ends"], hint: ["마우스 첫입·끝입을 펜촉처럼 가늘게 마감", "Thin at the start and end, like a pen nib"] },
  { id: "fixed", label: ["일정 두께 고정", "Same width"], hint: ["필압 변화 없이 설정 두께 100% 유지", "Always the full set width"] },
]);

export function StudioStylusTiltAndMouseSection({
  density = "compact",
}: {
  readonly density?: "compact" | "touch";
}): ReactElement {
  const bt = useBilingual("studio.pressureSettings");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const touch = density === "touch";
  const policy = useSyncExternalStore(
    subscribeStudioStylusTiltMousePolicy,
    getStudioStylusTiltMousePolicySnapshot,
    getStudioStylusTiltMousePolicyServerSnapshot,
  );
  const pressureProfile = useSyncExternalStore(
    subscribeStudioStylusPressureProfile,
    getStudioStylusPressureProfileSnapshot,
    () => DEFAULT_STUDIO_STYLUS_PRESSURE_PROFILE,
  );

  const [samples, setSamples] = useState<readonly LiveSamplePoint[]>([]);
  const activePointerIdRef = useRef<number | null>(null);

  const tiltCurvePath = useMemo(() => {
    return Array.from({ length: 45 }, (_, index) => {
      const deg = (index / 44) * 85;
      const evaluated = evaluateStudioStylusTiltCurve(deg, policy);
      const x = TILT_PAD + (deg / 85) * (TILT_GRAPH_W - TILT_PAD * 2);
      const normBroaden = Math.min(1, Math.max(0, (evaluated.broadeningFactor - 1) / 2));
      const y = TILT_GRAPH_H - TILT_PAD - normBroaden * (TILT_GRAPH_H - TILT_PAD * 2);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(" ");
  }, [policy]);

  const latest = samples.at(-1) ?? null;
  const isDefault =
    isStudioStylusTiltMousePolicyDefault(policy) &&
    pressureProfile === DEFAULT_STUDIO_STYLUS_PRESSURE_PROFILE;

  const appendPointerSample = (
    event: ReactPointerEvent<SVGSVGElement>,
    resetStroke: boolean,
  ): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : SAMPLE_W;
    const height = rect.height > 0 ? rect.height : SAMPLE_H;
    const x = Math.min(SAMPLE_W, Math.max(0, ((event.clientX - rect.left) / width) * SAMPLE_W));
    const y = Math.min(SAMPLE_H, Math.max(0, ((event.clientY - rect.top) / height) * SAMPLE_H));
    const nowMs = Number.isFinite(event.timeStamp) && event.timeStamp > 0 ? event.timeStamp : Date.now();

    setSamples((previous) => {
      const base = resetStroke ? [] : previous;
      const prev = base.at(-1);
      const dt = prev ? Math.max(1, nowMs - prev.timeMs) : 16;
      const dist = prev ? Math.hypot(x - prev.x, y - prev.y) : 0;
      const velocityPxPerMs = prev ? dist / dt : 0;
      const progress01 = Math.min(1, (base.length + 1) / 24);
      const evaluated = evaluateStudioLiveStylusOrMouseSample({
        rawEvent: event.nativeEvent,
        velocityPxPerMs,
        strokeProgress01: progress01,
        pressureProfile,
        tiltMousePolicy: policy,
      });
      const next: LiveSamplePoint = {
        x,
        y,
        mappedPressure: evaluated.mappedPressure,
        broadeningFactor: evaluated.broadeningFactor,
        tiltDeg: evaluated.tiltDeg,
        velocityPxPerMs: evaluated.velocityPxPerMs,
        pointerSource: evaluated.pointerSource,
        timeMs: nowMs,
      };
      return [...base.slice(-140), next];
    });
  };

  return (
    <section
      data-studio-stylus-tilt-mouse-section="true"
      aria-label={bt("기울기 곡선 및 마우스 대체 동작", "Pen tilt and mouse")}
      className="mt-2.5 rounded-lg border border-line/55 bg-canvas/45 p-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div>
          <p className="text-xs font-bold text-fg-2">{bt("기울기 곡선 · 마우스 대체 동작", "Pen tilt · mouse")}</p>
          <p className="text-xs text-fg-3">
            {bt("펜 기울기 번짐 곡선과 마우스 속도/테이퍼 대체 필압을 실시간 샘플로 확인해요.", "Set how a tilted pen widens strokes and how a mouse stands in for pressure, then try it below.")}
          </p>
        </div>
        <button
          type="button"
          data-studio-tilt-mouse-reset="true"
          disabled={isDefault}
          onClick={() => {
            resetStudioStylusTiltMousePolicy();
            resetStudioStylusPressureProfile();
          }}
          className={cn(
            "rounded-md border border-line/70 bg-card px-2 text-xs font-semibold text-fg-2 hover:border-accent/45 disabled:cursor-not-allowed disabled:opacity-45",
            touch ? "min-h-11" : "min-h-8",
          )}
        >
          {bt("필압·기울기 기본값 복원", "Reset pressure and tilt")}
        </button>
      </div>

      <div className="mt-2 grid grid-cols-3 gap-1" role="group" aria-label={bt("기울기 곡선 프리셋", "Tilt presets")}>
        {TILT_PRESET_OPTIONS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={policy.tiltPresetId === preset.id}
            onClick={() =>
              setStudioStylusTiltMousePolicy(applyStudioStylusTiltPreset(policy, preset.id))
            }
            className={cn(
              "rounded-md border px-1.5 text-xs font-semibold transition-colors",
              touch ? "min-h-10" : "min-h-7",
              policy.tiltPresetId === preset.id
                ? "border-accent/55 bg-accent-soft text-accent"
                : "border-line/65 bg-card/55 text-fg-3 hover:text-fg-2",
            )}
          >
            {bt(preset.label[0], preset.label[1])}
          </button>
        ))}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2" aria-label={bt("펜 기울기 보정", "Tilt correction")}>
        {([
          ["tiltOffsetXDeg", bt("기울기 보정 X", "Tilt correction X"), -45, 45],
          ["tiltOffsetYDeg", bt("기울기 보정 Y", "Tilt correction Y"), -45, 45],
          ["defaultTiltXDeg", bt("기울기 없을 때 X", "Without tilt, X"), -60, 60],
          ["defaultTiltYDeg", bt("기울기 없을 때 Y", "Without tilt, Y"), -60, 60],
        ] as const).map(([key, label, min, max]) => (
          <label key={key} className="text-xs font-semibold text-fg-3">
            <span className="mb-0.5 flex justify-between">
              <span>{label}</span>
              <span className="tabular-nums text-fg-2">{policy[key]}°</span>
            </span>
            <input
              type="range"
              aria-label={label}
              min={min}
              max={max}
              step={1}
              value={policy[key]}
              onChange={(event) => setStudioStylusTiltMousePolicy({
                ...policy,
                [key]: Number(event.target.value),
              })}
              className="min-h-11 w-full accent-accent"
            />
          </label>
        ))}
      </div>

      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[7.5rem_1fr] sm:items-center">
        <svg
          viewBox={`0 0 ${TILT_GRAPH_W} ${TILT_GRAPH_H}`}
          aria-label={bt("기울기 반응 곡선 미리보기", "Tilt curve preview")}
          className="h-16 w-full rounded-md border border-line/45 bg-card/65 text-accent"
        >
          <path
            d={`M${TILT_PAD} ${TILT_GRAPH_H - TILT_PAD} L${TILT_GRAPH_W - TILT_PAD} ${TILT_PAD}`}
            stroke="currentColor"
            strokeOpacity={0.16}
            strokeDasharray="3 3"
            fill="none"
          />
          <path
            d={tiltCurvePath}
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            fill="none"
          />
        </svg>

        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-semibold text-fg-3" title={bt("값이 작을수록 펜을 살짝만 눕혀도 붓 면적이 넓어져요", "At lower values, even a slight tilt widens the brush")}>
            <span className="mb-0.5 flex justify-between">
              <span>{bt("눕힘 반응 강도(감마)", "Tilt response (gamma)")}</span>
              <span className="tabular-nums">{policy.tiltExponent.toFixed(2)}</span>
            </span>
            <input
              type="range"
              aria-label={bt("기울기 곡선 감마", "Tilt response (gamma)")}
              min={0.35}
              max={2.6}
              step={0.05}
              value={policy.tiltExponent}
              onChange={(event) =>
                setStudioStylusTiltMousePolicy({
                  ...policy,
                  tiltExponent: Number(event.currentTarget.value),
                })
              }
              className="w-full accent-accent"
            />
            <span className="block text-[11px] font-normal text-fg-3">{bt("낮을수록 살짝 눕혀도 넓게 칠해져요", "Lower values widen with a slight tilt")}</span>
          </label>
          <label className="text-xs font-semibold text-fg-3" title={bt("펜을 최대로 눕혔을 때 굵기가 늘어나는 최대 배율이에요", "How many times wider a fully tilted pen paints")}>
            <span className="mb-0.5 flex justify-between">
              <span>{bt("최대 번짐 배율", "Widest at full tilt")}</span>
              <span className="tabular-nums">{policy.maxTiltBroadening.toFixed(2)}×</span>
            </span>
            <input
              type="range"
              aria-label={bt("기울기 최대 번짐 배율", "Widest at full tilt")}
              min={1}
              max={3}
              step={0.05}
              value={policy.maxTiltBroadening}
              onChange={(event) =>
                setStudioStylusTiltMousePolicy({
                  ...policy,
                  maxTiltBroadening: Number(event.currentTarget.value),
                })
              }
              className="w-full accent-accent"
            />
            <span className="block text-[11px] font-normal text-fg-3">{bt("펜을 눕혔을 때 최대 몇 배까지 굵어질지 정해요", "How many times wider a tilted pen can get")}</span>
          </label>
        </div>
      </div>

      <div className="mt-2 border-t border-line/45 pt-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-fg-2">{bt("마우스 대체 동작", "Mouse instead of a pen")}</span>
          <span className="text-xs text-fg-3">
            {MOUSE_FALLBACK_OPTIONS.filter((item) => item.id === policy.mouseFallbackMode).map((item) => bt(item.hint[0], item.hint[1]))}
          </span>
        </div>
        <div className="mt-1.5 grid grid-cols-3 gap-1" role="group" aria-label={bt("마우스 대체 동작 모드", "How the mouse draws")}>
          {MOUSE_FALLBACK_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              data-studio-mouse-fallback-mode={option.id}
              aria-pressed={policy.mouseFallbackMode === option.id}
              onClick={() =>
                setStudioStylusTiltMousePolicy({
                  ...policy,
                  mouseFallbackMode: option.id,
                })
              }
              className={cn(
                "rounded-md border px-1.5 text-xs font-semibold transition-colors",
                touch ? "min-h-10" : "min-h-7",
                policy.mouseFallbackMode === option.id
                  ? "border-accent/55 bg-accent-soft text-accent"
                  : "border-line/65 bg-card/55 text-fg-3 hover:text-fg-2",
              )}
            >
              {bt(option.label[0], option.label[1])}
            </button>
          ))}
        </div>
        {policy.mouseFallbackMode !== "fixed" ? (
          <label className="mt-1.5 block text-xs font-semibold text-fg-3">
            <span className="mb-0.5 flex justify-between">
              <span>{bt("마우스 대체 감도", "Mouse sensitivity")}</span>
              <span className="tabular-nums">{Math.round(policy.mouseSensitivity * 100)}%</span>
            </span>
            <input
              type="range"
              aria-label={bt("마우스 대체 감도", "Mouse sensitivity")}
              min={0}
              max={100}
              step={5}
              value={Math.round(policy.mouseSensitivity * 100)}
              onChange={(event) =>
                setStudioStylusTiltMousePolicy({
                  ...policy,
                  mouseSensitivity: Number(event.currentTarget.value) / 100,
                })
              }
              className="w-full accent-accent"
            />
          </label>
        ) : null}
      </div>

      <div className="mt-2 border-t border-line/45 pt-2">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-xs text-fg-3">
          <span className="font-bold text-fg-2">{bt("실시간 필압·기울기·마우스 샘플", "Live pressure, tilt, and mouse")}</span>
          <span data-studio-tilt-mouse-readout="true" className="tabular-nums">
            {latest
              ? say("{source} · 필압 {pressure}% · 기울기 {tilt}° ({wider}×)", "{source} · pressure {pressure}% · tilt {tilt}° ({wider}×)", {
                source: latest.pointerSource === "hardware-stylus" ? bt("스타일러스", "Pen") : bt("마우스 대체", "Mouse"),
                pressure: Math.round(latest.mappedPressure * 100), tilt: Math.round(latest.tiltDeg), wider: latest.broadeningFactor.toFixed(2),
              })
              : bt("샘플 패드에 펜 또는 마우스로 그어 보세요", "Draw on the pad with a pen or mouse")}
          </span>
        </div>
        <svg
          role="group"
          aria-label={bt("실시간 필압·기울기·마우스 샘플 패드", "Test pad for pressure, tilt, and mouse")}
          data-studio-tilt-mouse-live-pad="true"
          viewBox={`0 0 ${SAMPLE_W} ${SAMPLE_H}`}
          className="block h-14 w-full touch-none select-none rounded-md border border-line/45 bg-card/60 text-accent"
          onPointerDown={(event) => {
            activePointerIdRef.current = event.pointerId;
            appendPointerSample(event, true);
          }}
          onPointerMove={(event) => {
            if (activePointerIdRef.current !== event.pointerId) return;
            appendPointerSample(event, false);
          }}
          onPointerUp={(event) => {
            if (activePointerIdRef.current === event.pointerId) activePointerIdRef.current = null;
          }}
          onPointerCancel={() => {
            activePointerIdRef.current = null;
          }}
        >
          {samples.slice(1).map((point, index) => {
            const prev = samples[index] ?? point;
            const width = Math.max(
              1.2,
              (1.2 + ((prev.mappedPressure + point.mappedPressure) / 2) * 9.5) *
                ((prev.broadeningFactor + point.broadeningFactor) / 2),
            );
            return (
              <line
                key={`${index}-${point.x.toFixed(1)}-${point.y.toFixed(1)}`}
                x1={prev.x}
                y1={prev.y}
                x2={point.x}
                y2={point.y}
                stroke="currentColor"
                strokeOpacity={0.55 + point.mappedPressure * 0.45}
                strokeWidth={width}
                strokeLinecap="round"
              />
            );
          })}
        </svg>
      </div>
    </section>
  );
}
