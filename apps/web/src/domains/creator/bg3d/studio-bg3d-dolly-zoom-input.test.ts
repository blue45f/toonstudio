// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera } from "three";
import { bindStudioBg3dDollyZoomInput } from "./studio-bg3d-dolly-zoom-input";
import { createStudioBg3dDollyZoomFixture } from "./studio-bg3d-dolly-zoom.test-fixture";
import { pickStudioBg3dSectionPoint } from "./StudioBg3dSectionPointer";

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });
function pointer(type: string, x: number, y: number, id = 1) {
  return Object.assign(new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }), { pointerId: id, pointerType: "touch", isPrimary: true });
}
function setup() {
  const f = createStudioBg3dDollyZoomFixture(), target = document.createElement("div"); document.body.append(target);
  vi.spyOn(target, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 400));
  const camera = new PerspectiveCamera(50, 1, 0.1, 1000); camera.position.set(0, 1, 8); camera.lookAt(0, 1, 0); camera.updateMatrixWorld(true);
  const root = new Group(), mesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshStandardMaterial()); root.position.y = 1; root.add(mesh);
  const objects = new Map([["model-root", root]]), pick = (x: number, y: number) => pickStudioBg3dSectionPoint({ camera, objects, planes: [], rect: target.getBoundingClientRect(), x, y, floor: false })?.point ?? null;
  const disconnect = f.controller.connectPicker({}, () => pick(200, 200));
  f.controller.arm(); const unbind = bindStudioBg3dDollyZoomInput({ target, viewport: target, ownerWindow: window, controller: f.controller, pick });
  return { ...f, target, root, dispose: () => { unbind(); disconnect(); mesh.geometry.dispose(); mesh.material.dispose(); } };
}
describe("실제 표면 포인터·터치·키보드 돌리 줌", () => {
  it("모델 하위 메시의 표면에서 실제 터치 드래그를 확정하고 뒤따르는 click은 객체 선택에 전달하지 않는다", () => {
    const f = setup(), selected = vi.fn(); f.target.addEventListener("click", selected); const before = f.read();
    f.target.dispatchEvent(pointer("pointerdown", 200, 200)); window.dispatchEvent(pointer("pointermove", 200, 80));
    expect(f.read().fovDegrees).toBeGreaterThan(before.fovDegrees); expect(f.commit).not.toHaveBeenCalled();
    window.dispatchEvent(pointer("pointerup", 200, 80));
    f.target.dispatchEvent(new MouseEvent("click", { clientX: 200, clientY: 80, detail: 1, bubbles: true, cancelable: true }));
    expect(f.commit).toHaveBeenCalledOnce(); expect(selected).not.toHaveBeenCalled(); expect(f.controller.isActive()).toBe(false); f.dispose();
  });
  it.each(["pointercancel", "lostpointercapture", "blur", "escape", "second-touch", "detach"] as const)("%s 중단은 실제 카메라 미리보기를 취소한다", reason => {
    const f = setup(), before = f.read(); f.target.dispatchEvent(pointer("pointerdown", 200, 200)); window.dispatchEvent(pointer("pointermove", 200, 80));
    if (reason === "blur") window.dispatchEvent(new Event("blur"));
    else if (reason === "escape") window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    else if (reason === "second-touch") f.target.dispatchEvent(pointer("pointerdown", 210, 210, 2));
    else if (reason === "detach") f.dispose();
    else (reason === "lostpointercapture" ? f.target : window).dispatchEvent(pointer(reason, 200, 80));
    expect(f.read()).toEqual(before); expect(f.commit).not.toHaveBeenCalled(); expect(f.controller.isActive()).toBe(false);
    f.dispose(); expect(f.target.style.touchAction).toBe("");
  });
  it("빈 하늘·뷰포트 밖 클릭은 고정점을 만들지 않고 컨트롤 버튼을 가로채지 않는다", () => {
    const f = setup(); f.target.dispatchEvent(pointer("pointerdown", 1, 1)); window.dispatchEvent(pointer("pointerup", 1, 1));
    expect(f.controller.getSnapshot()).toMatchObject({ phase: "picking", notice: "miss" });
    f.target.dispatchEvent(pointer("pointerdown", 500, 500)); expect(f.controller.getSnapshot().phase).toBe("picking");
    const button = document.createElement("button"); button.dataset.bg3dViewportControl = "true"; f.target.append(button); const own = vi.fn(); button.addEventListener("pointerdown", own);
    button.dispatchEvent(pointer("pointerdown", 200, 200)); expect(own).toHaveBeenCalledOnce(); expect(f.controller.getSnapshot().phase).toBe("picking"); f.dispose();
  });
  it("Enter 중앙 표면 선택·화살표 미세 조절·Enter 확정은 한 명령이며 입력 필드의 키는 보존한다", () => {
    const f = setup(); window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(f.controller.getSnapshot()).toMatchObject({ phase: "dragging", input: "keyboard" });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", shiftKey: true, bubbles: true, cancelable: true })); expect(f.read().fovDegrees).toBe(50.25);
    const input = document.createElement("input"); f.target.append(input); input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); expect(f.read().fovDegrees).toBe(50.25);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); expect(f.commit).toHaveBeenCalledOnce(); f.dispose();
  });
  it.each(["Enter", "Escape"] as const)("실행 버튼에 포커스가 남아도 Enter로 시작하고 %s로 마친다", key => {
    const f = setup(), before = f.read(), trigger = document.createElement("button");
    trigger.dataset.bg3dViewportControl = "true"; f.target.append(trigger); trigger.focus();
    const dispatch = (value: string) => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(trigger); expect(dispatch("Enter")).toBe(false);
    expect(f.controller.getSnapshot()).toMatchObject({ phase: "dragging", input: "keyboard" });
    dispatch("ArrowUp"); expect(f.read().fovDegrees).toBe(52); expect(dispatch(key)).toBe(false);
    expect(f.controller.isActive()).toBe(false); expect(f.commit).toHaveBeenCalledTimes(key === "Enter" ? 1 : 0);
    if (key === "Escape") expect(f.read()).toEqual(before);
    f.dispose();
  });
});
