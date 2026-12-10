import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";

export function createStudioBg3dSectionKeyboard(input: {
  readScope(): HTMLElement | null;
  isOpen(): boolean;
  isActive(): boolean;
  isDragging(): boolean;
  toggle(): boolean;
  exit(): void;
  setMode(mode: "translate" | "rotate"): void;
  remove(): void;
}) {
  return (event: KeyboardEvent): void => {
    if (!input.isOpen() || !(event.target instanceof Node) || !input.readScope()?.contains(event.target) || isStudioBg3dReservedKeyEvent(event) || event.repeat) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key === "z" && input.isDragging()) input.exit();
      return;
    }
    if (event.altKey || event.shiftKey) return;
    if (event.code === "KeyX" || key === "x") {
      if (input.toggle()) { event.preventDefault(); event.stopPropagation(); }
      return;
    }
    if (!input.isActive()) return;
    // 실제 TransformControls의 중단 watcher가 reset·포인터 해제까지 소유한다.
    if (event.key === "Escape" && input.isDragging()) return;
    if (event.key === "Escape") input.exit();
    else if (key === "t" || key === "r") { if (!input.isDragging()) input.setMode(key === "t" ? "translate" : "rotate"); }
    else if (event.key === "Delete" || event.key === "Backspace") { if (!input.isDragging()) input.remove(); }
    else if (key !== "s") return;
    event.preventDefault(); event.stopPropagation();
  };
}
