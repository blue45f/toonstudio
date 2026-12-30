// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigationType, type Location } from "react-router-dom";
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
import { StudioStagePageCast } from "./StudioStageCastShelf";
import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div />,
}));
vi.mock("./StudioBg3dEditorSidebar", () => ({ StudioBg3dEditorSidebar: () => null }));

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

describe.each(["장면 도우미", "고급 패널"])("%s에서 원고 인물 도구로 이동", panel => {
  function renderTools(entry: string | Partial<Location>) {
    const h = createHost();
    const professional = panel === "고급 패널";
    render(
      <MemoryRouter initialEntries={[entry]}>
        {professional
          ? <StudioUnifiedStageInspector h={{ handleInsert: h.handleInsert }} activeStage="pose" onSelectStage={vi.fn()} />
          : <StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />}
        <RouteState />
      </MemoryRouter>,
    );
    if (!professional) {
      fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
      fireEvent.click(screen.getByRole("button", { name: /인물·포즈/ }));
    }
    const tools = within(screen.getByRole(professional ? "navigation" : "group", { name: "인물 제작 도구" }));
    return { h, tools };
  }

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
    const { h, tools } = renderTools({ pathname, search, hash: "#frame-8", state });
    const link = tools.getByRole("link", { name });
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
    const { tools } = renderTools(`${base}/bg3d?page=two#cut-4`);
    expect(tools.getByRole("link", { name: /포즈 편집기/ }).getAttribute("href")).toBe(`${base}/poser?page=two#cut-4`);
    expect(tools.getByRole("link", { name: /새 캐릭터 만들기/ }).getAttribute("href")).toBe(`${base}/character?page=two#cut-4`);
  });

  it("영문 포즈 편집기는 독립 인형 대신 원고의 인물을 편집한다", () => {
    const { lang, setLang } = useI18n.getState();
    const { tools } = renderTools("/studio/bg3d");
    try {
      act(() => setLang("en"));
      expect(tools.getByRole("link", { name: /Pose editor.*page character/i }).getAttribute("href")).toBe("/studio/canvas/poser");
      expect(tools.getByRole("link", { name: /Create a character/i }).getAttribute("href")).toBe("/studio/character");
    } finally {
      act(() => setLang(lang));
    }
  });
});

describe("배경에 원고 인물 배치", () => {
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

function manuscriptCast() {
  const scene = createStudioVrmSceneDocument();
  const { characters } = createStudioShared3dSceneSession([
    { elementId: "lead", label: "루미", scene },
    { elementId: "support", label: "루미", scene },
    { elementId: "classmate", label: "한 여름", scene },
    { elementId: "guest", label: "Morgan", scene, locked: true },
  ]);
  const host = createHost({
    cutDocumentKey: "doc", sharedStageSessionScopeKey: "stage", sharedCharacters: characters,
    sharedCharacterCaptureElementIds: characters.map(actor => actor.elementId),
    sharedCharacterStatuses: Object.fromEntries(characters.map(actor => [actor.runtimeKey, "ready" as const])),
    includeSharedCharactersInCapture: true, commitSharedCharacterTransform: vi.fn(), selectSharedStageMutation: vi.fn(),
    setSelectedSharedCharacterElementId: vi.fn(), setSelectedIds: vi.fn(),
  });
  return { host, characters };
}

describe("현재 장면의 원고 인물 찾기", () => {
  it("같은 이름의 두 번째 인물을 선택해 기존 배치 화면으로 이동하고 원본과 카메라를 그대로 둔다", () => {
    const { host, characters } = manuscriptCast();
    const selected = vi.fn((id: string) => Object.assign(host, {
      effectiveSelectedSharedCharacterElementId: id,
      effectiveSelectedSharedCharacter: characters.find(actor => actor.elementId === id),
    }));
    Object.assign(host, { setSelectedSharedCharacterElementId: selected });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /인물·포즈/ }));
    const shelf = within(screen.getByRole("region", { name: "원고 인물 배치" }));
    expect(shelf.getByRole("button", { name: /Morgan.*잠김/ })).toHaveProperty("disabled", true);
    const input = shelf.getByRole("searchbox", { name: "원고 인물 검색" });
    fireEvent.change(input, { target: { value: "한여름" } });
    expect(shelf.getAllByRole("button")).toHaveLength(1);
    expect(shelf.getByRole("button", { name: /한 여름/ })).toBeTruthy();
    fireEvent.change(input, { target: { value: "일치하지 않음" } });
    fireEvent.click(shelf.getByRole("button", { name: "검색 지우기" }));
    const person = shelf.getByRole("button", { name: "2. 루미 · 원고 인물" });
    person.focus();
    fireEvent.click(person, { detail: 0 });
    expect(selected).toHaveBeenCalledExactlyOnceWith("support");
    expect(host.setSelectedIds).toHaveBeenCalledExactlyOnceWith(new Set());
    expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange");
    expect(screen.getByTestId("linked-cast-position").textContent).toContain("2. 루미 · 원고 인물");
    expect(host.commitSharedCharacterTransform).not.toHaveBeenCalled();
    expect(host.selectSharedStageMutation).not.toHaveBeenCalled();
    expect(host.applyCameraPreset).not.toHaveBeenCalled();
    expect(host.handleInsert).not.toHaveBeenCalled();
  });

  it("연결을 해제하거나 원고가 바뀌면 기존 검색어를 남기지 않고 새 연결을 만들지 않는다", () => {
    const { host } = manuscriptCast();
    const onArrange = vi.fn();
    const shelf = () => <StudioStagePageCast h={host} busy={false} onArrange={onArrange} />;
    const view = render(shelf());
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ｍｏｒｇａｎ" } });
    expect(screen.getAllByRole("button")).toHaveLength(1);
    Object.assign(host, { cutDocumentKey: "other" });
    view.rerender(shelf());
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
    Object.assign(host, { includeSharedCharactersInCapture: false, sharedCharacterCaptureElementIds: [] });
    view.rerender(shelf());
    expect(screen.queryByRole("region")).toBeNull();
    expect(host.selectSharedStageMutation).not.toHaveBeenCalled();
    expect(onArrange).not.toHaveBeenCalled();
  });

  it.each(["장면", "원고", "잠금", "원본", "준비 상태", "연결", "중복 ID", "고정 컷", "캡처", "배치 중"])(
    "선택 직전 %s 상태가 바뀌면 다른 인물을 선택하거나 작업 화면을 닫지 않는다", change => {
      const { host, characters } = manuscriptCast();
      const onArrange = vi.fn();
      render(<StudioStagePageCast h={host} busy={false} onArrange={onArrange} />);
      const person = screen.getByRole("button", { name: "1. 루미 · 원고 인물" });
      const actor = characters[0];
      if (!actor) throw new Error("원고 인물이 필요합니다.");
      if (change === "장면") Object.assign(host, { sharedStageSessionScopeKey: "another" });
      if (change === "원고") Object.assign(host, { cutDocumentKey: "another" });
      if (change === "잠금") Object.assign(host, { sharedCharacters: [{ ...actor, locked: true }] });
      if (change === "원본") Object.assign(host, { sharedCharacters: [{ ...actor, runtimeKey: "replaced" }],
        sharedCharacterStatuses: { replaced: "ready" } });
      if (change === "준비 상태") Object.assign(host, { sharedCharacterStatuses: {} });
      if (change === "연결") Object.assign(host, { sharedCharacterCaptureElementIds: ["support"] });
      if (change === "중복 ID") Object.assign(host, { sharedCharacters: [actor, actor] });
      if (change === "고정 컷") Object.assign(host, { frozenCut: true });
      if (change === "캡처") Object.assign(host, { captureInFlightRef: { current: true } });
      if (change === "배치 중") Object.assign(host, { placementActive: true });
      fireEvent.click(person);
      expect(host.setSelectedIds).not.toHaveBeenCalled();
      expect(host.setSelectedSharedCharacterElementId).not.toHaveBeenCalled();
      expect(onArrange).not.toHaveBeenCalled();
    },
  );
});
