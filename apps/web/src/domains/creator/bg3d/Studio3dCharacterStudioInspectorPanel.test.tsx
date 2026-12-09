// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Studio3dCharacterStudioInspectorPanel } from "./Studio3dCharacterStudioInspectorPanel";
import type { StudioBg3dInsertScenePrimitives } from "./studio-bg3d-workbench-insertion";

beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("장면 연결 캐릭터 인스펙터", () => {
  it("설정은 초안으로 유지하고 확정 버튼을 눌러야 장면에 넣는다", () => {
    const insert = vi.fn<StudioBg3dInsertScenePrimitives>(() => true);
    render(<Studio3dCharacterStudioInspectorPanel onInsertScenePrimitives={insert} />);
    fireEvent.change(screen.getByLabelText("어깨 너비"), { target: { value: "75" } });
    expect(insert).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("character-composition-insert"));
    expect(insert).toHaveBeenCalledOnce();
    const call = insert.mock.calls[0];
    expect(call?.[0].length).toBeGreaterThan(30);
    expect(screen.getByRole("status").textContent).toContain("장면에 배치했습니다");
  });

  it("장면 거절을 성공으로 보고하지 않고 변경한 설정을 유지한다", () => {
    const insert = vi.fn<StudioBg3dInsertScenePrimitives>(() => false);
    render(<Studio3dCharacterStudioInspectorPanel onInsertScenePrimitives={insert} />);
    fireEvent.change(screen.getByLabelText("어깨 너비"), { target: { value: "65" } });
    fireEvent.click(screen.getByTestId("character-composition-insert"));
    expect(screen.getByRole("status").textContent).toContain("장면이 변경되지 않았습니다");
    expect(screen.getByLabelText("어깨 너비")).toHaveProperty("value", "65");
  });

  it("해당 파츠가 없는 헤어·의상 색상은 잠그고 다시 선택하면 설정을 보존한다", () => {
    render(<Studio3dCharacterStudioInspectorPanel />);
    fireEvent.click(screen.getByRole("button", { name: "스타일" }));
    const backHair = screen.getByLabelText("뒷머리 색상");
    const outfit = screen.getByLabelText("세트 의상 색상");
    expect(backHair).toHaveProperty("disabled", true);
    expect(outfit).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("헤어 모양"), { target: { value: "long-flowing" } });
    expect(backHair).toHaveProperty("disabled", false);
    fireEvent.change(backHair, { target: { value: "#aa3366" } });
    fireEvent.change(screen.getByLabelText("헤어 모양"), { target: { value: "hooded-cloak" } });
    expect(backHair).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("헤어 모양"), { target: { value: "high-ponytail" } });
    expect(backHair).toHaveProperty("disabled", false);
    expect(backHair).toHaveProperty("value", "#aa3366");
    for (const [choice, disabled] of [["noir-longcoat", false], ["knight-pauldrons", false], ["street-hoodie", true], ["school-blazer", true]] as const) {
      fireEvent.change(screen.getByLabelText("의상 모양"), { target: { value: choice } });
      expect(outfit).toHaveProperty("disabled", disabled);
    }
  });

  it("눈썹 색상은 실제 눈썹 노드를 바꾸고 도형·배경을 스토어로 표시하지 않는다", () => {
    const insert = vi.fn<StudioBg3dInsertScenePrimitives>(() => true);
    render(<Studio3dCharacterStudioInspectorPanel onInsertScenePrimitives={insert} />);
    expect(screen.getByRole("button", { name: "도형·배경" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "3D 소재 스토어" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "스타일" }));
    expect(screen.queryByLabelText("옆머리 색상")).toBeNull();
    fireEvent.change(screen.getByLabelText("눈썹 색상"), { target: { value: "#bb4422" } });
    fireEvent.click(screen.getByTestId("character-composition-insert"));
    const parts = insert.mock.calls[0]?.[0] ?? [];
    expect(parts.find((part) => part.name === "왼눈썹")?.color).toBe("#bb4422");
    expect(parts.find((part) => part.name === "오른눈썹")?.color).toBe("#bb4422");
  });

  it("카메라를 연결 포트에 전달하고 거절 결과를 표시한다", () => {
    const applyCamera = vi.fn(() => false);
    const view = render(<Studio3dCharacterStudioInspectorPanel onApplySceneCamera={applyCamera} />);
    fireEvent.click(screen.getByTestId("td-camera-23-presets-tab"));
    fireEvent.change(screen.getByLabelText("렌즈"), { target: { value: "WideAngle" } });
    fireEvent.click(screen.getByRole("button", { name: /장면 카메라에 적용/ }));
    expect(applyCamera).toHaveBeenCalledWith(expect.objectContaining({ projection: "perspective" }), "캐릭터 카메라 구도");
    expect(screen.getByRole("status").textContent).toContain("카메라를 변경하지 못했습니다");
    view.rerender(<Studio3dCharacterStudioInspectorPanel disabled onApplySceneCamera={applyCamera} />);
    fireEvent.click(screen.getByRole("button", { name: /장면 카메라에 적용/ }));
    expect(applyCamera).toHaveBeenCalledOnce();
  });

  it("연결이 없거나 편집이 잠기면 배치 명령을 실행하지 않는다", () => {
    const insert = vi.fn<StudioBg3dInsertScenePrimitives>(() => true);
    const view = render(<Studio3dCharacterStudioInspectorPanel />);
    expect(screen.getByTestId("character-composition-insert")).toHaveProperty("disabled", true);
    view.rerender(<Studio3dCharacterStudioInspectorPanel disabled onInsertScenePrimitives={insert} />);
    fireEvent.click(screen.getByTestId("character-composition-insert"));
    expect(insert).not.toHaveBeenCalled();
  });

  it("북마크를 문서·사용자별로 복원하며 scope 변경 때 다른 사용자의 초안을 비운다", () => {
    const view = render(<Studio3dCharacterStudioInspectorPanel bookmarkScope="account-a/work-a" />);
    fireEvent.change(screen.getByLabelText("어깨 너비"), { target: { value: "70" } });
    fireEvent.change(screen.getByLabelText("북마크 이름"), { target: { value: "주인공" } });
    fireEvent.click(screen.getByRole("button", { name: "북마크 저장" }));
    expect(window.localStorage.length).toBe(1);
    view.rerender(<Studio3dCharacterStudioInspectorPanel bookmarkScope="account-b/work-a" />);
    expect(screen.queryByText("주인공")).toBeNull();
    expect(screen.getByLabelText("어깨 너비")).toHaveProperty("value", "0");
    view.rerender(<Studio3dCharacterStudioInspectorPanel bookmarkScope="account-a/work-a" />);
    fireEvent.click(screen.getByRole("button", { name: "불러오기" }));
    expect(screen.getByLabelText("어깨 너비")).toHaveProperty("value", "70");
  });

  it("손상된 저장값을 덮어쓰지 않는다", () => {
    const key = "toonstudio.character-composition-presets:account-a";
    window.localStorage.setItem(key, "broken-json");
    render(<Studio3dCharacterStudioInspectorPanel bookmarkScope="account-a" />);
    fireEvent.change(screen.getByLabelText("북마크 이름"), { target: { value: "새 설정" } });
    expect(screen.getByRole("button", { name: "북마크 저장" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("alert").textContent).toContain("덮어쓰기를 막기 위해");
    expect(window.localStorage.getItem(key)).toBe("broken-json");
  });

  it("저장 문서 scope가 없으면 설정을 디스크에 남기지 않는다", () => {
    render(<Studio3dCharacterStudioInspectorPanel />);
    fireEvent.change(screen.getByLabelText("북마크 이름"), { target: { value: "임시 설정" } });
    fireEvent.click(screen.getByRole("button", { name: "북마크 저장" }));
    expect(window.localStorage.length).toBe(0);
    expect(screen.getByRole("status").textContent).toContain("현재 패널");
  });
});
