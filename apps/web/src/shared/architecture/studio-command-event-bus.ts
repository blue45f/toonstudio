/**
 * Typed Event-Driven Command & Action Bus.
 *
 * - AI 자연어 의도, 단축키, 실행 취소(Undo/Redo) 명령, HUD 구독자를 단일 타입 버스로 연결한다.
 * - 60Hz 물리/ECS 시뮬레이션 루프 안에서 React 상태가 연쇄 재렌더링되지 않도록,
 *   프레임 버퍼 큐(`enqueueHudEvent` -> `flushHudQueue`)와 `useSyncExternalStore` 호환 스냅샷을 분리한다.
 */

import {
  createStudioLoopEngine,
  type StudioLoopEngine,
  type StudioLoopEngineOptions,
  type StudioLoopMetricsSnapshot,
} from "./studio-loop-engine";

export type StudioCommandSource =
  | "ai-intent"
  | "palette"
  | "copilot"
  | "shortcut"
  | "ui"
  | "loop";

export interface StudioCommandDescriptor<TPayload = unknown> {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  readonly source: StudioCommandSource;
  readonly payload?: TPayload;
  readonly coalesceKey?: string;
  readonly undoable?: boolean;
  readonly execute: () => void | boolean | Promise<void | boolean>;
  readonly undo?: () => void | Promise<void>;
}

export interface StudioShortcutRegistration {
  readonly id: string;
  readonly combo: string;
  readonly label: string;
  readonly commandId: string;
  readonly when?: () => boolean;
  readonly run: () => void;
}

export interface StudioIntentRoutedEvent {
  readonly query: string;
  readonly intentId: string;
  readonly route: string;
  readonly confidence: number;
  readonly timestamp: number;
}

export interface StudioIntentExecutedEvent {
  readonly intentId: string;
  readonly route: string;
  readonly label: string;
  readonly source: StudioCommandSource;
  readonly prompt?: string;
  readonly timestamp: number;
}

export interface StudioCommandDispatchedEvent {
  readonly commandId: string;
  readonly type: string;
  readonly label: string;
  readonly source: StudioCommandSource;
  readonly undoable: boolean;
  readonly timestamp: number;
}

export interface StudioCommandHistoryEvent {
  readonly commandId: string;
  readonly label: string;
  readonly timestamp: number;
}

export interface StudioShortcutTriggeredEvent {
  readonly combo: string;
  readonly commandId: string;
  readonly label: string;
  readonly timestamp: number;
}

export interface StudioCopilotSuggestionChangedEvent {
  readonly suggestionId: string;
  readonly route: string;
  readonly label: string;
  readonly reason: string;
  readonly timestamp: number;
}

export interface StudioCopilotDismissedEvent {
  readonly suggestionId: string;
  readonly timestamp: number;
}

export interface StudioRouteNavigateRequestedEvent {
  readonly href: string;
  readonly source: StudioCommandSource;
  readonly reason?: string;
  readonly timestamp: number;
}

export type StudioPipelineHandoffStageId =
  | "conti"
  | "spatial-3d"
  | "artwork"
  | "lettering"
  | "preflight";

export interface StudioPipelineHandoffRequestedEvent {
  readonly handoffId: string;
  readonly fromStage: StudioPipelineHandoffStageId;
  readonly toStage: StudioPipelineHandoffStageId;
  readonly label: string;
  readonly route: string;
  readonly featureNodeId: string;
  readonly studioCommandId?: string;
  readonly source: StudioCommandSource;
  readonly timestamp: number;
}

export interface StudioPipelineStageEvaluatedEvent {
  readonly activeStage: StudioPipelineHandoffStageId;
  readonly recommendedHandoffId: string | null;
  readonly missingCount: number;
  readonly summaryKo: string;
  readonly timestamp: number;
}

export interface StudioLoopHudSnapshotEvent {
  readonly snapshot: StudioLoopMetricsSnapshot;
  readonly timestamp: number;
}

export interface StudioBusEventMap {
  "intent:routed": StudioIntentRoutedEvent;
  "intent:executed": StudioIntentExecutedEvent;
  "command:dispatched": StudioCommandDispatchedEvent;
  "command:undone": StudioCommandHistoryEvent;
  "command:redone": StudioCommandHistoryEvent;
  "shortcut:triggered": StudioShortcutTriggeredEvent;
  "copilot:suggestion-changed": StudioCopilotSuggestionChangedEvent;
  "copilot:dismissed": StudioCopilotDismissedEvent;
  "route:navigate-requested": StudioRouteNavigateRequestedEvent;
  "pipeline:stage-evaluated": StudioPipelineStageEvaluatedEvent;
  "pipeline:handoff-requested": StudioPipelineHandoffRequestedEvent;
  "loop:hud-snapshot": StudioLoopHudSnapshotEvent;
}

export type StudioBusEventName = keyof StudioBusEventMap;

export interface StudioCommandBusHudSnapshot {
  readonly eventSequence: number;
  readonly undoCount: number;
  readonly redoCount: number;
  readonly lastExecutedIntent: StudioIntentExecutedEvent | null;
  readonly lastDispatchedCommand: StudioCommandDispatchedEvent | null;
  readonly activeCopilotSuggestion: StudioCopilotSuggestionChangedEvent | null;
  readonly lastPipelineHandoff: StudioPipelineHandoffRequestedEvent | null;
  readonly latestLoopMetrics: StudioLoopMetricsSnapshot | null;
}

export interface StudioCommandEventBusOptions {
  readonly maxHistory?: number;
  readonly nowProvider?: () => number;
  readonly onError?: (context: string, error: unknown) => void;
}

export interface StudioCommandEventBus {
  on<K extends StudioBusEventName>(
    event: K,
    listener: (payload: StudioBusEventMap[K]) => void,
  ): () => void;
  emit<K extends StudioBusEventName>(event: K, payload: StudioBusEventMap[K]): void;
  enqueueHudEvent<K extends StudioBusEventName>(
    event: K,
    payload: StudioBusEventMap[K],
    dedupeKey?: string,
  ): number;
  flushHudQueue(): number;
  dispatchCommand<TPayload = unknown>(
    descriptor: StudioCommandDescriptor<TPayload>,
  ): Promise<boolean>;
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
  canUndo(): boolean;
  canRedo(): boolean;
  registerShortcut(binding: StudioShortcutRegistration): () => void;
  dispatchShortcut(combo: string): boolean;
  attachLoopEngine(engine: StudioLoopEngine, systemId?: string): () => void;
  createAttachedLoopEngine(options?: StudioLoopEngineOptions): StudioLoopEngine;
  getHudSnapshot(): StudioCommandBusHudSnapshot;
  subscribeHudSnapshot(listener: () => void): () => void;
  reset(): void;
}

interface BufferedQueueItem {
  readonly key: string;
  readonly event: StudioBusEventName;
  readonly payload: StudioBusEventMap[StudioBusEventName];
}

export function normalizeShortcutCombo(raw: string): string {
  const parts = raw
    .trim()
    .toLowerCase()
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  const mods: string[] = [];
  let key = "";

  for (const part of parts) {
    if (part === "cmd" || part === "meta" || part === "⌘") {
      if (!mods.includes("mod")) mods.push("mod");
    } else if (part === "ctrl" || part === "control") {
      if (!mods.includes("mod")) mods.push("mod");
    } else if (part === "alt" || part === "option" || part === "⌥") {
      if (!mods.includes("alt")) mods.push("alt");
    } else if (part === "shift" || part === "⇧") {
      if (!mods.includes("shift")) mods.push("shift");
    } else {
      key = part;
    }
  }
  mods.sort();
  return key ? [...mods, key].join("+") : mods.join("+");
}

export function createStudioCommandEventBus(
  options: StudioCommandEventBusOptions = {},
): StudioCommandEventBus {
  const maxHistory = Math.max(1, Math.floor(options.maxHistory ?? 50));
  const nowProvider = options.nowProvider ?? (() => Date.now());
  const onError = options.onError;

  const listeners = new Map<StudioBusEventName, Set<(payload: never) => void>>();
  const snapshotSubscribers = new Set<() => void>();
  const shortcuts = new Map<string, StudioShortcutRegistration>();

  const undoStack: StudioCommandDescriptor[] = [];
  const redoStack: StudioCommandDescriptor[] = [];
  const bufferedQueue = new Map<string, BufferedQueueItem>();
  let bufferedSequence = 0;

  let hudSnapshot: StudioCommandBusHudSnapshot = {
    eventSequence: 0,
    undoCount: 0,
    redoCount: 0,
    lastExecutedIntent: null,
    lastDispatchedCommand: null,
    activeCopilotSuggestion: null,
    lastPipelineHandoff: null,
    latestLoopMetrics: null,
  };

  function notifySnapshotSubscribers(): void {
    for (const subscriber of [...snapshotSubscribers]) {
      try {
        subscriber();
      } catch (error) {
        onError?.("snapshot-subscriber", error);
      }
    }
  }

  function updateHudSnapshot(
    updater: (prev: StudioCommandBusHudSnapshot) => StudioCommandBusHudSnapshot,
  ): void {
    const next = updater(hudSnapshot);
    if (next === hudSnapshot) return;
    hudSnapshot = {
      ...next,
      eventSequence: hudSnapshot.eventSequence + 1,
    };
    notifySnapshotSubscribers();
  }

  function emit<K extends StudioBusEventName>(
    event: K,
    payload: StudioBusEventMap[K],
  ): void {
    if (event === "intent:executed") {
      const intentPayload = payload as StudioIntentExecutedEvent;
      updateHudSnapshot((prev) => ({
        ...prev,
        lastExecutedIntent: intentPayload,
      }));
    } else if (event === "command:dispatched") {
      const cmdPayload = payload as StudioCommandDispatchedEvent;
      updateHudSnapshot((prev) => ({
        ...prev,
        lastDispatchedCommand: cmdPayload,
        undoCount: undoStack.length,
        redoCount: redoStack.length,
      }));
    } else if (event === "command:undone" || event === "command:redone") {
      updateHudSnapshot((prev) => ({
        ...prev,
        undoCount: undoStack.length,
        redoCount: redoStack.length,
      }));
    } else if (event === "copilot:suggestion-changed") {
      const copilotPayload = payload as StudioCopilotSuggestionChangedEvent;
      updateHudSnapshot((prev) => ({
        ...prev,
        activeCopilotSuggestion: copilotPayload,
      }));
    } else if (event === "copilot:dismissed") {
      const dismissedPayload = payload as StudioCopilotDismissedEvent;
      updateHudSnapshot((prev) =>
        prev.activeCopilotSuggestion?.suggestionId === dismissedPayload.suggestionId
          ? { ...prev, activeCopilotSuggestion: null }
          : prev,
      );
    } else if (event === "pipeline:handoff-requested") {
      const handoffPayload = payload as StudioPipelineHandoffRequestedEvent;
      updateHudSnapshot((prev) => ({
        ...prev,
        lastPipelineHandoff: handoffPayload,
      }));
    } else if (event === "loop:hud-snapshot") {
      const loopPayload = payload as StudioLoopHudSnapshotEvent;
      updateHudSnapshot((prev) => ({
        ...prev,
        latestLoopMetrics: loopPayload.snapshot,
      }));
    }

    const bucket = listeners.get(event);
    if (!bucket || bucket.size === 0) return;
    for (const listener of [...bucket]) {
      try {
        (listener as (data: StudioBusEventMap[K]) => void)(payload);
      } catch (error) {
        onError?.(`listener:${event}`, error);
      }
    }
  }

  return {
    on<K extends StudioBusEventName>(
      event: K,
      listener: (payload: StudioBusEventMap[K]) => void,
    ): () => void {
      let bucket = listeners.get(event);
      if (!bucket) {
        bucket = new Set();
        listeners.set(event, bucket);
      }
      const typedListener = listener as (payload: never) => void;
      bucket.add(typedListener);
      return () => {
        bucket?.delete(typedListener);
      };
    },

    emit,

    enqueueHudEvent<K extends StudioBusEventName>(
      event: K,
      payload: StudioBusEventMap[K],
      dedupeKey?: string,
    ): number {
      const key = dedupeKey ? `${event}:${dedupeKey}` : `${event}:#${++bufferedSequence}`;
      bufferedQueue.set(key, { key, event, payload });
      return bufferedQueue.size;
    },

    flushHudQueue(): number {
      if (bufferedQueue.size === 0) return 0;
      const items = [...bufferedQueue.values()];
      bufferedQueue.clear();
      for (const item of items) {
        emit(item.event, item.payload as never);
      }
      return items.length;
    },

    async dispatchCommand<TPayload = unknown>(
      descriptor: StudioCommandDescriptor<TPayload>,
    ): Promise<boolean> {
      try {
        const result = await descriptor.execute();
        if (result === false) return false;
      } catch (error) {
        onError?.(`command:${descriptor.id}`, error);
        return false;
      }

      const isUndoable = Boolean(descriptor.undoable && typeof descriptor.undo === "function");
      if (isUndoable) {
        const last = undoStack[undoStack.length - 1];
        if (
          descriptor.coalesceKey
          && last?.coalesceKey === descriptor.coalesceKey
        ) {
          undoStack[undoStack.length - 1] = {
            ...descriptor,
            undo: last.undo,
          };
        } else {
          undoStack.push(descriptor);
          if (undoStack.length > maxHistory) undoStack.shift();
        }
        redoStack.length = 0;
      }

      emit("command:dispatched", {
        commandId: descriptor.id,
        type: descriptor.type,
        label: descriptor.label,
        source: descriptor.source,
        undoable: isUndoable,
        timestamp: nowProvider(),
      });
      return true;
    },

    async undo(): Promise<boolean> {
      const entry = undoStack.pop();
      if (!entry || !entry.undo) return false;
      try {
        await entry.undo();
      } catch (error) {
        undoStack.push(entry);
        onError?.(`undo:${entry.id}`, error);
        return false;
      }
      redoStack.push(entry);
      emit("command:undone", {
        commandId: entry.id,
        label: entry.label,
        timestamp: nowProvider(),
      });
      return true;
    },

    async redo(): Promise<boolean> {
      const entry = redoStack.pop();
      if (!entry) return false;
      try {
        const result = await entry.execute();
        if (result === false) {
          redoStack.push(entry);
          return false;
        }
      } catch (error) {
        redoStack.push(entry);
        onError?.(`redo:${entry.id}`, error);
        return false;
      }
      undoStack.push(entry);
      emit("command:redone", {
        commandId: entry.id,
        label: entry.label,
        timestamp: nowProvider(),
      });
      return true;
    },

    canUndo(): boolean {
      return undoStack.length > 0;
    },

    canRedo(): boolean {
      return redoStack.length > 0;
    },

    registerShortcut(binding: StudioShortcutRegistration): () => void {
      const normalized = normalizeShortcutCombo(binding.combo);
      shortcuts.set(normalized, binding);
      return () => {
        if (shortcuts.get(normalized)?.id === binding.id) {
          shortcuts.delete(normalized);
        }
      };
    },

    dispatchShortcut(combo: string): boolean {
      const normalized = normalizeShortcutCombo(combo);
      const binding = shortcuts.get(normalized);
      if (!binding) return false;
      if (binding.when && !binding.when()) return false;
      binding.run();
      emit("shortcut:triggered", {
        combo: normalized,
        commandId: binding.commandId,
        label: binding.label,
        timestamp: nowProvider(),
      });
      return true;
    },

    attachLoopEngine(
      engine: StudioLoopEngine,
      systemId = "studio-bus-hud-sync",
    ): () => void {
      return engine.registerSystem({
        id: systemId,
        lane: "hud-sync",
        priority: 100,
        step: () => {
          this.flushHudQueue();
          emit("loop:hud-snapshot", {
            snapshot: engine.getMetrics(),
            timestamp: nowProvider(),
          });
        },
      });
    },

    createAttachedLoopEngine(loopOptions: StudioLoopEngineOptions = {}): StudioLoopEngine {
      const engine = createStudioLoopEngine({
        hudSyncMinIntervalMs: 100,
        ...loopOptions,
      });
      this.attachLoopEngine(engine);
      return engine;
    },

    getHudSnapshot(): StudioCommandBusHudSnapshot {
      return hudSnapshot;
    },

    subscribeHudSnapshot(listener: () => void): () => void {
      snapshotSubscribers.add(listener);
      return () => {
        snapshotSubscribers.delete(listener);
      };
    },

    reset(): void {
      listeners.clear();
      snapshotSubscribers.clear();
      shortcuts.clear();
      undoStack.length = 0;
      redoStack.length = 0;
      bufferedQueue.clear();
      hudSnapshot = {
        eventSequence: 0,
        undoCount: 0,
        redoCount: 0,
        lastExecutedIntent: null,
        lastDispatchedCommand: null,
        activeCopilotSuggestion: null,
        lastPipelineHandoff: null,
        latestLoopMetrics: null,
      };
    },
  };
}

/** 앱 전역 커맨드·의도·HUD 동기화 공유 버스 */
export const studioCommandEventBus: StudioCommandEventBus = createStudioCommandEventBus();
