// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StudioComicBlankTemplates } from "./StudioComicBlankTemplates";
import type { StudioComicBlankExportReceipt } from "./studio-comic-blank-templates";

const mocks = vi.hoisted(() => ({ export: vi.fn() }));
vi.mock("./studio-comic-blank-templates", async importOriginal => ({
  ...await importOriginal<typeof import("./studio-comic-blank-templates")>(),
  exportStudioComicBlankTemplate: mocks.export,
}));

const receipt: StudioComicBlankExportReceipt = {
  templateId: "row-4", format: "png", fileName: "toonstudio-blank-row-4.png", bytes: 32_768, width: 3_300, height: 2_550,
};

beforeEach(() => { vi.clearAllMocks(); mocks.export.mockResolvedValue(receipt); });
afterEach(() => { cleanup(); });

it("네 가지 선택이 SVG의 실제 프레임 개수와 행을 바꾸고 선택을 내보내기에 넘긴다", async () => {
  render(<StudioComicBlankTemplates />);
  for (const choice of [
    { name: "4칸 가로", id: "row-4", count: 4, rows: 1 },
    { name: "2×2", id: "grid-2x2", count: 4, rows: 2 },
    { name: "3칸 가로", id: "row-3", count: 3, rows: 1 },
    { name: "3×2", id: "grid-3x2", count: 6, rows: 2 },
  ]) {
    const button = screen.getByRole("button", { name: choice.name });
    fireEvent.click(button); expect(button.getAttribute("aria-pressed")).toBe("true");
    const preview = screen.getByRole("img", { name: `${choice.name} 빈 컷 미리보기` });
    expect(preview.getAttribute("viewBox")).toBe("0 0 3300 2550");
    const frames = Array.from(preview.querySelectorAll('rect[stroke="#000000"]'));
    expect(frames).toHaveLength(choice.count);
    expect(new Set(frames.map(frame => frame.getAttribute("y"))).size).toBe(choice.rows);
    fireEvent.click(screen.getByRole("button", { name: "PNG 다운로드" }));
    await waitFor(() => expect(mocks.export).toHaveBeenLastCalledWith(choice.id, "png", expect.any(AbortSignal)));
    await screen.findByText(/파일을 준비해 다운로드를 시작했어요/);
  }
});

it("연속 클릭을 막고 실제 내보내기가 끝난 뒤에만 성공 파일명을 기록한다", async () => {
  let resolve = (_value: StudioComicBlankExportReceipt) => {};
  mocks.export.mockImplementationOnce(() => new Promise<StudioComicBlankExportReceipt>(done => { resolve = done; }));
  render(<StudioComicBlankTemplates />);
  const button = screen.getByRole("button", { name: "PNG 다운로드" });
  fireEvent.click(button); fireEvent.click(button);
  expect(mocks.export).toHaveBeenCalledOnce();
  expect(screen.queryByText(/다운로드를 시작했어요/)).toBeNull();
  expect(screen.getByRole("button", { name: "2×2" }).hasAttribute("disabled")).toBe(true);
  await act(async () => { resolve(receipt); });
  await screen.findByText("toonstudio-blank-row-4.png");
  expect(screen.getByRole("button", { name: "PNG 다운로드" }).hasAttribute("disabled")).toBe(false);
});

it("실패 후 선택을 유지하고 같은 템플릿을 다시 요청한다", async () => {
  mocks.export.mockRejectedValueOnce(new Error("encoder failed"));
  render(<StudioComicBlankTemplates />);
  fireEvent.click(screen.getByRole("button", { name: "3×2" }));
  fireEvent.click(screen.getByRole("button", { name: "PDF 다운로드" }));
  await screen.findByRole("alert");
  expect(screen.getByRole("button", { name: "3×2" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText(/다운로드를 시작했어요/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "PDF 다운로드" }));
  await screen.findByText(/다운로드를 시작했어요/);
  expect(mocks.export).toHaveBeenCalledTimes(2);
  expect(mocks.export).toHaveBeenLastCalledWith("grid-3x2", "pdf", expect.any(AbortSignal));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("취소 신호를 보내고 늦게 도착한 완료 결과를 성공으로 표시하지 않는다", async () => {
  let resolve = (_value: StudioComicBlankExportReceipt) => {};
  mocks.export.mockImplementationOnce(() => new Promise<StudioComicBlankExportReceipt>(done => { resolve = done; }));
  render(<StudioComicBlankTemplates />);
  fireEvent.click(screen.getByRole("button", { name: "PNG 다운로드" }));
  const signal = mocks.export.mock.calls[0]?.[2];
  expect(signal).toBeInstanceOf(AbortSignal);
  fireEvent.click(screen.getByRole("button", { name: "내보내기 취소" }));
  expect(signal.aborted).toBe(true);
  await act(async () => { resolve(receipt); });
  await screen.findByText("빈 컷 내보내기를 취소했어요.");
  expect(screen.queryByText(/다운로드를 시작했어요/)).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("button", { name: "PNG 다운로드" }).hasAttribute("disabled")).toBe(false);
});

it("패널을 닫으면 아직 준비 중인 내보내기를 취소한다", async () => {
  let resolve = (_value: StudioComicBlankExportReceipt) => {};
  mocks.export.mockImplementationOnce(() => new Promise<StudioComicBlankExportReceipt>(done => { resolve = done; }));
  const view = render(<StudioComicBlankTemplates />);
  fireEvent.click(screen.getByRole("button", { name: "PDF 다운로드" }));
  const signal = mocks.export.mock.calls[0]?.[2];
  view.unmount(); expect(signal.aborted).toBe(true);
  await act(async () => { resolve(receipt); });
  expect(screen.queryByRole("status")).toBeNull();
});

it("부모가 잠근 상태에서는 선택과 내보내기를 실행하지 않는다", () => {
  render(<StudioComicBlankTemplates disabled />);
  for (const button of screen.getAllByRole("button")) expect(button.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "PNG 다운로드" }));
  expect(mocks.export).not.toHaveBeenCalled();
});
