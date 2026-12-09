import { describe, expect, it, vi } from "vitest";
import { createMotionDialogueRecoveryStore } from "./motion-dialogue-recovery";
import { encodeMonoPcm16Wave } from "../promo/promo-cloud-voice";

describe("미저장 대사 WAV의 제한된 탭 복구 공간", () => {
  const scope = { ownerId: "owner", episodeId: "episode" };
  function result(fingerprint: string) {
    return { fingerprint, blob: encodeMonoPcm16Wave(Float32Array.of(0, 0.25), 24000), generatedClipCount: 1, overrunClipIds: [] };
  }

  it("계정·회차당 한 건과 전체 네 건의 원본을 자동 퇴출하지 않고 새 생성을 거절한다", () => {
    const store = createMotionDialogueRecoveryStore();
    const first = result("original");
    const reserved = store.reserve(scope, first.fingerprint);
    if (!reserved) throw new Error("Missing reservation");
    store.retain(reserved, first);
    expect(store.reserve(scope, "changed-input")).toBeNull();
    expect(store.read({ ...scope, ownerId: "another-account" })).toBeNull();
    for (let index = 1; index < 4; index += 1) {
      const next = { ...scope, episodeId: `episode-${index}` }; const completed = result(`voice-${index}`);
      const pending = store.reserve(next, completed.fingerprint);
      if (!pending) throw new Error("Missing reservation");
      store.retain(pending, completed);
    }
    expect(store.hasCapacity()).toBe(false);
    expect(store.reserve({ ...scope, episodeId: "fifth" }, "new-input")).toBeNull();
    expect(store.read(scope)?.result?.blob).toBe(first.blob);
    store.clear(scope, "wrong-fingerprint", first.blob); store.releaseReservation(reserved);
    expect(store.read(scope)?.result?.blob).toBe(first.blob);
    store.clear(scope, first.fingerprint, first.blob);
    expect(store.hasCapacity()).toBe(true);
  });

  it("완성 WAV가 있을 때만 전역 종료 가드를 설치하고 마지막 보관 완료 뒤 해제한다", () => {
    const target = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const store = createMotionDialogueRecoveryStore(target);
    const unsubscribe = store.subscribe(vi.fn());
    const completed = result("completed");
    const reserved = store.reserve(scope, completed.fingerprint);
    if (!reserved) throw new Error("Missing reservation");
    expect(target.addEventListener).not.toHaveBeenCalled();
    store.retain(reserved, completed);
    expect(target.addEventListener).toHaveBeenCalledTimes(1);
    unsubscribe();
    // 화면의 구독자가 사라져도 탭 종료 경고는 미저장 결과와 함께 남는다.
    expect(target.removeEventListener).not.toHaveBeenCalled();
    store.clear(scope, completed.fingerprint, completed.blob);
    expect(target.removeEventListener).toHaveBeenCalledWith("beforeunload", target.addEventListener.mock.calls[0]?.[1]);
    const pending = store.reserve(scope, "cancelled");
    if (!pending) throw new Error("Missing reservation");
    store.releaseReservation(pending);
    expect(store.read(scope)).toBeNull();
  });

  it("이미 해제한 예약의 finally와 이전 WAV 저장 완료는 같은 지문의 새 슬롯에 영향이 없다", () => {
    const store = createMotionDialogueRecoveryStore(); const previous = result("same-input");
    const oldReservation = store.reserve(scope, previous.fingerprint);
    if (!oldReservation) throw new Error("Missing reservation");
    store.releaseReservation(oldReservation);
    const newReservation = store.reserve(scope, previous.fingerprint);
    if (!newReservation) throw new Error("Missing reservation");
    store.releaseReservation(oldReservation);
    store.clear(scope, previous.fingerprint, previous.blob);
    const newest = result(previous.fingerprint); store.retain(newReservation, newest);
    store.clear(scope, previous.fingerprint, previous.blob);
    expect(store.read(scope)?.result?.blob).toBe(newest.blob);
  });
});
