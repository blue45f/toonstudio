/** 기기 입력과 동작을 사람이 읽는 이름으로 바꾼다. */
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

import { studioShortcutActionName } from "../shortcuts/studio-shortcut-action-name";
import type {
  StudioDeviceActionId,
  StudioDeviceButton,
  StudioDeviceHoldId,
  StudioDeviceKnob,
  StudioDeviceStepId,
  StudioDeviceStick,
  StudioDeviceTurnId,
} from "./studio-device-input-settings";

export type StudioDeviceInputId = StudioDeviceButton | StudioDeviceStick | StudioDeviceKnob;
type Pick2 = (ko: string, en: string) => string;

/** 표준 게임패드의 단추 순서. 제조사마다 글자가 달라 자리를 먼저 적는다. */
const PAD_BUTTONS: readonly (readonly [string, string])[] = [
  ["아래 단추 (A · ✕)", "Bottom button (A · ✕)"],
  ["오른쪽 단추 (B · ○)", "Right button (B · ○)"],
  ["왼쪽 단추 (X · □)", "Left button (X · □)"],
  ["위쪽 단추 (Y · △)", "Top button (Y · △)"],
  ["왼쪽 어깨 (LB · L1)", "Left shoulder (LB · L1)"],
  ["오른쪽 어깨 (RB · R1)", "Right shoulder (RB · R1)"],
  ["왼쪽 방아쇠 (LT · L2)", "Left trigger (LT · L2)"],
  ["오른쪽 방아쇠 (RT · R2)", "Right trigger (RT · R2)"],
  ["가운데 왼쪽 단추", "Center left button"],
  ["가운데 오른쪽 단추", "Center right button"],
  ["왼쪽 스틱 누르기", "Left stick press"],
  ["오른쪽 스틱 누르기", "Right stick press"],
  ["방향 위", "D-pad up"],
  ["방향 아래", "D-pad down"],
  ["방향 왼쪽", "D-pad left"],
  ["방향 오른쪽", "D-pad right"],
  ["홈 단추", "Home button"],
];

const HOLDS: Readonly<Record<StudioDeviceHoldId, readonly [string, string]>> = {
  "hold-eraser": ["누르는 동안 지우개", "Eraser while held"],
  "hold-eyedropper": ["누르는 동안 스포이드", "Eyedropper while held"],
  "hold-hand": ["누르는 동안 화면 이동", "Pan while held"],
};
const STEPS: Readonly<Record<StudioDeviceStepId, readonly [string, string]>> = {
  "zoom-in": ["확대", "Zoom in"],
  "zoom-out": ["축소", "Zoom out"],
  "opacity-up": ["브러시 불투명도 높이기", "Brush opacity up"],
  "opacity-down": ["브러시 불투명도 낮추기", "Brush opacity down"],
};
export const STUDIO_DEVICE_TURN_NAMES: Readonly<Record<StudioDeviceTurnId, readonly [string, string]>> = {
  scroll: ["화면 옮기기", "Pan the view"],
  "brush-size": ["브러시 크기", "Brush size"],
  opacity: ["브러시 불투명도", "Brush opacity"],
  zoom: ["확대·축소", "Zoom"],
};

export function studioDeviceInputName(input: StudioDeviceInputId, bt: Pick2): string {
  const [kind, value = ""] = input.split(":") as [string, string | undefined];
  const name = (ko: string, en: string) => formatI18nTemplate(bt(ko, en), { name: value });
  if (kind === "key") return formatI18nTemplate(bt("{name} 키", "{name} key"), { name: value.replace(/^(?:Key|Digit)(?=.$)/u, "") });
  if (kind === "pad" && PAD_BUTTONS[Number(value)]) return bt(...(PAD_BUTTONS[Number(value)] as [string, string]));
  if (kind === "pad" || kind === "joy") return formatI18nTemplate(bt("{name}번 단추", "Button {name}"), { name: Number(value) + 1 });
  if (kind === "stick") return value === "left" ? bt("왼쪽 스틱", "Left stick") : bt("오른쪽 스틱", "Right stick");
  return kind === "note" ? name("MIDI 건반 {name}", "MIDI note {name}") : name("MIDI 노브 {name}", "MIDI knob {name}");
}

export function studioDeviceActionName(
  action: StudioDeviceActionId, t: (key: string, fallback?: string) => string, bt: Pick2,
): string {
  if (action in HOLDS) return bt(...(HOLDS[action as StudioDeviceHoldId] as [string, string]));
  if (action in STEPS) return bt(...(STEPS[action as StudioDeviceStepId] as [string, string]));
  return studioShortcutActionName(action as Exclude<StudioDeviceActionId, StudioDeviceHoldId | StudioDeviceStepId>, t, bt);
}
