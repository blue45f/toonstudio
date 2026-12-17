/**
 * 캐릭터 일관성 유지율 측정(M6).
 * 표본은 컷 단위 판정(유지/변화/미측정)만 받는다. 미측정은 분모에서 빼고,
 * 측정 표본이 없으면 비율을 만들지 않고 null로 둔다.
 */

export type ConsistencyVerdict = "kept" | "changed" | "unmeasured";

export interface ConsistencySample {
  readonly episodeId: string;
  readonly characterId: string;
  readonly cutId: string;
  readonly face: ConsistencyVerdict;
  readonly outfit: ConsistencyVerdict;
}

export interface ConsistencyRate {
  readonly measured: number;
  readonly kept: number;
  /** 측정 표본이 없으면 null. 수치를 지어내지 않는다. */
  readonly rate: number | null;
}

export interface CharacterConsistencySummary {
  readonly characterId: string;
  readonly face: ConsistencyRate;
  readonly outfit: ConsistencyRate;
  readonly episodes: readonly {
    readonly episodeId: string;
    readonly face: ConsistencyRate;
    readonly outfit: ConsistencyRate;
  }[];
}

export const CONSISTENCY_MEASUREMENT_METHOD =
  "컷마다 얼굴 고정 특징과 복장 고정 특징이 앵커와 같은지 판정해요. 판정한 컷만 분모에 넣고, 판정하지 않은 컷은 빼요. 표본이 없으면 비율을 표시하지 않아요.";

function rateOf(samples: readonly ConsistencySample[], key: "face" | "outfit"): ConsistencyRate {
  const measuredSamples = samples.filter((sample) => sample[key] !== "unmeasured");
  const kept = measuredSamples.filter((sample) => sample[key] === "kept").length;
  return {
    measured: measuredSamples.length,
    kept,
    rate: measuredSamples.length === 0 ? null : kept / measuredSamples.length,
  };
}

export function summarizeCharacterConsistency(
  characterId: string,
  samples: readonly ConsistencySample[],
): CharacterConsistencySummary {
  const own = samples.filter((sample) => sample.characterId === characterId);
  const episodeIds = [...new Set(own.map((sample) => sample.episodeId))];
  return {
    characterId,
    face: rateOf(own, "face"),
    outfit: rateOf(own, "outfit"),
    episodes: episodeIds.map((episodeId) => {
      const inEpisode = own.filter((sample) => sample.episodeId === episodeId);
      return { episodeId, face: rateOf(inEpisode, "face"), outfit: rateOf(inEpisode, "outfit") };
    }),
  };
}

export function formatConsistencyRate(rate: ConsistencyRate): string {
  if (rate.rate === null) return "측정 표본 없음";
  return `${Math.round(rate.rate * 100)}% (유지 ${rate.kept}/${rate.measured}컷)`;
}
