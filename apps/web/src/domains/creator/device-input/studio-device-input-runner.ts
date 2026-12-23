/** 기기 입력을 설정에 적힌 편집기 동작으로 바꿔 실행한다. */
import type { StudioShortcutActionId } from "../studio-app-settings";
import {
  STUDIO_DEVICE_HOLDS,
  type StudioDeviceActionId,
  type StudioDeviceButton,
  type StudioDeviceHoldId,
  type StudioDeviceInputSettings,
  type StudioDeviceStepId,
  type StudioDeviceTurnId,
} from "./studio-device-input-settings";
import type { StudioDeviceInputListener } from "./studio-device-input-source";

export interface StudioDeviceInputEditor {
  /** 그 동작의 단축키를 누른 것과 똑같이 실행한다. */
  readonly run: (action: StudioShortcutActionId | StudioDeviceStepId) => void;
  /** 도구를 바꾸고, 쓰던 도구로 되돌리는 함수를 돌려준다. */
  readonly hold: (tool: StudioDeviceHoldId) => () => void;
  readonly scrollBy: (x: number, y: number) => void;
  readonly strokeActive: () => boolean;
}

/** 누르고 있으면 되풀이하는 동작. */
const REPEATS: ReadonlySet<StudioDeviceActionId> = new Set([
  "undo", "redo", "brush-larger", "brush-smaller", "zoom-in", "zoom-out", "opacity-up", "opacity-down",
]);
const REPEAT_AFTER_MS = 420;
const REPEAT_EVERY_MS = 110;
/** 한 프레임에 누른 시간으로 치는 최대치. 되돌리기가 화면을 잠깐 멈춘 동안에는 뗀 신호가 늦게 와서 그 시간을 빼야 한 번 더 실행되지 않는다. */
const MAX_HELD_PER_FRAME_MS = 100;

/** 끝까지 기울였을 때의 빠르기. 화면 이동은 1초에 가는 px, 나머지는 1초에 바꾸는 단계 수다. */
const STICK_SPEED: Readonly<Record<StudioDeviceTurnId, number>> = { scroll: 1600, "brush-size": 24, opacity: 10, zoom: 8 };
/** 노브 한 칸에 움직이는 화면 px. */
const KNOB_SCROLL_PX = 40;
/** 한 번에 몰아서 온 값으로 편집기가 멈추지 않게 한다. */
const MAX_STEPS_AT_ONCE = 12;

const STEPS: Readonly<Record<Exclude<StudioDeviceTurnId, "scroll">, readonly [StudioShortcutActionId | StudioDeviceStepId, StudioShortcutActionId | StudioDeviceStepId]>> = {
  "brush-size": ["brush-larger", "brush-smaller"],
  opacity: ["opacity-up", "opacity-down"],
  zoom: ["zoom-in", "zoom-out"],
};

const isHold = (action: StudioDeviceActionId): action is StudioDeviceHoldId =>
  (STUDIO_DEVICE_HOLDS as readonly string[]).includes(action);

interface HeldTool { wanted: boolean; restore?: () => void }

export function createStudioDeviceInputRunner({ settings, editor, accepts, view }: {
  readonly settings: () => StudioDeviceInputSettings;
  readonly editor: StudioDeviceInputEditor;
  /** 글자를 입력하거나 창이 열려 있으면 false. 이때 누른 것은 원고에 쓰지 않는다. */
  readonly accepts: () => boolean;
  readonly view: Window;
}): StudioDeviceInputListener & { readonly stop: () => void } {
  const held = new Map<StudioDeviceButton, HeldTool>();
  const repeats = new Map<StudioDeviceButton, { readonly action: Exclude<StudioDeviceActionId, StudioDeviceHoldId>; wait: number }>();
  const waiting: (() => void)[] = [];
  const leftover = new Map<string, number>();
  let frame = 0;
  let repeatFrame = 0;
  let repeatedAt = 0;

  // 획을 긋는 도중에 도구를 바꾸거나 되돌리면 그 획이 사라진다. 펜을 뗀 뒤에 누른 차례대로 실행한다.
  const flush = () => {
    frame = 0;
    while (waiting.length > 0 && !editor.strokeActive()) waiting.shift()?.();
    if (waiting.length > 0) frame = view.requestAnimationFrame(flush);
  };
  const afterStroke = (work: () => void) => {
    waiting.push(work);
    if (frame === 0) flush();
  };

  const repeat = (now: number) => {
    const held = Math.min(MAX_HELD_PER_FRAME_MS, now - repeatedAt);
    repeatedAt = now;
    for (const waitingRepeat of repeats.values()) {
      waitingRepeat.wait -= held;
      if (waitingRepeat.wait > 0) continue;
      waitingRepeat.wait = REPEAT_EVERY_MS;
      if (!editor.strokeActive() && accepts()) editor.run(waitingRepeat.action);
    }
    repeatFrame = repeats.size > 0 ? view.requestAnimationFrame(repeat) : 0;
  };
  const step = (turn: Exclude<StudioDeviceTurnId, "scroll">, amount: number) => {
    const action = STEPS[turn][amount > 0 ? 0 : 1];
    for (let left = Math.min(MAX_STEPS_AT_ONCE, Math.abs(amount)); left > 0; left -= 1) editor.run(action);
  };

  const press = (input: StudioDeviceButton) => {
    const action = settings().buttons[input];
    if (!action || !accepts()) return;
    if (isHold(action)) {
      const tool: HeldTool = { wanted: true };
      held.set(input, tool);
      afterStroke(() => { if (tool.wanted && accepts()) tool.restore = editor.hold(action); });
      return;
    }
    afterStroke(() => { if (accepts()) editor.run(action); });
    if (!REPEATS.has(action)) return;
    repeats.set(input, { action, wait: REPEAT_AFTER_MS });
    if (repeatFrame !== 0) return;
    repeatedAt = view.performance.now();
    repeatFrame = view.requestAnimationFrame(repeat);
  };
  const release = (input: StudioDeviceButton) => {
    repeats.delete(input);
    const tool = held.get(input);
    if (!tool) return;
    held.delete(input);
    tool.wanted = false;
    // 빨리 뗐을 때도 바꾼 도구가 화면에 반영된 다음에 되돌린다.
    afterStroke(() => { view.requestAnimationFrame(() => tool.restore?.()); });
  };

  return {
    button: (input, pressed) => { if (pressed) press(input); else release(input); },
    stick: (input, x, y, seconds) => {
      const turn = settings().turns[input];
      if (!turn || editor.strokeActive() || !accepts()) return;
      // 살짝 기울이면 천천히, 끝까지 기울이면 빠르게.
      const distance = STICK_SPEED[turn] * Math.hypot(x, y) * seconds;
      if (turn === "scroll") { editor.scrollBy(x * distance, y * distance); return; }
      const total = (leftover.get(input) ?? 0) - y * distance;
      const whole = Math.trunc(total);
      leftover.set(input, total - whole);
      if (whole !== 0) step(turn, whole);
    },
    knob: (input, steps) => {
      const turn = settings().turns[input];
      if (!turn || editor.strokeActive() || !accepts()) return;
      if (turn === "scroll") editor.scrollBy(0, steps * KNOB_SCROLL_PX);
      else step(turn, steps);
    },
    stop: () => {
      repeats.clear();
      view.cancelAnimationFrame(repeatFrame);
      view.cancelAnimationFrame(frame);
      waiting.length = 0;
      for (const { restore } of held.values()) restore?.();
      held.clear();
    },
  };
}
