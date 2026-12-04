/** 명시적으로 시작한 CPU 베이크 진단 세션. 원본 획·픽셀·키·개별 측정값은 저장하지 않는다. */
export type WetPaperBakeTimingStage = "seed" | "step" | "pigment" | "finish" | "composite" | "publication";

export interface WetPaperBakeTimingSample {
  readonly count: number;
  readonly totalMs: number;
  readonly maxMs: number;
  /** 더 실행됐지만 샘플 상한에 걸려 합산하지 않았다. */
  readonly capped: boolean;
}

export type WetPaperBakeTimingReport = Readonly<Record<WetPaperBakeTimingStage, WetPaperBakeTimingSample>>;

export interface WetPaperBakeTiming {
  start(stage: WetPaperBakeTimingStage): number | undefined;
  finish(stage: WetPaperBakeTimingStage, started: number | undefined): void;
}

const MAX_SAMPLE_LIMIT = 2_048;
const MAX_WINDOW_MS = 30_000;
let active: { timing: WetPaperBakeTiming; deadline: number } | null = null;

export function getStudioWetPaperBakeTiming(): WetPaperBakeTiming | undefined {
  return active?.timing;
}

function emptySample() {
  return { count: 0, totalMs: 0, maxMs: 0, capped: false };
}

/**
 * 수동 진단용. 기본은 꺼져 있고, 시작한 뒤 최대 30초/단계별 최대 2,048건만 측정한다.
 * 호출자는 반드시 stop()으로 종료한다. 중복 세션으로 인한 단계 혼합은 허용하지 않는다.
 */
export function beginStudioWetPaperBakeTiming(readClock: () => number, sampleLimit = 512): { stop(): WetPaperBakeTimingReport } {
  if (!Number.isInteger(sampleLimit) || sampleLimit < 1 || sampleLimit > MAX_SAMPLE_LIMIT) {
    throw new RangeError("베이크 진단의 단계별 샘플 상한이 범위를 벗어났습니다.");
  }
  const now = readClock();
  if (active && now <= active.deadline) throw new Error("다른 베이크 진단 세션이 활성화되어 있습니다.");
  const deadline = now + MAX_WINDOW_MS;
  const stages = {
    seed: emptySample(), step: emptySample(), pigment: emptySample(),
    finish: emptySample(), composite: emptySample(), publication: emptySample(),
  };
  const timing: WetPaperBakeTiming = {
    start(stage) {
      if (active?.timing !== timing) return undefined;
      const sample = stages[stage];
      if (sample.count >= sampleLimit) {
        sample.capped = true;
        return undefined;
      }
      const started = readClock();
      if (started <= deadline) return started;
      active = null;
      return undefined;
    },
    finish(stage, started) {
      if (started === undefined || active?.timing !== timing) return;
      const ended = readClock();
      if (ended > deadline) {
        active = null;
        return;
      }
      const sample = stages[stage];
      if (sample.count >= sampleLimit) {
        sample.capped = true;
        return;
      }
      const elapsed = Math.max(0, ended - started);
      sample.count += 1;
      sample.totalMs += elapsed;
      sample.maxMs = Math.max(sample.maxMs, elapsed);
    },
  };
  active = { timing, deadline };
  return {
    stop() {
      if (active?.timing === timing) active = null;
      return {
        seed: { ...stages.seed }, step: { ...stages.step }, pigment: { ...stages.pigment },
        finish: { ...stages.finish }, composite: { ...stages.composite }, publication: { ...stages.publication },
      };
    },
  };
}
