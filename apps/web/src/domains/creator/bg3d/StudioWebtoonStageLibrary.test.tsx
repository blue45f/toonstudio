// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Group } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as catalogReview from "./studio-stage-catalog-review";
import { STUDIO_STAGE_QUICK_PROP_CATALOG } from "./studio-stage-actor-catalog";
import { STAGE_COMPANIONS } from "./studio-stage-character-props";
import { STAGE_BACKDROPS } from "./studio-stage-scenery";
import { STAGE_TABLE_PROPS } from "./studio-stage-table-props";
import { CERAMIC_WORKSHOP, WORKSHOP_CAST } from "./studio-stage-workshop";
import { canFrameIncomingCast } from "./studio-stage-linked-cast";
import { StudioWebtoonStageLibrary, type AddWebtoonModels } from "./StudioWebtoonStageLibrary";
import { WEBTOON_STAGE_CAST, WEBTOON_STAGE_PROPS, WEBTOON_STAGE_SCENES, planWebtoonStageScene, type WebtoonStageCast } from "./studio-stage-webtoon-scenes";

const host = { importMarketplaceModelFiles: vi.fn(), deviceQuality: { profile: "mobile" } };
const floorProps = STUDIO_STAGE_QUICK_PROP_CATALOG.filter(entry => entry.besideCast);
const propCount = WEBTOON_STAGE_PROPS.length + STAGE_COMPANIONS.length + STAGE_BACKDROPS.length + STAGE_TABLE_PROPS.length + floorProps.length + 1;
const linked = {
  elementId: "lead", label: "주인공", runtimeKey: "lead-revision", placementHash: "sha256:placement",
  stageTransform: { position: [1.25, 0, -0.25], rotationY: 0.3 },
} as const;
const arriving = {
  ...host, operation: "insert" as const, liveSharedSceneSession: { enteringElementId: linked.elementId },
  sharedCharacters: [{ ...linked, stageTransform: { position: [0, 0, 0] as const, rotationY: 0 } }],
  includeSharedCharactersInCapture: true, hasPendingSharedCharacter: true, sharedCharacterCaptureElementIds: [] as string[],
};

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

/** 빈 무대에서는 거르기를 펼쳐야 배역·검색·공간을 만진다. */
function openFilters() {
  const toggle = screen.getByTestId("webtoon-stage-filter-toggle");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("searchbox")).toBeNull();
  fireEvent.click(toggle);
}

function expandCards(total: number) {
  const summary = screen.getByTestId("webtoon-stage-library").querySelector("details:not([open]) summary");
  if (summary) fireEvent.click(summary);
  for (let page = 12; page < total; page += 12) fireEvent.click(screen.getByTestId("webtoon-stage-show-more"), { detail: 1 });
  expect(screen.getAllByTestId(/^webtoon-stage-add-/u)).toHaveLength(total);
}

describe("웹툰 장면 선택", () => {
  it.each(["desktop", "mobile"] as const)("%s에서 다시 검수한 온실의 검색·미리보기와 추가에 같은 파일을 쓴다", profile => {
    const add = vi.fn<AddWebtoonModels>(), target = document.createElement("div");
    const h = { ...host, deviceQuality: { profile } };
    render(<StudioWebtoonStageLibrary h={h} goal="background" busy={false} onAdd={add} preview={{ target, onClose: vi.fn() }} />);
    openFilters();
    fireEvent.change(screen.getByRole("searchbox", { name: "장면 검색" }), { target: { value: "유리 온실" } });
    expect(within(target).getByRole("img").getAttribute("alt")).toBe("유리 온실의 비밀");
    fireEvent.click(screen.getByTestId("webtoon-stage-add-rose-hall"));
    const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "rose-hall")!;
    expect(add.mock.calls[0][1]).toEqual(planWebtoonStageScene(scene, profile, true));
  });

  it.each(["desktop", "mobile"] as const)("%s에서 보류된 오랑주리 소품·장면은 검색과 미리보기에도 노출하지 않는다", profile => {
    const selectableScenes = WEBTOON_STAGE_SCENES.filter(scene => scene.id !== "rose-hall");
    const held = catalogReview.STUDIO_STAGE_VISUAL_REVIEW_HOLDS[profile === "desktop" ? 0 : 1];
    const canSelect = catalogReview.canSelectStudioStageCatalogEntry;
    vi.spyOn(catalogReview, "canSelectStudioStageCatalogEntry").mockImplementation(entry =>
      canSelect(entry.id === held.id ? held : entry));
    const add = vi.fn<AddWebtoonModels>(), target = document.createElement("div");
    const h = { ...host, deviceQuality: { profile } };
    const { rerender } = render(<StudioWebtoonStageLibrary h={h} goal="props" busy={false} onAdd={add} />);
    expandCards(propCount - 1);
    expect(screen.queryByTestId("webtoon-stage-add-orangerie")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "건물과 소품 검색" }), { target: { value: "장미 온실" } });
    expect(screen.queryAllByTestId(/^webtoon-stage-add-/u)).toHaveLength(0);
    rerender(<StudioWebtoonStageLibrary h={h} goal="background" busy={false} onAdd={add} preview={{ target, onClose: vi.fn() }} />);
    expandCards(selectableScenes.length);
    expect(screen.queryByTestId("webtoon-stage-add-rose-hall")).toBeNull();
    const preview = within(target);
    for (const scene of selectableScenes) {
      expect(preview.getByRole("img").getAttribute("alt")).toBe(scene.labelKo);
      fireEvent.click(preview.getByRole("button", { name: "다음 장면 보기" }));
    }
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: "배경만" }));
    expect(screen.queryByTestId("webtoon-stage-add-rose-hall")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "장면 검색" }), { target: { value: "유리 온실" } });
    expect(screen.queryAllByTestId(/^webtoon-stage-add-/u)).toHaveLength(0);
    expect(preview.queryByRole("button", { name: "이 장면으로 시작" })).toBeNull();
    expect(add).not.toHaveBeenCalled();
  });

  it("원고 인물이 있으면 배경만 선택하고 기본 위치에서 시작할 때에만 인물용 구도를 허용한다", () => {
    const onAdd = vi.fn<AddWebtoonModels>();
    const lead = { ...linked, stageTransform: { position: [0, 0, 0] as const, rotationY: 0 } };
    const h = { ...host, sharedCharacters: [lead], sharedCharacterCaptureElementIds: [lead.elementId], operation: "insert" as const };
    expect(canFrameIncomingCast(h)).toBe(true);
    for (const state of [{ canUndo: true }, { canRedo: true }, { customModels: [{}] },
      { sharedCharacters: [linked] }, { sharedCharacterCaptureElementIds: ["other"] }, { operation: "update" as const }]) {
      expect(canFrameIncomingCast({ ...h, ...state })).toBe(false);
    }
    render(<StudioWebtoonStageLibrary h={h} goal="background" busy={false} onAdd={onAdd} />);
    const keep = screen.getByRole("button", { name: "원고 인물 유지" });
    const sample = screen.getByRole("button", { name: "예시 인물 추가" });
    expect(keep.getAttribute("aria-pressed")).toBe("true");
    expect(sample.getAttribute("aria-pressed")).toBe("false");
    const scene = WEBTOON_STAGE_SCENES[0];
    fireEvent.click(screen.getByTestId("webtoon-stage-add-" + scene.id));
    const items = onAdd.mock.calls[0][1];
    expect(items.every(item => item.entry.kind === "stage-prop")).toBe(true);
    expect(items[0].initialCamera).toMatchObject(scene.withCast);
    fireEvent.click(sample);
    expect(keep.getAttribute("aria-pressed")).toBe("false");
    expect(sample.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("webtoon-stage-add-" + scene.id));
    expect(onAdd).toHaveBeenLastCalledWith(scene.labelKo, planWebtoonStageScene(scene, "mobile", true));
    fireEvent.click(keep);
    fireEvent.click(screen.getByTestId("webtoon-stage-add-" + scene.id));
    expect(onAdd).toHaveBeenLastCalledWith(scene.labelKo, items);
  });

  it.each(["desktop", "mobile"] as const)("%s에서 인물을 기다리며 찾은 온실을 준비 후 인물 구도로 한 번만 놓는다", profile => {
    const onAdd = vi.fn<AddWebtoonModels>();
    const h = { ...arriving, deviceQuality: { profile } };
    const library = () => <StudioWebtoonStageLibrary h={h} goal="background" busy={false} onAdd={onAdd} />;
    const { rerender } = render(library());
    const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "rose-hall");
    if (!scene) throw new Error("온실 장면이 필요합니다.");
    const query = screen.getByRole<HTMLInputElement>("searchbox", { name: "장면 검색" });
    const space = screen.getByRole<HTMLSelectElement>("combobox", { name: "공간 필터" });
    expect(query.disabled || space.disabled).toBe(false);
    fireEvent.change(query, { target: { value: "유리 온실" } });
    fireEvent.change(space, { target: { value: scene.scenery } });
    const card = screen.getByTestId("webtoon-stage-add-rose-hall");
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("‘배경만’");
    expect(screen.getByTestId("webtoon-stage-library").getAttribute("aria-describedby")).toBe(notice.id);
    expect(screen.getByRole("button", { name: "배경만" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText(/작업실에서 만든 인물/)).toBeNull();
    expect(card.hasAttribute("disabled")).toBe(true);
    fireEvent.click(card);
    expect(onAdd).not.toHaveBeenCalled();
    h.hasPendingSharedCharacter = false;
    h.sharedCharacterCaptureElementIds = [linked.elementId];
    rerender(library());
    expect([query.value, space.value]).toEqual(["유리 온실", scene.scenery]);
    expect(screen.getByText(/작업실에서 만든 인물/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "원고 인물 유지" }).getAttribute("aria-pressed")).toBe("true");
    expect(card.hasAttribute("disabled")).toBe(false);
    fireEvent.click(card);
    expect(onAdd).toHaveBeenCalledOnce();
    expect(onAdd.mock.calls[0][1].every(item => item.entry.kind === "stage-prop")).toBe(true);
    expect(onAdd.mock.calls[0][1][0].initialCamera).toMatchObject(scene.withCast);
  });

  it.each(["배경만", "인물과 함께"])("인물을 불러오는 중에도 ‘%s’ 버튼을 눌러 바로 놓을 수 있다", name => {
    const onAdd = vi.fn<AddWebtoonModels>(), target = document.createElement("div");
    render(<StudioWebtoonStageLibrary h={arriving} goal="background" busy={false} onAdd={onAdd}
      preview={{ target, onClose: vi.fn() }} />);
    expect(within(target).queryByRole("button", { name: "이 장면으로 시작" })).toBeNull();
    const choice = screen.getByRole("button", { name });
    fireEvent.click(choice);
    expect(choice.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText(/원고 인물을 불러오고 있어요/)).toBeNull();
    const scene = WEBTOON_STAGE_SCENES[0];
    fireEvent.click(screen.getByTestId("webtoon-stage-add-" + scene.id));
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(scene.labelKo, planWebtoonStageScene(scene, "mobile", name === "인물과 함께"));
  });

  it.each([
    { includeSharedCharactersInCapture: false },
    { hasPendingSharedCharacter: false, sharedCharacterStatuses: { [linked.runtimeKey]: "unavailable" as const } },
    { liveSharedSceneSession: { enteringElementId: "other" } }, { operation: "update" as const },
    { canUndo: true }, { canRedo: true }, { customModels: [{ id: "desk" }] },
  ])("출력 제외·오류·기존 장면은 첫 인물 구도를 기다리지 않는다 %#", changes => {
    const onAdd = vi.fn<AddWebtoonModels>();
    const { rerender } = render(<StudioWebtoonStageLibrary h={arriving} goal="background" busy={false} onAdd={onAdd} />);
    rerender(<StudioWebtoonStageLibrary h={{ ...arriving, ...changes }} goal="background" busy={false} onAdd={onAdd} />);
    expect(screen.getByRole("button", { name: "배경만" }).getAttribute("aria-pressed")).toBe("true");
    const scene = WEBTOON_STAGE_SCENES[0];
    fireEvent.click(screen.getByTestId("webtoon-stage-add-" + scene.id));
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(scene.labelKo, planWebtoonStageScene(scene, "mobile", false));
  });

  it("원고 인물을 다시 연결한 직후에는 갱신 전 카드로도 배경을 미리 놓지 않는다", () => {
    const onAdd = vi.fn<AddWebtoonModels>();
    const h = { ...arriving, includeSharedCharactersInCapture: false, hasPendingSharedCharacter: false };
    render(<StudioWebtoonStageLibrary h={h} goal="background" busy={false} onAdd={onAdd} />);
    const card = screen.getByTestId("webtoon-stage-add-rose-hall");
    expect(card.hasAttribute("disabled")).toBe(false);
    Object.assign(h, arriving);
    fireEvent.click(card);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it.each(["character", "props"] as const)("원고 인물 준비 중에도 %s 목록은 사용할 수 있다", goal => {
    const onAdd = vi.fn<AddWebtoonModels>();
    render(<StudioWebtoonStageLibrary h={arriving} goal={goal} busy={false} onAdd={onAdd} />);
    fireEvent.click(screen.getAllByTestId(/^webtoon-stage-add-/u)[0]);
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it("큰 미리보기에서는 장면을 둘러보고 결정한 묶음만 한 번 추가한다", () => {
    const target = document.createElement("div"), onAdd = vi.fn<AddWebtoonModels>(), onClose = vi.fn();
    const library = render(<StudioWebtoonStageLibrary h={host} busy={false} goal="background" onAdd={onAdd}
      preview={{ target, onClose }} />);
    const preview = within(target);
    const previous = preview.getByRole("button", { name: "이전 장면 보기" });
    const next = preview.getByRole("button", { name: "다음 장면 보기" });
    fireEvent.click(previous);
    expect(library.getByTestId("studio-workshop-scene").dataset.stagePreviewing).toBe("true");
    fireEvent.click(previous);
    expect(preview.getByRole("img").getAttribute("alt")).toBe(WEBTOON_STAGE_SCENES.at(-1)?.labelKo);
    fireEvent.click(next);
    expect(library.getByTestId("studio-workshop-scene").dataset.stagePreviewing).toBe("true");
    fireEvent.click(next);
    fireEvent.click(next);
    expect(preview.getByRole("img").getAttribute("alt")).toBe(WEBTOON_STAGE_SCENES[1].labelKo);
    fireEvent.focus(library.getByTestId("webtoon-stage-add-last-bus"));
    expect(preview.getByRole("img").getAttribute("alt")).toBe(WEBTOON_STAGE_SCENES[0].labelKo);
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.error(preview.getByRole("img"));
    expect(preview.queryByRole("img")).toBeNull();
    fireEvent.click(preview.getByRole("button", { name: "이 장면으로 시작" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith(WEBTOON_STAGE_SCENES[0].labelKo,
      planWebtoonStageScene(WEBTOON_STAGE_SCENES[0], "mobile", true));
    fireEvent.click(preview.getByRole("button", { name: "빈 무대 보기" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    library.unmount();
    expect(target.childElementCount).toBe(0);
  });

  it("미리보기에서 한 배역의 그림이 빠지면 이름과 추가 동작을 남기고 다른 장면의 그림은 다시 표시한다", () => {
    const target = document.createElement("div"), add = vi.fn<AddWebtoonModels>();
    render(<StudioWebtoonStageLibrary h={host} busy={false} goal="background" onAdd={add} cast={["hajun", "eunha"]}
      preview={{ target, onClose: vi.fn() }} />);
    const preview = within(target);
    const layer = target.querySelector("[data-stage-cast-layer]");
    if (!layer) throw new Error("배역 그림이 필요합니다.");
    expect(layer.getAttribute("src")).toMatch(/last-bus-left-hajun\.webp$/u);
    fireEvent.error(layer);
    expect(target.querySelectorAll("img")).toHaveLength(0);
    expect(preview.getByText("하준 · 은하")).toBeTruthy();
    fireEvent.click(preview.getByRole("button", { name: "이 장면으로 시작" }));
    expect(add).toHaveBeenCalledWith(WEBTOON_STAGE_SCENES[0].labelKo,
      planWebtoonStageScene(WEBTOON_STAGE_SCENES[0], "mobile", true, ["hajun", "eunha"]));
    fireEvent.click(preview.getByRole("button", { name: "다음 장면 보기" }));
    expect(target.querySelectorAll("[data-stage-cast-layer]")).toHaveLength(2);
  });

  it("양쪽 인물을 고르고 자리를 바꾸면 모든 카드에 실제 배역과 인원수만 표시한다", () => {
    const add = vi.fn<AddWebtoonModels>(), importer = vi.fn();
    const { rerender } = render(<StudioWebtoonStageLibrary h={{ ...host, importMarketplaceModelFiles: importer }}
      goal="background" busy={false} onAdd={add} />);
    openFilters();
    const picker = screen.getByRole("button", { name: "출연 인물 바꾸기" });
    expect(picker.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getAllByRole("combobox")).toEqual([screen.getByRole("combobox", { name: "공간 필터" })]);
    fireEvent.click(picker);
    const left = screen.getByRole<HTMLSelectElement>("combobox", { name: "왼쪽 인물" });
    const right = screen.getByRole<HTMLSelectElement>("combobox", { name: "오른쪽 인물" });
    const swap = screen.getByRole("button", { name: "자리 바꾸기" });
    const reset = screen.getByRole("button", { name: "추천으로 복원" });
    expect(swap.hasAttribute("disabled")).toBe(true);
    expect(reset.hasAttribute("disabled")).toBe(true);
    expect(Array.from(left.options, option => option.value).filter(Boolean)).toEqual(WEBTOON_STAGE_CAST);
    fireEvent.change(left, { target: { value: "eunha" } });
    expect([left.value, right.value]).toEqual(["eunha", "taeoh"]);
    expect(within(right).getByRole("option", { name: "은하" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(right, { target: { value: "hajun" } });
    expect([left.value, right.value]).toEqual(["eunha", "hajun"]);
    const portraits = () => Array.from(picker.querySelectorAll("img"), image => image.src.split("/").pop());
    expect(portraits()).toEqual(["eunha.webp", "hajun.webp"]);
    const checkCards = (names: readonly string[]) => {
      for (const scene of WEBTOON_STAGE_SCENES) {
        const card = screen.getByTestId("webtoon-stage-add-" + scene.id);
        const people = scene.members.filter(member => member.poseId).length;
        const caption = names.slice(0, people).join(" · ");
        expect(card.getAttribute("aria-label")).toBe(scene.labelKo + " 추가 · " + caption);
        const layers = Array.from(card.querySelectorAll<HTMLImageElement>("[data-stage-cast-layer]"), layer => layer.src.split("/").pop());
        expect(card.querySelector("img")?.src).toContain("/previews/" + scene.id + "-stage.webp");
        expect(layers).toEqual([left.value, right.value].slice(0, people).map((actor, index) =>
          scene.id + (index ? "-right-" : "-left-") + actor + ".webp"));
      }
    };
    expandCards(WEBTOON_STAGE_SCENES.length);
    checkCards(["은하", "하준"]);
    fireEvent.click(swap);
    expect(portraits()).toEqual(["hajun.webp", "eunha.webp"]);
    expect([left.value, right.value]).toEqual(["hajun", "eunha"]);
    fireEvent.click(picker);
    checkCards(["하준", "은하"]);
    expect(add).not.toHaveBeenCalled();
    expect(importer).not.toHaveBeenCalled();
    for (const scene of WEBTOON_STAGE_SCENES) {
      fireEvent.click(screen.getByTestId("webtoon-stage-add-" + scene.id));
      expect(add).toHaveBeenLastCalledWith(scene.labelKo, planWebtoonStageScene(scene, "mobile", true, ["hajun", "eunha"]));
    }
    rerender(<StudioWebtoonStageLibrary h={{ ...host, deviceQuality: { profile: "desktop" } }}
      goal="background" busy={false} onAdd={add} />);
    fireEvent.click(screen.getByTestId("webtoon-stage-add-last-bus"));
    expect(add.mock.calls.at(-1)?.[1].map(item => item.entry.assetUrl.split("/").pop()))
      .toEqual(["station-desktop.glb", "mint-desktop.glb", "eunha-desktop.glb", "hajun-desktop.glb"]);
    fireEvent.click(picker);
    fireEvent.click(reset);
    expect(portraits()).toEqual([]);
    expect(picker.textContent).toContain("장면별 추천");
    expect([left.value, right.value]).toEqual(["", ""]);
    for (const scene of WEBTOON_STAGE_SCENES) {
      const card = screen.getByTestId("webtoon-stage-add-" + scene.id);
      expect(card.querySelector("img")?.src).toContain("/" + scene.id + ".webp");
      fireEvent.click(card);
      expect(add).toHaveBeenLastCalledWith(scene.labelKo, planWebtoonStageScene(scene, "desktop", true));
    }
  });

  it("배경만 넣거나 선택한 소품을 교체할 때는 고른 인물과 미리보기를 제외한다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "deadline");
    if (!scene) throw new Error("마감 장면이 필요합니다.");
    render(<StudioWebtoonStageLibrary h={{ ...host, sharedCharacters: [linked],
      customModels: [{ id: "desk", name: "책상", modelId: "table" }],
      selectedIds: new Set(["desk"]), genericModelClassifications: new Map([["table", "prop"]]) }}
      goal="background" busy={false} onAdd={add} />);
    const picker = () => screen.queryByRole("button", { name: "출연 인물 바꾸기" });
    expect(picker()).toBeNull();
    const withCast = screen.getByRole("button", { name: "인물과 함께" });
    fireEvent.click(withCast);
    fireEvent.click(screen.getByRole("button", { name: "출연 인물 바꾸기" }));
    fireEvent.change(screen.getByRole("combobox", { name: "오른쪽 인물" }), { target: { value: "hajun" } });
    const card = screen.getByTestId("webtoon-stage-add-" + scene.id);
    expect(card.textContent).toContain("미려");
    const background = planWebtoonStageScene(scene, "mobile", false);
    for (const name of ["배경만", "선택 교체"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(picker()).toBeNull();
      expect(card.textContent).not.toContain("미려");
      expect(card.querySelector("img")?.src).toContain("/deadline-set.webp");
      fireEvent.click(card);
      expect(add).toHaveBeenLastCalledWith(scene.labelKo, name === "배경만" ? background
        : background.map((item, index) => index === 0 ? { ...item, replaceInstanceId: "desk" } : item));
      fireEvent.click(withCast);
      expect(card.textContent).toContain("미려");
    }
  });

  it("상위에서 고른 두 인물을 유지하고 작업 중에는 배역을 바꾸지 못한다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const onCastChange = vi.fn();
    const view = (cast: WebtoonStageCast | null, busy = false) => <StudioWebtoonStageLibrary
      h={host} goal="background" busy={busy} onAdd={add} cast={cast} onCastChange={onCastChange} />;
    const { rerender } = render(view(["miryeo", "taeoh"]));
    openFilters();
    const picker = screen.getByRole("button", { name: "출연 인물 바꾸기" });
    fireEvent.click(picker);
    const image = picker.querySelector("img");
    if (!image) throw new Error("출연 인물 미리보기가 필요합니다.");
    fireEvent.error(image);
    expect(picker.textContent).toContain("미려");
    expect(picker.querySelectorAll("img")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "자리 바꾸기" }));
    expect(onCastChange).toHaveBeenCalledWith(["taeoh", "miryeo"]);
    const card = screen.getByTestId("webtoon-stage-add-hanok");
    expect(card.textContent).toContain("미려");
    rerender(view(["taeoh", "miryeo"], true));
    expect(card.textContent).toContain("태오");
    for (const control of [...screen.getAllByRole("button"), ...screen.getAllByRole("combobox")]) {
      // 거르기를 펴고 접는 것은 장면을 바꾸지 않으므로 작업 중에도 된다.
      if (control.dataset.testid === "webtoon-stage-filter-toggle") continue;
      expect(control.hasAttribute("disabled")).toBe(true);
    }
    rerender(view(["taeoh", "taeoh"]));
    expect(picker.textContent).toContain("장면별 추천");
    expect(card.querySelector("img")?.src).toContain("/hanok.webp");
    expect(add).not.toHaveBeenCalled();
  });

  it("선택한 소품만 명시적으로 교체하고 선택이 달라지면 추가로 되돌아간다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const customModels = [
      { id: "stall", name: "가판대", modelId: "shop" },
      { id: "booth", name: "맞은편 가판대", modelId: "shop" },
      { id: "lock", locked: true, modelId: "shop" },
      { id: "cast", modelId: "person" },
    ];
    const genericModelClassifications = new Map([["shop", "prop"], ["person", "character"]]);
    const view = (...ids: string[]) => <StudioWebtoonStageLibrary
      h={{ ...host, customModels, genericModelClassifications, selectedIds: new Set(ids) }}
      goal="background" busy={false} onAdd={add} />;
    const { rerender } = render(view("stall"));
    const swap = () => screen.getByRole("button", { name: "선택 교체" });
    const scene = WEBTOON_STAGE_SCENES[0]!;
    const firstCard = () => screen.getByTestId("webtoon-stage-add-" + scene.id);
    expect(swap().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(swap());
    expect(firstCard().getAttribute("aria-label")).toContain("가판대 교체");
    expect(screen.getByRole("status").textContent).toContain("‘가판대’ 하나만");
    fireEvent.click(firstCard());
    expect(add.mock.calls[0][1]).toEqual(planWebtoonStageScene(scene, "mobile", false)
      .map((item, index) => index === 0 ? { ...item, replaceInstanceId: "stall" } : item));
    rerender(view("booth"));
    expect(swap().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(firstCard());
    expect(add.mock.calls[1][1].every(item => !item.replaceInstanceId)).toBe(true);
    for (const ids of [["stall", "booth"], ["lock"], ["cast"], []]) {
      rerender(view(...ids));
      expect(screen.queryByRole("button", { name: "선택 교체" })).toBeNull();
    }
  });

  it("장소 교체는 체크한 순서와 총수를 먼저 보여 주고 잠금·연결·저장 구도의 물체는 제외한다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const prop = { id: "stop", name: "정류장", modelId: "shop", position: [0, 0, -1] as const };
    const customModels = [
      prop, { ...prop, id: "machine", name: "자판기" }, { ...prop, id: "another", name: "직접 놓은 물체" },
      { ...prop, id: "lead", modelId: "actor" }, { ...prop, id: "locked", locked: true },
      { ...prop, id: "parent" }, { ...prop, id: "source" }, { ...prop, id: "linked", linkedSourceId: "source" },
      { ...prop, id: "shot" }, { ...prop, id: "output" }, { ...prop, id: "shot-output" },
      { ...prop, id: "painted", modelTexturePaint: {} }, { ...prop, id: "tagged", tags: ["내 소품"] },
      { ...prop, id: "ambiguous" }, { ...prop, id: "ambiguous" }, { ...prop, id: "unknown", modelId: "missing" },
    ];
    const scene = { current: {
      customModels, primitives: [{ id: "child", parentId: "parent" }],
      document: {
        nodes: [], output: { objectScope: { mode: "selected" as const, nodeIds: ["output"] } },
        shots: [{ id: "talk", name: "대화", nodeVisibility: [{ nodeId: "shot", visible: false }],
          output: { objectScope: { mode: "excluded" as const, nodeIds: ["shot-output"] } } }],
      },
    } };
    const h = { ...host, customModels, physicsRuntimeSourceRef: scene, beginStageImport: vi.fn(),
      genericModelClassifications: new Map([["shop", "prop"], ["actor", "character"]]) };
    const view = (busy = false) => <StudioWebtoonStageLibrary h={h} goal="background" busy={busy} onAdd={add} />;
    const { rerender } = render(view());
    const card = () => screen.getByTestId("webtoon-stage-add-" + WEBTOON_STAGE_SCENES[0].id);
    fireEvent.click(screen.getByRole("button", { name: "배경만" }));
    fireEvent.click(screen.getByRole("button", { name: "장소 교체" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    expect(card().hasAttribute("disabled")).toBe(true);
    fireEvent.click(card());
    expect(add).not.toHaveBeenCalled();
    const toggle = (name: RegExp) => fireEvent.click(screen.getByRole("checkbox", { name }));
    toggle(/자판기/);
    toggle(/정류장/);
    fireEvent.change(screen.getByRole("searchbox", { name: "장면 검색" }), { target: { value: "정류장 bench" } });
    expect(screen.getByRole("status").textContent).toContain("교체할 물체 2개 · 2. 자판기 · 1. 정류장");
    expect(screen.getByRole("status").textContent).toContain("‘자판기’ 자리");
    expect(card().getAttribute("aria-label")).toContain("2개 교체");
    fireEvent.click(card());
    const models = add.mock.calls[0][1];
    expect(models.every(model => model.entry.kind === "stage-prop")).toBe(true);
    expect(models[0].replaceInstanceId).toBe("machine");
    expect(models[0].replaceSetting?.map(item => item.instanceId)).toEqual(["machine", "stop"]);
    expect(models.slice(1).every(model => !model.replaceInstanceId && !model.replaceSetting)).toBe(true);
    toggle(/자판기/);
    expect(screen.getByRole("status").textContent).toContain("‘정류장’ 자리");
    rerender(view(true));
    expect(screen.getByRole("checkbox", { name: /정류장/ }).hasAttribute("disabled")).toBe(true);
    expect(card().hasAttribute("disabled")).toBe(true);
    scene.current = { ...scene.current };
    rerender(view());
    expect(screen.getByRole("status").textContent).toContain("장면이 바뀌었어요");
    fireEvent.click(card());
    expect(add).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "장소 교체 취소" }));
    fireEvent.click(card());
    expect(add.mock.calls[1][1]).toEqual(planWebtoonStageScene(WEBTOON_STAGE_SCENES[0], "mobile", false));
  });

  it("맞춤은 장소 교체에서 따로 켜며 검색 중에는 유지하고 대상 변경과 취소 때 해제한다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const start = planWebtoonStageScene(WEBTOON_STAGE_SCENES[0], "mobile", true);
    const customModels = start.map(({ entry, positionOffset, rotationYRadians }, index) => ({
      id: String(index), modelId: entry.id, name: entry.labelKo, position: positionOffset,
      rotation: [0, rotationYRadians, 0] as const, scale: [1, 1, 1] as const,
    }));
    const h = {
      ...host, customModels, beginStageImport: vi.fn(), readyCloneIds: new Set(customModels.map(model => model.id)),
      genericModelClassifications: new Map(start.map(({ entry }) => [entry.id, entry.kind === "stage-prop" ? "prop" : "character"])),
      physicsRuntimeSourceRef: { current: { customModels, primitives: [], document: { nodes: [], shots: [] } } },
      primitiveObjectsRef: { current: new Map(customModels.map(item => [item.id, new Group()])) },
      attachmentByStorageModelIdRef: { current: new Map(start.map(({ entry }) => [entry.id, { hash: "sha256:" + entry.sha256 }])) },
    };
    const view = (busy: boolean) => <StudioWebtoonStageLibrary h={h} goal="background" busy={busy} onAdd={add} />;
    const { rerender } = render(view(false));
    const fit = () => screen.getByRole("button", { name: "인물에 배경 맞춤" });
    const card = () => screen.getByTestId("webtoon-stage-add-coffee-break");
    fireEvent.click(screen.getByRole("button", { name: "장소 교체" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /정류장/ }));
    expect(screen.queryByRole("button", { name: "인물에 배경 맞춤" })).toBeNull();
    const prop = () => screen.getByRole("checkbox", { name: /자판기/ });
    fireEvent.click(prop());
    expect(fit().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(fit());
    fireEvent.change(screen.getByRole("searchbox", { name: "장면 검색" }), { target: { value: "오후의 커피" } });
    expect(screen.getByRole("status").textContent).toContain("인물과 구도는 그대로 두고 바닥과 기본 원경을 맞춰요.");
    rerender(view(true));
    expect(fit().hasAttribute("disabled")).toBe(true);
    rerender(view(false));
    fireEvent.click(card());
    expect(add.mock.calls[0][1]).toHaveLength(1);
    expect(add.mock.calls[0][1][0]).toMatchObject({ fitSetting: "coffee-break", replaceInstanceId: "0" });
    fireEvent.click(prop());
    fireEvent.click(prop());
    expect(fit().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(card());
    expect(add.mock.calls[1][1][0].fitSetting).toBeUndefined();
    fireEvent.click(fit());
    fireEvent.click(screen.getByRole("button", { name: "장소 교체 취소" }));
    fireEvent.click(card());
    expect(add.mock.calls[2][1][0].replaceInstanceId).toBeUndefined();
    expect(add.mock.calls[2][1][0].fitSetting).toBeUndefined();
  });

  it("빈 장면은 인물과 함께 시작하고 배경만 고르면 미리보기와 가져올 개체를 함께 바꾼다", () => {
    const add = vi.fn<AddWebtoonModels>();
    render(<StudioWebtoonStageLibrary h={host} goal="background" busy={false} onAdd={add} />);
    openFilters();
    expect(screen.getByRole("button", { name: "인물과 함께" }).getAttribute("aria-pressed")).toBe("true");
    const scene = WEBTOON_STAGE_SCENES[0]!;
    const card = screen.getByTestId("webtoon-stage-add-" + scene.id);
    expect(card.textContent).toContain("서윤");
    expect(card.querySelector("img")?.src).toContain("/" + scene.id + ".webp");
    fireEvent.click(card);
    fireEvent.click(screen.getByRole("button", { name: "배경만" }));
    expect(card.textContent).not.toContain("서윤");
    expect(card.querySelector("img")?.src).toContain("/" + scene.id + "-set.webp");
    fireEvent.click(card);
    expect(add.mock.calls).toEqual([true, false].map(withCast => [
      scene.labelKo, planWebtoonStageScene(scene, "mobile", withCast),
    ]));
  });

  it("원고에서 들어온 인물은 중복 추가하지 않고 작업 중에는 같은 장면을 다시 넣을 수 없다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const view = (busy: boolean) => <StudioWebtoonStageLibrary
      h={{ ...host, sharedCharacters: [linked] }} goal="background" busy={busy} onAdd={add}
    />;
    const { rerender } = render(view(false));
    expect(screen.getByRole("button", { name: "배경만" }).getAttribute("aria-pressed")).toBe("true");
    expandCards(WEBTOON_STAGE_SCENES.length);
    for (const scene of WEBTOON_STAGE_SCENES) fireEvent.click(screen.getByTestId("webtoon-stage-add-" + scene.id));
    expect(add.mock.calls.every(([, plan]) => plan.every(({ entry }) => entry.kind === "stage-prop"))).toBe(true);
    rerender(view(true));
    for (const button of screen.getAllByRole("button")) {
      expect(button.hasAttribute("disabled")).toBe(true);
      fireEvent.click(button);
    }
    expect(add).toHaveBeenCalledTimes(WEBTOON_STAGE_SCENES.length);
  });

  it("몸 포즈가 있는 모델과 배경 소품을 따로 선택하고 썸네일 오류에도 이름으로 추가한다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const { rerender } = render(<StudioWebtoonStageLibrary h={host} goal="character" busy={false} onAdd={add} />);
    expect(screen.queryByRole("button", { name: "출연 인물 바꾸기" })).toBeNull();
    const actor = screen.getByTestId("webtoon-stage-add-dojin");
    fireEvent.error(actor.querySelector("img")!);
    expect(actor.querySelector("img")).toBeNull();
    expect(actor.textContent).toContain("도진");
    fireEvent.click(actor);
    rerender(<StudioWebtoonStageLibrary h={host} goal="props" busy={false} onAdd={add} />);
    expect(screen.queryByRole("button", { name: "출연 인물 바꾸기" })).toBeNull();
    fireEvent.click(screen.getByTestId("webtoon-stage-add-station"));
    expect(add.mock.calls.map(([, plan]) => plan.map(({ entry }) => entry.kind)))
      .toEqual([["rigged-character"], ["stage-prop"]]);
  });
});

describe("인물을 놓기 전 자세 비교", () => {
  it.each(["desktop", "mobile"] as const)("%s에서 배역마다 같은 칸을 보여 주고, 고른 인물 하나만 그 자세로 추가한다", profile => {
    const add = vi.fn<AddWebtoonModels>();
    const h = { ...host, deviceQuality: { profile } };
    const { container } = render(<StudioWebtoonStageLibrary h={h} goal="character" busy={false} onAdd={add} />);
    const pose = screen.getByRole<HTMLSelectElement>("combobox", { name: "배치할 포즈" });
    expect(pose.value).toBe("");
    expect(container.querySelector('img[src*="/poses/"]')).toBeNull();
    fireEvent.change(pose, { target: { value: "dramatic-point" } });
    expect(screen.getByTestId("webtoon-stage-add-pottery-mentor").closest("details")).toBeNull();
    expandCards(WEBTOON_STAGE_CAST.length + WORKSHOP_CAST.length);
    for (const actor of WEBTOON_STAGE_CAST) {
      const button = screen.getByTestId(`webtoon-stage-add-${actor}`);
      const img = button.querySelector("img");
      expect(img?.getAttribute("src")).toBe(`/assets/3d/webtoon-scenes/poses/${actor}.webp`);
      expect(img?.getAttribute("loading")).toBe("lazy");
      expect(img?.style.left).toBe("-700%");
      expect(button.getAttribute("aria-label")).toContain("지목");
    }
    expect(add).not.toHaveBeenCalled();
    const query = screen.getByRole<HTMLInputElement>("searchbox", { name: "인물 검색" });
    fireEvent.change(query, { target: { value: "도진" } });
    const actor = screen.getByTestId("webtoon-stage-add-dojin");
    const poses = ["relaxed-stand", "dialogue-explain", "confident-crossed", "contrapposto-idle",
      "chair-seated", "walk-forward", "surprised-step-back", "dramatic-point"];
    for (const [index, poseId] of poses.entries()) {
      fireEvent.change(pose, { target: { value: poseId } });
      expect(query.value).toBe("도진");
      expect(actor.querySelector("img")?.style.left).toBe(`${index * -100}%`);
      expect(Boolean(screen.queryByText(/의자는 따로/u))).toBe(poseId === "chair-seated");
      fireEvent.click(actor);
      expect(add.mock.calls[index][1]).toEqual([{
        entry: expect.objectContaining({ assetUrl: expect.stringContaining(`dojin-${profile}.glb`) }), poseId,
      }]);
    }
    fireEvent.change(pose, { target: { value: "" } });
    expect(actor.querySelector("img")?.getAttribute("src")).toBe("/assets/3d/webtoon-scenes/dojin.webp");
    fireEvent.click(actor);
    expect(add.mock.calls.at(-1)?.[1]).toEqual([{ entry: expect.objectContaining({ id: "webtoon-dojin" }) }]);
    fireEvent.change(query, { target: { value: "" } });
    fireEvent.click(screen.getByTestId("webtoon-stage-add-pottery-mentor"));
    expect(add.mock.calls.at(-1)?.[1]).toEqual([{ entry: WORKSHOP_CAST[0] }]);
    for (const entry of WORKSHOP_CAST) {
      fireEvent.change(query, { target: { value: entry.labelKo + " CC BY" } });
      const card = screen.getByTestId("webtoon-stage-add-" + entry.id);
      expect(card.textContent).toContain(`${Math.round(Number(entry.defaultHeightMeters) * 100)} cm`);
      fireEvent.change(pose, { target: { value: "walk-forward" } });
      expect(card.querySelector("img")?.getAttribute("src")).toBe(`/assets/3d/webtoon-scenes/poses/${entry.id}.webp`);
      expect(card.querySelector("img")?.style.left).toBe("-500%");
      expect(card.getAttribute("aria-label")).toMatch(/걷기.*blue45f · CC BY 4\.0/u);
      fireEvent.click(card);
      expect(add).toHaveBeenLastCalledWith(entry.labelKo, [{ entry, poseId: "walk-forward" }]);
    }
  });

  it("한 사람의 그림이 빠져도 선택한 자세는 유지하고 다른 탭이나 소품으로 넘기지 않는다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const view = (goal: "character" | "props", busy = false) =>
      <StudioWebtoonStageLibrary h={host} goal={goal} busy={busy} onAdd={add} />;
    const { rerender } = render(view("character"));
    const pose = screen.getByRole<HTMLSelectElement>("combobox", { name: "배치할 포즈" });
    fireEvent.change(pose, { target: { value: "chair-seated" } });
    expect(pose.getAttribute("aria-describedby")).toBe(screen.getByText(/의자는 따로/u).id);
    const actor = screen.getByTestId("webtoon-stage-add-dojin");
    const image = actor.querySelector("img");
    if (!image) throw new Error("도진의 포즈를 표시하지 않았습니다.");
    fireEvent.error(image);
    expect(actor.textContent).toContain("포즈 미리보기 없음");
    expect(screen.getByTestId("webtoon-stage-add-seoyun").querySelector("img")).toBeTruthy();
    rerender(view("character", true));
    expect(pose.disabled).toBe(true);
    fireEvent.click(actor);
    expect(add).not.toHaveBeenCalled();
    rerender(view("character"));
    fireEvent.click(actor);
    expect(add.mock.calls[0][1][0].poseId).toBe("chair-seated");
    rerender(view("props"));
    expect(screen.queryByRole("combobox", { name: "배치할 포즈" })).toBeNull();
    fireEvent.click(screen.getByTestId("webtoon-stage-add-station"));
    expect(add.mock.calls[1][1][0].poseId).toBeUndefined();
    rerender(view("character"));
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "배치할 포즈" }).value).toBe("");
  });
});

describe("웹툰 배경과 인물 찾기", () => {
  it("공간 안에서만 미리보기를 순환하고 검색 결과를 실제 배치할 모델로 전달한다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const target = document.createElement("div"), onClose = vi.fn();
    render(<StudioWebtoonStageLibrary h={host} busy={false} goal="background" onAdd={add} preview={{ target, onClose }} />);
    const preview = within(target);
    openFilters();
    const query = screen.getByRole<HTMLInputElement>("searchbox", { name: "장면 검색" });
    const space = screen.getByRole<HTMLSelectElement>("combobox", { name: "공간 필터" });
    const rooms = WEBTOON_STAGE_SCENES.filter(scene => scene.scenery === "room");
    expect(screen.getAllByTestId(/^webtoon-stage-add-/u)).toHaveLength(Math.min(12, WEBTOON_STAGE_SCENES.length));
    fireEvent.click(preview.getByRole("button", { name: "이전 장면 보기" }));
    fireEvent.change(space, { target: { value: "room" } });
    expect(preview.getByRole("img").getAttribute("alt")).toBe(rooms[0].labelKo);
    expect(screen.queryByTestId("webtoon-stage-add-last-bus")).toBeNull();
    expect(screen.getByText(rooms.length + "개")).toBeTruthy();
    fireEvent.click(preview.getByRole("button", { name: "이전 장면 보기" }));
    expect(screen.getByTestId("studio-workshop-scene").dataset.stagePreviewing).toBe("true");
    fireEvent.click(preview.getByRole("button", { name: "이전 장면 보기" }));
    expect(preview.getByRole("img").getAttribute("alt")).toBe(rooms.at(-1)?.labelKo);
    fireEvent.change(query, { target: { value: "오후의커피  CAFE oak" } });
    const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "coffee-break");
    if (!scene) throw new Error("카페 장면이 필요합니다.");
    expect(screen.getByTestId("webtoon-stage-add-coffee-break").getAttribute("data-stage-previewing")).toBe("true");
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(preview.getByRole("button", { name: "이 장면으로 시작" }));
    expect(add).toHaveBeenCalledWith(scene.labelKo, planWebtoonStageScene(scene, "mobile", true));
    fireEvent.change(space, { target: { value: "park" } });
    expect(screen.getByText("조건에 맞는 항목이 없어요.")).toBeTruthy();
    expect(preview.queryByRole("img")).toBeNull();
    expect(preview.queryByRole("button", { name: "이 장면으로 시작" })).toBeNull();
    fireEvent.click(preview.getByRole("button", { name: "빈 무대 보기" }));
    expect(onClose).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "검색 조건 초기화" }));
    expect([query.value, space.value]).toEqual(["", ""]);
    expect(document.activeElement).toBe(query);
    expect(preview.getByRole("img").getAttribute("alt")).toBe(WEBTOON_STAGE_SCENES[0].labelKo);
    expect(add).toHaveBeenCalledOnce();
  });

  it("선택한 배역에 맞춰 검색하고 배경만 남긴 뒤에도 모바일에서 검색을 되돌린다", () => {
    const add = vi.fn<AddWebtoonModels>(), target = document.createElement("div");
    const preview = { target, onClose: vi.fn(), compact: { sheet: "full" as const, onExpand: vi.fn() } };
    render(<StudioWebtoonStageLibrary h={host} busy={false} goal="background" onAdd={add}
      cast={["hajun", "eunha"]} preview={preview} />);
    openFilters();
    const query = screen.getByRole<HTMLInputElement>("searchbox", { name: "장면 검색" });
    fireEvent.change(query, { target: { value: "막차 하준 EUNHA" } });
    expect(screen.getByTestId("webtoon-stage-add-last-bus").textContent).toContain("하준 · 은하");
    fireEvent.click(screen.getByRole("button", { name: "배경만" }));
    expect(screen.queryByTestId("webtoon-stage-add-last-bus")).toBeNull();
    fireEvent.click(within(target).getByRole("button", { name: "모두 보기" }));
    expect(query.value).toBe("");
    expect(screen.getByTestId("webtoon-stage-add-last-bus").textContent).not.toContain("하준");
    fireEvent.click(within(target).getByRole("button", { name: "장면 크게 보기" }));
    expect(preview.compact.onExpand).toHaveBeenCalledOnce();
    expect(add).not.toHaveBeenCalled();
  });

  it("키보드로 목록을 펼치면 방금 열린 첫 장면과 미리보기로 초점을 옮긴다", () => {
    const target = document.createElement("div"), add = vi.fn<AddWebtoonModels>();
    render(<StudioWebtoonStageLibrary h={host} goal="background" busy={false} onAdd={add}
      preview={{ target, onClose: vi.fn() }} />);
    const summary = screen.getByTestId("webtoon-stage-library").querySelector("details summary");
    if (!summary) throw new Error("장면 더 보기가 없습니다.");
    fireEvent.click(summary);
    for (const next of [12, 24]) {
      const more = screen.getByTestId("webtoon-stage-show-more");
      more.focus();
      fireEvent.click(more, { detail: 0 });
      const scene = WEBTOON_STAGE_SCENES[next];
      expect(document.activeElement).toBe(screen.getByTestId("webtoon-stage-add-" + scene.id));
      expect(within(target).getByRole("img").getAttribute("alt")).toBe(scene.labelKo);
    }
    expect(add).not.toHaveBeenCalled();
    expect(screen.queryByTestId("webtoon-stage-show-more")).toBeNull();
  });

  it("인물이 있는 소품 서랍에서 반려동물과 공방, 가구를 검색하고 각각 따로 놓는다", () => {
    const add = vi.fn<AddWebtoonModels>(), h = { ...host, sharedCharacters: [linked] };
    render(<StudioWebtoonStageLibrary h={h} goal="props" busy={false} onAdd={add} />);
    const query = screen.getByRole("searchbox", { name: "건물과 소품 검색" });
    fireEvent.change(query, { target: { value: "반려 동물" } });
    expect(screen.getAllByTestId(/^webtoon-stage-add-/u)).toHaveLength(2);
    const cat = screen.getByRole("button", { name: "별 리본 고양이 추가 · 인물 옆에 놓기" });
    expect(cat.querySelector("img")?.getAttribute("src")).toContain("/catalog/webtoon-ribbon-cat.webp");
    fireEvent.click(cat);
    fireEvent.change(query, { target: { value: "강아지 scarf" } });
    expect(screen.queryByTestId("webtoon-stage-add-webtoon-ribbon-cat")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "빨간 스카프 코기 추가 · 인물 옆에 놓기" }));
    expect(add.mock.calls.map(([, plan]) => plan.map(({ entry }) => entry.id))).toEqual([["webtoon-ribbon-cat"], ["webtoon-scarf-corgi"]]);
    fireEvent.change(query, { target: { value: CERAMIC_WORKSHOP.labelEn } });
    fireEvent.click(screen.getByRole("button", { name: /추가 · .+ · CC BY 4\.0$/u }));
    expect(add).toHaveBeenLastCalledWith(CERAMIC_WORKSHOP.labelKo, [{ entry: CERAMIC_WORKSHOP }]);
    fireEvent.change(screen.getByRole("combobox", { name: "소품 종류" }), { target: { value: "furniture" } });
    fireEvent.change(query, { target: { value: "가구" } });
    for (const entry of floorProps) {
      fireEvent.click(screen.getByRole("button", { name: entry.labelKo + " 추가 · 인물 옆에 놓기" }));
      expect(add).toHaveBeenLastCalledWith(entry.labelKo, [{ entry }]);
    }
  });

  it("소품은 열두 개씩 준비하고 뒤쪽 항목도 이름·설명으로 바로 찾아 추가한다", () => {
    const add = vi.fn<AddWebtoonModels>(), importer = vi.fn(), h = { ...host, importMarketplaceModelFiles: importer };
    const { rerender } = render(<StudioWebtoonStageLibrary h={h} goal="props" busy={false} onAdd={add} />);
    expect(screen.getAllByTestId(/^webtoon-stage-add-/u)).toHaveLength(12);
    expect(screen.getByTestId("webtoon-stage-add-station").querySelector("img")?.getAttribute("loading")).toBe("lazy");
    const query = screen.getByRole<HTMLInputElement>("searchbox", { name: "건물과 소품 검색" });
    fireEvent.change(query, { target: { value: "STRAWBERRY 케이크" } });
    expect(screen.queryByTestId("webtoon-stage-add-station")).toBeNull();
    expect(importer).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("webtoon-stage-add-linden-tea"));
    expect(add.mock.calls[0][1][0].entry.id).toBe("webtoon-linden-tea");
    fireEvent.keyDown(query, { key: "Escape", isComposing: true });
    expect(query.value).toBe("STRAWBERRY 케이크");
    fireEvent.keyDown(query, { key: "Escape" });
    expect(query.value).toBe("");
    expect(document.activeElement).toBe(query);
    expandCards(propCount);
    expect(screen.queryByTestId("webtoon-stage-show-more")).toBeNull();
    expect(document.activeElement).toBe(query);
    fireEvent.change(query, { target: { value: "붉은옥수수밭" } });
    rerender(<StudioWebtoonStageLibrary h={host} goal="character" busy={false} onAdd={add} />);
    const cast = screen.getByRole<HTMLInputElement>("searchbox", { name: "인물 검색" });
    expect(cast.value).toBe("");
    expect(screen.queryByRole("combobox", { name: "공간 필터" })).toBeNull();
    fireEvent.change(cast, { target: { value: "SEoYUn 카디건" } });
    expect(screen.getByTestId("webtoon-stage-add-seoyun")).toBeTruthy();
    expect(screen.queryByTestId("webtoon-stage-add-dojin")).toBeNull();
  });

  it("거르기를 접어도 고른 조건은 남고 몇 가지를 골랐는지 단추에 보인다", () => {
    render(<StudioWebtoonStageLibrary h={host} busy={false} goal="background" onAdd={vi.fn()} />);
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: "배경만" }));
    fireEvent.change(screen.getByRole("combobox", { name: "공간 필터" }), { target: { value: "room" } });
    const toggle = screen.getByTestId("webtoon-stage-filter-toggle");
    fireEvent.click(toggle);
    expect(toggle.textContent).toBe("거르기2");
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByTestId("webtoon-stage-add-last-bus")).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "공간 필터" }).value).toBe("room");
    expect(screen.getByRole("button", { name: "배경만" }).getAttribute("aria-pressed")).toBe("true");
  });
});
