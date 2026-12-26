import { afterEach, describe, expect, it, vi } from "vitest";

import { InMemoryStudio3dGenerationJobStore } from "./studio-3d-generation-job-ledger";
import { PostgresStudio3dGenerationStore, type Studio3dGenerationStoredArtifact } from "./studio-3d-generation-postgres-store";
import {
  InMemoryStudio3dGenerationProviderIdentityStore,
  PostgresStudio3dGenerationProviderIdentityStore,
} from "./studio-3d-generation-provider-identity-store";
import { Studio3dGenerationService } from "./studio-3d-generation.service";

const publicModel = "https://cdn.example.com/received.glb";
const user = "creator";
const key = "varco:local-example";
const input = {
  mode: "image-to-3d" as const, transport: "byok" as const,
  options: { provider: "varco-3d", surface: "studio" },
  images: [{ filename: "front.png", mimeType: "image/png", dataBase64: "iVBORw0KGgo=" }],
};

function glb() {
  const bytes = new Uint8Array(28);
  const header = new DataView(bytes.buffer);
  [0x46546c67, 2, 28, 8, 0x4e4f534a].forEach((value, i) => header.setUint32(i * 4, value, true));
  bytes.set(new TextEncoder().encode('{"a":1} '), 20);
  return bytes;
}

function fixture() {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("DATABASE_URL", "postgresql://127.0.0.1:9/studio_jobs");
  vi.stubEnv("STUDIO_3D_JOB_SECRET", "model-export-test-fixture");
  vi.stubEnv("STUDIO_3D_DAILY_CREDIT_BUDGET", "1");

  // 서로 다른 서비스의 저장소 호출만 같은 메모리 원장에 연결한다.
  const jobs = new InMemoryStudio3dGenerationJobStore();
  const identities = new InMemoryStudio3dGenerationProviderIdentityStore();
  const files = new Map<string, Studio3dGenerationStoredArtifact>();
  const store = PostgresStudio3dGenerationStore.prototype;
  const identity = PostgresStudio3dGenerationProviderIdentityStore.prototype;
  vi.spyOn(store, "withUserLock").mockImplementation(jobs.withUserLock.bind(jobs));
  vi.spyOn(store, "getById").mockImplementation(jobs.getById.bind(jobs));
  vi.spyOn(store, "getByIdempotencyHash").mockImplementation(jobs.getByIdempotencyHash.bind(jobs));
  vi.spyOn(store, "listByUser").mockImplementation(jobs.listByUser.bind(jobs));
  const write = vi.spyOn(store, "put").mockImplementation(jobs.put.bind(jobs));
  vi.spyOn(identity, "put").mockImplementation(identities.put.bind(identities));
  vi.spyOn(identity, "get").mockImplementation(identities.get.bind(identities));
  vi.spyOn(identity, "delete").mockImplementation(identities.delete.bind(identities));
  const save = vi.spyOn(store, "putArtifact").mockImplementation(async (file) => {
    files.set(file.revision.id, file);
  });
  vi.spyOn(store, "getArtifact").mockImplementation(async (id) => files.get(id));

  const submit = vi.fn(async () => Response.json({ id: "local", status: "PENDING" }));
  const poll = vi.fn(async () => Response.json({ id: "local", status: "COMPLETED" }));
  const download = vi.fn(async () => new Response(glb()));
  const cdn = vi.fn(async () => new Response(glb()));
  function service() {
    const instance = new Studio3dGenerationService();
    instance.setVarco3dFetchForTesting(async (url) => {
      if (String(url) === publicModel) return cdn();
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/uploads")) return Response.json({ url: "/api/objects/0123456789abcdef0123456789abcdef.png" });
      if (path.endsWith("/generate-textured-mesh")) return submit();
      if (path.endsWith("/tasks/local")) return poll();
      if (path.endsWith("/tasks/local/model")) return download();
      throw new Error("예상하지 않은 외부 호출입니다.");
    });
    return instance;
  }
  return { service, jobs, identities, files, save, write, submit, poll, download, cdn };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("VARCO Studio 작업별 모델 내보내기", () => {
  it("같은 세대에 완료를 확인하거나 다운로드 중 다시 조회해도 한 번만 내보낸다", async () => {
    const { service, download, poll, save } = fixture();
    const first = service();
    const second = service();
    const job = await first.create(user, "overlap", input, key);
    let finish: (response: Response) => void = () => { throw new Error("다운로드가 시작되지 않았습니다."); };
    download.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }));
    const advancing = [first, second].map((client) => client.advance(user, job.id, key));
    const current = await Promise.race(advancing);
    expect(current.state).toBe("downloading");
    await expect(second.advance(user, job.id, key)).resolves.toEqual(current);
    await expect(first.advance(user, job.id, key)).resolves.toEqual(current);
    await expect(second.advance("other", job.id, key)).rejects.toThrow("does not belong");
    await expect(second.cancel(user, job.id, key)).rejects.toMatchObject({ status: 409 });
    finish(new Response(glb()));
    const results = await Promise.all(advancing);
    expect(results.map(({ state }) => state).sort()).toEqual(["downloading", "ready"]);
    expect((await second.advance(user, job.id, key)).state).toBe("ready");
    expect(poll).toHaveBeenCalledTimes(2);
    expect(download).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("파일 저장에 실패하면 같은 바이트로 재시도하고 새로 내보내지 않는다", async () => {
    const { service, download, poll, save } = fixture();
    const client = service();
    const job = await client.create(user, "retry", input, key);
    save.mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(client.advance(user, job.id, key)).rejects.toMatchObject({ status: 503 });
    expect((await service().advance(user, job.id, key)).state).toBe("downloading");
    const ready = await client.advance(user, job.id, key);
    expect(ready.state).toBe("ready");
    expect((await client.artifact(user, ready.artifactRevision!.id)).bytes).toEqual(glb());
    expect(save).toHaveBeenCalledTimes(2);
    expect(download).toHaveBeenCalledTimes(1);
    expect(poll).toHaveBeenCalledTimes(1);
  });

  it("모델 저장 후 원장 확정이 끊기면 다른 서비스에서 원본과 소유권을 검증하고 복구한다", async () => {
    const { service, jobs, files, download, save, write } = fixture();
    const client = service();
    const job = await client.create(user, "receipt", input, key);
    const put = jobs.put.bind(jobs);
    write.mockImplementation(async (record) => {
      if (record.state === "ready") throw new Error("commit interrupted");
      return put(record);
    });
    await expect(client.advance(user, job.id, key)).rejects.toThrow("commit interrupted");
    const [receipt] = [...files.values()];
    const next = service();
    await expect(next.artifact(user, receipt.revision.id)).rejects.toThrow("ownership mismatch");
    write.mockImplementation(put);
    files.set(receipt.revision.id, { ...receipt, revision: { ...receipt.revision, sourceJobId: "other" } });
    await expect(next.advance(user, job.id, key)).rejects.toMatchObject({ status: 503 });
    files.set(receipt.revision.id, receipt);
    expect((await next.advance(user, job.id, key)).artifactRevision).toEqual(receipt.revision);
    expect(save).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it("응답이 끊겨도 자동으로 다시 내보내지 않고 작업 번호를 보존한다", async () => {
    const { service, download, save } = fixture();
    const client = service();
    const job = await client.create(user, "error", input, key);
    download.mockRejectedValueOnce(new Error("network disconnected"));
    await expect(client.advance(user, job.id, key)).rejects.toMatchObject({ code: "provider-unavailable" });
    const terminal = await service().advance(user, job.id, key);
    expect(terminal).toMatchObject({ state: "failed", providerTaskId: "local" });
    expect(terminal.terminalReason).toContain("중복 차감");
    expect(download).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it("완료 확인 도중 취소된 작업은 원장 선점과 내보내기를 거절한다", async () => {
    const { service, poll, jobs, download } = fixture();
    const client = service();
    const job = await client.create(user, "cancel", input, key);
    poll.mockImplementationOnce(async () => {
      await jobs.put({ ...job, generation: job.generation + 1, state: "cancelled" });
      return Response.json({ id: "local", status: "COMPLETED" });
    });
    expect((await client.advance(user, job.id, key)).state).toBe("cancelled");
    expect(download).not.toHaveBeenCalled();
  });

  it("원장 선점 중 중단된 요청은 생성 상태를 복원해 다음 확인 때 한 번만 내보낸다", async () => {
    const { service, jobs, download, write } = fixture();
    const client = service();
    const job = await client.create(user, "before-export", input, key);
    const controller = new AbortController();
    write.mockImplementation(async (record) => {
      await jobs.put(record);
      if (record.state === "downloading") controller.abort();
    });
    const stopped = await client.advance(user, job.id, key, controller.signal);
    expect(stopped.state).toBe("generating-geometry");
    expect(download).not.toHaveBeenCalled();
    expect((await service().advance(user, job.id, key)).state).toBe("ready");
    expect(download).toHaveBeenCalledTimes(1);
  });

  it.each(["파일 주소를 받기 전", "본문을 받는 도중"])("유료 내보내기 발송 후 %s 탭을 닫아도 본인 모델을 한 번만 저장한다", async (phase) => {
    const { service, download, cdn, poll, save } = fixture();
    const client = service();
    const job = await client.create(user, "client-close", input, key);
    const request = new AbortController();
    download.mockImplementationOnce(async () => {
      if (phase === "파일 주소를 받기 전") request.abort();
      return new Response(null, { status: 302, headers: { Location: publicModel } });
    });
    cdn.mockImplementationOnce(async () => new Response(new ReadableStream<Uint8Array>({
      start(stream) { stream.enqueue(glb().slice(0, 12)); },
      pull(stream) {
        if (phase === "본문을 받는 도중") request.abort();
        stream.enqueue(glb().slice(12));
        stream.close();
      },
    })));
    const ready = await client.advance(user, job.id, key, request.signal);
    expect(request.signal.aborted).toBe(true);
    expect(ready.state).toBe("ready");
    const next = service();
    expect(await next.advance(user, job.id, key)).toEqual(ready);
    const revision = ready.artifactRevision!.id;
    expect((await next.artifact(user, revision)).bytes).toEqual(glb());
    await expect(next.artifact("other", revision)).rejects.toThrow("does not belong");
    expect(poll).toHaveBeenCalledOnce();
    expect(download).toHaveBeenCalledOnce();
    expect(cdn).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledOnce();
  });

  it("탭이 닫혀도 파일 서버로 이동한 시간까지 합쳐 전송 제한을 적용하고 재차감하지 않는다", async () => {
    vi.useFakeTimers();
    try {
      const { service, download, cdn, save } = fixture();
      const client = service();
      const job = await client.create(user, "transfer-timeout", input, key);
      const request = new AbortController();
      const stop = vi.fn();
      download.mockImplementationOnce(async () => {
        request.abort();
        await new Promise<void>((resolve) => setTimeout(resolve, 10_000));
        return new Response(null, { status: 302, headers: { Location: publicModel } });
      });
      cdn.mockImplementationOnce(async () => new Response(new ReadableStream<Uint8Array>({
        start(stream) { stream.enqueue(glb().slice(0, 12)); },
        cancel() { stop(); },
      })));
      const result = expect(client.advance(user, job.id, key, request.signal)).rejects.toMatchObject({ code: "timeout" });
      await vi.advanceTimersByTimeAsync(0);
      expect(download).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(59_999);
      expect(cdn).toHaveBeenCalledOnce();
      expect(stop).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await result;
      expect(stop).toHaveBeenCalledOnce();
      expect((await service().advance(user, job.id, key)).state).toBe("failed");
      expect(download).toHaveBeenCalledOnce();
      expect(save).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("완료 대기 중 기한이 지나면 동시 작업 한도를 돌려주고 같은 요청은 다시 제출하지 않는다", async () => {
    const { service, jobs, identities, poll, submit } = fixture();
    vi.stubEnv("STUDIO_3D_DAILY_CREDIT_BUDGET", "3");
    vi.stubEnv("STUDIO_3D_MAX_CONCURRENT_JOBS", "1");
    const client = service();
    const job = await client.create(user, "stuck", input, key);
    poll.mockResolvedValueOnce(Response.json({ id: "local", status: "IN_PROGRESS" }));
    expect((await client.advance(user, job.id, key)).state).toBe("generating-geometry");
    await jobs.put({ ...job, deadlineAtMs: Date.now() - 1 });
    expect((await client.get(user, job.id)).state).toBe("expired");
    expect((await client.list(user))[0].state).toBe("expired");
    expect((await jobs.getById(job.id))?.state).toBe("generating-geometry");
    expect((await client.create(user, "next", input, key)).state).toBe("generating-geometry");
    expect((await client.create(user, "stuck", input, key)).state).toBe("expired");
    expect(await identities.get(job.id)).toBeUndefined();
    expect(submit).toHaveBeenCalledTimes(2);
    expect(poll).toHaveBeenCalledTimes(1);
  });

  it("완료 응답을 기다리다 생성 기한이 지나면 파일 내보내기를 건너뛴다", async () => {
    const { service, jobs, poll, download } = fixture();
    const client = service();
    const job = await client.create(user, "late", input, key);
    poll.mockImplementationOnce(async () => {
      await jobs.put({ ...job, deadlineAtMs: Date.now() - 1 });
      return Response.json({ id: "local", status: "COMPLETED" });
    });
    expect((await client.advance(user, job.id, key)).state).toBe("expired");
    expect(download).not.toHaveBeenCalled();
  });

  it("원장 선점 기록이 전송 기한까지 지연되면 유료 내보내기를 시작하지 않는다", async () => {
    vi.useFakeTimers();
    try {
      const { service, jobs, download, write } = fixture();
      const client = service();
      const job = await client.create(user, "late-claim", input, key);
      write.mockImplementation(async (record) => {
        await jobs.put(record);
        if (record.state === "downloading") vi.setSystemTime(record.deadlineAtMs);
      });
      expect((await client.advance(user, job.id, key)).state).toBe("expired");
      expect(download).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("생성 기한 직전 파일을 받은 뒤 원장 저장만 늦어져도 수신한 모델로 복구한다", async () => {
    const { service, jobs, write, download } = fixture();
    vi.stubEnv("STUDIO_3D_DAILY_CREDIT_BUDGET", "2");
    vi.stubEnv("STUDIO_3D_MAX_CONCURRENT_JOBS", "1");
    const client = service();
    const job = await client.create(user, "received", input, key);
    await jobs.put({ ...job, deadlineAtMs: Date.now() + 10_000 });
    const put = jobs.put.bind(jobs);
    write.mockImplementation(async record => {
      if (record.state === "validating") throw new Error("interrupted");
      return put(record);
    });
    await expect(client.advance(user, job.id, key)).rejects.toThrow("interrupted");
    const received = await client.get(user, job.id);
    expect(received.state).toBe("downloading");
    expect(received.deadlineAtMs - received.updatedAtMs).toBeGreaterThanOrEqual(120_000);
    write.mockImplementation(put);
    await jobs.put({ ...received, deadlineAtMs: Date.now() - 1 });
    const next = service();
    expect((await next.create(user, "other", input, key)).state).toBe("generating-geometry");
    expect((await next.get(user, job.id)).state).toBe("ready");
    expect(download).toHaveBeenCalledOnce();
  });

  it("완료 후 길이나 원본 해시가 달라진 파일은 내려주지 않는다", async () => {
    const { service, files } = fixture();
    const client = service();
    const job = await client.create(user, "changed", input, key);
    await client.advance(user, job.id, key);
    const [saved] = [...files.values()];
    const id = saved.revision.id;
    const changed = glb();
    changed[25] = 50;
    for (const bytes of [changed, changed.slice(0, -1)]) {
      files.set(id, { ...saved, bytes });
      await expect(client.artifact(user, id)).rejects.toMatchObject({ status: 503 });
    }
  });

  it("만료된 요청은 파일을 요청하지 않고 공급자 식별자를 정리한다", async () => {
    const { service, jobs, identities, download } = fixture();
    const client = service();
    const job = await client.create(user, "overdue", input, key);
    await jobs.put({ ...job, deadlineAtMs: Date.now() - 1 });
    expect((await client.advance(user, job.id, key)).state).toBe("expired");
    expect(download).not.toHaveBeenCalled();
    expect(await identities.get(job.id)).toBeUndefined();
  });

  it.each([400, 401, 402, 403, 429])("제출 전 거절 HTTP %i는 앱 예산을 쓰지 않는다", async (status) => {
    const { service, submit } = fixture();
    const client = service();
    submit.mockResolvedValueOnce(Response.json({}, { status }));
    await expect(client.create(user, "rejected", input, key)).rejects.toMatchObject({ responseStatus: status });
    expect((await client.list(user))[0]).toMatchObject({ state: "failed", actualCredits: 0 });
    expect((await client.create(user, "accepted", input, key)).state).toBe("generating-geometry");
  });

  it("공급자의 제출 접수 여부를 모르면 예산을 복원하지 않는다", async () => {
    const { service, submit } = fixture();
    const client = service();
    submit.mockRejectedValueOnce(new Error("disconnected"));
    await expect(client.create(user, "uncertain", input, key)).rejects.toMatchObject({ code: "provider-unavailable" });
    await expect(client.create(user, "repeat", input, key)).rejects.toThrow("daily");
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("파일이 같아도 작업 소유권을 분리하고 개인 키와 예상 차감만으로 상업 이용을 증명하지 않는다", async () => {
    const { service } = fixture();
    const client = service();
    const one = await client.create(user, "one", input, key);
    const other = await client.create("other", "two", input, key);
    const first = (await client.advance(user, one.id, key)).artifactRevision!;
    const second = (await client.advance("other", other.id, key)).artifactRevision!;
    expect(first.id).not.toBe(second.id);
    expect((await client.artifact(user, first.id)).bytes).toEqual(glb());
    await expect(client.artifact(user, second.id)).rejects.toThrow("does not belong");
    const certificate = await client.attest3dRightsBom({
      jobId: one.id, assetId: first.id, providerId: "varco-3d",
      outputGlbSha256: first.contentHashSha256, sourceArtworkSha256: "1".repeat(64),
      licenseTier: "paid-api-commercial", no3dAiTrainingClause: true,
    }, user);
    expect(certificate).toMatchObject({
      licenseTier: "non-commercial-restricted", commercialExportAllowed: false, clearanceStatus: "blocked",
    });
    expect(certificate.blockReasonsKo[0]).toContain("확인할 수 없어");
    expect(client.verify3dRightsBom(certificate).valid).toBe(true);
  });
});
