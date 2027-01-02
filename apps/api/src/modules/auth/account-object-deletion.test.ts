import { describe, expect, it, vi } from "vitest";

import type { PrivateObjectStoragePort } from "../../platform/adapters/private-object-storage/private-object-storage.port";
import {
  registerAccountObjectDeletionJobs,
  requeueAccountObjectDeletionJobs,
  runAccountObjectDeletion,
} from "./account-object-deletion";
import { ACCOUNT_OBJECT_SOURCES } from "./account-object-deletion-inventory";

const DIGEST = `sha256:${"a".repeat(64)}`;
const OBJECT_PATH = `sha256/aa/${"a".repeat(64)}`;

interface FakeJob {
  readonly id: string;
  readonly userId: string;
  readonly sourceKind: string;
  readonly sourceId: string;
  readonly providerId: string;
  readonly purpose: string;
  readonly objectPath: string;
  readonly digest: string;
  readonly byteLength: number;
  readonly contentType: string;
  readonly attempts: number;
  readonly deleteToken: string;
}

function job(overrides: Partial<FakeJob> = {}): FakeJob {
  return {
    id: "job-1",
    userId: "user-1",
    sourceKind: "work_asset_reference",
    sourceId: "work-1:derived:ref-1",
    providerId: "cloudflare-r2",
    purpose: "derived",
    objectPath: OBJECT_PATH,
    digest: DIGEST,
    byteLength: 1234,
    contentType: "image/png",
    attempts: 1,
    deleteToken: "00000000-0000-4000-8000-000000000001",
    ...overrides,
  };
}

function fakeQuery(options: {
  readonly jobs?: readonly FakeJob[];
  readonly referenceCount?: number;
  readonly absentTables?: readonly string[];
  readonly attachmentState?: string;
  readonly failRegisterInsert?: boolean;
} = {}) {
  const calls: { text: string; params: readonly unknown[] }[] = [];
  const query = vi.fn(async <T extends Record<string, unknown>>(
    text: string,
    params: readonly unknown[],
  ): Promise<{ rows: T[] }> => {
    calls.push({ text, params });
    if (text.includes("to_regclass")) {
      const table = String(params[0]).replace(/^public\./, "");
      return {
        rows: [{ present: !(options.absentTables ?? []).includes(table) }] as T[],
      };
    }
    if (text.includes("WITH due AS")) {
      return { rows: [...(options.jobs ?? [])] as unknown as T[] };
    }
    if (text.includes("AS count") && text.includes("count(*)")) {
      return { rows: [{ count: options.referenceCount ?? 0 }] as T[] };
    }
    if (text.startsWith("SELECT state FROM public.community_post_attachment")
      || text.startsWith("SELECT state FROM public.creator_marketplace_review_attachment")) {
      return {
        rows: (options.attachmentState === undefined
          ? []
          : [{ state: options.attachmentState }]) as T[],
      };
    }
    if (options.failRegisterInsert
      && text.includes("INSERT INTO public.account_object_deletion_job")) {
      throw new Error("register failed");
    }
    if (text.includes("RETURNING id")
      && text.includes("account_object_deletion_job")) {
      return { rows: [{ id: "job-1" }] as T[] };
    }
    return { rows: [] };
  });
  return { calls, query };
}

function fakeStorage(
  deleteGeneratedObject: PrivateObjectStoragePort["deleteGeneratedObject"],
): PrivateObjectStoragePort {
  return {
    verifyPrivatePurposeBuckets: vi.fn(async () => ({
      ready: true as const,
      privatePurposeBuckets: 3,
    })),
    uploadImmutable: vi.fn(async () => {
      throw new Error("unused");
    }),
    createSignedReadUrl: vi.fn(async () => {
      throw new Error("unused");
    }),
    deleteGeneratedObject,
  };
}

function markCalls(calls: readonly { text: string; params: readonly unknown[] }[]) {
  return calls.filter((call) =>
    call.text.includes("UPDATE public.account_object_deletion_job"),
  );
}

describe("출처 인벤토리", () => {
  it("분석된 출처를 모두 선언하고 source는 삭제 가능 purpose에 넣지 않는다", () => {
    const kinds = ACCOUNT_OBJECT_SOURCES.map((source) => source.kind);
    expect(kinds).toEqual(expect.arrayContaining([
      "work_asset_reference",
      "publication_media",
      "storage_replica",
      "review_voice_note",
      "recording_booth_asset",
      "episode_voice_commentary",
      "community_attachment",
      "marketplace_review_attachment",
      "studio_blob",
      "generation_3d_artifact",
      "story_conti_image",
    ]));
    const conti = ACCOUNT_OBJECT_SOURCES.find(
      (source) => source.kind === "story_conti_image",
    );
    expect(conti?.retirementMode).toBe("await_reference_removal");
    expect(conti?.registerSql).toContain("studio_story_conti_image");
    expect(conti?.referenceCountSql).toContain("img.digest = $3");
    for (const source of ACCOUNT_OBJECT_SOURCES) {
      expect(source.deletablePurposes).not.toContain("source");
      if (source.retirementMode === "blocked") {
        expect(source.blockedReason).toBeTruthy();
        expect(source.registerSql).toBeUndefined();
      } else {
        expect(source.registerSql).toContain("ON CONFLICT");
      }
    }
  });
});

describe("registerAccountObjectDeletionJobs", () => {
  it("출처별 스냅샷을 등록하고 source는 blocked, 나머지는 24시간 유예를 둔다", async () => {
    const { calls, query } = fakeQuery();
    const registered = await registerAccountObjectDeletionJobs(query, "user-1");
    const inserts = calls.filter((call) =>
      call.text.includes("INSERT INTO public.account_object_deletion_job"),
    );
    expect(registered).toBe(inserts.length);
    expect(inserts.length).toBeGreaterThanOrEqual(8);
    for (const insert of inserts) {
      expect(insert.params).toEqual(["user-1"]);
      expect(insert.text).toContain("interval '24 hours'");
    }
    const workReference = inserts.find((call) =>
      call.text.includes("creator_work_asset_storage_reference ref"),
    );
    expect(workReference?.text).toContain("awaiting_source_erasure_policy");
    expect(workReference?.text).toContain("work.\"userId\" = $1");
    const replica = inserts.find((call) =>
      call.text.includes("creator_asset_storage_replica replica"),
    );
    expect(replica?.text).toContain("replica.\"providerId\" <> obj.\"providerId\"");
    const attachment = inserts.find((call) =>
      call.text.includes("community_post_attachment row"),
    );
    expect(attachment?.text).toContain("'attachment'");
  });

  it("큐 테이블이 없으면 등록을 건너뛴다", async () => {
    const { calls, query } = fakeQuery({
      absentTables: ["account_object_deletion_job"],
    });
    await expect(
      registerAccountObjectDeletionJobs(query, "user-1"),
    ).resolves.toBe(0);
    expect(calls.some((call) => call.text.includes("INSERT INTO"))).toBe(false);
  });

  it("등록 실패를 삼키지 않아 tombstone 트랜잭션이 롤백된다", async () => {
    const { query } = fakeQuery({ failRegisterInsert: true });
    await expect(
      registerAccountObjectDeletionJobs(query, "user-1"),
    ).rejects.toThrow("register failed");
  });
});

describe("runAccountObjectDeletion", () => {
  it("공유 digest에 다른 참조가 남으면 원격 삭제 없이 미룬다", async () => {
    const { calls, query } = fakeQuery({ jobs: [job()], referenceCount: 1 });
    const deleteGeneratedObject = vi.fn(async () => undefined);
    const result = await runAccountObjectDeletion(
      query,
      fakeStorage(deleteGeneratedObject),
    );
    expect(result).toEqual({
      claimed: 1, done: 0, deferred: 1, blocked: 0, failed: 0,
    });
    expect(deleteGeneratedObject).not.toHaveBeenCalled();
    const mark = markCalls(calls).at(-1);
    expect(mark?.params).toEqual(["job-1", "pending", "reference_retained"]);
    // 미루기는 시도 횟수를 소모하지 않는다.
    expect(mark?.text).toContain("GREATEST(attempts - 1, 0)");
  });

  it("출처를 교차해 참조를 세므로 음성 객체도 타 출처 참조가 막는다", async () => {
    const { calls, query } = fakeQuery({
      jobs: [job({ sourceKind: "review_voice_note", sourceId: "note-1" })],
      referenceCount: 1,
    });
    const deleteGeneratedObject = vi.fn(async () => undefined);
    const result = await runAccountObjectDeletion(
      query,
      fakeStorage(deleteGeneratedObject),
    );
    expect(result.deferred).toBe(1);
    expect(deleteGeneratedObject).not.toHaveBeenCalled();
    // 본인 음성 행은 먼저 소프트 삭제된다.
    expect(calls.some((call) =>
      call.text.includes("UPDATE public.studio_review_voice_note")
      && call.text.includes("\"deletedAt\""),
    )).toBe(true);
    const count = calls.find((call) => call.text.includes("AS count"));
    for (const table of [
      "creator_work_asset_storage_reference",
      "creator_work_publication_media",
      "creator_asset_artifact",
      "studio_review_voice_note",
      "studio_recording_booth_asset",
      "production_episode_voice_commentary",
      "studio_revision_blob",
    ]) {
      expect(count?.text).toContain(table);
    }
  });

  it("참조가 0건이면 원장을 deleting으로 전이한 뒤 원격 삭제하고 완료한다", async () => {
    const { calls, query } = fakeQuery({ jobs: [job()], referenceCount: 0 });
    const deleteGeneratedObject = vi.fn(async () => undefined);
    const result = await runAccountObjectDeletion(
      query,
      fakeStorage(deleteGeneratedObject),
    );
    expect(result.done).toBe(1);
    expect(deleteGeneratedObject).toHaveBeenCalledWith({
      object: expect.objectContaining({
        providerId: "cloudflare-r2",
        purpose: "derived",
        digest: DIGEST,
        objectPath: OBJECT_PATH,
      }),
    });
    const ledgerTransition = calls.findIndex((call) =>
      call.text.includes("UPDATE public.creator_asset_storage_object")
      && call.text.includes("state = 'deleting'"),
    );
    const finalize = calls.findIndex((call) =>
      call.text.includes("UPDATE public.creator_asset_storage_object")
      && call.text.includes("state = 'deleted'"),
    );
    expect(ledgerTransition).toBeGreaterThanOrEqual(0);
    expect(finalize).toBeGreaterThan(ledgerTransition);
    expect(markCalls(calls).at(-1)?.params).toEqual(["job-1", "done", null]);
  });

  it("크래시 복구에서 이미 없는 객체(404)는 성공으로 본다", async () => {
    const { calls, query } = fakeQuery({
      jobs: [job({ attempts: 3 })],
      referenceCount: 0,
    });
    const deleteGeneratedObject = vi.fn(async () => {
      throw Object.assign(new Error("gone"), { status: 404 });
    });
    const result = await runAccountObjectDeletion(
      query,
      fakeStorage(deleteGeneratedObject),
    );
    expect(result).toMatchObject({ done: 1, failed: 0 });
    expect(markCalls(calls).at(-1)?.params).toEqual(["job-1", "done", null]);
  });

  it("source 작업은 클레임 대상이 아니고 들어와도 원격 호출 없이 blocked다", async () => {
    const { calls, query } = fakeQuery({
      jobs: [job({ purpose: "source" })],
      referenceCount: 0,
    });
    const deleteGeneratedObject = vi.fn(async () => undefined);
    const result = await runAccountObjectDeletion(
      query,
      fakeStorage(deleteGeneratedObject),
    );
    expect(result.blocked).toBe(1);
    expect(deleteGeneratedObject).not.toHaveBeenCalled();
    const claim = calls.find((call) => call.text.includes("WITH due AS"));
    expect(claim?.text).toContain("purpose <> 'source'");
    expect(claim?.text).toContain("interval '24 hours'");
    expect(claim?.text).toContain("FOR UPDATE SKIP LOCKED");
    expect(markCalls(calls).at(-1)?.params).toEqual([
      "job-1", "blocked", "awaiting_source_erasure_policy",
    ]);
  });

  it("첨부는 deleting 전이와 결합 해제만 하고 기존 정리 루프에 맡긴다", async () => {
    const attachmentJob = job({
      sourceKind: "community_attachment",
      sourceId: "attachment-1",
      purpose: "attachment",
      objectPath: "community-attachments/attachment-1/abc",
      digest: "b".repeat(64),
      contentType: "application/pdf",
    });
    const { calls, query } = fakeQuery({
      jobs: [attachmentJob],
      attachmentState: "ready",
    });
    const deleteGeneratedObject = vi.fn(async () => undefined);
    const result = await runAccountObjectDeletion(
      query,
      fakeStorage(deleteGeneratedObject),
    );
    expect(result.deferred).toBe(1);
    expect(deleteGeneratedObject).not.toHaveBeenCalled();
    const transition = calls.find((call) =>
      call.text.includes("UPDATE public.community_post_attachment"),
    );
    expect(transition?.text).toContain("state = 'deleting'");
    expect(transition?.text).toContain("\"postId\" = NULL");
    expect(markCalls(calls).at(-1)?.params).toEqual([
      "job-1", "pending", "attachment_cleanup_pending",
    ]);

    const doneRun = fakeQuery({
      jobs: [attachmentJob],
      attachmentState: "deleted",
    });
    const doneResult = await runAccountObjectDeletion(
      doneRun.query,
      fakeStorage(deleteGeneratedObject),
    );
    expect(doneResult.done).toBe(1);
  });

  it("원격 삭제 실패는 백오프하고 최대 시도에서 blocked로 남긴다", async () => {
    const deleteGeneratedObject = vi.fn(async () => {
      throw new Error("remote unavailable");
    });
    const retry = fakeQuery({ jobs: [job({ attempts: 2 })], referenceCount: 0 });
    const retryResult = await runAccountObjectDeletion(
      retry.query,
      fakeStorage(deleteGeneratedObject),
    );
    expect(retryResult.failed).toBe(1);
    const retryMark = markCalls(retry.calls).at(-1);
    expect(retryMark?.params).toEqual(["job-1", "failed", "remote_delete_failed"]);
    expect(retryMark?.text).toContain("interval '10 minutes'");

    const exhausted = fakeQuery({ jobs: [job({ attempts: 8 })], referenceCount: 0 });
    const exhaustedResult = await runAccountObjectDeletion(
      exhausted.query,
      fakeStorage(deleteGeneratedObject),
    );
    expect(exhaustedResult).toMatchObject({ failed: 1, blocked: 1 });
    expect(markCalls(exhausted.calls).at(-1)?.params).toEqual([
      "job-1", "blocked", "remote_delete_failed",
    ]);
  });
});

describe("requeueAccountObjectDeletionJobs", () => {
  it("source와 정책 blocked는 재큐잉으로 풀지 않는다", async () => {
    const { calls, query } = fakeQuery();
    await expect(
      requeueAccountObjectDeletionJobs("user-1", query),
    ).resolves.toBe(1);
    const update = calls.find((call) =>
      call.text.includes("UPDATE public.account_object_deletion_job"),
    );
    expect(update?.text).toContain("purpose <> 'source'");
    expect(update?.text).toContain("NOT LIKE 'awaiting_%'");
  });
});
