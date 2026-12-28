import { describe, expect, it } from "vitest";

import { createProductionDemoProject } from "./production-demo";
import {
  buildEpisodePipelinePlan,
  deriveProductionOperationsOverview,
  nextEpisodeNumber,
  WEBTOON_EPISODE_PIPELINE,
} from "./production-episode-operations";

const NOW = new Date("2026-09-17T00:00:00.000Z");

describe("production episode operations", () => {
  it("summarizes cadence, deadline risk, blockers and buffer for producers", () => {
    const aggregate = createProductionDemoProject();
    const overview = deriveProductionOperationsOverview(aggregate, NOW);
    const episode12 = overview.rows.find((row) => row.episode.episodeId === "episode-12");
    const episode13 = overview.rows.find((row) => row.episode.episodeId === "episode-13");

    expect(overview.cadenceDays).toBe(7);
    expect(overview.nextRelease?.episode.episodeId).toBe("episode-12");
    expect(overview.readyBufferCount).toBe(0);
    expect(overview.openBlockerCount).toBeGreaterThan(0);
    expect(episode12).toMatchObject({
      health: "critical",
      releaseAt: "2026-09-25T09:00:00.000Z",
    });
    expect(episode12?.healthReasons).toContain("차단된 작업 존재");
    expect(episode13).toMatchObject({ health: "unplanned", releaseAt: null });
  });

  it("builds the complete nine-step pipeline and preserves dependencies", () => {
    const aggregate = createProductionDemoProject();
    const episode = aggregate.episodes.find((entry) => entry.episodeId === "episode-13")!;
    const releaseAt = "2026-10-02T09:00:00.000Z";
    const result = buildEpisodePipelinePlan({
      aggregate,
      episode,
      releaseAt,
      rebaselineExisting: true,
    });

    expect(result.tasks).toHaveLength(WEBTOON_EPISODE_PIPELINE.length);
    expect(result.createdCount).toBe(8);
    expect(result.updatedCount).toBe(1);
    expect(result.tasks.find((task) => task.processKey === "publication")?.dueAt).toBe(releaseAt);
    expect(result.tasks.find((task) => task.processKey === "color")?.dependencyTaskIds).toEqual(expect.arrayContaining([
      "task-episode-13-line-art",
      "task-episode-13-background",
    ]));
    expect(result.tasks.find((task) => task.processKey === "joint-proof")?.dependencyTaskIds).toEqual(expect.arrayContaining([
      "task-episode-13-lettering",
      "task-episode-13-rights-preflight",
    ]));
  });

  it("records already-approved milestones as completed instead of reopening them", () => {
    const aggregate = createProductionDemoProject();
    const episode = aggregate.episodes.find((entry) => entry.episodeId === "episode-12")!;
    const result = buildEpisodePipelinePlan({
      aggregate,
      episode,
      releaseAt: "2026-10-09T09:00:00.000Z",
      rebaselineExisting: true,
    });

    expect(result.tasks.find((task) => task.processKey === "story")).toMatchObject({
      status: "done",
    });
  });

  it("never moves a completed task while rebaselining unfinished work", () => {
    const aggregate = createProductionDemoProject();
    const thumbnail = aggregate.tasks.find((task) => task.id === "task-episode-12-thumbnail")!;
    const completed = { ...thumbnail, status: "done" as const };
    const withCompleted = {
      ...aggregate,
      tasks: aggregate.tasks.map((task) => task.id === completed.id ? completed : task),
    };
    const episode = withCompleted.episodes.find((entry) => entry.episodeId === "episode-12")!;
    const result = buildEpisodePipelinePlan({
      aggregate: withCompleted,
      episode,
      releaseAt: "2026-10-09T09:00:00.000Z",
      rebaselineExisting: true,
    });

    expect(result.preservedCompletedCount).toBe(1);
    expect(result.tasks.find((task) => task.id === completed.id)).toBe(completed);
    expect(result.tasks.find((task) => task.processKey === "publication")?.dueAt).toBe("2026-10-09T09:00:00.000Z");
  });

  it("suggests the next unique episode number", () => {
    expect(nextEpisodeNumber(createProductionDemoProject())).toBe(14);
  });

  it("excludes cancelled and out-of-scope tasks from progress and readyBufferCount while counting background", () => {
    const base = createProductionDemoProject();
    const targetEpisode = base.episodes.find((episode) => episode.episodeId === "episode-12")!;
    const episodeTasks = base.tasks
      .filter((task) => task.scope.kind === "episode" && task.scope.id === targetEpisode.episodeId);
    const nonTerminalCancelled = episodeTasks.map((task, index) => ({
      ...task,
      status: index === 0 ? ("cancelled" as const) : ("out-of-scope" as const),
    }));
    const withBackgroundMissing = {
      ...base,
      episodes: [
        {
          ...targetEpisode,
          state: "final-art-production" as const,
          storyLockApproved: true,
          thumbnailLockApproved: true,
          jointProofApproved: true,
          publicationPreflightPassed: true,
          visualRevisionRef: null,
        },
      ],
      tasks: [
        ...nonTerminalCancelled,
        { ...episodeTasks[0]!, id: "t-line", processKey: "line-art", status: "done" as const },
        { ...episodeTasks[0]!, id: "t-color", processKey: "color", status: "done" as const },
        { ...episodeTasks[0]!, id: "t-letter", processKey: "lettering", status: "done" as const },
        { ...episodeTasks[0]!, id: "t-pub", processKey: "publication", status: "done" as const },
        // 배경 공정이 빠졌으므로 8/9 = 89%여야 하며 버퍼 완료(100%)로 부풀리면 안 된다.
      ],
    };

    const withoutBackground = deriveProductionOperationsOverview(withBackgroundMissing, NOW);
    expect(withoutBackground.rows[0]?.progressPercent).toBe(89);
    expect(withoutBackground.readyBufferCount).toBe(0);

    // 배경 공정이 취소(cancelled)되어도 완료로 세지 않는다.
    const cancelledBackground = {
      ...withBackgroundMissing,
      tasks: [
        ...withBackgroundMissing.tasks,
        { ...episodeTasks[0]!, id: "t-bg", processKey: "background", status: "cancelled" as const },
      ],
    };
    const afterCancelledBg = deriveProductionOperationsOverview(cancelledBackground, NOW);
    expect(afterCancelledBg.rows[0]?.progressPercent).toBe(89);
    expect(afterCancelledBg.readyBufferCount).toBe(0);
  });

  it("generates collision-free 160-char task IDs when episodeId approaches the identity limit", () => {
    const base = createProductionDemoProject();
    const longIdA = `episode-${"a".repeat(150)}-1`;
    const longIdB = `episode-${"a".repeat(150)}-2`;
    const episodeA = { ...base.episodes[0]!, id: "ep-long-a", episodeId: longIdA };
    const episodeB = { ...base.episodes[0]!, id: "ep-long-b", episodeId: longIdB };

    const planA = buildEpisodePipelinePlan({
      aggregate: base,
      episode: episodeA,
      releaseAt: "2026-10-02T09:00:00.000Z",
      rebaselineExisting: false,
    });
    const planB = buildEpisodePipelinePlan({
      aggregate: base,
      episode: episodeB,
      releaseAt: "2026-10-09T09:00:00.000Z",
      rebaselineExisting: false,
    });

    const idsA = planA.tasks.map((task) => task.id);
    const idsB = planB.tasks.map((task) => task.id);
    expect(idsA.every((id) => id.length <= 160 && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u.test(id))).toBe(true);
    expect(new Set(idsA).size).toBe(WEBTOON_EPISODE_PIPELINE.length);
    expect(idsA.some((id) => idsB.includes(id))).toBe(false);
  });
});
