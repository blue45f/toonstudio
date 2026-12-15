// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createStudioProject, readStudioProjectLibrary, STUDIO_PROJECT_LIBRARY_STORAGE_KEY, trashStudioProject } from "../project/project-library-store";
import { StudioProjectArchiveSettingsPanel } from "./StudioProjectArchiveSettingsPanel";

const projectId = "archive-settings-project";
const readStoredLibrary = () => localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY);
const status = () => readStudioProjectLibrary(localStorage).projects.find((entry) => entry.id === projectId)?.status;

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function openArchive() {
  return render(<MemoryRouter><StudioProjectArchiveSettingsPanel projectId={projectId} /></MemoryRouter>);
}

function confirmOpenArchive() {
  fireEvent.click(screen.getByRole("button", { name: "프로젝트 보관하기" }));
  return screen.getByRole("dialog", { name: "이 프로젝트를 보관할까요?" });
}

it("cancels, archives and restores a single exact project across remounts", () => {
  createStudioProject(localStorage, { id: projectId, title: "시장의 오후", kind: "webtoon" });
  const unrelated = createStudioProject(localStorage, { id: "other-project", title: "다른 프로젝트", kind: "webtoon" });
  const before = readStoredLibrary();
  const { unmount } = openArchive();

  fireEvent.click(within(confirmOpenArchive()).getByRole("button", { name: "취소" }));
  expect(readStoredLibrary()).toBe(before);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(within(confirmOpenArchive()).getByRole("button", { name: "보관함으로 옮기기" }));
  expect(status()).toBe("archived");
  expect(readStudioProjectLibrary(localStorage).projects.find((entry) => entry.id === unrelated.id)).toEqual(unrelated);
  unmount();

  openArchive();
  fireEvent.click(screen.getByRole("button", { name: "내 작업으로 복구하기" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "내 작업으로 되돌리기" }));
  expect(status()).toBe("active");
});

it("keeps the current library location when status differs at confirmation", () => {
  createStudioProject(localStorage, { id: projectId, title: "시장의 오후", kind: "webtoon" });
  openArchive();
  const dialog = confirmOpenArchive();
  trashStudioProject(localStorage, projectId);
  const moved = readStoredLibrary();

  fireEvent.click(within(dialog).getByRole("button", { name: "보관함으로 옮기기" }));
  expect(readStoredLibrary()).toBe(moved);
  expect(screen.getByRole("status").textContent).toContain("목록 상태가 달라졌어요");
  expect(screen.getByRole("link", { name: "휴지통 열기" }).getAttribute("href")).toBe("/studio?view=trash");
  expect(screen.queryByRole("button", { name: "내 작업으로 복구하기" })).toBeNull();
});
