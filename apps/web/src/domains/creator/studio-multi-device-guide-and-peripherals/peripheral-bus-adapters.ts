/**
 * 보조 기기 5종 주변기기 버스 어댑터 · 충돌 방지 액션 매퍼 · 프리셋 엔진.
 *
 * - null-prototype 액션 메타 맵 + `Object.hasOwn` 가드로 프로토타입 체인 조회·미등록 액션 크래시를 차단한다.
 * - QR 팔레트/조명 리모컨은 필수 세션 바인딩 + 단조 `seq` 재전송 차단 + `light-angle` 비회전(`busCommand: null`)을 적용한다.
 * - 3스위치 풋 페달 클러치는 press 시점 액션을 고정 기록해 프리셋 전환 중 키 고착을 원천 차단하고,
 *   스포이드 해제·blur 복귀 시 단일 `activate-tool`로 안전하게 원복한다.
 */

import {
  dispatchStudioHardwareCommand,
  type HardwareCommandSource,
  type StudioHardwareCommand,
  type StudioHardwareDispatchResult,
  type StudioHardwareToolId,
} from "../hardware-command-bus";

import {
  transitionFootPedalPress,
  transitionFootPedalRelease,
  type FootPedalClutchState,
  type FootPedalSwitchId,
  type FootPedalTransitionResult,
} from "./foot-pedal-clutch-adapter";
import {
  clampFinite,
  isQrPhonePairedSessionActive,
  isQrPhoneSessionExpired,
  roundFinite,
  type QrPhoneCommandResult,
  type QrPhonePairingSession,
  type QrPhoneRemoteEvent,
} from "./peripheral-url-and-qr";

export {
  ALLOWED_STUDIO_HOSTS,
  DEFAULT_TRUSTED_STUDIO_ORIGIN,
  QR_PAIRED_SESSION_LIFETIME_MS,
  QR_PAIRING_TTL_SECONDS,
  QR_REMOTE_CHANNEL_NAME,
  clampFinite,
  completeQrPhonePairingHandshake,
  createQrPhonePairingSession,
  isQrPhonePairedSessionActive,
  isQrPhoneSessionExpired,
  roundFinite,
  sanitizeTrustedStudioOrigin,
  type QrLightAnglePayload,
  type QrOklchSwatchPayload,
  type QrPhoneCommandResult,
  type QrPhonePairingSession,
  type QrPhoneRemoteEvent,
  type QrQuickActionPayload,
} from "./peripheral-url-and-qr";

// === 0. 공통 액션 카탈로그 · 프로토타입 안전 충돌 방지 매퍼 · 프리셋 ===

export type PeripheralStudioActionId =
  | "undo"
  | "redo"
  | "brush-size-up"
  | "brush-size-down"
  | "toggle-eraser"
  | "eyedropper-clutch"
  | "canvas-flip-x"
  | "voice-director-ptt"
  | "next-panel";

export type PeripheralControlSlotId =
  | "pedal-left"
  | "pedal-middle"
  | "pedal-right"
  | "dial-cw"
  | "dial-ccw"
  | "pad-a"
  | "pad-b"
  | "pad-rb";

export type PeripheralPresetId =
  | "webtoon-inking"
  | "coloring-background"
  | "one-hand-accessibility";

export type PeripheralActionMap = Readonly<Record<PeripheralControlSlotId, PeripheralStudioActionId>>;

export interface PeripheralStudioActionMeta {
  readonly id: PeripheralStudioActionId;
  readonly labelKo: string;
  readonly shortLabelKo: string;
  readonly supportsHoldClutch: boolean;
}

const VALID_CONTROL_SLOTS: readonly PeripheralControlSlotId[] = Object.freeze([
  "pedal-left",
  "pedal-middle",
  "pedal-right",
  "dial-cw",
  "dial-ccw",
  "pad-a",
  "pad-b",
  "pad-rb",
]);

const VALID_CONTROL_SLOT_SET: ReadonlySet<string> = new Set(VALID_CONTROL_SLOTS);
const VALID_STUDIO_TOOLS: ReadonlySet<string> = new Set(["select", "pen", "eraser"]);

export const PERIPHERAL_STUDIO_ACTIONS: readonly PeripheralStudioActionMeta[] = Object.freeze([
  Object.freeze({ id: "undo", labelKo: "실행 취소 (Undo)", shortLabelKo: "실행 취소", supportsHoldClutch: false }),
  Object.freeze({ id: "redo", labelKo: "다시 실행 (Redo)", shortLabelKo: "다시 실행", supportsHoldClutch: false }),
  Object.freeze({ id: "brush-size-up", labelKo: "브러시 크기 키우기", shortLabelKo: "브러시 +", supportsHoldClutch: false }),
  Object.freeze({ id: "brush-size-down", labelKo: "브러시 크기 줄이기", shortLabelKo: "브러시 -", supportsHoldClutch: false }),
  Object.freeze({ id: "toggle-eraser", labelKo: "지우개 임시 전환", shortLabelKo: "지우개 클러치", supportsHoldClutch: true }),
  Object.freeze({ id: "eyedropper-clutch", labelKo: "스포이드 임시 전환", shortLabelKo: "스포이드 클러치", supportsHoldClutch: true }),
  Object.freeze({ id: "canvas-flip-x", labelKo: "캔버스 좌우 반전", shortLabelKo: "좌우 반전", supportsHoldClutch: false }),
  Object.freeze({ id: "voice-director-ptt", labelKo: "음성 디렉터 말하기(누른 동안)", shortLabelKo: "음성 디렉터", supportsHoldClutch: true }),
  Object.freeze({ id: "next-panel", labelKo: "다음 컷으로 이동", shortLabelKo: "다음 컷", supportsHoldClutch: false }),
]);

/** null-prototype 액션 메타 사전 — `constructor` / `__proto__` 프로토타입 체인 조회를 차단한다. */
export const PERIPHERAL_ACTION_META_MAP: Readonly<Record<PeripheralStudioActionId, PeripheralStudioActionMeta>> =
  Object.freeze(
    Object.assign(
      Object.create(null) as Record<PeripheralStudioActionId, PeripheralStudioActionMeta>,
      Object.fromEntries(PERIPHERAL_STUDIO_ACTIONS.map((item) => [item.id, item])),
    ),
  );

export function isValidPeripheralStudioAction(action: unknown): action is PeripheralStudioActionId {
  return typeof action === "string" && Object.hasOwn(PERIPHERAL_ACTION_META_MAP, action);
}

export function isValidPeripheralControlSlot(slotId: unknown): slotId is PeripheralControlSlotId {
  return typeof slotId === "string" && VALID_CONTROL_SLOT_SET.has(slotId);
}

export interface PeripheralPresetDefinition {
  readonly id: PeripheralPresetId;
  readonly labelKo: string;
  readonly summaryKo: string;
  readonly bindings: PeripheralActionMap;
}

export const PERIPHERAL_KEYMAP_PRESETS: Readonly<Record<PeripheralPresetId, PeripheralPresetDefinition>> = Object.freeze({
  "webtoon-inking": Object.freeze({
    id: "webtoon-inking",
    labelKo: "웹툰 선화 기본",
    summaryKo: "왼발 지우개 홀드 · 가운데 실행 취소 · 오른발 음성 디렉터 · 다이얼 브러시 굵기",
    bindings: Object.freeze({
      "pedal-left": "toggle-eraser",
      "pedal-middle": "undo",
      "pedal-right": "voice-director-ptt",
      "dial-cw": "brush-size-up",
      "dial-ccw": "brush-size-down",
      "pad-a": "canvas-flip-x",
      "pad-b": "redo",
      "pad-rb": "next-panel",
    }),
  }),
  "coloring-background": Object.freeze({
    id: "coloring-background",
    labelKo: "채색·배경 집중",
    summaryKo: "왼발 스포이드 홀드 · 가운데 좌우 반전 · 오른발 실행 취소 · 다이얼 브러시 크기",
    bindings: Object.freeze({
      "pedal-left": "eyedropper-clutch",
      "pedal-middle": "canvas-flip-x",
      "pedal-right": "undo",
      "dial-cw": "brush-size-up",
      "dial-ccw": "brush-size-down",
      "pad-a": "toggle-eraser",
      "pad-b": "redo",
      "pad-rb": "next-panel",
    }),
  }),
  "one-hand-accessibility": Object.freeze({
    id: "one-hand-accessibility",
    labelKo: "한 손 접근성",
    summaryKo: "왼손 없이 발과 다이얼만으로 스포이드·실행 취소·음성 디렉터·컷 이동 처리",
    bindings: Object.freeze({
      "pedal-left": "eyedropper-clutch",
      "pedal-middle": "undo",
      "pedal-right": "voice-director-ptt",
      "dial-cw": "brush-size-up",
      "dial-ccw": "brush-size-down",
      "pad-a": "toggle-eraser",
      "pad-b": "next-panel",
      "pad-rb": "canvas-flip-x",
    }),
  }),
});

export interface BindingAssignmentResult {
  readonly nextBindings: PeripheralActionMap;
  readonly conflictResolved: boolean;
  readonly swappedSlotId: PeripheralControlSlotId | null;
  readonly summaryKo: string;
}

/** 충돌 없이 슬롯에 액션을 배정한다. 미등록 슬롯/프로토타입 키(`__proto__` 등)는 fail-closed로 거부한다. */
export function assignPeripheralActionBinding(
  current: PeripheralActionMap,
  slotId: PeripheralControlSlotId,
  nextAction: PeripheralStudioActionId,
): BindingAssignmentResult {
  if (!isValidPeripheralControlSlot(slotId) || !Object.hasOwn(current, slotId) || !isValidPeripheralStudioAction(nextAction)) {
    return Object.freeze({
      nextBindings: current,
      conflictResolved: false,
      swappedSlotId: null,
      summaryKo: "유효하지 않은 단축키 매핑 요청이 차단되었습니다.",
    });
  }

  const previousAction = current[slotId];
  if (!isValidPeripheralStudioAction(previousAction)) {
    return Object.freeze({
      nextBindings: current,
      conflictResolved: false,
      swappedSlotId: null,
      summaryKo: "기존 슬롯 상태가 손상되어 매핑을 취소했습니다.",
    });
  }
  if (previousAction === nextAction) {
    return Object.freeze({
      nextBindings: current,
      conflictResolved: false,
      swappedSlotId: null,
      summaryKo: `${PERIPHERAL_ACTION_META_MAP[nextAction].shortLabelKo} 유지`,
    });
  }

  const mutable = {} as Record<PeripheralControlSlotId, PeripheralStudioActionId>;
  let swappedSlotId: PeripheralControlSlotId | null = null;
  for (const key of VALID_CONTROL_SLOTS) {
    mutable[key] = current[key];
  }
  for (const key of VALID_CONTROL_SLOTS) {
    if (key !== slotId && mutable[key] === nextAction) {
      mutable[key] = previousAction;
      swappedSlotId = key;
      break;
    }
  }
  mutable[slotId] = nextAction;

  return Object.freeze({
    nextBindings: Object.freeze(mutable),
    conflictResolved: swappedSlotId !== null,
    swappedSlotId,
    summaryKo: swappedSlotId
      ? `${PERIPHERAL_ACTION_META_MAP[nextAction].shortLabelKo} 지정 (중복 방지를 위해 기존 슬롯과 맞바꿈)`
      : `${PERIPHERAL_ACTION_META_MAP[nextAction].shortLabelKo} 지정 완료`,
  });
}

export interface PeripheralCommandMapOptions {
  readonly brushStepPx?: number;
  readonly currentTool?: StudioHardwareToolId;
  readonly baseTool?: StudioHardwareToolId;
  readonly eraserActive?: boolean;
}

/** 보조 기기 액션을 `StudioHardwareCommandBus`와 100% 호환되는 커맨드로 변환한다. */
export function mapPeripheralActionToHardwareCommand(
  action: PeripheralStudioActionId,
  source: HardwareCommandSource,
  options?: PeripheralCommandMapOptions,
): StudioHardwareCommand | null {
  if (!isValidPeripheralStudioAction(action)) return null;
  const rawStep = options?.brushStepPx ?? 4;
  if (!Number.isFinite(rawStep)) return null;
  const stepPx = Math.round(clampFinite(Math.abs(rawStep), 1, 100, 4));

  switch (action) {
    case "undo":
      return Object.freeze({ kind: "history-undo", source });
    case "redo":
      return Object.freeze({ kind: "history-redo", source });
    case "brush-size-up":
      return Object.freeze({ kind: "brush-size-delta", deltaPx: stepPx, source });
    case "brush-size-down":
      return Object.freeze({ kind: "brush-size-delta", deltaPx: -stepPx, source });
    case "toggle-eraser": {
      const safeBaseTool: StudioHardwareToolId =
        options?.baseTool && VALID_STUDIO_TOOLS.has(options.baseTool) && options.baseTool !== "eraser"
          ? options.baseTool
          : "pen";
      if (options?.currentTool !== undefined && VALID_STUDIO_TOOLS.has(options.currentTool)) {
        const nextTool: StudioHardwareToolId = options.currentTool === "eraser" ? safeBaseTool : "eraser";
        return Object.freeze({ kind: "activate-tool", tool: nextTool, source });
      }
      if (typeof options?.eraserActive === "boolean") {
        const nextTool: StudioHardwareToolId = options.eraserActive ? "eraser" : safeBaseTool;
        return Object.freeze({ kind: "activate-tool", tool: nextTool, source });
      }
      // 현재 도구 상태를 알 수 없을 때는 무조건 eraser만 반복 발행하지 않고 fail-closed(null) 처리한다.
      return null;
    }
    case "eyedropper-clutch":
      return Object.freeze({ kind: "activate-eyedropper", source });
    case "canvas-flip-x":
    case "voice-director-ptt":
    case "next-panel":
      return null;
    default:
      return null;
  }
}

export interface PeripheralBusDispatchOutcome {
  readonly action: PeripheralStudioActionId;
  readonly busCommand: StudioHardwareCommand | null;
  readonly busResult: StudioHardwareDispatchResult | null;
  readonly summaryKo: string;
}

/** 호환되는 보조 기기 액션을 실제 스튜디오 하드웨어 커맨드 버스로 발행한다. */
export function dispatchPeripheralActionToBus(
  action: PeripheralStudioActionId,
  source: HardwareCommandSource,
  options?: PeripheralCommandMapOptions,
): PeripheralBusDispatchOutcome {
  if (!isValidPeripheralStudioAction(action)) {
    return Object.freeze({
      action,
      busCommand: null,
      busResult: null,
      summaryKo: "알 수 없는 보조 기기 액션",
    });
  }
  const busCommand = mapPeripheralActionToHardwareCommand(action, source, options);
  const busResult = busCommand ? dispatchStudioHardwareCommand(busCommand) : null;
  return Object.freeze({
    action,
    busCommand,
    busResult,
    summaryKo: PERIPHERAL_ACTION_META_MAP[action].labelKo,
  });
}

// === 1. 구형 스마트폰 QR 팔레트 & 3D 조명 리모컨 이벤트 처리 ===

/**
 * 구형 스마트폰 QR 리모컨 이벤트를 세션 바인딩·단조 seq·유한성 검증 후 정규 커맨드로 변환한다.
 * - `session`은 필수이며, 페어링 완료 세션(`pairedUntilMs`) 또는 30초 핸드셰이크 창 안에서만 허용한다.
 * - `light-angle`은 절대각 재발행으로 인한 무한 회전을 막기 위해 `busCommand: null`과 `lightRig`만 반환한다.
 */
export function mapQrPhoneRemoteEvent(
  event: QrPhoneRemoteEvent<PeripheralStudioActionId>,
  session: QrPhonePairingSession,
  nowMs = Date.now(),
  lastSeenSeq = 0,
): QrPhoneCommandResult {
  const safeLastSeq = Number.isInteger(lastSeenSeq) && lastSeenSeq >= 0 ? lastSeenSeq : 0;
  const reject = (summaryKo: string): QrPhoneCommandResult =>
    Object.freeze({ accepted: false, nextSeq: safeLastSeq, busCommand: null, summaryKo });

  if (!session || typeof session !== "object" || typeof session.sessionId !== "string" || !session.sessionId) {
    return reject("유효한 QR 세션이 없어 요청을 차단했습니다.");
  }
  if (!event || typeof event !== "object") {
    return reject("잘못된 QR 리모컨 페이로드입니다.");
  }

  const sessionAlive = isQrPhonePairedSessionActive(session, nowMs) || !isQrPhoneSessionExpired(session, nowMs);
  if (!sessionAlive) {
    return reject("QR 세션이 만료되었습니다 — 새 QR 코드를 다시 발급해 주세요.");
  }
  if (event.sessionId !== session.sessionId) {
    return reject("세션 ID가 일치하지 않아 원격 입력을 차단했습니다.");
  }
  if (!Number.isInteger(event.seq) || event.seq <= safeLastSeq) {
    return reject("중복되거나 역행한 시퀀스(replay) 입력이 차단되었습니다.");
  }

  switch (event.kind) {
    case "palette-swatch": {
      if (!Number.isFinite(event.l) || !Number.isFinite(event.c) || !Number.isFinite(event.h)) {
        return reject("유효하지 않은 OKLCH 색 수치가 차단되었습니다.");
      }
      const l = roundFinite(clampFinite(event.l, 0, 1, 0.5), 3);
      const c = roundFinite(clampFinite(event.c, 0, 0.37, 0), 3);
      const wrappedHue = ((event.h % 360) + 360) % 360;
      const h = roundFinite(wrappedHue, 1) % 360;
      const safeLabel = typeof event.labelKo === "string" && event.labelKo.trim().length > 0
        ? event.labelKo.trim().slice(0, 24)
        : "사용자 색";
      return Object.freeze({
        accepted: true,
        nextSeq: event.seq,
        busCommand: Object.freeze({ kind: "activate-tool", tool: "pen", source: "qr-mobile-remote" }),
        swatchCssOklch: `oklch(${l} ${c} ${h})`,
        summaryKo: `QR 팔레트 색 선택 · ${safeLabel}`,
      });
    }
    case "light-angle": {
      if (
        !Number.isFinite(event.azimuthDeg) ||
        !Number.isFinite(event.elevationDeg) ||
        !Number.isFinite(event.intensity)
      ) {
        return reject("유효하지 않은 3D 조명 각도 수치가 차단되었습니다.");
      }
      const azimuthDeg = roundFinite(clampFinite(event.azimuthDeg, -180, 180, 0), 1);
      const elevationDeg = roundFinite(clampFinite(event.elevationDeg, -85, 85, 0), 1);
      const intensity = roundFinite(clampFinite(event.intensity, 0, 1, 0), 2);
      return Object.freeze({
        accepted: true,
        nextSeq: event.seq,
        busCommand: null,
        lightRig: Object.freeze({ azimuthDeg, elevationDeg, intensity }),
        summaryKo: `3D 조명 각도 ${azimuthDeg}° / 고도 ${elevationDeg}° (세기 ${Math.round(intensity * 100)}%)`,
      });
    }
    case "quick-action": {
      if (!isValidPeripheralStudioAction(event.action)) {
        return reject("미등록 리모컨 액션이 차단되었습니다.");
      }
      const busCommand = mapPeripheralActionToHardwareCommand(event.action, "qr-mobile-remote", {
        currentTool: event.currentTool,
        baseTool: event.baseTool,
      });
      return Object.freeze({
        accepted: true,
        nextSeq: event.seq,
        busCommand,
        summaryKo: `QR 리모컨 · ${PERIPHERAL_ACTION_META_MAP[event.action].shortLabelKo}`,
      });
    }
    default:
      return reject("지원하지 않는 QR 리모컨 명령 종류입니다.");
  }
}

// === 2. 3스위치 풋 페달 클러치 (press 시점 액션 고정 + 스포이드/blur 안전 복귀) ===

export {
  DEFAULT_FOOT_PEDAL_KEYMAP,
  createFootPedalClutchState,
  releaseAllFootPedalClutches,
  resolveFootPedalSwitchByKey,
  updateFootPedalKeymap,
  type FootPedalClutchState,
  type FootPedalKeymap,
  type FootPedalKeymapUpdateResult,
  type FootPedalPressedEntry,
  type FootPedalSwitchId,
  type FootPedalTransitionResult,
} from "./foot-pedal-clutch-adapter";

/** 풋 페달 눌림 처리(활성 클러치 없을 시 `currentTool` 스냅샷 + press 시점 액션 고정). */
export function handleFootPedalPress(
  state: FootPedalClutchState,
  switchId: FootPedalSwitchId,
  bindings: PeripheralActionMap,
  options?: { readonly repeat?: boolean; readonly currentTool?: StudioHardwareToolId },
): FootPedalTransitionResult {
  return transitionFootPedalPress(
    state,
    switchId,
    bindings,
    {
      isValidAction: isValidPeripheralStudioAction,
      actionMetaMap: PERIPHERAL_ACTION_META_MAP,
      mapActionToCommand: mapPeripheralActionToHardwareCommand,
    },
    options,
  );
}

/** 풋 페달 뗌 처리(현재 바인딩 변경과 무관하게 press 시점 기록 액션을 기준으로 해제). */
export function handleFootPedalRelease(
  state: FootPedalClutchState,
  switchId: FootPedalSwitchId,
  _unusedBindings?: PeripheralActionMap,
): FootPedalTransitionResult {
  return transitionFootPedalRelease(state, switchId, PERIPHERAL_ACTION_META_MAP);
}

// === 3~5. 게임패드/WebMIDI · 스마트워치 BLE(실험적) · E-Ink 교정 보드 재수출 ===

export {
  EINK_MAX_BYTES_PER_SECOND,
  buildEinkRedlineViewUrl,
  createAdaptiveTriggerDescriptor,
  createEinkBandwidthTokenBucket,
  createSmartwatchDeadlineHapticTick,
  encodeEinkStrokeDeltaPacket,
  mapSmartwatchCrownTicks,
  mapWebMidiCcToStudioParameter,
  processGamepadAnalogStick,
  type AdaptiveTriggerDescriptor,
  type AdaptiveTriggerMode,
  type EinkBandwidthConsumeResult,
  type EinkBandwidthTokenBucket,
  type EinkRedlineStroke,
  type EinkStrokeDeltaPacket,
  type EinkStrokePoint,
  type GamepadStickOutput,
  type GamepadStickSample,
  type MidiDialTargetParameter,
  type SmartwatchCrownResult,
  type SmartwatchDeadlineHapticTick,
  type WebMidiDialResult,
} from "./peripheral-advanced-adapters";
