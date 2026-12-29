// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { BoxGeometry, Group, Mesh, type Object3D } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { POTTERY_WHEEL } from "../contracts/studio-bg3d-attributed-props";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { stageImportScene } from "./studio-bg3d-selected-model-replacement";
import { STAGE_TABLE_PROPS } from "./studio-stage-table-props";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import type { AddStageFurniture } from "./StudioStageSeatTools";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { StudioStageTabletopTools } from "./StudioStageTabletopTools";
import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";

vi.mock("./StudioBg3dEditorSidebar", () => ({ StudioBg3dEditorSidebar: () => null }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const cupButton = "studio-tabletop-meshy-prop-iced-coffee-cup";

function makeScene() {
  const table = new Mesh(new BoxGeometry(0.76, 0.847, 0.76));
  const entry = STUDIO_STAGE_MESHY_PROP_PACK.find(item => item.id === "meshy-prop-cafe-bistro-table");
  if (!entry) throw new Error("카페 테이블이 없습니다.");
  const model = createBgCustomModelInstance("storage-table", 0);
  const scene = { primitives: [], customModels: [model], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT };
  const h = {
    open: true, customModels: scene.customModels, selectedIds: new Set([model.id]),
    selectedIdsRef: { current: new Set([model.id]) },
    genericModelClassifications: new Map([[model.modelId, "prop" as const]]),
    modelLibrary: [{ id: model.modelId, contentHash: entry.sha256 }],
    physicsRuntimeSourceRef: { current: scene },
    primitiveObjectsRef: { current: new Map<string, Object3D>([[model.id, table]]) },
    importMarketplaceModelFiles: vi.fn(async () => true),
  };
  const ctx = {
    ...h, attachmentByStorageModelIdRef: { current: new Map() }, storageModelIdByAttachmentIdRef: { current: new Map() },
  };
  return { h, ctx, table, model, scene };
}

describe("선택한 가구의 소품 도구", () => {
  it("학교 책상의 티 세트와 분재는 없는 미리보기 주소를 요청하지 않고 실측 폭과 선화를 표시한다", () => {
    const desk = findStageCatalogProp("original-3d-school-desk");
    if (!desk) throw new Error("학교 책상 누락");
    const { h } = makeScene();
    h.modelLibrary[0].contentHash = desk.sha256;
    render(<StudioStageTabletopTools h={h} busy={false} onAdd={vi.fn()} />);
    for (const [item, width] of [["tea-set", 37], ["bonsai-tree", 24]] as const) {
      const card = screen.getByTestId("studio-tabletop-original-3d-" + item);
      expect(card.getAttribute("aria-label")).toContain(`기본 너비 ${width}cm`);
      expect(card.querySelector("img")).toBeNull();
      expect(card.querySelector('svg[viewBox="0 0 96 60"] path')?.getAttribute("d")).toBeTruthy();
    }
  });

  it.each(STAGE_TABLE_PROPS)("$entry.labelKo의 미리보기, 출처와 실제 치수가 하나의 원본을 가리킨다", ({ entry, asset }) => {
    const { h, model } = makeScene();
    const desk = STUDIO_BG3D_REVIEWED_PROPS_MOBILE.find(item => item.fileName === "study-desk-mobile.glb");
    if (!desk) throw new Error("모바일 책상이 없습니다.");
    h.modelLibrary[0].contentHash = desk.sha256;
    h.primitiveObjectsRef.current.set(model.id, new Mesh(new BoxGeometry(1.125, 0.75, 0.659)));
    const onAdd = vi.fn<AddStageFurniture>();
    render(<StudioStageTabletopTools h={h} busy={false} onAdd={onAdd} />);
    const card = screen.getByTestId("studio-tabletop-" + entry.id);
    expect(card.getAttribute("aria-label")).toContain("기본 너비 " + Math.round(asset.bounds[0] * 100) + "cm · 탁상 소품 · 출처 표시 필수");
    expect(card.querySelector("img")?.getAttribute("src")).toBe(asset.thumbnailUrl);
    const summary = screen.getByText(entry.labelKo + " 출처와 이용 조건");
    fireEvent.click(summary);
    const credits = within(summary.closest("details")!);
    expect(credits.getByText(entry.attribution!)).toBeTruthy();
    expect(credits.getByRole("link", { name: "원본 보기" }).getAttribute("href")).toBe(entry.sourceUrl);
    expect(credits.getByRole("link", { name: "CC BY 4.0" }).getAttribute("href")).toBe(entry.licenseUrl);
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.click(card);
    expect(onAdd).toHaveBeenCalledOnce();
    const [, specs, guard] = onAdd.mock.calls[0];
    expect(specs).toHaveLength(1);
    expect(specs[0].entry).toEqual({ ...entry, furnitureHeightMeters: expect.closeTo(asset.bounds[1], 8) });
    expect(guard()).toBe(true);
    h.selectedIdsRef.current = new Set();
    expect(guard()).toBe(false);
  });

  it("모바일 원목 책상에서 물레 사진과 출처 조건을 한 줄 전체에 표시하고 한 대씩만 추가한다", () => {
    const { h, scene, model } = makeScene();
    const desk = STUDIO_BG3D_REVIEWED_PROPS_MOBILE.find(entry => entry.fileName === "study-desk-mobile.glb");
    if (!desk) throw new Error("모바일 책상이 없습니다.");
    const onAdd = vi.fn<AddStageFurniture>();
    const ui = <StudioStageTabletopTools h={h} busy={false} onAdd={onAdd} />;
    const { rerender } = render(ui);
    const buttonId = "studio-tabletop-pottery-wheel";
    expect(screen.queryByTestId(buttonId)).toBeNull();
    h.modelLibrary[0].contentHash = desk.sha256;
    h.primitiveObjectsRef.current.set(model.id, new Mesh(new BoxGeometry(1.125, 0.75, 0.659)));
    rerender(<StudioStageTabletopTools h={h} busy={false} onAdd={onAdd} />);
    const card = screen.getByTestId(buttonId);
    expect(card.getAttribute("aria-label")).toMatch(/탁상형 도예 물레 추가 · 기본 너비 46cm · CC BY 4.0 · blue45f · 출처 표시 필수/u);
    expect(card.parentElement?.classList.contains("col-span-full")).toBe(true);
    expect(card.querySelector("img")?.getAttribute("src")).toBe("/assets/3d/toonstudio-props/pottery-wheel.png");
    fireEvent.click(screen.getByText("탁상형 도예 물레 출처와 이용 조건"));
    const { provenance, sha256 } = POTTERY_WHEEL;
    expect(screen.getByText(provenance.attribution)).toBeTruthy();
    const credits = within(screen.getByText(provenance.attribution).closest("details")!);
    expect(credits.getByRole("link", { name: "원본 보기" }).getAttribute("href")).toBe(provenance.sourceUrl);
    expect(credits.getByRole("link", { name: "CC BY 4.0" }).getAttribute("href")).toBe(provenance.licenseUrl);
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.click(card);
    const [, specs, guard] = onAdd.mock.calls[0];
    expect(specs).toHaveLength(1);
    expect(specs[0].entry).toMatchObject({ id: POTTERY_WHEEL.id, sha256: sha256.slice(7),
      rightsLicenseTier: provenance.license, attribution: provenance.attribution });
    expect(guard()).toBe(true);
    const blocker = createBgCustomModelInstance("box", 1);
    scene.customModels.push(blocker);
    h.primitiveObjectsRef.current.set(blocker.id, new Mesh(new BoxGeometry(0.24, 1, 0.24)));
    expect(guard()).toBe(false);
    fireEvent.click(card);
    expect(screen.getByRole("status").textContent).toContain("자리가 없어요");
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it("버튼을 누를 때만 실제로 닿은 소품과 가구를 선택하고 원고와 추가 동작은 건드리지 않는다", () => {
    const { h, scene, model } = makeScene();
    const desk = STUDIO_STAGE_MESHY_PROP_PACK.find(entry => entry.id === "meshy-prop-korean-school-desk");
    const coffee = STUDIO_STAGE_MESHY_PROP_PACK.find(entry => entry.id === "meshy-prop-iced-coffee-cup");
    if (!desk || !coffee) throw new Error("책상과 음료가 필요합니다.");
    h.modelLibrary[0].contentHash = desk.sha256;
    const table = new Group();
    const board = new Mesh(new BoxGeometry(0.997, 0.6864, 0.574));
    board.position.y = 0.3432;
    const book = new Mesh(new BoxGeometry(0.2, 0.0636, 0.2));
    book.position.set(-0.25, 0.7182, 0);
    table.add(board, book);
    h.primitiveObjectsRef.current.set(model.id, table);
    const drink = createBgCustomModelInstance("coffee", 1);
    drink.position = [0.29, 0.7864, 0.14];
    const mesh = new Mesh(new BoxGeometry(0.099, 0.2, 0.099));
    mesh.position.fromArray(drink.position);
    h.primitiveObjectsRef.current.set(drink.id, mesh);
    h.modelLibrary.push({ id: drink.modelId, contentHash: coffee.sha256 });
    const setSelectedIds = vi.fn((ids: Set<string>) => { h.selectedIds = ids; h.selectedIdsRef.current = ids; });
    const setSelectedSharedCharacterElementId = vi.fn();
    const onAdd = vi.fn<AddStageFurniture>();
    const ui = (busy = false) => <StudioStageTabletopTools h={{ ...h, setSelectedIds, setSelectedSharedCharacterElementId }}
      busy={busy} onAdd={onAdd} />;
    const { rerender } = render(ui());
    const select = () => screen.getByRole("button", { name: "상판 소품 함께 선택" });
    fireEvent.click(select());
    expect(screen.getByText(/함께 옮길 수 있는 소품이 없어요/)).toBeTruthy();
    scene.customModels.push(drink);
    const before = structuredClone(scene);
    rerender(ui(true));
    fireEvent.click(select());
    expect(setSelectedIds).not.toHaveBeenCalled();
    rerender(ui());
    fireEvent.click(select());
    expect(setSelectedIds).toHaveBeenCalledOnce();
    expect([...h.selectedIds]).toEqual([model.id, drink.id]);
    expect(setSelectedSharedCharacterElementId).toHaveBeenCalledWith(null);
    expect(screen.getByText("가구와 소품 1개를 함께 선택했어요.")).toBeTruthy();
    expect(scene).toEqual(before);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("실제 화면에서 썸네일로 선택하고, 바쁜 동안에는 중복 요청을 막되 첫 요청을 유지한다", () => {
    const { h, ctx, scene } = makeScene();
    const onAdd = vi.fn<AddStageFurniture>();
    const { rerender, unmount } = render(<StudioStageTabletopTools h={h} busy={false} onAdd={onAdd} />);
    const buttons = within(screen.getByRole("region", { name: "상판에 소품 놓기" })).getAllByRole("button");
    expect(buttons).toHaveLength(4);
    expect(screen.getByTestId("studio-tabletop-cafe-handled-cup")).toBeTruthy();
    expect(screen.getByTestId("studio-tabletop-album-camera")).toBeTruthy();
    expect(screen.queryByTestId("studio-tabletop-eclipse-key")).toBeNull();
    expect(screen.getByTestId(cupButton).querySelector("img")?.getAttribute("src")).toContain("/catalog/meshy-prop-iced-coffee-cup.webp");
    fireEvent.click(screen.getByTestId(cupButton));
    const [, models, guard] = onAdd.mock.calls[0];
    expect(models).toHaveLength(1);
    expect(models[0].entry.id).toBe("meshy-prop-iced-coffee-cup");
    rerender(<StudioStageTabletopTools h={{ ...h }} busy onAdd={onAdd} />);
    fireEvent.click(screen.getByTestId(cupButton));
    expect(onAdd).toHaveBeenCalledOnce();
    expect(stageImportScene(ctx, undefined, [], guard)).toBe(scene);
    unmount();
    expect(guard()).toBe(false);
  });

  it.each(["도형 이동", "원고 좌표 변경", "가구 삭제", "선택 해제", "빈칸 점유", "편집 닫기"])("불러오던 중 %s 시 이전 자리에 넣지 않는다", change => {
    const { h, ctx, scene, table, model } = makeScene();
    const onAdd = vi.fn<AddStageFurniture>();
    render(<StudioStageTabletopTools h={h} busy={false} onAdd={onAdd} />);
    fireEvent.click(screen.getByTestId(cupButton));
    const [, specs, guard] = onAdd.mock.calls[0];
    expect(guard()).toBe(true);
    if (change === "도형 이동") table.position.x += 1;
    if (change === "원고 좌표 변경") scene.customModels = [{ ...model, position: [1, 0, 1] }];
    if (change === "가구 삭제") scene.customModels = [];
    if (change === "선택 해제") h.selectedIdsRef.current.clear();
    if (change === "편집 닫기") h.open = false;
    if (change === "빈칸 점유") {
      const other = createBgCustomModelInstance("other", 1);
      const object = new Mesh(new BoxGeometry(0.1, 0.25, 0.1));
      object.position.set(...(specs[0].positionOffset ?? [0, 0, 0]));
      scene.customModels.push(other);
      h.primitiveObjectsRef.current.set(other.id, object);
    }
    expect(guard()).toBe(false);
    expect(() => stageImportScene(ctx, undefined, [], guard)).toThrow(/장면이 바뀌었어요/);
    expect(h.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it("선택 해제 뒤 재선택해도 이전 요청은 폐기하고 가득 찼을 때는 이유를 알린다", () => {
    const { h, model, table, scene } = makeScene();
    const onAdd = vi.fn<AddStageFurniture>();
    const ui = () => <StudioStageTabletopTools h={h} busy={false} onAdd={onAdd} />;
    const { rerender } = render(ui());
    fireEvent.click(screen.getByTestId(cupButton));
    const [, , previous] = onAdd.mock.calls[0];
    h.selectedIdsRef.current.clear();
    rerender(ui());
    expect(screen.queryByTestId(cupButton)).toBeNull();
    h.selectedIdsRef.current.add(model.id);
    rerender(ui());
    expect(previous()).toBe(false);
    const other = createBgCustomModelInstance("full", 1);
    scene.customModels.push(other);
    h.primitiveObjectsRef.current.set(other.id, new Mesh(new BoxGeometry(1, 1, 1)));
    fireEvent.click(screen.getByTestId(cupButton));
    expect(screen.getByRole("status").textContent).toContain("자리가 없어요");
    h.primitiveObjectsRef.current.delete(other.id);
    fireEvent.click(screen.getByTestId(cupButton));
    expect(screen.getByRole("status").textContent).toContain("모델을 모두");
    table.rotation.z = 0.2;
    fireEvent.click(screen.getByTestId(cupButton));
    expect(screen.getByRole("status").textContent).toContain("수평");
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it("인스펙터에서 모델 요청에 실패해도 기존 가구를 보존하고 다시 고를 수 있다", async () => {
    const { h, model } = makeScene();
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    render(<StudioUnifiedStageInspector h={h} activeStage="build" onSelectStage={vi.fn()} />);
    fireEvent.click(screen.getByTestId(cupButton));
    expect(await screen.findByText(/장면을 불러오지 못했어요/)).toBeTruthy();
    expect(h.importMarketplaceModelFiles).not.toHaveBeenCalled();
    expect(h.customModels).toEqual([model]);
    expect(screen.getByTestId(cupButton).hasAttribute("disabled")).toBe(false);
  });

  it("인물에 맞추는 목록에는 노트북과 책상 대신 실제로 착용할 수 있는 소품만 보인다", () => {
    const actor = createBgCustomModelInstance("actor", 0);
    const h = {
      selectedIds: new Set([actor.id]), selectedCustomModel: actor, selectedModelJoints: [{ key: "hip", name: "J_Bip_C_Hips" }],
      genericModelClassifications: new Map([[actor.modelId, "character"]]),
      customModels: [actor, ...["open-laptop", "korean-school-desk", "school-backpack"].map((id, i) =>
        ({ ...createBgCustomModelInstance("meshy-prop-" + id, i + 1), name: id }))],
      updateCustomModelPose: vi.fn(), updateCustomModelTransform: vi.fn(),
    };
    render(<StudioUnifiedStageInspector h={h} activeStage="pose" onSelectStage={vi.fn()} />);
    expect(screen.getByTestId("unified-bind-prop-socket-btn").textContent).toContain("school-backpack");
  });
});
