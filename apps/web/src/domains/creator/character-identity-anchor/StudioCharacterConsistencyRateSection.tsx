import {
  CONSISTENCY_MEASUREMENT_METHOD,
  formatConsistencyRate,
  summarizeCharacterConsistency,
  type ConsistencySample,
} from "./character-consistency-rate";

/** 유지율 공개 섹션. 표본이 없으면 방법과 표본 없음만 보여 준다. */
export function StudioCharacterConsistencyRateSection({
  characterId,
  samples = [],
}: {
  readonly characterId: string;
  readonly samples?: readonly ConsistencySample[];
}) {
  const summary = summarizeCharacterConsistency(characterId, samples);
  return (
    <section aria-label="캐릭터 일관성 유지율" className="rounded-xl border border-line bg-card/40 p-3">
      <h3 className="text-sm font-bold text-fg">일관성 유지율</h3>
      <p className="mt-1 text-xs leading-relaxed text-fg-3 break-keep">{CONSISTENCY_MEASUREMENT_METHOD}</p>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-lg border border-line bg-panel p-2">
          <dt className="text-xs text-fg-3">얼굴</dt>
          <dd className="mt-0.5 font-semibold text-fg">{formatConsistencyRate(summary.face)}</dd>
        </div>
        <div className="rounded-lg border border-line bg-panel p-2">
          <dt className="text-xs text-fg-3">복장</dt>
          <dd className="mt-0.5 font-semibold text-fg">{formatConsistencyRate(summary.outfit)}</dd>
        </div>
      </dl>
      {summary.episodes.length > 0 ? (
        <ul className="mt-2 space-y-1 text-xs text-fg-2">
          {summary.episodes.map((episode) => (
            <li key={episode.episodeId}>
              {episode.episodeId} · 얼굴 {formatConsistencyRate(episode.face)} · 복장 {formatConsistencyRate(episode.outfit)}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
