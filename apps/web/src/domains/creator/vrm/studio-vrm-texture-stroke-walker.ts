/**
 * VRM 텍스처 획의 증분 planner.
 *
 * batch planner(`planStudioVrmTextureStroke`)는 저장/재생의 기준 규약으로 남기고, 라이브 입력은
 * 이 walker에 샘플 하나씩 추가한다. geometry/sample 배열을 보관하거나 이미 처리한 prefix를
 * 다시 계획하지 않으며, 각 append는 새 선분 하나만 걸어 새 op suffix만 반환한다.
 *
 * stamp segment 수학은 `studio-brush-stamp-engine`의 동일한 증분 planner에 직접 위임한다.
 * 이 모듈의 parity 테스트가 모든 브러시·필압·심·wrap 조합에서 batch 결과와 동등함을 고정한다.
 */

import {
  beginStampWalker,
  planStudioStampBrushDot,
  planStudioStampBrushSegment,
  STUDIO_STAMP_BRUSH_MAX_DABS,
  type StudioStampBrushDab,
  type StudioStampWalkerState,
} from "../brush/studio-brush-stamp-engine";

import {
  isStudioVrmTextureStrokeSeamBreak,
  resolveStudioVrmTextureStrokeBrush,
  resolveStudioVrmTextureStrokeSample,
  resolveStudioVrmTextureStrokeSeamPolicy,
  STUDIO_VRM_TEXTURE_STROKE_MAX_OPS,
  studioVrmTextureStrokeDabToOps,
  type StudioVrmTextureResolvedStrokeSample,
  type StudioVrmTextureStrokePlanOptions,
  type StudioVrmTextureStrokeSample,
  type StudioVrmTextureStrokeStyle,
} from "./studio-vrm-texture-stroke";

import type { StudioVrmTexturePaintOp } from "./studio-vrm-texture-paint-ops";
import type { StudioVrmTextureSize } from "./studio-vrm-texture-uv";

export interface StudioVrmTextureStrokeWalkerSnapshot {
  readonly runs: number;
  readonly seamBreaks: number;
  readonly skipped: number;
  readonly dabs: number;
  /** 지금까지 suffix로 방출한 op 수. op 배열 자체는 보관하지 않는다. */
  readonly ops: number;
  readonly exhausted: boolean;
  readonly disabled: boolean;
}

export interface StudioVrmTextureStrokeWalkerAppendResult {
  /** 이번 sample 때문에 새로 생긴 suffix만 포함한다. */
  readonly ops: readonly StudioVrmTexturePaintOp[];
  readonly dabs: number;
  readonly runStarted: boolean;
  readonly seamBreak: boolean;
  readonly skipped: boolean;
  readonly snapshot: StudioVrmTextureStrokeWalkerSnapshot;
}

export interface StudioVrmTextureStrokeWalker {
  append(sample: StudioVrmTextureStrokeSample): StudioVrmTextureStrokeWalkerAppendResult;
  snapshot(): StudioVrmTextureStrokeWalkerSnapshot;
}

interface ActiveRun {
  readonly state: StudioStampWalkerState;
  /** batch planner가 이 run에 넘기는 `maxDabs - 이전 run dab 수`와 동일한 절대 상한. */
  readonly dabLimit: number;
}

function normalizedMaxDabs(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(STUDIO_STAMP_BRUSH_MAX_DABS, Math.floor(value)))
    : STUDIO_STAMP_BRUSH_MAX_DABS;
}

function copyStyle(style: StudioVrmTextureStrokeStyle): StudioVrmTextureStrokeStyle {
  return Object.freeze({
    ...style,
    ...(style.tuning ? { tuning: Object.freeze({ ...style.tuning }) } : {}),
  });
}

function copyOptions(
  options: StudioVrmTextureStrokePlanOptions,
): StudioVrmTextureStrokePlanOptions {
  return Object.freeze({ ...options });
}

/**
 * 한 획당 하나를 만든다. 이 객체가 유지하는 것은 마지막 해석 sample, stamp residual과 정수
 * 카운터뿐이며, 원본 samples나 누적 ops는 저장하지 않는다.
 */
export function createStudioVrmTextureStrokeWalker(
  rawStyle: StudioVrmTextureStrokeStyle,
  rawSize: StudioVrmTextureSize,
  rawOptions: StudioVrmTextureStrokePlanOptions = {},
): StudioVrmTextureStrokeWalker {
  const style = copyStyle(rawStyle);
  const size: StudioVrmTextureSize = Object.freeze({ ...rawSize });
  const options = copyOptions(rawOptions);
  const disabled = typeof style.sizeTexels !== "number" || !(style.sizeTexels > 0);
  const brush = disabled ? null : resolveStudioVrmTextureStrokeBrush(style);
  const seamPolicy = brush
    ? resolveStudioVrmTextureStrokeSeamPolicy(brush, size, options)
    : null;
  const maxDabs = normalizedMaxDabs(options.maxDabs);
  const seed = Number.isFinite(options.seed) ? Math.trunc(options.seed ?? 0) : 0;
  const seedSalt = Math.imul(seed, 7919);

  let previous: StudioVrmTextureResolvedStrokeSample | null = null;
  let activeRun: ActiveRun | null = null;
  let runs = 0;
  let seamBreaks = 0;
  let skipped = 0;
  let dabCount = 0;
  let opCount = 0;

  function exhausted(): boolean {
    return disabled || dabCount >= maxDabs || opCount >= STUDIO_VRM_TEXTURE_STROKE_MAX_OPS;
  }

  function snapshot(): StudioVrmTextureStrokeWalkerSnapshot {
    return Object.freeze({
      runs,
      seamBreaks,
      skipped,
      dabs: dabCount,
      ops: opCount,
      exhausted: exhausted(),
      disabled,
    });
  }

  function appendDab(dab: StudioStampBrushDab, suffix: StudioVrmTexturePaintOp[]): boolean {
    if (!brush || exhausted()) return false;
    const generated = studioVrmTextureStrokeDabToOps(
      dab,
      dabCount,
      style,
      brush,
      seedSalt,
    );
    const remainingOps = STUDIO_VRM_TEXTURE_STROKE_MAX_OPS - opCount;
    if (remainingOps <= 0) return false;
    const accepted = generated.slice(0, remainingOps);
    suffix.push(...accepted);
    opCount += accepted.length;
    dabCount += 1;
    return true;
  }

  function availableDabsByOpBudget(): number {
    const remainingOps = STUDIO_VRM_TEXTURE_STROKE_MAX_OPS - opCount;
    if (remainingOps <= 0) return 0;
    return style.kind === "pencil" ? Math.ceil(remainingOps / 3) : remainingOps;
  }

  function beginRun(
    sample: StudioVrmTextureResolvedStrokeSample,
    suffix: StudioVrmTexturePaintOp[],
  ): void {
    runs += 1;
    const state = beginStampWalker(sample.point.x, sample.point.y, sample.pressure);
    activeRun = { state, dabLimit: maxDabs - dabCount };
    if (activeRun.dabLimit <= 0 || availableDabsByOpBudget() <= 0) return;
    if (!brush) return;
    const initial = planStudioStampBrushDot(brush, sample.point.x, sample.point.y, sample.pressure, activeRun.dabLimit);
    let accepted = 0;
    for (const dab of initial) {
      if (!appendDab(dab, suffix)) break;
      accepted += 1;
    }
    if (accepted > 0) {
      state.stampIndex = 1;
      state.emittedDabs = accepted;
    }
  }

  function walkRun(
    sample: StudioVrmTextureResolvedStrokeSample,
    suffix: StudioVrmTexturePaintOp[],
  ): void {
    if (!brush || !activeRun || exhausted()) return;
    const available = Math.min(
      maxDabs - dabCount,
      availableDabsByOpBudget(),
    );
    if (available <= 0) return;
    const maximumRunDabs = Math.min(
      activeRun.dabLimit,
      (activeRun.state.emittedDabs ?? activeRun.state.stampIndex) + available,
    );
    if (maximumRunDabs <= (activeRun.state.emittedDabs ?? activeRun.state.stampIndex)) return;
    for (const dab of planStudioStampBrushSegment(
      brush, activeRun.state, sample.point.x, sample.point.y, sample.pressure, maximumRunDabs,
    )) {
      if (!appendDab(dab, suffix)) break;
    }
  }

  return Object.freeze({
    append(sample: StudioVrmTextureStrokeSample): StudioVrmTextureStrokeWalkerAppendResult {
      const suffix: StudioVrmTexturePaintOp[] = [];
      if (disabled || !brush || !seamPolicy) {
        return Object.freeze({
          ops: Object.freeze(suffix),
          dabs: 0,
          runStarted: false,
          seamBreak: false,
          skipped: false,
          snapshot: snapshot(),
        });
      }

      const resolved = resolveStudioVrmTextureStrokeSample(sample, size, options);
      if (!resolved) {
        skipped += 1;
        previous = null;
        activeRun = null;
        return Object.freeze({
          ops: Object.freeze(suffix),
          dabs: 0,
          runStarted: false,
          seamBreak: false,
          skipped: true,
          snapshot: snapshot(),
        });
      }

      const seamBreak =
        previous !== null &&
        isStudioVrmTextureStrokeSeamBreak(previous, resolved, seamPolicy);
      if (seamBreak) {
        seamBreaks += 1;
        activeRun = null;
      }
      const runStarted = activeRun === null;
      const previousDabCount = dabCount;
      if (runStarted) beginRun(resolved, suffix);
      else walkRun(resolved, suffix);
      previous = resolved;

      return Object.freeze({
        ops: Object.freeze(suffix),
        dabs: dabCount - previousDabCount,
        runStarted,
        seamBreak,
        skipped: false,
        snapshot: snapshot(),
      });
    },
    snapshot,
  });
}
