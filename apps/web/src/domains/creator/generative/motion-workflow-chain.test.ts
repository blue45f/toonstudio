import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { motionScope, type MotionOperation } from "./motion-production-contract";
import { createMotionProductionManager } from "./motion-production-manager";
import { createMotionProductionRepository } from "./motion-production-store";
import type { MotionWorkflowDocument } from "./motion-workflow";
import { createMotionWorkflow } from "./motion-workflow-editor";
import { reviewMotionChain, runMotionChain, type MotionChainReview } from "./motion-workflow-chain";
import type { MotionWorkflowJobReference } from "./motion-workflow-execution";

vi.mock("@/platform/api-error", () => ({ AppApiError: class extends Error {} }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => "owner" }));
vi.mock("./motion-production-client", () => ({ validateMotionArtifact: vi.fn(), submitMotionRequest: vi.fn(), readMotionTask: vi.fn(), downloadMotionArtifact: vi.fn() }));
vi.mock("./generated-video-media", () => ({ probeGeneratedVideo: vi.fn() }));

function graphFor(operations = ["extend", "upscale"]): MotionWorkflowDocument {
  const graph = createMotionWorkflow();
  graph.edges = graph.edges.filter((item) => item.to !== "output");
  let previous = "motion";
  for (const [index, operation] of operations.entries()) {
    const id = "edit-" + index;
    graph.nodes.push({ id, kind: "edit", label: id, media: "video", operation });
    graph.edges.push({ id: "link-" + index, from: previous, to: id, input: "source" });
    if (["extend", "restyle", "sound-effect"].includes(operation)) graph.edges.push({ id: "prompt-" + index, from: "scene", to: id, input: "prompt" });
    previous = id;
  }
  graph.edges.push({ id: "export", from: previous, to: "output", input: "source" });
  return graph;
}

async function fixture(graph = graphFor()) {
  const scope = motionScope("owner", "project", "fixture-not-a-key");
  const records = new Map<string, string>();
  const metadata: StudioAsyncKeyValueStore = {
    get: async (key) => records.get(key) ?? null,
    set: async (key, value) => { records.set(key, value); },
    delete: async (key) => { records.delete(key); },
  };
  const video = new Uint8Array(32);
  const original = new Blob([video], { type: "video/mp4" });
  const repository = {
    ...createMotionProductionRepository({ acquireMetadata: async () => metadata }),
    saveArtifact: vi.fn(async () => ({ hash: "sha256:" + sha256HexPortable(video), bytes: video.byteLength, mime: "video/mp4" as const, name: "clip.mp4" })),
    loadArtifact: vi.fn(async () => original),
  };
  let connection = true;
  let next = 100;
  const events: string[] = [];
  const submit = vi.fn(async (operation: MotionOperation, _payload: Record<string, unknown>) => {
    events.push("submit:" + operation);
    return { id: String(++next), kind: "video" as const };
  });
  const check = vi.fn(async (id: string): Promise<{ id: string; kind: "video"; state: "succeeded" | "running" }> => ({ id, kind: "video", state: "succeeded" }));
  const connect = async () => {
    const manager = createMotionProductionManager({
      ownerId: "owner", scope, apiKey: "fixture-not-a-key", repository, submit, read: check, currentOwner: () => "owner",
      download: async () => original, probe: async () => ({ durationSec: 5, width: 1280, height: 720, mimeType: "video/mp4" }),
      isCurrent: () => connection, lock: async (_scope, run) => run(),
    });
    await manager.initialize();
    return manager;
  };
  const boundary = {
    scope, graph, target: "output", current: () => connection, stored: vi.fn(async (): Promise<MotionWorkflowDocument | null> => graph),
    readState: async () => ({ scope, jobs: await repository.list(scope), references: await repository.listWorkflowReferences(scope) }),
    bind: vi.fn(async (ref: MotionWorkflowJobReference) => {
      await repository.bindWorkflowReference(scope, ref);
      events.push("bound:" + ref.nodeId);
    }),
    manager: await connect(),
  };
  const review = () => reviewMotionChain(boundary, new AbortController().signal);
  const approval = (preview: MotionChainReview, controller = new AbortController()) => ({
    review: preview, approvedNodeIds: preview.newIds, maxSubmissions: preview.newIds.length,
    signal: controller.signal, progress: vi.fn(),
  });
  return { boundary, approval, review, connect, events, submit, check, repository, records, leave: () => { connection = false; } };
}

describe("저장한 영상 경로의 단계별 승인과 연속 실행", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); });
  afterEach(() => { vi.useRealTimers(); });

  it("검토로는 요청하지 않고 개별 승인과 일치하는 한도에서만 접수한다", async () => {
    const f = await fixture();
    const approved = f.approval(await f.review());
    expect(f.submit).not.toHaveBeenCalled();
    await expect(runMotionChain(f.boundary, { ...approved, approvedNodeIds: ["motion"] })).rejects.toThrow("비용");
    await expect(runMotionChain(f.boundary, { ...approved, maxSubmissions: 1 })).rejects.toThrow("건수");
    await expect(runMotionChain(f.boundary, { ...approved, maxSubmissions: 100 })).rejects.toThrow("건수");
    expect(f.records.size).toBe(0);
  });

  it("영상에서 화풍과 효과음으로 넘어갈 때 방금 검증한 결과만 차례로 사용한다", async () => {
    const graph = graphFor(["restyle", "sound-effect"]);
    const f = await fixture(graph);
    const approval = f.approval(await f.review());
    const done = expect(runMotionChain(f.boundary, approval)).resolves.toBe(3);
    await vi.advanceTimersByTimeAsync(30_000);
    await done;
    const scene = graph.nodes.find((node) => node.kind === "prompt")?.text;
    expect(f.submit.mock.calls.map(([operation]) => operation)).toEqual(["text-to-video", "restyle", "sound-effect"]);
    expect(f.submit.mock.calls[1]?.[1]).toMatchObject({ source_video_id: 101, restyle_prompt: scene });
    expect(f.submit.mock.calls[2]?.[1]).toMatchObject({ source_video_id: 102, sound_effect_content: scene, original_sound_switch: true });
  });

  it("뒤 단계 효과음 설명이 너무 길면 첫 생성도 접수하지 않는다", async () => {
    const graph = graphFor(["sound-effect"]);
    const scene = graph.nodes.find((node) => node.kind === "prompt");
    if (!scene) throw new Error("장면 입력이 없어요.");
    scene.text = "가".repeat(2049);
    const f = await fixture(graph);
    await expect(f.review()).rejects.toThrow("2,048");
    expect(f.submit).not.toHaveBeenCalled();
  });

  it("4단계를 차례로 보관하고 다시 열면 기존 결과를 재사용한다", async () => {
    const f = await fixture(graphFor(["extend", "expand", "upscale"]));
    const approval = f.approval(await f.review());
    const done = expect(runMotionChain(f.boundary, approval)).resolves.toBe(4);
    await vi.advanceTimersByTimeAsync(30_000);
    await done;
    expect(f.events).toEqual(["bound:motion", "submit:text-to-video", "bound:edit-0", "submit:extend",
      "bound:edit-1", "submit:expand", "bound:edit-2", "submit:upscale"]);
    expect(f.submit.mock.calls.slice(1).map(([, payload]) => payload.source_video_id)).toEqual([101, 102, 103]);
    expect((await f.boundary.readState()).jobs.map((job) => job.state)).toEqual(Array(4).fill("completed"));
    await expect(runMotionChain(f.boundary, approval)).rejects.toThrow("바뀌었어요");
    f.boundary.manager = await f.connect();
    const review = await f.review();
    expect(review.newIds).toEqual([]);
    await expect(runMotionChain(f.boundary, f.approval(review))).resolves.toBe(0);
    expect(f.submit).toHaveBeenCalledTimes(4);
    expect(JSON.stringify([...f.records])).not.toContain("fixture-not-a-key");
  });

  it("중지를 반복해도 첫 작업을 보존하고 나머지만 재승인한다", async () => {
    const f = await fixture(); const controller = new AbortController();
    const task = expect(runMotionChain(f.boundary, f.approval(await f.review(), controller))).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort(); controller.abort();
    await task;
    expect(f.submit).toHaveBeenCalledOnce();
    f.boundary.manager = await f.connect();
    const resumed = await f.review();
    expect(resumed.newIds).toEqual(["edit-0", "edit-1"]);
    const done = expect(runMotionChain(f.boundary, f.approval(resumed))).resolves.toBe(2);
    await vi.advanceTimersByTimeAsync(25_000); await done;
    expect(f.submit).toHaveBeenCalledTimes(3);
    expect(f.check.mock.calls[0]?.[0]).toBe("101");
  });

  it("이미 전송한 작업은 중지해도 접수 ID를 보존하고 다음 요청은 보내지 않는다", async () => {
    const f = await fixture();
    const controller = new AbortController();
    f.submit.mockImplementationOnce(async () => {
      controller.abort();
      return { id: "431", kind: "video" };
    });
    const approval = f.approval(await f.review(), controller);
    await expect(runMotionChain(f.boundary, approval)).rejects.toMatchObject({ name: "AbortError" });
    expect((await f.boundary.readState()).jobs[0]).toMatchObject({ state: "queued", providerId: "431" });
    expect(f.submit).toHaveBeenCalledOnce();
    expect(f.check).not.toHaveBeenCalled();
  });

  it("일시적인 조회 오류는 같은 접수 ID로 다시 확인하고 새 오류가 나면 다음 과금을 막는다", async () => {
    const f = await fixture();
    f.check.mockResolvedValueOnce({ id: "101", kind: "video", state: "succeeded" })
      .mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    for (const attempts of [1, 2]) {
      const run = expect(runMotionChain(f.boundary, f.approval(await f.review()))).rejects.toThrow("접수");
      await vi.advanceTimersByTimeAsync(20_000);
      await run;
      expect(f.submit).toHaveBeenCalledTimes(2);
      expect(f.check).toHaveBeenCalledTimes(1 + attempts);
      expect(f.boundary.manager.getSnapshot().error).toBeTruthy();
      expect((await f.review()).newIds).toEqual(["edit-1"]);
    }
    const resumed = expect(runMotionChain(f.boundary, f.approval(await f.review()))).resolves.toBe(1);
    await vi.advanceTimersByTimeAsync(20_000);
    await resumed;
    expect(f.check.mock.calls.map(([id]) => id)).toEqual(["101", "102", "102", "102", "103"]);
    expect(f.submit.mock.calls.map(([operation]) => operation)).toEqual(["text-to-video", "extend", "upscale"]);
    expect((await f.review()).newIds).toEqual([]);
  });

  it("원본 보관을 다시 시도할 때 이전 오류는 무시하고 이번 보관 실패는 즉시 중단한다", async () => {
    const f = await fixture(graphFor(["upscale"]));
    f.repository.saveArtifact.mockRejectedValueOnce(new Error("full")).mockRejectedValueOnce(new Error("full"));
    for (const attempts of [1, 2]) {
      const run = expect(runMotionChain(f.boundary, f.approval(await f.review()))).rejects.toThrow("접수");
      await vi.advanceTimersByTimeAsync(10_000);
      await run;
      expect(f.repository.saveArtifact).toHaveBeenCalledTimes(attempts);
      expect(f.submit).toHaveBeenCalledOnce();
      expect((await f.boundary.readState()).jobs[0]).toMatchObject({ state: "ready", providerId: "101" });
    }
    const resumed = expect(runMotionChain(f.boundary, f.approval(await f.review()))).resolves.toBe(1);
    await vi.advanceTimersByTimeAsync(10_000);
    await resumed;
    expect(f.check.mock.calls.map(([id]) => id)).toEqual(["101", "102"]);
    expect(f.submit).toHaveBeenCalledTimes(2);
    expect((await f.review()).newIds).toEqual([]);
  });

  it("상태 조회 한도에 도달하면 접수 ID를 남기고 다음 단계 전에 멈춘다", async () => {
    const f = await fixture();
    f.check.mockImplementation(async (id) => ({ id, kind: "video", state: "running" }));
    const stopped = expect(runMotionChain(f.boundary, f.approval(await f.review()))).rejects.toThrow("접수");
    await vi.advanceTimersByTimeAsync(610_000);
    await stopped;
    expect(f.check).toHaveBeenCalledTimes(120);
    expect(f.submit).toHaveBeenCalledOnce();
    expect((await f.review()).newIds).toEqual(["edit-0", "edit-1"]);
  });

  it("응답 유실 후 재개해도 기존 생성 요청을 다시 전송하지 않는다", async () => {
    const f = await fixture();
    f.submit.mockRejectedValueOnce(new Error("connection lost"));
    await expect(runMotionChain(f.boundary, f.approval(await f.review()))).rejects.toThrow("접수");
    f.boundary.manager = await f.connect();
    await expect(f.review()).rejects.toThrow("접수");
    expect((await f.boundary.readState()).jobs[0]?.state).toBe("submission-unknown");
    expect(f.submit).toHaveBeenCalledOnce();
  });

  it.each(["stop", "revision", "logout"])("참조 결합 경계에서 %s이면 접수하지 않는다", async (why) => {
    const f = await fixture(); const controller = new AbortController();
    const bind = f.boundary.bind.getMockImplementation();
    f.boundary.bind.mockImplementationOnce(async (ref) => {
      await bind?.(ref);
      if (why === "stop") controller.abort();
      if (why === "revision") f.boundary.stored.mockResolvedValue(null);
      if (why === "logout") f.leave();
    });
    await expect(runMotionChain(f.boundary, f.approval(await f.review(), controller))).rejects.toThrow();
    expect(f.submit).not.toHaveBeenCalled();
    expect((await f.boundary.readState()).jobs[0]?.state).toBe("rejected");
  });

  it("원본 바이트가 바뀌면 다음 편집을 실행하지 않는다", async () => {
    const f = await fixture();
    f.repository.loadArtifact.mockResolvedValueOnce(new Blob(["other"]));
    const stopped = expect(runMotionChain(f.boundary, f.approval(await f.review()))).rejects.toThrow("해시");
    await vi.advanceTimersByTimeAsync(7000); await stopped;
    expect(f.submit).toHaveBeenCalledOnce();
  });

  it.each([["upscale", "upscale", "extend", "expand"], ["modify"], ["lip-sync"]])("한도나 지원을 벗어난 경로는 첫 비용 전 거절한다 (%s)", async (...steps) => {
    const f = await fixture(graphFor(steps));
    await expect(f.review()).rejects.toThrow();
    expect(f.submit).not.toHaveBeenCalled();
  });
});
