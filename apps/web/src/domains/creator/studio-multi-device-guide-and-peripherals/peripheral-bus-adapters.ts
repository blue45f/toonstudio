/**
 * 보조 기기 5종 주변기기 버스 어댑터 · 충돌 방지 액션 매퍼 · 프리셋 엔진.
 *
 * 1. 구형 스마트폰 QR 팔레트 & 3D 조명 리모컨 (30초 페어링 세션 + OKLCH 스와치·조명 각도)
 * 2. 3스위치 풋 페달 클러치 (F13~F24 키보드 에뮬레이션 + 홀드/릴리즈 복귀 + blur/연결 해제 시 키 고착 방지)
 * 3. 게임패드(Joy-Con · DualSense) & WebMIDI 다이얼 (데드존 필터링 360° 회전/팬, MIDI CC 0..127, 적응형 트리거 [0, 1])
 * 4. 스마트워치 BLE 브리지 (실험적, 크라운 틱 -> 브러시 단계, 비생체·비의료 마감 타이머 햅틱)
 * 5. E-Ink 15 KB/s 이하 초저대역 교정 보드 (무애니메이션 흑백 뷰 URL + 압축 스트로크 델타 대역폭 가드)
 *
 * 모든 호환 명령은 `StudioHardwareCommandBus`와 100% 동일한 `StudioHardwareCommand` 계약으로 발행한다.
 */

import {
  dispatchStudioHardwareCommand,
  type HardwareCommandSource,
  type StudioHardwareCommand,
  type StudioHardwareDispatchResult,
  type StudioHardwareToolId,
} from "../hardware-command-bus";

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

const roundTo = (value: number, digits = 2): number => {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

// === 0. 공통 액션 카탈로그 · 충돌 방지 커스텀 매퍼 · 프리셋 ===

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

export const PERIPHERAL_ACTION_META_MAP: Readonly<Record<PeripheralStudioActionId, PeripheralStudioActionMeta>> =
  Object.freeze(
    Object.fromEntries(PERIPHERAL_STUDIO_ACTIONS.map((item) => [item.id, item])) as Record<
      PeripheralStudioActionId,
      PeripheralStudioActionMeta
    >,
  );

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

/** 충돌 없이 슬롯에 액션을 배정한다. 같은 액션이 다른 슬롯에 이미 있으면 서로 맞바꿔 중복을 막는다. */
export function assignPeripheralActionBinding(
  current: PeripheralActionMap,
  slotId: PeripheralControlSlotId,
  nextAction: PeripheralStudioActionId,
): BindingAssignmentResult {
  const previousAction = current[slotId];
  if (previousAction === nextAction) {
    return Object.freeze({
      nextBindings: current,
      conflictResolved: false,
      swappedSlotId: null,
      summaryKo: `${PERIPHERAL_ACTION_META_MAP[nextAction].shortLabelKo} 유지`,
    });
  }

  const mutable: Record<PeripheralControlSlotId, PeripheralStudioActionId> = { ...current };
  let swappedSlotId: PeripheralControlSlotId | null = null;
  for (const key of Object.keys(mutable) as PeripheralControlSlotId[]) {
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

/** 보조 기기 액션을 `StudioHardwareCommandBus`와 100% 호환되는 커맨드로 변환한다. */
export function mapPeripheralActionToHardwareCommand(
  action: PeripheralStudioActionId,
  source: HardwareCommandSource,
  options?: { readonly brushStepPx?: number; readonly eraserActive?: boolean },
): StudioHardwareCommand | null {
  const stepPx = Math.round(clamp(Math.abs(options?.brushStepPx ?? 4), 1, 100));
  switch (action) {
    case "undo":
      return Object.freeze({ kind: "history-undo", source });
    case "redo":
      return Object.freeze({ kind: "history-redo", source });
    case "brush-size-up":
      return Object.freeze({ kind: "brush-size-delta", deltaPx: stepPx, source });
    case "brush-size-down":
      return Object.freeze({ kind: "brush-size-delta", deltaPx: -stepPx, source });
    case "toggle-eraser":
      return Object.freeze({
        kind: "activate-tool",
        tool: options?.eraserActive === false ? "pen" : "eraser",
        source,
      });
    case "eyedropper-clutch":
      return Object.freeze({ kind: "activate-eyedropper", source });
    case "canvas-flip-x":
    case "voice-director-ptt":
    case "next-panel":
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
  options?: { readonly brushStepPx?: number; readonly eraserActive?: boolean },
): PeripheralBusDispatchOutcome {
  const busCommand = mapPeripheralActionToHardwareCommand(action, source, options);
  const busResult = busCommand ? dispatchStudioHardwareCommand(busCommand) : null;
  return Object.freeze({
    action,
    busCommand,
    busResult,
    summaryKo: PERIPHERAL_ACTION_META_MAP[action].labelKo,
  });
}

// === 1. 구형 스마트폰 QR 팔레트 & 3D 조명 리모컨 (#1 가장 쉬움) ===

export const QR_PAIRING_TTL_SECONDS = 30;
export const QR_REMOTE_CHANNEL_NAME = "toonstudio-hardware-remote-v1";

export interface QrPhonePairingSession {
  readonly sessionId: string;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  readonly ttlSeconds: number;
  readonly channelName: string;
  readonly pairingUrl: string;
  readonly qrMatrixCells: readonly (readonly (0 | 1)[])[];
}

export interface QrOklchSwatchPayload {
  readonly kind: "palette-swatch";
  readonly labelKo: string;
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

export interface QrLightAnglePayload {
  readonly kind: "light-angle";
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly intensity: number;
}

export interface QrQuickActionPayload {
  readonly kind: "quick-action";
  readonly action: PeripheralStudioActionId;
}

export type QrPhoneRemoteEvent = QrOklchSwatchPayload | QrLightAnglePayload | QrQuickActionPayload;

export interface QrPhoneCommandResult {
  readonly accepted: boolean;
  readonly busCommand: StudioHardwareCommand | null;
  readonly swatchCssOklch?: string;
  readonly lightRig?: { readonly azimuthDeg: number; readonly elevationDeg: number; readonly intensity: number };
  readonly summaryKo: string;
}

function buildDeterministicQrGrid(seedText: string, size = 9): readonly (readonly (0 | 1)[])[] {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const rows: (readonly (0 | 1)[])[] = [];
  for (let r = 0; r < size; r += 1) {
    const cols: (0 | 1)[] = [];
    for (let c = 0; c < size; c += 1) {
      const isCornerFinder =
        (r < 3 && c < 3) || (r < 3 && c >= size - 3) || (r >= size - 3 && c < 3);
      if (isCornerFinder) {
        const localR = r < 3 ? r : r - (size - 3);
        const localC = c < 3 ? c : c - (size - 3);
        cols.push(localR === 1 && localC === 1 ? 1 : localR === 0 || localR === 2 || localC === 0 || localC === 2 ? 1 : 0);
      } else {
        hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
        cols.push(((hash >>> 24) & 1) as 0 | 1);
      }
    }
    rows.push(Object.freeze(cols));
  }
  return Object.freeze(rows);
}

/** 30초 유효 QR 팔레트·조명 리모컨 페어링 세션 메타데이터를 생성한다. */
export function createQrPhonePairingSession(
  origin = "https://www.toonstudio.cloud",
  nowMs = Date.now(),
  nonce = 1,
): QrPhonePairingSession {
  const safeOrigin = /^https?:\/\//i.test(origin) ? origin.replace(/\/+$/u, "") : "https://www.toonstudio.cloud";
  const safeNow = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  const safeNonce = Number.isFinite(nonce) ? Math.max(1, Math.trunc(nonce)) : 1;
  const codeHex = ((safeNow ^ (safeNonce * 2654435761)) >>> 0).toString(16).padStart(8, "0").slice(0, 6);
  const sessionId = `qr-${codeHex}-${safeNonce}`;
  const expiresAtMs = safeNow + QR_PAIRING_TTL_SECONDS * 1000;
  const pairingUrl = `${safeOrigin}/studio/tools-companion?session=${encodeURIComponent(sessionId)}&mode=qr-palette`;

  return Object.freeze({
    sessionId,
    createdAtMs: safeNow,
    expiresAtMs,
    ttlSeconds: QR_PAIRING_TTL_SECONDS,
    channelName: QR_REMOTE_CHANNEL_NAME,
    pairingUrl,
    qrMatrixCells: buildDeterministicQrGrid(sessionId),
  });
}

export function isQrPhoneSessionExpired(session: QrPhonePairingSession, nowMs = Date.now()): boolean {
  return !Number.isFinite(nowMs) || nowMs >= session.expiresAtMs;
}

/** 구형 스마트폰 QR 팔레트/3D 조명 리모컨 이벤트를 정규 커맨드와 리모컨 상태로 변환한다. */
export function mapQrPhoneRemoteEvent(
  event: QrPhoneRemoteEvent,
  session?: QrPhonePairingSession,
  nowMs = Date.now(),
): QrPhoneCommandResult {
  if (session && isQrPhoneSessionExpired(session, nowMs)) {
    return Object.freeze({
      accepted: false,
      busCommand: null,
      summaryKo: "QR 세션 30초 만료 — 새 QR 코드를 다시 생성해 주세요.",
    });
  }

  switch (event.kind) {
    case "palette-swatch": {
      const l = roundTo(clamp(event.l, 0, 1), 3);
      const c = roundTo(clamp(event.c, 0, 0.37), 3);
      const h = roundTo(((Number.isFinite(event.h) ? event.h : 0) % 360 + 360) % 360, 1);
      const swatchCssOklch = `oklch(${l} ${c} ${h})`;
      return Object.freeze({
        accepted: true,
        busCommand: Object.freeze({ kind: "activate-tool", tool: "pen", source: "qr-mobile-remote" }),
        swatchCssOklch,
        summaryKo: `QR 팔레트 색 선택 · ${event.labelKo}`,
      });
    }
    case "light-angle": {
      const azimuthDeg = roundTo(clamp(event.azimuthDeg, -180, 180), 1);
      const elevationDeg = roundTo(clamp(event.elevationDeg, -85, 85), 1);
      const intensity = roundTo(clamp(event.intensity, 0, 1), 2);
      const rotateDelta = Math.round(clamp(azimuthDeg / 6, -30, 30));
      const busCommand: StudioHardwareCommand | null = rotateDelta !== 0
        ? Object.freeze({ kind: "canvas-rotate-delta", deltaDeg: rotateDelta, source: "qr-mobile-remote" })
        : null;
      return Object.freeze({
        accepted: true,
        busCommand,
        lightRig: Object.freeze({ azimuthDeg, elevationDeg, intensity }),
        summaryKo: `3D 조명 각도 ${azimuthDeg}° / 고도 ${elevationDeg}° (세기 ${Math.round(intensity * 100)}%)`,
      });
    }
    case "quick-action": {
      const busCommand = mapPeripheralActionToHardwareCommand(event.action, "qr-mobile-remote");
      return Object.freeze({
        accepted: true,
        busCommand,
        summaryKo: `QR 리모컨 · ${PERIPHERAL_ACTION_META_MAP[event.action].shortLabelKo}`,
      });
    }
  }
}

// === 2. 3스위치 풋 페달 클러치 (홀드·복귀 + blur/연결 해제 키 고착 방지) ===

export type FootPedalSwitchId = "pedal-left" | "pedal-middle" | "pedal-right";

export type FootPedalKeymap = Readonly<Record<FootPedalSwitchId, string>>;

export const DEFAULT_FOOT_PEDAL_KEYMAP: FootPedalKeymap = Object.freeze({
  "pedal-left": "F13",
  "pedal-middle": "F14",
  "pedal-right": "F15",
});

export interface FootPedalClutchState {
  readonly baseTool: StudioHardwareToolId;
  readonly activeTool: StudioHardwareToolId;
  readonly eyedropperClutchActive: boolean;
  readonly voiceDirectorPttActive: boolean;
  readonly canvasFlippedX: boolean;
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

export function createFootPedalClutchState(baseTool: StudioHardwareToolId = "pen"): FootPedalClutchState {
  return Object.freeze({
    baseTool,
    activeTool: baseTool,
    eyedropperClutchActive: false,
    voiceDirectorPttActive: false,
    canvasFlippedX: false,
    pressedSwitches: Object.freeze([]),
    lastReleaseReason: null,
  });
}

export function resolveFootPedalSwitchByKey(
  keyOrCode: string,
  keymap: FootPedalKeymap = DEFAULT_FOOT_PEDAL_KEYMAP,
): FootPedalSwitchId | null {
  const normalized = keyOrCode.trim().toUpperCase();
  if (!normalized) return null;
  for (const switchId of ["pedal-left", "pedal-middle", "pedal-right"] as const) {
    if (keymap[switchId].trim().toUpperCase() === normalized) {
      return switchId;
    }
  }
  return null;
}

/** 풋 페달 눌림(KeyDown/가상 홀드) 처리. OS 키 반복(`repeat: true`)은 무시해 중복 명령을 차단한다. */
export function handleFootPedalPress(
  state: FootPedalClutchState,
  switchId: FootPedalSwitchId,
  bindings: PeripheralActionMap,
  options?: { readonly repeat?: boolean },
): FootPedalTransitionResult {
  if (options?.repeat || state.pressedSwitches.includes(switchId)) {
    return Object.freeze({
      state,
      handled: false,
      switchId,
      emittedCommands: Object.freeze([]),
      summaryKo: "홀드 유지 중 (중복 입력 무시)",
    });
  }

  const action = bindings[switchId];
  const pressedSwitches = Object.freeze([...state.pressedSwitches, switchId]);
  const emitted: StudioHardwareCommand[] = [];
  let activeTool = state.activeTool;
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
    const cmd = mapPeripheralActionToHardwareCommand(action, "companion-bridge");
    if (cmd) emitted.push(cmd);
  }

  return Object.freeze({
    state: Object.freeze({
      ...state,
      activeTool,
      eyedropperClutchActive,
      voiceDirectorPttActive,
      canvasFlippedX,
      pressedSwitches,
    }),
    handled: true,
    switchId,
    emittedCommands: Object.freeze(emitted),
    summaryKo: `${PERIPHERAL_ACTION_META_MAP[action].shortLabelKo} 시작`,
  });
}

/** 풋 페달 뗌(KeyUp/가상 릴리즈) 처리. 홀드 클러치(지우개·스포이드·음성 PTT)를 원래 상태로 되돌린다. */
export function handleFootPedalRelease(
  state: FootPedalClutchState,
  switchId: FootPedalSwitchId,
  bindings: PeripheralActionMap,
): FootPedalTransitionResult {
  if (!state.pressedSwitches.includes(switchId)) {
    return Object.freeze({
      state,
      handled: false,
      switchId,
      emittedCommands: Object.freeze([]),
      summaryKo: "이미 해제된 페달",
    });
  }

  const remaining = state.pressedSwitches.filter((id) => id !== switchId);
  const action = bindings[switchId];
  const emitted: StudioHardwareCommand[] = [];
  let activeTool = state.activeTool;
  let eyedropperClutchActive = state.eyedropperClutchActive;
  let voiceDirectorPttActive = state.voiceDirectorPttActive;

  if (action === "toggle-eraser") {
    const stillHoldingEraser = remaining.some((id) => bindings[id] === "toggle-eraser");
    if (!stillHoldingEraser && activeTool === "eraser") {
      activeTool = state.baseTool;
      emitted.push(Object.freeze({ kind: "activate-tool", tool: state.baseTool, source: "companion-bridge" }));
    }
  } else if (action === "eyedropper-clutch") {
    const stillHoldingEyedropper = remaining.some((id) => bindings[id] === "eyedropper-clutch");
    if (!stillHoldingEyedropper && eyedropperClutchActive) {
      eyedropperClutchActive = false;
      emitted.push(Object.freeze({ kind: "activate-eyedropper", source: "companion-bridge" }));
    }
  } else if (action === "voice-director-ptt") {
    voiceDirectorPttActive = remaining.some((id) => bindings[id] === "voice-director-ptt");
  }

  return Object.freeze({
    state: Object.freeze({
      ...state,
      activeTool,
      eyedropperClutchActive,
      voiceDirectorPttActive,
      pressedSwitches: Object.freeze(remaining),
      lastReleaseReason: "keyup",
    }),
    handled: true,
    switchId,
    emittedCommands: Object.freeze(emitted),
    summaryKo: `${PERIPHERAL_ACTION_META_MAP[action].shortLabelKo} 해제 · 원래 도구 복귀`,
  });
}

/**
 * 창 포커스 이탈(`blur`), 탭 숨김(`visibilitychange`), USB 분리(`disconnect`) 시
 * 눌려 있던 모든 페달 클러치를 즉시 강제 복귀해 키 고착(stuck-key) 누수를 막는다.
 */
export function releaseAllFootPedalClutches(
  state: FootPedalClutchState,
  reason: "blur" | "disconnect" | "visibilitychange" | "manual",
): FootPedalTransitionResult {
  const hadActiveClutch =
    state.pressedSwitches.length > 0 ||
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
  if (state.activeTool !== state.baseTool) {
    emitted.push(Object.freeze({ kind: "activate-tool", tool: state.baseTool, source: "companion-bridge" }));
  }
  if (state.eyedropperClutchActive) {
    emitted.push(Object.freeze({ kind: "activate-eyedropper", source: "companion-bridge" }));
  }

  return Object.freeze({
    state: Object.freeze({
      ...state,
      activeTool: state.baseTool,
      eyedropperClutchActive: false,
      voiceDirectorPttActive: false,
      pressedSwitches: Object.freeze([]),
      lastReleaseReason: reason,
    }),
    handled: true,
    switchId: null,
    emittedCommands: Object.freeze(emitted),
    summaryKo: `안전 복귀 완료 (${reason === "blur" ? "창 포커스 이탈" : reason === "disconnect" ? "장치 연결 해제" : "클러치 초기화"})`,
  });
}

// === 3~5. 게임패드/WebMIDI · 스마트워치 BLE(실험적) · E-Ink 교정 보드 재수출 ===

export {
  EINK_MAX_BYTES_PER_SECOND,
  buildEinkRedlineViewUrl,
  createAdaptiveTriggerDescriptor,
  createSmartwatchDeadlineHapticTick,
  encodeEinkStrokeDeltaPacket,
  mapSmartwatchCrownTicks,
  mapWebMidiCcToStudioParameter,
  processGamepadAnalogStick,
  type AdaptiveTriggerDescriptor,
  type AdaptiveTriggerMode,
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
