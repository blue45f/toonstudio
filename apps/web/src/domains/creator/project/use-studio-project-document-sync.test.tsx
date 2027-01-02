// @vitest-environment jsdom

import { emptyStudioStoryContiDocument } from "@toonstudio/contracts/studio-story-conti-persistence";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  StudioProjectPersistenceError,
  type StudioProjectDocumentKind,
  type StudioProjectDocumentSnapshot,
  type StudioProjectDocuments,
  type StudioProjectPersistenceClient,
} from "./studio-project-persistence-client";
import { useStudioProjectDocumentSync } from "./use-studio-project-document-sync";

const permissions = {
  read: true,
  writeDocuments: true,
  comment: true,
  decideReview: true,
  manageMembers: true,
  createShareLink: true,
};

const mapWith = (title: string) => ({
  version: 1 as const,
  nodes: [
    {
      id: "work-1",
      parentId: null,
      kind: "work" as const,
      title,
      memo: "메모",
      status: "draft" as const,
      color: "violet" as const,
      x: null,
      y: null,
      collapsed: false,
    },
  ],
  relations: [],
});

function snapshot(
  revision: number,
  document: ReturnType<typeof mapWith>,
): StudioProjectDocumentSnapshot<"story-structure-map"> {
  return {
    ownerId: "owner-a",
    projectId: "project-1",
    revision,
    document,
    updatedAt: revision ? "2026-12-17T00:00:00.000Z" : null,
    role: "owner",
    permissions,
  };
}

function createMockClient(handlers: {
  load: () => Promise<StudioProjectDocumentSnapshot<"story-structure-map">>;
  save: (
    kind: StudioProjectDocumentKind,
    baseRevision: number,
    document: ReturnType<typeof mapWith>,
  ) => Promise<StudioProjectDocumentSnapshot<"story-structure-map">>;
}) {
  const load = vi.fn(handlers.load);
  const save = vi.fn(handlers.save);
  const client: StudioProjectPersistenceClient = {
    load: <Kind extends StudioProjectDocumentKind>() =>
      load() as Promise<StudioProjectDocumentSnapshot<Kind>>,
    save: <Kind extends StudioProjectDocumentKind>(
      kind: Kind,
      baseRevision: number,
      document: StudioProjectDocuments[Kind],
    ) =>
      save(
        kind,
        baseRevision,
        document as ReturnType<typeof mapWith>,
      ) as Promise<StudioProjectDocumentSnapshot<Kind>>,
  };
  return { client, load, save };
}

describe("패널 문서 서버 동기화", () => {
  it("서버가 비어 있으면 기기 문서를 올린다", async () => {
    const local = mapWith("밤의 서점");
    const { client, save } = createMockClient({
      load: async () => snapshot(0, { version: 1, nodes: [], relations: [] }),
      save: async (_kind, _base, document) => snapshot(1, document),
    });
    const { result } = renderHook(() =>
      useStudioProjectDocumentSync({
        kind: "story-structure-map",
        ownerId: "owner-a",
        projectId: "project-1",
        document: local,
        onRemoteDocument: vi.fn(),
        client,
      }),
    );
    await waitFor(() => expect(result.current.status).toBe("synced"));
    expect(save).toHaveBeenCalledWith("story-structure-map", 0, local);
  });

  it("기기 문서가 비어 있으면 서버 문서를 적용한다", async () => {
    const server = mapWith("서버 제목");
    const onRemoteDocument = vi.fn();
    const { client, save } = createMockClient({
      load: async () => snapshot(2, server),
      save: async () => snapshot(3, server),
    });
    const { result } = renderHook(() =>
      useStudioProjectDocumentSync({
        kind: "story-structure-map",
        ownerId: "owner-a",
        projectId: "project-1",
        document: { version: 1, nodes: [], relations: [] },
        onRemoteDocument,
        client,
      }),
    );
    await waitFor(() => expect(result.current.status).toBe("synced"));
    expect(onRemoteDocument).toHaveBeenCalledWith(server);
    expect(save).not.toHaveBeenCalled();
  });

  it("둘 다 있고 다르면 충돌로 멈추고 서버 버전을 고를 수 있다", async () => {
    const server = mapWith("서버 제목");
    const onRemoteDocument = vi.fn();
    const { client, save } = createMockClient({
      load: async () => snapshot(2, server),
      save: async () => snapshot(3, server),
    });
    const { result } = renderHook(() =>
      useStudioProjectDocumentSync({
        kind: "story-structure-map",
        ownerId: "owner-a",
        projectId: "project-1",
        document: mapWith("내 제목"),
        onRemoteDocument,
        client,
      }),
    );
    await waitFor(() => expect(result.current.status).toBe("conflict"));
    expect(result.current.conflict?.serverRevision).toBe(2);
    act(() => result.current.resolveConflict("server"));
    expect(onRemoteDocument).toHaveBeenCalledWith(server);
    expect(result.current.status).toBe("synced");
    expect(save).not.toHaveBeenCalled();
  });

  it("저장 중 409를 받으면 최신본과 충돌 선택으로 넘긴다", async () => {
    vi.useFakeTimers();
    try {
      const server = mapWith("서버 제목");
      const latest = snapshot(5, server);
      const { client, save } = createMockClient({
        load: async () => snapshot(2, server),
        save: async () => {
          throw new StudioProjectPersistenceError("conflict", latest);
        },
      });
      const { result, rerender } = renderHook(
        ({ document }) =>
          useStudioProjectDocumentSync({
            kind: "story-structure-map",
            ownerId: "owner-a",
            projectId: "project-1",
            document,
            onRemoteDocument: vi.fn(),
            client,
          }),
        { initialProps: { document: server } },
      );
      await act(async () => {
        await Promise.resolve();
      });
      rerender({ document: mapWith("내 제목") });
      await act(async () => {
        vi.advanceTimersByTime(900);
        await Promise.resolve();
      });
      expect(result.current.status).toBe("conflict");
      expect(result.current.conflict?.serverRevision).toBe(5);
      act(() => result.current.resolveConflict("mine"));
      await act(async () => {
        await Promise.resolve();
      });
      expect(save).toHaveBeenLastCalledWith(
        "story-structure-map",
        5,
        mapWith("내 제목"),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("콘티 기기 문서 보존", () => {
  const blank = emptyStudioStoryContiDocument("project-1");
  const local = { ...blank, scenes: [{ id: "s", episodeId: "ep-1", title: "로컬", body: "원고", cutNotes: "", orderIndex: 0 }] };
  const remote = { ...blank, title: "서버" };
  const contiSnapshot = (revision: number, document = remote) => ({
    ...snapshot(revision, mapWith("unused")), document,
  });
  function setup(revision: number, document = local, apply: () => boolean | void = () => true) {
    const load = vi.fn(async () => contiSnapshot(revision));
    const save = vi.fn(async () => contiSnapshot(revision + 1));
    const client = { load, save } as unknown as StudioProjectPersistenceClient;
    const onRemoteDocument = vi.fn(apply);
    return { load, save, onRemoteDocument, ...renderHook(() =>
      useStudioProjectDocumentSync({ kind: "story-conti", ownerId: "owner-a", projectId: "project-1", document, client, onRemoteDocument }),
    ) };
  }

  it("장면만 작성한 기기 문서는 기존 서버 문서와 충돌로 보존한다", async () => {
    const { result, onRemoteDocument, save } = setup(2);
    await waitFor(() => expect(result.current.status).toBe("conflict"));
    expect(onRemoteDocument).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("장면만 작성한 기기 문서는 서버 첫 저장에서 올린다", async () => {
    const { result, save } = setup(0);
    await waitFor(() => expect(result.current.status).toBe("synced"));
    expect(save).toHaveBeenCalledWith("story-conti", 0, local);
  });

  it("기기 적용이 거절되면 서버 동기화 완료로 표시하지 않는다", async () => {
    const { result, onRemoteDocument, save } = setup(2, blank, () => false);
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(onRemoteDocument).toHaveBeenCalledWith(remote);
    expect(save).not.toHaveBeenCalled();
  });

  it("서버 선택의 기기 적용이 거절되어도 충돌을 유지한다", async () => {
    const { result, onRemoteDocument, save } = setup(2, local, () => false);
    await waitFor(() => expect(result.current.status).toBe("conflict"));
    act(() => result.current.resolveConflict("server"));
    expect(onRemoteDocument).toHaveBeenCalledWith(remote);
    expect(result.current.status).toBe("conflict");
    expect(result.current.conflict?.mine).toEqual(local);
    expect(save).not.toHaveBeenCalled();
  });
});
