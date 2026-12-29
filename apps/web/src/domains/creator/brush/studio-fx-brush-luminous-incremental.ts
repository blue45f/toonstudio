/**
 * Incremental luminous ribbon builder for active strokes.
 */

import {
  appendFxLuminousRunPolygons,
  appendFxLuminousSections,
  createFxLuminousPlanState,
  planStudioFxLuminousRibbonPass,
  resolveFxLuminousHaloWeight,
  resolveFxLuminousPassConfig,
  sealFxLuminousRibbonPassPlan,
  type StudioFxLuminousBrushId,
  type StudioFxLuminousRibbonPassPlan,
} from "./studio-fx-brush-luminous-geometry";
import { resetFxLuminousPolygonSlab } from "./studio-fx-luminous-polygon-slab";
import type {
  StudioFxPressurePathPlan,
  StudioFxPressurePathSegment,
  StudioIncrementalFxPressurePathBuilder,
} from "./studio-fx-brush-pressure-path";
import { clamp } from "./studio-fx-brush-sampling";

export interface StudioIncrementalFxLuminousRibbonBuilder {
  /**
   * 자라나는 획의 현재 압력 경로를 소비하고 이 패스의 전체 리본 플랜을 돌려준다. 플랜 모양은
   * 배치 플래너와 완전히 같으며(`polygons`는 빌더 내부 배열이므로 수정하면 안 된다), 재사용
   * 검증에 실패하면 전체를 다시 만든다. `producer`는 `pressurePath`를 만든 그 빌더여야 한다 —
   * 소비 워터마크와 세대가 전부 거기서 나온다.
   */
  append(input: {
    readonly brushId: StudioFxLuminousBrushId;
    readonly pressurePath: StudioFxPressurePathPlan;
    readonly producer: StudioIncrementalFxPressurePathBuilder;
    readonly baseWidth: unknown;
    readonly passWidthScale: unknown;
    readonly passOpacity: unknown;
    readonly luminousCore?: boolean;
  }): StudioFxLuminousRibbonPassPlan;
  /**
   * 마지막 `append()`가 돌려준 `polygons` 앞쪽에서 앞으로 어떤 append도 다시 쓰지 않는 prefix
   * 길이. 유지 경로(Path2D)는 이 길이까지만 재사용하고 나머지는 매 프레임 다시 그린다.
   */
  stablePolygonCount(): number;
  /** 전체 재구축(리셋)마다 증가한다 — 유지된 Path2D의 prefix 신뢰를 무효화하는 신호. */
  generation(): number;
}

/** 라이브 드래프트용 증분 발광 리본 빌더. */
export function createStudioIncrementalFxLuminousRibbonBuilder(): StudioIncrementalFxLuminousRibbonBuilder {
  const state = createFxLuminousPlanState(32);
  let responseWidths = new Float64Array(32);
  let responseOpacities = new Float64Array(32);
  let responseCount = 0;
  let configBrushId: StudioFxLuminousBrushId | null = null;
  let configBaseWidth = Number.NaN;
  let configPassWidthScale = Number.NaN;
  let configPassOpacity = Number.NaN;
  let configLuminousCore = false;
  let configHaloWeight = 0;
  let producerGeneration = -1;
  let consumedSegmentCount = 0;
  let lastConsumedSegment: StudioFxPressurePathSegment | null = null;
  let stableResponseCount = 0;
  let stableSections = 0;
  let stableOpenRunStart = 0;
  let stableBodyJoinCount = 0;
  let stableWeightedOpacity = 0;
  let stableTotalLength = 0;
  let poisoned = false;
  let rebuildGeneration = 0;

  const ensureResponseCapacity = (needed: number): void => {
    if (responseWidths.length >= needed) return;
    let nextCap = Math.max(32, responseWidths.length * 2);
    while (nextCap < needed) nextCap *= 2;
    const nextWidths = new Float64Array(nextCap);
    const nextOpacities = new Float64Array(nextCap);
    nextWidths.set(responseWidths.subarray(0, responseCount));
    nextOpacities.set(responseOpacities.subarray(0, responseCount));
    responseWidths = nextWidths;
    responseOpacities = nextOpacities;
  };

  const reset = (): void => {
    state.sectionCount = 0;
    resetFxLuminousPolygonSlab(state.slab);
    state.openRunStart = 0;
    state.bodyJoinCount = 0;
    state.capped = false;
    state.weightedOpacity = 0;
    state.totalLength = 0;
    responseCount = 0;
    consumedSegmentCount = 0;
    lastConsumedSegment = null;
    stableResponseCount = 0;
    stableSections = 0;
    stableOpenRunStart = 0;
    stableBodyJoinCount = 0;
    stableWeightedOpacity = 0;
    stableTotalLength = 0;
    poisoned = false;
    rebuildGeneration += 1;
  };

  /** 지난 프레임의 휘발 꼬리를 걷어내고 워터마크 상태로 되돌린다. */
  const rewindToWatermark = (): void => {
    state.sectionCount = stableSections;
    state.openRunStart = stableOpenRunStart;
    state.bodyJoinCount = stableBodyJoinCount;
    state.weightedOpacity = stableWeightedOpacity;
    state.totalLength = stableTotalLength;
  };

  return {
    append(input) {
      const config = resolveFxLuminousPassConfig(input);
      const segments = input.pressurePath.segments;
      const segLen = segments.length;
      const producerGenerationNow = input.producer.generation();
      const reusable = configBrushId === input.brushId
        && Object.is(configBaseWidth, config.baseWidth)
        && Object.is(configPassWidthScale, config.passWidthScale)
        && Object.is(configPassOpacity, config.passOpacity)
        && configLuminousCore === config.luminousCore
        && producerGeneration === producerGenerationNow
        && segLen >= consumedSegmentCount
        && (consumedSegmentCount === 0
          || segments[consumedSegmentCount - 1] === lastConsumedSegment);
      if (!reusable) {
        reset();
        configHaloWeight = resolveFxLuminousHaloWeight(
          config.passWidthScale,
          config.luminousCore,
        );
      }
      configBrushId = input.brushId;
      configBaseWidth = config.baseWidth;
      configPassWidthScale = config.passWidthScale;
      configPassOpacity = config.passOpacity;
      configLuminousCore = config.luminousCore;
      producerGeneration = producerGenerationNow;
      if (poisoned || config.baseWidth <= 0) {
        return planStudioFxLuminousRibbonPass(input);
      }

      const passWidth = clamp(
        config.baseWidth * config.passWidthScale,
        0.5,
        4096,
      );
      const stableSegmentCount = Math.min(
        input.producer.stableSegmentCount(),
        segLen,
      );
      const flattenLimit = Math.max(0, stableSegmentCount - 1);

      responseCount = Math.min(responseCount, stableResponseCount);
      if (segLen > responseCount) {
        ensureResponseCapacity(segLen);
        const haloWeight = configHaloWeight;
        const isCore = config.luminousCore;
        for (let index = responseCount; index < segLen; index += 1) {
          const seg = segments[index]!;
          responseWidths[index] =
            seg.widthScale + (seg.haloScale - seg.widthScale) * haloWeight;
          responseOpacities[index] = isCore
            ? Math.sqrt(seg.opacityScale)
            : seg.opacityScale;
        }
        responseCount = segLen;
      }
      stableResponseCount = stableSegmentCount;

      rewindToWatermark();
      if (flattenLimit > consumedSegmentCount) {
        appendFxLuminousSections(
          state,
          input.pressurePath,
          passWidth,
          responseWidths,
          responseOpacities,
          consumedSegmentCount,
          flattenLimit,
        );
        if (state.capped) {
          reset();
          poisoned = true;
          return planStudioFxLuminousRibbonPass(input);
        }
        appendFxLuminousRunPolygons(state, stableSections);
        stableSections = state.sectionCount;
        stableOpenRunStart = state.openRunStart;
        stableBodyJoinCount = state.bodyJoinCount;
        stableWeightedOpacity = state.weightedOpacity;
        stableTotalLength = state.totalLength;
        consumedSegmentCount = flattenLimit;
        lastConsumedSegment = segments[flattenLimit - 1]!;
      }
      appendFxLuminousSections(
        state,
        input.pressurePath,
        passWidth,
        responseWidths,
        responseOpacities,
        consumedSegmentCount,
        segLen,
      );
      if (state.capped) {
        reset();
        poisoned = true;
        return planStudioFxLuminousRibbonPass(input);
      }
      appendFxLuminousRunPolygons(state, stableSections);
      return sealFxLuminousRibbonPassPlan(
        input.brushId,
        input.pressurePath,
        config,
        state,
        false,
      );
    },
    stablePolygonCount() {
      return stableBodyJoinCount;
    },
    generation() {
      return rebuildGeneration;
    },
  };
}
