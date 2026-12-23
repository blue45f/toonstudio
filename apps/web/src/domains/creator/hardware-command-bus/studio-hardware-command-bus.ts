/**
 * 기기 패널이 편집기에 명령을 보내는 통로.
 *
 * - 기기 패널이 정리한 왼손 다이얼(WebHID)과 워치 예제의 명령을 같은 탭의 편집기로 전달한다.
 * - 펜 다운 스트로크 중 파괴적 명령(Undo/Redo/레이어 가시성/스포이드/도구 전환)은 큐에 보류하고
 *   스트로크 종료(`notifyHardwareBusStrokeState(false)`) 시 FIFO 순서로 즉시 플러시한다.
 * - 초기 진입 번들 비대화를 막기 위해 타입 전용(`import type`) 의존성만 사용한다.
 */

export type HardwareCommandSource = "watch-ble" | "webhid-left-hand";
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
  | { readonly kind: "activate-tool"; readonly tool: StudioHardwareToolId; readonly source: HardwareCommandSource };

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
