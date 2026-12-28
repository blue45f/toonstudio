// @vitest-environment jsdom

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { PerspectiveCamera } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, expect, it, vi } from "vitest";

import { createStudioVrmDetailCamera } from "./studio-vrm-detail-camera";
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

it("고급 편집에서 Escape로 손 선택과 수치 입력을 취소하고, 임시 확대를 해제한 뒤 창을 닫는다", async () => {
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
  const camera = new PerspectiveCamera(40, 9 / 13, 0.1, 35);
  camera.position.set(0, 1.2, 2.4);
  const orbit = new OrbitControls(camera);
  orbit.target.set(0, 0.8, 0);
  orbit.update();
  const detail = createStudioVrmDetailCamera(camera, orbit, studio.vrm, vi.fn());
  const host = studio.h();
  host.handleViewportReady({ detailView: detail, readCamera: detail.readCamera, zoomBy: vi.fn(), restoreCamera: vi.fn() });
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

  const inspect = panel.getByRole("button", { name: "연필 부착부 확대 확인" });
  const original = camera.position.toArray();
  fireEvent.click(inspect);
  expect(detail.active).toBe(true);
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
  expect(detail.active).toBe(true);
  fireEvent.keyDown(input, { key: "Escape", repeat: true });
  expect(fireEvent.keyDown(input, { key: "Escape", isComposing: true })).toBe(true);
  expect(host.onClose).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(false);
  expect(host.onClose).not.toHaveBeenCalled();
  expect(detail.active).toBe(false);
  expect(camera.position.toArray()).toEqual(original);
  expect(panel.getByRole("button", { name: "연필 부착부 확대 확인" })).toBe(inspect);
  expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(false);
  expect(host.onClose).toHaveBeenCalledOnce();
}, 60_000);
