// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  installStudioCommandExecutionBindings,
  resetStudioCommandExecutionBindingsForTests,
} from "../hardware/command-execution-registry";
import { StudioHoldShortcutRibbon } from "./StudioHoldShortcutRibbon";
import { StudioMobileThumbArcBar } from "./StudioMobileThumbArcBar";
import { StudioUniversalDropZone } from "./StudioUniversalDropZone";

const HANGUL_RE = /[가-힣]/u;

function createDragEvent(type: string, files: readonly File[], types: readonly string[] = ["Files"]): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      files,
      types,
      items: files.map((file) => ({ kind: "file", type: file.type })),
      dropEffect: "none",
    },
  });
  return event;
}

describe("StudioMobileThumbArcBar", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
    resetStudioCommandExecutionBindingsForTests();
  });

  afterEach(() => {
    cleanup();
    resetStudioCommandExecutionBindingsForTests();
    document.body.innerHTML = "";
  });

  it("연결된 명령이 없으면 비활성 버튼 없이 숨긴다", () => {
    const { container } = render(<StudioMobileThumbArcBar />);
    expect(container.querySelector("[data-studio-mobile-thumb-arc]")).toBeNull();
  });

  it("연결된 도구만 44px 엄지 아크에 표시하고 실행하며 Escape로 접는다", () => {
    const pen = vi.fn();
    const eraser = vi.fn();
    const bubble = vi.fn();
    const undo = vi.fn();
    installStudioCommandExecutionBindings([
      { commandId: "tool.pen", label: "펜", execute: pen, disabled: false },
      { commandId: "tool.eraser", label: "지우개", execute: eraser, disabled: false },
      { commandId: "insert.balloon", label: "말풍선", execute: bubble, disabled: false },
      { commandId: "edit.undo", label: "되돌리기", execute: undo, disabled: true },
    ]);

    render(<StudioMobileThumbArcBar />);
    const nav = document.querySelector("[data-studio-mobile-thumb-arc='true']");
    expect(nav?.className).toContain("lg:hidden");
    expect(nav?.className).toContain("right-");

    const trigger = screen.getByRole("button", { name: "빠른 도구 열기" });
    expect(trigger.textContent).toBe("도구");
    expect(trigger.className).toContain("min-h-11");
    expect(trigger.className).toContain("min-w-11");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    // 비활성(undo)은 disabled로 노출하지 않고 숨긴다.
    expect(screen.queryByRole("button", { name: "되돌리기" })).toBeNull();
    const bubbleBtn = screen.getByRole("button", { name: "말풍선" });
    expect(bubbleBtn.className).toContain("min-h-11");
    expect(bubbleBtn.className).toContain("min-w-11");
    fireEvent.click(bubbleBtn);
    expect(bubble).toHaveBeenCalledTimes(1);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });

  it("영문 모드에서 한글이 섞이지 않고 마켓 복귀 배지가 있으면 위로 비킨다", () => {
    useI18n.setState({ lang: "en" });
    const marker = document.createElement("aside");
    marker.setAttribute("data-studio-market-return", "true");
    document.body.appendChild(marker);
    installStudioCommandExecutionBindings([
      { commandId: "tool.pen", label: "Pen", execute: vi.fn(), disabled: false },
    ]);

    render(<StudioMobileThumbArcBar />);
    const nav = document.querySelector("[data-studio-mobile-thumb-arc='true']");
    expect(nav?.className).toContain("4.25rem");
    fireEvent.click(screen.getByRole("button", { name: "Open quick tools" }));
    expect(HANGUL_RE.test(nav?.textContent ?? "")).toBe(false);
    expect(screen.getByRole("button", { name: "Pen" })).toBeTruthy();
  });
});

describe("StudioHoldShortcutRibbon", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
    resetStudioCommandExecutionBindingsForTests();
  });

  afterEach(() => {
    cleanup();
    resetStudioCommandExecutionBindingsForTests();
    document.body.innerHTML = "";
  });

  it("Alt를 누르는 동안 5종 그림 리본을 띄우고 떼거나 blur되면 닫는다", () => {
    const pen = vi.fn();
    const eraser = vi.fn();
    const bubble = vi.fn();
    const undo = vi.fn();
    const exportCmd = vi.fn();
    installStudioCommandExecutionBindings([
      { commandId: "tool.pen", label: "펜", execute: pen, disabled: false },
      { commandId: "tool.eraser", label: "지우개", execute: eraser, disabled: false },
      { commandId: "insert.balloon", label: "말풍선", execute: bubble, disabled: false },
      { commandId: "edit.undo", label: "실행취소", execute: undo, disabled: false },
      { commandId: "file.export", label: "내보내기", execute: exportCmd, disabled: false },
    ]);

    render(<StudioHoldShortcutRibbon />);
    expect(screen.queryByRole("toolbar", { name: "Alt 단축키 빠른 리본" })).toBeNull();

    fireEvent.keyDown(window, { key: "Alt", altKey: true });
    const toolbar = screen.getByRole("toolbar", { name: "Alt 단축키 빠른 리본" });
    expect(toolbar.className).toContain("hidden");
    expect(toolbar.className).toContain("lg:flex");
    expect(toolbar.className).toContain("bottom-16");

    const exportBtn = screen.getByRole("button", { name: "내보내기" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.keyUp(window, { key: "Alt", altKey: false });
    expect(screen.queryByRole("toolbar", { name: "Alt 단축키 빠른 리본" })).toBeNull();

    fireEvent.keyDown(window, { key: "Alt", altKey: true });
    expect(screen.getByRole("toolbar", { name: "Alt 단축키 빠른 리본" })).toBeTruthy();
    fireEvent.blur(window);
    expect(screen.queryByRole("toolbar", { name: "Alt 단축키 빠른 리본" })).toBeNull();

    fireEvent.keyDown(window, { key: "Alt", altKey: true });
    fireEvent.click(screen.getByRole("button", { name: "펜" }));
    expect(pen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("toolbar", { name: "Alt 단축키 빠른 리본" })).toBeNull();
  });

  it("input·textarea 편집 중에는 Alt를 눌러도 리본을 열지 않는다", () => {
    installStudioCommandExecutionBindings([
      { commandId: "tool.pen", label: "펜", execute: vi.fn(), disabled: false },
    ]);

    render(
      <>
        <input aria-label="제목 입력" />
        <textarea aria-label="대사 입력" />
        <StudioHoldShortcutRibbon />
      </>,
    );

    const input = screen.getByLabelText("제목 입력");
    input.focus();
    fireEvent.keyDown(input, { key: "Alt", altKey: true });
    expect(screen.queryByRole("toolbar", { name: "Alt 단축키 빠른 리본" })).toBeNull();

    const textarea = screen.getByLabelText("대사 입력");
    textarea.focus();
    fireEvent.keyDown(textarea, { key: "Alt", altKey: true });
    expect(screen.queryByRole("toolbar", { name: "Alt 단축키 빠른 리본" })).toBeNull();
  });
});

describe("StudioUniversalDropZone", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  it("확장자별 1줄 배치 안내를 표시하고 캔버스 드롭 시 대본 파일을 읽어 안내한다", async () => {
    render(
      <div data-studio-editor="true">
        <div data-studio-canvas-viewport="" />
        <StudioUniversalDropZone />
      </div>,
    );

    const viewport = document.querySelector("[data-studio-canvas-viewport]")!;
    const pngFile = new File(["img"], "cut1.png", { type: "image/png" });
    act(() => {
      viewport.dispatchEvent(createDragEvent("dragenter", [pngFile]));
    });
    const imgOverlay = document.querySelector("[data-studio-universal-drop-overlay='true']");
    expect(imgOverlay?.getAttribute("data-studio-universal-drop-kind")).toBe("image");
    expect(imgOverlay?.textContent).toContain("cut1.png");

    const glbFile = new File(["glb"], "room.glb", { type: "model/gltf-binary" });
    act(() => {
      viewport.dispatchEvent(createDragEvent("dragover", [glbFile]));
    });
    expect(imgOverlay?.getAttribute("data-studio-universal-drop-kind")).toBe("model-3d");
    expect(imgOverlay?.textContent).toContain("room.glb");

    const mdFile = new File(["1컷: 비 오는 골목\n대사: 잠깐만."], "episode.md", { type: "text/markdown" });
    Object.defineProperty(mdFile, "text", {
      value: () => Promise.resolve("1컷: 비 오는 골목\n대사: 잠깐만."),
    });
    act(() => {
      viewport.dispatchEvent(createDragEvent("dragover", [mdFile]));
    });
    expect(imgOverlay?.getAttribute("data-studio-universal-drop-kind")).toBe("script");
    expect(imgOverlay?.textContent).toContain("episode.md");

    act(() => {
      viewport.dispatchEvent(createDragEvent("drop", [mdFile]));
    });
    await waitFor(() => {
      const receipt = document.querySelector("[data-studio-universal-drop-script-receipt='true']");
      expect(receipt?.textContent).toContain("episode.md (2줄)");
    });
    const addTextSpy = vi.fn();
    window.addEventListener("studio-companion-add-text", addTextSpy);
    fireEvent.click(screen.getByRole("button", { name: "글자 칸 추가" }));
    expect(addTextSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener("studio-companion-add-text", addTextSpy);
  });

  it("미지원 확장자를 정직하게 안내하고 영문 모드에 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <div data-studio-editor="true">
        <div data-studio-canvas-viewport="" />
        <StudioUniversalDropZone />
      </div>,
    );

    const exeFile = new File(["x"], "setup.exe", { type: "application/octet-stream" });
    act(() => {
      window.dispatchEvent(createDragEvent("dragenter", [exeFile]));
    });
    const overlay = document.querySelector("[data-studio-universal-drop-overlay='true']");
    expect(overlay?.getAttribute("data-studio-universal-drop-kind")).toBe("unsupported");
    expect(HANGUL_RE.test(overlay?.textContent ?? "")).toBe(false);
    expect(overlay?.textContent).toContain("PNG");
    expect(overlay?.textContent).toContain("GLB");
    expect(overlay?.textContent).toContain("MD");
  });

  it("text/plain MIME의 .obj 3D 파일과 확장자 있는 비대본 파일을 대본으로 오분류하거나 캔버스 드롭을 가로채지 않는다", () => {
    render(
      <div data-studio-editor="true">
        <div data-studio-canvas-viewport="" />
        <StudioUniversalDropZone />
      </div>,
    );

    const viewport = document.querySelector("[data-studio-canvas-viewport]")!;
    const canvasDropSpy = vi.fn((event: Event) => {
      event.preventDefault();
    });
    viewport.addEventListener("drop", canvasDropSpy);

    const objFile = new File(["v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3"], "chair.obj", {
      type: "text/plain",
    });
    act(() => {
      viewport.dispatchEvent(createDragEvent("dragover", [objFile]));
    });
    const objOverlay = document.querySelector("[data-studio-universal-drop-overlay='true']");
    expect(objOverlay?.getAttribute("data-studio-universal-drop-kind")).toBe("model-3d");

    act(() => {
      viewport.dispatchEvent(createDragEvent("drop", [objFile]));
    });
    expect(canvasDropSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-studio-universal-drop-script-receipt='true']")).toBeNull();

    const csvFile = new File(["a,b\n1,2"], "table.csv", { type: "text/plain" });
    act(() => {
      viewport.dispatchEvent(createDragEvent("dragover", [csvFile]));
    });
    const csvOverlay = document.querySelector("[data-studio-universal-drop-overlay='true']");
    expect(csvOverlay?.getAttribute("data-studio-universal-drop-kind")).toBe("unsupported");

    act(() => {
      viewport.dispatchEvent(createDragEvent("drop", [csvFile]));
    });
    expect(canvasDropSpy).toHaveBeenCalledTimes(2);
    expect(document.querySelector("[data-studio-universal-drop-script-receipt='true']")).toBeNull();
  });

  it("실브라우저 dragover에서 files가 비어 있고 items만 text/plain;charset=utf-8이면 script로 단정하지 않고 dropEffect를 copy로 유지한다", () => {
    render(
      <div data-studio-editor="true">
        <div data-studio-canvas-viewport="" />
        <StudioUniversalDropZone />
      </div>,
    );

    const viewport = document.querySelector("[data-studio-canvas-viewport]")!;
    const dragoverEvent = new Event("dragover", { bubbles: true, cancelable: true });
    const dataTransfer = {
      files: [],
      types: ["Files"],
      items: [{ kind: "file", type: "text/plain;charset=utf-8" }],
      dropEffect: "none",
    };
    Object.defineProperty(dragoverEvent, "dataTransfer", { value: dataTransfer });

    act(() => {
      viewport.dispatchEvent(dragoverEvent);
    });

    const overlay = document.querySelector("[data-studio-universal-drop-overlay='true']");
    expect(overlay?.getAttribute("data-studio-universal-drop-kind")).toBe("unknown");
    expect(dataTransfer.dropEffect).toBe("copy");

    const charsetObj = new File(["v 0 0 0"], "charset.obj", { type: "text/plain;charset=utf-8" });
    act(() => {
      viewport.dispatchEvent(createDragEvent("dragover", [charsetObj]));
    });
    expect(overlay?.getAttribute("data-studio-universal-drop-kind")).toBe("model-3d");
  });
});
