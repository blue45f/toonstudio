import { describe, expect, it } from "vitest";

import {
  buildStudioDraftSaveDiagnostics,
  extractStudioDraftSaveError,
  formatStudioDraftSaveInterval,
  formatStudioDraftSaveTime,
  isStudioDraftSaveConflictMessage,
  resolveStudioDraftSaveCenter,
  resolveStudioDraftServerRevision,
  resolveStudioDraftServerSavedAt,
  type StudioDraftSaveCenterInput,
} from "../workspace/draft-save-center-model";

function input(overrides: Partial<StudioDraftSaveCenterInput> = {}): StudioDraftSaveCenterInput {
  return {
    isOnline: true,
    hydrated: true,
    hydrationFailed: false,
    metadataRequired: false,
    saving: false,
    deferredSave: false,
    collaborationLocked: false,
    collaborationSyncPending: false,
    localRole: "leader",
    localBasis: "web-lock",
    localSaveSignal: null,
    storageSignal: null,
    hasServerDocument: true,
    serverRevision: 12,
    checkpointCount: 2,
    versionCount: 4,
    lastServerSaveAt: null,
    serverSaveError: null,
    serverRevisionLoading: false,
    serverRevisionError: null,
    ...overrides,
  };
}

const failedStorageSignal = {
  level: "failed" as const,
  title: "OPFS 쓰기 실패",
  detail: "저장 공간을 확인하세요.",
  at: 1,
};

describe("resolveStudioDraftSaveCenter", () => {
  it("오프라인 사본을 확인하는 동안 저장 완료나 불러오기 실패를 표시하지 않는다", () => {
    const cold = input({ isOnline: false, hydrated: false, hydrationFailed: true, offlinePreviewPhase: "checking" });
    expect(resolveStudioDraftSaveCenter(cold)).toMatchObject({
      phase: "loading", tone: "progress", compactLabel: "기기 사본 확인 중",
      saveActionLabel: "기기 사본 확인 중", saveActionDisabled: true,
      server: { title: "오프라인" }, device: { title: "기기 사본 확인 중" },
    });
    expect(resolveStudioDraftSaveCenter(cold, (_ko, en) => en).compactLabel).toBe("Checking the on-device copy");
    expect(resolveStudioDraftSaveCenter({ ...cold, isOnline: true }).phase).toBe("load-risk");
  });

  it("확인한 오프라인 기기 사본을 읽기 전용으로 안내하고 서버 저장은 계속 잠근다", () => {
    const coldDraft = input({ isOnline: false, hydrated: false, hydrationFailed: true, offlinePreviewPhase: "visible" });
    const status = resolveStudioDraftSaveCenter(coldDraft);
    expect(status).toMatchObject({
      phase: "offline", compactLabel: "읽기 전용", saveActionDisabled: true,
      device: { title: "기기에 저장된 원고" }, server: { title: "오프라인" },
    });
    expect(resolveStudioDraftSaveCenter({ ...coldDraft, offlinePreviewPhase: undefined })).toMatchObject({
      phase: "load-risk", primaryAction: "versions", saveActionLabel: "버전·복구 열기",
    });
    const english = resolveStudioDraftSaveCenter(coldDraft, (_ko, en) => en);
    expect(english).toMatchObject({
      compactLabel: "Read-only", headline: "On-device manuscript", saveActionLabel: "Read-only",
      device: { detail: "The saved copy is open in read-only mode." }, server: { title: "Offline" },
    });
    const storageFailure = { level: "failed", title: "기기 저장 실패", at: 10 } as const;
    expect(resolveStudioDraftSaveCenter({ ...coldDraft, storageSignal: storageFailure })).toMatchObject({
      phase: "local-risk", primaryAction: "save", saveActionLabel: "읽기 전용", saveActionDisabled: true,
    });
    expect(resolveStudioDraftSaveCenter({ ...coldDraft, isOnline: true }).phase).toBe("load-risk");
  });

  it("keeps device recovery and server revision as separate saved authorities", () => {
    const model = resolveStudioDraftSaveCenter(input());

    expect(model.phase).toBe("saved");
    expect(model.compactLabel).toBe("서버 저장 기록 확인");
    expect(model.device.title).toBe("이 기기 자동 저장");
    expect(model.server.title).toBe("서버 저장 기록 #12");
  });

  it("blocks save while the existing document is still hydrating", () => {
    const model = resolveStudioDraftSaveCenter(input({ hydrated: false }));

    expect(model.phase).toBe("loading");
    expect(model.compactLabel).toBe("원고 불러오는 중");
    expect(model.saveActionDisabled).toBe(true);
    expect(model.server.title).toBe("원고 불러오는 중");
  });

  it("routes a hydration failure to preserved versions instead of saving an empty document", () => {
    const model = resolveStudioDraftSaveCenter(input({
      hydrated: false,
      hydrationFailed: true,
    }));

    expect(model.phase).toBe("load-risk");
    expect(model.primaryAction).toBe("versions");
    expect(model.saveActionLabel).toBe("버전·복구 열기");
    expect(model.saveActionDisabled).toBe(false);
  });

  it("continues the exact pending draft after required metadata is entered", () => {
    const model = resolveStudioDraftSaveCenter(input({ metadataRequired: true }));

    expect(model.phase).toBe("metadata-required");
    expect(model.compactLabel).toBe("저장 정보 입력 필요");
    expect(model.primaryAction).toBe("metadata");
    expect(model.saveActionLabel).toBe("초안 저장 계속");
  });

  it("오프라인에서 쓰기 권한만 있는 원고에 기기 저장이나 서버 저장을 알리지 않는다", () => {
    const model = resolveStudioDraftSaveCenter(input({ isOnline: false }));

    expect(model.phase).toBe("offline");
    expect(model.compactLabel).toBe("오프라인");
    expect(model.ariaLiveMessage).toBe("오프라인. 서버 연결 없이 작업 중이에요");
    expect(model.server.title).toBe("서버는 오프라인");
    expect(model.detail).toBe("인터넷에 연결하면 원고를 서버에 저장할 수 있어요.");
    expect(model.detail).toBe(model.server.detail);
    expect(resolveStudioDraftSaveCenter(input({ isOnline: false }), (_ko, en) => en).detail)
      .toBe("Reconnect to save the manuscript to the server.");
    expect(model.saveActionLabel).toBe("연결 후 저장 예약");
    expect(model.saveActionDisabled).toBe(false);
  });

  it("surfaces a reconnect save intent before an old server revision", () => {
    const model = resolveStudioDraftSaveCenter(input({
      isOnline: false,
      deferredSave: true,
    }));

    expect(model.phase).toBe("queued");
    expect(model.compactLabel).toBe("연결 후 저장 예약");
    expect(model.server.title).toBe("연결 후 서버 저장 예약됨");
  });

  it("promotes local durability failure above online server state", () => {
    const model = resolveStudioDraftSaveCenter(input({
      storageSignal: failedStorageSignal,
    }));

    expect(model.phase).toBe("local-risk");
    expect(model.tone).toBe("danger");
    expect(model.shouldPromoteBackup).toBe(true);
    expect(model.device.detail).toContain("프로젝트 백업");
  });

  it("keeps a save action disabled when local risk overlaps a document lock", () => {
    const model = resolveStudioDraftSaveCenter(input({
      collaborationLocked: true,
      storageSignal: failedStorageSignal,
    }));

    expect(model.phase).toBe("local-risk");
    expect(model.saveActionLabel).toBe("서버 초안 잠김");
    expect(model.saveActionDisabled).toBe(true);
  });

  it("keeps a save action disabled when local risk overlaps hydration", () => {
    const model = resolveStudioDraftSaveCenter(input({
      hydrated: false,
      storageSignal: failedStorageSignal,
    }));

    expect(model.phase).toBe("local-risk");
    expect(model.saveActionLabel).toBe("원고 불러오는 중");
    expect(model.saveActionDisabled).toBe(true);
  });

  it("routes a revision conflict to comparison instead of blind retry", () => {
    const model = resolveStudioDraftSaveCenter(input({
      serverSaveError: "다른 팀원이 먼저 저장했습니다. 최신 공동 문서를 다시 불러와 주세요.",
    }));

    expect(model.phase).toBe("server-risk");
    expect(model.compactLabel).toBe("저장 충돌 확인");
    expect(model.server.title).toBe("저장 충돌을 검토해 주세요");
    expect(model.primaryAction).toBe("versions");
    expect(model.saveActionLabel).toBe("버전 비교·복원");
  });

  it("keeps conflict recovery non-destructive even when local durability also fails", () => {
    const model = resolveStudioDraftSaveCenter(input({
      storageSignal: failedStorageSignal,
      serverSaveError: "다른 팀원이 먼저 저장했습니다. 최신 공동 문서를 다시 불러와 주세요.",
    }));

    expect(model.phase).toBe("local-risk");
    expect(model.primaryAction).toBe("versions");
    expect(model.saveActionLabel).toBe("버전 비교·복원");
  });

  it("blocks save actions while the collaboration document is locked", () => {
    const model = resolveStudioDraftSaveCenter(input({ collaborationLocked: true }));

    expect(model.phase).toBe("blocked");
    expect(model.saveActionDisabled).toBe(true);
    expect(model.saveActionLabel).toBe("서버 초안 잠김");
  });

  it("keeps local checkpoints available before the first server revision", () => {
    const model = resolveStudioDraftSaveCenter(input({
      hasServerDocument: false,
      serverRevision: null,
      checkpointCount: 0,
      versionCount: 0,
    }));

    expect(model.phase).toBe("local-only");
    expect(model.compactLabel).toBe("서버 저장 전");
    expect(model.headline).toBe("기기 자동 저장과 계정 저장은 별개예요");
    expect(model.server.title).toBe("아직 서버에 저장하지 않았어요");
    expect(model.detail).toContain("지금 서버에 저장");
    expect(model.detail).toContain("기기 저장 여부는 기기 저장 상태에서 확인하세요");
    expect(model.detail).toContain("다른 기기에서도 원고를 열려면");
    expect(model.saveActionLabel).toBe("지금 서버에 저장");
    expect(model.canOpenVersions).toBe(true);
  });

  it("기존 서버 문서의 기록 조회 중에는 첫 저장이 없는 문서로 안내하지 않는다", () => {
    const model = resolveStudioDraftSaveCenter(input({
      hasServerDocument: true,
      serverRevision: null,
      serverRevisionLoading: true,
    }));

    expect(model.phase).toBe("local-only");
    expect(model.compactLabel).toBe("서버 저장 기록 확인 중");
    expect(model.detail).not.toContain("첫 저장");
    expect(model.server.title).toBe("서버 초안 연결됨");
    expect(model.saveActionLabel).toBe("지금 서버에 저장");
  });

  it("서버 기록 조회가 끝나도 기록이 없으면 계속 조회 중이라고 안내하지 않는다", () => {
    const model = resolveStudioDraftSaveCenter(input({
      hasServerDocument: true,
      serverRevision: null,
      serverRevisionLoading: false,
      serverRevisionError: "서버 기록을 불러오지 못했습니다.",
    }));

    expect(model.compactLabel).toBe("서버 저장 기록 확인 필요");
    expect(model.headline).toContain("아직 확인하지 못했어요");
    expect(model.detail).not.toContain("첫 저장");
    expect(model.saveActionDisabled).toBe(false);
  });
});

describe("draft save helpers", () => {
  it("selects the highest valid server revision", () => {
    expect(resolveStudioDraftServerRevision([undefined, 4, 9, -1, 2.5, 7])).toBe(9);
  });

  it("uses the newest trustworthy server timestamp", () => {
    expect(resolveStudioDraftServerSavedAt({
      sharedUpdatedAt: "2026-09-09T01:00:00.000Z",
      revisions: [
        { createdAt: "2026-09-09T02:00:00.000Z" },
        { createdAt: "not-a-date" },
      ],
      observedAt: Date.parse("2026-09-09T03:00:00.000Z"),
    })).toBe(Date.parse("2026-09-09T03:00:00.000Z"));
  });

  it("filters unrelated global errors and keeps save-specific errors including 503/network/409", () => {
    expect(extractStudioDraftSaveError("PSD 내보내기에 실패했습니다.")).toBeNull();
    expect(extractStudioDraftSaveError("서버 초안 저장에 실패했습니다.")).toBe(
      "서버 초안 저장에 실패했습니다.",
    );
    expect(extractStudioDraftSaveError("503 Service Unavailable")).toBe("503 Service Unavailable");
    expect(extractStudioDraftSaveError("네트워크 연결이 끊어졌습니다.")).toBe("네트워크 연결이 끊어졌습니다.");
    expect(extractStudioDraftSaveError("HTTP 409 Conflict")).toBe("HTTP 409 Conflict");
    expect(isStudioDraftSaveConflictMessage("HTTP 409 Conflict")).toBe(true);
    expect(isStudioDraftSaveConflictMessage("503 Service Unavailable")).toBe(false);
  });

  it("formats relative save time and autosave intervals", () => {
    const now = Date.parse("2026-09-09T03:00:00.000Z");
    expect(formatStudioDraftSaveTime(now - 30_000, now)).toBe("방금");
    expect(formatStudioDraftSaveTime(now - 5 * 60_000, now)).toBe("5분 전");
    expect(formatStudioDraftSaveInterval(45_000)).toBe("45초");
  });

  it("produces content-free diagnostics for support", () => {
    const state = input({ deferredSave: true, isOnline: false });
    const model = resolveStudioDraftSaveCenter(state);
    const diagnostics = buildStudioDraftSaveDiagnostics(
      state,
      model,
      Date.parse("2026-09-09T03:00:00.000Z"),
    );

    expect(diagnostics).toContain("phase=queued");
    expect(diagnostics).toContain("hydrated=true");
    expect(diagnostics).toContain("checkpointCount=2");
    expect(diagnostics).toContain("serverRevision=12");
    expect(diagnostics).not.toContain("title=");
    expect(diagnostics).not.toContain("document=");
  });
});


describe("plain-language save and recovery explanations", () => {
  it.each([
    {},
    { hydrated: false },
    { hydrationFailed: true },
    { localRole: "follower" as const },
    { collaborationLocked: true },
    { metadataRequired: true },
    { saving: true },
    { isOnline: false },
    { collaborationSyncPending: true },
    { hasServerDocument: false, serverRevision: null },
    { hasServerDocument: true, serverRevision: null, serverRevisionLoading: true },
    { localRole: null, hasServerDocument: false, serverRevision: null },
  ])("keeps technical terms in diagnostics rather than the explanation: %j", (overrides) => {
    const model = resolveStudioDraftSaveCenter(input(overrides));
    expect(`${model.compactLabel} ${model.headline} ${model.detail}`).not.toMatch(/revision|체크포인트|하이드레이션|내구|권위|좌표/iu);
    expect(`${model.device.detail} ${model.server.detail}`).not.toMatch(/revision|체크포인트|하이드레이션|내구|권위|좌표/iu);
    expect(model.device.detail.length).toBeGreaterThan(0);
    expect(model.server.detail.length).toBeGreaterThan(0);
  });
});
