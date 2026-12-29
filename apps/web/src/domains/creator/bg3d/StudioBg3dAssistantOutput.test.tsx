// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { activateStudioModalSheet } from "../workspace/useStudioModalSheet";
import { paintStudioBg3dLtPreview } from "./studio-bg3d-lt-style-preview-canvas";
import type { StudioBg3dOutputPreviewPorts, StudioBg3dOutputPreviewSnapshot } from "./studio-bg3d-output-preview";
import { StudioBg3dOutputStyleCards } from "./StudioBg3dOutputStyleCards";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { studioBg3dAssistantLineSettings } from "./studio-bg3d-scene-assistant";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="mock-scene-viewport" />,
}));

vi.mock("./studio-bg3d-lt-style-preview-canvas", () => ({ paintStudioBg3dLtPreview: vi.fn() }));
afterEach(() => { cleanup(); vi.mocked(paintStudioBg3dLtPreview).mockReset(); });

function comparisons(phase: StudioBg3dOutputPreviewSnapshot["phase"]) {
  const snapshot: StudioBg3dOutputPreviewSnapshot = {
    phase, error: null, styleRequest: phase !== "idle",
    result: phase === "ready" ? {
      width: 256, height: 144, isCurrent: () => true, passes: new Map(),
      stylePlates: { color: [], line: [], tone: [], reference: [] },
    } : null,
  };
  return { snapshot, unavailable: null, request: vi.fn(), requestStyles: vi.fn(), cancel: vi.fn(), clear: vi.fn() };
}

describe("현재 구도의 작화 카드", () => {
  const cards = (preview: StudioBg3dOutputPreviewPorts, busy = false) => <StudioBg3dOutputStyleCards
    preview={preview} busy={busy} outputStyle="color" onOutputStyle={vi.fn()} hasScene />;

  it("네 예시부터 보여 주고 비교를 눌러도 원고와 작화 선택을 바꾸지 않는다", () => {
    const preview = comparisons("idle");
    const host = createHost({ primitives: [{ id: "room" }], outputPreview: preview, updateLtStyle: vi.fn() });
    const view = render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "4. 작화 적용" }));
    const button = screen.getByRole("button", { name: "현재 구도 비교" });
    fireEvent.focus(button);
    expect(preview.requestStyles).not.toHaveBeenCalled();
    expect(view.container.querySelectorAll(".scene-assistant__output-preview svg")).toHaveLength(4);
    expect(view.container.querySelector("canvas")).toBeNull();
    fireEvent.click(button);
    expect(preview.requestStyles).toHaveBeenCalledOnce();
    expect(preview.request).not.toHaveBeenCalled();
    expect(host.handleInsert).not.toHaveBeenCalled();
    expect(host.updateLtStyle).not.toHaveBeenCalled();
    expect(host.setLineArtPreview).not.toHaveBeenCalled();
  });

  it("촬영 중에는 취소만 허용하고 작업을 떠날 때 해당 미리보기만 비운다", () => {
    const preview = comparisons("pending");
    const view = render(cards(preview, true));
    const cancel = screen.getByRole("button", { name: "비교 취소" });
    expect(view.container.querySelectorAll("[data-bg3d-output-preview-interactive]")).toHaveLength(1);
    expect(cancel.hasAttribute("data-bg3d-output-preview-interactive")).toBe(true);
    expect(screen.getByRole("button", { name: /컬러 배경/u }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(cancel);
    expect(preview.cancel).toHaveBeenCalledOnce();
    view.unmount();
    expect(preview.clear).toHaveBeenCalledOnce();

    const outputs = { ...preview, snapshot: { ...preview.snapshot, styleRequest: false } };
    const other = render(cards(outputs));
    expect(other.container.querySelector("[data-bg3d-output-preview-interactive]")).toBeNull();
    expect(screen.getByRole("button", { name: "현재 구도 비교" }).hasAttribute("disabled")).toBe(true);
    other.unmount();
    expect(preview.clear).toHaveBeenCalledOnce();
  });

  it("같은 크기의 네 구도를 한꺼번에 그리고 구도가 바뀌면 이전 그림을 지운다", () => {
    const preview = comparisons("ready");
    const view = render(cards(preview));
    const canvases = view.container.querySelectorAll("canvas");
    expect(canvases).toHaveLength(4);
    expect(vi.mocked(paintStudioBg3dLtPreview).mock.calls.map(([canvas, image]) => [canvas, image.width, image.height]))
      .toEqual(Array.from(canvases, canvas => [canvas, 256, 144]));
    fireEvent.click(screen.getByRole("button", { name: "예시로 돌아가기" }));
    expect(preview.clear).toHaveBeenCalledOnce();
    const stale = comparisons("stale");
    view.rerender(cards(stale));
    expect(view.container.querySelectorAll(".scene-assistant__output-preview svg")).toHaveLength(4);
    expect(Array.from(canvases).every(canvas => canvas.width === 1 && canvas.height === 1)).toBe(true);
    expect(view.container.querySelector("canvas")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 비교" }));
    expect(stale.requestStyles).toHaveBeenCalledOnce();
  });

  it("재생 중 찍은 장면과 빈 선화 축소본을 구별하고 사용자의 작화 선택은 허용한다", () => {
    const ready = comparisons("ready"), result = ready.snapshot.result;
    if (!result) throw new Error("완료된 촬영본이 없습니다.");
    render(cards({ ...ready, snapshot: { ...ready.snapshot, result: { ...result, capturedDuringPlayback: true } } }));
    expect(screen.getByRole("status").textContent).toMatch(/재생 중 촬영한 한 장면/u);
    const line = screen.getByRole("button", { name: /선화 가이드/u });
    expect(line.textContent).toMatch(/보이는 선이 없어요/u);
    expect(line.hasAttribute("disabled")).toBe(false);
  });

  it("그리기 실패와 화면 유실 시 네 장 모두 예시로 바꾸고 다시 시도할 수 있다", () => {
    const preview = comparisons("ready");
    vi.mocked(paintStudioBg3dLtPreview).mockImplementationOnce(() => { throw new Error("2D"); });
    const view = render(cards(preview));
    expect(view.container.querySelectorAll(".scene-assistant__output-preview svg")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "다시 비교" }));
    expect(preview.requestStyles).toHaveBeenCalledOnce();
    view.rerender(cards(comparisons("pending")));
    view.rerender(cards(comparisons("ready")));
    const canvas = view.container.querySelector("canvas");
    if (!canvas) throw new Error("다시 비교했지만 그림이 없습니다.");
    fireEvent(canvas, new Event("contextlost"));
    expect(view.container.querySelectorAll(".scene-assistant__output-preview svg")).toHaveLength(4);
  });

  it("첫 Escape는 구도 비교만 닫고 두 번째 Escape로 편집기를 닫는다", () => {
    const pending = comparisons("pending"), ready = comparisons("ready"), dismiss = vi.fn();
    const sheet = (preview: StudioBg3dOutputPreviewPorts) => <div role="dialog" aria-modal="true">{cards(preview)}</div>;
    const view = render(sheet(pending));
    const release = activateStudioModalSheet({ dialog: screen.getByRole("dialog"), document, root: document.body, onDismiss: dismiss });
    try {
      fireEvent.keyDown(screen.getByRole("button", { name: "비교 취소" }), { key: "Escape" });
      expect(pending.cancel).toHaveBeenCalledOnce();
      view.rerender(sheet(ready));
      fireEvent.keyDown(screen.getByRole("button", { name: /컬러 배경/u }), { key: "Escape" });
      expect(ready.clear).toHaveBeenCalledOnce();
      expect(dismiss).not.toHaveBeenCalled();
      view.rerender(sheet(comparisons("idle")));
      fireEvent.keyDown(screen.getByRole("button", { name: "현재 구도 비교" }), { key: "Escape" });
      expect(dismiss).toHaveBeenCalledOnce();
    } finally {
      release();
    }
  });

  it("지원하지 않는 렌더러에서는 예시와 작화 선택이 남는다", () => {
    const preview = { ...comparisons("idle"), unavailable: "engine" as const };
    render(cards(preview));
    expect(screen.getByRole("status").textContent).toMatch(/WebGL/u);
    fireEvent.click(screen.getByRole("button", { name: "현재 구도 비교" }));
    expect(preview.requestStyles).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /선화 가이드/u }).hasAttribute("disabled")).toBe(false);
  });
});

describe("장면 도우미의 작화 적용", () => {
  it.each(["insert", "update"] as const)("%s에서 선화 카드를 고르면 기본 억제 강도가 생략돼도 선택 표시를 유지한다", operation => {
    const host = createHost({ operation, primitives: [{ id: "room" }], insertWithOutputLine: vi.fn() });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "4. 작화 적용" }));
    fireEvent.click(screen.getByRole("button", { name: /선화 가이드/u }));
    expect(host.ltLineSettings?.interiorSuppressionEnabled).toBe(true);
    expect(host.ltLineSettings?.interiorSuppressionStrength).toBeUndefined();
    expect(screen.getByRole("button", { name: /선화 가이드/u, pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: operation === "insert" ? "현재 컷에 적용" : "현재 컷에 다시 적용" }));
    expect(host.handleInsert).toHaveBeenCalledOnce();
    expect(host.insertWithOutputLine).not.toHaveBeenCalled();
  });

  it.each([
    { name: "옅은 컬러", patch: { tone: { opacity: 0.25 } } },
    { name: "재질선만 쓰는 선화", patch: { tone: { mode: "none" } } },
    { name: "굵은 재질선", patch: { line: { widthPx: 3 } } },
  ] as const)("새 컷에서 직접 설정한 $name 대신 다른 작화를 적용하지 않는다", ({ patch }) => {
    const host = createHost({ primitives: [{ id: "room" }], insertWithOutputLine: vi.fn() });
    host.updateLtStyle(patch);
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "4. 작화 적용" }));
    expect(screen.getByText("사용자 설정 유지")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "현재 컷에 적용" }));
    expect(host.handleInsert).toHaveBeenCalledOnce();
    expect(host.insertWithOutputLine).not.toHaveBeenCalled();
    expect(host.updateLtStyle).toHaveBeenCalledOnce();
  });

  it.each([
    ["선화 가이드", true, "none", "color", 0],
    ["톤 배경", true, "cel", "grayscale", 0.92],
    ["참고 이미지", false, "flat", "color", 0.55],
    ["컬러 배경", false, "flat", "color", 1],
  ] as const)("미리보기를 끄고 다시 연 %s의 선과 톤을 그대로 적용한다", (label, enabled, mode, type, opacity) => {
    const host = createHost({
      operation: "update", primitives: [{ id: "room-mesh" }], lineArtPreview: false,
      ltLineSettings: enabled ? studioBg3dAssistantLineSettings(mode === "none" ? "line" : "tone") : { enabled },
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

  it.each([
    { name: "옅은 컬러", line: { enabled: false }, tone: { mode: "flat", type: "color", opacity: 0.25 } },
    { name: "재질선", line: { enabled: true, depthEnabled: false, textureLineEnabled: true }, tone: { mode: "none" } },
    { name: "내부선", line: { ...studioBg3dAssistantLineSettings("line"), interiorSuppressionStrength: 0.15 }, tone: { mode: "none" } },
    { name: "깊이선", line: { ...studioBg3dAssistantLineSettings("tone"), depthOutlineOnly: false },
      tone: { mode: "cel", type: "grayscale", opacity: 0.92 } },
  ])("저장한 $name 설정이 카드와 다르면 그대로 두고 선택 표시를 지운다", ({ line, tone }) => {
    const host = createHost({
      operation: "update", primitives: [{ id: "room-mesh" }],
      ltLineSettings: line, ltToneSettings: tone, updateLtStyle: vi.fn(), insertWithOutputLine: vi.fn(),
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "4. 작화 적용" }));
    expect(screen.getByText("사용자 설정 유지")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /컬러 배경|선화 가이드|톤 배경|참고 이미지/u, pressed: false })).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "현재 컷에 다시 적용" }));
    expect(host.handleInsert).toHaveBeenCalledOnce();
    expect(host.insertWithOutputLine).not.toHaveBeenCalled();
    expect(host.updateLtStyle).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /컬러 배경/u, pressed: false }));
    expect(host.updateLtStyle).toHaveBeenCalledWith({
      line: studioBg3dAssistantLineSettings("color"), tone: { mode: "flat", type: "color", opacity: 1 },
    });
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
      ...host, ltLineSettings: studioBg3dAssistantLineSettings("line"),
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
