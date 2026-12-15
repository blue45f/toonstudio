// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace } from "../StudioStoryWorkspace";
import type { StoryCover } from "../story-workspace-cover";
import { createStoryWorkspaceDocument, storyWorkspaceStorageKey } from "../story-workspace-document";
import { createStoryStorageFixture } from "../__fixtures__/story-workspace-storage-fixture";
import { STORY_WORKSPACE_NAMESPACE } from "../story-workspace-storage";
import { awaitClosingStoryWrite } from "../story-workspace-close";
import { deferredStoryResult, STORY_TEST_PNG } from "./story-workspace-test-fixtures";

const { readCover, acquireDatabase } = vi.hoisted(() => ({ readCover: vi.fn(), acquireDatabase: vi.fn() }));
vi.mock("../story-workspace-cover", async () => ({ ...await vi.importActual<typeof import("../story-workspace-cover")>("../story-workspace-cover"), readStoryCover: readCover }));
vi.mock("../story-workspace-storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../story-workspace-storage")>();
  return { ...original, storyWorkspaceStorage: original.createStoryWorkspaceStorage({ openDatabase: () => acquireDatabase() }) };
});
vi.mock("../../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: acquireDatabase }));

const cover: StoryCover = { kind: "upload", source: STORY_TEST_PNG, width: 1, height: 1, altText: "" };
let storage = createStoryStorageFixture();
beforeEach(() => {
  localStorage.clear(); readCover.mockReset();
  storage = createStoryStorageFixture(); acquireDatabase.mockResolvedValue(storage.database);
});
afterEach(async () => {
  cleanup();
  await act(async () => {
    const keys = new Set(storage.database.kvGet.mock.calls
      .filter(([namespace]) => namespace === STORY_WORKSPACE_NAMESPACE).map(([, key]) => key));
    await Promise.all([...keys].map((key) => awaitClosingStoryWrite(key, () => true)));
  });
});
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
    storage.seed("cover-work", { ...createStoryWorkspaceDocument("원문"), cover: { ...cover, altText: "기존 설명" } });
    const pending = deferredStoryResult<StoryCover>(); readCover.mockReturnValue(pending.promise);
    render(<StudioStoryWorkspace workspaceId="cover-work" />);
    await waitFor(() => expect(screen.getByLabelText("표지 설명")).toHaveProperty("value", "기존 설명"));
    select("new.png");
    fireEvent.change(screen.getByLabelText("표지 설명"), { target: { value: "직접 고친 설명" } });
    await act(async () => { pending.resolve(cover); });
    expect(screen.getByLabelText("표지 설명")).toHaveProperty("value", "직접 고친 설명");
    expect(screen.getByRole("alert").textContent).toContain("현재 편집을 보존");
  });

  it("다른 문서를 연 뒤 이전 표지를 반영하지 않는다", async () => {
    const pending = deferredStoryResult<StoryCover>(); readCover.mockReturnValue(pending.promise);
    const view = render(<StudioStoryWorkspace workspaceId="old" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(false));
    select("old.png");
    view.rerender(<StudioStoryWorkspace workspaceId="new" />);
    await act(async () => { pending.resolve(cover); });
    expect(screen.queryByRole("img")).toBeNull();
  });

  it.each(["legacy", "recovery"] as const)("같은 ID를 %s에서 복원한 뒤 이전 표지 읽기는 적용하지 않는다", async (source) => {
    const scope = `cover-same-id-${source}`;
    const key = storyWorkspaceStorageKey(scope); if (!key) throw new Error("저장 키가 없습니다.");
    const original = createStoryWorkspaceDocument("읽기 시작 전 원고");
    const restored = { ...original, canvasText: "복구로 선택한 원고" };
    storage.seed(scope, original);
    if (source === "legacy") localStorage.setItem(key, JSON.stringify(restored));
    else {
      const snapshot = await storage.store.read(key);
      await storage.store.archiveDocument(snapshot.receipt, restored);
    }
    const pending = deferredStoryResult<StoryCover>(); readCover.mockReturnValue(pending.promise);
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(screen.getByLabelText("스토리 본문")).toHaveProperty("value", original.canvasText));
    select("previous-document.png");
    expect(readCover).toHaveBeenCalledOnce();
    if (source === "legacy") fireEvent.click(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" }));
    else {
      fireEvent.click(screen.getByRole("button", { name: "보존한 스토리 보기" }));
      const preview = await screen.findByText(restored.canvasText);
      const entry = preview.closest("details");
      if (!entry) throw new Error("복구할 원고 항목을 찾을 수 없습니다.");
      entry.open = true;
      fireEvent.click(within(entry).getByRole("button", { name: "현재 원고를 보존하고 이 원본 복원" }));
    }
    await waitFor(() => expect(screen.getByLabelText("스토리 본문")).toHaveProperty("value", restored.canvasText));
    await act(async () => { pending.resolve(cover); });
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    const snapshot = await storage.store.read(key);
    expect(snapshot.document?.id).toBe(original.id);
    expect(snapshot.document?.cover).toBeNull();
  });

  it("손상된 표지는 성공 미리보기를 만들지 않는다", async () => {
    readCover.mockRejectedValue(new Error("손상된 이미지"));
    render(<StudioStoryWorkspace />); select("broken.png");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("손상된"));
    expect(screen.queryByRole("img")).toBeNull();
  });
});
