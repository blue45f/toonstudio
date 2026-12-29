// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from "three";

import { activateStudioModalSheet } from "../workspace/useStudioModalSheet";
import { StudioStageSelectionPreview } from "./StudioStageSelectionPreview";
import { useStageSelectionPreview } from "./useStageSelectionPreview";

const geometries = new Set<BoxGeometry>(), materials = new Set<MeshBasicMaterial>();
afterEach(() => {
  cleanup();
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  geometries.clear();
  materials.clear();
});

function sample(primitive = false, dialog: HTMLElement | null = null) {
  const geometry = new BoxGeometry(0.5, 0.5, 0.5);
  const material = new MeshBasicMaterial();
  geometries.add(geometry);
  materials.add(material);
  const root = new Group().add(new Mesh(geometry, material));
  root.position.set(0.9, 0.3, -1);
  const camera = new PerspectiveCamera(50, 1.6, 0.1, 50);
  camera.position.z = 4;
  camera.updateMatrixWorld();
  const id = "편지함";
  const item = { modelId: "함", position: root.position.toArray(), scale: [1, 1, 1], rotation: [0, 0, 0] };
  const selection = new Set([id]);
  const host = {
    selectedIds: selection, effectivelyVisibleLayerIds: new Set([id]),
    customModelById: new Map(primitive ? [] : [[id, item]]),
    primitiveById: new Map(primitive ? [[id, item]] : []),
    readyCloneIds: new Set(primitive ? [] : [id]),
    primitiveObjectsRef: { current: new Map([[id, root]]) },
    modalDialogRef: { current: dialog },
    modalAssetSessionRef: { current: { epoch: 1 } },
    captureInFlightRef: { current: false },
    captureRef: { current: { camera } },
  };
  const hook = renderHook((enabled: boolean) => useStageSelectionPreview(host, enabled), { initialProps: true });
  const toggle = () => act(() => hook.result.current.toggle());
  return { ...hook, host, root, camera, item, selection, toggle, id };
}

describe("원고 구도를 유지하는 선택 확대", () => {
  it("손잡이와 장면 위 버튼은 같은 상태를 쓰고 안내는 한 번만 읽는다", () => {
    const { result } = sample();
    const controls = (unavailable = false) => {
      const preview = { ...result.current, unavailable };
      return <>
        <StudioStageSelectionPreview preview={preview} inHandle />
        <StudioStageSelectionPreview preview={preview} />
      </>;
    };
    const view = render(controls());
    const buttons = () => view.getAllByRole("button", { name: /선택 확대|Inspect selection/u });
    expect(buttons()).toHaveLength(2);
    fireEvent.click(buttons()[0]);
    view.rerender(controls());
    expect(buttons().every(button => button.getAttribute("aria-pressed") === "true")).toBe(true);
    fireEvent.click(buttons()[1]);
    expect(result.current.active).toBe(false);
    view.rerender(controls(true));
    expect(view.getAllByRole("status")).toHaveLength(1);
  });

  it.each([true, false])("한 번 잰 영역을 표시용 카메라에서만 확대한다 (도형 %s)", primitive => {
    const { camera, root, host, result, toggle } = sample(primitive);
    const projection = camera.projectionMatrix.clone(), world = camera.matrixWorld.clone();
    const read = vi.spyOn(root, "traverseVisible");
    expect(result.current.available).toBe(true);
    toggle();
    const display = result.current.render?.(camera);
    if (!display) throw new Error("확대 화면이 없습니다.");
    expect(display).not.toBe(camera);
    const point = root.position.clone().project(display);
    expect(Math.abs(point.x)).toBeLessThan(0.1);
    expect(Math.abs(point.y)).toBeLessThan(0.1);
    expect(Math.abs(root.position.clone().project(camera).x)).toBeGreaterThan(0.15);
    expect(result.current.render?.(camera)).toBe(display);
    expect(read).toHaveBeenCalledTimes(1);
    expect(camera.projectionMatrix).toEqual(projection);
    expect(camera.matrixWorld).toEqual(world);
    host.captureInFlightRef.current = true;
    expect(result.current.render?.(camera)).toBeNull();
    host.captureInFlightRef.current = false;
    const render = result.current.render;
    toggle();
    expect(result.current.active).toBe(false);
    expect(render?.(camera)).toBeNull();
  });

  it("재질만 바꾸면 유지하고 위치를 바꾸거나 다른 원고로 넘어가면 확대를 푼다", () => {
    const { host, id, item, result, rerender, toggle } = sample();
    toggle();
    host.customModelById.set(id, { ...item });
    rerender(true);
    expect(result.current.active).toBe(true);
    host.customModelById.set(id, { ...item, position: new Vector3().toArray() });
    rerender(true);
    expect(result.current.active).toBe(false);
    toggle();
    host.modalAssetSessionRef.current = { epoch: 2 };
    rerender(true);
    expect(result.current.active).toBe(false);
    toggle();
    rerender(false);
    rerender(true);
    expect(result.current.active).toBe(false);
  });

  it("보이지 않거나 아직 읽는 중인 모델과 여러 선택에는 확대를 열지 않는다", () => {
    const { host, id, result, selection, rerender } = sample();
    selection.add("의자");
    rerender(true);
    expect(result.current.available).toBe(false);
    selection.delete("의자");
    host.readyCloneIds.clear();
    rerender(true);
    expect(result.current.available).toBe(false);
    host.readyCloneIds.add(id);
    host.effectivelyVisibleLayerIds.clear();
    rerender(true);
    expect(result.current.available).toBe(false);
  });

  it("화면 바깥의 모델에는 안내를 띄우고 Esc로 편집기에 남는다", () => {
    const { root, result, toggle } = sample();
    root.position.x = 70;
    toggle();
    expect(result.current.unavailable).toBe(true);
    expect(result.current.active).toBe(false);
    const esc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    act(() => { window.dispatchEvent(esc); });
    expect(esc.defaultPrevented).toBe(true);
    expect(result.current.unavailable).toBe(false);
  });

  it("재질 입력의 첫 Esc는 확대만 닫고 한글 조합 중에는 편집기와 확대를 모두 유지한다", () => {
    const ui = render(<div role="dialog" aria-modal="true">
      <input type="range" aria-label="불투명도" />
      <input type="checkbox" aria-label="양면 표시" />
      <input aria-label="재질 이름" />
    </div>);
    const dialog = ui.getByRole("dialog"), onDismiss = vi.fn();
    const { result, toggle } = sample(false, dialog);
    const release = activateStudioModalSheet({ document, dialog, root: document.body, onDismiss });
    try {
      for (const field of ["slider", "checkbox", "textbox"]) {
        toggle();
        const input = ui.getByRole(field);
        input.focus();
        if (field === "textbox") {
          expect(fireEvent.keyDown(input, { key: "Escape", isComposing: true })).toBe(true);
          expect(result.current.active).toBe(true);
        }
        fireEvent.keyDown(input, { key: "Escape" });
        expect(result.current.active).toBe(false);
        expect(onDismiss).not.toHaveBeenCalled();
      }
      fireEvent.keyDown(ui.getByRole("textbox"), { key: "Escape" });
      expect(onDismiss).toHaveBeenCalledTimes(1);
    } finally {
      release();
    }
  });

  it("하위 대화상자와 자체 Esc 처리가 있는 도구는 확대를 유지한 채 먼저 닫을 수 있다", () => {
    const nested = vi.fn(), onDismiss = vi.fn();
    const ui = render(<div role="dialog" aria-modal="true" aria-label="3D 편집기">
      <div role="dialog" aria-modal="true"><button onKeyDown={nested}>면 편집</button></div>
      <div role="alertdialog" aria-modal="true"><button onKeyDown={nested}>확인</button></div>
      <div data-studio-escape-scope="true"><button onKeyDown={nested}>연출 도구</button></div>
    </div>);
    const dialog = ui.getByRole("dialog", { name: "3D 편집기" });
    const { result, toggle } = sample(true, dialog);
    const release = activateStudioModalSheet({ document, dialog, root: document.body, onDismiss });
    try {
      toggle();
      for (const button of ui.getAllByRole("button")) fireEvent.keyDown(button, { key: "Escape" });
      expect(nested).toHaveBeenCalledTimes(3);
      expect(result.current.active).toBe(true);
      expect(onDismiss).not.toHaveBeenCalled();
    } finally {
      release();
    }
  });

  it("화면에 들어온 대상은 첫 재시도에 확대하고 궤도 반올림만으로는 닫지 않는다", () => {
    const { root, camera, result, toggle } = sample();
    root.position.x += 50;
    toggle();
    expect(result.current.unavailable).toBe(true);
    root.position.x -= 50;
    toggle();
    camera.position.x += 1e-15;
    camera.updateMatrixWorld();
    expect(result.current.render?.(camera)).toBeTruthy();
    expect(result.current.active).toBe(true);
    camera.rotation.y += 0.0001;
    camera.updateMatrixWorld();
    act(() => { expect(result.current.render?.(camera)).toBeNull(); });
    expect(result.current.active).toBe(false);
  });

  it("화면 비율이 변하면 다시 투영하고 카메라가 이동한 뒤에는 낡은 렌즈를 쓰지 않는다", () => {
    const { camera, result, toggle } = sample();
    toggle();
    const first = result.current.render?.(camera);
    camera.aspect = 0.85;
    camera.updateProjectionMatrix();
    expect(result.current.render?.(camera)).not.toBe(first);
    camera.position.x += 1;
    camera.updateMatrixWorld();
    act(() => { expect(result.current.render?.(camera)).toBeNull(); });
    expect(result.current.active).toBe(false);
  });
});
