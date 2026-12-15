// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioVrmPropActions } from "./studio-vrm-prop-actions";
import { DEFAULT_VRM_PROP_RIG_METRICS } from "./studio-vrm-prop-rig";
import { createPropInstance, serializeVrmProps, type PropInstance } from "./studio-vrm-props";
import { serializeFullVrmState } from "./studio-vrm-poser-utils";
import { createStudioVrmFullStateHistory } from "./studio-vrm-state-history";
import { StudioVrmPropPanel } from "./StudioVrmPropPanel";

import { useI18n } from "@/shared/lib/i18n";

const lang = useI18n.getState().lang;
afterEach(() => {
  cleanup();
  useI18n.setState({ lang });
});

function held(propId: string, bone: "leftHand" | "rightHand") {
  const item = createPropInstance(propId, propId);
  if (!item) throw new Error("손 소품이 없습니다.");
  return { ...item, bone };
}

function panel(initial: PropInstance[]) {
  const modelId = "user:actor";
  const history = { current: createStudioVrmFullStateHistory() };
  let visible = initial;
  function Editor() {
    const [items, setItems] = useState(initial);
    const [selected, setSelected] = useState<string | null>(initial[0]?.uid ?? null);
    const actions = createStudioVrmPropActions({
      vrm: {}, vrmPropItems: items,
      activeModelId: modelId, fullStateHistoryRef: history, persistentIkCaptureIsReady: () => true,
      setVrmPropItems: setItems, setSelectedVrmPropUid: setSelected, setCanUndo: vi.fn(), setCanRedo: vi.fn(),
      captureFullState: () => serializeFullVrmState({ modelId, props: serializeVrmProps(items) }),
    });
    useLayoutEffect(() => { visible = items; }, [items]);
    return <StudioVrmPropPanel items={items} selectedUid={selected} onSelect={setSelected}
      onAdd={actions.addVrmProp} onUpdate={actions.updateVrmProp} onRemove={actions.removeVrmProp}
      onClear={actions.clearVrmProps} vrmReady rigMetrics={DEFAULT_VRM_PROP_RIG_METRICS} />;
  }
  render(<Editor />);
  return { history, items: () => visible };
}

const button = (name: string | RegExp) => screen.getAllByRole("button", { name })[0];

describe("손 소품 조작", () => {
  it("비어 있는 왼손을 먼저 채우고 손을 바꾸더라도 미세 조정과 선택한 소품을 보존한다", () => {
    const phone = held("smartphone", "rightHand");
    const { items, history } = panel([phone]);
    fireEvent.click(button(/^머그컵 추가/u));
    const mug = items()[1];
    expect(screen.getByText("머그컵 · 왼손에 들었어요.")).toBeTruthy();
    expect(mug.bone).toBe("leftHand");
    fireEvent.click(button("스마트폰 자리와 맞바꾸기"));
    expect(items()).toEqual([{ ...phone, bone: "leftHand" }, { ...mug, bone: "rightHand" }]);
    expect(screen.getByLabelText("부착 부위")).toHaveProperty("value", "rightHand");
    expect(history.current.index).toBe(2);
    fireEvent.click(button("스마트폰 제거"));
    fireEvent.click(button("왼손으로 옮기기"));
    expect(items()).toEqual([mug]);
    expect(history.current.index).toBe(4);
  });

  it("책을 받치는 손이 다른 소품을 잡게 될 때 보조 손 연결 해제를 미리 알린다", () => {
    const { items } = panel([held("book", "leftHand")]);
    expect(screen.getByText("다음 소품은 오른손에 들어요. 보조 손 연결은 풀려요.")).toBeTruthy();
    fireEvent.click(button(/^머그컵 추가/u));
    expect(items()[0].rig?.secondary?.enabled).toBe(false);
    expect(items()[1].bone).toBe("rightHand");
  });

  it("양손 교체는 취소에 먼저 초점을 두고 Escape로 원래 항목에 돌아간 다음 지정한 손만 교체한다", () => {
    const phone = held("smartphone", "rightHand");
    const mug = held("mug", "leftHand");
    const { history, items } = panel([phone, mug]);
    const choose = button(/^책 추가/u);
    fireEvent.click(choose);
    expect(document.activeElement).toBe(button("교체 취소"));
    fireEvent.keyDown(button("교체 취소"), { key: "Escape" });
    expect(document.activeElement).toBe(choose);
    expect(screen.queryByRole("button", { name: "교체 취소" })).toBeNull();
    expect(history.current.index).toBe(-1);
    fireEvent.click(choose);
    fireEvent.click(button("오른손 스마트폰 교체"));
    expect(items()[0]).toMatchObject({ propId: "book", bone: "rightHand", rig: { secondary: { enabled: false, bone: "leftHand" } } });
    expect(items()[1]).toEqual(mug);
    expect(screen.getByRole("switch", { name: "보조 손 연결" })).toHaveProperty("disabled", true);
    expect(history.current.index).toBe(1);
    fireEvent.click(button("장착된 모든 소품 제거"));
    expect(items()).toHaveLength(2);
    fireEvent.click(button("장착된 모든 소품 제거 확인"));
    expect(items()).toEqual([]);
    expect(history.current.index).toBe(2);
  });

  it("선택 대기 중 언어만 바꾸면 양손의 이름을 다시 읽고 소품이 바뀌면 교체를 취소한다", () => {
    const { items } = panel([held("mug", "leftHand"), held("smartphone", "rightHand")]);
    fireEvent.click(button(/^마이크 추가/u));
    act(() => useI18n.setState({ lang: "en" }));
    expect(button("Left hand Replace Mug")).toBeTruthy();
    expect(button("Right hand Replace Smartphone")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Choose a hand for Microphone." })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Attach to"), { target: { value: "rightHand" } });
    expect(items()[0].bone).toBe("rightHand");
    expect(screen.queryByRole("button", { name: "Cancel replacement" })).toBeNull();
    expect(button("Swap with Smartphone")).toBeTruthy();
  });
});
