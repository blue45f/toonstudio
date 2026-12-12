// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { GeneratedVideoProviderJob } from "../generative/generated-video-provider";
import { changeKeeper, keeperKey, readKeeper, subscribeKeeper } from "./comic-video-keeper";

const key = "studio-comic-take:v1:" + "a".repeat(64);
const otherKey = "studio-comic-take:v1:" + "b".repeat(64);
const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("대표 영상 선택 저장", () => {
  it("완료한 영상의 기존 키를 유지하고 계정·작품·연결 범위와 원본이 달라지면 분리한다", () => {
    const job: GeneratedVideoProviderJob = {
      id: first, scope: "writer:project:provider", engine: "veo", prompt: "장면", fingerprint: "c".repeat(64),
      durationSec: 4, generateAudio: false, aspect: "9:16", state: "completed", providerRequestId: "request",
      createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:01Z",
      sourceImage: { hash: "sha256:" + "d".repeat(64), bytes: 16, mime: "image/png" },
      artifact: { hash: "sha256:" + "e".repeat(64), bytes: 32, mime: "video/mp4", name: "panel.mp4" },
    };
    const saved = "studio-comic-take:v1:fbf660ca69ba74b4d970629e4dc0c7d61260f3e35f00095bc45e72d13b6e932a";
    window.localStorage.setItem(saved, first);
    expect(readKeeper(keeperKey(job))).toBe(first);
    for (const scope of ["other:project:provider", "writer:other:provider", "writer:project:other"]) {
      expect(readKeeper(keeperKey({ ...job, scope }))).toBeNull();
    }
    const sourceImage = { hash: "sha256:" + "f".repeat(64), bytes: 16, mime: "image/png" } as const;
    expect(readKeeper(keeperKey({ ...job, sourceImage }))).toBeNull();
    expect(keeperKey({ ...job, state: "running" })).toBe("");
  });

  it("원본별로 작업 ID만 저장하고 다른 탭에서 바꾼 선택을 덮거나 해제하지 않는다", () => {
    expect(changeKeeper(key, null, first)).toBe(true);
    expect(window.localStorage.getItem(key)).toBe(first);
    expect(changeKeeper(otherKey, null, first)).toBe(true);
    window.localStorage.setItem(key, second);
    expect(changeKeeper(key, first, first)).toBe(false);
    expect(changeKeeper(key, first, null)).toBe(false);
    expect(readKeeper(key)).toBe(second);
    expect(changeKeeper(key, second, null)).toBe(true);
    expect(readKeeper(key)).toBeNull();
    expect(readKeeper(otherKey)).toBe(first);
  });

  it("다른 키나 잘못된 해시를 읽거나 수정하지 않고 UUID 외의 값은 저장하지 않는다", () => {
    for (const invalid of ["studio-project-document", key.slice(0, -1), key + "0", key.slice(0, -1) + "z"]) {
      window.localStorage.setItem(invalid, first);
      expect(readKeeper(invalid)).toBeNull();
      expect(changeKeeper(invalid, first, second)).toBe(false);
      expect(changeKeeper(invalid, first, null)).toBe(false);
      expect(window.localStorage.getItem(invalid)).toBe(first);
    }
    window.localStorage.setItem(key, first);
    for (const invalid of ["", "원고 본문", "data:video/mp4;base64,AAAA", first + "x"]) {
      expect(changeKeeper(key, first, invalid)).toBe(false);
      expect(readKeeper(key)).toBe(first);
    }
  });

  it("저장소가 쓰기나 삭제를 거부하면 기존 선택을 보존하고 실패를 알린다", () => {
    window.localStorage.setItem(key, first);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("", "QuotaExceededError"); });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => undefined);
    expect(changeKeeper(key, first, second)).toBe(false);
    expect(changeKeeper(key, first, null)).toBe(false);
    expect(readKeeper(key)).toBe(first);
  });

  it("현재 탭의 선택과 다른 탭의 저장 이벤트를 알리고 구독 해제 후에는 알리지 않는다", () => {
    const refresh = vi.fn();
    const unsubscribe = subscribeKeeper(refresh);
    try {
      expect(changeKeeper(key, null, first)).toBe(true);
      expect(refresh).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new StorageEvent("storage", { key }));
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
    }
    window.dispatchEvent(new StorageEvent("storage", { key }));
    expect(changeKeeper(key, first, null)).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
