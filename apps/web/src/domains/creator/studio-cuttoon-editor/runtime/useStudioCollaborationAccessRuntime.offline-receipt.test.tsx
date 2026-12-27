// @vitest-environment jsdom

import { useRef, useState } from "react";

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioWorkAssetHydrator } from "../../project/work-asset-hydrator";
import { useStudioCollaborationAccessRuntime } from "./useStudioCollaborationAccessRuntime";

import type { StudioCrdtDocument } from "../../live/studio-crdt-document";
import type { StudioCrdtSceneGraphRuntime } from "../../live/StudioLiveCollaborationProvider";
import type { StudioWorkAssetSceneReference } from "../../project/work-asset-render-projection";
import type { StudioSharedDocument } from "../../workspace/shared-document-client";

const mocks = vi.hoisted(() => ({
  readOfflineOwnerReceipt: vi.fn(async () => null),
}));

vi.mock("../../offline/studio-offline-owner-receipt", () => ({
  readOfflineOwnerReceipt: mocks.readOfflineOwnerReceipt,
}));

function ownerDocument(revision: number): StudioSharedDocument {
  return {
    workId: "work-owner-1",
    role: "owner",
    status: "active",
    capabilities: { view: true, edit: true },
    access: "edit",
    revision,
    crdtServerSequence: "1",
    updatedAt: "2026-10-02T00:00:00.000Z",
    document: {
      titleId: null,
      title: "내 작품",
      description: "",
      cover: "",
      tags: [],
      format: "cuttoon",
      pages: [],
      doc: {},
      status: "draft",
      seriesId: null,
      episodeNo: null,
      challengeId: null,
      remixFromId: null,
    },
  };
}

describe("useStudioCollaborationAccessRuntime offline owner receipt refresh", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("refreshes the offline owner receipt when sharedDocument revision advances after save", () => {
    const { result } = renderHook(() => {
      const [, setLimitExceeded] = useState(false);
      const [, setReferences] = useState<StudioWorkAssetSceneReference[]>([]);
      const documentRef = useRef<StudioCrdtDocument | null>(null);
      const sceneRuntimeRef = useRef<StudioCrdtSceneGraphRuntime | null>(null);
      return useStudioCollaborationAccessRuntime({
        draftCollaboration: null,
        instantWorkId: "instant-owner-1",
        liveInviteRole: null,
        liveRoomQueryParam: null,
        remixId: null,
        sessionDisplayName: "작가",
        setStudioWorkAssetLimitExceeded: setLimitExceeded,
        setStudioWorkAssetReferences: setReferences,
        studioAuthUserId: "user-owner",
        studioCrdtDocument: null,
        studioCrdtDocumentRef: documentRef,
        studioCrdtReconciledDocument: null,
        studioCrdtSceneRuntimeRef: sceneRuntimeRef,
        studioWorkAssetHydrator: new StudioWorkAssetHydrator(null),
        workId: "work-owner-1",
      });
    });

    act(() => {
      result.current.setSharedDocumentScope({
        authScopeKey: "user-owner",
        workId: "work-owner-1",
        value: ownerDocument(3),
      });
    });
    expect(mocks.readOfflineOwnerReceipt).not.toHaveBeenCalled();

    act(() => {
      result.current.setSharedDocumentScope({
        authScopeKey: "user-owner",
        workId: "work-owner-1",
        value: ownerDocument(4),
      });
    });
    expect(mocks.readOfflineOwnerReceipt).toHaveBeenCalledTimes(1);
    expect(mocks.readOfflineOwnerReceipt).toHaveBeenCalledWith(
      "work-owner-1",
      expect.any(AbortSignal),
      true,
    );
  });
});
