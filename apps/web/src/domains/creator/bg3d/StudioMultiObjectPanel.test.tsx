// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioMultiObjectPanel } from "../StudioMultiObjectPanel";
import { StudioMultiObjectLayoutManager, type Studio3DObjectInstance } from "../workspace/multi-object-layout";

beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

function panelProps(objects: readonly Studio3DObjectInstance[] = []) {
  return {
    objects,
    onObjectsChange: vi.fn<(next: readonly Studio3DObjectInstance[]) => void>(),
    onDuplicate: vi.fn(), onRemove: vi.fn(), onSnapToFloor: vi.fn(), onApplyRoomPreset: vi.fn(),
  };
}

describe("소품 배치 목록", () => {
  it("교실 평면도는 목록과 같은 번호·방향을 쓰고 위치와 배율이 바뀌면 실측 크기로 다시 그린다", () => {
    const items = new StudioMultiObjectLayoutManager().loadPreset("classroom");
    const [board, desk, chair] = items;
    if (!board || !desk || !chair) throw new Error("칠판과 학생 책상, 의자가 필요합니다.");
    const props = panelProps(items);
    const { rerender } = render(<StudioMultiObjectPanel {...props} />);
    const plan = screen.getByTestId("stage-layout-plan");
    expect(plan.querySelectorAll("[data-object-id]")).toHaveLength(5);
    expect(plan.querySelector("canvas, button, input")).toBeNull();
    function shape(id: string) {
      const group = Array.from(plan.querySelectorAll("[data-object-id]")).find(node => node.getAttribute("data-object-id") === id);
      const rect = group?.querySelector("rect");
      const pose = group?.getAttribute("transform")?.match(/^translate\((\S+) (\S+)\) rotate\((\S+)\)$/u);
      if (!rect || !pose) throw new Error("도면에서 소품을 찾지 못했습니다.");
      return { x: Number(pose[1]), z: Number(pose[2]), angle: Number(pose[3]),
        width: Number(rect.getAttribute("width")), depth: Number(rect.getAttribute("height")) };
    }
    const before = shape(desk.id);
    expect(before.width).toBeCloseTo(before.depth * 2);
    expect(shape(board.id).x - before.x).toBeCloseTo(before.width);
    expect(shape(board.id).z).toBeLessThan(before.z);
    expect(shape(chair.id).z - before.z).toBeCloseTo(before.depth);
    expect(Math.abs(shape(chair.id).angle)).toBeCloseTo(180);

    fireEvent.click(screen.getByLabelText("학생 책상 1 위치 조절"));
    expect(plan.querySelector("[data-selected=true]")?.getAttribute("data-object-id")).toBe(desk.id);
    expect(plan.querySelector("figcaption")?.textContent).toContain("2. 학생 책상 1");
    const moved: Studio3DObjectInstance = { ...desk, position: [-0.8, 0.5, -1], scale: [1.2, 1, 0.7], rotation: [0, Math.PI / 12, 0] };
    rerender(<StudioMultiObjectPanel {...props} objects={items.map(item => item === desk ? moved : item)} />);
    const after = shape(desk.id);
    expect(after.x).toBeGreaterThan(before.x);
    expect(after.angle).toBeCloseTo(-15);
    expect(after.width).toBeCloseTo(before.width * 1.2);
    expect(after.depth).toBeCloseTo(before.depth * 0.7);
    expect(plan.querySelector("figcaption")?.textContent).toContain("높이 0.500 m · 15°");
    expect(props.onObjectsChange).not.toHaveBeenCalled();
    rerender(<StudioMultiObjectPanel {...props} objects={[]} />);
    expect(screen.queryByTestId("stage-layout-plan")).toBeNull();
  });

  it("원본의 앞면이 반대인 게임기도 정면으로 그리며 겹친 번호는 선택한 소품을 우선한다", () => {
    const game = new StudioMultiObjectLayoutManager().addCatalogProp("prop_arcade_cabinet");
    if (!game) throw new Error("게임기가 필요합니다.");
    const copy = { ...game, id: "copy", name: "두 번째 게임기" };
    const props = panelProps([game, copy, { ...game, id: "hidden", visible: false }]);
    render(<StudioMultiObjectPanel {...props} />);
    const plan = screen.getByTestId("stage-layout-plan");
    expect(plan.querySelectorAll("[data-object-id]")).toHaveLength(2);
    expect(plan.querySelectorAll("text")).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("두 번째 게임기 위치 조절"));
    expect(plan.querySelector("text")?.textContent).toBe("2");
    expect(plan.querySelector("[data-selected=true]")?.getAttribute("transform")).toContain("rotate(0)");
    expect(props.onObjectsChange).not.toHaveBeenCalled();
  });

  it("장면 세트는 기존 ID로 불러오고 원고에 넣을 목록만 수정한다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const props = panelProps();
    const { rerender, container } = render(<StudioMultiObjectPanel {...props} />);
    expect(screen.getAllByTestId(/^stage-room-preset-/u)).toHaveLength(18);
    fireEvent.click(screen.getByTestId("stage-room-preset-cozy_living_kitchen"));
    expect(props.onApplyRoomPreset).toHaveBeenCalledExactlyOnceWith("cozy_living_kitchen");
    expect(props.onObjectsChange).not.toHaveBeenCalled();

    const items = manager.loadPreset("cozy_living_kitchen");
    const tea = items.find(item => item.name === "다기 티 세트");
    if (!tea) throw new Error("티 세트가 필요합니다.");
    rerender(<StudioMultiObjectPanel {...props} objects={items} />);
    const list = within(screen.getByTestId("stage-layout-objects"));
    expect(list.getAllByRole("listitem")).toHaveLength(6);
    expect(container.querySelector('button button, [role="button"] button')).toBeNull();
    const toggle = list.getByRole("button", { name: /다기 티 세트 위치 조절/u });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(list.getAllByRole("slider")).toHaveLength(3);
    fireEvent.change(list.getByRole("slider", { name: "다기 티 세트 X 좌우" }), { target: { value: "-0.35" } });
    const moved = props.onObjectsChange.mock.calls[0]?.[0];
    if (!moved) throw new Error("이동한 목록이 없습니다.");
    expect(moved.find(item => item.id === tea.id)?.position).toEqual([-0.35, tea.position[1], tea.position[2]]);
    expect(moved[0]).toBe(items[0]);
    expect(tea.position[0]).toBe(-0.13);
    for (const item of moved) manager.updateTransform(item.id, item.position, item.rotation[1]);
    rerender(<StudioMultiObjectPanel {...props} objects={manager.getAllObjects()} />);
    fireEvent.click(list.getByRole("button", { name: "다기 티 세트 Y 높이 1cm 늘리기" }));
    const raised = props.onObjectsChange.mock.calls[1]?.[0].find(item => item.id === tea.id);
    expect(raised?.position).toEqual([-0.35, 0.76125, tea.position[2]]);
    if (!raised) throw new Error("수정된 티 세트가 없습니다.");
    manager.updateTransform(raised.id, raised.position, raised.rotation[1]);
    rerender(<StudioMultiObjectPanel {...props} objects={manager.getAllObjects()} />);
    fireEvent.click(list.getByLabelText("다기 티 세트 오른쪽으로 15도"));
    const turned = props.onObjectsChange.mock.calls[2]?.[0].find(item => item.id === tea.id);
    if (!turned) throw new Error("돌린 티 세트가 없습니다.");
    expect(turned.rotation[1]).toBeCloseTo(Math.PI / 12);
    expect(turned.position).toEqual(raised.position);
    manager.updateTransform(turned.id, turned.position, turned.rotation[1]);
    rerender(<StudioMultiObjectPanel {...props} objects={manager.getAllObjects()} />);
    fireEvent.click(list.getByLabelText("다기 티 세트 복제"));
    expect(props.onDuplicate).toHaveBeenCalledExactlyOnceWith(tea.id);
    const copy = manager.duplicateObject(tea.id);
    if (!copy) throw new Error("회전한 티 세트를 복제하지 못했습니다.");
    expect(manager.getAllObjects().find(item => item.id === tea.id)).toEqual(turned);
    expect(tea.position[0]).toBe(-0.13);
    expect(copy.position[1]).toBe(0.76125);
    expect(copy.rotation).toEqual(turned.rotation);
    // 두 다기의 실측 바닥은 37×22cm다. 같은 방향으로 돌린 두 바닥이 겹치지 않는지 확인한다.
    const dx = copy.position[0] - turned.position[0], dz = copy.position[2] - turned.position[2];
    const c = Math.cos(turned.rotation[1]), s = Math.sin(turned.rotation[1]);
    const gap = Math.max(Math.abs(dx * c - dz * s) - 0.37, Math.abs(dx * s + dz * c) - 0.22);
    expect(gap).toBeGreaterThan(0.05);
    expect(gap).toBeLessThan(0.08);
    expect(Math.hypot(dx, dz)).toBeCloseTo(0.28, 2);
    fireEvent.click(list.getByLabelText("다기 티 세트 정면"));
    expect(props.onObjectsChange.mock.calls[3]?.[0].find(item => item.id === tea.id)?.rotation).toEqual([0, 0, 0]);
    fireEvent.click(list.getByLabelText("다기 티 세트 왼쪽으로 15도"));
    expect(props.onObjectsChange.mock.calls[4]?.[0].find(item => item.id === tea.id)?.rotation[1]).toBeCloseTo(0);
    fireEvent.click(list.getByLabelText("다기 티 세트 바닥 스냅"));
    expect(props.onSnapToFloor).toHaveBeenCalledExactlyOnceWith(tea.id);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(list.queryByRole("slider")).toBeNull();
  });

  it("연결이 있는 받침만 함께 이동을 안내하고 해제하면 위치 조절 버튼에 초점을 돌린다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const table = manager.addCatalogProp("prop_round_table");
    const cup = manager.addCatalogProp("prop_everyday_mug");
    if (!table || !cup) throw new Error("테이블 위에 올린 머그컵이 필요합니다.");
    const props = panelProps(manager.getAllObjects());
    const bindings = {
      hasTabletopProps: (id: string) => manager.hasTabletopProps(id),
      onReleaseTabletopProps: vi.fn((id: string) => manager.releaseTabletopProps(id)),
    };
    const { rerender } = render(<StudioMultiObjectPanel {...props} />);
    const toggle = screen.getByRole("button", { name: "원형 카페 테이블 위치 조절" });
    fireEvent.click(toggle);
    expect(screen.queryByText("상판 소품 연결 해제")).toBeNull();
    rerender(<StudioMultiObjectPanel {...props} {...bindings} />);
    expect(screen.getByText(/상판 위 소품도 함께/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "세라믹 머그컵 위치 조절" }));
    expect(screen.queryByText("상판 소품 연결 해제")).toBeNull();
    fireEvent.click(toggle);
    const release = screen.getByRole("button", { name: "상판 소품 연결 해제" });
    release.focus();
    fireEvent.click(release);
    expect(bindings.onReleaseTabletopProps).toHaveBeenCalledExactlyOnceWith(table.id);
    rerender(<StudioMultiObjectPanel {...props} {...bindings} objects={manager.getAllObjects()} />);
    expect(document.activeElement).toBe(toggle);
    expect(screen.queryByText("상판 소품 연결 해제")).toBeNull();
    expect(manager.getAllObjects()).toEqual([table, cup]);
    expect(props.onObjectsChange).not.toHaveBeenCalled();
  });

  it("직접 담는 목록에서도 수동으로 옮긴 책상을 피하고 다른 좌표는 유지한다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const desk = manager.addCatalogProp("v8_desk");
    if (!desk) throw new Error("책상이 필요합니다.");
    const manual = manager.updateTransform(desk.id, [-0.25, 0, 0], Math.PI / 2);
    if (!manual) throw new Error("수동으로 옮긴 책상이 없습니다.");
    const props = panelProps([manual]);
    render(<StudioMultiObjectPanel {...props} />);
    fireEvent.click(screen.getByTestId("stage-layout-prop-v8_desk"));
    const next = props.onObjectsChange.mock.calls[0]?.[0];
    expect(next?.[0]).toBe(manual);
    const added = next?.[1];
    if (!added) throw new Error("책상이 추가되지 않았습니다.");
    expect(added.position).toEqual(manager.addCatalogProp("v8_desk")?.position);
    expect(Math.hypot(added.position[0] + 0.25, added.position[2])).toBeCloseTo(0.96, 2);
  });

  it("빈자리가 없으면 직접 추가·부모 추가·복제를 보류하고 목록을 고치면 경고를 지운다", () => {
    const large: Studio3DObjectInstance = {
      id: "desk", name: "대형 책상", modelUrl: "/assets/3d/refined-v8/desk.glb", position: [0, 0, 0],
      rotation: [0, 0, 0], scale: [40, 1, 40], visible: true,
    };
    const props = panelProps([large]);
    const add = vi.fn();
    const { rerender } = render(<StudioMultiObjectPanel {...props} />);
    fireEvent.click(screen.getByTestId("stage-layout-prop-v8_desk"));
    expect(screen.getByRole("alert").textContent).toContain("빈자리");
    expect(props.onObjectsChange).not.toHaveBeenCalled();
    rerender(<StudioMultiObjectPanel {...props} onAddCatalogProp={add} />);
    fireEvent.click(screen.getByTestId("stage-layout-prop-v8_desk"));
    fireEvent.click(screen.getByLabelText("대형 책상 복제"));
    expect(add).not.toHaveBeenCalled();
    expect(props.onDuplicate).not.toHaveBeenCalled();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    rerender(<StudioMultiObjectPanel {...props} objects={[]} onAddCatalogProp={add} />);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByTestId("stage-layout-prop-v8_desk"));
    expect(add).toHaveBeenCalledExactlyOnceWith("v8_desk");
  });

  it("완료 후 빈 목록과 다른 세트에서는 같은 ID여도 직전 위치 도구를 다시 열지 않는다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const lantern = manager.addCatalogProp("prop_paper_lantern");
    if (!lantern) throw new Error("종이 등롱이 필요합니다.");
    const props = panelProps([lantern]);
    const { rerender } = render(<StudioMultiObjectPanel {...props} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "종이 등롱" } });
    expect(screen.getByTitle(lantern.name).hasAttribute("disabled")).toBe(false);
    expect(screen.getByLabelText("종이 등롱 복제").hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByLabelText("종이 등롱 위치 조절"));
    expect(screen.getAllByRole("slider")).toHaveLength(3);
    rerender(<StudioMultiObjectPanel {...props} objects={[]} />);
    rerender(<StudioMultiObjectPanel {...props} />);
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(screen.getByLabelText("종이 등롱 위치 조절"));
    fireEvent.click(screen.getByTestId("stage-room-preset-dessert_ramen_bar"));
    expect(props.onApplyRoomPreset).toHaveBeenCalledExactlyOnceWith("dessert_ramen_bar");
    expect(screen.queryByRole("slider")).toBeNull();
    expect(props.onObjectsChange).not.toHaveBeenCalled();
  });

  it("행 삭제·복제 제한과 페이지 경계에서 초점을 배치 도구에 남긴다", () => {
    const cup = new StudioMultiObjectLayoutManager().addCatalogProp("prop_everyday_mug");
    if (!cup) throw new Error("머그컵이 필요합니다.");
    const other = { ...cup, id: "other", name: "나란히 놓인 컵" };
    const props = panelProps([cup, other]);
    const { rerender } = render(<StudioMultiObjectPanel {...props} />);
    function press(button: HTMLElement) {
      button.focus();
      fireEvent.click(button);
    }
    press(screen.getByText("다음"));
    press(screen.getByText("이전"));
    expect(document.activeElement).toBe(screen.getByText(/^1 \/ /u));
    press(screen.getByTitle(cup.name));
    expect(document.activeElement).toBe(screen.getByText("소품 담기"));
    press(screen.getByLabelText(cup.name + " 복제"));
    expect(document.activeElement).toBe(screen.getByLabelText(cup.name + " 위치 조절"));
    press(screen.getByLabelText(cup.name + " 삭제"));
    rerender(<StudioMultiObjectPanel {...props} objects={[other]} />);
    expect(document.activeElement).toBe(screen.getByLabelText(other.name + " 위치 조절"));
    press(screen.getByLabelText(other.name + " 삭제"));
    rerender(<StudioMultiObjectPanel {...props} objects={[]} />);
    expect(document.activeElement).toBe(screen.getByText("배치 목록 (0/32)"));
    expect(document.activeElement?.closest('[data-studio-shortcut-boundary="true"]')).toBeTruthy();
  });

  it("분류·페이지를 바꾼 뒤에도 띄어쓰기와 영문 파일명으로 찾고 보류 소품은 새로 추가하지 않는다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const plant = manager.addCatalogProp("prop_potted_monstera");
    if (!plant) throw new Error("기존 화분이 필요합니다.");
    const props = panelProps([plant]);
    const add = vi.fn();
    render(<StudioMultiObjectPanel {...props} onAddCatalogProp={add} />);
    const search = screen.getByRole("searchbox", { name: "소품 검색" });
    fireEvent.click(screen.getByText("다음"));
    fireEvent.change(search, { target: { value: "학교책상" } });
    fireEvent.click(screen.getByTitle("학교 책상"));
    expect(add).toHaveBeenCalledExactlyOnceWith("prop_school_desk");
    fireEvent.click(screen.getByText("음식·식기"));
    expect(screen.queryByTitle("학교 책상")).toBeNull();
    fireEvent.change(search, { target: { value: "EVERYDAY MUG" } });
    expect(screen.getByTitle("세라믹 머그컵")).toBeTruthy();
    fireEvent.click(screen.getByText("전체 (288)"));
    for (const query of ["potted_monstera", "라면 그릇"]) {
      fireEvent.change(search, { target: { value: query } });
      expect(within(screen.getByRole("group", { name: "검색 결과" })).queryByRole("button")).toBeNull();
    }
    expect(screen.getByLabelText(plant.name + " 복제").hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByLabelText(plant.name + " 삭제"));
    expect(props.onRemove).toHaveBeenCalledExactlyOnceWith(plant.id);
  });

  it("모델 주소당 세 개와 전체 32개 상한을 부모 콜백과 자체 추가 양쪽에서 지킨다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const cup = manager.addCatalogProp("prop_everyday_mug");
    if (!cup) throw new Error("머그컵이 필요합니다.");
    const props = panelProps([cup, { ...cup, id: "obj_prop_everyday_mug_3", name: "다른 이름" }]);
    const { rerender } = render(<StudioMultiObjectPanel {...props} />);
    fireEvent.click(screen.getByTitle(cup.name));
    const next = props.onObjectsChange.mock.calls[0]?.[0];
    if (!next) throw new Error("세 번째 소품이 없습니다.");
    expect(new Set(next.map(item => item.id)).size).toBe(3);
    rerender(<StudioMultiObjectPanel {...props} objects={next} />);
    expect(screen.getByTitle(cup.name).hasAttribute("disabled")).toBe(true);
    expect(screen.getByLabelText("다른 이름 복제").hasAttribute("disabled")).toBe(true);
    expect(screen.getByTitle("마법 보물상자").hasAttribute("disabled")).toBe(false);

    const full = Array.from({ length: 32 }, (_, i) => ({ ...cup, name: "소품 " + i, id: "item-" + i, modelUrl: "/model-" + i + ".glb" }));
    const add = vi.fn();
    rerender(<StudioMultiObjectPanel {...props} objects={full} onAddCatalogProp={add} />);
    fireEvent.click(screen.getByTitle(cup.name));
    fireEvent.click(screen.getByLabelText("소품 1 복제"));
    expect(add).not.toHaveBeenCalled();
    expect(props.onDuplicate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("소품 1 삭제"));
    expect(props.onRemove).toHaveBeenCalledExactlyOnceWith("item-1");
  });

  it("영문에서도 프리셋 ID와 카탈로그 개수는 유지한다", () => {
    useI18n.getState().setLang("en");
    const props = panelProps();
    render(<StudioMultiObjectPanel {...props} />);
    expect(screen.getByRole("searchbox", { name: "Search props" })).toBeTruthy();
    expect(screen.getByText("All (288)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tea and desserts (5)" }));
    expect(props.onApplyRoomPreset).toHaveBeenCalledExactlyOnceWith("dessert_ramen_bar");
  });
});
