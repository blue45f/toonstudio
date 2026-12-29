// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulTexts, setTestLanguage } from "./studio-vrm-language.test-fixture";
import { DEFAULT_VRM_PROP_RIG_METRICS } from "./studio-vrm-prop-rig";
import { createPropInstance } from "./studio-vrm-props";
import { StudioVrmPropPanel, type StudioVrmPropPanelProps } from "./StudioVrmPropPanel";

import { useI18n } from "@/shared/lib/i18n";

const originalLang = useI18n.getState().lang;
beforeEach(() => { setTestLanguage("ko"); });
afterEach(() => {
  cleanup();
  setTestLanguage(originalLang);
});

const floorChoices = [
  ["학교 책상", "stage-prop-school-desk"],
  ["편의점 자판기", "stage-prop-vending-machine"],
  ["네온 벤치", "stage-prop-neon-bench"],
  ["마법 보물상자", "stage-prop-rune-chest"],
] as const;

function panel(overrides: Partial<StudioVrmPropPanelProps> = {}) {
  const onAdd = vi.fn();
  const onPlaceWithProp = vi.fn();
  const props: StudioVrmPropPanelProps = {
    vrmReady: true, items: [], selectedUid: null, rigMetrics: DEFAULT_VRM_PROP_RIG_METRICS,
    onAdd, onPlaceWithProp, onSelect: vi.fn(), onUpdate: vi.fn(), onRemove: vi.fn(), onClear: vi.fn(),
    ...overrides,
  };
  const view = render(<StudioVrmPropPanel {...props} />);
  return { ...view, props, onAdd, onPlaceWithProp };
}

function scene() {
  return within(screen.getByRole("region", { name: "장면에 놓을 소품" }));
}

function search() {
  fireEvent.click(screen.getByText("전체 소품 찾기"));
  return screen.getByRole("searchbox", { name: "소품 검색" });
}

describe("인물과 장면 소품 배치", () => {
  it("장면용 네 가지를 한 번씩만 표시하고 별도 확인을 거쳐 장면 ID를 한 번만 보낸다", () => {
    const { onAdd, onPlaceWithProp } = panel();
    expect(scene().getAllByRole("button")).toHaveLength(floorChoices.length);
    for (const [label, entryId] of floorChoices) {
      const choose = scene().getByRole("button", { name: label });
      fireEvent.click(choose);
      expect(choose.getAttribute("aria-pressed")).toBe("true");
      expect(scene().getByText("인물을 원고에 저장해요. 이 탭에 같은 인물과 가구의 초안이 있으면 이어서 열어요. 가구는 장면을 원고에 적용해야 저장돼요.")).toBeTruthy();
      expect(onPlaceWithProp).not.toHaveBeenCalled();
      const confirm = scene().getByRole("button", { name: "저장하고 장면에 놓기" });
      fireEvent.click(confirm);
      fireEvent.click(confirm);
      expect(onPlaceWithProp).toHaveBeenCalledExactlyOnceWith(entryId);
      expect(choose.getAttribute("aria-pressed")).toBe("false");
      onPlaceWithProp.mockClear();
    }
    expect(onAdd).not.toHaveBeenCalled();
  });

  it.each(["준비 중", "배치 잠금", "편집 목록 교체"])("%s 이후 이전 확인란을 다시 띄우거나 초점을 가져가지 않는다", reason => {
    const { props, rerender, onPlaceWithProp } = panel();
    fireEvent.click(scene().getByRole("button", { name: "학교 책상" }));
    expect(document.activeElement).toBe(scene().getByRole("button", { name: "취소" }));
    const temporary = reason === "준비 중" ? { vrmReady: false }
      : reason === "배치 잠금" ? { onPlaceWithProp: undefined } : { items: [] };
    rerender(<StudioVrmPropPanel {...props} {...temporary} />);
    expect(scene().queryByRole("button", { name: "취소" })).toBeNull();
    rerender(<StudioVrmPropPanel {...props} />);
    const desk = scene().getByRole("button", { name: "학교 책상" });
    expect(desk.getAttribute("aria-pressed")).toBe("false");
    expect(scene().queryByRole("button", { name: "저장하고 장면에 놓기" })).toBeNull();
    fireEvent.click(desk);
    fireEvent.click(scene().getByRole("button", { name: "취소" }));
    expect(document.activeElement).toBe(desk);
    expect(onPlaceWithProp).not.toHaveBeenCalled();
  });

  it("확인 전에 취소에 초점을 두고 Escape와 취소 버튼으로 선택한 소품에 돌아간다", () => {
    const { onAdd, onPlaceWithProp } = panel();
    const desk = scene().getByRole("button", { name: "학교 책상" });
    for (const method of ["Escape", "cancel"]) {
      fireEvent.click(desk);
      const cancel = scene().getByRole("button", { name: "취소" });
      expect(document.activeElement).toBe(cancel);
      if (method === "Escape") fireEvent.keyDown(cancel, { key: "Escape" });
      else fireEvent.click(cancel);
      expect(document.activeElement).toBe(desk);
      expect(scene().queryByRole("button", { name: "저장하고 장면에 놓기" })).toBeNull();
    }
    expect(onPlaceWithProp).not.toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("배치 경로가 없으면 가구를 이름으로 찾아도 장착 버튼 대신 배경에서 놓는 방법을 알려 준다", () => {
    const { onAdd } = panel({ onPlaceWithProp: undefined });
    expect(scene().queryAllByRole("button")).toHaveLength(0);
    const input = search();
    fireEvent.change(input, { target: { value: "학교책상" } });
    expect(screen.getByText("검색 결과 1종")).toBeTruthy();
    expect(scene().getByText("학교 책상")).toBeTruthy();
    expect(scene().getByText(/3D 배경 > 소품/u)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /학교 책상/u })).toBeNull();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("우편함과 우체통으로 같은 개선형을 찾고 장착이나 저장 없이 장면 검색 경로를 안내한다", () => {
    const { onAdd, onPlaceWithProp } = panel();
    const input = search();
    for (const value of ["우편함", "거리 우편함", "거리우체통", "우편함 개선형", "street mailbox"]) {
      fireEvent.change(input, { target: { value } });
      expect(scene().getByText("우편함 · 개선형")).toBeTruthy();
      expect(scene().getByText(/3D 배경 > 소품.*‘요소’.*검색/u)).toBeTruthy();
      expect(scene().queryAllByRole("button")).toHaveLength(0);
    }
    setTestLanguage("en");
    expect(screen.getByText(/Search by name in 3D Background > Props or in Elements/u)).toBeTruthy();
    expect(onAdd).not.toHaveBeenCalled();
    expect(onPlaceWithProp).not.toHaveBeenCalled();
  });

  it("검색으로 장면과 몸에 착용할 소품을 구분하고 검색어를 바꾸면 이전 저장 확인을 닫는다", () => {
    const { onAdd, onPlaceWithProp } = panel();
    const input = search();
    fireEvent.change(input, { target: { value: "가구" } });
    expect(scene().getAllByRole("button")).toHaveLength(floorChoices.length);
    expect(scene().getByText(/벽난로/u)).toBeTruthy();
    expect(screen.queryByText(/몬스테라 화분/u)).toBeNull();
    fireEvent.change(input, { target: { value: "룬 보물상자" } });
    expect(scene().getByRole("button", { name: "마법 보물상자" })).toBeTruthy();
    fireEvent.change(input, { target: { value: "벤치" } });
    fireEvent.click(scene().getByRole("button", { name: "네온 벤치" }));
    fireEvent.change(input, { target: { value: "벽난로" } });
    expect(scene().queryAllByRole("button")).toHaveLength(0);
    expect(scene().getByText("벽난로")).toBeTruthy();
    expect(scene().getByText(/3D 배경 > 소품/u)).toBeTruthy();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "몸" }));
    expect(screen.queryByRole("region", { name: "장면에 놓을 소품" })).toBeNull();
    expect(screen.queryByRole("button", { name: /학교 책상 추가/u })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "장면" }));
    expect(scene().getAllByRole("button")).toHaveLength(floorChoices.length);
    expect(onPlaceWithProp).not.toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("모델이 준비되기 전에는 배치하지 않고 이미 장착된 같은 가구는 해제할 수 있게 둔다", () => {
    const saved = createPropInstance("blender_school_desk", "desk");
    if (!saved) throw new Error("저장한 학교 책상 누락");
    const { props, rerender, onPlaceWithProp } = panel({ vrmReady: false, items: [saved] });
    const bench = scene().getByRole("button", { name: "네온 벤치" });
    expect(bench).toHaveProperty("disabled", true);
    rerender(<StudioVrmPropPanel {...props} vrmReady />);
    expect(bench).toHaveProperty("disabled", false);
    const desk = scene().getByRole("button", { name: "학교 책상" });
    expect(desk).toHaveProperty("disabled", true);
    fireEvent.click(desk);
    expect(scene().queryByRole("button", { name: "저장하고 장면에 놓기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "학교 책상 제거" }));
    expect(props.onRemove).toHaveBeenCalledExactlyOnceWith(saved.uid);
    expect(onPlaceWithProp).not.toHaveBeenCalled();
  });

  it("언어를 바꿔도 영문 검색과 선택·확인 안내를 같은 언어로 유지한다", () => {
    panel();
    const input = search();
    fireEvent.change(input, { target: { value: "school desk" } });
    fireEvent.click(scene().getByRole("button", { name: "학교 책상" }));
    setTestLanguage("en");
    const shelf = screen.getByRole("region", { name: "Scene props" });
    expect(within(shelf).getByRole("button", { name: "School desk" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(shelf).getByRole("button", { name: "Save and place in scene" })).toBeTruthy();
    expect(hangulTexts(shelf)).toEqual([]);
  });
});
