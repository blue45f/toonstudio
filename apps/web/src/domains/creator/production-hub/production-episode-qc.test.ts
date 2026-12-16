import { describe, expect, it } from "vitest";

import type { ProductionProjectAggregate, RevisionRef } from "@toonstudio/contracts/production";

import { createProductionDemoProject } from "./production-demo";
import { buildEpisodePipelinePlan } from "./production-episode-operations";
import {
  deriveEpisodeQcChecklist,
  type EpisodeQcExtras,
  type EpisodeQcItemId,
} from "./production-episode-qc";

const NOW = new Date("2026-09-17T00:00:00.000Z");

const visualRef: RevisionRef = {
  id: "visual-episode-13-final",
  lineage: "visual",
  revision: 5,
  digest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  createdAt: "2026-09-16T00:00:00.000Z",
};
const integratedRef: RevisionRef = {
  id: "integrated-episode-13-final",
  lineage: "integrated",
  revision: 2,
  digest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  createdAt: "2026-09-16T01:00:00.000Z",
};

function itemStatus(
  aggregate: ProductionProjectAggregate,
  episodeId: string,
  itemId: EpisodeQcItemId,
  extras?: EpisodeQcExtras,
) {
  return deriveEpisodeQcChecklist(aggregate, episodeId, NOW, extras)?.items.find((item) => item.id === itemId)?.status;
}

/** 데모 13화를 공정 작업까지 전부 끝난 상태로 만든다. 검수 정책은 13화에 없어 게이트는 skipped가 된다. */
function readyAggregate(): ProductionProjectAggregate {
  const base = createProductionDemoProject();
  const episode = base.episodes.find((entry) => entry.episodeId === "episode-13");
  if (!episode) throw new Error("데모 13화가 없습니다.");
  const plan = buildEpisodePipelinePlan({
    aggregate: base,
    episode,
    releaseAt: "2026-10-02T09:00:00.000Z",
    rebaselineExisting: true,
  });
  const approvedTasks = plan.tasks.map((task) => ({ ...task, status: "approved" as const }));
  const episodes = base.episodes.map((entry) => entry.episodeId === "episode-13"
    ? {
        ...entry,
        state: "publish-ready" as const,
        storyLockApproved: true,
        thumbnailLockApproved: true,
        jointProofApproved: true,
        creditPreflightPassed: true,
        publicationPreflightPassed: true,
        openBlockerCount: 0,
        visualRevisionRef: visualRef,
        integratedRevisionRef: integratedRef,
        plannedReleaseAt: "2026-10-02T09:00:00.000Z",
      }
    : entry);
  return { ...base, episodes, tasks: [...base.tasks.filter((task) => !(task.scope.kind === "episode" && task.scope.id === "episode-13")), ...approvedTasks] };
}

describe("episode QC checklist", () => {
  it("없는 회차는 null을 돌려준다", () => {
    expect(deriveEpisodeQcChecklist(createProductionDemoProject(), "episode-999", NOW)).toBeNull();
  });

  it("데모 12화는 막힌 질문 때문에 게시 준비가 아니다", () => {
    const checklist = deriveEpisodeQcChecklist(createProductionDemoProject(), "episode-12", NOW);
    expect(checklist?.ready).toBe(false);
    expect(checklist?.blockedCount).toBeGreaterThan(0);
    expect(itemStatus(createProductionDemoProject(), "episode-12", "blockers")).toBe("blocked");
  });

  it("데모 13화는 게시 마감 미설정이 막힌 항목에 들어간다", () => {
    const aggregate = createProductionDemoProject();
    expect(itemStatus(aggregate, "episode-13", "release-schedule")).toBe("blocked");
    expect(deriveEpisodeQcChecklist(aggregate, "episode-13", NOW)?.releaseAt).toBeNull();
  });

  it("검수 정책이 없는 회차는 게이트 항목이 skipped이고 나머지로 판정한다", () => {
    const aggregate = readyAggregate();
    expect(itemStatus(aggregate, "episode-13", "review-gate")).toBe("skipped");
    const checklist = deriveEpisodeQcChecklist(aggregate, "episode-13", NOW);
    expect(checklist?.blockedCount).toBe(0);
    expect(checklist?.ready).toBe(true);
    expect(checklist?.passedCount).toBe(checklist?.applicableCount);
  });

  it("공정 작업이 하나라도 승인 전이면 전 공정 완료가 막힌다", () => {
    const ready = readyAggregate();
    const tasks = ready.tasks.map((task) => task.processKey === "color" && task.scope.kind === "episode" && task.scope.id === "episode-13"
      ? { ...task, status: "in-progress" as const }
      : task);
    const aggregate = { ...ready, tasks };
    expect(itemStatus(aggregate, "episode-13", "processes")).toBe("blocked");
    expect(deriveEpisodeQcChecklist(aggregate, "episode-13", NOW)?.ready).toBe(false);
  });

  it("검수 정책이 있는데 필수 레인이 미승인이면 게이트가 게시를 막는다", () => {
    const base = createProductionDemoProject();
    const episodes = base.episodes.map((entry) => entry.episodeId === "episode-12"
      ? {
          ...entry,
          storyLockApproved: true,
          thumbnailLockApproved: true,
          jointProofApproved: true,
          creditPreflightPassed: true,
          publicationPreflightPassed: true,
          openBlockerCount: 0,
          visualRevisionRef: visualRef,
          integratedRevisionRef: integratedRef,
        }
      : entry);
    const tasks = base.tasks.map((task) => task.scope.kind === "episode" && task.scope.id === "episode-12"
      ? { ...task, status: "approved" as const }
      : task);
    const aggregate = { ...base, episodes, tasks };
    // 데모 12화 정책은 필수 레인 3개인데 결정은 narrative 조건부 승인 1건뿐이다.
    expect(itemStatus(aggregate, "episode-12", "review-gate")).toBe("blocked");
  });

  it("이미 게시된 회차는 ready로 판정한다", () => {
    const base = createProductionDemoProject();
    const episodes = base.episodes.map((entry) => entry.episodeId === "episode-13"
      ? { ...entry, state: "published" as const }
      : entry);
    const checklist = deriveEpisodeQcChecklist({ ...base, episodes }, "episode-13", NOW);
    expect(checklist?.published).toBe(true);
    expect(checklist?.ready).toBe(true);
  });

  it("단계 합의 게이트 요약이 없으면 게이트 항목은 skipped이고 기존 판정이 유지된다", () => {
    const aggregate = readyAggregate();
    expect(itemStatus(aggregate, "episode-13", "stage-consensus-gate")).toBe("skipped");
    expect(itemStatus(aggregate, "episode-13", "stage-consensus-gate", { stageGate: null })).toBe("skipped");
    const checklist = deriveEpisodeQcChecklist(aggregate, "episode-13", NOW);
    expect(checklist?.ready).toBe(true);
    expect(checklist?.blockedCount).toBe(0);
  });

  it("걸린 게이트가 전부 합의됐으면 게이트 항목이 통과하고 게시는 그대로 가능하다", () => {
    const aggregate = readyAggregate();
    const extras: EpisodeQcExtras = { stageGate: { publishBlockedBy: [] } };
    expect(itemStatus(aggregate, "episode-13", "stage-consensus-gate", extras)).toBe("pass");
    expect(deriveEpisodeQcChecklist(aggregate, "episode-13", NOW, extras)?.ready).toBe(true);
  });

  it("합의가 안 끝난 게이트가 있으면 나머지 QC가 다 통과해도 게시를 막는다", () => {
    const aggregate = readyAggregate();
    const extras: EpisodeQcExtras = { stageGate: { publishBlockedBy: ["plan", "art"] } };
    const checklist = deriveEpisodeQcChecklist(aggregate, "episode-13", NOW, extras);
    expect(checklist?.items.find((item) => item.id === "stage-consensus-gate")?.status).toBe("blocked");
    // 막힌 단계는 게이트 이름으로 detail에 남는다(기획 합의·스케치 합의).
    const detail = checklist?.items.find((item) => item.id === "stage-consensus-gate")?.detail.ko ?? "";
    expect(detail).toContain("기획 합의");
    expect(detail).toContain("스케치 합의");
    // 게이트 항목 하나만 막힌 것으로 센다(단계 수만큼 중복으로 세지 않는다).
    expect(checklist?.blockedCount).toBe(1);
    expect(checklist?.ready).toBe(false);
    expect(checklist?.items.find((item) => item.id === "stage-consensus-gate")?.target)
      .toEqual({ kind: "episode-room" });
  });

  it("이미 게시된 회차는 게이트가 막혀 있어도 ready 판정을 유지한다", () => {
    const base = createProductionDemoProject();
    const episodes = base.episodes.map((entry) => entry.episodeId === "episode-13"
      ? { ...entry, state: "published" as const }
      : entry);
    const checklist = deriveEpisodeQcChecklist(
      { ...base, episodes },
      "episode-13",
      NOW,
      { stageGate: { publishBlockedBy: ["plan"] } },
    );
    expect(checklist?.published).toBe(true);
    expect(checklist?.ready).toBe(true);
  });

  it("막힌 항목에는 풀러 갈 화면이 붙는다", () => {
    const checklist = deriveEpisodeQcChecklist(createProductionDemoProject(), "episode-13", NOW);
    const blocked = checklist?.items.filter((item) => item.status === "blocked") ?? [];
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked.every((item) => item.target !== null)).toBe(true);
    expect(checklist?.items.find((item) => item.id === "release-schedule")?.target).toEqual({
      kind: "surface",
      surface: "schedule",
    });
  });
});
