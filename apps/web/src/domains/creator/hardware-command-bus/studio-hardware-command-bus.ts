/**
 * 스튜디오 하드웨어 · 웨어러블 · QR 모바일 리모컨 실캔버스 커맨드 버스.
 *
 * - Watch BLE GATT, WebHID 왼손 리모컨, QR 모바일 리모컨(WebRTC/BroadcastChannel) 입력을 단일 커맨드로 정규화한다.
 * - 펜 다운 스트로크 중 파괴적 명령(Undo/Redo/레이어 가시성/스포이드/도구 전환)은 큐에 보류하고
 *   스트로크 종료(`notifyHardwareBusStrokeState(false)`) 시 FIFO 순서로 즉시 플러시한다.
 * - 초기 진입 번들 비대화를 막기 위해 타입 전용(`import type`) 의존성만 사용한다.
 */

import type { LeftHandStudioActionId } from "../drawing/studio-webhid-left-hand-device";
import type {
  WatchCompanionRouteResult,
  WatchCompanionStudioState,
} from "../spatial-device-hub/mac-ipad-watch-companion";

export type HardwareCommandSource = "watch-ble" | "webhid-left-hand" | "qr-mobile-remote" | "companion-bridge";
export type StudioHardwareToolId = "select" | "pen" | "eraser";

export type StudioHardwareCommand =
  | { readonly kind: "brush-size-delta"; readonly deltaPx: number; readonly source: HardwareCommandSource }
  | { readonly kind: "canvas-zoom-delta"; readonly deltaPercent: number; readonly source: HardwareCommandSource }
  | { readonly kind: "canvas-rotate-delta"; readonly deltaDeg: number; readonly source: HardwareCommandSource }
  | { readonly kind: "layer-opacity-delta"; readonly deltaPercent: number; readonly source: HardwareCommandSource }
  | { readonly kind: "toggle-layer-visibility"; readonly source: HardwareCommandSource }
  | { readonly kind: "history-undo"; readonly source: HardwareCommandSource }
  | { readonly kind: "history-redo"; readonly source: HardwareCommandSource }
  | { readonly kind: "activate-eyedropper"; readonly source: HardwareCommandSource }
  | { readonly kind: "activate-tool"; readonly tool: StudioHardwareToolId; readonly source: HardwareCommandSource }
  | { readonly kind: "palette-swatch"; readonly cssOklch: string; readonly labelKo: string; readonly l: number; readonly c: number; readonly h: number; readonly source: HardwareCommandSource }
  | { readonly kind: "light-angle"; readonly azimuthDeg: number; readonly elevationDeg: number; readonly intensity: number; readonly source: HardwareCommandSource };

export type StudioHardwareCommandKind = StudioHardwareCommand["kind"];
export type StudioHardwareDispatchStatus = "executed" | "queued-stroke-active" | "no-subscribers";
export type StudioHardwareCommandSubscriber = (command: StudioHardwareCommand) => void;

export interface StudioHardwareCommandLogEntry {
  readonly seq: number;
  readonly timestampMs: number;
  readonly command: StudioHardwareCommand;
  readonly status: StudioHardwareDispatchStatus;
  readonly subscriberCount: number;
  readonly summaryKo: string;
}

export interface StudioHardwareDispatchResult {
  readonly status: StudioHardwareDispatchStatus;
  readonly subscriberCount: number;
  readonly queuedCount: number;
  readonly entry: StudioHardwareCommandLogEntry;
}

export interface StudioHardwareBusSnapshot {
  readonly subscriberCount: number;
  readonly isPenDownStrokeActive: boolean;
  readonly queuedCount: number;
  readonly lastEntry: StudioHardwareCommandLogEntry | null;
}

const MAX_COMMAND_LOG_ENTRIES = 64;
const MAX_QUEUED_STROKE_COMMANDS = 32;
const MAX_QR_PAYLOAD_BYTES = 1024;
const DEFAULT_QR_BROADCAST_CHANNEL = "toonstudio-hardware-remote-v1";

const VALID_TOOLS = new Set<string>(["select", "pen", "eraser"]);
const VALID_QR_SOURCES = new Set<string>(["qr-mobile-remote", "companion-bridge"]);
const FORBIDDEN_OBJECT_KEYS = new Set<string>(["__proto__", "constructor", "prototype"]);
const VALID_OKLCH_PATTERN = /^oklch\(\s*[0-9.]+%?\s+[0-9.]+\s+[0-9.]+(?:\s*\/\s*[0-9.]+%?)?\s*\)$/u;

const subscribers = new Set<StudioHardwareCommandSubscriber>();
const stateListeners = new Set<() => void>();
const pendingStrokeQueue: StudioHardwareCommand[] = [];
const commandLog: StudioHardwareCommandLogEntry[] = [];

let isPenDownStrokeActive = false;
let commandSeq = 0;
let cachedSnapshot: StudioHardwareBusSnapshot = Object.freeze({
  subscriberCount: 0,
  isPenDownStrokeActive: false,
  queuedCount: 0,
  lastEntry: null,
});

const clampNumber = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function hasForbiddenOwnKeys(record: Record<string, unknown>): boolean {
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) return true;
  }
  return false;
}

function readStrictFiniteNumber(record: Record<string, unknown>, keys: readonly string[], min: number, max: number, allowZero = false): number | null {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      const candidate = record[key];
      if (typeof candidate !== "number" || !Number.isFinite(candidate)) return null;
      if ((!allowZero && candidate === 0) || candidate < min || candidate > max) return null;
      return Math.round(candidate * 100) / 100;
    }
  }
  return null;
}

/** 스트로크 중 즉시 실행 시 획이 끊기거나 상태가 어긋날 수 있는 파괴적·모달 명령 여부를 판별한다. */
export function isDestructiveHardwareCommand(command: StudioHardwareCommand): boolean {
  return command.kind === "history-undo" || command.kind === "history-redo" || command.kind === "toggle-layer-visibility" || command.kind === "activate-eyedropper" || command.kind === "activate-tool";
}

/** 하드웨어 커맨드를 한국어 상태 배지 문구로 요약한다. */
export function formatHardwareCommandSummaryKo(command: StudioHardwareCommand): string {
  switch (command.kind) {
    case "brush-size-delta":
      return `브러시 크기 ${command.deltaPx > 0 ? `+${command.deltaPx}` : command.deltaPx}px`;
    case "canvas-zoom-delta":
      return `캔버스 줌 ${command.deltaPercent > 0 ? `+${command.deltaPercent}` : command.deltaPercent}%`;
    case "canvas-rotate-delta":
      return `캔버스 회전 ${command.deltaDeg > 0 ? `+${command.deltaDeg}` : command.deltaDeg}°`;
    case "layer-opacity-delta":
      return `불투명도 ${command.deltaPercent > 0 ? `+${command.deltaPercent}` : command.deltaPercent}%`;
    case "toggle-layer-visibility":
      return "레이어 표시 전환";
    case "history-undo":
      return "실행 취소";
    case "history-redo":
      return "다시 실행";
    case "activate-eyedropper":
      return "스포이드 전환";
    case "activate-tool":
      return `${command.tool === "select" ? "선택" : command.tool === "pen" ? "펜" : "지우개"} 도구 전환`;
    case "palette-swatch":
      return `팔레트 ${command.labelKo}`;
    case "light-angle":
      return `3D 조명 ${command.azimuthDeg}°`;
  }
}

/** WebHID 왼손 리모컨 액션 ID와 변화량을 정규 캔버스 커맨드로 결정적 변환한다. */
export function mapLeftHandHidActionToHardwareCommand(
  actionId: LeftHandStudioActionId,
  delta?: number,
): StudioHardwareCommand | null {
  if (delta !== undefined && (!Number.isFinite(delta) || delta === 0)) return null;
  switch (actionId) {
    case "brush.size+":
      return Object.freeze({ kind: "brush-size-delta", deltaPx: clampNumber(Math.round(Math.abs(delta ?? 1)), 1, 100), source: "webhid-left-hand" });
    case "brush.size-":
      return Object.freeze({ kind: "brush-size-delta", deltaPx: -clampNumber(Math.round(Math.abs(delta ?? 1)), 1, 100), source: "webhid-left-hand" });
    case "canvas.rotate": {
      const deg = clampNumber(Math.round(delta ?? 15), -180, 180);
      return deg === 0 ? null : Object.freeze({ kind: "canvas-rotate-delta", deltaDeg: deg, source: "webhid-left-hand" });
    }
    case "history.undo":
      return Object.freeze({ kind: "history-undo", source: "webhid-left-hand" });
    case "history.redo":
      return Object.freeze({ kind: "history-redo", source: "webhid-left-hand" });
    case "eyedropper":
      return Object.freeze({ kind: "activate-eyedropper", source: "webhid-left-hand" });
    default:
      return null;
  }
}

/** 워치 BLE 컴패니언 라우팅 결과를 이전 상태 대비 실캔버스 커맨드로 변환한다. */
export function mapWatchRouteResultToHardwareCommand(
  prevState: WatchCompanionStudioState,
  routeResult: WatchCompanionRouteResult,
): StudioHardwareCommand | null {
  if (!routeResult.handled) return null;
  switch (routeResult.action) {
    case "adjust-brush-size": {
      const deltaPx = Math.round(routeResult.nextState.brushSizePx - prevState.brushSizePx);
      return Number.isFinite(deltaPx) && deltaPx !== 0 ? Object.freeze({ kind: "brush-size-delta", deltaPx, source: "watch-ble" }) : null;
    }
    case "adjust-canvas-zoom": {
      const deltaPercent = Math.round(routeResult.nextState.canvasZoomPercent - prevState.canvasZoomPercent);
      return Number.isFinite(deltaPercent) && deltaPercent !== 0 ? Object.freeze({ kind: "canvas-zoom-delta", deltaPercent, source: "watch-ble" }) : null;
    }
    case "adjust-layer-opacity": {
      const deltaPercent = Math.round(routeResult.nextState.layerOpacityPercent - prevState.layerOpacityPercent);
      return Number.isFinite(deltaPercent) && deltaPercent !== 0 ? Object.freeze({ kind: "layer-opacity-delta", deltaPercent, source: "watch-ble" }) : null;
    }
    case "toggle-layer-visibility":
      return Object.freeze({ kind: "toggle-layer-visibility", source: "watch-ble" });
    case "history-undo":
      return Object.freeze({ kind: "history-undo", source: "watch-ble" });
    case "history-redo":
      return Object.freeze({ kind: "history-redo", source: "watch-ble" });
    case "scrub-timeline":
    case "cycle-crown-mode":
    case "noop":
    default:
      return null;
  }
}

/**
 * QR 페어링 모바일·아이패드·워치 리모컨(WebRTC DataChannel / BroadcastChannel) 페이로드를
 * 엄격 검증해 정규 커맨드로 복호화한다. 형식 오류·범위 초과·미등록 opcode는 fail-closed(`null`)로 차단한다.
 */
export function parseQrMobileRemoteMessage(rawPayload: unknown): StudioHardwareCommand | null {
  let parsed: unknown = rawPayload;
  if (typeof rawPayload === "string") {
    if (rawPayload.length === 0 || rawPayload.length > MAX_QR_PAYLOAD_BYTES) return null;
    try {
      parsed = JSON.parse(rawPayload) as unknown;
    } catch {
      return null;
    }
  }
  if (!isPlainRecord(parsed) || hasForbiddenOwnKeys(parsed)) return null;

  const versionCandidate = parsed["v"] ?? parsed["version"];
  if (versionCandidate !== undefined && versionCandidate !== 1) return null;

  const rawSource = parsed["source"];
  let source: HardwareCommandSource = "qr-mobile-remote";
  if (rawSource !== undefined) {
    if (typeof rawSource !== "string" || !VALID_QR_SOURCES.has(rawSource)) return null;
    source = rawSource as HardwareCommandSource;
  }

  const rawOp = parsed["kind"] ?? parsed["op"];
  if (typeof rawOp !== "string") return null;

  switch (rawOp) {
    case "brush-size-delta":
    case "brush":
    case "bs": {
      const deltaPx = readStrictFiniteNumber(parsed, ["deltaPx", "delta", "d"], -200, 200);
      return deltaPx === null ? null : Object.freeze({ kind: "brush-size-delta", deltaPx, source });
    }
    case "canvas-zoom-delta":
    case "zoom":
    case "zm": {
      const deltaPercent = readStrictFiniteNumber(parsed, ["deltaPercent", "delta", "d"], -500, 500);
      return deltaPercent === null ? null : Object.freeze({ kind: "canvas-zoom-delta", deltaPercent, source });
    }
    case "canvas-rotate-delta":
    case "rotate":
    case "rt": {
      const deltaDeg = readStrictFiniteNumber(parsed, ["deltaDeg", "delta", "d"], -360, 360);
      return deltaDeg === null ? null : Object.freeze({ kind: "canvas-rotate-delta", deltaDeg, source });
    }
    case "layer-opacity-delta":
    case "opacity":
    case "op": {
      const deltaPercent = readStrictFiniteNumber(parsed, ["deltaPercent", "delta", "d"], -100, 100);
      return deltaPercent === null ? null : Object.freeze({ kind: "layer-opacity-delta", deltaPercent, source });
    }
    case "toggle-layer-visibility":
    case "layer-vis":
    case "lv":
      return Object.freeze({ kind: "toggle-layer-visibility", source });
    case "history-undo":
    case "undo":
    case "u":
      return Object.freeze({ kind: "history-undo", source });
    case "history-redo":
    case "redo":
    case "r":
      return Object.freeze({ kind: "history-redo", source });
    case "activate-eyedropper":
    case "eyedropper":
    case "ed":
      return Object.freeze({ kind: "activate-eyedropper", source });
    case "activate-tool":
    case "tool":
    case "tl": {
      const rawTool = parsed["tool"] ?? parsed["t"];
      if (typeof rawTool !== "string" || !VALID_TOOLS.has(rawTool)) return null;
      return Object.freeze({ kind: "activate-tool", tool: rawTool as StudioHardwareToolId, source });
    }
    case "palette-swatch": {
      const cssOklch = typeof parsed["cssOklch"] === "string" ? parsed["cssOklch"].trim() : "";
      const labelKo = typeof parsed["labelKo"] === "string" ? parsed["labelKo"].trim() : "";
      const l = readStrictFiniteNumber(parsed, ["l"], 0, 1, true);
      const c = readStrictFiniteNumber(parsed, ["c"], 0, 0.5, true);
      const h = readStrictFiniteNumber(parsed, ["h"], 0, 360, true);
      const hasControlChar = Array.from(labelKo).some((ch) => {
        const code = ch.charCodeAt(0);
        return code < 0x20 || code === 0x7f;
      });
      if (cssOklch.length > 64 || !VALID_OKLCH_PATTERN.test(cssOklch) || labelKo.length === 0 || labelKo.length > 48 || hasControlChar || l === null || c === null || h === null) return null;
      return Object.freeze({ kind: "palette-swatch", cssOklch, labelKo, l, c, h, source });
    }
    case "light-angle": {
      const azimuthDeg = readStrictFiniteNumber(parsed, ["azimuthDeg"], -180, 180, true);
      const elevationDeg = readStrictFiniteNumber(parsed, ["elevationDeg"], -90, 90, true);
      const intensity = readStrictFiniteNumber(parsed, ["intensity"], 0, 1, true);
      if (azimuthDeg === null || elevationDeg === null || intensity === null) return null;
      return Object.freeze({ kind: "light-angle", azimuthDeg, elevationDeg, intensity, source });
    }
    default:
      return null;
  }
}

function publishStateSnapshot(): void {
  cachedSnapshot = Object.freeze({
    subscriberCount: subscribers.size,
    isPenDownStrokeActive,
    queuedCount: pendingStrokeQueue.length,
    lastEntry: commandLog.length > 0 ? (commandLog[commandLog.length - 1] ?? null) : null,
  });
  for (const listener of Array.from(stateListeners)) listener();
}

function recordCommandLog(
  command: StudioHardwareCommand,
  status: StudioHardwareDispatchStatus,
): StudioHardwareCommandLogEntry {
  commandSeq += 1;
  const entry: StudioHardwareCommandLogEntry = Object.freeze({
    seq: commandSeq,
    timestampMs: Date.now(),
    command,
    status,
    subscriberCount: subscribers.size,
    summaryKo: formatHardwareCommandSummaryKo(command),
  });
  commandLog.push(entry);
  if (commandLog.length > MAX_COMMAND_LOG_ENTRIES) commandLog.splice(0, commandLog.length - MAX_COMMAND_LOG_ENTRIES);
  return entry;
}

function invokeSubscribers(command: StudioHardwareCommand): number {
  const snapshot = Array.from(subscribers);
  for (const subscriber of snapshot) subscriber(command);
  return snapshot.length;
}

export const isHardwareBusStrokeActive = (): boolean => isPenDownStrokeActive;
export const getStudioHardwareBusSubscriberCount = (): number => subscribers.size;
export const getStudioHardwareBusSnapshot = (): StudioHardwareBusSnapshot => cachedSnapshot;

export function subscribeStudioHardwareBusState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => { stateListeners.delete(listener); };
}

/** 펜 다운 스트로크 상태를 버스에 알리고, 종료(`false`) 시 보류된 파괴적 명령을 FIFO 플러시한다. */
export function notifyHardwareBusStrokeState(active: boolean): readonly StudioHardwareCommand[] {
  const nextActive = Boolean(active);
  if (isPenDownStrokeActive === nextActive) return Object.freeze([]);
  isPenDownStrokeActive = nextActive;
  if (nextActive || pendingStrokeQueue.length === 0) {
    publishStateSnapshot();
    return Object.freeze([]);
  }
  const flushed = pendingStrokeQueue.splice(0, pendingStrokeQueue.length);
  for (const queuedCommand of flushed) {
    const delivered = invokeSubscribers(queuedCommand);
    recordCommandLog(queuedCommand, delivered > 0 ? "executed" : "no-subscribers");
  }
  publishStateSnapshot();
  return Object.freeze(flushed);
}

/** 하드웨어 커맨드를 실캔버스 구독자로 전달한다. 스트로크 중 파괴적 명령은 안전 큐에 보류한다. */
export function dispatchStudioHardwareCommand(command: StudioHardwareCommand): StudioHardwareDispatchResult {
  if (isPenDownStrokeActive && isDestructiveHardwareCommand(command)) {
    if (pendingStrokeQueue.length >= MAX_QUEUED_STROKE_COMMANDS) pendingStrokeQueue.shift();
    pendingStrokeQueue.push(command);
    const entry = recordCommandLog(command, "queued-stroke-active");
    publishStateSnapshot();
    return Object.freeze({ status: "queued-stroke-active", subscriberCount: subscribers.size, queuedCount: pendingStrokeQueue.length, entry });
  }
  const delivered = invokeSubscribers(command);
  const status: StudioHardwareDispatchStatus = delivered > 0 ? "executed" : "no-subscribers";
  const entry = recordCommandLog(command, status);
  publishStateSnapshot();
  return Object.freeze({ status, subscriberCount: delivered, queuedCount: pendingStrokeQueue.length, entry });
}

export function subscribeStudioHardwareCommands(subscriber: StudioHardwareCommandSubscriber): () => void {
  subscribers.add(subscriber);
  publishStateSnapshot();
  return () => {
    subscribers.delete(subscriber);
    publishStateSnapshot();
  };
}

export function getRecentHardwareCommandLog(limit = MAX_COMMAND_LOG_ENTRIES): readonly StudioHardwareCommandLogEntry[] {
  if (!Number.isFinite(limit) || limit <= 0) return Object.freeze([]);
  const count = Math.min(commandLog.length, Math.trunc(limit));
  return Object.freeze(commandLog.slice(commandLog.length - count));
}

export function getQueuedHardwareCommands(): readonly StudioHardwareCommand[] {
  return Object.freeze([...pendingStrokeQueue]);
}

/** QR 페어링 모바일 리모컨 BroadcastChannel 수신을 커맨드 버스에 연결한다. */
export function attachQrMobileRemoteBroadcastChannel(channelName = DEFAULT_QR_BROADCAST_CHANNEL): () => void {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(channelName);
  const handleMessage = (event: MessageEvent<unknown>): void => {
    const data = event.data;
    if (isPlainRecord(data) && !hasForbiddenOwnKeys(data) && data["kind"] === "qr-remote-ping") {
      const sessionId = typeof data["sessionId"] === "string" ? data["sessionId"].slice(0, 64) : null;
      try { if (typeof channel.postMessage === "function") channel.postMessage({ kind: "qr-remote-pong", sessionId, source: "companion-bridge" }); } catch { /* ignore closed */ }
      return;
    }
    const command = parseQrMobileRemoteMessage(data);
    if (!command) return;
    dispatchStudioHardwareCommand(command);
    if (isPlainRecord(data) && typeof data["sessionId"] === "string" && typeof channel.postMessage === "function") {
      try { channel.postMessage({ kind: "qr-remote-ack", sessionId: data["sessionId"].slice(0, 64), seq: typeof data["seq"] === "number" ? data["seq"] : undefined, source: "companion-bridge" }); } catch { /* ignore closed */ }
    }
  };
  channel.addEventListener("message", handleMessage);
  return () => {
    channel.removeEventListener("message", handleMessage);
    channel.close();
  };
}

/** 테스트 격리용으로 구독자·보류 큐·로그·스트로크 가드 상태를 초기화한다. */
export function clearStudioHardwareCommandBusForTest(): void {
  subscribers.clear();
  stateListeners.clear();
  pendingStrokeQueue.length = 0;
  commandLog.length = 0;
  isPenDownStrokeActive = false;
  commandSeq = 0;
  cachedSnapshot = Object.freeze({
    subscriberCount: 0,
    isPenDownStrokeActive: false,
    queuedCount: 0,
    lastEntry: null,
  });
}
