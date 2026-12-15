// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { StoryProjectAssetImport } from "./StoryProjectAssetImport";
import { mergeStoryProjectAssets } from "./story-project-assets";

const mock = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./story-beat-device-store", async (original) => ({ ...await original<typeof import("./story-beat-device-store")>(), loadPlotrDocument: mock.load }));
vi.mock("./story-document-index", () => ({ readStoryDocumentIndex: async () => [] }));
vi.mock("../../project/project-library-reader", () => ({ STUDIO_PROJECT_LIBRARY_UPDATED_EVENT: "projects-changed", readStudioProjectLibrary: () => ({ projects: [{ id: "source", title: "실제 원본 작품", status: "active" }, { id: "target", title: "현재 작품", status: "active" }, { id: "trashed", title: "삭제된 작품", status: "trashed" }] }) }));
const target = createPlotrDocumentFromTemplate("target", "rofan");
const source = createPlotrDocumentFromTemplate("source", "thriller");
afterEach(cleanup); beforeEach(() => { mock.load.mockReset(); mock.load.mockResolvedValue(source); });
describe("저장된 다른 작품 소재 가져오기", () => {
  it("종류와 이름이 같은 소재는 기존 원본을 보존하고 빈 설명만 채운다", () => {
    const asset = target.assets[0]; if (!asset) throw new Error("fixture");
    const current = { ...asset, referenceImageDataUrl: "current-original", visualNote: "" };
    const incoming = { ...asset, id: "different-id", referenceImageDataUrl: "incoming-original", visualNote: "saved description" };
    const merged = mergeStoryProjectAssets([current], [incoming, { ...incoming, id: "prop", category: "prop" }], "원본 작품", new Map([[incoming.id, current.id]]));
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
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1)); expect(onChange.mock.calls[0]?.[0].assets.length).toBeGreaterThanOrEqual(target.assets.length);
  });
  it("손상·저장 오류는 표시하고 샘플 소재나 빈 문서로 대체하지 않는다", async () => {
    mock.load.mockRejectedValue(new Error("저장된 원고가 손상되었습니다")); const onChange = vi.fn();
    render(<StoryProjectAssetImport document={target} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("원본 작품"), { target: { value: "source" } }); fireEvent.click(screen.getByRole("button", { name: "저장된 소재 불러오기" }));
    expect((await screen.findByRole("alert")).textContent).toContain("손상"); expect(onChange).not.toHaveBeenCalled(); expect(screen.queryByRole("button", { name: /선택한 .*개 소재 가져오기/ })).toBeNull();
  });
  it.each(["copy", "fill"])("동명 소재는 처리 방법(%s)을 확인한 뒤 기존 컷과 원본을 보존한다", async (choice) => {
    const first = target.assets[0];
    if (!first) throw new Error("fixture");
    const existing = { ...first, visualNote: "", referenceImageDataUrl: "current" };
    const incoming = { ...existing, id: "new-person", visualNote: "다른 인물", referenceImageDataUrl: "source" };
    mock.load.mockResolvedValue({ ...source, assets: [incoming] });
    const onChange = vi.fn();
    render(<StoryProjectAssetImport document={{ ...target, assets: [existing] }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("원본 작품"), { target: { value: "source" } });
    fireEvent.click(screen.getByRole("button", { name: "저장된 소재 불러오기" }));
    const button = await screen.findByRole("button", { name: "선택한 1개 소재 가져오기" });
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText(first.name + " 처리 방법"), { target: { value: choice } });
    fireEvent.click(button);
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    const next = onChange.mock.calls[0]?.[0];
    expect(next.cuts).toEqual(target.cuts);
    expect(next.assets[0]).toMatchObject({ id: first.id, visualNote: choice === "copy" ? "" : "다른 인물", referenceImageDataUrl: "current" });
    expect(next.assets).toHaveLength(choice === "copy" ? 2 : 1);
    if (choice === "copy") expect(next.assets[1]).toMatchObject({ name: first.name + " (2)", referenceImageDataUrl: "source" });
  });

  it("채울 정보가 없는 동명 소재에는 별도 복사만 제공하고 선택 전에는 적용하지 않는다", async () => {
    const first = target.assets[0];
    if (!first) throw new Error("fixture");
    mock.load.mockResolvedValue({ ...source, assets: [{ ...first, id: "duplicate" }] });
    const onChange = vi.fn();
    render(<StoryProjectAssetImport document={{ ...target, assets: [first] }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("원본 작품"), { target: { value: "source" } });
    fireEvent.click(screen.getByRole("button", { name: "저장된 소재 불러오기" }));
    const method = await screen.findByLabelText(first.name + " 처리 방법");
    expect(method.querySelector('option[value="fill"]')).toBeNull();
    expect(method.querySelector('option[value="copy"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: "선택한 1개 소재 가져오기" }).hasAttribute("disabled")).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("원본의 내용이 달라지면 다시 불러오도록 안내한다", async () => {
    const onChange = vi.fn();
    render(<StoryProjectAssetImport document={target} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("원본 작품"), { target: { value: "source" } });
    fireEvent.click(screen.getByRole("button", { name: "저장된 소재 불러오기" }));
    const button = await screen.findByRole("button", { name: /선택한 .*개 소재 가져오기/ });
    mock.load.mockResolvedValue({ ...source, assets: [] });
    fireEvent.click(button);
    expect((await screen.findByRole("alert")).textContent).toContain("다시 불러");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("저장된 원본을 다시 확인하는 동안 취소하면 늦은 응답을 무시한다", async () => {
    const onChange = vi.fn();
    render(<StoryProjectAssetImport document={target} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("원본 작품"), { target: { value: "source" } });
    fireEvent.click(screen.getByRole("button", { name: "저장된 소재 불러오기" }));
    const button = await screen.findByRole("button", { name: /선택한 .*개 소재 가져오기/ });
    let finish: (doc: typeof source) => void = () => { throw new Error("fixture"); };
    const pending = new Promise<typeof source>((resolve) => { finish = resolve; });
    mock.load.mockReturnValueOnce(pending);
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "가져오기 취소" }));
    await act(async () => { finish(source); await pending; });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /선택한 .*개 소재 가져오기/ })).toBeNull();
  });
});
