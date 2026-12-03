// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { downloadBlob } from "../export/studio-export";
import { StudioBrushLibraryPanel } from "./StudioBrushLibraryPanel";
import { StudioBrushShareDialog } from "./StudioBrushShareDialog";
import { BRUSH_LIBRARY_KEY, BRUSH_LIBRARY_STORAGE_VERSION, brushFileName, createBrush, sanitizeBrushSnapshot, writeBrushJson, type StudioSavedBrush } from "./studio-brush-library";
import { createStorageBrushLibraryRepository } from "./studio-brush-library-repository";
import { createStudioBrushOriginalSource } from "./studio-brush-original-source";
import { prepareStudioBrushSourceExport } from "./studio-brush-original-source-store";

vi.mock("../export/studio-export", () => ({ downloadBlob: vi.fn() }));
vi.mock("./studio-brush-original-source-store", () => ({ prepareStudioBrushSourceExport: vi.fn() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const brush = createBrush("내 잉크", sanitizeBrushSnapshot({ brushId: "pen" }).snapshot);
const share = vi.fn<(data: ShareData) => Promise<void>>();
const canShare = vi.fn<(data: ShareData) => boolean>();

function Fixture({ selected = brush }: { readonly selected?: StudioSavedBrush }) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  return <>
    <button type="button" onClick={(event) => setTrigger(event.currentTarget)}>선택한 브러시 공유</button>
    {trigger ? <StudioBrushShareDialog brush={selected} trigger={trigger} onClose={() => setTrigger(null)} /> : null}
  </>;
}

function readFile(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("loadend", () => typeof reader.result === "string" ? resolve(reader.result) : reject(reader.error));
    reader.readAsText(file);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  share.mockResolvedValue(undefined);
  canShare.mockReturnValue(true);
  Object.defineProperties(navigator, {
    share: { value: share, configurable: true },
    canShare: { value: canShare, configurable: true },
  });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "share");
  Reflect.deleteProperty(navigator, "canShare");
});

describe("브러시 설정 파일 공유", () => {
  it("보관함에서 공유를 선택하면 로딩을 알리고 시트를 닫을 때 초점을 돌린다", async () => {
    const data = new Map([[BRUSH_LIBRARY_KEY, JSON.stringify({ version: BRUSH_LIBRARY_STORAGE_VERSION, brushes: [brush] })]]);
    const repository = createStorageBrushLibraryRepository({
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => { data.set(key, value); },
    });
    const repositoryFactory = async () => ({ authority: "sqlite" as const, repository, migration: null });
    const { container } = render(<StudioBrushLibraryPanel
      currentSnapshot={brush}
      brushes={[brush]}
      onBrushesChange={vi.fn()}
      onApplyBrush={vi.fn()}
      onBrushDeleted={vi.fn()}
      repositoryFactory={repositoryFactory}
    />);
    await waitFor(() => expect(container.querySelector("[data-studio-brush-library-authority]")
      ?.getAttribute("data-studio-brush-library-authority")).toBe("sqlite"));
    screen.getByText("관리 · 덮어쓰기, 복제, 공유").closest("details")?.setAttribute("open", "");
    const trigger = screen.getByRole("button", { name: "내 잉크 브러시 공유" });
    expect(screen.queryByText("브러시 공유 화면을 여는 중…")).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByText("브러시 공유 화면을 여는 중…").getAttribute("role")).toBe("status");
    const dialog = await screen.findByRole("dialog", { name: "브러시 설정 공유" });
    await within(dialog).findByRole("button", { name: "파일 받기" });
    expect(screen.queryByText("브러시 공유 화면을 여는 중…")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "공유 닫기" }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(share).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "내 잉크 내보내기" }));
    const exported = vi.mocked(downloadBlob).mock.calls[0];
    if (!exported) throw new Error("기존 내보내기 파일 누락");
    expect(exported[1]).toBe(brushFileName(brush));
    expect(await readFile(exported[0])).toBe(writeBrushJson(brush));
  });

  it("공유 중복을 막고 취소 뒤 같은 파일을 유지한 채 호출 버튼의 초점을 복원한다", async () => {
    let rejectShare: (error: DOMException) => void = () => undefined;
    share.mockImplementationOnce(() => new Promise((_, reject) => { rejectShare = reject; }));
    render(<Fixture />);
    const trigger = screen.getByRole("button", { name: "선택한 브러시 공유" });
    fireEvent.click(trigger);
    const shareButton = await screen.findByRole("button", { name: "시스템 공유 열기" });
    const download = screen.getByRole("button", { name: "파일 받기" });
    expect(share).not.toHaveBeenCalled();
    expect(downloadBlob).not.toHaveBeenCalled();
    fireEvent.click(shareButton);
    fireEvent.click(shareButton);
    expect(share).toHaveBeenCalledTimes(1);
    expect(download.matches(":disabled")).toBe(true);
    const file = share.mock.calls[0]?.[0].files?.[0];
    expect(file).toBeInstanceOf(File);
    await act(async () => rejectShare(new DOMException("dismissed", "AbortError")));
    expect(screen.getByRole("status").textContent).toContain("같은 파일을 다시 공유하거나 받을 수 있어요");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(downloadBlob).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(shareButton));
    fireEvent.click(download);
    expect(downloadBlob).toHaveBeenCalledExactlyOnceWith(file, brushFileName(brush));
    expect(screen.getByRole("status").textContent).toContain("다운로드를 요청했어요");
    fireEvent.click(screen.getByRole("button", { name: "공유 닫기" }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("같은 사용자 입력에서 시스템 호출을 시작하고 반환된 결과의 범위만 표시한다", async () => {
    render(<Fixture />);
    fireEvent.click(screen.getByRole("button", { name: "선택한 브러시 공유" }));
    fireEvent.click(await screen.findByRole("button", { name: "시스템 공유 열기" }));
    expect(share).toHaveBeenCalledTimes(1);
    const file = share.mock.calls[0]?.[0].files?.[0];
    expect(file?.type).toBe("application/json");
    if (!file) throw new Error("공유 파일 누락");
    expect(await readFile(file)).toBe(writeBrushJson(brush));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("선택한 앱에서 파일을 확인"));
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("JSON 공유 불가 또는 공유 오류일 때도 사용자가 직접 같은 파일을 받을 수 있다", async () => {
    canShare.mockReturnValue(false);
    const fixture = render(<Fixture />);
    fireEvent.click(screen.getByRole("button", { name: "선택한 브러시 공유" }));
    const download = await screen.findByRole("button", { name: "파일 받기" });
    expect(screen.queryByRole("button", { name: "시스템 공유 열기" })).toBeNull();
    expect(downloadBlob).not.toHaveBeenCalled();
    fireEvent.click(download);
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    fixture.unmount();

    canShare.mockReset().mockReturnValue(true);
    share.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    render(<Fixture />);
    fireEvent.click(screen.getByRole("button", { name: "선택한 브러시 공유" }));
    fireEvent.click(await screen.findByRole("button", { name: "시스템 공유 열기" }));
    expect((await screen.findByRole("alert")).textContent).toContain("시스템 공유를 열지 못했어요");
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "파일 받기" }).matches(":enabled")).toBe(true);
  });

  it("원본 준비가 끝날 때까지 행동을 열지 않고 누락 시 파일을 먼저 준비하게 한다", async () => {
    const archived = { ...brush, originalSource: createStudioBrushOriginalSource(Uint8Array.of(1, 2, 3), "local.myb", "myb") };
    let failPreparation: (error: Error) => void = () => undefined;
    vi.mocked(prepareStudioBrushSourceExport)
      .mockImplementationOnce(() => new Promise((_, reject) => { failPreparation = reject; }))
      .mockResolvedValueOnce(archived);
    render(<Fixture selected={archived} />);
    fireEvent.click(screen.getByRole("button", { name: "선택한 브러시 공유" }));
    expect(screen.getByRole("status").textContent).toContain("준비하고 있어요");
    expect(screen.queryByRole("button", { name: "파일 받기" })).toBeNull();
    await waitFor(() => expect(prepareStudioBrushSourceExport).toHaveBeenCalledOnce());
    await act(async () => failPreparation(new Error("missing original")));
    expect(screen.getByRole("alert").textContent).toContain("설정 파일을 준비할 수 없어요");
    expect(screen.queryByRole("button", { name: "시스템 공유 열기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "파일 다시 준비" }));
    fireEvent.click(await screen.findByRole("button", { name: "시스템 공유 열기" }));
    const file = share.mock.calls[0]?.[0].files?.[0];
    if (!file) throw new Error("원본 보존 파일 누락");
    expect(await readFile(file)).toBe(writeBrushJson(archived));
  });

  it("공유 화면 청크를 열지 못해도 편집 상태와 직접 내보내기 경로를 보존한다", async () => {
    vi.resetModules();
    vi.doMock("./StudioBrushShareDialog", () => { throw new Error("share chunk unavailable"); });
    try {
      const { StudioBrushShareDialogEntry } = await import("./StudioBrushShareDialogEntry");
      render(<>
        <textarea aria-label="미저장 원고" defaultValue="저장 전 입력" />
        <button type="button">브러시 공유</button>
        <button type="button">브러시 내보내기</button>
      </>);
      const trigger = screen.getByRole<HTMLButtonElement>("button", { name: "브러시 공유" });
      const onClose = vi.fn();
      const url = window.location.href;
      render(<StudioBrushShareDialogEntry brush={brush} trigger={trigger} onClose={onClose} />);

      expect((await screen.findByRole("alert")).textContent).toContain("내보내기에서 같은 설정을 받을 수 있어요");
      expect(screen.getByRole("button", { name: "브러시 내보내기" }).matches(":enabled")).toBe(true);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(share).not.toHaveBeenCalled();
      expect(downloadBlob).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "공유 준비 닫기" }));
      expect(onClose).toHaveBeenCalledOnce();
      expect(document.activeElement).toBe(trigger);
      expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "미저장 원고" }).value).toBe("저장 전 입력");
      expect(window.location.href).toBe(url);
    } finally {
      vi.doUnmock("./StudioBrushShareDialog");
    }
  });
});
