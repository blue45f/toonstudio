// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { DEFAULT_INPUT_CONFIG, InputPipeline } from "../engine/input/input-pipeline";
import { applyStrokeStream } from "../engine/input/stages/chain";
import { createCornerGateStage } from "../engine/input/stages/corner-gate";
import { createLazyBrushStageFromPct } from "../engine/input/stages/lazy-brush";
import { createPenSpringStageFromPct } from "../engine/input/stages/pen-spring";

import {
  MAX_HEAP_DELTA_BYTES,
  MAX_REPLAY_SEEDS,
  MAX_WALL_MS,
  runSeededPointerReplay,
} from "./pointer-replay-harness";
import { createSpeedPressureSimulator } from "./pressure-sim";

// 실제 벽시계 예산은 필수 직렬 성능 레인에서 측정한다. 결정적 포인터 계약은
// pointer-capture.test.ts에 남겨 병렬 루트 레인의 수집·커버리지를 유지한다.
describe("합성 포인터 이벤트 스트림 리플레이 예산(실기기 펜 하드웨어 검증 아님)", () => {
  it(`시드 1..${MAX_REPLAY_SEEDS} 유계 리플레이 스위트: 수명주기·predicted 격리·리스너/캡처 정리·파이프라인 연동을 검증한다`, () => {
    const startWallMs = performance.now();
    const startHeapBytes = typeof process !== "undefined" && typeof process.memoryUsage === "function" ? process.memoryUsage().heapUsed : 0;

    const pipeline = new InputPipeline(DEFAULT_INPUT_CONFIG);
    const speedSim = createSpeedPressureSimulator();
    const lazyGate = createCornerGateStage(createLazyBrushStageFromPct(60));
    const penGate = createCornerGateStage(createPenSpringStageFromPct(60));

    let totalStrokes = 0;

    for (let seed = 1; seed <= MAX_REPLAY_SEEDS; seed += 1) {
      const closeOpen = seed % 2 === 0;
      const result = runSeededPointerReplay(seed, {
        maxEvents: 48,
        closeOpenStrokeBeforeDetach: closeOpen,
      });

      // 측정 구간에서는 검증에 실패했을 때만 오류 메시지를 만든다.
      const { valid, violations, predictedInCanonicalCount, downCount, upCount, strokes } = result.validation;
      if (valid !== true) {
        throw new Error(`seed=${seed} violations: ${violations.join("; ")}`);
      }
      if (predictedInCanonicalCount !== 0) {
        throw new Error(`seed=${seed} predictedInCanonicalCount=${predictedInCanonicalCount}`);
      }
      const openCount = downCount - upCount;
      if (closeOpen ? downCount !== upCount : !(openCount >= 0 && openCount <= 1)) {
        throw new Error(`seed=${seed} closeOpen=${closeOpen} downCount=${downCount} upCount=${upCount}`);
      }
      const {
        activeElementListenersAfterDetach,
        activeWindowListenersAfterDetach,
        activeCapturedPointersAfterDetach,
        postDetachSampleCount,
        touchActionRestored,
      } = result;
      if (
        activeElementListenersAfterDetach !== 0 ||
        activeWindowListenersAfterDetach !== 0 ||
        activeCapturedPointersAfterDetach !== 0 ||
        postDetachSampleCount !== 0 ||
        touchActionRestored !== true
      ) {
        throw new Error(
          `seed=${seed} after detach: elementListeners=${activeElementListenersAfterDetach} ` +
            `windowListeners=${activeWindowListenersAfterDetach} captures=${activeCapturedPointersAfterDetach} ` +
            `samples=${postDetachSampleCount} touchActionRestored=${touchActionRestored}`,
        );
      }

      // 각 완결된 획을 SpeedPressureSimulator + 단계 + InputPipeline에 통과시켜 유한성·단조성 확인
      for (const stroke of strokes) {
        const lastSample = stroke[stroke.length - 1];
        if (!lastSample || lastSample.phase !== "up") {
          // 열린 채 detach된 획은 cancel(reset) 후 다음 획에 누수가 없는지 확인
          speedSim.apply(stroke);
          speedSim.reset();
          lazyGate.apply(stroke);
          lazyGate.reset();
          penGate.apply(stroke);
          penGate.reset();
          pipeline.push(stroke);
          pipeline.reset();
          continue;
        }
        totalStrokes += 1;
        const pressured = speedSim.apply(stroke);
        const stagedLazy = applyStrokeStream(lazyGate, pressured);
        const stagedPen = applyStrokeStream(penGate, pressured);
        const modeled = [...pipeline.push(stagedLazy).committed, ...pipeline.finish()];

        for (const seq of [pressured, stagedLazy, stagedPen, modeled]) {
          for (let i = 0; i < seq.length; i += 1) {
            const s = seq[i];
            if (
              !Number.isFinite(s?.x) ||
              !Number.isFinite(s?.y) ||
              !Number.isFinite(s?.tMs) ||
              !Number.isFinite(s?.pressure)
            ) {
              throw new Error(
                `seed=${seed} stroke=${totalStrokes} sample=${i} non-finite: ` +
                  `x=${s?.x} y=${s?.y} tMs=${s?.tMs} pressure=${s?.pressure}`,
              );
            }
          }
        }
        for (let i = 1; i < modeled.length; i += 1) {
          const previousTimeMs = modeled[i - 1]?.tMs ?? 0;
          const timeMs = modeled[i]?.tMs;
          if (timeMs === undefined || timeMs < previousTimeMs) {
            throw new Error(
              `seed=${seed} stroke=${totalStrokes} modeled sample=${i} tMs=${timeMs} < ${previousTimeMs}`,
            );
          }
        }
      }
    }

    const elapsedWallMs = performance.now() - startWallMs;
    const endHeapBytes = typeof process !== "undefined" && typeof process.memoryUsage === "function" ? process.memoryUsage().heapUsed : 0;
    const heapDeltaBytes = Math.max(0, endHeapBytes - startHeapBytes);

    expect(totalStrokes).toBeGreaterThan(30);
    expect(elapsedWallMs).toBeLessThan(MAX_WALL_MS);
    expect(heapDeltaBytes).toBeLessThan(MAX_HEAP_DELTA_BYTES);
  });
});
