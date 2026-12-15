// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStoryWorkspaceDocument, storyServerWorkspaceId, storyWorkspaceStorageKey } from "../ai/story-workspace-document";
import { bindSourceInsertion } from "./studio-source-insertion";
import { actorStoryPrefix, projectSource } from "./studio-source-stories";
import { StudioProductionAssets } from "./StudioProductionAssets";

const mock = vi.hoisted(() => ({
  account: { userId: "author", authGeneration: 1, sessionToken: "test" },
  list: vi.fn(), read: vi.fn(), gallery: vi.fn(), image: vi.fn(),
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: Object.assign((select: (s: typeof mock.account) => unknown) => select(mock.account), { getState: () => mock.account }),
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ ready: true, data: { user: { id: "author" } } }),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: () => ({ kvList: mock.list }) }));
vi.mock("../storage/studio-local-conditional-writes", () => ({ requireStudioEnumerableKeyValueDatabase: (db: unknown) => db }));
vi.mock("../ai/story-workspace-storage", () => ({ STORY_WORKSPACE_NAMESPACE: "stories", storyWorkspaceStorage: { read: mock.read } }));
vi.mock("../scene-3d/story-image-gallery", () => ({ listStoryGallery: mock.gallery, readStoryGalleryImage: mock.image }));
vi.mock("../planning/story-beats/story-image-raster", () => ({ decodeStoryImage: async () => ({ width: 360, height: 240 }) }));

const key = storyWorkspaceStorageKey(storyServerWorkspaceId("author", "work"))!;
const source = () => ({
  ...createStoryWorkspaceDocument("본문"), title: "안녕",
  cuts: [{ cutIndex: 1, markerCode: "C#1", description: "주인공: “반가워!”", originalDescription: "주인공: “반가워!”", isModified: false }],
});
function fixture(locked = false) {
  const add = vi.fn(() => true);
  const image = vi.fn(() => true);
  const onDone = vi.fn();
  const begin = () => bindSourceInsertion({ color: "#000000", center: () => [200, 120], current: () => !locked, add, image });
  render(<StudioProductionAssets begin={begin} locked={locked} onDone={onDone} />);
  return { add, image, onDone };
}
beforeEach(() => {
  mock.account.userId = "author";
  mock.list.mockResolvedValue([{ key }]);
  mock.read.mockResolvedValue({ document: source(), receipt: { storageRevision: 2 } });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("manuscript sources", () => {
  it("rejects other actors and suppresses cuts split from older text", () => {
    const doc = source();
    expect(key.startsWith(actorStoryPrefix("author"))).toBe(true);
    expect(projectSource("auth", key, 1, doc)).toBeNull();
    expect(projectSource("author", key, 1, { ...doc, canvasText: "새 본문" })).toMatchObject({ stale: true, cuts: [] });
  });
  it("inserts only a selected line in a new editable bubble", async () => {
    const { add, onDone } = fixture();
    fireEvent.click(await screen.findByText(/안녕/));
    fireEvent.change(screen.getByLabelText("본문 또는 컷 선택"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("선택 컷 대사"), { target: { value: "0" } });
    fireEvent.click(screen.getByText("말풍선 넣기"));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ type: "bubble", text: "반가워!" }));
  });
  it("refuses a source modified after preview", async () => {
    const { add } = fixture();
    fireEvent.click(await screen.findByText(/안녕/));
    mock.read.mockResolvedValue({ document: source(), receipt: { storageRevision: 3 } });
    fireEvent.click(screen.getByText("글자 넣기"));
    await screen.findByRole("alert");
    expect(add).not.toHaveBeenCalled();
  });
  it("keeps a locked page read only", async () => {
    const { add } = fixture(true);
    fireEvent.click(await screen.findByText(/안녕/));
    expect(screen.getByText("글자 넣기").hasAttribute("disabled")).toBe(true);
    expect(add).not.toHaveBeenCalled();
  });
  it("does not list assets when the session and store disagree", () => {
    mock.account.userId = "other";
    fixture();
    expect(screen.getByText(/로그인하면/)).toBeTruthy();
    expect(mock.list).not.toHaveBeenCalled();
  });
  it("checks image ownership and liveness before inserting the decoded raster", async () => {
    const entry = { id: "one", source: "generated", cut: 2, style: "연필", dataUrl: "data:image/png;base64,AAAA", createdAt: 10, trashed: false };
    mock.gallery.mockResolvedValue([entry]);
    mock.image.mockResolvedValueOnce(null).mockResolvedValueOnce(entry);
    const { image } = fixture();
    fireEvent.click(screen.getByText("3D 이미지"));
    fireEvent.click(await screen.findByText(/2컷 넣기/));
    await screen.findByRole("alert");
    expect(image).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/2컷 넣기/));
    await waitFor(() => expect(image).toHaveBeenCalledWith(entry.dataUrl, 360, 240,
      expect.objectContaining({ action: "generated", createdAt: new Date(10).toISOString() }), false, expect.objectContaining({ name: "3D 연출 · 2컷" })));
  });
  it("inserts a manual scene capture without AI provenance and rejects changed origins", async () => {
    const entry = { id: "two", source: "capture", cut: 4, style: "", dataUrl: "data:image/png;base64,AAAA", createdAt: 20, trashed: false };
    mock.gallery.mockResolvedValue([entry]);
    mock.image.mockResolvedValueOnce({ ...entry, source: "generated" }).mockResolvedValueOnce(entry);
    const { image } = fixture();
    fireEvent.click(screen.getByText("3D 이미지"));
    fireEvent.click(await screen.findByText(/4컷 넣기/));
    await screen.findByRole("alert");
    expect(image).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/4컷 넣기/));
    await waitFor(() => expect(image).toHaveBeenCalledWith(entry.dataUrl, 360, 240,
      undefined, false, expect.objectContaining({ name: "3D 연출 · 4컷" })));
    expect(image).toHaveBeenCalledOnce();
  });
  it("rechecks mutation authority and never reuses an insertion ticket", () => {
    let current = true;
    const add = vi.fn(() => true);
    const start = () => bindSourceInsertion({ current: () => current, add, image: () => true, color: "#000", center: () => [200, 120] });
    const ticket = start();
    const layer = { kind: "text", text: "본문" } as const;
    expect(ticket(layer)).toBe(true);
    expect(ticket(layer)).toBe(false);
    const stale = start();
    current = false;
    expect(stale(layer)).toBe(false);
    expect(add).toHaveBeenCalledOnce();
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ type: "text", text: "본문" }));
  });
});
