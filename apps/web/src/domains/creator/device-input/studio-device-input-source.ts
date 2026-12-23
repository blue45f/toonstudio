/** 키보드로 잡히는 기기, 게임패드, MIDI 기기의 신호를 읽어 «무엇이 눌렸는지»만 알린다. 무엇을 할지는 받는 쪽이 정한다. */
import type { StudioDeviceButton, StudioDeviceKnob, StudioDeviceStick } from "./studio-device-input-settings";

export interface StudioDeviceInputListener {
  readonly button: (input: StudioDeviceButton, pressed: boolean) => void;
  /** 기울인 동안 프레임마다 알린다. x는 오른쪽, y는 아래쪽이 양수이고 끝까지 기울이면 길이가 1이다. */
  readonly stick: (input: StudioDeviceStick, x: number, y: number, seconds: number) => void;
  /** 노브를 돌린 만큼. 기기가 보내는 0~127 값의 차이다. */
  readonly knob: (input: StudioDeviceKnob, steps: number) => void;
}

/** 스틱을 놓아도 남는 흔들림. 이보다 작은 기울기는 놓은 것으로 본다. */
const STICK_REST = 0.18;

/** `takes`가 받겠다고 한 키만 가로챈다. 창을 벗어나면 누르고 있던 키를 모두 뗀 것으로 알린다. */
export function listenStudioDeviceKeys(
  view: Window,
  takes: (input: `key:${string}`, event: KeyboardEvent) => boolean,
  button: StudioDeviceInputListener["button"],
): () => void {
  const held = new Set<StudioDeviceButton>();
  const releaseAll = () => {
    const inputs = [...held];
    held.clear();
    for (const input of inputs) button(input, false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const input = `key:${event.code || event.key}` as const;
    if (!held.has(input) && !takes(input, event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat || held.has(input)) return;
    held.add(input);
    button(input, true);
  };
  const onKeyUp = (event: KeyboardEvent) => {
    const input = `key:${event.code || event.key}` as const;
    if (held.delete(input)) button(input, false);
  };
  const onVisibility = () => { if (view.document.hidden) releaseAll(); };
  view.addEventListener("keydown", onKeyDown, true);
  view.addEventListener("keyup", onKeyUp, true);
  view.addEventListener("blur", releaseAll);
  view.document.addEventListener("visibilitychange", onVisibility);
  return () => {
    view.removeEventListener("keydown", onKeyDown, true);
    view.removeEventListener("keyup", onKeyUp, true);
    view.removeEventListener("blur", releaseAll);
    view.document.removeEventListener("visibilitychange", onVisibility);
    releaseAll();
  };
}

/** 브라우저는 단추를 한 번 눌러야 게임패드를 보여 준다. 연결된 동안에만 프레임마다 읽고, 다른 창을 쓰는 동안에는 읽지 않는다. */
export function listenStudioGamepads(
  view: Window,
  { button, stick }: Pick<StudioDeviceInputListener, "button" | "stick">,
  connected: (names: readonly string[]) => void = () => undefined,
): () => void {
  const held = new Map<string, StudioDeviceButton>();
  let frame = 0;
  let readAt = 0;
  let shown = "";
  const pads = () => [...(view.navigator.getGamepads?.() ?? [])].filter((pad): pad is Gamepad => pad?.connected === true);
  const releaseAll = () => {
    const inputs = [...held.values()];
    held.clear();
    for (const input of inputs) button(input, false);
  };
  const lean = (input: StudioDeviceStick, x = 0, y = 0, seconds: number) => {
    const length = Math.hypot(x, y);
    if (!(length > STICK_REST)) return;
    const reach = Math.min(1, (length - STICK_REST) / (1 - STICK_REST)) / length;
    stick(input, x * reach, y * reach, seconds);
  };
  const read = (now: number) => {
    frame = 0;
    const current = pads();
    const names = current.map(({ id }) => id.replace(/\s*\(.*$/u, "").trim() || id);
    if (names.join("\n") !== shown) {
      shown = names.join("\n");
      connected(names);
    }
    if (current.length === 0) { releaseAll(); return; }
    const seconds = Math.min(0.1, Math.max(0, (now - readAt) / 1000));
    readAt = now;
    if (!view.document.hasFocus()) releaseAll();
    else for (const pad of current) {
      const standard = pad.mapping === "standard";
      pad.buttons.forEach(({ pressed }, index) => {
        const key = `${pad.index}:${index}`;
        if (pressed === held.has(key)) return;
        const input: StudioDeviceButton = `${standard ? "pad" : "joy"}:${index}`;
        if (pressed) held.set(key, input);
        else held.delete(key);
        button(input, pressed);
      });
      // 자리가 정해지지 않은 기기는 가만히 있어도 축 값이 끝에 가 있는 일이 있어 스틱으로 읽지 않는다.
      if (!standard) continue;
      lean("stick:left", pad.axes[0], pad.axes[1], seconds);
      lean("stick:right", pad.axes[2], pad.axes[3], seconds);
    }
    frame = view.requestAnimationFrame(read);
  };
  const wake = () => { if (frame === 0) frame = view.requestAnimationFrame(read); };
  view.addEventListener("gamepadconnected", wake);
  view.addEventListener("gamepaddisconnected", wake);
  wake();
  return () => {
    view.removeEventListener("gamepadconnected", wake);
    view.removeEventListener("gamepaddisconnected", wake);
    if (frame !== 0) view.cancelAnimationFrame(frame);
    releaseAll();
  };
}

export const studioMidiSupported = (view: Window): boolean => typeof view.navigator.requestMIDIAccess === "function";

/** 전에 허락했는지. 편집기는 이때만 스스로 연결해서, 원고를 여는 순간 권한 창이 뜨지 않게 한다. */
export async function studioMidiAllowed(view: Window): Promise<boolean> {
  try {
    const { state } = await view.navigator.permissions.query({ name: "midi" as PermissionName });
    return state === "granted";
  } catch {
    return false;
  }
}

/** 브라우저가 권한을 물을 수 있다. 거절하면 예외가 난다. */
export async function listenStudioMidi(
  view: Window,
  { button, knob }: Pick<StudioDeviceInputListener, "button" | "knob">,
  connected: (names: readonly string[]) => void = () => undefined,
): Promise<() => void> {
  const access = await view.navigator.requestMIDIAccess();
  const values = new Map<string, number>();
  const onMessage = (event: Event) => {
    const [status = 0, number = 0, value = 0] = (event as MIDIMessageEvent).data ?? [];
    const kind = status & 0xf0;
    if (!view.document.hasFocus()) return;
    if (kind === 0x90 || kind === 0x80) button(`note:${number}`, kind === 0x90 && value > 0);
    if (kind !== 0xb0) return;
    const source = `${status}:${number}`;
    const before = values.get(source);
    values.set(source, value);
    if (before !== undefined && value !== before) knob(`cc:${number}`, value - before);
  };
  const inputs = () => [...access.inputs.values()].filter(({ state }) => state === "connected");
  const attach = () => {
    for (const input of inputs()) input.addEventListener("midimessage", onMessage);
    connected(inputs().map(({ name }) => name ?? "MIDI"));
  };
  access.addEventListener("statechange", attach);
  attach();
  return () => {
    access.removeEventListener("statechange", attach);
    for (const input of access.inputs.values()) input.removeEventListener("midimessage", onMessage);
  };
}
