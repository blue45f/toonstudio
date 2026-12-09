import { describe, expect, it, vi } from "vitest";
import { AppApiError } from "@/platform/api-error";
import { createMotionProductionManager } from "./motion-production-manager";
import { initialMotionFields, buildMotionPayload, motionJobSchema, type MotionJob, type MotionOperation } from "./motion-production-contract";
import type { MotionProductionRepository } from "./motion-production-store";
import type { MotionTaskStatus } from "./motion-production-client";

const payload = () => buildMotionPayload("text-to-video", { ...initialMotionFields("text-to-video"), prompt: "서 있는 인물 앞으로 천천히 이동" });
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function fixture() {
  let current = true;
  let jobs: MotionJob[] = [];
  const original = new Blob([new Uint8Array(32)], { type: "video/mp4" });
  const repository: MotionProductionRepository = {
    list: vi.fn(async () => jobs.map((job) => structuredClone(job))),
    upsert: vi.fn(async (_scope: string, input: MotionJob) => {
      const job = motionJobSchema.parse(input);
      const index = jobs.findIndex((entry) => entry.id === job.id);
      jobs = index < 0 ? [...jobs, job] : jobs.map((entry) => entry.id === job.id ? job : entry);
    }),
    saveArtifact: vi.fn(async () => ({ hash: "sha256:" + "a".repeat(64), bytes: 32, mime: "video/mp4" as const, name: "motion-original.mp4" })),
    loadArtifact: vi.fn(async () => original),
  };
  const submit = vi.fn(async (_operation: MotionOperation, _payload: Record<string, unknown>, _key: string, _signal: AbortSignal) => ({ id: "123456789", kind: "video" as const }));
  const read = vi.fn(async (id: string): Promise<MotionTaskStatus> => ({ id, kind: "video", state: "succeeded" }));
  const download = vi.fn(async () => original);
  const probe = vi.fn(async () => ({ durationSec: 5, width: 1280, height: 720, mimeType: "video/mp4" as const }));
  const scope = JSON.stringify(["owner", crypto.randomUUID(), "a".repeat(64)]);
  const manager = createMotionProductionManager({ ownerId: "owner", scope, apiKey: "fixture-not-a-key", repository,
    isCurrent: () => current, currentOwner: () => "owner", submit, read, download, probe,
    lock: async (_name, run) => run() });
  const start = () => manager.start({ operation: "text-to-video", payload: payload(), costConfirmed: true });
  return { manager, repository, submit, read, download, probe, start, jobs: () => jobs, leave: () => { current = false; } };
}

describe("미디어 제작의 실제 접수와 원본 경계", () => {
  it("사전 원장 쓰기가 실패하면 유료 POST를 보내지 않는다", async () => {
    const f = fixture(); vi.mocked(f.repository.upsert).mockRejectedValueOnce(new Error("storage unavailable"));
    await f.manager.initialize(); await f.start();
    expect(f.submit).not.toHaveBeenCalled(); expect(f.jobs()).toHaveLength(0);
    expect(f.manager.getSnapshot().error).not.toBe("");
  });
  it("POST 전에 접수 불명 기록을 읽어 확인하고 키는 저장하지 않는다", async () => {
    const f = fixture();
    f.submit.mockImplementationOnce(async () => {
      expect(f.jobs()).toHaveLength(1); expect(f.jobs()[0]?.state).toBe("submission-unknown");
      return { id: "123456789", kind: "video" };
    });
    await f.manager.initialize(); await f.start();
    expect(f.jobs()[0]).toMatchObject({ state: "queued", providerId: "123456789" });
    expect(JSON.stringify(f.jobs())).not.toContain("fixture-not-a-key");
  });
  it("응답 유실 뒤 목록 재로드와 재클릭으로도 같은 요청을 자동 재접수하지 않는다", async () => {
    const f = fixture(); f.submit.mockRejectedValueOnce(new Error("connection reset after acceptance"));
    await f.manager.initialize(); await f.start(); await f.manager.initialize(); await f.start();
    expect(f.submit).toHaveBeenCalledTimes(1); expect(f.jobs()[0]?.state).toBe("submission-unknown");
  });
  it("확정 입력 거절은 불명 접수와 구별하고 새 비용 확인이 있는 요청만 받는다", async () => {
    const f = fixture(); f.submit.mockRejectedValueOnce(new AppApiError("입력 오류", { kind: "validation", status: 400 }));
    await f.manager.initialize(); await f.start();
    expect(f.jobs()[0]?.state).toBe("rejected");
    await f.manager.start({ operation: "text-to-video", payload: payload(), costConfirmed: false });
    expect(f.submit).toHaveBeenCalledTimes(1);
    await f.start(); expect(f.submit).toHaveBeenCalledTimes(2);
  });
  it("다른 계정으로 바뀐 뒤 늦은 접수 ID도 원래 원장에 보존한다", async () => {
    const f = fixture(); const response = deferred<{ id: string; kind: "video" }>();
    f.submit.mockReturnValueOnce(response.promise);
    await f.manager.initialize(); const running = f.start();
    await vi.waitFor(() => expect(f.submit).toHaveBeenCalledTimes(1));
    f.leave(); response.resolve({ id: "123456789", kind: "video" }); await running;
    expect(f.jobs()[0]).toMatchObject({ state: "queued", providerId: "123456789" });
  });
  it("공급자 완료는 원본 저장 완료와 구별한다", async () => {
    const f = fixture(); await f.manager.initialize(); await f.start();
    const id = f.jobs()[0]?.id; if (!id) throw new Error("missing fixture");
    await f.manager.refresh(id);
    expect(f.jobs()[0]?.state).toBe("ready"); expect(f.repository.saveArtifact).not.toHaveBeenCalled();
    await f.manager.collect(id);
    expect(f.probe).toHaveBeenCalledOnce(); expect(f.repository.saveArtifact).toHaveBeenCalledOnce();
    expect(f.jobs()[0]).toMatchObject({ state: "completed", artifact: { mime: "video/mp4" } });
  });
  it("해독되지 않는 결과를 저장 완료로 표시하지 않는다", async () => {
    const f = fixture(); f.probe.mockRejectedValueOnce(new Error("bad codec"));
    await f.manager.initialize(); await f.start();
    const id = f.jobs()[0]?.id; if (!id) throw new Error("missing fixture");
    await f.manager.refresh(id); await f.manager.collect(id);
    expect(f.jobs()[0]?.state).toBe("ready"); expect(f.repository.saveArtifact).not.toHaveBeenCalled();
  });
  it("수동 ID 복구는 조회만 수행하고 새 유료 작업을 만들지 않는다", async () => {
    const f = fixture(); f.submit.mockRejectedValueOnce(new Error("lost receipt"));
    await f.manager.initialize(); await f.start();
    const id = f.jobs()[0]?.id; if (!id) throw new Error("missing fixture");
    await f.manager.recover(id, "987654321");
    expect(f.submit).toHaveBeenCalledTimes(1);
    expect(f.jobs()[0]).toMatchObject({ state: "ready", providerId: "987654321", recovered: true });
  });
});
