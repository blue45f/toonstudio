import { emptyStudioStoryContiDocument } from "@toonstudio/contracts/studio-story-conti-persistence";
import { describe, expect, it, vi } from "vitest";

import { PostgresStudioStoryContiImageRepository } from "./studio-story-conti-image.repository";

const DIGEST = `sha256:${"a".repeat(64)}`;

function imageDbRow() {
  return {
    owner_id: "owner-a",
    project_id: "project-1",
    digest: DIGEST,
    content_type: "image/png",
    byte_length: "12",
    provider_id: "cloudflare-r2",
    created_at: new Date("2027-01-02T00:00:00.000Z"),
    last_referenced_at: new Date("2027-01-02T00:00:00.000Z"),
  };
}

/** 쿼리 순서대로 응답을 돌려주는 가짜 풀. 트랜잭션 클라이언트도 같은 큐다. */
function fixture(responses: readonly { rows: unknown[] }[]) {
  const queue = [...responses];
  const query = vi.fn(async (..._args: unknown[]) => {
    const next = queue.shift();
    if (!next) throw new Error("예상보다 많은 쿼리예요.");
    return next;
  });
  const pool = {
    query,
    connect: vi.fn(async () => ({ query, release: vi.fn() })),
  };
  const repository = new PostgresStudioStoryContiImageRepository(
    pool as never,
  );
  return { query, repository };
}

const recordInput = {
  ownerId: "owner-a",
  projectId: "project-1",
  digest: DIGEST,
  contentType: "image/png",
  byteLength: 12,
  providerId: "cloudflare-r2",
};

describe("콘티 이미지 참조 원장", () => {
  it("기존 행은 참조 시각만 갱신하고 쿼터를 세지 않는다", async () => {
    const { query, repository } = fixture([
      { rows: [] }, // BEGIN
      { rows: [] }, // advisory lock
      { rows: [imageDbRow()] }, // UPDATE existing
      { rows: [] }, // COMMIT
    ]);
    const result = await repository.recordImage(recordInput);
    expect(result).toMatchObject({ status: "recorded", created: false });
    expect(query.mock.calls[2]?.[0]).toContain(
      "UPDATE public.studio_story_conti_image",
    );
  });

  it("쿼터를 넘기면 행을 만들지 않는다", async () => {
    const { query, repository } = fixture([
      { rows: [] },
      { rows: [] },
      { rows: [] },
      { rows: [{ count: "2000", total_bytes: "0" }] },
      { rows: [] },
    ]);
    await expect(repository.recordImage(recordInput)).resolves.toEqual({
      status: "quota-exceeded",
    });
    expect(
      query.mock.calls.some((call) =>
        String(call[0]).includes("INSERT INTO public.studio_story_conti_image"),
      ),
    ).toBe(false);
  });

  it("참조 행이 없으면 문서를 저장하지 않고 빠진 digest를 알린다", async () => {
    const { query, repository } = fixture([
      { rows: [] },
      { rows: [] },
      { rows: [] },
    ]);
    const result = await repository.saveDocumentWithRefs({
      ownerId: "owner-a",
      projectId: "project-1",
      baseRevision: 1,
      document: emptyStudioStoryContiDocument("project-1"),
      digests: [DIGEST],
    });
    expect(result).toEqual({ status: "missing", missingDigests: [DIGEST] });
    expect(
      query.mock.calls.some((call) =>
        String(call[0]).includes("studio_story_conti_document"),
      ),
    ).toBe(false);
  });

  it("저장 성공 시 참조 시각을 같은 트랜잭션에서 갱신한다", async () => {
    const document = emptyStudioStoryContiDocument("project-1");
    const { query, repository } = fixture([
      { rows: [] },
      { rows: [{ digest: DIGEST }] },
      {
        rows: [{
          owner_id: "owner-a",
          project_id: "project-1",
          revision: 2,
          document,
          updated_at: new Date("2027-01-02T00:00:00.000Z"),
        }],
      },
      { rows: [] },
      { rows: [] },
    ]);
    const result = await repository.saveDocumentWithRefs({
      ownerId: "owner-a",
      projectId: "project-1",
      baseRevision: 1,
      document,
      digests: [DIGEST],
    });
    expect(result).toMatchObject({
      status: "saved",
      snapshot: { revision: 2 },
    });
    const statements = query.mock.calls.map((call) => String(call[0]));
    expect(statements[0]).toBe("BEGIN");
    expect(statements.at(-1)).toBe("COMMIT");
    expect(statements.some((sql) =>
      sql.includes("SET last_referenced_at = clock_timestamp()"),
    )).toBe(true);
  });

  it("리비전이 어긋나면 충돌로 알리고 참조 시각을 갱신하지 않는다", async () => {
    const { query, repository } = fixture([
      { rows: [] },
      { rows: [{ digest: DIGEST }] },
      { rows: [] },
      { rows: [] },
    ]);
    const result = await repository.saveDocumentWithRefs({
      ownerId: "owner-a",
      projectId: "project-1",
      baseRevision: 1,
      document: emptyStudioStoryContiDocument("project-1"),
      digests: [DIGEST],
    });
    expect(result).toEqual({ status: "conflict" });
    expect(
      query.mock.calls.some((call) =>
        String(call[0]).includes("SET last_referenced_at"),
      ),
    ).toBe(false);
  });

  it("스윕 후보는 현재 문서 참조를 제외하고 공유 여부를 함께 센다", async () => {
    const { query, repository } = fixture([
      { rows: [{ ...imageDbRow(), shared_with_live: true }] },
    ]);
    const candidates = await repository.listSweepCandidates(
      new Date("2027-01-13T00:00:00.000Z"),
      200,
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.sharedWithLive).toBe(true);
    const sql = String(query.mock.calls[0]?.[0]);
    expect(sql).toContain("img.last_referenced_at < $1");
    expect(sql).toContain("NOT EXISTS");
    expect(sql).toContain("doc.document::text LIKE '%' || img.digest || '%'");
    expect(sql).toContain("shared_with_live");
  });
});
