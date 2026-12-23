/**
 * 발판 페달·매크로 패드·게임패드·MIDI 기기의 입력을 편집기 동작에 잇는 설정.
 *
 * 입력 이름은 기기가 보내는 신호 그대로다(`key:F13`, `pad:0`, `note:36`). 그래서 기종을 몰라도 눌러 보고 이을 수 있다.
 * `/devices`에서 바꾸고, 열려 있는 편집기는 저장소 알림을 받아 바로 따른다.
 */
import { readBrowserPreference, writeBrowserPreference, type StorageResolver } from "@/shared/lib/browser-preferences";

import { STUDIO_SHORTCUT_ACTIONS, type StudioShortcutActionId } from "../studio-app-settings";

/** 누르는 동안만 쓰는 도구. 떼면 쓰던 도구로 돌아온다. */
export const STUDIO_DEVICE_HOLDS = ["hold-eraser", "hold-eyedropper", "hold-hand"] as const;
/** 편집기에 고정 키로만 있어서 단축키 설정에는 없는 동작. */
export const STUDIO_DEVICE_STEPS = ["zoom-in", "zoom-out", "opacity-up", "opacity-down"] as const;
/** 스틱을 기울이거나 노브를 돌려 조절하는 것. */
export const STUDIO_DEVICE_TURNS = ["scroll", "brush-size", "opacity", "zoom"] as const;
/** 화면 이동은 스페이스 키를 누르는 동안에만 켜지는 도구라서 `hold-hand`로 고른다. */
export const STUDIO_DEVICE_SHORTCUTS = STUDIO_SHORTCUT_ACTIONS.filter(({ id }) => id !== "tool-hand");

export type StudioDeviceHoldId = (typeof STUDIO_DEVICE_HOLDS)[number];
export type StudioDeviceStepId = (typeof STUDIO_DEVICE_STEPS)[number];
export type StudioDeviceTurnId = (typeof STUDIO_DEVICE_TURNS)[number];
export type StudioDeviceActionId = StudioDeviceHoldId | StudioDeviceStepId | StudioShortcutActionId;

/** `pad`는 단추 자리가 정해진 표준 게임패드, `joy`는 그렇지 않은 기기다. */
export type StudioDeviceButton = `key:${string}` | `pad:${number}` | `joy:${number}` | `note:${number}`;
export type StudioDeviceStick = "stick:left" | "stick:right";
export type StudioDeviceKnob = `cc:${number}`;

export interface StudioDeviceInputSettings {
  readonly buttons: Readonly<Partial<Record<StudioDeviceButton, StudioDeviceActionId>>>;
  readonly turns: Readonly<Partial<Record<StudioDeviceStick | StudioDeviceKnob, StudioDeviceTurnId>>>;
}

export const DEFAULT_STUDIO_DEVICE_INPUT: StudioDeviceInputSettings = {
  buttons: {
    "key:F13": "hold-eraser",
    "key:F14": "undo",
    "key:F15": "hold-eyedropper",
    "pad:0": "undo",
    "pad:1": "redo",
    "pad:2": "hold-eyedropper",
    "pad:3": "flip-canvas",
    "pad:4": "brush-smaller",
    "pad:5": "brush-larger",
    "pad:6": "hold-hand",
    "pad:7": "hold-eraser",
    "pad:12": "zoom-in",
    "pad:13": "zoom-out",
  },
  turns: { "stick:left": "scroll", "stick:right": "brush-size" },
};

export const STUDIO_DEVICE_INPUT_STORAGE_KEY = "toonstudio.device-input.v1";

const ACTIONS: ReadonlySet<string> = new Set([
  ...STUDIO_DEVICE_HOLDS, ...STUDIO_DEVICE_STEPS, ...STUDIO_DEVICE_SHORTCUTS.map(({ id }) => id),
]);
const TURNS: ReadonlySet<string> = new Set(STUDIO_DEVICE_TURNS);
const BUTTON = /^(?:key:[A-Za-z0-9]{1,24}|(?:pad|joy):\d{1,2}|note:\d{1,3})$/u;
const TURN = /^(?:stick:(?:left|right)|cc:\d{1,3})$/u;
const MAX_INPUTS = 120;

const browserStorage: StorageResolver = () => (typeof window === "undefined" ? undefined : window.localStorage);

export const isStudioDeviceAction = (value: unknown): value is StudioDeviceActionId => ACTIONS.has(value as string);
export const isStudioDeviceTurn = (value: unknown): value is StudioDeviceTurnId => TURNS.has(value as string);

function kept<Value extends string>(
  source: unknown, input: RegExp, allowed: (value: unknown) => value is Value,
): Record<string, Value> {
  if (!source || typeof source !== "object") return {};
  return Object.fromEntries(Object.entries(source)
    .filter((entry): entry is [string, Value] => input.test(entry[0]) && allowed(entry[1]))
    .slice(0, MAX_INPUTS));
}

/** 저장한 적이 없거나 읽을 수 없으면 처음 설정이다. 없어진 동작이나 모르는 입력은 버린다. */
export function readStudioDeviceInput(resolveStorage: StorageResolver = browserStorage): StudioDeviceInputSettings {
  const saved = readBrowserPreference(resolveStorage, STUDIO_DEVICE_INPUT_STORAGE_KEY);
  if (saved === null) return DEFAULT_STUDIO_DEVICE_INPUT;
  try {
    const parsed = JSON.parse(saved) as { readonly buttons?: unknown; readonly turns?: unknown } | null;
    if (!parsed || typeof parsed !== "object") return DEFAULT_STUDIO_DEVICE_INPUT;
    return {
      buttons: kept(parsed.buttons, BUTTON, isStudioDeviceAction),
      turns: kept(parsed.turns, TURN, isStudioDeviceTurn),
    };
  } catch {
    return DEFAULT_STUDIO_DEVICE_INPUT;
  }
}

/** 저장하지 못하면 false. 열려 있는 편집기는 저장된 값만 읽으므로 이때는 이 페이지에만 남는다. */
export function writeStudioDeviceInput(
  settings: StudioDeviceInputSettings, resolveStorage: StorageResolver = browserStorage,
): boolean {
  return writeBrowserPreference(resolveStorage, STUDIO_DEVICE_INPUT_STORAGE_KEY, JSON.stringify(settings));
}

/** 다른 탭에서 설정이 바뀌면 알린다. 저장소를 통째로 비운 경우도 든다. */
export function subscribeStudioDeviceInput(view: Window, changed: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STUDIO_DEVICE_INPUT_STORAGE_KEY) changed();
  };
  view.addEventListener("storage", onStorage);
  return () => view.removeEventListener("storage", onStorage);
}

export function studioDeviceInputUsesMidi({ buttons, turns }: StudioDeviceInputSettings): boolean {
  return [...Object.keys(buttons), ...Object.keys(turns)].some((input) => /^(?:note|cc):/u.test(input));
}
