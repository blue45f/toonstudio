// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useI18n } from "@/shared/lib/i18n";

import { studioCanvasInputBusy, studioCanvasInputStatus } from "./studio-canvas-input-status";
import { StudioCanvasInputNotice } from "./StudioCanvasInputNotice";

const ready = {
  saving: false, documentReloadRequired: false, sourceHydrationPending: false, workHydrationFailed: false,
  collaborationDocumentUnavailable: false, initialRecoveryBlocked: false, autosaveCheckFailed: false,
  hasAutosave: false, collaborationDocumentLocked: false, collaborationOperationSyncPending: false, reviewLocked: false, follower: false,
};
afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

describe("원고 입력 안내", () => {
  it("복구 확인의 시작·완료 사이에만 대기 사유를 표시한다", () => {
    const state = studioCanvasInputStatus({ ...ready, initialRecoveryBlocked: true });
    const view = render(<StudioCanvasInputNotice id="notice" status={state} />);
    expect(studioCanvasInputBusy(state)).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("저장된 원고를 확인");
    view.rerender(<StudioCanvasInputNotice id="notice" status={studioCanvasInputStatus(ready)} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(studioCanvasInputBusy(studioCanvasInputStatus(ready))).toBe(false);
  });

  it("저장소 확인 실패에는 일반 브라우저로 다시 여는 방법과 데이터 보존을 안내한다", () => {
    const state = studioCanvasInputStatus({ ...ready, initialRecoveryBlocked: true, autosaveCheckFailed: true });
    expect(state).toBe("recovery-error");
    render(<StudioCanvasInputNotice id="notice" status={state} />);
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("시크릿 모드나 앱 내 브라우저");
    expect(notice.textContent).toContain("기존 원고를 저장했던 일반 창");
    expect(notice.textContent).toContain("사이트 데이터는 지우지 마세요");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("영어 안내도 저장소 제한 가능성과 원고 보존 방법을 설명한다", () => {
    useI18n.getState().setLang("en");
    render(<StudioCanvasInputNotice id="notice" status="recovery-error" />);
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("Private or in-app browsers may restrict storage");
    expect(notice.textContent).toContain("regular browser window where you saved the manuscript");
    expect(notice.textContent).toContain("do not clear site data");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("편집자의 동기화 대기는 재연결을 안내하고 입력을 허용하면 안내를 닫는다", () => {
    const syncing = studioCanvasInputStatus({ ...ready, collaborationDocumentLocked: true, collaborationOperationSyncPending: true });
    const view = render(<StudioCanvasInputNotice id="notice" status={syncing} />);
    expect(screen.getByRole("status").textContent).toContain("다시 연결해 주세요");
    expect(screen.getByRole("status").textContent).not.toContain("편집 권한");
    // 로컬 새 원고에서는 실시간 채널이 준비 중이어도 기기 작화를 허용한다.
    const local = studioCanvasInputStatus({ ...ready, collaborationOperationSyncPending: true });
    expect(local).toBe("ready");
    view.rerender(<StudioCanvasInputNotice id="notice" status={local} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each([
    [{ sourceHydrationPending: true }, "loading", true],
    [{ sourceHydrationPending: true, workHydrationFailed: true }, "source-error", false],
    [{ saving: true }, "saving", true],
    [{ initialRecoveryBlocked: true, hasAutosave: true }, "recovery-choice", false],
    [{ initialRecoveryBlocked: true, autosaveCheckFailed: true }, "recovery-error", false],
    [{ collaborationDocumentUnavailable: true }, "unavailable", false],
    [{ collaborationDocumentLocked: true }, "read-only", false],
    [{ collaborationDocumentLocked: true, collaborationOperationSyncPending: true }, "syncing", true],
    [{ collaborationDocumentLocked: true, collaborationOperationSyncPending: true, reviewLocked: true }, "review", false],
    [{ collaborationDocumentLocked: true, reviewLocked: true }, "read-only", false],
    [{ reviewLocked: true }, "review", false], [{ follower: true }, "follower", false],
    [{ documentReloadRequired: true, saving: true }, "reload", false],
  ] as const)("%o 입력 상태에서는 %s 사유를 설명한다", (conditions, expected, busy) => {
    const state = studioCanvasInputStatus({ ...ready, ...conditions });
    expect(state).toBe(expected);
    expect(studioCanvasInputBusy(state)).toBe(busy);
    render(<StudioCanvasInputNotice status={state} id="source-state" />);
    expect(screen.getByRole("status").id).toBe("source-state");
    expect(screen.getByRole("status").textContent).not.toBe("");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
