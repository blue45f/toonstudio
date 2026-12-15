// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EMPTY_STUDIO_LIVE_CONTEXT,
  StudioLiveCollaborationContext,
  type StudioLiveCollaborationContextValue,
} from "./studio-live-collaboration-context";
import { INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT } from "./studio-live-sync-safety";
import { StudioDraftOperationSyncAssistant, TRANSIENT_SYNC_PROGRESS_HOLD_MS, type StudioDraftOperationSyncAssistantProps } from "../StudioDraftOperationSyncAssistant";
import type { StudioOfflineBranchConflictDetail } from "../offline/branch-merge/studio-offline-branch-runtime";
import { STUDIO_MENUBAR_STATUS_SLOT_REFS } from "../studio-shell/studio-menubar-status-slot";

function renderAssistant(
  liveOverrides: Partial<StudioLiveCollaborationContextValue> = {},
  props: Partial<StudioDraftOperationSyncAssistantProps> = {},
  menubar = false,
) {
  const onOpenVersions = vi.fn();
  const onExportBackup = vi.fn(() => Promise.resolve());
  const value: StudioLiveCollaborationContextValue = {
    ...EMPTY_STUDIO_LIVE_CONTEXT,
    availability: "ready",
    mode: "server",
    serverAvailable: true,
    sync: {
      ...INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT,
      phase: "synced",
      pendingCount: 0,
      persistenceDurability: "durable",
      transportReady: true,
      operationSyncReady: true,
      editsDurablyProtected: true,
      message: "동기화됨",
      mode: "server",
    },
    ...liveOverrides,
  };

  const content = (liveValue: StudioLiveCollaborationContextValue) => (
    <>
      {menubar ? <div ref={STUDIO_MENUBAR_STATUS_SLOT_REFS.sync} /> : null}
      <StudioLiveCollaborationContext.Provider value={liveValue}>
        <StudioDraftOperationSyncAssistant
          serverRevision={7}
          hasServerDocument
          localCheckpointCount={3}
          localRole="leader"
          collaborationSyncPending={false}
          hydrated
          hydrationFailed={false}
          saving={false}
          onOpenVersions={onOpenVersions}
          onExportBackup={onExportBackup}
          {...props}
        />
      </StudioLiveCollaborationContext.Provider>
    </>
  );

  const view = render(content(value));
  return {
    onOpenVersions,
    onExportBackup,
    rerenderLive: (overrides: Partial<StudioLiveCollaborationContextValue>) => {
      view.rerender(content({ ...value, ...overrides }));
    },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioDraftOperationSyncAssistant", () => {
  it("오프라인 충돌만 남은 상태에서도 한 동기화 진입점과 해결 동선을 제공한다", () => {
    const detail: StudioOfflineBranchConflictDetail = { operationId: "operation-a", pageId: "page-a", pageName: "1페이지", targetId: "stroke-a", targetType: "stroke", action: "upsert", code: "target-changed", message: "공유본 변경", canonicalFingerprint: null, canKeepCanonical: true, canReapplyLocal: true, disabledReason: null };
    renderAssistant({ offlineBranch: { workId: "work-a", generation: 1, pendingOperations: 1, conflicts: [detail] } });
    const trigger = screen.getByRole("button", { name: "동기화 상태: 오프라인 변경 1개 검토 필요" });
    expect(screen.getAllByRole("status")).toHaveLength(1);
    fireEvent.click(trigger);
    expect(screen.getByRole("button", { name: "공유본 유지" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "내 변경 다시 적용" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("stays hidden for a healthy, fully acknowledged operation stream", () => {
    renderAssistant();

    expect(screen.queryByRole("button", { name: /동기화 상태/ })).toBeNull();
  });

  it("클릭 직후 650ms 안에 끝나는 일시적 '1개 변경 동기화 중' 깜빡임을 억제하고 지연될 때만 표시한다", () => {
    vi.useFakeTimers();
    const { rerenderLive } = renderAssistant({}, {}, true);
    expect(screen.getByRole("button", { name: "동기화 상태: 변경 동기화 완료" })).toBeTruthy();

    // 클릭·스트로크 직후 pendingCount=1, phase="syncing" 전이 시 즉시 깜빡이지 않는다.
    rerenderLive({
      sync: {
        ...INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT,
        phase: "syncing",
        pendingCount: 1,
        persistenceDurability: "durable",
        transportReady: true,
        operationSyncReady: true,
        editsDurablyProtected: true,
        message: "동기화 중",
        mode: "server",
      },
    });
    expect(screen.getByRole("button", { name: "동기화 상태: 변경 동기화 완료" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /1개 변경 동기화 중/ })).toBeNull();

    // 650ms 이상 실제로 지연될 때만 진행 칩을 표시한다.
    act(() => {
      vi.advanceTimersByTime(TRANSIENT_SYNC_PROGRESS_HOLD_MS);
    });
    expect(screen.getByRole("button", { name: "동기화 상태: 1개 변경 동기화 중" })).toBeTruthy();
    vi.useRealTimers();
  });

  it("메뉴바 상태 창에서 서버 승인과 기기 복구 저장소 보호를 함께 확인한다", () => {
    renderAssistant({}, {}, true);

    fireEvent.click(screen.getByRole("button", {
      name: "동기화 상태: 변경 동기화 완료",
    }));

    const dialog = screen.getByRole("dialog", { name: "기기·서버 동기화" });
    expect(within(dialog).getAllByText("팀 서버와 이 기기의 복구 저장소에 원고를 보호해요.").length)
      .toBeGreaterThan(0);
  });

  it("서버만 승인된 경우 기기 복구 저장소까지 보호됐다고 표시하지 않는다", () => {
    renderAssistant({
      sync: {
        ...INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT,
        phase: "synced",
        pendingCount: 0,
        persistenceDurability: "degraded",
        transportReady: true,
        operationSyncReady: true,
        editsDurablyProtected: true,
        message: "서버 동기화됨",
        mode: "server",
      },
    }, {}, true);

    fireEvent.click(screen.getByRole("button", {
      name: "동기화 상태: 변경 동기화 완료",
    }));

    const dialog = screen.getByRole("dialog", { name: "기기·서버 동기화" });
    expect(within(dialog).queryByText("팀 서버와 이 기기의 복구 저장소에 원고를 보호해요."))
      .toBeNull();
    expect(within(dialog).getAllByText("새 변경을 팀 서버에 모두 반영했어요.").length)
      .toBeGreaterThan(0);
  });

  it("shows durable offline work and retries through the existing live authority", () => {
    const retryServer = vi.fn();
    renderAssistant({
      availability: "error",
      serverAvailable: false,
      retryServer,
      sync: {
        ...INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT,
        phase: "offline-queued",
        pendingCount: 3,
        persistenceDurability: "durable",
        transportReady: false,
        operationSyncReady: true,
        editsDurablyProtected: true,
        message: "서버 연결 대기",
        mode: "server",
      },
    }, { localCheckpointCount: 0 });

    fireEvent.click(screen.getByRole("button", {
      name: "동기화 상태: 오프라인 · 변경 3건 전송 대기",
    }));

    expect(screen.getByRole("dialog", { name: "기기·서버 동기화" })).not.toBeNull();
    expect(screen.getByText("이 탭이 원고의 기기 복구 저장을 담당해요.")).toBeTruthy();
    expect(screen.getAllByText(/협업 변경 3건이 이 기기의 전송 대기열에 저장됐어요/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/아직 팀 서버에 반영되지 않았어요/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "서버 연결 다시 확인" }));
    expect(retryServer).toHaveBeenCalledTimes(1);
  });

  it("exports rejected local changes before offering destructive reload behavior", async () => {
    const exportRecovery = vi.fn(() => Promise.resolve());
    const actions = renderAssistant({
      exportRecovery,
      recovery: {
        vaultId: "vault-1",
        updateCount: 2,
        exportAvailable: true,
        exported: false,
        message: "복구 필요",
      },
      sync: {
        ...INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT,
        phase: "recovery-required",
        pendingCount: 2,
        persistenceDurability: "durable",
        transportReady: false,
        operationSyncReady: false,
        editsDurablyProtected: false,
        message: "복구 필요",
        mode: "server",
      },
    });

    fireEvent.click(screen.getByRole("button", {
      name: "동기화 상태: 로컬 변경 복구 필요",
    }));
    fireEvent.click(screen.getByRole("button", { name: "로컬 변경 복구 파일" }));

    await waitFor(() => expect(exportRecovery).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: /서버 원고 다시/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "버전·복구 확인" }));
    expect(actions.onOpenVersions).toHaveBeenCalledTimes(1);
  });

  it("closes with Escape and restores focus to the attention trigger", () => {
    renderAssistant({
      sync: {
        ...INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT,
        phase: "retrying",
        pendingCount: 1,
        persistenceDurability: "durable",
        transportReady: false,
        operationSyncReady: true,
        editsDurablyProtected: true,
        message: "재연결 중",
        mode: "server",
      },
    });
    const trigger = screen.getByRole("button", {
      name: "동기화 상태: 재연결 중 · 1개 대기",
    });
    fireEvent.click(trigger);

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: "기기·서버 동기화" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});


describe("열린 부유 동기화 창의 늦은 충돌", () => {
  const floatingModes = [
    ["모바일 몰입", { mobileImmersive: true }],
    ["캔버스만 보기", { canvasOnlyMode: true }],
  ] as const;
  const detail: StudioOfflineBranchConflictDetail = {
    operationId: "operation-a", pageId: "page-a", pageName: "1페이지", targetId: "stroke-a",
    targetType: "stroke", action: "upsert", code: "target-changed", message: "공유본 변경",
    canonicalFingerprint: "fp1:1111111111111111", canKeepCanonical: true, canReapplyLocal: true,
    disabledReason: null,
  };
  const scope = { workId: "work-a", generation: 1, pendingOperations: 1, conflicts: [] };

  it.each(floatingModes)("%s는 같은 세대의 충돌 0→1→0 뒤 완료 안내와 초점을 유지하고 명시적으로 닫힌다", async (_name, props) => {
    let finish: () => void = () => undefined;
    const decision = new Promise<void>((resolve) => { finish = resolve; });
    const resolveOfflineConflict = vi.fn(() => decision);
    const view = renderAssistant({ offlineBranch: scope, resolveOfflineConflict }, props, true);
    const trigger = screen.getByRole("button", { name: /동기화 상태:/ });
    expect(trigger.getAttribute("data-studio-operation-sync-trigger")).toBe("floating");
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog")).toBeTruthy();
    view.rerenderLive({ offlineBranch: { ...scope, conflicts: [detail] } });
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "공유본 유지" }));
    expect(resolveOfflineConflict).toHaveBeenCalledExactlyOnceWith({
      operationId: detail.operationId, action: "keep-canonical",
      expectedCanonicalFingerprint: detail.canonicalFingerprint,
    });
    view.rerenderLive({ offlineBranch: { ...scope, pendingOperations: 0 } });
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(within(dialog).getByText("선택 저장 중…")).toBeTruthy();
    await act(async () => { finish(); await decision; });
    expect(within(dialog).getByText(/공유본 유지 결정을 저장했어요/)).toBeTruthy();
    const section = dialog.querySelector("[data-studio-offline-conflict-resolution]");
    expect(section).not.toBeNull();
    expect(document.activeElement).toBe(section);
    fireEvent.click(within(dialog).getByRole("button", { name: "기기·서버 동기화 닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: /동기화 상태:/ })).toBeNull();
  });

  it.each([
    ["원고", { ...scope, workId: "work-b" }],
    ["세대", { ...scope, generation: 2 }],
  ] as const)("%s 교체는 이전 충돌 검토 창을 닫고 새 창에 유지 상태를 넘기지 않는다", (_name, nextScope) => {
    const view = renderAssistant({ offlineBranch: { ...scope, conflicts: [detail] } }, { mobileImmersive: true }, true);
    fireEvent.click(screen.getByRole("button", { name: /동기화 상태:/ }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    view.rerenderLive({ offlineBranch: nextScope });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /동기화 상태:/ }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    view.rerenderLive({ offlineBranch: { ...nextScope, pendingOperations: 0 } });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: /동기화 상태:/ })).toBeNull();
  });

  it.each(floatingModes)("%s는 충돌을 본 적이 없으면 정상 동기화 뒤 기존처럼 자동으로 닫힌다", (_name, props) => {
    const view = renderAssistant({ offlineBranch: scope }, props, true);
    const trigger = screen.getByRole("button", { name: /동기화 상태:/ });
    expect(trigger.getAttribute("data-studio-operation-sync-trigger")).toBe("floating");
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog")).toBeTruthy();
    view.rerenderLive({ offlineBranch: { ...scope, pendingOperations: 0 } });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: /동기화 상태:/ })).toBeNull();
  });
});


describe("동기화 패널 조작 안전성", () => {
  const retrying = {
    sync: {
      ...INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT,
      phase: "retrying" as const,
      pendingCount: 1,
      persistenceDurability: "durable" as const,
      operationSyncReady: true,
      editsDurablyProtected: true,
      mode: "server" as const,
    },
  };

  it("패널을 열면 키보드 초점을 캔버스에서 상세 영역으로 옮긴다", () => {
    renderAssistant(retrying);
    fireEvent.click(screen.getByRole("button", { name: /동기화 상태:/ }));
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
  });

  it("백업 생성 중 중복 클릭을 막고 완료 후 다시 실행할 수 있다", async () => {
    let finish: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const onExportBackup = vi.fn(() => pending);
    renderAssistant(retrying, { onExportBackup });
    fireEvent.click(screen.getByRole("button", { name: /동기화 상태:/ }));
    const backup = screen.getByRole("button", { name: "프로젝트 백업" });
    fireEvent.click(backup);
    fireEvent.click(backup);
    expect(onExportBackup).toHaveBeenCalledTimes(1);
    expect(backup.getAttribute("aria-busy")).toBe("true");
    expect(backup.textContent).toContain("백업 파일 만드는 중");
    finish();
    await waitFor(() => expect(backup.getAttribute("aria-busy")).toBe("false"));
    fireEvent.click(backup);
    await waitFor(() => expect(onExportBackup).toHaveBeenCalledTimes(2));
  });

  it("백업 오류를 숨기지 않고 재시도 가능한 상태로 돌아간다", async () => {
    const onExportBackup = vi.fn()
      .mockRejectedValueOnce(new Error("백업 저장 공간이 부족합니다."))
      .mockResolvedValueOnce(undefined);
    renderAssistant(retrying, { onExportBackup });
    fireEvent.click(screen.getByRole("button", { name: /동기화 상태:/ }));
    fireEvent.click(screen.getByRole("button", { name: "프로젝트 백업" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("저장 공간"));
    fireEvent.click(screen.getByRole("button", { name: "프로젝트 백업" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(onExportBackup).toHaveBeenCalledTimes(2);
  });

  it("로컬 탭의 복구 저장 담당을 서버 승인과 분리해 안내한다", () => {
    renderAssistant({ ...retrying, mode: "local", sync: { ...retrying.sync, mode: "local" } }, {
      localRole: "follower", mobileImmersive: true,
    });
    fireEvent.click(screen.getByRole("button", { name: /동기화 상태:/ }));
    expect(screen.getByText("먼저 연 다른 탭이 이 기기의 복구 저장을 맡고 있어요.")).toBeTruthy();
    expect(screen.getByText("이 기기 탭 연결")).toBeTruthy();
  });
});
