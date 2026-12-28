// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { applyStudioServiceWorkerUpdate, registerStudioServiceWorker } from "./studio-service-worker-registration";
import {
  registerStudioUpdateSafetySource,
  resetStudioUpdateSafetyForTest,
} from "../../domains/creator/studio-update-safety";

class ReplyChannel {
  readonly port1: { onmessage: ((event: MessageEvent<unknown>) => void) | null; close: () => void } = {
    onmessage: null, close: () => undefined,
  };
  readonly port2 = { postMessage: (data: unknown) => this.port1.onmessage?.(new MessageEvent("message", { data })) };
}

class WorkerTarget extends EventTarget {
  state: ServiceWorkerState = "installed";
  reply: ((value: unknown) => void) | null = null;
  readonly postMessage = vi.fn((_message: unknown, ports: Array<{ postMessage: (value: unknown) => void }>) => {
    this.reply = (value) => ports[0]?.postMessage(value);
  });

  transition(state: ServiceWorkerState): void {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

async function setup() {
  vi.useFakeTimers();
  const previous = new WorkerTarget();
  previous.state = "activated";
  const next = new WorkerTarget();
  const registration = Object.assign(new EventTarget(), { waiting: next, update: vi.fn(async () => undefined) });
  const container = Object.assign(new EventTarget(), {
    controller: previous,
    register: vi.fn(async () => registration),
  });
  const reload = vi.fn();
  vi.stubGlobal("MessageChannel", ReplyChannel);
  vi.stubGlobal("navigator", { serviceWorker: container });
  vi.stubGlobal("location", { href: "https://toonstudio.test/studio", reload });
  registerStudioServiceWorker();
  await Promise.resolve();
  const takeControl = () => {
    container.controller = next;
    container.dispatchEvent(new Event("controllerchange"));
  };
  return { next, reload, takeControl };
}

afterEach(() => {
  window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));
  document.getElementById("toonstudio-sw-update")?.shadowRoot?.querySelector<HTMLButtonElement>(".dismiss")?.click();
  document.getElementById("toonstudio-sw-update")?.remove();
  resetStudioUpdateSafetyForTest();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("업데이트 활성화와 문서 전환 경계", () => {
  it("skipWaiting 응답과 활성화만으로 새로고침하지 않고 새 워커 제어권까지 기다린다", async () => {
    const { next, reload, takeControl } = await setup();
    expect(document.documentElement.getAttribute("data-studio-sw-update-open")).toBe("true");
    const applying = applyStudioServiceWorkerUpdate();
    next.reply?.({ ok: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
    next.transition("activated");
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
    takeControl();
    await applying;
    expect(reload).toHaveBeenCalledOnce();
  });

  it("제어권이 먼저 바뀌어도 activate 작업이 끝나기 전에는 문서를 닫지 않는다", async () => {
    const { next, reload, takeControl } = await setup();
    const applying = applyStudioServiceWorkerUpdate();
    next.reply?.({ ok: true });
    next.transition("activating");
    takeControl();
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).not.toHaveBeenCalled();
    next.transition("activated");
    await applying;
    expect(reload).toHaveBeenCalledOnce();
  });

  it("활성화가 멈추면 제한 시간 뒤 실패하고 늦은 이벤트로 새로고침하지 않는다", async () => {
    const { next, reload, takeControl } = await setup();
    const applying = applyStudioServiceWorkerUpdate();
    const outcome = applying.then(() => null, (error: unknown) => error);
    next.reply?.({ ok: true });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await outcome).toMatchObject({ message: "service-worker-activation-timeout" });
    next.transition("activated");
    takeControl();
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();
  });

  it("응답 전에 활성화와 제어권 교체가 끝나도 새 이벤트를 기다리지 않는다", async () => {
    const { next, reload, takeControl } = await setup();
    const applying = applyStudioServiceWorkerUpdate();
    next.transition("activated");
    takeControl();
    next.reply?.({ ok: true });
    await applying;
    expect(reload).toHaveBeenCalledOnce();
  });

  it("대기 워커가 폐기되면 기존 문서를 유지한다", async () => {
    const { next, reload } = await setup();
    const applying = applyStudioServiceWorkerUpdate();
    const outcome = applying.then(() => null, (error: unknown) => error);
    next.reply?.({ ok: true });
    next.transition("redundant");
    expect(await outcome).toMatchObject({ message: "service-worker-update-redundant" });
    expect(reload).not.toHaveBeenCalled();
  });

  it("활성화 대기 중 생긴 미저장 작업도 실제 새로고침 직전에 다시 보호한다", async () => {
    const { next, reload, takeControl } = await setup();
    let safe = true;
    registerStudioUpdateSafetySource("editor", () => safe
      ? { safe: true }
      : { safe: false, reason: "unsaved-work", message: "새 획을 저장하고 있습니다." });
    const applying = applyStudioServiceWorkerUpdate();
    const outcome = applying.then(() => null, (error: unknown) => error);
    next.reply?.({ ok: true });
    await vi.advanceTimersByTimeAsync(0);
    safe = false;
    next.transition("activated");
    takeControl();
    expect(await outcome).toMatchObject({ message: expect.stringContaining("studio-update-blocked:unsaved-work") });
    expect(reload).not.toHaveBeenCalled();
  });

  it("워커가 명시적으로 거절한 갱신은 문서 새로고침으로 숨기지 않는다", async () => {
    const { next, reload } = await setup();
    const applying = applyStudioServiceWorkerUpdate();
    next.reply?.({ ok: false, error: "activation-rejected" });
    await expect(applying).rejects.toThrow("activation-rejected");
    expect(reload).not.toHaveBeenCalled();
  });
});
