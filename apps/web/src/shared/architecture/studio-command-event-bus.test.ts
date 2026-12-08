import { describe, expect, it, vi } from "vitest";

import {
  createStudioCommandEventBus,
  normalizeShortcutCombo,
} from "./studio-command-event-bus";

describe("studio-command-event-bus", () => {
  it("supports undoable command dispatch, coalescing, undo, and redo", async () => {
    const bus = createStudioCommandEventBus({ nowProvider: () => 1000 });
    let value = 0;

    const ran1 = await bus.dispatchCommand({
      id: "brush-size-1",
      type: "brush.size",
      label: "브러시 크기 조절",
      source: "ui",
      coalesceKey: "brush-size",
      undoable: true,
      execute: () => {
        value = 12;
      },
      undo: () => {
        value = 0;
      },
    });
    const ran2 = await bus.dispatchCommand({
      id: "brush-size-2",
      type: "brush.size",
      label: "브러시 크기 조절",
      source: "ui",
      coalesceKey: "brush-size",
      undoable: true,
      execute: () => {
        value = 24;
      },
      undo: () => {
        value = 12;
      },
    });

    expect(ran1).toBe(true);
    expect(ran2).toBe(true);
    expect(value).toBe(24);
    expect(bus.getHudSnapshot().undoCount).toBe(1);

    await bus.undo();
    expect(value).toBe(0);
    expect(bus.canUndo()).toBe(false);
    expect(bus.canRedo()).toBe(true);

    await bus.redo();
    expect(value).toBe(24);
    expect(bus.getHudSnapshot().undoCount).toBe(1);
    expect(bus.getHudSnapshot().redoCount).toBe(0);
  });

  it("coalesces high-frequency simulation HUD events and flushes once in loop hud-sync lane", () => {
    const bus = createStudioCommandEventBus({ nowProvider: () => 5000 });
    const received: string[] = [];
    bus.on("intent:routed", (payload) => {
      received.push(`${payload.intentId}:${payload.confidence}`);
    });

    const engine = bus.createAttachedLoopEngine({
      fixedStepMs: 16.666,
      hudSyncMinIntervalMs: 0,
    });
    engine.registerSystem({
      id: "sim-emitter",
      lane: "ecs",
      step: (ctx) => {
        bus.enqueueHudEvent(
          "intent:routed",
          {
            query: "3D 배치",
            intentId: "stage-3d-background-character",
            route: "/studio/bg3d",
            confidence: (ctx.subStepIndex + 1) * 0.25,
            timestamp: ctx.elapsedSimMs,
          },
          "active-intent",
        );
      },
    });

    engine.step(0);
    // 50ms -> 3 ECS substeps, but deduped HUD queue flushes only the latest once!
    engine.step(50);

    expect(received).toEqual(["stage-3d-background-character:0.75"]);
    expect(bus.getHudSnapshot().latestLoopMetrics?.totalSteps).toBe(3);
  });

  it("normalizes and dispatches keyboard shortcuts and notifies snapshot subscribers", () => {
    const bus = createStudioCommandEventBus();
    const onSnapshot = vi.fn();
    const unsubSnap = bus.subscribeHudSnapshot(onSnapshot);
    const runSpy = vi.fn();

    expect(normalizeShortcutCombo("⌘+Shift+K")).toBe("mod+shift+k");
    expect(normalizeShortcutCombo("Ctrl+Shift+k")).toBe("mod+shift+k");

    bus.registerShortcut({
      id: "open-ai-router",
      combo: "Cmd+K",
      label: "AI 빠른 실행",
      commandId: "palette.open",
      run: runSpy,
    });

    const triggered = bus.dispatchShortcut("Ctrl+K");
    expect(triggered).toBe(true);
    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(onSnapshot).not.toHaveBeenCalled();

    bus.emit("intent:executed", {
      intentId: "draw-webtoon-panels",
      route: "/studio/canvas",
      label: "웹툰 컷 그리기",
      source: "ai-intent",
      timestamp: 100,
    });
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    expect(bus.getHudSnapshot().lastExecutedIntent?.route).toBe("/studio/canvas");

    unsubSnap();
  });
});
