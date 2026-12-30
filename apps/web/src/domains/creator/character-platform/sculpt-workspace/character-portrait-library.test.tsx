// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { CharacterShaperLibrary } from "./CharacterSculptLibrary";
import type { CharacterAssetLibraryActions } from "./CharacterAssetLibraryControls";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";

vi.mock("./studio-character-asset-library", () => ({
  readStudioCharacterPreview: async () => null,
  subscribeStudioCharacterPreview: () => () => undefined,
}));

afterEach(cleanup);

function entry(id: string, name = id, source: VrmLibraryEntry["source"] = "sample"): VrmLibraryEntry {
  return { id, name, source, thumbnail: `/${id}.webp`, createdAt: 0, updatedAt: 0 };
}

function fixture() {
  const lumi = entry("sample-vrm", "LumiOriginal");
  const shion = entry("shion", "ShionOriginal");
  const h = {
    status: "ready", activeModelId: lumi.id,
    libraryEntries: [entry("vivi"), entry("shino"), lumi, entry("vita"), shion, entry("fumi")],
    loadModelFromLibraryEntry: vi.fn(), handleGeneratedVrmFile: vi.fn(), handleFileChange: vi.fn(),
  };
  const binding = { cancelPreview: vi.fn(), compareActive: false, busyReason: null };
  const assets = {
    entries: [], busy: false, error: null, create: vi.fn<CharacterAssetLibraryActions["create"]>().mockResolvedValue(true),
    select: vi.fn<CharacterAssetLibraryActions["select"]>().mockResolvedValue(true), reload: vi.fn(),
  } satisfies CharacterAssetLibraryActions;
  const onCreate = vi.fn();
  const view = (overrides: Partial<CharacterAssetLibraryActions> = {}) =>
    <CharacterShaperLibrary h={vrmPoserHostFixture(h)} binding={binding} assets={{ ...assets, ...overrides }} onCreate={onCreate} />;
  return { assets, binding, h, lumi, shion, onCreate, view };
}

const button = (name: string) => screen.getByRole("button", { name });
const search = () => screen.getByRole("textbox", { name: "캐릭터 검색" });
const portraits = () => within(screen.getByRole("list", { name: "캐릭터 모델" })).getAllByRole("button");

describe("캐릭터 작업실 라이브러리", () => {
  it("얼굴을 한 번씩만 그리며 방향키·Home·End로 초점만 옮긴 뒤 지정한 원본을 연다", () => {
    const f = fixture();
    render(f.view());
    const shelf = screen.getByRole("complementary", { name: "캐릭터 라이브러리" });
    const tiles = portraits();
    expect(shelf.dataset.characterLibraryView).toBe("grid");
    expect(tiles).toHaveLength(6);
    expect(shelf.querySelectorAll("img")).toHaveLength(6);
    expect(tiles[0]?.getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(document.activeElement).toBe(tiles[0]);
    fireEvent.keyDown(button("캐릭터 선택: 루미"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(tiles[1]);
    fireEvent.keyDown(button("캐릭터 선택: 시온"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(tiles[3]);
    fireEvent.keyDown(button("캐릭터 선택: 비타"), { key: "End" });
    expect(document.activeElement).toBe(tiles.at(-1));
    fireEvent.keyDown(button("캐릭터 선택: 후미"), { key: "Home" });
    expect(document.activeElement).toBe(tiles[0]);
    fireEvent.click(button("목록으로 보기"));
    expect(shelf.dataset.characterLibraryView).toBe("list");
    expect(portraits()[0]).toBe(tiles[0]);
    fireEvent.keyDown(button("캐릭터 선택: 루미"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(tiles[1]);
    fireEvent.click(button("캐릭터 선택: 루미"));
    expect(f.h.loadModelFromLibraryEntry).not.toHaveBeenCalled();
    fireEvent.click(button("캐릭터 선택: 시온"));
    expect(f.binding.cancelPreview).toHaveBeenCalledOnce();
    expect(f.h.loadModelFromLibraryEntry.mock.calls[0]?.[0]).toBe(f.shion);
    fireEvent.click(button("얼굴로 보기"));
    expect(shelf.dataset.characterLibraryView).toBe("grid");
    const image = button("캐릭터 선택: 루미").querySelector("img");
    if (!image) throw new Error("기본 모델의 초상이 필요합니다.");
    fireEvent.error(image);
    expect(button("캐릭터 선택: 루미").querySelector("img")).toBeNull();
  });

  it("화면의 이름과 원본 이름을 모두 찾고, 필터를 바꿔도 작성 중인 원고 이름을 보존한다", () => {
    const f = fixture();
    const custom = entry("custom", "겨울 바다에서 다시 만난 두 사람 · ALongEnglishNameWithoutSpaces", "memory");
    f.h.libraryEntries.push(custom);
    const draft = { name: "루미의 외출", modelId: f.lumi.id, documentId: "draft" };
    render(f.view({ entries: [draft], activeId: draft.documentId }));
    const name = screen.getByRole("textbox", { name: "새 캐릭터 이름" });
    fireEvent.change(name, { target: { value: "저녁 정류장" } });
    fireEvent.change(search(), { target: { value: " 루미 " } });
    expect(portraits()).toEqual([button("캐릭터 선택: 루미")]);
    expect(button(draft.name).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("내 캐릭터"));
    expect(screen.queryByRole("list", { name: "캐릭터 모델" })).toBeNull();
    expect(screen.queryByText("일치하는 캐릭터가 없어요.")).toBeNull();
    fireEvent.click(button(draft.name));
    expect(f.assets.select).toHaveBeenCalledWith(draft);
    fireEvent.click(button("캐릭터 검색 지우기"));
    expect(document.activeElement).toBe(search());
    expect(portraits()).toEqual([button(`캐릭터 선택: ${custom.name}`)]);
    fireEvent.click(button("전체 캐릭터"));
    fireEvent.change(search(), { target: { value: "ＳＨＩＯＮoriginal" } });
    expect(portraits()).toEqual([button("캐릭터 선택: 시온")]);
    fireEvent.keyDown(search(), { key: "Escape", isComposing: true });
    expect(portraits()).toHaveLength(1);
    fireEvent.keyDown(search(), { key: "Escape" });
    expect(portraits()).toHaveLength(7);
    expect(name.getAttribute("value")).toBe("저녁 정류장");
  });

  it("초성 검색으로 원고와 표시 이름을 함께 찾고 완성한 이름은 다른 인물과 섞지 않는다", () => {
    const f = fixture();
    const draft = { name: "루미의 외출", modelId: f.lumi.id, documentId: "draft" };
    render(f.view({ entries: [draft] }));
    fireEvent.change(search(), { target: { value: " ㄹ ㅁ " } });
    expect(portraits()).toEqual([button("캐릭터 선택: 루미")]);
    expect(button(draft.name)).toBeTruthy();
    fireEvent.change(search(), { target: { value: "라면" } });
    expect(screen.getByRole("status").textContent).toContain("일치하는 캐릭터가 없어요.");
    fireEvent.change(search(), { target: { value: "Ｌｕｍｉ" } });
    expect(portraits()).toEqual([button("캐릭터 선택: 루미")]);
    expect(f.h.loadModelFromLibraryEntry).not.toHaveBeenCalled();
  });

  it("전체 검색에서도 저장한 변형을 집계하고, 초성 입력을 마친 뒤에만 결과에 초점을 옮긴다", () => {
    const f = fixture();
    const h = { ...f.h, savedFullStates: { "여름 방학": { modelId: f.lumi.id }, 겨울: { modelId: f.lumi.id } } };
    const { container } = render(<CharacterShaperLibrary h={vrmPoserHostFixture(h)} binding={f.binding} assets={f.assets} onCreate={f.onCreate} />);
    const input = search();
    input.focus();
    fireEvent.change(input, { target: { value: "ㅇㄹㅂㅎ" } });
    const result = screen.getByRole("combobox", { name: "저장한 변형 열기" });
    expect(screen.getByRole("option", { name: "여름 방학" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "겨울" })).toBeNull();
    expect(container.querySelector(".character-library__heading [aria-live]")?.textContent).toBe("1");
    fireEvent.keyDown(input, { key: "ArrowDown", isComposing: true });
    fireEvent.keyDown(input, { key: "ArrowDown", keyCode: 229 });
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(document.activeElement).toBe(result);
    expect(f.h.loadModelFromLibraryEntry).not.toHaveBeenCalled();
  });

  it("내 캐릭터에 저장한 변형만 남아도 빈 목록으로 잘못 안내하지 않는다", () => {
    const f = fixture();
    const h = { ...f.h, savedFullStates: { 여름방학: { modelId: f.lumi.id } } };
    render(<CharacterShaperLibrary h={vrmPoserHostFixture(h)} binding={f.binding} assets={f.assets} onCreate={f.onCreate} />);
    fireEvent.click(button("내 캐릭터"));
    expect(screen.getByRole("option", { name: "여름방학" })).toBeTruthy();
    expect(document.querySelector(".character-library__heading [aria-live]")?.textContent).toBe("1");
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.change(search(), { target: { value: "겨울" } });
    expect(screen.getByRole("status").textContent).toContain("일치하는 캐릭터가 없어요.");
  });

  it("새 스타일 생성·파일 가져오기와 현재 외형 저장을 분리하고 저장에 실패하면 이름을 유지한다", async () => {
    const f = fixture();
    f.assets.create.mockResolvedValueOnce(false);
    const { rerender } = render(f.view());
    const name = screen.getByRole("textbox", { name: "새 캐릭터 이름" });
    const save = button("현재 외형을 새 원고로 저장");
    expect(save.hasAttribute("disabled")).toBe(true);
    fireEvent.change(name, { target: { value: "우산을 든 루미" } });
    fireEvent.click(save);
    await waitFor(() => expect(f.assets.create).toHaveBeenCalledWith("우산을 든 루미"));
    rerender(f.view({ error: "현재 저장할 수 없어요." }));
    expect(screen.getByRole("alert").textContent).toContain("현재 저장할 수 없어요.");
    expect(name.getAttribute("value")).toBe("우산을 든 루미");
    fireEvent.click(button("목록 다시 읽기"));
    expect(f.assets.reload).toHaveBeenCalledOnce();
    rerender(f.view({ busy: true }));
    expect(save.hasAttribute("disabled")).toBe(true);
    expect(button("캐릭터 선택: 시온").hasAttribute("disabled")).toBe(true);
    expect(button("캐릭터 만들기").hasAttribute("disabled")).toBe(true);
    expect(button("캐릭터 가져오기").hasAttribute("disabled")).toBe(true);
    rerender(f.view());
    fireEvent.click(save);
    await waitFor(() => expect(name.getAttribute("value")).toBe(""));
    expect(f.onCreate).not.toHaveBeenCalled();
    fireEvent.click(button("캐릭터 만들기"));
    expect(f.onCreate).toHaveBeenCalledOnce();
    const input = screen.getByLabelText("캐릭터 파일(VRM) 가져오기");
    const open = vi.spyOn(input, "click");
    fireEvent.click(button("캐릭터 가져오기"));
    expect(open).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { files: [new File([""], "루미.vrm")] } });
    expect(f.h.handleFileChange).toHaveBeenCalledOnce();
    expect(f.binding.cancelPreview).toHaveBeenCalledOnce();
  });
});
