// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  StudioProjectPersistenceError,
  type StudioProjectDocumentSnapshot,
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

describe("패널 문서 서버 동기화", () => {
  it("서버가 비어 있으면 기기 문서를 올린다", async () => {
    const local = mapWith("밤의 서점");
    const client: StudioProjectPersistenceClient = {
      load: vi.fn(async () => snapshot(0, { version: 1, nodes: [], relations: [] })),
      save: vi.fn(async (_kind, _base, document) =>
        snapshot(1, document as ReturnType<typeof mapWith>),
      ),
    };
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
    expect(client.save).toHaveBeenCalledWith("story-structure-map", 0, local);
  });

  it("기기 문서가 비어 있으면 서버 문서를 적용한다", async () => {
    const server = mapWith("서버 제목");
    const onRemoteDocument = vi.fn();
    const client: StudioProjectPersistenceClient = {
      load: vi.fn(async () => snapshot(2, server)),
      save: vi.fn(async () => snapshot(3, server)),
    };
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
    expect(client.save).not.toHaveBeenCalled();
  });

  it("둘 다 있고 다르면 충돌로 멈추고 서버 버전을 고를 수 있다", async () => {
    const server = mapWith("서버 제목");
    const onRemoteDocument = vi.fn();
    const client: StudioProjectPersistenceClient = {
      load: vi.fn(async () => snapshot(2, server)),
      save: vi.fn(async () => snapshot(3, server)),
    };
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
    expect(client.save).not.toHaveBeenCalled();
  });

  it("저장 중 409를 받으면 최신본과 충돌 선택으로 넘긴다", async () => {
    vi.useFakeTimers();
    try {
      const server = mapWith("서버 제목");
      const latest = snapshot(5, server);
      const client: StudioProjectPersistenceClient = {
        load: vi.fn(async () => snapshot(2, server)),
        save: vi.fn(async () => {
          throw new StudioProjectPersistenceError("conflict", latest);
        }),
      };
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
      expect(client.save).toHaveBeenLastCalledWith(
        "story-structure-map",
        5,
        mapWith("내 제목"),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
