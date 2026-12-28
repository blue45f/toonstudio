// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  appendCanvasOperation,
  createEmptyOperationJournal,
  createJournalCheckpoint,
  type StudioSaveSyncStatus,
} from "../workspace/operation-recovery-coordinator";
import { StudioSaveSyncStatusCenter } from "../StudioSaveSyncStatusCenter";
import {
  createStudioSaveSyncSignalStore,
  resolveSaveSyncStatusFromSignals,
  saveSyncJournalSnapshotFromSignals,
} from "../workspace/save-sync-signals";

import type { StudioConnectivitySnapshot } from "../offline/studio-connectivity";
import { getActiveEditorStatusSlot, getActiveServiceStatusSlot, useEditorStatusSlot, useServiceStatusSlot } from "@/shared/lib/modal-status-slot";
import { useI18n } from "@/shared/lib/i18n-core";

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  Reflect.deleteProperty(globalThis.navigator, "clipboard");
  Reflect.deleteProperty(document, "execCommand");
  vi.restoreAllMocks();
});

function stubClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(globalThis.navigator, "clipboard", {
    value: { writeText },
    configurable: true,
    writable: true,
  });
}

function openAdvancedDiagnostics(): HTMLButtonElement {
  fireEvent.click(screen.getByRole("button", { name: /저장 상태 열기/u }));
  fireEvent.click(screen.getByText("고급 진단 보기"));
  return screen.getByRole("button", { name: "진단 정보 복사" });
}

describe("StudioSaveSyncStatusCenter", () => {
  it("같은 상태 버튼과 숨김 상세 자리를 유지하며 닫기·해제 시 초점과 등록을 정리한다", () => {
    const view = render(<StudioSaveSyncStatusCenter journal={createEmptyOperationJournal("slot-test")} />);
    const slot = getActiveEditorStatusSlot();
    const trigger = screen.getByRole("button", { name: /저장 상태 열기/u });
    expect(slot?.summary.closest("button")).toBe(trigger);
    expect(trigger.getAttribute("aria-describedby")).toBe(slot?.summary.id);
    expect(slot?.element.closest('[role="dialog"]')?.hasAttribute("hidden")).toBe(true);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(trigger);
    expect(getActiveEditorStatusSlot()).toBe(slot);
    expect(slot?.element.closest('[role="dialog"]')?.hasAttribute("hidden")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "저장 상태 닫기" }));
    expect(document.activeElement).toBe(trigger);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(getActiveEditorStatusSlot()).toBe(slot);
    view.unmount();
    expect(getActiveEditorStatusSlot()).toBeNull();
  });

  it("로컬 체크포인트가 있으면 저장 범위를 기기로 표시한다", () => {
    const journal = createJournalCheckpoint(createEmptyOperationJournal("doc-1"), {});
    render(<StudioSaveSyncStatusCenter journal={journal} />);

    expect(screen.getByText("이 기기에 저장됨")).not.toBeNull();
    expect(screen.getByRole("button", { name: "저장 상태 열기: 이 기기에 저장됨" })).not.toBeNull();
  });

  it.each(["opfs-journal", "sqlite-fallback"] as const)("정상 서버 연결과 %s receipt를 서버 저장 확인으로 표시하지 않는다", (authority) => {
    const store = createStudioSaveSyncSignalStore();
    store.reset("guest-local-document");
    store.noteDurability("available");
    store.noteOnline(true);
    store.noteDurableReceipt({ authority, savedAtMs: Date.now(), generation: 1, sequence: 1, revision: 1 });
    const signals = store.getSignals();
    const status = resolveSaveSyncStatusFromSignals(signals);
    expect(status.cloudSyncStatus).toBe("synced");
    const online: StudioConnectivitySnapshot = {
      browserOnline: true,
      serverReachable: true,
      checking: false,
      mode: "online",
      serverAvailable: true,
      localOnly: false,
      lastCheckedAt: Date.now(),
      consecutiveFailures: 0,
    };
    render(
      <StudioSaveSyncStatusCenter
        journal={saveSyncJournalSnapshotFromSignals(signals)}
        statusOverride={status}
        connectivity={online}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "저장 상태 열기: 이 기기에 저장됨" }));
    expect(screen.getByText("최근 작업이 이 기기에 저장됐어요.")).not.toBeNull();
    expect(screen.getByText("이 화면에서는 서버 저장 여부를 확인할 수 없어요.")).not.toBeNull();
    expect(screen.queryByText(/최신 상태로 저장됐어요|자동으로 동기화|서버 동기화를 기다리고/u)).toBeNull();
    fireEvent.click(screen.getByText("고급 진단 보기"));
    expect(screen.getByText("기기 저장", { exact: true }).parentElement).toBe(screen.getByText("로컬 저장 방식").parentElement);
    expect(screen.queryByText("OPFS", { exact: true })).toBeNull();
  });

  it("체크포인트가 없는 새 문서는 저장 기록이 없다고 표시한다", () => {
    render(<StudioSaveSyncStatusCenter journal={createEmptyOperationJournal("new-document")} />);
    fireEvent.click(screen.getByRole("button", { name: "저장 상태 열기: 아직 저장 기록 없음" }));
    expect(screen.getByText("아직 이 기기에 저장된 기록이 없어요.")).not.toBeNull();
    expect(screen.getByText(/아직 만들어진 복구 지점이 없어요/u)).not.toBeNull();
    expect(screen.queryByText(/마지막 복구 지점은/u)).toBeNull();
  });

  it("아직 체크포인트에 반영되지 않은 변경은 기기 저장 중으로 표시한다", () => {
    let journal = createEmptyOperationJournal("doc-1");
    journal = appendCanvasOperation(journal, "stroke", "선화 작화", {});

    render(<StudioSaveSyncStatusCenter journal={journal} />);
    expect(screen.getByText("이 기기에 저장 중")).not.toBeNull();
    expect(screen.queryByText(/서버에 저장하는 중/u)).toBeNull();
  });

  it("makes offline safety explicit", () => {
    const journal = createJournalCheckpoint(createEmptyOperationJournal("doc-1"), {});
    render(<StudioSaveSyncStatusCenter journal={journal} isOnline={false} />);

    expect(screen.getByText("오프라인 · 이 기기에 저장됨")).not.toBeNull();
  });

  it("opens plain-language details and keeps implementation data under advanced diagnostics", () => {
    const onForceCheckpoint = vi.fn();
    let journal = createEmptyOperationJournal("doc-1");
    journal = appendCanvasOperation(journal, "stroke", "스케치", {});

    render(
      <StudioSaveSyncStatusCenter
        journal={journal}
        onForceCheckpoint={onForceCheckpoint}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /저장 상태 열기/u }));

    expect(screen.getByRole("dialog", { name: "저장 상태 상세" })).not.toBeNull();
    expect(screen.getByText("이 기기")).not.toBeNull();
    expect(screen.getByText("서버")).not.toBeNull();
    expect(screen.getByText("복구")).not.toBeNull();
    expect(screen.getByText("이 화면에서는 서버 저장 여부를 확인할 수 없어요.")).not.toBeNull();
    expect(screen.getByText(/최근 변경을 이 기기에 저장하고 있어요/u)).not.toBeNull();
    expect(screen.getByText("고급 진단 보기")).not.toBeNull();
    expect(screen.getByText("로컬 저장 방식")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "복구 지점 만들기" }));
    expect(onForceCheckpoint).toHaveBeenCalledTimes(1);
  });

  it("shows copy success only after the diagnostics actually reach the clipboard", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    stubClipboard(writeText);
    const journal = createEmptyOperationJournal("doc-copy-success");

    render(<StudioSaveSyncStatusCenter journal={journal} />);
    fireEvent.click(openAdvancedDiagnostics());

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "진단 정보를 복사했어요" })
      ).not.toBeNull();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]?.[0]).toContain("doc-copy-success");
  });

  it("reports a blocked clipboard instead of claiming that diagnostics were copied", async () => {
    stubClipboard(() => Promise.reject(new Error("blocked")));
    Object.defineProperty(document, "execCommand", {
      value: () => false,
      configurable: true,
      writable: true,
    });
    const journal = createEmptyOperationJournal("doc-copy-failure");

    render(<StudioSaveSyncStatusCenter journal={journal} />);
    fireEvent.click(openAdvancedDiagnostics());

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "진단 정보를 복사하지 못했어요" })
      ).not.toBeNull();
    });
    expect(screen.queryByText("진단 정보를 복사했어요")).toBeNull();
  });
});
describe("StudioSaveSyncStatusCenter recovery actions (G2)", () => {
  const baseStatus: StudioSaveSyncStatus = {
    documentId: "doc-g2",
    localDurable: true,
    pendingOperationsCount: 0,
    lastSavedAt: 1_700_000_000_000,
    lastCheckpointAt: 1_700_000_000_000,
    cloudSyncStatus: "synced",
    summaryText: "",
  };
  const serverDown: StudioConnectivitySnapshot = {
    browserOnline: true,
    serverReachable: false,
    checking: false,
    mode: "server-unavailable",
    serverAvailable: false,
    localOnly: true,
    lastCheckedAt: 1_700_000_000_000,
    consecutiveFailures: 2,
  };

  it("offers an in-dialog save retry when local durability failed", () => {
    const onRetrySave = vi.fn();
    const journal = createEmptyOperationJournal("doc-g2");
    render(
      <StudioSaveSyncStatusCenter
        journal={journal}
        statusOverride={{ ...baseStatus, localDurable: false }}
        onRetrySave={onRetrySave}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /저장 상태 열기/u }));
    fireEvent.click(screen.getByRole("button", { name: "지금 다시 시도" }));
    expect(onRetrySave).toHaveBeenCalledTimes(1);
  });

  it("연결 준비 안내보다 실제 저장 상태와 복구 행동을 먼저 제공한다", () => {
    render(
      <StudioSaveSyncStatusCenter
        journal={createEmptyOperationJournal("notice-order")}
        statusOverride={{ ...baseStatus, localDurable: false }}
        onRetrySave={vi.fn()}
        onForceCheckpoint={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "저장 상태 열기: 저장 확인 필요" }));
    const slot = getActiveEditorStatusSlot();
    if (!slot) throw new Error("편집기 알림 자리 누락");
    for (const prior of [
      screen.getByText("이 기기"),
      screen.getByText("서버"),
      screen.getByText("복구"),
      screen.getByRole("button", { name: "지금 다시 시도" }),
      screen.getByRole("button", { name: "복구 지점 만들기" }),
    ]) {
      expect(prior.compareDocumentPosition(slot.element) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    }
    expect(slot.element.compareDocumentPosition(screen.getByText("고급 진단 보기"))
      & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it("shows server failure on the pill and offers a connection recheck in the dialog", () => {
    const onRecheckConnection = vi.fn();
    const journal = createEmptyOperationJournal("doc-g2");
    render(
      <StudioSaveSyncStatusCenter
        journal={journal}
        statusOverride={baseStatus}
        connectivity={serverDown}
        onRecheckConnection={onRecheckConnection}
      />
    );

    expect(screen.getByText("서버 연결 안 됨 · 이 기기에 저장됨")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /저장 상태 열기/u }));
    expect(screen.getByText(/서버에 연결할 수 없어요/u)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "연결 다시 확인" }));
    expect(onRecheckConnection).toHaveBeenCalledTimes(1);
  });

  it("shows offline on the pill from connectivity even when the save signal still says synced (C6)", () => {
    const offline: StudioConnectivitySnapshot = {
      browserOnline: false,
      serverReachable: false,
      checking: false,
      mode: "offline",
      serverAvailable: false,
      localOnly: true,
      lastCheckedAt: 1_700_000_000_000,
      consecutiveFailures: 0,
    };
    const journal = createEmptyOperationJournal("doc-g2");
    render(
      <StudioSaveSyncStatusCenter
        journal={journal}
        statusOverride={baseStatus}
        connectivity={offline}
      />
    );

    // 연결 모듈이 오프라인이면 저장 신호가 synced여도 "저장됨"으로 읽히면 안 된다.
    expect(screen.getByText("오프라인 · 이 기기에 저장됨")).not.toBeNull();
    expect(screen.queryByText("저장됨")).toBeNull();
  });

  it("says no checkpoint exists instead of showing an epoch time", () => {
    const journal = createEmptyOperationJournal("doc-g2");
    render(
      <StudioSaveSyncStatusCenter
        journal={journal}
        statusOverride={{ ...baseStatus, lastSavedAt: 0, lastCheckpointAt: 0 }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /저장 상태 열기/u }));
    expect(screen.getByText(/아직 만들어진 복구 지점이 없어요/u)).not.toBeNull();
  });

  it("supports Escape dismissal and outside pointerdown light-dismiss", () => {
    const journal = createEmptyOperationJournal("doc-g2");
    render(<StudioSaveSyncStatusCenter journal={journal} statusOverride={baseStatus} />);

    const trigger = screen.getByRole("button", { name: /저장 상태 열기/u });
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "저장 상태 상세" })).not.toBeNull();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "저장 상태 상세" })).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "저장 상태 상세" })).not.toBeNull();

    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog", { name: "저장 상태 상세" })).toBeNull();
  });

  it("보류 세대 진행률을 서버가 아닌 이 기기 저장 섹션에 표시한다", () => {
    const journal = createEmptyOperationJournal("doc-g2");
    const { rerender } = render(
      <StudioSaveSyncStatusCenter
        journal={journal}
        statusOverride={{ ...baseStatus, pendingOperationsCount: 81, cloudSyncStatus: "pending" }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /저장 상태 열기/u }));
    const progress = screen.getByRole("progressbar", {
      name: "이 기기 저장 대기열 진행률",
    }) as HTMLProgressElement;
    expect(progress.max).toBe(81);
    expect(progress.value).toBe(0);
    expect(screen.getByText("이 기기").closest("section")?.contains(progress)).toBe(true);
    expect(screen.getByText("서버").closest("section")?.contains(progress)).toBe(false);
    expect(screen.queryByText(/서버에 아직 반영되지 않은 변경/u)).toBeNull();

    rerender(
      <StudioSaveSyncStatusCenter
        journal={journal}
        statusOverride={{ ...baseStatus, pendingOperationsCount: 31, cloudSyncStatus: "pending" }}
      />
    );
    expect(progress.max).toBe(81);
    expect(progress.value).toBe(50);

    rerender(
      <StudioSaveSyncStatusCenter
        journal={journal}
        statusOverride={{ ...baseStatus, pendingOperationsCount: 0, cloudSyncStatus: "synced" }}
      />
    );
    expect(screen.queryByRole("progressbar", { name: "이 기기 저장 대기열 진행률" })).toBeNull();
  });
});


function drawingDialog(): HTMLDialogElement {
  const node = document.querySelector<HTMLDialogElement>('[data-studio-drawing-save-dialog="true"]');
  if (!node) throw new Error("drawing save dialog missing");
  node.showModal = vi.fn(() => node.setAttribute("open", ""));
  node.close = vi.fn(() => { node.removeAttribute("open"); node.dispatchEvent(new Event("close")); });
  return node;
}

function PortalledSaveNotice() {
  const editor = useEditorStatusSlot(), active = useServiceStatusSlot();
  if (!editor) return null;
  return createPortal(<span role="status">연결 없이 작업 중이에요</span>,
    active?.kind === "modal" ? active.element : editor.summary);
}

describe("저장 안내 포털의 사용자 클릭", () => {
  it.each([
    ["default", false], ["default", true], ["drawing", false], ["drawing", true],
  ] as const)("%s · StrictMode=%s에서 안내 클릭과 키보드 활성화를 한 번씩 처리한다", (presentation, strict) => {
    const fixture = <>
      <StudioSaveSyncStatusCenter presentation={presentation} journal={createEmptyOperationJournal("portal-click")} />
      <PortalledSaveNotice />
    </>;
    const view = render(strict ? <StrictMode>{fixture}</StrictMode> : fixture);
    const dialog = presentation === "drawing" ? drawingDialog() :
      screen.getByRole("dialog", { hidden: true });
    const trigger = screen.getByRole("button", { name: /^저장 상태 열기/u });
    const notice = () => screen.getByText("연결 없이 작업 중이에요");
    expect(trigger.contains(notice())).toBe(true);
    expect(screen.getByRole("button", { name: /^저장 상태 열기: .*연결 없이 작업 중이에요$/u })).toBe(trigger);
    fireEvent.click(notice());
    expect(dialog.hidden).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    if (presentation === "drawing") {
      expect(dialog.contains(notice())).toBe(true);
      expect(screen.queryByRole("button", { name: /^저장 상태 열기: .*연결 없이 작업 중이에요$/u })).toBeNull();
      fireEvent.click(notice());
      expect(dialog.hidden).toBe(false);
    }
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(dialog.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    expect(trigger.contains(notice())).toBe(true);
    expect(screen.getByRole("button", { name: /^저장 상태 열기: .*연결 없이 작업 중이에요$/u })).toBe(trigger);
    fireEvent.click(trigger, { detail: 0 });
    expect(dialog.hidden).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "저장 상태 닫기" }));
    fireEvent.click(notice());
    expect(dialog.hidden).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    view.unmount();
    expect(getActiveEditorStatusSlot()).toBeNull();
  });
});

describe("drawing save purpose screen", () => {
  const savedAt = Date.parse("2026-11-12T08:35:20.156Z");
  const status: StudioSaveSyncStatus = { documentId: "drawing", localDurable: true, pendingOperationsCount: 0,
    lastSavedAt: savedAt, lastCheckpointAt: savedAt, cloudSyncStatus: "synced", summaryText: "" };

  it("모달 안내가 돌아와 요약 버튼이 다시 표시된 뒤 초점을 복구한다", async () => {
    render(<><StudioSaveSyncStatusCenter presentation="drawing" journal={createEmptyOperationJournal("notice-focus")} />
      <PortalledSaveNotice /></>);
    const dialog = drawingDialog(), trigger = screen.getByRole("button", { name: /^저장 상태 열기/u });
    const focus = trigger.focus.bind(trigger);
    // 실제 크롬은 안내가 비면 요약 자리를 숨긴다. jsdom에서 같은 비초점 상태를 표현한다.
    vi.spyOn(trigger, "focus").mockImplementation(options => {
      if (trigger.querySelector('[role="status"]')) focus(options);
    });
    fireEvent.click(trigger);
    expect(trigger.querySelector('[role="status"]')).toBeNull();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(dialog.hidden).toBe(true);
    expect(trigger.contains(screen.getByText("연결 없이 작업 중이에요"))).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("초점 복구를 기다리는 동안의 다른 작업·재열기·화면 해제를 존중한다", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(callback => frames.push(callback));
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    const flushFrames = () => { for (const callback of frames.splice(0)) callback(performance.now()); };
    const view = render(<><button type="button">다른 작업</button>
      <StudioSaveSyncStatusCenter presentation="drawing" journal={createEmptyOperationJournal("notice-focus-boundary")} />
      <PortalledSaveNotice /></>);
    const next = screen.getByRole("button", { name: "다른 작업" });
    const dialog = drawingDialog(), trigger = screen.getByRole("button", { name: /^저장 상태 열기/u });
    const focus = trigger.focus.bind(trigger);
    vi.spyOn(trigger, "focus").mockImplementation(options => {
      if (trigger.querySelector('[role="status"]')) focus(options);
    });
    fireEvent.click(trigger); fireEvent.keyDown(dialog, { key: "Escape" });
    next.focus(); flushFrames();
    expect(document.activeElement).toBe(next);
    fireEvent.click(trigger); fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.click(trigger); flushFrames();
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "저장 상태 닫기" }));
    fireEvent.keyDown(dialog, { key: "Escape" });
    view.unmount(); flushFrames();
    expect(document.activeElement).toBe(document.body);
    expect(getActiveEditorStatusSlot()).toBeNull();
  });

  it("shows the actual local receipt, keeps permanent hidden hosts and restores the header focus", () => {
    const recheck = vi.fn(), checkpoint = vi.fn();
    const view = render(<StudioSaveSyncStatusCenter presentation="drawing" journal={createEmptyOperationJournal("drawing")}
      statusOverride={status} onForceCheckpoint={checkpoint} onRecheckConnection={recheck}
      connectivity={{ browserOnline: true, serverReachable: false, checking: false, mode: "server-unavailable",
        serverAvailable: false, localOnly: true, lastCheckedAt: savedAt, consecutiveFailures: 2 }} />);
    const dialog = drawingDialog();
    const slot = getActiveEditorStatusSlot();
    const trigger = screen.getByRole("button", { name: /^저장 상태 열기: 이 기기 ·/u });
    const receipt = trigger.querySelector("[data-studio-clarity-receipt] time");
    expect(receipt?.getAttribute("datetime")).toBe("2026-11-12T08:35:20.156Z");
    expect(trigger.textContent).not.toMatch(/서버|연결/u);
    expect(trigger.getAttribute("data-studio-local-save-state")).toBe("saved");
    expect(slot?.element.closest("dialog")).toBe(dialog);
    expect(slot?.summary.closest("button")).toBe(trigger);
    const embeddedHost = dialog.querySelector('[data-studio-drawing-save-details="true"]');
    expect(embeddedHost).not.toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    trigger.focus(); fireEvent.keyDown(trigger, { key: "Enter" }); fireEvent.click(trigger);
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "저장 상태 닫기" }));
    expect(getActiveServiceStatusSlot()?.element).toBe(slot?.element);
    fireEvent.click(screen.getByRole("button", { name: "연결 다시 확인" }));
    fireEvent.click(screen.getByRole("button", { name: "복구 지점 만들기" }));
    expect(recheck).toHaveBeenCalledTimes(1); expect(checkpoint).toHaveBeenCalledTimes(1);
    const records = screen.getByText("연결·복구 기록 보기").closest("details");
    expect(records?.open).toBe(false);
    expect(records?.textContent).toMatch(/서버 저장은 확인되지 않았어요/u);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(document.activeElement).toBe(trigger);
    expect(dialog.hidden).toBe(true);
    expect(getActiveEditorStatusSlot()).toBe(slot);
    expect(dialog.querySelector('[data-studio-drawing-save-details="true"]')).toBe(embeddedHost);
    expect(getActiveServiceStatusSlot()?.kind).toBe("editor");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    view.unmount(); expect(getActiveEditorStatusSlot()).toBeNull();
  });

  it("네이티브 모달 미지원 때는 비모달임을 알리고 닫기 초점을 보존한다", () => {
    render(<StudioSaveSyncStatusCenter presentation="drawing" journal={createEmptyOperationJournal("drawing")} statusOverride={status} />);
    const dialog = drawingDialog();
    Object.defineProperty(dialog, "showModal", { configurable: true, value: undefined });
    const trigger = screen.getByRole("button", { name: /^저장 상태 열기: 이 기기 ·/u });
    fireEvent.click(trigger);
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute("aria-modal")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "저장 상태 닫기" }));
    expect(dialog.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it("ignores an earlier queued close after the user opens the save screen again", () => {
    render(<StudioSaveSyncStatusCenter presentation="drawing" journal={createEmptyOperationJournal("drawing")} statusOverride={status} />);
    const dialog = drawingDialog(), trigger = screen.getByRole("button", { name: /^저장 상태 열기: 이 기기 ·/u });
    const oldClose: Event[] = [];
    dialog.close = vi.fn(() => { dialog.removeAttribute("open"); oldClose.push(new Event("close")); });
    fireEvent.click(trigger); fireEvent.click(screen.getByRole("button", { name: "저장 상태 닫기" }));
    expect(dialog.open).toBe(false); expect(document.activeElement).toBe(trigger);
    fireEvent.click(trigger); expect(dialog.open).toBe(true);
    for (const event of oldClose) fireEvent(dialog, event);
    expect(dialog.open).toBe(true); expect(dialog.hidden).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "저장 상태 닫기" }));
    fireEvent.keyDown(dialog, { key: "Escape" }); expect(dialog.open).toBe(false); expect(document.activeElement).toBe(trigger);
    expect(dialog.getAttribute("aria-modal")).toBe("true"); expect(dialog.hasAttribute("data-studio-shortcut-boundary")).toBe(true);
  });

  it("does not steal focus from the next task when embedded version navigation closes the native screen", () => {
    const next = document.createElement("button"); next.textContent = "버전 복구"; document.body.append(next);
    try {
      render(<StudioSaveSyncStatusCenter presentation="drawing" journal={createEmptyOperationJournal("drawing")} statusOverride={status} />);
      const dialog = drawingDialog(); fireEvent.click(screen.getByRole("button", { name: /^저장 상태 열기: 이 기기 ·/u }));
      dialog.returnValue = "next-task"; dialog.removeAttribute("open"); next.focus();
      fireEvent(dialog, new Event("close")); expect(dialog.hidden).toBe(true); expect(document.activeElement).toBe(next);
      fireEvent.click(screen.getByRole("button", { name: /^저장 상태 열기: 이 기기 ·/u }));
      expect(dialog.returnValue).toBe(""); fireEvent.keyDown(dialog, { key: "Escape" });
      expect(document.activeElement).toBe(screen.getByRole("button", { name: /^저장 상태 열기: 이 기기 ·/u }));
    } finally { next.remove(); }
  });

  it.each([
    ["empty", { lastSavedAt: 0, lastCheckpointAt: 0 }, false, "아직 저장 전"],
    ["pending", { pendingOperationsCount: 2, cloudSyncStatus: "pending" }, false, "이 기기에 저장 중"],
    ["failed", { localDurable: false }, false, "저장 확인 필요"],
    ["readonly", {}, true, "다른 탭이 기기 저장 담당"],
  ] as const)("does not promote %s state to a completed receipt", (state, patch, readOnlyTab, label) => {
    render(<StudioSaveSyncStatusCenter presentation="drawing" readOnlyTab={readOnlyTab}
      journal={createEmptyOperationJournal("drawing")} statusOverride={{ ...status, ...patch }} />);
    const trigger = screen.getByRole("button", { name: `저장 상태 열기: ${label}` });
    expect(trigger.getAttribute("data-studio-local-save-state")).toBe(state);
    expect(trigger.querySelector("time")).toBeNull();
    if (state === "empty") {
      expect(trigger.querySelector("svg.lucide-hard-drive")).not.toBeNull();
      expect(trigger.querySelector("svg.lucide-cloud-off")).toBeNull();
    }
  });

  it("keeps local failure retry ahead of device preparation notices", () => {
    const retry = vi.fn();
    render(<StudioSaveSyncStatusCenter presentation="drawing" journal={createEmptyOperationJournal("drawing")}
      statusOverride={{ ...status, localDurable: false }} onRetrySave={retry} />);
    drawingDialog(); fireEvent.click(screen.getByRole("button", { name: "저장 상태 열기: 저장 확인 필요" }));
    const action = screen.getByRole("button", { name: "지금 다시 시도" });
    expect(action.compareDocumentPosition(getActiveEditorStatusSlot()!.element) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    fireEvent.click(action); expect(retry).toHaveBeenCalledTimes(1);
  });

  it("matches completed and saving states to the active cut in drawing presentation", () => {
    const { rerender } = render(
      <StudioSaveSyncStatusCenter
        presentation="drawing"
        journal={createEmptyOperationJournal("drawing")}
        statusOverride={{ ...status, pendingOperationsCount: 1, cloudSyncStatus: "pending" }}
        cutMatch={{
          state: "saving",
          activePageId: "cut-2",
          activePageLabel: "2페이지",
          matchedPageId: null,
          matchedPageLabel: null,
          receiptSavedPageId: "cut-1",
          receiptSavedPageLabel: "1페이지",
        }}
      />,
    );
    const savingDialog = drawingDialog();
    const savingTrigger = screen.getByRole("button", { name: "저장 상태 열기: 이 기기에 저장 중" });
    expect(savingTrigger.getAttribute("data-studio-local-save-state")).toBe("pending");
    expect(savingTrigger.getAttribute("data-studio-save-matched-page-id")).toBeNull();
    fireEvent.click(savingTrigger);
    expect(savingDialog.querySelector('[data-studio-save-cut-match="saving"]')?.textContent).toContain("2페이지");

    rerender(
      <StudioSaveSyncStatusCenter
        presentation="drawing"
        journal={createEmptyOperationJournal("drawing")}
        statusOverride={status}
        cutMatch={{
          state: "matched",
          activePageId: "cut-2",
          activePageLabel: "2페이지",
          matchedPageId: "cut-2",
          matchedPageLabel: "2페이지",
          receiptSavedPageId: "cut-2",
          receiptSavedPageLabel: "2페이지",
        }}
      />,
    );
    const matchedTrigger = screen.getByRole("button", { name: /^저장 상태 열기: 이 기기 ·/u });
    expect(matchedTrigger.getAttribute("data-studio-local-save-state")).toBe("saved");
    expect(matchedTrigger.getAttribute("data-studio-save-matched-page-id")).toBe("cut-2");
    expect(matchedTrigger.getAttribute("data-studio-save-matched-page-label")).toBe("2페이지");
    expect(matchedTrigger.querySelector('[data-studio-clarity-cut-match="true"]')?.textContent).toContain("2페이지");
    expect(savingDialog.querySelector('[data-studio-save-cut-match="matched"]')?.textContent).toContain("2페이지");
  });

  it("offers direct local backup download and suppresses saving badge during quota failure", async () => {
    const { createStudioSaveSyncSignalStore, resolveSaveSyncCutMatch, resolveSaveSyncStatusFromSignals } =
      await import("../workspace/save-sync-signals");
    const signalStore = createStudioSaveSyncSignalStore();
    signalStore.reset("doc-quota");
    signalStore.noteActivePage("cut-1", "EP01 원고");
    signalStore.noteDurableReceipt({
      savedAtMs: 1_000,
      authority: "opfs-journal",
      sequence: 1,
      revision: 1,
      generation: 1,
      savedPageId: "cut-1",
      savedPageLabel: "EP01 원고",
    });
    // Same-millisecond quota failure must never stay falsely "saved".
    signalStore.noteEditGeneration(2);
    signalStore.noteFailure(1_000);
    const failedStatus = resolveSaveSyncStatusFromSignals(signalStore.getSignals());
    const failedCutMatch = resolveSaveSyncCutMatch(signalStore.getSignals(), failedStatus);
    expect(failedStatus.localDurable).toBe(false);
    expect(failedCutMatch.state).toBe("unmatched");

    const onRetrySave = vi.fn();
    const onDownloadLocalBackup = vi.fn();
    const { rerender } = render(
      <StudioSaveSyncStatusCenter
        presentation="drawing"
        journal={createEmptyOperationJournal("doc-quota")}
        statusOverride={failedStatus}
        cutMatch={failedCutMatch}
        onRetrySave={onRetrySave}
        onDownloadLocalBackup={onDownloadLocalBackup}
      />,
    );
    const dialog = drawingDialog();
    const trigger = screen.getByRole("button", { name: "저장 상태 열기: 저장 확인 필요" });
    expect(trigger.getAttribute("data-studio-local-save-state")).toBe("failed");
    fireEvent.click(trigger);

    expect(dialog.querySelector('[data-studio-save-cut-match="saving"]')).toBeNull();
    const backupBtn = screen.getByRole("button", { name: "로컬 백업 내려받기" });
    expect(backupBtn.getAttribute("data-studio-download-local-backup")).toBe("true");
    expect(
      backupBtn.compareDocumentPosition(getActiveEditorStatusSlot()!.element)
        & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    fireEvent.click(backupBtn);
    expect(onDownloadLocalBackup).toHaveBeenCalledTimes(1);

    // Retry succeeds even if payload.savedAtMs was captured before failure recorded its timestamp.
    signalStore.noteDurableReceipt({
      savedAtMs: 1_000,
      authority: "opfs-journal",
      sequence: 2,
      revision: 2,
      generation: 2,
      savedPageId: "cut-1",
      savedPageLabel: "EP01 원고",
    });
    const recoveredStatus = resolveSaveSyncStatusFromSignals(signalStore.getSignals());
    expect(recoveredStatus.localDurable).toBe(true);
    expect(recoveredStatus.pendingOperationsCount).toBe(0);
    rerender(
      <StudioSaveSyncStatusCenter
        presentation="drawing"
        journal={createEmptyOperationJournal("doc-quota")}
        statusOverride={recoveredStatus}
        cutMatch={resolveSaveSyncCutMatch(signalStore.getSignals(), recoveredStatus)}
        onRetrySave={onRetrySave}
        onDownloadLocalBackup={onDownloadLocalBackup}
      />,
    );
    expect(screen.queryByRole("button", { name: "로컬 백업 내려받기" })).toBeNull();
  });

  it("저장 상태 트리거와 닫기·복구 버튼에 44px(min-h-11) 터치 영역을 기본 적용한다", () => {
    render(
      <StudioSaveSyncStatusCenter
        journal={createEmptyOperationJournal("touch-44")}
        statusOverride={{
          documentId: "touch-44",
          localDurable: false,
          pendingOperationsCount: 0,
          lastSavedAt: 0,
          lastCheckpointAt: 0,
          cloudSyncStatus: "synced",
          summaryText: "",
        }}
        onRetrySave={vi.fn()}
        onForceCheckpoint={vi.fn()}
      />,
    );
    const trigger = screen.getByRole("button", { name: /저장 상태 열기/u });
    expect(trigger.className).toContain("min-h-11");
    expect(trigger.className).not.toContain("min-h-8");
    fireEvent.click(trigger);
    expect(screen.getByRole("button", { name: "저장 상태 닫기" }).className).toContain("min-h-11");
    expect(screen.getByRole("button", { name: "지금 다시 시도" }).className).toContain("min-h-11");
    expect(screen.getByRole("button", { name: "복구 지점 만들기" }).className).toContain("min-h-11");
  });

  it("열린 저장 상태 상단에 쉬운 한글 안심 배너를 보여주고, 로컬 장애 시 거짓 안심을 피한다", () => {
    const view = render(
      <StudioSaveSyncStatusCenter
        journal={createJournalCheckpoint(createEmptyOperationJournal("reassurance-ok"), {})}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /저장 상태 열기/u }));
    const banner = screen.getByTestId("studio-save-reassurance-banner");
    expect(banner.textContent).toContain("창을 닫아도 이 기기에 자동 보관돼요");
    expect(banner.className).toContain("bg-success/");
    expect(
      banner.compareDocumentPosition(screen.getByText("이 기기")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(screen.getByText("고급 진단 보기")).toBeTruthy();

    useI18n.setState({ lang: "en" });
    view.rerender(
      <StudioSaveSyncStatusCenter
        journal={createJournalCheckpoint(createEmptyOperationJournal("reassurance-ok"), {})}
      />,
    );
    expect(banner.textContent).toContain("Saved automatically on this device even if you close the tab");

    useI18n.setState({ lang: "ko" });
    view.rerender(
      <StudioSaveSyncStatusCenter
        journal={createEmptyOperationJournal("reassurance-fail")}
        statusOverride={{
          documentId: "reassurance-fail",
          localDurable: false,
          pendingOperationsCount: 1,
          lastSavedAt: 0,
          lastCheckpointAt: 0,
          cloudSyncStatus: "offline",
          summaryText: "",
        }}
      />,
    );
    const failed = screen.getByTestId("studio-save-reassurance-banner");
    expect(failed.textContent).toContain("이 기기 저장을 확인한 뒤 창을 닫아 주세요");
    expect(failed.textContent).not.toContain("자동 보관돼요");
    expect(failed.className).toContain("bg-danger/");
    expect(failed.querySelector("svg.lucide-triangle-alert")).not.toBeNull();
  });

  it.each([
    [2, "pending"],
    [2, "synced"],
    [0, "pending"],
  ] as const)("저장 대기 중에는 실패 표시 대신 시계와 경고색을 쓴다 (%i, %s)", (pendingOperationsCount, cloudSyncStatus) => {
    render(
      <StudioSaveSyncStatusCenter
        journal={createJournalCheckpoint(createEmptyOperationJournal(status.documentId), {})}
        statusOverride={{ ...status, pendingOperationsCount, cloudSyncStatus }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /저장 상태 열기/u }));
    const pending = screen.getByTestId("studio-save-reassurance-banner");
    expect(pending.textContent).toContain("이 기기 저장이 끝난 뒤 창을 닫아 주세요");
    expect(pending.className).toContain("border-warn/35");
    expect(pending.className).toContain("bg-warn/10");
    expect(pending.className).not.toContain("danger");
    expect(pending.querySelector("svg.lucide-clock.text-warn")).not.toBeNull();
  });

  it("읽기 전용 팔로워 탭에서는 로컬 체크포인트가 있어도 창 닫기 자동 보관 안심 배너를 띄우지 않는다 (#4178)", () => {
    render(
      <StudioSaveSyncStatusCenter
        readOnlyTab
        journal={createJournalCheckpoint(createEmptyOperationJournal("readonly-follower"), {})}
      />,
    );

    const trigger = screen.getByRole("button", { name: /저장 상태 열기/u });
    expect(trigger.textContent).toContain("다른 탭이 기기 저장 담당");
    expect(trigger.textContent).not.toContain("이 기기에 저장됨");
    expect(trigger.getAttribute("data-studio-local-save-state")).toBe("readonly");

    fireEvent.click(trigger);
    const banner = screen.getByTestId("studio-save-reassurance-banner");
    expect(banner.textContent).not.toContain("창을 닫아도 이 기기에 자동 보관돼요");
    expect(banner.textContent).toContain("다른 탭에서 편집 중이라 이 탭의 변경은 저장되지 않아요");
    expect(banner.className).not.toContain("bg-success/");
    expect(banner.className).toContain("border-warn/");
  });
});
