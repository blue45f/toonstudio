// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import * as spawner from "./studio-stage-actor-spawner";
import * as framing from "./useStudioStageFraming";
import { STUDIO_STAGE_VRM_CHARACTER_CATALOG, STUDIO_STAGE_VRM_WEBTOON_CAST } from "./studio-stage-actor-catalog";
import { StudioStageObjectPicker } from "./StudioStageObjectPicker";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div />,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function RouteState() {
  const location = useLocation();
  const action = useNavigationType();
  return <output data-testid="route">{JSON.stringify({ action, state: location.state })}</output>;
}

function linkedActor() {
  const { characters } = createStudioShared3dSceneSession([
    { elementId: "lead", label: "루미", scene: createStudioVrmSceneDocument() },
  ]);
  const actor = characters[0];
  if (!actor) throw new Error("원고 인물이 필요합니다.");
  return actor;
}

describe("첫 배역을 불러온 뒤 배치 화면으로 이동", () => {
  it("선택한 장면에 모찌와 서윤을 함께 놓고 원고용 초상으로 기본 인물 여덟 명을 고른다", async () => {
    const add = vi.spyOn(spawner, "importStageActors").mockResolvedValue(true);
    const host = createHost({ importMarketplaceModelFiles: vi.fn(), beginStageImport: vi.fn() });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
    fireEvent.click(screen.getByRole("button", { name: /인물·포즈/ }));
    const shelf = screen.getByTestId("scene-assistant-unified-stage-cast");
    const cards = within(shelf);
    const names = STUDIO_STAGE_VRM_WEBTOON_CAST.map(entry => entry.labelKo);
    expect(names).toHaveLength(8);
    for (const name of names) expect(cards.getByText(name).closest("button")?.querySelector("img")).toBeTruthy();
    expect(add).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(cards.getByRole("button", { name: /서윤 · 모찌 함께 놓기/u }));
    });
    expect(add).toHaveBeenCalledOnce();
    expect(add.mock.calls[0][1].map(({ entry }) => entry.labelKo)).toEqual(["서윤", expect.stringMatching(/모찌/u)]);
    expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange");
  });

  it.each(["웹툰 배역", "VRM", "2인 대화"])("%s 선택 시 단독 배역의 카메라 결정을 다시 덮지 않는다", async choice => {
    const frameScene = vi.fn();
    vi.spyOn(framing, "useStudioStageFraming").mockReturnValue({ frameScene, chooseAngle: vi.fn(), status: "idle" });
    const webtoon = vi.spyOn(spawner, "importStageActors").mockResolvedValue(true);
    const catalog = vi.spyOn(spawner, "spawnStageActorOnHost").mockResolvedValue(true);
    const duo = vi.spyOn(spawner, "spawnDialogueDuoOnHost").mockResolvedValue(true);
    const host = createHost({ importMarketplaceModelFiles: vi.fn(), beginStageImport: vi.fn() });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
    fireEvent.click(screen.getByRole("button", { name: /인물·포즈/ }));
    const cards = within(screen.getByTestId("scene-assistant-unified-stage-cast"));
    const button = choice === "웹툰 배역" ? screen.getAllByTestId(/^webtoon-stage-add-/u)[0]
      : choice === "VRM" ? cards.getByText(STUDIO_STAGE_VRM_CHARACTER_CATALOG[0].labelKo)
      : cards.getByRole("button", { name: /2인 대화 투샷/ });
    await act(async () => { fireEvent.click(button); });
    expect(choice === "웹툰 배역" ? webtoon : choice === "VRM" ? catalog : duo).toHaveBeenCalledOnce();
    expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange");
    expect(frameScene).toHaveBeenCalledTimes(choice === "2인 대화" ? 1 : 0);
  });
});

describe("3D 배경과 원고 인물 사이 이동", () => {
  it.each([
    { pathname: "/studio/draft/scene-a", workId: null, tool: "poser", name: /포즈 편집기/ },
    { pathname: "/studio/p/series-a/d/page-1", workId: "page-1", tool: "character", name: /새 캐릭터 만들기/ },
  ])("$tool 도구에서 같은 원고의 페이지와 돌아갈 위치만 이어받는다", async ({ pathname, workId, tool, name }) => {
    const studioWorkspaceReturn = {
      version: 1, entryKey: "origin", pathname, search: "?workspace=design&page=two", hash: "#frame-4",
      workId, remixSourceWorkId: null,
    };
    const state = { studioWorkspaceReturn, studioBg3dEditTarget: { pageId: "stage-only" } };
    const search = "?workspace=3d&room=team-a&page=two&language=ko&focus=cut%3A8";
    const h = createHost();
    render(
      <MemoryRouter initialEntries={[{ pathname, search, hash: "#frame-8", state }]}>
        <StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />
        <RouteState />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
    fireEvent.click(screen.getByRole("button", { name: /인물·포즈/ }));
    const tools = screen.getByRole("group", { name: "인물 제작 도구" });
    const link = within(tools).getByRole("link", { name });
    const target = new URL(link.getAttribute("href") ?? "", window.location.origin);
    expect(target.origin).toBe(window.location.origin);
    expect(target.pathname).toBe(pathname);
    expect(target.hash).toBe("#frame-8");
    expect(Object.fromEntries(target.searchParams)).toEqual({
      workspace: "3d", tool3d: tool, room: "team-a", page: "two", language: "ko", focus: "cut:8",
    });
    link.focus();
    expect(document.activeElement).toBe(link);
    fireEvent.click(link, { detail: 0 });
    await waitFor(() => expect(screen.getByTestId("route").textContent)
      .toBe(JSON.stringify({ action: "REPLACE", state: { studioWorkspaceReturn } })));
    expect(h.handleInsert).not.toHaveBeenCalled();
  });

  it.each(["/studio/work/current", "/studio/remix/from-work"])("%s 양쪽 도구가 원고의 주소와 컷을 보존한다", base => {
    render(
      <MemoryRouter initialEntries={[`${base}/bg3d?page=two#cut-4`]}>
        <StudioBg3dSceneAssistantWorkspace h={createHost()} onOpenProfessional={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
    fireEvent.click(screen.getByRole("button", { name: /인물·포즈/ }));
    expect(screen.getByRole("link", { name: /포즈 편집기/ }).getAttribute("href")).toBe(`${base}/poser?page=two#cut-4`);
    expect(screen.getByRole("link", { name: /새 캐릭터 만들기/ }).getAttribute("href")).toBe(`${base}/character?page=two#cut-4`);
  });

  it("작업실에서 온 인물의 첫 장소는 기존 배경을 교체하지 않고 바로 적용한다", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const h = createHost({ sharedCharacterCaptureElementIds: ["lead"] });
    render(<StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />);
    expect(screen.queryByText("선택하면 현재 장면을 바꿔요")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /밤의 방/ }));
    expect(confirm).not.toHaveBeenCalled();
    expect(h.addSceneTemplate).toHaveBeenCalledExactlyOnceWith("bedroom");
    expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange");
  });

  it.each([
    { operation: "update" as const }, { canUndo: true }, { canRedo: true }, { primitives: [{ id: "room" }] },
  ])("기존 장면이나 편집 이력이 있으면 취소한 교체를 실행하지 않는다 %j", overrides => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const h = createHost({ sharedCharacterCaptureElementIds: ["lead"], ...overrides });
    render(<StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />);
    const steps = screen.getByRole("navigation", { name: "장면 제작 단계" });
    fireEvent.click(within(steps).getByRole("button", { name: "1. 장면 고르기" }));
    expect(screen.getByText("선택하면 현재 장면을 바꿔요")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /밤의 방/ }));
    expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("밤의 방"));
    expect(h.addSceneTemplate).not.toHaveBeenCalled();
    expect(h.applyCameraPreset).not.toHaveBeenCalled();
  });

  it("한 명만 연결됐을 때 선택한 물체에서 원고 인물로 이동하고 목록에 초점을 돌려준다", () => {
    const actor = linkedActor();
    const h = createHost({
      customModels: [{ id: "linked:lead", name: "정류장" }], selectedIds: new Set(["linked:lead"]),
      sharedCharacters: [actor], sharedCharacterCaptureElementIds: [actor.elementId],
      sharedCharacterStatuses: { [actor.runtimeKey]: "ready" },
      setSelectedSharedCharacterElementId: vi.fn(), selectSceneEntity: vi.fn(), commitSharedCharacterTransform: vi.fn(),
    });
    const view = render(<StudioStageObjectPicker h={h} busy />);
    const shortcut = screen.getByRole("button", { name: "내 인물 조정" });
    expect(shortcut).toHaveProperty("disabled", true);
    expect(shortcut.classList.contains("min-h-11")).toBe(true);
    expect(shortcut.classList.contains("min-w-11")).toBe(true);
    fireEvent.click(shortcut);
    expect(h.setSelectedIds).not.toHaveBeenCalled();
    view.rerender(<StudioStageObjectPicker h={h} busy={false} />);
    shortcut.focus();
    expect(document.activeElement).toBe(shortcut);
    fireEvent.click(shortcut, { detail: 0 });
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "장면에서 편집할 물체" }));
    expect(h.setSelectedIds).toHaveBeenCalledExactlyOnceWith(new Set());
    expect(h.setSelectedSharedCharacterElementId).toHaveBeenCalledExactlyOnceWith(actor.elementId);
    expect(h.selectSceneEntity).not.toHaveBeenCalled();
    expect(h.commitSharedCharacterTransform).not.toHaveBeenCalled();
    for (const blocked of [
      { selectedIds: new Set<string>() }, { selectedIds: new Set(["a", "b"]) }, { frozenCut: true },
      { sharedCharacters: [{ ...actor, locked: true }] }, { sharedCharacterStatuses: {} },
      { sharedCharacterCaptureElementIds: [] }, { sharedCharacterCaptureElementIds: ["other"] },
      { sharedCharacters: [actor, { ...actor, elementId: "other" }] }, { includeSharedCharactersInCapture: false },
    ]) {
      view.rerender(<StudioStageObjectPicker h={{ ...h, ...blocked }} busy={false} />);
      expect(screen.queryByRole("button", { name: "내 인물 조정" })).toBeNull();
    }
  });

  it("영문에서도 예시 인물 추가와 원고 인물 출력 제외를 구분한다", () => {
    const { lang, setLang } = useI18n.getState();
    const actor = linkedActor();
    const h = createHost({
      sharedCharacters: [actor], sharedCharacterCaptureElementIds: [actor.elementId], importMarketplaceModelFiles: vi.fn(),
      includeSharedCharactersInCapture: true, selectSharedStageMutation: vi.fn(),
      sharedCharacterStatuses: { [actor.runtimeKey]: "ready" },
    });
    render(<StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />);
    try {
      act(() => setLang("en"));
      expect(screen.getByRole("button", { name: "Keep linked cast", pressed: true })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Add sample cast", pressed: false })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Exclude linked characters from output" }));
      expect(h.selectSharedStageMutation).toHaveBeenCalledExactlyOnceWith("background-only");
    } finally {
      act(() => setLang(lang));
    }
  });
});
