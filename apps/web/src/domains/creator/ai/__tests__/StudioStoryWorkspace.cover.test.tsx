// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace } from "../StudioStoryWorkspace";
import type { StoryCover } from "../story-workspace-cover";
import { createStoryWorkspaceDocument, storyWorkspaceStorageKey } from "../story-workspace-document";
import { deferredStoryResult, STORY_TEST_PNG } from "./story-workspace-test-fixtures";

const { readCover } = vi.hoisted(() => ({ readCover: vi.fn() }));
vi.mock("../story-workspace-cover", async () => ({ ...await vi.importActual<typeof import("../story-workspace-cover")>("../story-workspace-cover"), readStoryCover: readCover }));

const cover: StoryCover = { kind: "upload", source: STORY_TEST_PNG, width: 1, height: 1, altText: "" };
beforeEach(() => { localStorage.clear(); readCover.mockReset(); });
afterEach(cleanup);
function select(name: string) { fireEvent.change(screen.getByLabelText("표지 이미지 선택"), { target: { files: [new File(["fixture"], name, { type: "image/png" })] } }); }

describe("스토리 표지 파일 수명", () => {
  it("여러 표지를 선택하면 마지막 선택만 반영한다", async () => {
    const first = deferredStoryResult<StoryCover>(); const second = deferredStoryResult<StoryCover>();
    readCover.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<StudioStoryWorkspace />);
    select("first.png"); select("second.png");
    await act(async () => { second.resolve(cover); });
    expect(screen.getByRole("img", { name: "작품 표지" }).getAttribute("src")).toBe(STORY_TEST_PNG);
    fireEvent.change(screen.getByLabelText("표지 설명"), { target: { value: "마지막 선택의 설명" } });
    await act(async () => { first.resolve({ ...cover, source: "data:image/png;base64,old" }); });
    expect(screen.getByLabelText("표지 설명")).toHaveProperty("value", "마지막 선택의 설명");
    expect(screen.getByRole("img").getAttribute("src")).toBe(STORY_TEST_PNG);
  });

  it("표지 읽기 중 기존 설명을 편집하면 현재 표지와 설명을 보존한다", async () => {
    const key = storyWorkspaceStorageKey("cover-work"); if (!key) throw new Error("저장 키가 없습니다.");
    localStorage.setItem(key, JSON.stringify({ ...createStoryWorkspaceDocument("원문"), cover: { ...cover, altText: "기존 설명" } }));
    const pending = deferredStoryResult<StoryCover>(); readCover.mockReturnValue(pending.promise);
    render(<StudioStoryWorkspace workspaceId="cover-work" />);
    select("new.png");
    fireEvent.change(screen.getByLabelText("표지 설명"), { target: { value: "직접 고친 설명" } });
    await act(async () => { pending.resolve(cover); });
    expect(screen.getByLabelText("표지 설명")).toHaveProperty("value", "직접 고친 설명");
    expect(screen.getByRole("alert").textContent).toContain("현재 편집을 보존");
  });

  it("다른 문서를 연 뒤 이전 표지를 반영하지 않는다", async () => {
    const pending = deferredStoryResult<StoryCover>(); readCover.mockReturnValue(pending.promise);
    const view = render(<StudioStoryWorkspace workspaceId="old" />);
    select("old.png");
    view.rerender(<StudioStoryWorkspace workspaceId="new" />);
    await act(async () => { pending.resolve(cover); });
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("손상된 표지는 성공 미리보기를 만들지 않는다", async () => {
    readCover.mockRejectedValue(new Error("손상된 이미지"));
    render(<StudioStoryWorkspace />); select("broken.png");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("손상된"));
    expect(screen.queryByRole("img")).toBeNull();
  });
});
