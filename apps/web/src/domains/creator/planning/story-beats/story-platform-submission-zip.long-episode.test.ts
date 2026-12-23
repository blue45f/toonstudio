// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { MAX_MOVIE_AUDIO_SECONDS } from "./story-movie-audio-wav";
import { buildMovieTimelineFromDocument, totalMovieTimelineDurationSec } from "./story-movie-timeline";
import { buildEpisodeSubmissionMasterZip } from "./story-platform-submission-zip";

const SOUND_FILES = [
  "nle/dialogue-sidechain-autoduck.svg",
  "nle/episode-soundfield-ambix-radar.svg",
  "nle/episode-ear-fatigue-safety.json",
];

/** 컷 수를 늘려 회차 길이를 정한다. 한 컷이 4초다. */
function episodeWithCuts(count: number) {
  const base = createPlotrDocumentFromTemplate("proj-long-episode", "regression-hunter");
  const cuts = Array.from({ length: count }, (_, index) => {
    const cut = base.cuts[index % base.cuts.length];
    if (!cut) throw new Error("견본 회차에 컷이 있어야 한다");
    return { ...cut, id: `${cut.id}-${index}` };
  });
  return { ...base, cuts };
}

describe("긴 회차의 제출 ZIP", () => {
  it("2분이 넘어도 ZIP을 만들고 소리 분석 파일만 뺀다", () => {
    const doc = episodeWithCuts(40);
    expect(totalMovieTimelineDurationSec(buildMovieTimelineFromDocument(doc, 4))).toBeGreaterThan(MAX_MOVIE_AUDIO_SECONDS);

    const built = buildEpisodeSubmissionMasterZip(doc, { platformId: "naver-690", previewScaleFactor: 0.1 });

    const paths = built.entries.map((entry) => entry.path);
    expect(built.omittedSoundPaths).toEqual(SOUND_FILES);
    for (const path of SOUND_FILES) expect(paths).not.toContain(path);
    expect(paths).toContain("nle/episode-dubbing-index.cue");
    expect(paths).toContain("manifest/submission-preflight-bom.json");
    expect(new TextDecoder().decode(built.zipBytes)).toContain('"omittedSoundPaths": [');
  });

  it("2분 안쪽 회차에는 소리 분석 파일을 모두 담는다", () => {
    const built = buildEpisodeSubmissionMasterZip(episodeWithCuts(4), { platformId: "naver-690", previewScaleFactor: 0.1 });

    expect(built.omittedSoundPaths).toEqual([]);
    expect(built.entries.map((entry) => entry.path)).toEqual(expect.arrayContaining(SOUND_FILES));
  });
});
