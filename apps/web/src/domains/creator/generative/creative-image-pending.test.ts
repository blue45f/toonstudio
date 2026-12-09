import { describe, expect, it, vi } from "vitest";
import type { CreativeImageResult } from "./creative-image-engine";
import { createCreativeImagePendingStore, CREATIVE_IMAGE_PENDING_LIMITS } from "./creative-image-pending";

const scope = { ownerId: "author", projectId: "project" };
const result: CreativeImageResult = {
  id: "00000000-0000-4000-8000-000000000001", operation: "generate",
  dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yCVgAAAAASUVORK5CYII=",
  prompt: "비 오는 골목", userPrompt: "비 오는 골목", model: "image-model", createdAt: 1000, width: 1, height: 1,
};

function createStore() {
  return createCreativeImagePendingStore({ listenBeforeUnload: () => () => undefined });
}

describe("화면 이동 중 생성 결과 임시 보관", () => {
  it("작업을 마친 뒤에도 같은 계정·프로젝트에서만 미저장 결과를 복구한다", () => {
    const store = createStore();
    const lease = store.reserve(scope);
    lease.remember(result);
    lease.release();
    expect(store.get(scope)).toEqual(result);
    expect(store.get({ ...scope, ownerId: "other" })).toBeUndefined();
    expect(store.get({ ...scope, projectId: "other" })).toBeUndefined();
    expect(Object.isFrozen(store.get(scope))).toBe(true);
    expect(store.get(scope)).not.toBe(result);
  });

  it("구분자를 포함하는 범위는 JSON 튜플로 서로 구별한다", () => {
    const store = createStore();
    const first = store.reserve({ ownerId: "a/b", projectId: "c" });
    first.remember(result);
    first.release();
    expect(store.get({ ownerId: "a", projectId: "b/c" })).toBeUndefined();
    expect(() => store.reserve({ ownerId: "a", projectId: "b/c" })).not.toThrow();
  });

  it("동일 범위의 동시 생성과 미저장 결과의 덮어쓰기를 요청 전에 막는다", () => {
    const store = createStore();
    const lease = store.reserve(scope);
    expect(() => store.reserve(scope)).toThrow();
    lease.remember(result);
    expect(() => lease.remember({ ...result, id: "second" })).toThrow();
    lease.release();
    expect(() => store.reserve(scope)).toThrow();
    expect(store.get(scope)?.id).toBe(result.id);
  });

  it("일치하는 저장 ACK 뒤에만 같은 배치의 다음 결과를 받는다", () => {
    const store = createStore();
    const lease = store.reserve(scope);
    lease.remember(result);
    lease.clear("unrelated");
    expect(store.get(scope)?.id).toBe(result.id);
    lease.clear(result.id);
    expect(store.get(scope)).toBeUndefined();
    expect(() => store.reserve(scope)).toThrow();
    lease.remember({ ...result, id: "second" });
    lease.clear("second");
    lease.release();
    expect(() => store.reserve(scope)).not.toThrow();
  });

  it("해제된 생성 작업의 늦은 결과가 새 작업에 섞이지 않는다", () => {
    const store = createStore();
    const stale = store.reserve(scope);
    stale.release();
    stale.release();
    const current = store.reserve(scope);
    expect(() => stale.remember(result)).toThrowError(expect.objectContaining({ name: "AbortError" }));
    current.remember(result);
    stale.clear(result.id);
    expect(store.get(scope)?.id).toBe(result.id);
  });

  it("화면 이동 후 저장 ACK는 자기 임시 결과를 해제한다", () => {
    const store = createStore();
    const lease = store.reserve(scope);
    lease.remember(result);
    lease.release();
    lease.clear(result.id);
    expect(store.get(scope)).toBeUndefined();
    expect(() => store.reserve(scope)).not.toThrow();
  });

  it("보관함에서 확인한 저장 결과는 활성 예약을 유지한 채 일치하는 후보만 해제한다", () => {
    const store = createStore();
    const lease = store.reserve(scope);
    lease.remember(result);
    expect(store.acknowledgeSaved(scope, { ...result, prompt: "다른 지시" })).toBe(false);
    expect(store.acknowledgeSaved(scope, { ...result, dataUrl: "data:image/png;base64,AAAA" })).toBe(false);
    expect(store.get(scope)).toEqual(result);
    expect(store.acknowledgeSaved(scope, result)).toBe(true);
    expect(store.get(scope)).toBeUndefined();
    expect(() => store.reserve(scope)).toThrow();
    lease.remember({ ...result, id: "next" });
    lease.release();
    expect(store.acknowledgeSaved(scope, result)).toBe(false);
    expect(store.get(scope)?.id).toBe("next");
    expect(store.acknowledgeSaved(scope, { ...result, id: "next" })).toBe(true);
    expect(store.acknowledgeSaved(scope, { ...result, id: "next" })).toBe(false);
    expect(() => store.reserve(scope)).not.toThrow();
  });

  it("진행 중에는 삭제하지 않고 종료 후 일치하는 결과만 정리한다", () => {
    const store = createStore();
    const lease = store.reserve(scope);
    lease.remember(result);
    expect(() => store.discard(scope, result.id)).toThrow();
    lease.release();
    store.discard(scope, "unrelated");
    expect(store.get(scope)).toEqual(result);
    store.discard(scope, result.id);
    expect(store.get(scope)).toBeUndefined();
    expect(() => store.reserve(scope)).not.toThrow();
  });

  it("8개 범위가 차면 기존 결과를 버리지 않고 새 요청을 막는다", () => {
    const store = createStore();
    for (let index = 0; index < CREATIVE_IMAGE_PENDING_LIMITS.scopes; index += 1) {
      const lease = store.reserve({ ...scope, projectId: String(index) });
      lease.remember(result);
      lease.release();
    }
    expect(() => store.reserve(scope)).toThrow();
    expect(store.get({ ...scope, projectId: "0" })).toEqual(result);
    store.discard({ ...scope, projectId: "0" }, result.id);
    expect(() => store.reserve(scope)).not.toThrow();
  });

  it("아직 응답이 없는 예약도 전체 메모리 수용 한도에 포함한다", () => {
    const store = createStore();
    const leases = Array.from({ length: CREATIVE_IMAGE_PENDING_LIMITS.scopes }, (_, index) =>
      store.reserve({ ...scope, projectId: String(index) }));
    expect(() => store.reserve(scope)).toThrow();
    leases[0]?.release();
    expect(() => store.reserve(scope)).not.toThrow();
  });

  it("어떤 프로젝트든 미저장 결과가 남으면 화면을 떠나도 새로고침 경고를 유지한다", () => {
    const stop = vi.fn();
    const listen = vi.fn<(handler: (event: BeforeUnloadEvent) => void) => () => void>(() => stop);
    const store = createCreativeImagePendingStore({ listenBeforeUnload: listen });
    const first = store.reserve(scope);
    expect(listen).not.toHaveBeenCalled();
    first.remember(result);
    first.release();
    const second = store.reserve({ ...scope, projectId: "another" });
    second.remember({ ...result, id: "second" });
    second.release();
    expect(listen).toHaveBeenCalledTimes(1);
    const event = new Event("beforeunload", { cancelable: true });
    const handler = listen.mock.calls[0]?.[0];
    const beforeUnload = Object.assign(event, { returnValue: "" });
    handler?.(beforeUnload);
    expect(event.defaultPrevented).toBe(true);
    first.clear(result.id);
    expect(stop).not.toHaveBeenCalled();
    store.discard({ ...scope, projectId: "another" }, "second");
    expect(stop).toHaveBeenCalledTimes(1);
    store.discard(scope, result.id);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it.each(["", " spaced", "line\nfeed", "x".repeat(161)])("잘못된 범위 %j를 거부한다", (projectId) => {
    const store = createStore();
    expect(() => store.reserve({ ...scope, projectId })).toThrow();
    expect(() => store.get({ ...scope, projectId })).toThrow();
  });

  it("큰 데이터 URL과 잘못된 base64는 기존 결과 없이 거부한다", () => {
    const store = createStore();
    const lease = store.reserve(scope);
    const oversized = "data:image/png;base64," + "A".repeat(4 * Math.ceil((CREATIVE_IMAGE_PENDING_LIMITS.imageBytes + 1) / 3));
    for (const dataUrl of [oversized, "data:image/png;base64,%%%", "https://example.test/image.png"]) {
      expect(() => lease.remember({ ...result, dataUrl })).toThrow();
      expect(store.get(scope)).toBeUndefined();
    }
    lease.remember(result);
    expect(store.get(scope)).toEqual(result);
  });
});
