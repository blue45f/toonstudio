// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createHost } from "./studio-bg3d-assistant-test-host";
import * as spawner from "./studio-stage-actor-spawner";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { StudioStageObjectPicker } from "./StudioStageObjectPicker";
import { StudioStageFilePlacement } from "./StudioStageGeneratedModel";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="scene-viewport" />,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const button = (name: string) => screen.getByRole("button", { name });
function scene() {
  const customModels: { id: string; modelId: string }[] = [];
  const h = createHost({ customModels, importMarketplaceModelFiles: vi.fn() });
  const importer = vi.spyOn(spawner, "importStageActors").mockImplementation(async (_h, entries, _fetch, isCurrent) => {
    if (!isCurrent?.()) return false;
    customModels.push(...entries.map(({ entry }) => ({ id: entry.id, modelId: entry.id })));
    return true;
  });
  const professional = vi.fn();
  render(<StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={professional} />);
  const assistant = screen.getByTestId("studio-bg3d-scene-assistant");
  fireEvent.click(button("공간과 소품"));
  const shelf = within(screen.getByTestId("unified-stage-catalog"));
  const search = (value: string) => fireEvent.change(shelf.getByRole("searchbox"), { target: { value } });
  return { assistant, h, importer, professional, shelf, search, customModels };
}

describe("장면 도우미에서 공간과 소품 바로 놓기", () => {
  it.each([{ placementSession: { phase: "preview" } }, { placementActive: true }])(
    "배치 도중 ‘장면에 더하기’를 열면 기존 위치를 확정하거나 취소할 때까지 다른 소재를 놓지 않는다 (%o)", placement => {
      const h = createHost({ primitives: [{ id: "room" }], importMarketplaceModelFiles: vi.fn() });
      const professional = vi.fn();
      const { rerender } = render(<StudioBg3dSceneAssistantWorkspace h={{ ...h, ...placement }} onOpenProfessional={professional} />);
      fireEvent.click(screen.getByRole("button", { name: /배경 바꾸기/ }));
      expect(screen.getByText(/먼저 ‘이 위치에 배치’/).getAttribute("role")).toBe("status");
      expect(screen.queryByRole("button", { name: "공간과 소품" })).toBeNull();
      expect(screen.queryByRole("button", { name: /노을 옥상/ })).toBeNull();
      expect(h.importMarketplaceModelFiles).not.toHaveBeenCalled();
      expect(h.addSceneTemplate).not.toHaveBeenCalled();

      rerender(<StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={professional} />);
      fireEvent.click(button("공간과 소품"));
      expect(screen.getByTestId("unified-stage-catalog")).toBeTruthy();
    },
  );

  it("내 GLB에서 개인 파일을 바로 검수하고 배치 단계로 진행한다", async () => {
    const controller = new AbortController();
    const insert = vi.fn<NonNullable<spawner.StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const h = createHost({
      beginStageImport: () => ({ signal: controller.signal, isCurrent: () => true, allowInitialCamera: true }),
      importMarketplaceModelFiles: insert,
    });
    const professional = vi.fn();
    render(<StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={professional} />);
    fireEvent.click(button("내 GLB"));
    const header = new Uint32Array([0x46546c67, 2, 24, 4, 0x4e4f534a, 0x20207d7b]);
    const file = new File([header], "작업실.glb", { type: "model/gltf-binary" });
    fireEvent.change(screen.getByLabelText("이 기기의 GLB 파일"), { target: { files: [file] } });
    fireEvent.click(await screen.findByRole("button", { name: /^배경$/u }));
    fireEvent.click(button("오른쪽으로 90° 돌리기"));
    fireEvent.click(button("이 컷의 무대에 놓기"));
    await waitFor(() => expect(insert).toHaveBeenCalledTimes(1));
    const call = insert.mock.calls[0];
    expect(call?.[0]).toEqual([file]);
    expect(call?.[1]).toEqual({ status: "unknown", commercialUse: false });
    expect(call?.[4]).toEqual([{ source: "user-file", classification: "prop", heightMeters: 3, yawOffsetRadians: Math.PI / 2 }]);
    expect(professional).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-step")).toBe("arrange"));
  });

  it("배치가 실패하면 다시 시도에 초점을 옮기고 취소하면 파일과 높이, 방향을 유지한다", async () => {
    const host = createHost({
      beginStageImport: () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: true }),
      importMarketplaceModelFiles: vi.fn().mockResolvedValue(false),
    });
    const placed = vi.fn();
    render(<StudioStageFilePlacement host={host} ready initialRole="prop" onPlaced={placed} />);
    const header = new Uint32Array([0x46546c67, 2, 24, 4, 0x4e4f534a, 0x20207d7b]);
    const file = new File([header], "소품.glb");
    fireEvent.change(screen.getByLabelText("이 기기의 GLB 파일"), { target: { files: [file] } });
    const open = await screen.findByRole("button", { name: "이 컷의 무대에 놓기" });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "13.2" } });
    fireEvent.click(button("왼쪽으로 90° 돌리기"));
    open.focus();
    fireEvent.click(open);
    const retry = await screen.findByRole("button", { name: "다시 시도" });
    expect(document.activeElement).toBe(retry);
    fireEvent.click(retry);
    await waitFor(() => expect(host.importMarketplaceModelFiles).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(document.activeElement).toBe(button("다시 시도")));
    fireEvent.click(button("취소"));
    expect(document.activeElement).toBe(open);
    expect(screen.getByRole("spinbutton")).toHaveProperty("value", "13.2");
    expect(screen.getByText("배치 방향 -90°")).toBeTruthy();
    expect(placed).not.toHaveBeenCalled();
  });

  it("인물 탭의 내 GLB는 기존 카메라를 유지하고 방금 추가한 인물에만 구도 안내를 붙인다", async () => {
    const cast = [{ id: "room", modelId: "room-source" }];
    const setStageCastFrameHint = vi.fn(), onPlaced = vi.fn();
    const importer = vi.fn<NonNullable<spawner.StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>()
      .mockImplementation(async () => { cast.push({ id: "new-actor", modelId: "model" }); return true; });
    const h = { getCustomModels: () => cast, setStageCastFrameHint,
      beginStageImport: () => ({ signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: false }),
      importMarketplaceModelFiles: importer };
    vi.spyOn(spawner, "findStageActorSpace").mockReturnValue({ position: [1, 0.1, 0], rotationYRadians: 0.4, revealRoomId: "room" });
    render(<StudioStageFilePlacement host={h} ready initialRole="character" onPlaced={onPlaced} />);
    const file = new File([new Uint32Array([0x46546c67, 2, 24, 4, 0x4e4f534a, 0x20207d7b])], "모델.glb");
    fireEvent.change(screen.getByLabelText("이 기기의 GLB 파일"), { target: { files: [file] } });
    expect((await screen.findByRole("button", { name: "인물" })).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("이 컷의 무대에 놓기"));
    await waitFor(() => expect(onPlaced).toHaveBeenCalledOnce());
    expect(setStageCastFrameHint).toHaveBeenCalledExactlyOnceWith({ actorId: "new-actor", roomId: "room" });
    expect(importer.mock.calls[0][4]).toEqual([{
      source: "user-file", classification: "character", heightMeters: 1.7, position: [1, 0.1, 0], rotationYRadians: 0.4,
    }]);
    expect(importer.mock.calls[0][5]).toBeUndefined();
  });

  it("새 인물을 놓을 때 잠근 배역을 피해 빈 위치를 고르고 숨긴 배역은 세지 않는다", () => {
    const person = { id: "a", modelId: "guest", position: [0, 0, 0] as const, locked: true };
    const actor = { ...person, id: "b", position: [0.68, 0, 0] as const };
    const h = createHost({
      customModels: [person, actor], genericModelClassifications: new Map([["guest", "character"]]),
    });
    expect(spawner.findStageActorSpace(h, 1.7)).toEqual({ position: [-0.68, 0, 0] });
    expect(spawner.findStageActorSpace({ ...h, customModels: [person, { ...actor, visible: false }] }, 1.7))
      .toEqual({ position: [0.68, 0, 0] });
    expect(person.position).toEqual([0, 0, 0]);
  });

  it("장면과 인물 목록을 공간 미리보기와 교대하고, 찾은 묶음 전체를 한 번에 배치한다", async () => {
    const { assistant, importer, search, customModels, h, professional } = scene();
    expect(screen.queryByTestId("webtoon-stage-library")).toBeNull();
    expect(assistant.querySelectorAll("[data-stage-scene-preview]")).toHaveLength(1);
    const preview = () => assistant.querySelector("[data-stage-scene-preview]")?.textContent;
    const before = preview();
    fireEvent.click(button("다음 장면 보기"));
    expect(preview()).not.toBe(before);
    search("찾을 수 없는 장소");
    expect(assistant.querySelector("[data-stage-scene-preview]")).toBeNull();
    expect(screen.queryByRole("button", { name: "이 장면으로 시작" })).toBeNull();
    search("야간 수사");
    expect(preview()).toContain("추리 누아르 야간 수사");
    expect(importer).not.toHaveBeenCalled();
    fireEvent.click(button("이 장면으로 시작"));
    await waitFor(() => expect(assistant.dataset.step).toBe("arrange"));
    expect(importer).toHaveBeenCalledOnce();
    expect(customModels.map(model => model.modelId)).toEqual([
      "tripo-stage-detective-office", "meshy-prop-open-laptop", "meshy-prop-adventurer-goggles",
    ]);
    expect(importer.mock.calls[0][1][0].initialCamera).toBeDefined();
    expect(importer.mock.calls[0][3]).toBeTypeOf("function");
    expect(h.focusSelectedEntity).not.toHaveBeenCalled();
    expect(professional).not.toHaveBeenCalled();
  });

  it("장르 묶음 확대본을 못 읽으면 카드로 돌아가고 단일 소품에는 없는 경로를 만들지 않는다", () => {
    const { assistant, search, importer } = scene();
    search("야간 수사");
    const shot = () => assistant.querySelector("[data-stage-scene-preview] picture");
    const path = "/assets/3d/webtoon-scenes/previews/bundle-noir-detective-nightshift.webp";
    expect(shot()?.querySelector("source")?.srcset).toBe(path);
    const image = shot()?.querySelector("img");
    if (!image) throw new Error("장면 확대본을 찾을 수 없습니다.");
    expect(image.getAttribute("loading")).toBe("lazy");
    expect(image.getAttribute("fetchpriority")).toBe("high");
    Object.defineProperty(image, "currentSrc", { value: "https://example.test" + path });
    fireEvent.error(image);
    expect(shot()?.querySelector("source")).toBeNull();
    expect(shot()?.querySelector("img")?.src).toContain("/catalog/noir-detective-nightshift.webp");
    expect(shot()?.querySelector("img")?.getAttribute("loading")).toBe("eager");
    const fallback = shot();
    search("탐정 사무실 책상");
    expect(shot()).not.toBe(fallback);
    expect(fallback?.querySelector("source")).toBeNull();
    expect(shot()?.querySelector("source")?.srcset).toBe("/assets/3d/webtoon-scenes/previews/location-tripo-stage-detective-office.webp");
    expect(shot()?.querySelector("img")?.src).toContain("/catalog/tripo-stage-detective-office.webp");
    search("토끼 젤라토");
    expect(shot()?.querySelector("source")).toBeNull();
    expect(shot()?.querySelector("img")?.src).toContain("/catalog/webtoon-strawberry-gelato.webp");
    expect(importer).not.toHaveBeenCalled();
  });

  it("모바일에서 검색 결과가 없으면 시작 버튼을 없애고, 목록을 전환해도 원고에 추가하지 않는다", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 1023px)", addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    const { assistant, search, importer } = scene();
    expect(assistant.dataset.sheetState).toBe("full");
    search("창가 카페에서 작업하기");
    expect(button("이 장면으로 시작 · 창가 카페에서 작업하기")).toBeTruthy();
    search("찾을 수 없는 장소");
    expect(screen.queryByRole("button", { name: /^이 장면으로 시작/u })).toBeNull();
    fireEvent.click(button("장면과 인물"));
    expect(screen.getByTestId("webtoon-stage-library")).toBeTruthy();
    expect(screen.queryByTestId("unified-stage-catalog")).toBeNull();
    expect(importer).not.toHaveBeenCalled();
  });

  it("모델을 읽는 중 작업이 닫히면 이전 묶음을 커밋하지 않는다", async () => {
    const { h, importer, search, shelf, assistant } = scene();
    importer.mockImplementationOnce(async (_host, _models, _fetch, isCurrent) => {
      expect(isCurrent?.()).toBe(true);
      Object.assign(h, { open: false });
      return isCurrent?.() ?? false;
    });
    search("야간 수사");
    fireEvent.click(shelf.getByTestId("unified-genre-bundle-noir-detective-nightshift"));
    await waitFor(() => expect(importer).toHaveBeenCalledOnce());
    expect(await importer.mock.results[0].value).toBe(false);
    expect(assistant.dataset.step).toBe("choose");
  });

  it("너비가 좁아도 긴 이름과 잠금을 표시하고 다음 물체는 시스템 선택창과 일치시킨다", () => {
    const id = "cup";
    const first = { id, modelId: "cup-model", name: "테이크아웃 아이스 커피 1", locked: true };
    const second = { id: "desk", modelId: "desk-model", name: "탐정 사무실 책상 세트 1" };
    const selectSceneEntity = vi.fn();
    const view = (key: string) => <StudioStageObjectPicker h={createHost({
      customModels: [first, second], selectedIds: new Set([key]), selectSceneEntity,
    })} busy={false} />;
    const rendered = render(view(id));
    const label = () => rendered.container.querySelector("[data-stage-selected-object]")?.textContent;
    expect(label()).toBe(first.name + " · 잠김");
    fireEvent.click(button("다음 물체 선택"));
    expect(selectSceneEntity).toHaveBeenCalledWith(second.id, false);
    rendered.rerender(view(second.id));
    expect(label()).toBe(second.name);
    expect(label()).toBe(screen.getByRole("option", { selected: true }).textContent);
  });
});
