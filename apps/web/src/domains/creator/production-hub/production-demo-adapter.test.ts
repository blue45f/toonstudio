import { describe, expect, it, afterEach, vi } from "vitest";

import { verifyPlanningSnapshot, verifyScopePackageIntegrity } from "@toonstudio/contracts/production";

import { createProductionDemoProject, PRODUCTION_DEMO_ANCHOR_AT } from "./production-demo";
import { buildEpisodePipelinePlan } from "./production-episode-operations";
import {
  openProductionDemoSession,
  productionDemoAdapter,
  productionDemoDayOffset,
  rebaseProductionDemoTimeline,
  resetProductionDemoSession,
} from "./production-demo-adapter";

const DAY_MS = 86_400_000;

afterEach(() => resetProductionDemoSession());

describe("production demo timeline", () => {
  it("counts whole calendar days from the sample anchor to today", () => {
    expect(productionDemoDayOffset(new Date(PRODUCTION_DEMO_ANCHOR_AT))).toBe(0);
    expect(productionDemoDayOffset(new Date("2026-09-30T02:00:00.000Z"))).toBe(15);
    expect(productionDemoDayOffset(new Date("2026-09-10T23:59:00.000Z"))).toBe(-5);
  });

  it("moves every timestamp by the same days so the designed story stays intact", () => {
    const original = createProductionDemoProject();
    const rebased = rebaseProductionDemoTimeline(original, new Date("2026-09-30T02:00:00.000Z"));
    const shift = 15 * DAY_MS;
    const task = original.tasks.find((entry) => entry.id === "task-episode-12-thumbnail");
    const moved = rebased.tasks.find((entry) => entry.id === "task-episode-12-thumbnail");
    expect(task?.dueAt).toBeTruthy();
    expect(Date.parse(moved?.dueAt ?? "") - Date.parse(task?.dueAt ?? "")).toBe(shift);
    expect(Date.parse(rebased.updatedAt) - Date.parse(original.updatedAt)).toBe(shift);
    // id·제목 같은 문자열은 그대로다.
    expect(rebased.tasks.map((entry) => entry.id)).toEqual(original.tasks.map((entry) => entry.id));
    expect(rebased.title).toBe(original.title);
  });

  it("re-issues dated immutable records so their checksums stay valid", () => {
    const rebased = rebaseProductionDemoTimeline(createProductionDemoProject(), new Date("2026-10-20T00:00:00.000Z"));
    expect(rebased.scopePackages.length).toBeGreaterThan(0);
    expect(rebased.scopePackages.every(verifyScopePackageIntegrity)).toBe(true);
    expect(rebased.planningSnapshots.every(verifyPlanningSnapshot)).toBe(true);
  });

  it("returns the same aggregate when today is the anchor day", () => {
    const original = createProductionDemoProject();
    expect(rebaseProductionDemoTimeline(original, new Date(PRODUCTION_DEMO_ANCHOR_AT))).toBe(original);
  });
});

describe("production demo session", () => {
  it("UTC 자정에 샘플을 열어도 PD가 참여하는 13화 표준 공정을 저장한다", ({ onTestFinished }) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-09-30T00:00:00.000Z") });
    onTestFinished(() => { vi.useRealTimers(); });
    const aggregate = openProductionDemoSession();
    const episode = aggregate.episodes.find((entry) => entry.episodeId === "episode-13");
    if (!episode) throw new Error("샘플 13화가 없습니다.");
    const plan = buildEpisodePipelinePlan({
      aggregate, episode, releaseAt: "2026-10-17T09:00:00.000Z", rebaselineExisting: true,
    });
    const saved = productionDemoAdapter.reduce(aggregate, {
      type: "upsert-episode-operations", episodeId: episode.episodeId, tasks: plan.tasks,
    });
    expect(saved.tasks).toHaveLength(aggregate.tasks.length + 8);
    expect(openProductionDemoSession()).toBe(saved);
  });

  it("서버 검증이 없는 작업물 제출은 샘플 원고와 제출 이력을 바꾸지 않는다", () => {
    const original = productionDemoAdapter.create();
    const before = JSON.stringify(original);
    expect(() => productionDemoAdapter.reduce(original, {
      type: "submit-task-output", taskId: "task-episode-12-thumbnail", submissionId: "unverified-submission",
      submittedByAssignmentId: "sample-assignment", documentRole: "lineart",
      source: { subject: { schemaVersion: 1, workId: "sample-work", projectId: "sample-graph",
        artifactId: "sample-artifact", reviewId: "sample-review", revisionId: "sample-revision", rootGraphHash: "a".repeat(64) } },
      selection: { mode: "document" }, inputs: { mode: "current" },
      target: { kind: "existing", deliverableId: "sample-deliverable" },
    })).toThrow("서버의 저장 원고 검증이 필요해요");
    expect(productionDemoAdapter.create()).toBe(original);
    expect(JSON.stringify(original)).toBe(before);
  });

  it("keeps sample changes across pages until it is reset", () => {
    const first = productionDemoAdapter.create();
    expect(productionDemoAdapter.create()).toBe(first);
    const thread = first.clarifications.find((entry) => entry.blocking && entry.status === "open");
    expect(thread).toBeTruthy();
    if (!thread) return;
    const next = productionDemoAdapter.reduce(first, {
      type: "upsert-clarification",
      clarification: { ...thread, status: "decision-recorded", answer: "예시 답변", updatedAt: first.updatedAt },
    });
    expect(openProductionDemoSession()).toBe(next);
    resetProductionDemoSession();
    const fresh = openProductionDemoSession();
    expect(fresh).not.toBe(next);
    expect(fresh.clarifications.find((entry) => entry.id === thread.id)?.status).toBe("open");
  });
});
