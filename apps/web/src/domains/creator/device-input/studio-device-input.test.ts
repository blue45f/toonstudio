// @vitest-environment jsdom

/** 발판 페달·게임패드·MIDI 기기에서 온 신호가 편집기 동작이 되는지 지킨다. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isStudioTransparentColorActive, setStudioTransparentColorActive } from "../brush/studio-transparent-color-store";
import { isStudioEyedropperHeld } from "../drawing/studio-held-eyedropper";
import { studioActionKeyPress } from "../shortcuts/studio-action-key-press";
import { defaultStudioAppSettings } from "../studio-app-settings";
import { buildStudioShortcutHandler, type StudioShortcutHandlerContext } from "../studio-page-shortcut-dispatcher";
import { createPixelSelectionHistory } from "../studio-pixel-selection-history";
import type { DrawMode, Tool } from "../workspace/editor-tool-model";
import { createStudioDeviceInputRunner, type StudioDeviceInputEditor } from "./studio-device-input-runner";
import {
  DEFAULT_STUDIO_DEVICE_INPUT,
  readStudioDeviceInput,
  STUDIO_DEVICE_INPUT_STORAGE_KEY,
  STUDIO_DEVICE_SHORTCUTS,
  STUDIO_DEVICE_STEPS,
  writeStudioDeviceInput,
  type StudioDeviceInputSettings,
} from "./studio-device-input-settings";
import { listenStudioDeviceKeys, listenStudioGamepads, listenStudioMidi } from "./studio-device-input-source";
import { studioCommandKeys } from "../shortcuts/studio-command-key-channel";
import { attachStudioDeviceInput, type StudioDeviceInputHost } from "./studio-device-input-editor";
import {
  holdStudioTool,
  rememberStudioTool,
  studioArmedToolShortcut,
  studioToolComesBack,
  studioToolShortcut,
  type StudioArmedTools,
  type StudioHeldToolEditor,
} from "./studio-held-tool";

const key = (type: "keydown" | "keyup", code: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent(type, { key: code, code, bubbles: true, cancelable: true, ...init });
const frames = async (count = 1) => { for (let i = 0; i < count; i += 1) await vi.advanceTimersByTimeAsync(16); };

function pad(pressed: readonly number[], axes: readonly number[] = [0, 0, 0, 0], mapping = "standard") {
  const buttons = Array.from({ length: 17 }, (_, index) => ({ pressed: pressed.includes(index), touched: false, value: 0 }));
  return { index: 0, id: "Test Pad (STANDARD GAMEPAD Vendor: 0000)", connected: true, mapping, axes, buttons } as unknown as Gamepad;
}
let pads: (Gamepad | null)[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  pads = [];
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => pads });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});
afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  setStudioTransparentColorActive(false);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function editorStub() {
  const log: string[] = [];
  let stroke = false;
  const editor: StudioDeviceInputEditor = {
    run: (action) => { log.push(action); },
    hold: (tool) => { log.push(`+${tool}`); return () => { log.push(`-${tool}`); }; },
    scrollBy: (x, y) => { log.push(`scroll ${Math.round(x)},${Math.round(y)}`); },
    strokeActive: () => stroke,
  };
  return { log, editor, setStroke: (next: boolean) => { stroke = next; } };
}

function runnerWith(settings: StudioDeviceInputSettings = DEFAULT_STUDIO_DEVICE_INPUT, accepts = () => true) {
  const stub = editorStub();
  return { ...stub, runner: createStudioDeviceInputRunner({ settings: () => settings, editor: stub.editor, accepts, view: window }) };
}

describe("기기 입력 설정", () => {
  it("고른 적이 없으면 처음 설정을 쓰고, 고른 것은 다시 열어도 그대로다", () => {
    expect(readStudioDeviceInput()).toBe(DEFAULT_STUDIO_DEVICE_INPUT);
    const chosen: StudioDeviceInputSettings = { buttons: { "key:F16": "redo", "note:36": "hold-hand" }, turns: { "cc:7": "opacity" } };
    expect(writeStudioDeviceInput(chosen)).toBe(true);
    expect(readStudioDeviceInput()).toEqual(chosen);
  });

  it("모두 지운 설정은 처음 설정으로 되살아나지 않는다", () => {
    writeStudioDeviceInput({ buttons: {}, turns: {} });
    expect(readStudioDeviceInput()).toEqual({ buttons: {}, turns: {} });
  });

  it("모르는 동작과 입력은 버리고, 깨진 값이면 처음 설정을 쓴다", () => {
    localStorage.setItem(STUDIO_DEVICE_INPUT_STORAGE_KEY, JSON.stringify({
      buttons: { "pad:0": "voice-director-ptt", "pad:1": "undo", "<b>": "undo", "pad:2": "tool-hand" }, turns: { "stick:left": "constructor", "cc:1": "zoom" },
    }));
    expect(readStudioDeviceInput()).toEqual({ buttons: { "pad:1": "undo" }, turns: { "cc:1": "zoom" } });
    localStorage.setItem(STUDIO_DEVICE_INPUT_STORAGE_KEY, "{");
    expect(readStudioDeviceInput()).toBe(DEFAULT_STUDIO_DEVICE_INPUT);
  });
});

describe("고를 수 있는 동작", () => {
  it("하나도 빠짐없이 편집기의 단축키 처리기가 실행한다", () => {
    const context = Object.assign(Object.create(null) as StudioShortcutHandlerContext, {
      appSettingsRef: { current: { shortcuts: {} } },
      drawingShortcutStateRef: { current: { tool: "draw", drawMode: "pen", strokeWidth: 8, brushOpacity: 1 } },
      pixelSelectionHistoryRef: { current: createPixelSelectionHistory(null) },
      pixelSelectionDocumentHistoryOwnsLatestEditRef: { current: false },
      activeSurfaceReviewLockedRef: { current: false },
      selectedId: null, marqueeIds: [], groups: [], selected: { type: "image", id: "a" },
      pixelSel: { invert: true, subpaths: [] }, openSmartShapeEditor: () => undefined,
    });
    const actions = [...STUDIO_DEVICE_SHORTCUTS.map(({ id }) => id), ...STUDIO_DEVICE_STEPS];
    const ignored = actions.filter((action) => {
      const { press, shortcuts } = studioActionKeyPress(action);
      const used = vi.spyOn(press, "preventDefault");
      try { buildStudioShortcutHandler(context)(press, shortcuts); } catch (error) { if (!(error instanceof TypeError)) throw error; }
      return used.mock.calls.length === 0;
    });
    expect(ignored).toEqual([]);
  });
});

describe("단추", () => {
  it("이어 둔 동작을 한 번 실행하고, 이어 두지 않은 단추는 지나친다", () => {
    const { runner, log } = runnerWith();
    runner.button("pad:3", true);
    runner.button("pad:3", false);
    runner.button("pad:11", true);
    expect(log).toEqual(["flip-canvas"]);
  });

  it("누르는 동안만 쓰는 도구는 뗄 때 되돌린다", async () => {
    const { runner, log } = runnerWith();
    runner.button("key:F13", true);
    await frames(60);
    expect(log).toEqual(["+hold-eraser"]);
    runner.button("key:F13", false);
    await frames();
    expect(log).toEqual(["+hold-eraser", "-hold-eraser"]);
  });

  it("되돌리기와 크기 바꾸기는 누르고 있으면 되풀이하고, 떼면 멈춘다", async () => {
    const { runner, log } = runnerWith();
    runner.button("pad:5", true);
    await vi.advanceTimersByTimeAsync(800);
    runner.button("pad:5", false);
    const count = log.length;
    expect(count).toBeGreaterThan(3);
    await vi.advanceTimersByTimeAsync(800);
    expect(log).toHaveLength(count);
    expect(new Set(log)).toEqual(new Set(["brush-larger"]));
  });

  it("입력 칸으로 초점이 바뀌면 누른 채인 단추의 반복과 보류 동작을 차단한다", async () => {
    let accepts = true;
    const { runner, log, setStroke } = runnerWith(DEFAULT_STUDIO_DEVICE_INPUT, () => accepts);
    runner.button("pad:5", true);
    accepts = false;
    await vi.advanceTimersByTimeAsync(800);
    expect(log).toEqual(["brush-larger"]);
    runner.button("pad:5", false);
    accepts = true;
    setStroke(true);
    runner.button("key:F14", true);
    accepts = false;
    setStroke(false);
    await frames(3);
    expect(log).toEqual(["brush-larger"]);
    runner.stop();
  });

  it("되돌리기가 화면을 잠깐 멈춰 뗀 신호가 늦게 와도 한 번만 실행한다", () => {
    const { editor, log } = editorStub();
    const queued: FrameRequestCallback[] = [];
    let now = 0;
    const view = { performance: { now: () => now }, requestAnimationFrame: (run: FrameRequestCallback) => queued.push(run), cancelAnimationFrame: () => undefined };
    const runner = createStudioDeviceInputRunner({ settings: () => DEFAULT_STUDIO_DEVICE_INPUT, editor, accepts: () => true, view: view as unknown as Window });
    runner.button("key:F14", true);
    now = 900;
    queued.shift()?.(now);
    runner.button("key:F14", false);
    now = 2000;
    queued.shift()?.(now);
    expect(log).toEqual(["undo"]);
    expect(queued).toEqual([]);
  });

  it("획을 긋는 도중에 누른 것은 펜을 뗀 뒤에 실행해 그리던 획을 지키고, 그 전에 뗀 도구는 바꾸지 않는다", async () => {
    const { runner, log, setStroke } = runnerWith();
    setStroke(true);
    runner.button("pad:0", true);
    runner.button("pad:0", false);
    runner.button("pad:7", true);
    runner.button("pad:7", false);
    runner.button("pad:2", true);
    await frames(5);
    expect(log).toEqual([]);
    setStroke(false);
    await frames(2);
    expect(log).toEqual(["undo", "+hold-eyedropper"]);
    setStroke(true);
    runner.button("pad:2", false);
    await frames(5);
    expect(log).toEqual(["undo", "+hold-eyedropper"]);
    setStroke(false);
    await frames(3);
    expect(log).toEqual(["undo", "+hold-eyedropper", "-hold-eyedropper"]);
  });

  it("글자를 입력하거나 창이 열려 있으면 실행하지 않는다", () => {
    const { runner, log } = runnerWith(DEFAULT_STUDIO_DEVICE_INPUT, () => false);
    runner.button("pad:0", true);
    runner.stick("stick:left", 1, 0, 0.1);
    runner.knob("cc:1", 5);
    expect(log).toEqual([]);
  });

  it("편집기가 닫히면 누르고 있던 도구를 되돌리고 되풀이도 멈춘다", async () => {
    const { runner, log } = runnerWith();
    runner.button("pad:7", true);
    runner.button("pad:0", true);
    runner.stop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual(["+hold-eraser", "undo", "-hold-eraser"]);
  });
});

describe("스틱과 노브", () => {
  it("왼쪽 스틱은 기울인 쪽으로 화면을 옮기고, 살짝 기울이면 느리다", () => {
    const { runner, log } = runnerWith();
    runner.stick("stick:left", 0, 1, 0.1);
    runner.stick("stick:left", 0, 0.5, 0.1);
    expect(log).toEqual(["scroll 0,160", "scroll 0,40"]);
  });

  it("오른쪽 스틱을 위로 기울이면 굵어지고, 한 단계가 될 때까지 모은다", () => {
    const { runner, log } = runnerWith();
    runner.stick("stick:right", 0, -1, 0.03);
    expect(log).toEqual([]);
    runner.stick("stick:right", 0, -1, 0.03);
    expect(log).toEqual(["brush-larger"]);
    runner.stick("stick:right", 0, 1, 0.1);
    expect(log.slice(1)).toEqual(["brush-smaller"]);
  });

  it("노브는 돌린 칸만큼 바꾸고, 한꺼번에 많이 온 값은 나눠 막는다", () => {
    const { runner, log } = runnerWith({ buttons: {}, turns: { "cc:7": "opacity" } });
    runner.knob("cc:7", -2);
    expect(log).toEqual(["opacity-down", "opacity-down"]);
    runner.knob("cc:7", 100);
    expect(log.length).toBeLessThan(20);
  });

  it("획을 긋는 동안에는 화면을 옮기지 않는다", () => {
    const { runner, log, setStroke } = runnerWith();
    setStroke(true);
    runner.stick("stick:left", 1, 0, 0.1);
    expect(log).toEqual([]);
  });
});

describe("신호 읽기", () => {
  it("이어 둔 키만 가로채고, 누르고 있을 때 되풀이되는 신호는 한 번으로 본다", () => {
    const seen: string[] = [];
    const other = vi.fn();
    const stop = listenStudioDeviceKeys(window, (input) => input === "key:F13", (input, pressed) => { seen.push(`${input} ${pressed}`); });
    window.addEventListener("keydown", other);
    const first = key("keydown", "F13");
    document.body.dispatchEvent(first);
    document.body.dispatchEvent(key("keydown", "F13", { repeat: true }));
    document.body.dispatchEvent(key("keydown", "KeyB"));
    document.body.dispatchEvent(key("keyup", "F13"));
    expect(first.defaultPrevented).toBe(true);
    expect(other).toHaveBeenCalledOnce();
    expect(seen).toEqual(["key:F13 true", "key:F13 false"]);
    document.body.dispatchEvent(key("keydown", "F13"));
    window.dispatchEvent(new Event("blur"));
    expect(seen.at(-1)).toBe("key:F13 false");
    stop();
    window.removeEventListener("keydown", other);
  });

  it("게임패드 단추를 누르고 떼는 것과, 놓은 스틱의 흔들림을 가려 읽는다", async () => {
    const button = vi.fn(), stick = vi.fn(), connected = vi.fn();
    const stop = listenStudioGamepads(window, { button, stick }, connected);
    await frames(2);
    pads = [pad([0], [0.1, -0.1, 0, 0])];
    window.dispatchEvent(new Event("gamepadconnected"));
    await frames(3);
    expect(connected).toHaveBeenLastCalledWith(["Test Pad"]);
    expect(button.mock.calls).toEqual([["pad:0", true]]);
    expect(stick).not.toHaveBeenCalled();
    pads = [pad([], [1, 0, 0, 0])];
    await frames(2);
    expect(button).toHaveBeenLastCalledWith("pad:0", false);
    expect(stick.mock.lastCall?.slice(0, 3)).toEqual(["stick:left", 1, 0]);
    pads = [pad([4])];
    await frames(2);
    pads = [];
    await frames(2);
    expect(button).toHaveBeenLastCalledWith("pad:4", false);
    expect(connected).toHaveBeenLastCalledWith([]);
    stop();
  });

  it("다른 창을 쓰는 동안에는 게임패드를 읽지 않고, 누르고 있던 단추는 뗀 것으로 본다", async () => {
    const button = vi.fn();
    pads = [pad([7])];
    const stop = listenStudioGamepads(window, { button, stick: vi.fn() });
    await frames(2);
    vi.mocked(document.hasFocus).mockReturnValue(false);
    pads = [pad([1, 7])];
    await frames(3);
    expect(button.mock.calls).toEqual([["pad:7", true], ["pad:7", false]]);
    stop();
  });

  it("단추 자리가 정해지지 않은 기기는 따로 이름 붙이고, 끝에 가 있는 축을 스틱으로 읽지 않는다", async () => {
    const button = vi.fn(), stick = vi.fn();
    pads = [pad([0], [-1, -1, -1, -1], "")];
    const stop = listenStudioGamepads(window, { button, stick });
    await frames(3);
    expect(button.mock.calls).toEqual([["joy:0", true]]);
    expect(stick).not.toHaveBeenCalled();
    stop();
  });

  it("게임패드 두 개가 같은 단추를 눌러도 한 번만 실행하고 마지막 기기가 분리되면 뗀다", async () => {
    const button = vi.fn();
    const other = (pressed: readonly number[]) => ({ ...pad(pressed), index: 1 }) as Gamepad;
    pads = [pad([6]), other([6])];
    const stop = listenStudioGamepads(window, { button, stick: vi.fn() });
    await frames(2);
    expect(button.mock.calls).toEqual([["pad:6", true]]);
    pads = [other([6])];
    await frames(2);
    expect(button.mock.calls).toEqual([["pad:6", true]]);
    pads = [pad([])];
    await frames(2);
    expect(button.mock.calls).toEqual([["pad:6", true], ["pad:6", false]]);
    stop();
  });

  it("MIDI 건반을 누른 채 창을 벗어나거나 연주 중 기기를 분리하면 도구를 되돌린다", async () => {
    const one = Object.assign(new EventTarget(), { name: "Pedal", state: "connected" });
    const two = Object.assign(new EventTarget(), { name: "Keyboard", state: "connected" });
    const access = Object.assign(new EventTarget(), { inputs: new Map([["1", one], ["2", two]]) });
    Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: () => Promise.resolve(access) });
    const button = vi.fn(), knob = vi.fn();
    const stop = await listenStudioMidi(window, { button, knob });
    const send = (input: typeof one, ...data: number[]) => input.dispatchEvent(Object.assign(new Event("midimessage"), { data: new Uint8Array(data) }));
    send(one, 0x90, 36, 100);
    send(two, 0x90, 36, 100);
    expect(button.mock.calls).toEqual([["note:36", true]]);
    one.state = "disconnected";
    access.dispatchEvent(new Event("statechange"));
    expect(button.mock.calls).toEqual([["note:36", true]]);
    two.state = "disconnected";
    access.dispatchEvent(new Event("statechange"));
    expect(button.mock.calls).toEqual([["note:36", true], ["note:36", false]]);
    two.state = "connected";
    access.dispatchEvent(new Event("statechange"));
    send(two, 0x90, 36, 100);
    window.dispatchEvent(new Event("blur"));
    expect(button.mock.calls).toEqual([["note:36", true], ["note:36", false], ["note:36", true], ["note:36", false]]);
    send(two, 0x80, 36, 0);
    expect(button).toHaveBeenCalledTimes(4);
    stop();
  });

  it("MIDI 건반은 단추로, 노브는 돌린 만큼으로 읽는다. 처음 온 노브 값은 기준으로만 쓴다", async () => {
    const input = Object.assign(new EventTarget(), { name: "Knobs", state: "connected" });
    const access = Object.assign(new EventTarget(), { inputs: new Map([["1", input]]) });
    Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: () => Promise.resolve(access) });
    const button = vi.fn(), knob = vi.fn(), connected = vi.fn();
    const stop = await listenStudioMidi(window, { button, knob }, connected);
    const send = (...data: number[]) => { input.dispatchEvent(Object.assign(new Event("midimessage"), { data: new Uint8Array(data) })); };
    send(0x90, 36, 100); send(0x90, 36, 0); send(0x81, 40, 0);
    send(0xb0, 7, 60); send(0xb0, 7, 63); send(0xb0, 7, 63); send(0xb0, 7, 61); send(0xe0, 0, 64);
    expect(connected).toHaveBeenCalledWith(["Knobs"]);
    expect(button.mock.calls).toEqual([["note:36", true], ["note:36", false]]);
    expect(knob.mock.calls).toEqual([["cc:7", 3], ["cc:7", -2]]);
    stop();
    send(0x90, 36, 100);
    expect(button).toHaveBeenCalledTimes(2);
  });
});

const nothingArmed: StudioArmedTools = {
  advancedFillActive: false, smudgeActive: false, wetMixActive: false, dodgeBurnActive: false, liquifyActive: false,
  pixelTool: null, pixelForceCircle: false,
};

describe("누르는 동안만 쓰는 도구", () => {
  function heldEditor(tool: Tool, drawMode: DrawMode, armed: Partial<StudioArmedTools> = {}) {
    const log: string[] = [];
    const now = { tool, drawMode };
    const editor: StudioHeldToolEditor = {
      currentTool: () => ({ ...now }),
      armed: { ...nothingArmed, ...armed },
      activate: (next, mode) => { now.tool = next; if (mode) now.drawMode = mode; setStudioTransparentColorActive(false); log.push(`${next} ${mode ?? ""}`.trim()); },
      activateHand: () => { now.tool = "hand"; log.push("hand"); },
      otherToolActive: false,
      eyedropperActive: false,
      setEyedropperActive: (active) => { log.push(`eyedropper ${active}`); },
      setHandHeld: (held) => { log.push(`space ${held}`); },
    };
    return { log, now, editor, run: (action: string) => { log.push(action); } };
  }

  it.each([
    ["draw", "pen", {}, ["draw eraser", "draw pen"]],
    ["draw", "shape", {}, ["draw eraser", "draw shape"]],
    ["select", "pen", {}, ["draw eraser", "draw pen", "select"]],
    ["hand", "pen", {}, ["draw eraser", "draw pen", "hand"]],
    ["select", "pen", { advancedFillActive: true }, ["draw eraser", "draw pen", "select", "tool-fill"]],
    ["draw", "eraser", {}, []],
  ] as const)("%s·%s를 쓰다가 지우개를 누르고 떼면 쓰던 도구로 돌아온다", (tool, drawMode, armed, expected) => {
    const { editor, log, run } = heldEditor(tool, drawMode, armed);
    holdStudioTool("hold-eraser", () => editor, run)();
    expect(log).toEqual(expected);
  });

  it.each([
    ["select", "pen", "select", "pen"],
    ["select", "eraser", "select", "eraser"],
    ["select", "pen", "draw", "eraser"],
    ["draw", "pen", "select", "pen"],
    ["draw", "eraser", "draw", "pen"],
    ["hand", "pen", "select", "pen"],
    ["hand", "pen", "draw", "eraser"],
  ] as const)("%s·%s로 돌아올 때, 화면이 다시 그려지기 전에 도구를 두 번 바꿔도 끝이 맞다(누르던 도구 %s·%s)", (tool, drawMode, heldTool, heldMode) => {
    // 편집기의 도구 바꾸기는 화면에 그려진 도구와 비교해, 같으면 아무것도 하지 않는다.
    let shown: { tool: Tool; drawMode: DrawMode } = { tool, drawMode };
    const next = { ...shown };
    const { editor } = heldEditor(tool, drawMode);
    const live: StudioHeldToolEditor = {
      ...editor,
      currentTool: () => shown,
      activate: (to, mode) => { if (to !== shown.tool) next.tool = to; if (to === "draw" && mode) next.drawMode = mode; },
      activateHand: () => { next.tool = "hand"; },
    };
    const back = rememberStudioTool(() => live, () => undefined);
    shown = { tool: heldTool, drawMode: heldMode };
    Object.assign(next, shown);
    back();
    expect(next).toEqual({ tool, drawMode });
  });

  it("투명색으로 칠하던 중이면 돌아온 뒤에도 투명색이다", () => {
    const { editor, run } = heldEditor("draw", "pen");
    setStudioTransparentColorActive(true);
    const restore = holdStudioTool("hold-eraser", () => editor, run);
    expect(isStudioTransparentColorActive()).toBe(false);
    restore();
    expect(isStudioTransparentColorActive()).toBe(true);
  });

  it("누르는 동안 다른 도구를 직접 골랐으면 그 도구를 그대로 둔다", () => {
    const { editor, now, log, run } = heldEditor("draw", "pen");
    const restore = holdStudioTool("hold-eraser", () => editor, run);
    now.tool = "select";
    restore();
    expect(log).toEqual(["draw eraser"]);
  });

  it("스포이드는 떼면 꺼지고, 이미 켜 두었던 스포이드는 켜진 채로 둔다", () => {
    const { editor, log, run } = heldEditor("draw", "pen");
    const restore = holdStudioTool("hold-eyedropper", () => editor, run);
    expect(isStudioEyedropperHeld()).toBe(true);
    restore();
    expect(isStudioEyedropperHeld()).toBe(false);
    expect(log).toEqual(["eyedropper true", "eyedropper false"]);
    log.length = 0;
    holdStudioTool("hold-eyedropper", () => ({ ...editor, eyedropperActive: true }), run)();
    expect(log).toEqual(["eyedropper true"]);
  });

  it("화면 이동은 스페이스 키를 누르고 떼는 것과 같다", () => {
    const { editor, log, run } = heldEditor("draw", "pen");
    holdStudioTool("hold-hand", () => editor, run)();
    expect(log).toEqual(["space true", "space false"]);
  });

  it("켜 두었던 도구를 되살릴 단축키를 고른다", () => {
    expect(studioArmedToolShortcut(nothingArmed)).toBeNull();
    expect(studioArmedToolShortcut({ ...nothingArmed, advancedFillActive: true })).toBe("tool-fill");
    expect(studioArmedToolShortcut({ ...nothingArmed, pixelTool: "lasso" })).toBe("tool-lasso");
    expect(studioArmedToolShortcut({ ...nothingArmed, pixelTool: "ellipse", pixelForceCircle: true })).toBe("tool-marquee-circle");
    expect(studioArmedToolShortcut({ ...nothingArmed, pixelTool: "wand" })).toBeNull();
  });

  it("지금 쓰는 도구의 단축키와, 그 도구로 돌아올 수 있는지를 안다", () => {
    const shortcut = (...args: Parameters<typeof heldEditor>) => studioToolShortcut(heldEditor(...args).editor);
    expect(shortcut("draw", "pen")).toBe("tool-pen");
    expect(shortcut("draw", "eraser")).toBe("tool-eraser");
    expect(shortcut("draw", "shape")).toBeNull();
    expect(shortcut("select", "eraser")).toBe("tool-select");
    expect(shortcut("select", "pen", { smudgeActive: true })).toBe("tool-blend");
    expect(shortcut("select", "pen", { pixelTool: "wand" })).toBeNull();
    const { editor } = heldEditor("select", "pen");
    expect(studioToolShortcut({ ...editor, eyedropperActive: true })).toBe("tool-eyedropper");
    expect(studioToolComesBack(heldEditor("draw", "shape").editor)).toBe(true);
    expect(studioToolComesBack(heldEditor("select", "pen", { pixelTool: "wand" }).editor)).toBe(false);
    expect(studioToolComesBack({ ...editor, otherToolActive: true })).toBe(false);
    expect(studioToolShortcut({ ...editor, otherToolActive: true })).toBeNull();
  });
});

describe("편집기 연결", () => {
  const editorHost = (host: Partial<StudioDeviceInputHost>): StudioDeviceInputHost => ({
    pressShortcut: () => undefined, currentTool: () => ({ tool: "draw", drawMode: "pen" }), armed: nothingArmed, otherToolActive: false,
    activate: () => undefined, activateHand: () => undefined, eyedropperActive: false, setEyedropperActive: () => undefined,
    setHandHeld: () => undefined, scrollBy: () => undefined, strokeActive: () => false, calculating: () => false,
    settings: defaultStudioAppSettings, onCanvas: () => false, createDrawingLayer: () => undefined,
    ...host,
  });

  it("검색에서 고른 단축키 명령을 편집기가 받고, 편집기를 떠나면 받지 않는다", () => {
    const pressed: string[] = [], createDrawingLayer = vi.fn(), activateHand = vi.fn();
    const host = editorHost({
      pressShortcut: (press, shortcuts) => { pressed.push(...Object.entries(shortcuts).filter(([, keys]) => keys === press.key).map(([id]) => id)); },
      createDrawingLayer, activateHand,
    });
    const stop = attachStudioDeviceInput(window, () => host);
    studioCommandKeys()?.("tool-eyedropper");
    studioCommandKeys()?.("new-layer");
    studioCommandKeys()?.("tool-hand");
    expect(pressed).toEqual(["tool-eyedropper"]);
    expect(createDrawingLayer).toHaveBeenCalledOnce();
    expect(activateHand).toHaveBeenCalledOnce();
    stop();
    expect(studioCommandKeys()).toBeNull();
  });

  it("도구 단축키를 누르고 있다가 떼면 쓰던 붓으로 돌아오고, 설정을 끄면 돌아오지 않는다", async () => {
    let drawMode: DrawMode = "pen";
    const settings = defaultStudioAppSettings();
    const host = editorHost({
      currentTool: () => ({ tool: "draw", drawMode }),
      activate: (_tool, mode) => { drawMode = mode ?? drawMode; },
      settings: () => settings,
    });
    const stop = attachStudioDeviceInput(window, () => host);
    const editor = (event: KeyboardEvent) => { if (event.code === "KeyE") drawMode = "eraser"; };
    window.addEventListener("keydown", editor);
    const holdEraser = async () => {
      document.body.dispatchEvent(key("keydown", "KeyE", { key: "e" }));
      expect(drawMode).toBe("eraser");
      const up = key("keyup", "KeyE", { key: "e" });
      Object.defineProperty(up, "timeStamp", { value: up.timeStamp + 700 });
      document.body.dispatchEvent(up);
      await frames();
    };
    await holdEraser();
    expect(drawMode).toBe("pen");
    settings.other.holdToolKeys = false;
    await holdEraser();
    expect(drawMode).toBe("eraser");
    window.removeEventListener("keydown", editor);
    stop();
  });

  it("다른 탭에서 바꾼 설정을 바로 따르고, 글자를 입력하는 동안에는 키를 그대로 넘긴다", () => {
    const log: string[] = [];
    const host = editorHost({
      pressShortcut: (_press, shortcuts) => { log.push(...Object.entries(shortcuts).filter(([, chord]) => chord).map(([action]) => action)); },
    });
    const stop = attachStudioDeviceInput(window, () => host);
    document.body.dispatchEvent(key("keydown", "F14"));
    document.body.dispatchEvent(key("keyup", "F14"));
    writeStudioDeviceInput({ buttons: { "key:F14": "redo" }, turns: {} });
    window.dispatchEvent(new StorageEvent("storage", { key: STUDIO_DEVICE_INPUT_STORAGE_KEY }));
    document.body.dispatchEvent(key("keydown", "F14"));
    document.body.dispatchEvent(key("keyup", "F14"));
    expect(log).toEqual(["undo", "redo"]);

    const name = document.body.appendChild(document.createElement("input"));
    name.focus();
    const typed = key("keydown", "F14");
    name.dispatchEvent(typed);
    expect(typed.defaultPrevented).toBe(false);
    const size = document.body.appendChild(document.createElement("input"));
    size.type = "range";
    size.focus();
    size.dispatchEvent(key("keydown", "F14"));
    expect(log).toEqual(["undo", "redo", "redo"]);
    stop();
    document.body.dispatchEvent(key("keydown", "F14"));
    expect(log).toHaveLength(3);
  });
});
