// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { hydrateStudioAiComicDirectorSession } from "../ai/studio-ai-comic-director-session";
import { hydrateStudioPreviousEpisodeContext, STUDIO_COMIC_CONTEXT_LIMITS } from "../ai/studio-comic-session-context";
import { NOVEL_SOURCE_MAX_CHARS } from "./novel-convert";
import {
  buildNovelEpisodeCarryover,
  buildNovelEpisodeDirectorSession,
  NOVEL_EPISODE_HARD_MAX_CHARS,
  splitNovelIntoEpisodes,
} from "./novel-episode-splitter";

describe("splitNovelIntoEpisodes", () => {
  it("빈 원고와 200,000자 초과 원고를 안전하게 거부한다", () => {
    expect(splitNovelIntoEpisodes("   \n\n  ").status).toBe("empty");
    const over = splitNovelIntoEpisodes("가".repeat(NOVEL_SOURCE_MAX_CHARS + 1));
    expect(over.status).toBe("too-large");
    expect(over.episodes).toHaveLength(0);
    expect(over.warnings[0]).toContain("200,000");
  });

  it("화/장 헤딩을 우선 인식해 회차를 분리한다", () => {
    const source = [
      "1화: 비 오는 역",
      "[중앙역 플랫폼]",
      '민준이 말했다. "기차가 늦어지네."',
      "",
      "2화: 낡은 열쇠",
      "[시계탑 지하]",
      '서연이 속삭였다. "여기 있었구나."',
    ].join("\n");

    const result = splitNovelIntoEpisodes(source);
    expect(result.status).toBe("ok");
    expect(result.shouldUseQueue).toBe(true);
    expect(result.episodes).toHaveLength(2);
    expect(result.episodes[0]?.splitReason).toBe("heading");
    expect(result.episodes[0]?.title).toContain("1화");
    expect(result.episodes[0]?.speakers).toContain("민준");
    expect(result.episodes[0]?.locations).toContain("중앙역 플랫폼");
    expect(result.episodes[1]?.speakers).toContain("서연");
    expect(result.episodes[1]?.locations).toContain("시계탑 지하");
  });

  it("헤딩 없는 장문 원고를 장면 경계 기준으로 4,000~6,000자 목표·11,500자 미만으로 분할한다", () => {
    const sceneBlock = (num: number) =>
      `장면 ${num}. 주인공이 낡은 골목길을 따라 걸으며 신호등을 확인했다. `.repeat(45).trim();
    const source = [sceneBlock(1), sceneBlock(2), sceneBlock(3), sceneBlock(4), sceneBlock(5)].join("\n\n***\n\n");
    const result = splitNovelIntoEpisodes(source);

    expect(result.status).toBe("ok");
    expect(result.shouldUseQueue).toBe(true);
    expect(result.episodes.length).toBeGreaterThanOrEqual(2);
    for (const episode of result.episodes) {
      expect(episode.charCount).toBeLessThan(11_500);
      expect(episode.charCount).toBeLessThanOrEqual(NOVEL_EPISODE_HARD_MAX_CHARS);
      expect(episode.splitReason).toBe("scene-boundary");
    }
  });

  it("단일 거대 문단도 11,500자 미만으로 강제 분할한다", () => {
    const source = "가나다라마바사아자차카타파하".repeat(1_200);
    const result = splitNovelIntoEpisodes(source);

    expect(result.status).toBe("ok");
    expect(result.episodes.length).toBeGreaterThanOrEqual(2);
    for (const episode of result.episodes) {
      expect(episode.charCount).toBeLessThan(11_500);
    }
  });
});

describe("buildNovelEpisodeCarryover & buildNovelEpisodeDirectorSession", () => {
  it("STUDIO_COMIC_CONTEXT_LIMITS 이내의 누적 도감과 이월 문맥을 만든다", () => {
    const longBody = "이것은 아주 긴 회차 본문 문장입니다. ".repeat(400);
    const split = splitNovelIntoEpisodes(
      `1화: 시작\n[구도심]\n민준이 말했다. "출발하자."\n${longBody}\n\n2화: 갈림길\n[항구]\n서연이 물었다. "정말 갈 거야?"\n${longBody}`,
    );
    expect(split.episodes.length).toBeGreaterThanOrEqual(2);
    const carryover = buildNovelEpisodeCarryover(split.episodes, split.episodes.length - 1);

    expect(carryover.recap.length).toBeLessThanOrEqual(STUDIO_COMIC_CONTEXT_LIMITS.recap);
    expect(carryover.endingState.length).toBeLessThanOrEqual(STUDIO_COMIC_CONTEXT_LIMITS.endingState);
    expect(carryover.opening.length).toBeLessThanOrEqual(STUDIO_COMIC_CONTEXT_LIMITS.opening);
    expect(carryover.sourceTitle.length).toBeLessThanOrEqual(STUDIO_COMIC_CONTEXT_LIMITS.title);
    expect(carryover.glossary.characters).toContain("민준");
    expect(carryover.glossary.locations).toContain("구도심");
  });

  it("디렉터 세션 초안을 기록하고 workId 유무에 맞는 compose 경로를 반환한다", async () => {
    const split = splitNovelIntoEpisodes(
      '1화: 출발\n[역전]\n민준이 말했다. "가자."\n\n2화: 도착\n[등대]\n서연이 말했다. "도착했어."',
    );
    const episode = split.episodes[1]!;
    const carryover = buildNovelEpisodeCarryover(split.episodes, 1);
    const writeDraft = vi.fn(async () => {});

    const withWork = await buildNovelEpisodeDirectorSession({
      episode,
      carryover,
      workId: "work-42",
      actorId: "actor-1",
      sessionId: "sess-42",
      writeDraft,
    });
    expect(withWork.href).toBe("/studio/work/work-42/compose/sess-42");
    expect(writeDraft).toHaveBeenCalledOnce();
    expect(hydrateStudioAiComicDirectorSession(withWork.session)).not.toBeNull();
    expect(hydrateStudioPreviousEpisodeContext(withWork.session.previousEpisodeContext)).not.toBeNull();

    const personal = await buildNovelEpisodeDirectorSession({
      episode,
      carryover,
      sessionId: "sess-local",
      writeDraft,
    });
    expect(personal.href).toBe("/studio/compose/sess-local");
  });
});
