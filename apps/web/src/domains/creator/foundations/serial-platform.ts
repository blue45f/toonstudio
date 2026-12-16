/**
 * 연재 플랫폼 기반 모델 (골격).
 *
 * 작품 공개, 회차 예약, 연령 등급 게이트, 규격 체크리스트의 상태만 다룬다.
 * 실제 공개 실행과 독자 지표 수집은 이 파일에 없다.
 */

export type SerialWorkState = "draft" | "in-review" | "published" | "paused" | "ended";
export type SerialEpisodeState = "draft" | "scheduled" | "published" | "withdrawn";
export type SerialAgeRating = "all" | "teen" | "adult";

export interface SerialWork {
  readonly id: string;
  readonly title: string;
  readonly genres: readonly string[];
  readonly synopsis: string;
  readonly ageRating: SerialAgeRating | null;
  readonly state: SerialWorkState;
}

export interface SerialEpisode {
  readonly id: string;
  readonly workId: string;
  readonly number: number;
  readonly title: string;
  readonly state: SerialEpisodeState;
  /** 예약 공개 시각(ISO). 시간대는 화면에 명시해 보여 준다. */
  readonly scheduledAt: string | null;
  readonly imageCount: number;
}

export const SERIAL_MAX_GENRES = 2;
export const SERIAL_MIN_SYNOPSIS_LENGTH = 20;

export type SerialPublishBlocker =
  | "title-missing"
  | "genre-missing"
  | "too-many-genres"
  | "synopsis-too-short"
  | "age-rating-missing"
  | "work-not-published"
  | "episode-images-missing"
  | "schedule-in-past";

export function serialWorkPublishBlockers(work: SerialWork): readonly SerialPublishBlocker[] {
  const blockers: SerialPublishBlocker[] = [];
  if (!work.title.trim()) blockers.push("title-missing");
  if (work.genres.length === 0) blockers.push("genre-missing");
  if (work.genres.length > SERIAL_MAX_GENRES) blockers.push("too-many-genres");
  if (work.synopsis.trim().length < SERIAL_MIN_SYNOPSIS_LENGTH) blockers.push("synopsis-too-short");
  if (!work.ageRating) blockers.push("age-rating-missing");
  return blockers;
}

/** 회차 공개 게이트. 연령 등급 설문을 마치지 않은 작품은 회차를 올릴 수 없다. */
export function serialEpisodePublishGate(input: {
  readonly work: SerialWork;
  readonly episode: SerialEpisode;
  readonly nowIso: string;
}): { readonly publishable: boolean; readonly blockers: readonly SerialPublishBlocker[] } {
  const blockers: SerialPublishBlocker[] = [...serialWorkPublishBlockers(input.work)];
  if (input.work.state !== "published") blockers.push("work-not-published");
  if (input.episode.imageCount <= 0) blockers.push("episode-images-missing");
  if (
    input.episode.state === "scheduled" &&
    input.episode.scheduledAt !== null &&
    input.episode.scheduledAt <= input.nowIso
  ) {
    blockers.push("schedule-in-past");
  }
  return { publishable: blockers.length === 0, blockers };
}

const EPISODE_TRANSITIONS: Readonly<Record<SerialEpisodeState, readonly SerialEpisodeState[]>> = {
  draft: ["scheduled", "published"],
  scheduled: ["published", "draft", "withdrawn"],
  published: ["withdrawn"],
  withdrawn: ["draft"],
};

export function canTransitionSerialEpisode(
  from: SerialEpisodeState,
  to: SerialEpisodeState,
): boolean {
  return EPISODE_TRANSITIONS[from].includes(to);
}

/** 예약 목록은 공개 순서대로 정렬하고, 같은 시각이면 회차 번호 순이다. */
export function sortScheduledEpisodes(
  episodes: readonly SerialEpisode[],
): readonly SerialEpisode[] {
  return episodes
    .flatMap((episode) =>
      episode.state === "scheduled" && episode.scheduledAt !== null
        ? [{ episode, scheduledAt: episode.scheduledAt }]
        : [],
    )
    .sort((a, b) =>
      a.scheduledAt === b.scheduledAt
        ? a.episode.number - b.episode.number
        : a.scheduledAt < b.scheduledAt
          ? -1
          : 1,
    )
    .map(({ episode }) => episode);
}
