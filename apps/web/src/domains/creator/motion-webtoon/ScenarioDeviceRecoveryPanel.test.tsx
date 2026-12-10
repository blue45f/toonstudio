// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import { defaultScenarioDraft } from "./scenario-node-storage";
import { ScenarioDeviceRecoveryPanel } from "./ScenarioDeviceRecoveryPanel";
import { listScenarioRecoveryCandidates, readScenarioRecoveryCandidate, type ScenarioRecoveryPreview } from "./scenario-storage-recovery";
import { downloadScenarioTextBlob } from "./scenario-motion-srt-cuesheet-sync";

vi.mock("./scenario-storage-recovery", () => ({ listScenarioRecoveryCandidates: vi.fn(), readScenarioRecoveryCandidate: vi.fn() }));
vi.mock("./scenario-motion-srt-cuesheet-sync", () => ({ downloadScenarioTextBlob: vi.fn() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const initial = (() => { const { userId, authGeneration, sessionToken } = useApp.getState(); return { userId, authGeneration, sessionToken }; })();
const manuscript = defaultScenarioDraft();
const candidate = { id: "source-one", projectId: manuscript.graph.projectId, title: "보존된 원고", readable: true, source: "project" as const };
const preview: ScenarioRecoveryPreview = { candidate, raw: "{original bytes}", draft: manuscript, expectedActiveRaw: null, current: () => true };
beforeEach(() => {
  vi.clearAllMocks();
  useApp.setState({ userId: "a", authGeneration: initial.authGeneration + 1, sessionToken: "synthetic-a" });
  vi.mocked(listScenarioRecoveryCandidates).mockResolvedValue({ items: [candidate], nextCursor: null });
  vi.mocked(readScenarioRecoveryCandidate).mockResolvedValue(preview);
});
afterEach(() => { cleanup(); useApp.setState(initial); });

describe("기기 복구 목록의 확인·저장 경계", () => {
  it("읽기만으로 현재 원고를 바꾸지 않고 확인 버튼 뒤에만 복구 ACK를 적용한다", async () => {
    const onRestore = vi.fn().mockResolvedValue(manuscript.graph);
    const onRestored = vi.fn();
    render(<ScenarioDeviceRecoveryPanel actorId="a" disabled={false} onRestore={onRestore} onRestored={onRestored} />);
    fireEvent.click(screen.getByRole("button", { name: "보존된 원본 확인" }));
    await waitFor(() => expect(screen.getByRole("combobox")).toBeTruthy());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: candidate.id } });
    await waitFor(() => expect(screen.getByRole("button", { name: "사본 보존 후 원고 열기" })).toBeTruthy());
    expect(onRestore).not.toHaveBeenCalled(); expect(onRestored).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "사본 보존 후 원고 열기" }));
    await waitFor(() => expect(onRestored).toHaveBeenCalledWith(manuscript.graph));
    expect(onRestore).toHaveBeenCalledWith(preview);
  });

  it("손상된 원고는 원문 다운로드만 제공하고 저장 성공으로 처리하지 않는다", async () => {
    vi.mocked(readScenarioRecoveryCandidate).mockResolvedValue({ ...preview, draft: null });
    const onRestore = vi.fn();
    render(<ScenarioDeviceRecoveryPanel actorId="a" disabled={false} onRestore={onRestore} onRestored={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "보존된 원본 확인" }));
    await waitFor(() => expect(screen.getByRole("combobox")).toBeTruthy());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: candidate.id } });
    await waitFor(() => expect(screen.getByRole("button", { name: "원문 다운로드" })).toBeTruthy());
    expect(screen.queryByRole("button", { name: "사본 보존 후 원고 열기" })).toBeNull();
    expect(onRestore).not.toHaveBeenCalled();
  });

  it("저장 결과가 미확정이면 원본 미리보기를 유지한다", async () => {
    const onRestored = vi.fn();
    render(<ScenarioDeviceRecoveryPanel actorId="a" disabled={false} onRestore={vi.fn().mockResolvedValue(null)} onRestored={onRestored} />);
    fireEvent.click(screen.getByRole("button", { name: "보존된 원본 확인" }));
    await waitFor(() => expect(screen.getByRole("combobox")).toBeTruthy());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: candidate.id } });
    await waitFor(() => expect(screen.getByRole("button", { name: "사본 보존 후 원고 열기" })).toBeTruthy());
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "사본 보존 후 원고 열기" })); });
    expect(onRestored).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "원문 다운로드" })).toBeTruthy();
  });

  it("계정 A→B→A 뒤 남은 미리보기 callback은 원문을 내려받거나 복구하지 못한다", async () => {
    const onRestore = vi.fn();
    render(<ScenarioDeviceRecoveryPanel actorId="a" disabled={false} onRestore={onRestore} onRestored={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "보존된 원본 확인" }));
    await waitFor(() => expect(screen.getByRole("combobox")).toBeTruthy());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: candidate.id } });
    await waitFor(() => expect(screen.getByRole("button", { name: "원문 다운로드" })).toBeTruthy());
    const download = screen.getByRole("button", { name: "원문 다운로드" });
    const restore = screen.getByRole("button", { name: "사본 보존 후 원고 열기" });
    act(() => {
      useApp.setState({ userId: "b", authGeneration: initial.authGeneration + 2, sessionToken: "synthetic-b" });
      useApp.setState({ userId: "a", authGeneration: initial.authGeneration + 3, sessionToken: "synthetic-new-a" });
      fireEvent.click(download); fireEvent.click(restore);
    });
    expect(downloadScenarioTextBlob).not.toHaveBeenCalled();
    expect(onRestore).not.toHaveBeenCalled();
  });
});
