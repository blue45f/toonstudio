/**
 * 도구 단축키를 누르고 있는 동안만 그 도구를 쓰고, 떼면 쓰던 도구로 돌아간다. 짧게 누르면 그대로 바뀐다.
 *
 * 도구를 바꾸는 일은 편집기의 단축키 처리기가 그대로 한다. 여기서는 바뀌기 전의 도구를 기억했다가 되돌리고,
 * 누르고 있을 때 오는 반복 신호가 도구를 켰다 껐다 하지 않게 막고, 획을 긋는 도중에 누른 키는 펜을 뗀 뒤에 넘긴다.
 */
import { setStudioEyedropperHeld } from "../drawing/studio-held-eyedropper";
import {
  matchStudioShortcut,
  STUDIO_SHORTCUT_ACTIONS,
  type StudioAppSettings,
  type StudioShortcutActionId,
} from "../studio-app-settings";

export interface StudioSpringLoadedToolsHost {
  readonly shortcuts: () => StudioAppSettings["shortcuts"];
  readonly enabled: () => boolean;
  /** 글자를 입력하거나 창이 열려 있으면 false. */
  readonly accepts: () => boolean;
  /** 지금 쓰는 도구를 고르는 단축키 동작. 단축키가 없는 도구면 null. */
  readonly activeTool: () => StudioShortcutActionId | null;
  /** 지금 쓰는 도구로 돌아가는 함수. 되살릴 수 없는 도구면 null. */
  readonly remember: () => (() => void) | null;
  readonly onCanvas: (target: EventTarget | null) => boolean;
  /** 획을 긋는 중이다. 이때 도구를 바꾸면 그 획이 사라진다. */
  readonly strokeActive: () => boolean;
  /** 뗀 뒤에도 채우기나 픽셀 선택을 계산하고 있다. 이때 도구를 바꾸면 결과가 사라진다. */
  readonly calculating: () => boolean;
  /** 그 동작의 단축키를 누른 것과 똑같이 실행한다. */
  readonly run: (action: StudioShortcutActionId) => void;
}

/** 이보다 짧게 눌렀으면 도구를 바꾼 것이다. 빠르게 바꾸며 그리기 시작하면 키를 떼기 전에 펜이 먼저 닿는다. */
const TAP_MS = 200;
/** 그리지 않았어도 이만큼 눌렀으면 잠깐 쓰려던 것으로 본다. */
const HOLD_MS = 500;

/** 화면 이동(Space)은 캔버스가 따로 받는다. */
const TOOL_ACTIONS = STUDIO_SHORTCUT_ACTIONS.map(({ id }) => id).filter((id) => id.startsWith("tool-") && id !== "tool-hand");
/** 누르는 동안만 쓸 수 있는 도구. 자르기나 말풍선 넣기처럼 한 번에 끝나는 동작은 넣지 않는다. */
const SPRING_LOADED: ReadonlySet<StudioShortcutActionId> = new Set([
  "tool-select", "tool-pen", "tool-eraser", "tool-fill", "tool-eyedropper", "tool-lasso", "tool-pixel",
  "tool-marquee", "tool-marquee-circle", "tool-blend", "tool-wet-mix", "tool-dodge-burn", "tool-liquify",
]);

interface PressedTool {
  readonly code: string;
  readonly action: StudioShortcutActionId;
  /** 이 도구를 쓸 수 있게 된 시각. */
  at: number;
  readonly back: (() => void) | null;
  /** 이 도구로 원고를 건드렸다. */
  used: boolean;
  /** 원고 밖을 눌렀다. 다른 도구를 골랐을 수 있다. */
  elsewhere: boolean;
}

export function listenStudioSpringLoadedTools(view: Window, host: StudioSpringLoadedToolsHost): () => void {
  let pressed: PressedTool | null = null;
  let frame = 0;
  /** 원고를 누르고 있는 펜·마우스·손가락. */
  const pointers = new Set<number>();

  /** 하던 일이 끝나면 도구를 바꾼다. 기다리는 동안 다른 도구 키를 누르면 그 키만 남는다. */
  const switchWhen = (done: () => boolean, change: () => void) => {
    view.cancelAnimationFrame(frame);
    const check = () => {
      if (done()) change();
      else frame = view.requestAnimationFrame(check);
    };
    check();
  };
  /** 긋거나 끄는 도중에 도구를 바꾸면 하던 일이 끊긴다. 펜을 떼고 계산이 끝난 뒤에 돌아간다. */
  const returnWhenDone = ({ action, back, used, elsewhere }: PressedTool) => switchWhen(
    () => pointers.size === 0 && !host.strokeActive() && !host.calculating(),
    () => {
      // 누르는 동안 다른 도구를 골랐거나 글자를 고치기 시작했으면 그대로 둔다.
      // 채우기는 한 번 칠하면 스스로 꺼진다. 다른 곳을 누르지 않았으면 고른 것이 아니다.
      if (host.accepts() && (host.activeTool() === action || (used && !elsewhere))) back?.();
    },
  );

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat) {
      if (event.code !== pressed?.code) return;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // 뗀 신호를 놓쳤어도 같은 키가 새로 눌렸으면 앞의 누름은 끝난 것이다.
    if (event.code === pressed?.code) pressed = null;
    if (event.isComposing || !host.accepts()) return;
    const shortcuts = host.shortcuts();
    const action = TOOL_ACTIONS.find((id) => matchStudioShortcut(shortcuts[id], event));
    if (!action) return;
    view.cancelAnimationFrame(frame);
    // 다른 도구 키를 누른 채로 또 누르면 고르는 중이다. 이미 쓰는 도구의 키는 그 도구를 끄는 키다.
    // macOS는 ⌘를 누른 동안 다른 키를 뗀 신호를 보내지 않아서, ⌘나 Ctrl이 든 단축키는 언제 뗐는지 알 수 없다.
    const holds = host.enabled() && pressed === null && !event.metaKey && !event.ctrlKey
      && SPRING_LOADED.has(action) && host.activeTool() !== action;
    pressed = { code: event.code, action, at: event.timeStamp, back: holds ? host.remember() : null, used: false, elsewhere: false };
    if (action === "tool-eyedropper" && pressed.back) setStudioEyedropperHeld(true);
    if (!host.strokeActive()) return;
    event.preventDefault();
    event.stopPropagation();
    switchWhen(() => !host.strokeActive(), () => host.run(action));
  };

  /** 편집기가 키를 처리한 뒤에 온다. 도구를 켜는 데 걸린 시간은 그 도구를 쓸 수 없었으니 누른 시간에서 뺀다. */
  const onHandled = (event: KeyboardEvent) => {
    if (pressed && !event.repeat && event.code === pressed.code) pressed.at = view.performance.now();
  };

  const release = (at: number) => {
    if (!pressed) return;
    const tool = pressed;
    pressed = null;
    const eyedropper = tool.action === "tool-eyedropper";
    if (eyedropper) setStudioEyedropperHeld(false);
    if (!tool.back) return;
    // 처리가 밀려도 어긋나지 않게, 지금 시각이 아니라 신호에 적힌 시각으로 누른 시간을 잰다.
    const lasted = at - tool.at;
    // 스포이드는 원래 한 번 찍으면 꺼진다. 짧게 눌러 찍었어도 붓으로 돌아가야 한다.
    // 아직 바뀌지 않은 도구(긋던 획을 기다리는 중)는 써 보지 못했으니 오래 눌렀어도 그대로 바꾼다.
    const wanted = tool.used ? lasted >= TAP_MS || eyedropper : lasted >= HOLD_MS && host.activeTool() === tool.action;
    if (wanted) returnWhenDone(tool);
  };
  const onKeyUp = (event: KeyboardEvent) => { if (event.code === pressed?.code) release(event.timeStamp); };
  const onPointerDown = (event: PointerEvent) => {
    const onCanvas = host.onCanvas(event.target);
    if (onCanvas) pointers.add(event.pointerId);
    if (!pressed) return;
    if (!onCanvas) pressed.elsewhere = true;
    else if (host.activeTool() === pressed.action) pressed.used = true;
  };
  const onPointerUp = (event: PointerEvent) => { pointers.delete(event.pointerId); };
  const onBlur = () => {
    pointers.clear();
    release(view.performance.now());
  };

  // 편집기의 처리기보다 먼저 받아야 바뀌기 전의 도구를 기억할 수 있다.
  view.addEventListener("keydown", onKeyDown, true);
  view.addEventListener("keydown", onHandled);
  view.addEventListener("keyup", onKeyUp, true);
  view.addEventListener("pointerdown", onPointerDown, true);
  view.addEventListener("pointerup", onPointerUp, true);
  view.addEventListener("pointercancel", onPointerUp, true);
  view.addEventListener("blur", onBlur);
  return () => {
    view.removeEventListener("keydown", onKeyDown, true);
    view.removeEventListener("keydown", onHandled);
    view.removeEventListener("keyup", onKeyUp, true);
    view.removeEventListener("pointerdown", onPointerDown, true);
    view.removeEventListener("pointerup", onPointerUp, true);
    view.removeEventListener("pointercancel", onPointerUp, true);
    view.removeEventListener("blur", onBlur);
    view.cancelAnimationFrame(frame);
    setStudioEyedropperHeld(false);
  };
}
