// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createHost } from "./studio-bg3d-assistant-test-host";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="mock-scene-viewport" />,
}));

afterEach(() => cleanup());

describe("장면 도우미의 작화 적용", () => {
  it.each([
    ["선화 가이드", true, "none", "color", 0],
    ["톤 배경", true, "cel", "grayscale", 0.92],
    ["참고 이미지", false, "flat", "color", 0.55],
    ["컬러 배경", false, "flat", "color", 1],
  ] as const)("미리보기를 끄고 다시 연 %s의 선과 톤을 그대로 적용한다", (label, enabled, mode, type, opacity) => {
    const host = createHost({
      operation: "update", primitives: [{ id: "room-mesh" }], lineArtPreview: false,
      ltLineSettings: { enabled, textureLineEnabled: true, depthEnabled: false },
      ltToneSettings: { mode, type, opacity },
      updateLtStyle: vi.fn(), insertWithOutputLine: vi.fn(),
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "4. 작화 적용" }));
    expect(screen.getByRole("button", { name: new RegExp(label, "u"), pressed: true })).toBeTruthy();
    expect(screen.getByText("선택한 스타일 · " + label)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "현재 컷에 다시 적용" }));
    expect(host.handleInsert).toHaveBeenCalledOnce();
    expect(host.insertWithOutputLine).not.toHaveBeenCalled();
    expect(host.updateLtStyle).not.toHaveBeenCalled();
  });

  it("선·톤을 되돌리거나 다시 적용하면 미리보기 상태와 상관없이 현재 작화 카드를 보여 준다", () => {
    const host = createHost({
      primitives: [{ id: "room-mesh" }],
      ltLineSettings: { enabled: true, depthEnabled: false, textureLineEnabled: true },
      ltToneSettings: { mode: "flat", type: "color", opacity: 1 },
      lineArtPreview: true,
    });
    const open = vi.fn();
    const { rerender } = render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={open} />);
    fireEvent.click(screen.getByRole("button", { name: "4. 작화 적용" }));
    const lineHost = {
      ...host, ltLineSettings: { enabled: true, depthEnabled: true, textureLineEnabled: false },
      ltToneSettings: { mode: "none", opacity: 0 },
    };
    for (const current of [host, lineHost, host, lineHost]) {
      rerender(<StudioBg3dSceneAssistantWorkspace h={current} onOpenProfessional={open} />);
      expect(screen.getByRole("button", {
        name: current === host ? /컬러 배경/u : /선화 가이드/u, pressed: true,
      })).toBeTruthy();
    }
    expect(host.updateLtStyle).not.toHaveBeenCalled();
  });

  it("투명 배경을 켜고 컬러 배경을 적용하면 기본 재질선을 끈다", () => {
    const updateBackgroundTransparency = vi.fn();
    const updateLtStyle = vi.fn();
    const insertWithOutputLine = vi.fn();
    const host = createHost({
      primitives: [{ id: "room-mesh" }],
      transparentInsert: false,
      ltLineSettings: { enabled: true, depthEnabled: false, textureLineEnabled: true },
      updateBackgroundTransparency,
      updateLtStyle,
      insertWithOutputLine,
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "4. 작화 적용" }));
    const transparentToggle = screen.getByRole("checkbox", { name: /투명 배경으로 삽입/u });
    expect((transparentToggle as HTMLInputElement).checked).toBe(false);
    fireEvent.click(transparentToggle);
    expect(updateBackgroundTransparency).toHaveBeenCalledWith(true);

    // 기본 선택된 "컬러 배경" 그대로 적용해도 기본 선화·재질선 뭉개짐을 끈 설정으로 삽입한다.
    fireEvent.click(screen.getByRole("button", { name: "현재 컷에 적용" }));
    expect(insertWithOutputLine).toHaveBeenCalledWith({
      enabled: false,
      textureLineEnabled: false,
    });
    expect(host.handleInsert).not.toHaveBeenCalled();

    // 스타일 카드를 명시 선택하면 선화 설정도 즉시 동기화한다.
    fireEvent.click(screen.getByRole("button", { name: /선화 가이드/u }));
    expect(updateLtStyle).toHaveBeenCalledOnce();
    expect(updateLtStyle).toHaveBeenCalledWith({
      line: expect.objectContaining({
        enabled: true,
        depthEnabled: true,
        depthOutlineOnly: true,
        textureLineEnabled: false,
      }),
      tone: { mode: "none", opacity: 0 },
    });
  });
});
