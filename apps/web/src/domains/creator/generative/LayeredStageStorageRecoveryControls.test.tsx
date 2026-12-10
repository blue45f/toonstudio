// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { LayeredStageStorageRecoveryControls } from "./LayeredStageStorageRecoveryControls";
import type { LayeredStageRecoveryCandidate, LayeredStageRecoveryPreview } from "./layered-stage-storage-recovery";

const storage = vi.hoisted(() => ({ listRecovery: vi.fn(), previewRecovery: vi.fn() }));
vi.mock("./layered-stage-sqlite-storage", () => ({ layeredStageSqliteStorage: storage }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
const candidate: LayeredStageRecoveryCandidate = {
  id: "preserved", label: "보존된 전체 원고", sourceNamespace: "studio-layered-artwork", sourceKey: "scope", sourceRaw: '{"version":999,"original":"keep"}',
  recordNamespace: "recovery", recordKey: "preserved", recordRaw: "original-ledger",
};
const preview: LayeredStageRecoveryPreview = {
  candidate, document: { ...createInitialWorkbenchState(2, 2), title: "보존된 원고 제목" }, currentRaw: null, alternateRaw: candidate.sourceRaw,
};
function deferred<T>() {
  let finish: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { finish = resolve; });
  return { promise, resolve: (value: T) => { if (!finish) throw new Error("missing resolver"); finish(value); } };
}
const props = () => ({ actorId: "actor-a", documentId: "local-layered-document", documentIdentity: "active", revision: 4,
  disabled: false, buttonClass: "min-h-11 min-w-11",
  onRestore: vi.fn<(value: LayeredStageRecoveryPreview, revision: number, identity: string) => Promise<void>>(async () => undefined),
  onDownloadBlob: vi.fn<(blob: Blob, filename: string) => void>() });
beforeEach(() => {
  vi.resetAllMocks();
  useApp.setState({ userId: null, authGeneration: 0, sessionToken: null });
  storage.listRecovery.mockResolvedValue({ candidates: [candidate], nextKey: null });
  storage.previewRecovery.mockResolvedValue(preview);
});
afterEach(() => cleanup());
const list = () => fireEvent.click(screen.getByRole("button", { name: "보존된 원고 확인" }));
async function inspect() {
  list();
  fireEvent.click(await screen.findByRole("button", { name: "원고 미리보기" }));
  await screen.findByRole("region", { name: "복원할 원고 확인" });
}

describe("다른 저장 구조와 보존 원고의 명시적 복원", () => {
  it("부팅에서 읽거나 덮어쓰지 않고 미리보기 후 확인한 원고만 ACK 뒤 완료로 표시한다", async () => {
    const input = props();
    const ack = deferred<void>();
    input.onRestore.mockReturnValue(ack.promise);
    render(<LayeredStageStorageRecoveryControls {...input} />);
    expect(storage.listRecovery).not.toHaveBeenCalled();
    await inspect();
    expect(storage.listRecovery).toHaveBeenCalledWith("actor-a", "local-layered-document", undefined);
    expect(screen.getByRole("region", { name: "복원할 원고 확인" }).textContent).toContain("2×2px · 4개 레이어");
    expect(input.onRestore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "원본을 보존하고 복원" }));
    await waitFor(() => expect(input.onRestore).toHaveBeenCalledExactlyOnceWith(preview, 4, "active"));
    expect(screen.queryByText(/선택한 원고를 복원했어요/u)).toBeNull();
    await act(async () => ack.resolve());
    await screen.findByText(/선택한 원고를 복원했어요/u);
  });

  it("손상돼 미리보기할 수 없는 저장 기록도 원문 JSON으로 내려받을 수 있다", async () => {
    const input = props();
    storage.previewRecovery.mockRejectedValue(new Error("지원하지 않는 원고 형식"));
    render(<LayeredStageStorageRecoveryControls {...input} />);
    list();
    fireEvent.click(await screen.findByRole("button", { name: "원고 미리보기" }));
    await screen.findByText("지원하지 않는 원고 형식");
    expect(screen.queryByRole("button", { name: "원본을 보존하고 복원" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "저장 기록 JSON" }));
    const [blob, filename] = input.onDownloadBlob.mock.calls[0] ?? [];
    if (!blob) throw new Error("missing saved record");
    expect(filename).toBe("toonstudio-preserved-manuscript-record.json");
    const raw = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    expect(raw).toBe(candidate.sourceRaw);
    expect(input.onRestore).not.toHaveBeenCalled();
  });

  it("미리보기 후 A→B→A 인증 세대가 바뀌면 확인과 원문 다운로드를 중단한다", async () => {
    const input = props();
    render(<LayeredStageStorageRecoveryControls {...input} />);
    await inspect();
    act(() => {
      useApp.setState({ userId: "actor-b", authGeneration: 1 });
      useApp.setState({ userId: null, authGeneration: 2 });
    });
    fireEvent.click(screen.getByRole("button", { name: "원본을 보존하고 복원" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "저장 기록 JSON" }));
    expect(input.onRestore).not.toHaveBeenCalled();
    expect(input.onDownloadBlob).not.toHaveBeenCalled();
  });

  it("원고가 바뀐 동안 늦게 도착한 미리보기는 현재 작업에 연결하지 않는다", async () => {
    const input = props();
    const gate = deferred<LayeredStageRecoveryPreview>();
    storage.previewRecovery.mockReturnValue(gate.promise);
    const view = render(<LayeredStageStorageRecoveryControls {...input} />);
    list(); fireEvent.click(await screen.findByRole("button", { name: "원고 미리보기" }));
    await waitFor(() => expect(storage.previewRecovery).toHaveBeenCalledOnce());
    view.rerender(<LayeredStageStorageRecoveryControls {...input} revision={5} />);
    await act(async () => gate.resolve(preview));
    expect(screen.queryByRole("region", { name: "복원할 원고 확인" })).toBeNull();
    expect(input.onRestore).not.toHaveBeenCalled();
  });

  it("복원 실패는 성공으로 표시하지 않고 선택한 미리보기와 원본을 남긴다", async () => {
    const input = props();
    input.onRestore.mockRejectedValue(new Error("저장 ACK를 확인하지 못했어요"));
    render(<LayeredStageStorageRecoveryControls {...input} />);
    await inspect();
    fireEvent.click(screen.getByRole("button", { name: "원본을 보존하고 복원" }));
    await screen.findByText("저장 ACK를 확인하지 못했어요");
    expect(screen.getByRole("region", { name: "복원할 원고 확인" })).toBeTruthy();
    expect(screen.queryByText(/선택한 원고를 복원했어요/u)).toBeNull();
  });
});
