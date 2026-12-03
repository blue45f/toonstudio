import { expect, it, vi } from "vitest";

import { createStudioVrmGripIntent, createStudioVrmGripSettlement, pendingStudioVrmGripSettlement, waitForStudioVrmGripSettlement } from "./studio-vrm-grip-settlement";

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
