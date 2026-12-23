// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isStudioEyedropperHeld } from "../drawing/studio-held-eyedropper";
import { defaultStudioShortcuts, type StudioShortcutActionId } from "../studio-app-settings";
import { listenStudioSpringLoadedTools } from "./studio-spring-loaded-tools";

let tool: StudioShortcutActionId | null;
let calculating: boolean;
let stroke: boolean;
let enabled: boolean;
let typing: boolean;
let restorable: boolean;
let stop: () => void;
const canvas = document.createElement("div");
const seen = vi.fn();
/** 도구를 켜는 데 걸리는 시간. */
let slow = 0;

/** 편집기의 단축키 처리기 대신, 키에 맞는 도구로 바꾼다. 채우기처럼 켜고 끄는 도구는 다시 누르면 꺼진다. */
const KEYS: Record<string, StudioShortcutActionId> = { KeyV: "tool-select", KeyB: "tool-pen", KeyE: "tool-eraser", KeyG: "tool-fill", KeyI: "tool-eyedropper" };
const editor = (event: KeyboardEvent) => {
  seen(event.code);
  vi.advanceTimersByTime(slow);
  const next = KEYS[event.code];
  if (next) tool = (next === "tool-fill" || next === "tool-eyedropper") && tool === next ? "tool-pen" : next;
};

/** `at`은 키를 누르거나 뗀 시각이다. 화면의 시계도 그때로 맞춘다. */
function key(type: "keydown" | "keyup", code: string, at: number, repeat = false, init: KeyboardEventInit = {}) {
  vi.advanceTimersByTime(Math.max(0, at - performance.now()));
  const event = new KeyboardEvent(type, { key: code.slice(3).toLowerCase(), code, repeat, bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, "timeStamp", { value: at });
  document.body.dispatchEvent(event);
  return event;
}
const pointer = (type: "pointerdown" | "pointerup", target: Element = canvas) => target.dispatchEvent(new Event(type, { bubbles: true }));
const click = (target?: Element) => { pointer("pointerdown", target); pointer("pointerup", target); };
const frames = () => vi.advanceTimersByTimeAsync(50);

const listen = (shortcuts = defaultStudioShortcuts()) => listenStudioSpringLoadedTools(window, {
  shortcuts: () => shortcuts,
  enabled: () => enabled,
  accepts: () => !typing,
  activeTool: () => tool,
  remember: () => { const before = tool; return restorable ? () => { tool = before; } : null; },
  onCanvas: (target) => target === canvas,
  strokeActive: () => stroke,
  calculating: () => calculating,
  run: (action) => { tool = action; },
});

beforeEach(() => {
  vi.useFakeTimers();
  tool = "tool-pen"; slow = 0; calculating = false; stroke = false; enabled = true; typing = false; restorable = true;
  document.body.append(canvas);
  window.addEventListener("keydown", editor);
  stop = listen();
});

afterEach(() => {
  stop();
  window.removeEventListener("keydown", editor);
  canvas.remove(); seen.mockClear(); vi.useRealTimers();
});

describe("도구 단축키를 누르는 동안만 쓰기", () => {
  it("짧게 누르면 지금처럼 도구가 바뀐 채로 남는다", async () => {
    key("keydown", "KeyE", 1000); key("keyup", "KeyE", 1120); await frames();
    expect(tool).toBe("tool-eraser");
  });

  it("누른 채로 그리고 떼면 쓰던 도구로 돌아온다", async () => {
    key("keydown", "KeyE", 1000); click();
    expect(tool).toBe("tool-eraser");
    key("keyup", "KeyE", 1400); await frames();
    expect(tool).toBe("tool-pen");
  });

  it("빠르게 바꾸며 그리기 시작해 키를 조금 늦게 떼도 도구를 되돌리지 않는다", async () => {
    key("keydown", "KeyE", 1000); pointer("pointerdown"); key("keyup", "KeyE", 1150); pointer("pointerup"); await frames();
    expect(tool).toBe("tool-eraser");
  });

  it("그리지 않았으면 오래 눌렀을 때만 돌아온다", async () => {
    key("keydown", "KeyE", 1000); key("keyup", "KeyE", 1400); await frames();
    expect(tool).toBe("tool-eraser");
    key("keydown", "KeyV", 2000); key("keyup", "KeyV", 2600); await frames();
    expect(tool).toBe("tool-eraser");
  });

  it("도구를 켜는 데 오래 걸린 시간은 누르고 있던 시간으로 치지 않는다", async () => {
    slow = 700;
    key("keydown", "KeyG", 1000); key("keyup", "KeyG", 1750); await frames();
    expect(tool).toBe("tool-fill");
    // 켜지는 동안 이미 뗐으면 뗀 신호의 시각이 더 앞선다.
    key("keydown", "KeyE", 3000); key("keyup", "KeyE", 3080); await frames();
    expect(tool).toBe("tool-eraser");
  });

  it("긋거나 끄는 도중에 키를 떼면 펜을 뗀 뒤에 돌아온다", async () => {
    key("keydown", "KeyV", 1000); pointer("pointerdown");
    key("keyup", "KeyV", 1800); await frames();
    expect(tool).toBe("tool-select");
    pointer("pointerup"); await frames();
    expect(tool).toBe("tool-pen");
  });

  it("획을 긋는 도중에 누르면 펜을 뗀 뒤에 바꿔서, 긋던 획을 지킨다", async () => {
    stroke = true; pointer("pointerdown");
    expect(key("keydown", "KeyE", 1000).defaultPrevented).toBe(true);
    key("keyup", "KeyE", 1080); await frames();
    expect(seen).not.toHaveBeenCalled();
    expect(tool).toBe("tool-pen");
    stroke = false; pointer("pointerup"); await frames();
    expect(tool).toBe("tool-eraser");
    // 긋는 동안 오래 눌렀다 뗀 것도 도구를 바꾼 것이다.
    stroke = true; key("keydown", "KeyV", 2000); key("keyup", "KeyV", 2900); await frames();
    stroke = false; await frames();
    expect(tool).toBe("tool-select");
  });

  it("누르는 동안 글자를 고치기 시작했으면 도구를 되돌리지 않는다", async () => {
    key("keydown", "KeyV", 1000); click(); typing = true; key("keyup", "KeyV", 1700); await frames();
    expect(tool).toBe("tool-select");
  });

  it("긋는 도중에 누른 키를 계속 누르고 있으면 그 도구로 쓰다가 떼었을 때 돌아온다", async () => {
    stroke = true; pointer("pointerdown"); key("keydown", "KeyE", 1000); await frames();
    stroke = false; pointer("pointerup"); await frames();
    expect(tool).toBe("tool-eraser");
    click(); key("keyup", "KeyE", 1600); await frames();
    expect(tool).toBe("tool-pen");
  });

  it("긋는 도중에 도구 키를 여러 번 누르면 마지막에 누른 도구가 된다", async () => {
    stroke = true; pointer("pointerdown");
    key("keydown", "KeyE", 1000); key("keyup", "KeyE", 1080); key("keydown", "KeyV", 1200); key("keyup", "KeyV", 1280); await frames();
    stroke = false; pointer("pointerup"); await frames();
    expect(tool).toBe("tool-select");
  });

  it("채우기를 계산하는 동안에는 기다리고, 채우기가 스스로 꺼졌어도 쓰던 도구로 돌아온다", async () => {
    tool = "tool-eraser";
    key("keydown", "KeyG", 1000); click(); calculating = true;
    key("keyup", "KeyG", 1700); await frames();
    expect(tool).toBe("tool-fill");
    calculating = false; tool = "tool-select"; await frames();
    expect(tool).toBe("tool-eraser");
  });

  it("누르고 있을 때 오는 반복 신호로 도구를 켰다 껐다 하지 않는다", async () => {
    key("keydown", "KeyG", 1000);
    for (let at = 1500; at < 2000; at += 30) expect(key("keydown", "KeyG", at, true).defaultPrevented).toBe(true);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(tool).toBe("tool-fill");
    key("keyup", "KeyG", 2000); await frames();
    expect(tool).toBe("tool-pen");
    // 도구 키가 아니면 반복을 그대로 보낸다.
    key("keydown", "ArrowLeft", 3000); key("keydown", "ArrowLeft", 3500, true);
    expect(seen).toHaveBeenCalledTimes(3);
  });

  it("지금 쓰는 도구의 키를 누르면 떼어도 되돌리지 않는다", async () => {
    tool = "tool-fill";
    key("keydown", "KeyG", 1000); key("keyup", "KeyG", 1900); await frames();
    expect(tool).toBe("tool-pen");
  });

  it("누르는 동안 다른 도구를 고르면 고른 도구를 그대로 둔다", async () => {
    const button = document.createElement("button");
    document.body.append(button);
    key("keydown", "KeyE", 1000); click(); click(button); tool = "tool-lasso"; key("keyup", "KeyE", 1900); await frames();
    button.remove();
    expect(tool).toBe("tool-lasso");
    key("keydown", "KeyE", 3000); key("keydown", "KeyB", 3300); key("keyup", "KeyE", 3700); key("keyup", "KeyB", 4100); await frames();
    expect(tool).toBe("tool-pen");
  });

  it("되살릴 수 없는 도구를 쓰던 중이거나 설정을 끄면 되돌리지 않는다", async () => {
    restorable = false;
    key("keydown", "KeyE", 1000); key("keyup", "KeyE", 1900); await frames();
    expect(tool).toBe("tool-eraser");
    restorable = true; enabled = false;
    key("keydown", "KeyB", 3000); key("keyup", "KeyB", 3900); await frames();
    expect(tool).toBe("tool-pen");
  });

  it("글자를 입력하는 중에는 끼어들지 않는다", async () => {
    typing = true;
    key("keydown", "KeyE", 1000);
    expect(key("keydown", "KeyE", 1500, true).defaultPrevented).toBe(false);
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("뗀 신호를 놓쳤으면 다음에 누른 키의 시간으로 되돌리지 않는다", async () => {
    key("keydown", "KeyE", 1000);
    typing = true;
    key("keydown", "KeyE", 9000); key("keyup", "KeyE", 9100); await frames();
    expect(tool).toBe("tool-eraser");
  });

  it("⌘나 Ctrl이 든 단축키는 언제 뗐는지 알 수 없어서 바꾸기만 한다", async () => {
    stop();
    stop = listen({ ...defaultStudioShortcuts(), "tool-eraser": "Mod+E" });
    key("keydown", "KeyE", 1000, false, { metaKey: true }); key("keyup", "KeyE", 1900); await frames();
    expect(tool).toBe("tool-eraser");
  });

  it("누른 채 창을 벗어나도 쓰던 도구로 돌아온다", async () => {
    key("keydown", "KeyE", 1000); vi.advanceTimersByTime(900);
    window.dispatchEvent(new Event("blur")); await frames();
    expect(tool).toBe("tool-pen");
  });

  it("스포이드는 누르는 동안 여러 번 찍을 수 있게 켜 두고, 떼면 붓으로 돌아온다", async () => {
    key("keydown", "KeyI", 1000);
    expect(isStudioEyedropperHeld()).toBe(true);
    click(); key("keyup", "KeyI", 1100); await frames();
    expect(isStudioEyedropperHeld()).toBe(false);
    expect(tool).toBe("tool-pen");
  });
});
