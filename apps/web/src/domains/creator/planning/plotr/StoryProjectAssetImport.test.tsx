// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./plotr-device-store";
import { StoryProjectAssetImport } from "./StoryProjectAssetImport";
import { mergeStoryProjectAssets } from "./story-project-assets";

const mock = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./plotr-device-store", async (original) => ({ ...await original<typeof import("./plotr-device-store")>(), loadPlotrDocument: mock.load }));
vi.mock("./story-document-index", () => ({ readStoryDocumentIndex: async () => [] }));
vi.mock("../../studio-project-library-reader", () => ({ STUDIO_PROJECT_LIBRARY_UPDATED_EVENT: "projects-changed", readStudioProjectLibrary: () => ({ projects: [{ id: "source", title: "실제 원본 작품", status: "active" }, { id: "target", title: "현재 작품", status: "active" }, { id: "trashed", title: "삭제된 작품", status: "trashed" }] }) }));
const target = createPlotrDocumentFromTemplate("target", "rofan");
const source = createPlotrDocumentFromTemplate("source", "thriller");
afterEach(cleanup); beforeEach(() => { mock.load.mockReset(); mock.load.mockResolvedValue(source); });
describe("저장된 다른 작품 소재 가져오기", () => {
  it("종류와 이름이 같은 소재는 기존 원본을 보존하고 빈 설명만 채운다", () => {
    const asset = target.assets[0]; if (!asset) throw new Error("fixture");
    const current = { ...asset, referenceImageDataUrl: "current-original", visualNote: "" };
    const incoming = { ...asset, id: "different-id", referenceImageDataUrl: "incoming-original", visualNote: "saved description" };
    const merged = mergeStoryProjectAssets([current], [incoming, { ...incoming, category: "prop" }], "원본 작품");
    expect(merged).toHaveLength(2); expect(merged[0]).toMatchObject({ id: current.id, referenceImageDataUrl: "current-original", visualNote: "saved description" });
    expect(merged[1]?.id).not.toBe(incoming.id); expect(merged[1]?.category).toBe("prop");
  });
  it("실제 source document를 조회하고 선택한 저장 소재를 복사한다", async () => {
    const onChange = vi.fn(); render(<StoryProjectAssetImport document={target} onChange={onChange} />);
    expect(screen.queryByText("삭제된 작품")).toBeNull();
    fireEvent.change(screen.getByLabelText("원본 작품"), { target: { value: "source" } });
    fireEvent.click(screen.getByRole("button", { name: "저장된 소재 불러오기" }));
    await waitFor(() => expect(mock.load).toHaveBeenCalledWith("source"));
    const button = await screen.findByRole("button", { name: /선택한 .*개 소재 가져오기/ }); fireEvent.click(button);
    expect(onChange).toHaveBeenCalledTimes(1); expect(onChange.mock.calls[0]?.[0].assets.length).toBeGreaterThanOrEqual(target.assets.length);
  });
  it("손상·저장 오류는 표시하고 샘플 소재나 빈 문서로 대체하지 않는다", async () => {
    mock.load.mockRejectedValue(new Error("저장된 원고가 손상되었습니다")); const onChange = vi.fn();
    render(<StoryProjectAssetImport document={target} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("원본 작품"), { target: { value: "source" } }); fireEvent.click(screen.getByRole("button", { name: "저장된 소재 불러오기" }));
    expect((await screen.findByRole("alert")).textContent).toContain("손상"); expect(onChange).not.toHaveBeenCalled(); expect(screen.queryByRole("button", { name: /선택한 .*개 소재 가져오기/ })).toBeNull();
  });
});
