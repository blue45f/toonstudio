import { emptyStudioStoryContiDocument } from "@toonstudio/contracts/studio-story-conti-persistence";
import { describe, expect, it, vi } from "vitest";

import {
  StudioProjectPersistenceError,
  candidateDecisionGroupFromMap,
  candidateDecisionMapFromDocument,
  createStudioProjectPersistenceClient,
  studioProjectDocumentPath,
} from "./studio-project-persistence-client";

function jsonResponse(status: number, payload: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => payload,
  } as Response;
}

const emptyMapSnapshot = {
  ownerId: "owner-a",
  projectId: "project-1",
  revision: 0,
  document: { version: 1, nodes: [], relations: [] },
  updatedAt: null,
  role: "owner",
  permissions: {
    read: true,
    writeDocuments: true,
    comment: true,
    decideReview: true,
    manageMembers: true,
    createShareLink: true,
  },
};

describe("프로젝트 문서 저장 클라이언트", () => {
  it("프로젝트와 문서 종류로 경로를 만든다", () => {
    expect(studioProjectDocumentPath("project/1", "story-structure-map")).toBe(
      "/api/studio/projects/project%2F1/story-structure-map",
    );
  });

  it("조회 응답 스냅샷을 계약으로 검증해 돌려준다", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse(200, emptyMapSnapshot));
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl,
    });
    await expect(client.load("story-structure-map")).resolves.toEqual(
      emptyMapSnapshot,
    );
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({ method: "GET" });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain("ownerId=owner-a");
  });

  it("저장은 기대 소유자와 기준 리비전을 함께 보낸다", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse(200, { ...emptyMapSnapshot, revision: 1 }),
    );
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl,
    });
    await client.save("story-structure-map", 0, {
      version: 1,
      nodes: [],
      relations: [],
    });
    const init = fetchImpl.mock.calls[0]?.[1];
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({
      expectedOwnerId: "owner-a",
      baseRevision: 0,
      document: { version: 1, nodes: [], relations: [] },
    });
  });

  it("충돌은 최신 스냅샷을 담은 오류로 알린다", async () => {
    const latest = { ...emptyMapSnapshot, revision: 3 };
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse(409, { code: "project_document_revision_conflict", latest }),
    );
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl,
    });
    const error = await client
      .save("story-structure-map", 1, { version: 1, nodes: [], relations: [] })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StudioProjectPersistenceError);
    expect((error as StudioProjectPersistenceError).kind).toBe("conflict");
    expect((error as StudioProjectPersistenceError).latest).toEqual(latest);
  });

  it("다른 계정의 스냅샷은 인증 오류로 막는다", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse(200, { ...emptyMapSnapshot, ownerId: "owner-b" }),
    );
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl,
    });
    const error = await client
      .load("story-structure-map")
      .catch((caught: unknown) => caught);
    expect((error as StudioProjectPersistenceError).kind).toBe("auth");
  });

  it("후보 결정 맵과 저장 문서를 오간다", () => {
    const document = candidateDecisionGroupFromMap(
      { version: 1, groups: [{ groupId: "job-0", decisions: { a: "hold" } }] },
      "job-1",
      { "cand-1": "adopt", "cand-2": "regenerate" },
    );
    expect(candidateDecisionMapFromDocument(document, "job-1")).toEqual({
      "cand-1": "adopt",
      "cand-2": "regenerate",
    });
    expect(candidateDecisionMapFromDocument(document, "missing")).toEqual({});
    const cleared = candidateDecisionGroupFromMap(document, "job-1", {});
    expect(cleared.groups.map((group) => group.groupId)).toEqual(["job-0"]);
  });
});

describe("기획 콘티 이미지 외부화 클라이언트", () => {
  const pngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3,
  ]);
  const pngDataUrl = `data:image/png;base64,${btoa(
    String.fromCharCode(...pngBytes),
  )}`;
  const permissions = {
    read: true,
    writeDocuments: true,
    comment: true,
    decideReview: true,
    manageMembers: true,
    createShareLink: true,
  };

  function contiDocumentWithImage(dataUrl: string) {
    const document = emptyStudioStoryContiDocument("project-1");
    return {
      ...document,
      artStyle: {
        ...document.artStyle,
        referenceImages: [dataUrl, dataUrl],
      },
    };
  }

  function snapshot(document: unknown, revision = 1) {
    return {
      ownerId: "owner-a",
      projectId: "project-1",
      revision,
      document,
      updatedAt: null,
      role: "owner",
      permissions,
    };
  }

  it("저장은 없는 이미지만 한 번 올리고 참조 문서를 보낸다", async () => {
    const calls: { url: string; method: string; body: unknown }[] = [];
    const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
      const method = init?.method ?? "GET";
      calls.push({ url: String(url), method, body: init?.body });
      if (String(url).includes("/images/check")) {
        const digests = JSON.parse(String(init?.body)).digests as string[];
        return jsonResponse(200, { missingDigests: digests });
      }
      if (String(url).includes("/story-conti/images")) {
        const form = init?.body as FormData;
        expect(form.get("file")).toBeInstanceOf(Blob);
        // digest는 check 요청에서 받은 값을 그대로 돌려준다.
        const check = calls.find((call) => call.url.includes("/images/check"));
        const digest = JSON.parse(String(check?.body)).digests[0] as string;
        return jsonResponse(201, {
          image: {
            kind: "toonstudio.conti-image-ref",
            digest,
            contentType: "image/png",
            byteLength: pngBytes.byteLength,
          },
          created: true,
        });
      }
      const putBody = JSON.parse(String(init?.body)) as {
        document: unknown;
      };
      expect(JSON.stringify(putBody.document)).not.toContain("data:image");
      expect(JSON.stringify(putBody.document)).toContain(
        "toonstudio.conti-image-ref",
      );
      return jsonResponse(200, snapshot(putBody.document));
    });
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl,
    });
    const saved = await client.save(
      "story-conti",
      0,
      contiDocumentWithImage(pngDataUrl),
    );
    // 같은 이미지가 두 자리에 있어도 업로드는 한 번이다.
    expect(
      calls.filter((call) => call.url.includes("/story-conti/images?")
        || call.url.endsWith("/story-conti/images")),
    ).toHaveLength(1);
    // 반환 문서는 기기 모양(dataUrl)으로 수화돼 있다.
    expect(saved.document.artStyle.referenceImages).toEqual([
      pngDataUrl,
      pngDataUrl,
    ]);
  });

  it("8 MiB를 넘는 기기 문서도 외부화 후 정상 동기화된다", async () => {
    const bigBytes = new Uint8Array(7 * 1024 * 1024);
    bigBytes.set(pngBytes);
    let binary = "";
    for (let offset = 0; offset < bigBytes.length; offset += 0x8000) {
      binary += String.fromCharCode(
        ...bigBytes.subarray(offset, offset + 0x8000),
      );
    }
    const bigDataUrl = `data:image/png;base64,${btoa(binary)}`;
    const document = contiDocumentWithImage(bigDataUrl);
    expect(
      new TextEncoder().encode(JSON.stringify(document)).byteLength,
    ).toBeGreaterThan(8 * 1024 * 1024);
    const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).includes("/images/check")) {
        return jsonResponse(200, { missingDigests: [] });
      }
      const putBody = JSON.parse(String(init?.body)) as {
        document: unknown;
      };
      expect(
        new TextEncoder().encode(JSON.stringify(putBody.document)).byteLength,
      ).toBeLessThan(1024 * 1024);
      return jsonResponse(200, snapshot(putBody.document));
    });
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl,
    });
    const saved = await client.save("story-conti", 0, document);
    expect(saved.revision).toBe(1);
  });

  it("읽기는 참조를 수화하고 수화 실패는 오류로 멈춘다", async () => {
    const { externalizeStudioStoryContiDocument } = await import(
      "./studio-story-conti-image-sync"
    );
    const { document: referenceDocument } =
      await externalizeStudioStoryContiDocument(
        contiDocumentWithImage(pngDataUrl),
      );
    const okFetch = vi.fn<typeof fetch>(async (url) => {
      if (String(url).includes("/story-conti/images/")) {
        return {
          status: 200,
          ok: true,
          arrayBuffer: async () => pngBytes.buffer,
        } as Response;
      }
      return jsonResponse(200, snapshot(referenceDocument));
    });
    const client = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl: okFetch,
    });
    const loaded = await client.load("story-conti");
    expect(loaded.document.artStyle.referenceImages).toEqual([
      pngDataUrl,
      pngDataUrl,
    ]);

    const failingFetch = vi.fn<typeof fetch>(async (url) => {
      if (String(url).includes("/story-conti/images/")) {
        return jsonResponse(404, { code: "story_conti_image_not_found" });
      }
      return jsonResponse(200, snapshot(referenceDocument));
    });
    const failingClient = createStudioProjectPersistenceClient({
      ownerId: "owner-a",
      projectId: "project-1",
      fetchImpl: failingFetch,
    });
    const error = await failingClient
      .load("story-conti")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StudioProjectPersistenceError);
  });
});
