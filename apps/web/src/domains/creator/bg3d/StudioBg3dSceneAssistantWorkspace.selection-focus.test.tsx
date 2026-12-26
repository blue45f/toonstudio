// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { createHost, geometryPort } from "./studio-bg3d-assistant-test-host";

vi.mock("./StudioBg3dEditorViewport", () => ({ StudioBg3dEditorViewport: () => <div /> }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function assistant(screenSize: "세로" | "가로" | "데스크톱" = "세로") {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: screenSize !== "데스크톱" && (query === "(max-width: 1023px)"
      || (screenSize === "가로" && query.includes("(orientation: landscape)"))),
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  const queue = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { queue.set(++serial, fn); return serial; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => queue.delete(id));
  function paint() {
    act(() => {
      for (const [id, fn] of [...queue]) if (queue.delete(id)) fn(performance.now());
    });
  }
  const selectedIdsRef = { current: new Set(["desk", "wheel"]) };
  const focusSelectedEntity = vi.fn(() => screen.getByTestId("studio-bg3d-scene-assistant").dataset.sheetState);
  const host = createHost({
    primitives: [{ id: "desk", name: "책상" }, { id: "wheel", name: "탁상형 도예 물레" }],
    selectedIds: selectedIdsRef.current, selectedIdsRef, focusSelectedEntity,
  });
  const view = (h = host) => <StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />;
  const { rerender, unmount } = render(view());
  const root = screen.getByTestId("studio-bg3d-scene-assistant");
  const panel = root.querySelector<HTMLElement>(".scene-assistant__panel-scroll");
  const outer = panel?.closest<HTMLElement>(".scene-assistant__panel");
  if (!panel || !outer) throw new Error("장면 도우미의 도구 패널을 찾지 못했습니다.");
  if (screenSize === "가로") {
    panel.style.overflowY = "visible";
    outer.style.overflowY = "auto";
  }
  const trigger = screen.getByRole("button", { name: "선택 항목 보기" });
  const expand = () => screen.getByRole("button", { name: "도구 패널 펼치기" });
  return { root, panel, outer, trigger, expand, paint, focusSelectedEntity, host, selectedIdsRef, view, rerender, unmount };
}

it("전체 보기는 선택과 각도를 보존하고 좁은 패널을 줄인다. 잠근 구도에는 적용하지 않는다", () => {
  const { host, view, rerender, paint, panel, root, expand, focusSelectedEntity } = assistant();
  const port = geometryPort("desk", "wheel");
  port.primitiveObjectsRef.current.get("wheel")?.position.set(4, 0, 0);
  const scene = { ...host, ...port, selectSceneEntity: vi.fn(), selectedIds: new Set(["desk"]) };
  rerender(view(scene));
  fireEvent.click(expand());
  expect(root.dataset.sheetState).toBe("full");
  const all = () => screen.getByRole<HTMLButtonElement>("button", { name: "장면 전체 보기" });
  expect(panel.contains(all())).toBe(true);
  fireEvent.click(all());
  paint();
  expect(root.dataset.sheetState).toBe("half");
  expect(port.updateCameraLens).toHaveBeenCalledOnce();
  expect(focusSelectedEntity).not.toHaveBeenCalled();
  expect(host.setSelectedIds).not.toHaveBeenCalled();
  rerender(view({ ...scene, cameraFrameLocked: true }));
  expect(all().disabled).toBe(true);
  rerender(view({ ...scene, effectivelyVisibleLayerIds: new Set(["desk"]) }));
  expect(screen.queryByRole("button", { name: "장면 전체 보기" })).toBeNull();
});

it.each(["절반", "전체", "가로"])("%s 패널에서 선택 항목을 크게 본 뒤 원래 도구와 스크롤로 돌아간다", mode => {
  const { root, panel, outer, trigger, expand, paint, focusSelectedEntity, host } = assistant(mode === "가로" ? "가로" : "세로");
  if (mode === "전체") fireEvent.click(expand());
  const scroll = mode === "가로" ? outer : panel;
  scroll.scrollTop = 328;
  trigger.focus();
  fireEvent.click(trigger, { detail: 0 });
  expect(root.dataset.sheetState).toBe("peek");
  expect(expand().textContent).toBe("도구 패널 펼치기");
  expect(document.activeElement).toBe(expand());
  expect(focusSelectedEntity).not.toHaveBeenCalled();
  // 새 트랙 크기로 그린 다음 카메라를 한 번만 맞춘다.
  paint();
  expect(focusSelectedEntity).not.toHaveBeenCalled();
  paint();
  expect(focusSelectedEntity).toHaveReturnedWith("peek");
  scroll.scrollTop = 0;
  fireEvent.click(expand());
  expect(root.dataset.sheetState).toBe(mode === "전체" ? "full" : "half");
  expect(document.activeElement).toBe(trigger);
  expect(scroll.scrollTop).toBe(328);
  expect(host.setSelectedIds).not.toHaveBeenCalled();
  // 이후 수동으로 패널을 접고 열 때는 화면 맞춤이나 이전 크기 복귀를 반복하지 않는다.
  if (mode === "절반") fireEvent.click(expand());
  fireEvent.click(screen.getByRole("button", { name: "도구 패널 접기" }));
  expect(root.dataset.sheetState).toBe("peek");
  fireEvent.click(expand());
  expect(root.dataset.sheetState).toBe("half");
  paint();
  paint();
  expect(focusSelectedEntity).toHaveBeenCalledOnce();
});

it.each(["선택 변경", "도구 복귀", "다음 단계", "확대", "직접 회전", "작업 중", "창 닫기"])("화면 맞춤 전에 %s 시 늦게 카메라를 옮기지 않는다", change => {
  const { trigger, expand, paint, focusSelectedEntity, host, selectedIdsRef, rerender, view, unmount } = assistant();
  fireEvent.click(trigger);
  paint();
  if (change === "선택 변경") selectedIdsRef.current = new Set(["wheel"]);
  if (change === "확대") fireEvent.wheel(window);
  if (change === "직접 회전") fireEvent.pointerDown(window);
  if (change === "도구 복귀") fireEvent.click(expand());
  if (change === "다음 단계") fireEvent.click(screen.getByRole("button", { name: "다음: 구도 잡기" }));
  if (change === "작업 중") rerender(view({ ...host, isCapturing: true }));
  if (change === "창 닫기") unmount();
  paint();
  expect(focusSelectedEntity).not.toHaveBeenCalled();
});

it("화면 맞춤이 실패해도 접힌 화면에 원인을 알리고 사라진 단추로 초점을 옮기지 않는다", () => {
  const { root, trigger, expand, paint, host, rerender, view } = assistant();
  fireEvent.click(trigger);
  paint();
  paint();
  const error = "선택한 객체의 실제 경계를 아직 준비하지 못했어요.";
  rerender(view({ ...host, error, focusSelectionDisabledReason: error }));
  expect(root.querySelector('[data-placement-feedback][aria-live="assertive"]')?.textContent).toBe(error);
  expect(trigger.isConnected).toBe(false);
  const handle = expand();
  fireEvent.click(handle);
  expect(document.activeElement).toBe(handle);
});

it("데스크톱은 도구와 초점을 유지하고 현재 뷰포트에서 바로 맞춘다", () => {
  const { root, trigger, focusSelectedEntity } = assistant("데스크톱");
  trigger.focus();
  fireEvent.click(trigger);
  expect(root.dataset.sheetState).toBe("half");
  expect(document.activeElement).toBe(trigger);
  expect(focusSelectedEntity).toHaveBeenCalledOnce();
  expect(focusSelectedEntity).toHaveReturnedWith("half");
});
