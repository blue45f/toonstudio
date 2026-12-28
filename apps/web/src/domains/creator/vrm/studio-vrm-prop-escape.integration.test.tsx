// @vitest-environment jsdom

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { openStudio } from "./studio-vrm-pose-history.test-fixture";
import { createPropInstance, type PropInstance } from "./studio-vrm-props";
import { StudioVrmPoserDialog } from "./StudioVrmPoserDialog";

import { useI18n } from "@/shared/lib/i18n";

// 실제 모달과 소품 탭, 창의 키보드 리스너를 같이 띄운다. GPU와 다른 탭은 필요 없다.
vi.mock("./StudioVrmPoserViewport", () => ({ StudioVrmPoserViewport: () => null }));
vi.mock("./StudioVrmPoserPanelBodyA", () => ({ StudioVrmPoserPanelBodyA: () => null }));
vi.mock("./StudioVrmPoserPanelBodyB", () => ({ StudioVrmPoserPanelBodyB: () => null }));
vi.mock("./StudioVrmPoserPanelBodyD", () => ({ StudioVrmPoserPanelBodyD: () => null }));

const lang = useI18n.getState().lang;
const hitTest = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
afterEach(() => {
  if (hitTest) Object.defineProperty(document, "elementFromPoint", hitTest);
  else Reflect.deleteProperty(document, "elementFromPoint");
  useI18n.setState({ lang });
});

it("고급 편집에서 Escape는 손 선택과 입력 중인 값만 취소하고, 한 번 더 누르면 창을 닫는다", async () => {
  useI18n.setState({ lang: "ko" });
  const studio = await openStudio({ withDocument: false });
  const pencil = createPropInstance("pencil", "left-pencil");
  const phone = createPropInstance("smartphone", "right-phone");
  if (!pencil?.rig || !phone) throw new Error("양손 소품을 준비하지 못했습니다.");
  const items: PropInstance[] = [
    { ...pencil, bone: "leftHand", rig: { ...pencil.rig, deltaPosition: [0.003, 0, 0] } },
    { ...phone, bone: "rightHand" },
  ];
  act(() => {
    studio.h().handlePanelTabChange("props");
    studio.h().setVrmPropItems(items);
    studio.h().setSelectedVrmPropUid(pencil.uid);
  });
  const host = studio.h();
  render(<StudioVrmPoserDialog h={host} />);
  const dialog = screen.getByRole("dialog");
  // jsdom에는 포인터 아래의 요소를 찾는 레이아웃 엔진이 없다.
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => dialog });
  const panel = within(dialog);
  const origin = panel.getAllByRole("button", { name: /^책 추가/u })[0];
  fireEvent.click(origin);
  const cancel = panel.getByRole("button", { name: "교체 취소" });
  expect(document.activeElement).toBe(cancel);
  expect(fireEvent.keyDown(cancel, { key: "Escape", isComposing: true })).toBe(true);
  expect(document.activeElement).toBe(cancel);
  const replace = panel.getByRole("button", { name: "오른손 스마트폰 교체" });
  replace.focus();
  expect(fireEvent.keyDown(replace, { key: "Escape" })).toBe(false);
  expect(panel.queryByRole("button", { name: "교체 취소" })).toBeNull();
  expect(document.activeElement).toBe(origin);
  expect(host.onClose).not.toHaveBeenCalled();

  const input = panel.getByRole<HTMLInputElement>("textbox", { name: "미세 위치 X축 직접 입력" });
  input.focus();
  fireEvent.change(input, { target: { value: "-0.025" } });
  expect(fireEvent.keyDown(input, { key: "Enter", isComposing: true })).toBe(true);
  expect(fireEvent.keyDown(input, { key: "Escape", keyCode: 229 })).toBe(true);
  expect(input.value).toBe("-0.025");
  expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(false);
  expect(input.value).toBe("0.003");
  expect(document.activeElement).toBe(input);
  expect(studio.h().vrmPropItems).toEqual(items);
  fireEvent.keyDown(input, { key: "Escape", repeat: true });
  expect(fireEvent.keyDown(input, { key: "Escape", isComposing: true })).toBe(true);
  expect(host.onClose).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(false);
  expect(host.onClose).toHaveBeenCalledOnce();
}, 60_000);
