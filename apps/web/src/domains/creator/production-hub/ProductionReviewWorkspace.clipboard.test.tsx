// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createProductionDemoProject } from "./production-demo";
import { ProductionReviewWorkspace } from "./ProductionReviewWorkspace";

const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
afterEach(() => {
  cleanup();
  if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
});

function mount() {
  const { container } = render(<ProductionReviewWorkspace aggregate={createProductionDemoProject()} canEdit
    roleLens="art" execute={vi.fn(async () => undefined)} />);
  const workspace = container.querySelector<HTMLElement>("[data-production-review-workspace]");
  if (!workspace) throw Error("검수 작업대가 없어요");
  return workspace;
}

function expectCurrentLink(url: string, workspace: HTMLElement) {
  const parsed = new URL(url);
  expect(parsed.origin).toBe(window.location.origin);
  expect(parsed.pathname).toMatch(/^\/production\/projects\/[^/]+\/review$/u);
  expect(parsed.searchParams.get("episode")).toBe(workspace.dataset.reviewEpisodeId);
  expect(parsed.searchParams.get("cut")).toBe(workspace.dataset.reviewCutId);
  expect(parsed.searchParams.get("submission")).toBe(workspace.dataset.reviewSubmissionId);
  expect(parsed.searchParams.get("revision")).toBe(workspace.dataset.reviewRevisionId);
}

describe("고정 검수 링크 복사", () => {
  it.each(["denied", "missing"] as const)("자동 복사가 %s 상태일 때 정확한 링크를 직접 복사할 수 있다", async (kind) => {
    const writeText = vi.fn(async (_url: string) => { throw new DOMException("Denied", "NotAllowedError"); });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: kind === "denied" ? { writeText } : undefined });
    const workspace = mount();
    const button = screen.getByRole("button", { name: "검수 링크 복사" });
    fireEvent.click(button);
    expect(await screen.findByText(/자동으로 복사하지 못했어요/u)).toBeTruthy();
    expect(button.classList.contains("min-h-11")).toBe(true);
    expect(screen.queryByText(/고정 검수 링크를 복사했어요/u)).toBeNull();
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "직접 복사할 고정 검수 링크" });
    expect(field.readOnly).toBe(true);
    expectCurrentLink(field.value, workspace);
    field.focus();
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(field.value.length);
    if (kind === "denied") expect(writeText).toHaveBeenCalledWith(field.value);
  });

  it("선택이 바뀐 뒤 이전 링크의 늦은 완료를 새 링크 복사로 표시하지 않는다", async () => {
    let finishPrevious: () => void = () => { throw Error("복사 시도가 없어요"); };
    const previous = new Promise<void>((resolve) => { finishPrevious = () => resolve(); });
    const writeText = vi.fn<(_url: string) => Promise<void>>().mockReturnValueOnce(previous).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const workspace = mount();
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "검수 링크 복사" });
    fireEvent.click(button);
    const previousUrl = writeText.mock.calls[0]?.[0];
    if (!previousUrl) throw Error("첫 번째 링크가 없어요");
    expectCurrentLink(previousUrl, workspace);
    fireEvent.click(screen.getByRole("button", { name: "cut-12-002 컷으로 이동" }));
    await act(async () => { finishPrevious(); await previous; });
    expect(screen.queryByText(/고정 검수 링크를 복사했어요/u)).toBeNull();
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText(/고정 검수 링크를 복사했어요/u)).toBeTruthy();
    const newUrl = writeText.mock.calls[1]?.[0];
    if (!newUrl) throw Error("두 번째 링크가 없어요");
    expect(newUrl).not.toBe(previousUrl);
    expectCurrentLink(newUrl, workspace);
    fireEvent.click(screen.getByRole("button", { name: "cut-12-001 컷으로 이동" }));
    expect(screen.queryByText(/고정 검수 링크를 복사했어요/u)).toBeNull();
  });
});
