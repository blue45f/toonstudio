/**
 * 3스위치 USB · 블루투스 풋 페달 클러치 어댑터 (`F13~F24` · Space 포함 사용자 키).
 *
 * - press 시점에 활성 클러치가 없으면 `currentTool`을 `baseTool`로 스냅샷하고,
 *   해당 스위치의 `action`을 `pressedEntries`에 고정 기록해 프리셋 전환 중 키 고착을 원천 차단한다.
 * - 스포이드 클러치 해제 시 `activate-tool`로 안전 복귀하며(지우개 유지 중이면 `eraser`, 아니면 `baseTool`),
 *   스포이드 홀드 중 지우개를 떼어도 스포이드를 덮어쓰지 않는다.
 * - `blur` / `visibilitychange` / `disconnect` 복귀 시 단일 `activate-tool(baseTool)`만 발행한다.
 */

import type { StudioHardwareCommand, StudioHardwareToolId } from "../hardware-command-bus";

import type {
  PeripheralActionMap,
  PeripheralCommandMapOptions,
  PeripheralStudioActionId,
  PeripheralStudioActionMeta,
} from "./peripheral-bus-adapters";

export type FootPedalSwitchId = "pedal-left" | "pedal-middle" | "pedal-right";
export type FootPedalKeymap = Readonly<Record<FootPedalSwitchId, string>>;

const FOOT_PEDAL_SWITCH_IDS: readonly FootPedalSwitchId[] = Object.freeze([
  "pedal-left",
  "pedal-middle",
  "pedal-right",
]);
const VALID_STUDIO_TOOLS: ReadonlySet<string> = new Set(["select", "pen", "eraser"]);

export const DEFAULT_FOOT_PEDAL_KEYMAP: FootPedalKeymap = Object.freeze({
  "pedal-left": "F13",
  "pedal-middle": "F14",
  "pedal-right": "F15",
});

export interface FootPedalPressedEntry {
  readonly switchId: FootPedalSwitchId;
  readonly action: PeripheralStudioActionId;
}

export interface FootPedalClutchState {
  readonly baseTool: StudioHardwareToolId;
  readonly activeTool: StudioHardwareToolId;
  readonly eyedropperClutchActive: boolean;
  readonly voiceDirectorPttActive: boolean;
  readonly canvasFlippedX: boolean;
  readonly pressedEntries: readonly FootPedalPressedEntry[];
  readonly pressedSwitches: readonly FootPedalSwitchId[];
  readonly lastReleaseReason: "keyup" | "blur" | "disconnect" | "visibilitychange" | "manual" | null;
}

export interface FootPedalTransitionResult {
  readonly state: FootPedalClutchState;
  readonly handled: boolean;
  readonly switchId: FootPedalSwitchId | null;
  readonly emittedCommands: readonly StudioHardwareCommand[];
  readonly summaryKo: string;
}

export interface FootPedalKeymapUpdateResult {
  readonly accepted: boolean;
  readonly keymap: FootPedalKeymap;
  readonly summaryKo: string;
}

export interface FootPedalActionDeps {
  readonly isValidAction: (action: unknown) => action is PeripheralStudioActionId;
  readonly actionMetaMap: Readonly<Record<PeripheralStudioActionId, PeripheralStudioActionMeta>>;
  readonly mapActionToCommand: (
    action: PeripheralStudioActionId,
    source: "companion-bridge",
    options?: PeripheralCommandMapOptions,
  ) => StudioHardwareCommand | null;
}

function normalizePedalKeyToken(rawKey: string): string {
  if (rawKey === " ") return " ";
  return rawKey.trim().toUpperCase();
}

export function createFootPedalClutchState(baseTool: StudioHardwareToolId = "pen"): FootPedalClutchState {
  const safeTool: StudioHardwareToolId = VALID_STUDIO_TOOLS.has(baseTool) ? baseTool : "pen";
  return Object.freeze({
    baseTool: safeTool,
    activeTool: safeTool,
    eyedropperClutchActive: false,
    voiceDirectorPttActive: false,
    canvasFlippedX: false,
    pressedEntries: Object.freeze([]),
    pressedSwitches: Object.freeze([]),
    lastReleaseReason: null,
  });
}

/** 페달 키 입력을 스위치 ID로 해석한다. Space(`" "`) 키를 trim으로 지우지 않는다. */
export function resolveFootPedalSwitchByKey(
  keyOrCode: string,
  keymap: FootPedalKeymap = DEFAULT_FOOT_PEDAL_KEYMAP,
): FootPedalSwitchId | null {
  if (typeof keyOrCode !== "string") return null;
  const normalized = normalizePedalKeyToken(keyOrCode);
  if (normalized.length === 0) return null;
  for (const switchId of FOOT_PEDAL_SWITCH_IDS) {
    if (normalizePedalKeyToken(keymap[switchId]) === normalized) {
      return switchId;
    }
  }
  return null;
}

/** 풋 페달 키맵을 변경할 때 빈 키와 다른 페달과의 중복 키 바인딩을 거부한다. */
export function updateFootPedalKeymap(
  current: FootPedalKeymap,
  switchId: FootPedalSwitchId,
  rawKey: string,
): FootPedalKeymapUpdateResult {
  if (!FOOT_PEDAL_SWITCH_IDS.includes(switchId) || typeof rawKey !== "string") {
    return Object.freeze({ accepted: false, keymap: current, summaryKo: "유효하지 않은 페달 키 지정입니다." });
  }
  const normalized = normalizePedalKeyToken(rawKey);
  if (normalized.length === 0) {
    return Object.freeze({ accepted: false, keymap: current, summaryKo: "빈 키는 지정할 수 없습니다." });
  }
  for (const otherId of FOOT_PEDAL_SWITCH_IDS) {
    if (otherId !== switchId && normalizePedalKeyToken(current[otherId]) === normalized) {
      return Object.freeze({
        accepted: false,
        keymap: current,
        summaryKo: `키(${normalized === " " ? "Space" : normalized})가 이미 다른 페달에 중복 지정되어 있습니다.`,
      });
    }
  }
  const nextKeymap: FootPedalKeymap = Object.freeze({
    ...current,
    [switchId]: rawKey === " " ? " " : rawKey.trim(),
  });
  return Object.freeze({
    accepted: true,
    keymap: nextKeymap,
    summaryKo: `${switchId} 키를 ${normalized === " " ? "Space" : normalized}(으)로 저장했습니다.`,
  });
}

export function transitionFootPedalPress(
  state: FootPedalClutchState,
  switchId: FootPedalSwitchId,
  bindings: PeripheralActionMap,
  deps: FootPedalActionDeps,
  options?: { readonly repeat?: boolean; readonly currentTool?: StudioHardwareToolId },
): FootPedalTransitionResult {
  if (options?.repeat || state.pressedEntries.some((entry) => entry.switchId === switchId)) {
    return Object.freeze({
      state,
      handled: false,
      switchId,
      emittedCommands: Object.freeze([]),
      summaryKo: "홀드 유지 중 (중복 입력 무시)",
    });
  }

  const action = Object.hasOwn(bindings, switchId) ? bindings[switchId] : undefined;
  if (!deps.isValidAction(action)) {
    return Object.freeze({
      state,
      handled: false,
      switchId,
      emittedCommands: Object.freeze([]),
      summaryKo: "미등록 페달 액션이 무시되었습니다.",
    });
  }

  const hasAnyActiveClutch =
    state.pressedEntries.length > 0 || state.eyedropperClutchActive || state.activeTool !== state.baseTool;
  const snappedBaseTool: StudioHardwareToolId =
    !hasAnyActiveClutch && options?.currentTool && VALID_STUDIO_TOOLS.has(options.currentTool)
      ? options.currentTool
      : state.baseTool;
  let activeTool: StudioHardwareToolId = !hasAnyActiveClutch ? snappedBaseTool : state.activeTool;

  const pressedEntries = Object.freeze([
    ...state.pressedEntries,
    Object.freeze({ switchId, action }),
  ]);
  const pressedSwitches = Object.freeze(pressedEntries.map((entry) => entry.switchId));
  const emitted: StudioHardwareCommand[] = [];
  let eyedropperClutchActive = state.eyedropperClutchActive;
  let voiceDirectorPttActive = state.voiceDirectorPttActive;
  let canvasFlippedX = state.canvasFlippedX;

  if (action === "toggle-eraser") {
    activeTool = "eraser";
    emitted.push(Object.freeze({ kind: "activate-tool", tool: "eraser", source: "companion-bridge" }));
  } else if (action === "eyedropper-clutch") {
    eyedropperClutchActive = true;
    emitted.push(Object.freeze({ kind: "activate-eyedropper", source: "companion-bridge" }));
  } else if (action === "voice-director-ptt") {
    voiceDirectorPttActive = true;
  } else if (action === "canvas-flip-x") {
    canvasFlippedX = !canvasFlippedX;
  } else {
    const cmd = deps.mapActionToCommand(action, "companion-bridge", {
      currentTool: activeTool,
      baseTool: snappedBaseTool,
    });
    if (cmd) emitted.push(cmd);
  }

  return Object.freeze({
    state: Object.freeze({
      ...state,
      baseTool: snappedBaseTool,
      activeTool,
      eyedropperClutchActive,
      voiceDirectorPttActive,
      canvasFlippedX,
      pressedEntries,
      pressedSwitches,
    }),
    handled: true,
    switchId,
    emittedCommands: Object.freeze(emitted),
    summaryKo: `${deps.actionMetaMap[action].shortLabelKo} 시작`,
  });
}

export function transitionFootPedalRelease(
  state: FootPedalClutchState,
  switchId: FootPedalSwitchId,
  actionMetaMap: Readonly<Record<PeripheralStudioActionId, PeripheralStudioActionMeta>>,
): FootPedalTransitionResult {
  const capturedEntry = state.pressedEntries.find((entry) => entry.switchId === switchId);
  if (!capturedEntry) {
    return Object.freeze({
      state,
      handled: false,
      switchId,
      emittedCommands: Object.freeze([]),
      summaryKo: "이미 해제된 페달",
    });
  }

  const remainingEntries = Object.freeze(state.pressedEntries.filter((entry) => entry.switchId !== switchId));
  const remainingSwitches = Object.freeze(remainingEntries.map((entry) => entry.switchId));
  const capturedAction = capturedEntry.action;

  const stillHoldingEraser = remainingEntries.some((entry) => entry.action === "toggle-eraser");
  const stillHoldingEyedropper = remainingEntries.some((entry) => entry.action === "eyedropper-clutch");
  const stillHoldingVoicePtt = remainingEntries.some((entry) => entry.action === "voice-director-ptt");

  const emitted: StudioHardwareCommand[] = [];
  let activeTool = state.activeTool;
  let eyedropperClutchActive = state.eyedropperClutchActive;
  let voiceDirectorPttActive = state.voiceDirectorPttActive;

  if (capturedAction === "toggle-eraser") {
    if (!stillHoldingEraser && activeTool === "eraser") {
      activeTool = state.baseTool;
      if (!stillHoldingEyedropper && !eyedropperClutchActive) {
        emitted.push(Object.freeze({ kind: "activate-tool", tool: state.baseTool, source: "companion-bridge" }));
      }
    }
  } else if (capturedAction === "eyedropper-clutch") {
    if (!stillHoldingEyedropper && eyedropperClutchActive) {
      eyedropperClutchActive = false;
      const restoreTool: StudioHardwareToolId = stillHoldingEraser ? "eraser" : state.baseTool;
      activeTool = restoreTool;
      emitted.push(Object.freeze({ kind: "activate-tool", tool: restoreTool, source: "companion-bridge" }));
    }
  } else if (capturedAction === "voice-director-ptt") {
    voiceDirectorPttActive = stillHoldingVoicePtt;
  }

  return Object.freeze({
    state: Object.freeze({
      ...state,
      activeTool,
      eyedropperClutchActive,
      voiceDirectorPttActive,
      pressedEntries: remainingEntries,
      pressedSwitches: remainingSwitches,
      lastReleaseReason: "keyup",
    }),
    handled: true,
    switchId,
    emittedCommands: Object.freeze(emitted),
    summaryKo: `${actionMetaMap[capturedAction].shortLabelKo} 해제 · 원래 도구 복귀`,
  });
}

/**
 * 창 포커스 이탈(`blur`), 탭 숨김(`visibilitychange`), USB 분리(`disconnect`) 시
 * 눌려 있던 모든 페달 클러치를 즉시 강제 복귀하며, 단일 `activate-tool(baseTool)`만 발행한다.
 */
export function releaseAllFootPedalClutches(
  state: FootPedalClutchState,
  reason: "blur" | "disconnect" | "visibilitychange" | "manual",
): FootPedalTransitionResult {
  const hadActiveClutch =
    state.pressedEntries.length > 0 ||
    state.activeTool !== state.baseTool ||
    state.eyedropperClutchActive ||
    state.voiceDirectorPttActive;

  if (!hadActiveClutch) {
    return Object.freeze({
      state,
      handled: false,
      switchId: null,
      emittedCommands: Object.freeze([]),
      summaryKo: "고착된 페달 없음",
    });
  }

  const emitted: StudioHardwareCommand[] = [];
  if (state.activeTool !== state.baseTool || state.eyedropperClutchActive) {
    emitted.push(Object.freeze({ kind: "activate-tool", tool: state.baseTool, source: "companion-bridge" }));
  }

  return Object.freeze({
    state: Object.freeze({
      ...state,
      activeTool: state.baseTool,
      eyedropperClutchActive: false,
      voiceDirectorPttActive: false,
      pressedEntries: Object.freeze([]),
      pressedSwitches: Object.freeze([]),
      lastReleaseReason: reason,
    }),
    handled: true,
    switchId: null,
    emittedCommands: Object.freeze(emitted),
    summaryKo: `안전 복귀 완료 (${reason === "blur" ? "창 포커스 이탈" : reason === "disconnect" ? "장치 연결 해제" : "클러치 초기화"})`,
  });
}
