import { expect, it, vi } from "vitest";

import { createStudioVrmGripIntent, createStudioVrmGripSettlement, pendingStudioVrmGripSettlement, waitForStudioVrmGripSettlement } from "./studio-vrm-grip-settlement";
import { poserNotice } from "./studio-vrm-poser-notice-i18n";

import type { VRM } from "@pixiv/three-vrm";

it("소품이 준비된 프레임에서 캡처를 재개하고 취소·세대 교체는 대기 중인 캡처에 알린다", async () => {
  const vrm = {} as VRM, invalidate = vi.fn();
  expect(pendingStudioVrmGripSettlement(vrm)).toBeUndefined();
  await waitForStudioVrmGripSettlement(vrm);
  const first = createStudioVrmGripSettlement(vrm, invalidate);
  const abort = new AbortController();
  const cancelled = waitForStudioVrmGripSettlement(vrm, abort.signal);
  const completed = waitForStudioVrmGripSettlement(vrm);
  abort.abort();
  await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
  expect(invalidate).toHaveBeenCalledTimes(2);
  first.ready(true);
  await completed;
  expect(pendingStudioVrmGripSettlement(vrm)).toBeUndefined();
  first.ready(false);
  const previous = waitForStudioVrmGripSettlement(vrm);
  first.dispose();
  await expect(previous).rejects.toMatchObject({ name: "AbortError" });
  const next = createStudioVrmGripSettlement(vrm, invalidate);
  const restored = waitForStudioVrmGripSettlement(vrm);
  next.ready(true);
  await restored;
  next.dispose();
  await expect(waitForStudioVrmGripSettlement(vrm, abort.signal)).rejects.toMatchObject({ name: "AbortError" });
});

it("완료된 책 세대를 교체한 직후에는 Canvas에 아직 마운트되지 않은 새 양손의 프레임을 기다린다", async () => {
  const vrm = {} as VRM;
  const book = createStudioVrmGripIntent(vrm);
  const removeBook = book.publish();
  const bookFrame = book.attach(vi.fn());
  bookFrame.ready(true);
  removeBook();
  const pair = createStudioVrmGripIntent(vrm);
  const removePair = pair.publish();
  const firstClick = pendingStudioVrmGripSettlement(vrm);
  expect(firstClick).toBeInstanceOf(Promise);
  bookFrame.dispose();
  const frame = vi.fn();
  const pairFrame = pair.attach(frame);
  expect(frame).toHaveBeenCalledOnce();
  pairFrame.ready(true);
  await firstClick;
  expect(pendingStudioVrmGripSettlement(vrm)).toBeUndefined();
  pairFrame.ready(false);
  const removed = waitForStudioVrmGripSettlement(vrm);
  removePair();
  await expect(removed).rejects.toMatchObject({ name: "AbortError" });
  pairFrame.dispose();
  expect(pendingStudioVrmGripSettlement(vrm)).toBeUndefined();
});

it("Canvas가 사라지면 이후 클릭도 즉시 취소하고 다시 마운트된 Canvas만 준비 완료를 알린다", async () => {
  const vrm = {} as VRM;
  const intent = createStudioVrmGripIntent(vrm);
  const unpublish = intent.publish();
  const previous = intent.attach(vi.fn());
  previous.dispose();
  await expect(waitForStudioVrmGripSettlement(vrm)).rejects.toMatchObject({ name: "AbortError" });
  const next = intent.attach(vi.fn());
  previous.ready(true);
  const restored = pendingStudioVrmGripSettlement(vrm);
  expect(restored).toBeInstanceOf(Promise);
  next.ready(true);
  await restored;
  next.dispose();
  unpublish();
});

it("손끝이 먼저 완성돼도 소품이 준비될 때 다시 계산 중이면 두 작업이 함께 끝날 때까지 기다린다", async () => {
  const vrm = {} as VRM;
  const grip = createStudioVrmGripSettlement(vrm, vi.fn());
  const projection = createStudioVrmGripIntent(vrm);
  const remove = projection.publish();
  const attachment = projection.attach(vi.fn());
  const captured = vi.fn();
  try {
    grip.ready(true);
    const pending = waitForStudioVrmGripSettlement(vrm).then(captured);
    grip.ready(false);
    attachment.ready(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(captured).not.toHaveBeenCalled();
    grip.ready(true);
    await pending;
    expect(captured).toHaveBeenCalledOnce();

    grip.ready(false);
    const failed = waitForStudioVrmGripSettlement(vrm);
    attachment.fail();
    await expect(failed).rejects.toThrow(poserNotice("propUnavailable"));
    await expect(waitForStudioVrmGripSettlement(vrm)).rejects.toThrow(poserNotice("propUnavailable"));
    attachment.ready(true);
    grip.ready(true);
    expect(pendingStudioVrmGripSettlement(vrm)).toBeUndefined();
  } finally {
    attachment.dispose();
    remove();
    grip.dispose();
  }
});

it("도착하지 않는 파일을 기다리던 캡처만 만료하고 나중에 완성된 화면은 다시 쓸 수 있다", async () => {
  vi.useFakeTimers();
  const vrm = {} as VRM;
  const frame = createStudioVrmGripSettlement(vrm, vi.fn());
  try {
    const expired = expect(waitForStudioVrmGripSettlement(vrm)).rejects.toThrow(poserNotice("propTimedOut"));
    await vi.advanceTimersByTimeAsync(30_000);
    await expired;
    const retry = waitForStudioVrmGripSettlement(vrm);
    frame.ready(true);
    await retry;
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    frame.dispose();
    vi.useRealTimers();
  }
});
