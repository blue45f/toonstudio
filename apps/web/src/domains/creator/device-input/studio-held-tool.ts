/** 단추를 누르는 동안만 다른 도구를 쓰고, 떼면 쓰던 도구로 돌아온다. */
import { isStudioTransparentColorActive, setStudioTransparentColorActive } from "../brush/studio-transparent-color-store";
import { setStudioEyedropperHeld } from "../drawing/studio-held-eyedropper";
import type { StudioShortcutActionId } from "../studio-app-settings";
import type { DrawMode, Tool } from "../workspace/editor-tool-model";
import type { StudioDeviceHoldId } from "./studio-device-input-settings";

interface CanvasTool { readonly tool: Tool; readonly drawMode: DrawMode }

/** 그리기·선택 도구 위에 켜 두는 도구들의 상태. */
export interface StudioArmedTools {
  readonly advancedFillActive: boolean;
  readonly smudgeActive: boolean;
  readonly wetMixActive: boolean;
  readonly dodgeBurnActive: boolean;
  readonly liquifyActive: boolean;
  readonly pixelTool: string | null;
  readonly pixelForceCircle: boolean;
}

export interface StudioHeldToolEditor {
  readonly currentTool: () => CanvasTool;
  readonly armed: StudioArmedTools;
  readonly activate: (tool: "select" | "draw", drawMode?: DrawMode) => void;
  readonly activateHand: () => void;
  readonly eyedropperActive: boolean;
  readonly setEyedropperActive: (active: boolean) => void;
  /** 스페이스 키를 누른 것과 같은 화면 이동 상태. */
  readonly setHandHeld: (held: boolean) => void;
}

/** 켜 둔 도구를 다시 켜는 동작. 요술봉처럼 단축키가 없는 것은 되살리지 않고 아래 도구로 돌아간다. */
export function studioArmedToolShortcut(armed: StudioArmedTools): StudioShortcutActionId | null {
  if (armed.advancedFillActive) return "tool-fill";
  if (armed.smudgeActive) return "tool-blend";
  if (armed.wetMixActive) return "tool-wet-mix";
  if (armed.dodgeBurnActive) return "tool-dodge-burn";
  if (armed.liquifyActive) return "tool-liquify";
  if (armed.pixelTool === "lasso") return "tool-lasso";
  if (armed.pixelTool === "rect") return "tool-marquee";
  return armed.pixelTool === "ellipse" && armed.pixelForceCircle ? "tool-marquee-circle" : null;
}

const isEraser = ({ tool, drawMode }: CanvasTool) => tool === "draw" && drawMode === "eraser";

function holdEraser(editor: () => StudioHeldToolEditor, run: (action: StudioShortcutActionId) => void): () => void {
  const { currentTool, armed, activate } = editor();
  const before = currentTool();
  const armedTool = studioArmedToolShortcut(armed);
  if (isEraser(before) && !armedTool) return () => undefined;
  const transparent = isStudioTransparentColorActive();
  activate("draw", "eraser");
  return () => {
    const now = editor().currentTool();
    // 누르는 동안 다른 도구를 직접 골랐으면 그 도구를 그대로 둔다.
    if (!isEraser(now) && (now.tool !== before.tool || now.drawMode !== before.drawMode)) return;
    // 선택이나 화면 이동을 쓰던 중이었어도 그 아래에 기억된 붓을 먼저 되돌린다. 안 그러면 다음에 그릴 때 지우개가 나온다.
    editor().activate("draw", before.drawMode);
    if (before.tool === "select") editor().activate("select");
    if (before.tool === "hand") editor().activateHand();
    if (transparent) setStudioTransparentColorActive(true);
    if (armedTool) run(armedTool);
  };
}

export function holdStudioTool(
  tool: StudioDeviceHoldId,
  editor: () => StudioHeldToolEditor,
  run: (action: StudioShortcutActionId) => void,
): () => void {
  if (tool === "hold-eraser") return holdEraser(editor, run);
  if (tool === "hold-hand") {
    editor().setHandHeld(true);
    return () => editor().setHandHeld(false);
  }
  const wasActive = editor().eyedropperActive;
  setStudioEyedropperHeld(true);
  editor().setEyedropperActive(true);
  return () => {
    setStudioEyedropperHeld(false);
    if (!wasActive) editor().setEyedropperActive(false);
  };
}
