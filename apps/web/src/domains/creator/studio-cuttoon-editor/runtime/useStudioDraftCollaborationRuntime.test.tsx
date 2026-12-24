// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioDraftCollaborationRuntime } from "./useStudioDraftCollaborationRuntime";

const service = vi.hoisted(() => ({ provision: vi.fn(), request: vi.fn(() => ({ intent: "share-link" })) }));
vi.mock("../../workspace/draft-collaboration", () => ({
  consumeStudioDraftCollaborationProvisionAttempt: () => ({ allowed: true, next: null, retryAfterMs: 0 }),
  createStudioDraftCollaborationProvisionRequest: service.request,
  loadOrCreateStudioDraftCollaborationIdentity: async () => ({ draftDocumentId: "draft-1" }),
}));
vi.mock("../../workspace/creator-draft-collaboration-client", () => ({ provisionCreatorDraftCollaborationRoom: service.provision }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

/** 그림 한 장이 `pictureBytes`자인 저장 전 원고를 공유한다. */
async function share(pictureBytes: number) {
  const project = { pagesList: [{ elements: [{ type: "image", src: `data:image/png;base64,${"A".repeat(pictureBytes)}` }] }] };
  const { result } = renderHook(() => useStudioDraftCollaborationRuntime({
    announce: vi.fn(), autosaveKey: "draft", getProjectSnapshot: () => project, liveRoomQueryParam: null, reportError: vi.fn(), studioAuthUserId: "owner", workId: null,
  }));
  await waitFor(() => expect(result.current.draftCollaboration?.status).toBe("local"));
  await act(async () => { await result.current.requestStudioDraftCollaborationShare(); });
  return result.current.draftCollaboration;
}

describe("저장 전 원고의 공유", () => {
  it("서버에 저장할 수 없는 크기면 작업실을 만들지 않고 까닭을 알린다", async () => {
    const readiness = await share(16 * 1024 * 1024);
    expect(readiness).toMatchObject({ status: "error", message: expect.stringContaining("16.1MB 이상이라 서버 저장 한도 15MB") });
    expect(service.request).not.toHaveBeenCalled();
    expect(service.provision).not.toHaveBeenCalled();
  });

  it("저장할 수 있는 크기면 작업실을 만든다", async () => {
    service.provision.mockResolvedValue({ provisionalWorkId: "work-1" });
    expect(await share(1024)).toMatchObject({ status: "ready", room: { provisionalWorkId: "work-1" } });
    expect(service.provision).toHaveBeenCalledOnce();
  });
});
